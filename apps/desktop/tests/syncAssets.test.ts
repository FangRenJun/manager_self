import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, describe, expect, it } from 'vitest'

import { buildSyncServer } from '../electron/sync/server'
import { runSync } from '../electron/sync/runSync'
import { startSyncServer } from '../electron/sync/runtime'
import type { SyncServerRuntime } from '../electron/sync/runtime'
import { readAssetMode, readAssetBytes, writeAssetMode, SYNC_MAX_ASSET_BYTES } from '../electron/sync/assetTransferService'
import { writeSetting } from '../electron/services/settingsService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
const NOW = '2026-01-01T00:00:00.000Z'
const dirs: string[] = []
const dbs: DatabaseSync[] = []
const runtimes: SyncServerRuntime[] = []

afterAll(() => {
  for (const runtime of runtimes) void runtime.close()
  for (const db of dbs) db.close()
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function createDb(deviceId: string): { db: DatabaseSync; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'allegro-sync-assets-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'assets'), { recursive: true })
  const db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('COMMIT')
  db.exec('PRAGMA user_version = 3')
  writeSetting(db, 'sync.identity', { device_id: deviceId, device_name: deviceId, created_at: NOW })
  dbs.push(db)
  return { db, dir }
}

function seedProduct(db: DatabaseSync, productId = 'p1'): void {
  db.prepare(
    `INSERT INTO products
      (product_id, sygnatura, sygnatura_manual_override, name, brand, stock, category_params,
       product_status, created_at, updated_at)
     VALUES (?, ?, 0, 'Produkt', 'bez marki', 0, '{}', 'ready', ?, ?)`,
  ).run(productId, `S-${productId}`, NOW, NOW)
}

function seedLocalAsset(input: {
  db: DatabaseSync
  dir: string
  assetId: string
  productId?: string
  bytes?: Uint8Array | null
  isThumbnail?: boolean
  sortOrder?: number
}): string | null {
  const productId = input.productId ?? 'p1'
  const bytes = input.bytes ?? null
  let relativePath: string | null = null
  if (bytes) {
    const targetDir = join(input.dir, 'assets', productId)
    mkdirSync(targetDir, { recursive: true })
    const absolute = join(targetDir, `${input.assetId}.png`)
    writeFileSync(absolute, bytes)
    relativePath = `assets/${productId}/${input.assetId}.png`
  }
  input.db
    .prepare(
      `INSERT INTO assets
        (asset_id, product_id, file_path, url, checksum, size, sort_order, is_thumbnail,
         is_ai_generated, needs_ai_watermark, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
    )
    .run(
      input.assetId,
      productId,
      relativePath,
      relativePath ? null : 'https://example.test/remote.png',
      bytes ? sha256(bytes) : null,
      bytes ? bytes.length : null,
      input.sortOrder ?? 0,
      input.isThumbnail ? 1 : 0,
      NOW,
    )
  return relativePath
}

function pairRows(a: DatabaseSync, b: DatabaseSync): void {
  b.prepare(
    `INSERT INTO sync_state (peer_device_id, peer_name, peer_token, sync_status, updated_at)
     VALUES ('dev_desktop_01', 'Desktop A', 'token-b-to-a', 'idle', ?)`,
  ).run(NOW)
  a.prepare(
    `INSERT INTO sync_state (peer_device_id, peer_name, peer_token, sync_status, updated_at)
     VALUES ('dev_mobile_01', 'Phone B', 'token-b-to-a', 'idle', ?)`,
  ).run(NOW)
}

describe('资产模式设置', () => {
  it('默认 on_demand，可写 metadata / full', () => {
    const { db } = createDb('dev_mobile_01')
    expect(readAssetMode(db)).toBe('on_demand')
    writeAssetMode(db, 'metadata')
    expect(readAssetMode(db)).toBe('metadata')
    writeAssetMode(db, 'full')
    expect(readAssetMode(db)).toBe('full')
  })
})

describe('GET /sync/assets/:assetId', () => {
  it('返回 octet-stream + 裸 hex x-checksum；无本地文件 404 ASSET_NOT_FOUND', async () => {
    const { db, dir } = createDb('dev_desktop_01')
    seedProduct(db)
    const bytes = Buffer.from('image-bytes')
    seedLocalAsset({ db, dir, assetId: 'ast_1', bytes, isThumbnail: true })
    seedLocalAsset({ db, dir, assetId: 'ast_url', sortOrder: 1 })
    pairRows(db, createDb('dev_mobile_01').db)

    const app = buildSyncServer({ db, userDataDir: dir })
    const ok = await app.inject({
      method: 'GET',
      url: '/sync/assets/ast_1',
      headers: { 'x-peer-token': 'token-b-to-a' },
    })
    expect(ok.statusCode).toBe(200)
    expect(ok.headers['content-type']).toBe('application/octet-stream')
    expect(String(ok.headers['x-checksum'])).toMatch(/^[0-9a-f]{64}$/)
    expect(String(ok.headers['x-checksum'])).toBe(sha256(bytes))
    expect(ok.rawPayload.equals(bytes)).toBe(true)

    const missing = await app.inject({
      method: 'GET',
      url: '/sync/assets/ast_url',
      headers: { 'x-peer-token': 'token-b-to-a' },
    })
    expect(missing.statusCode).toBe(404)
    expect((missing.json() as { error: { code: string } }).error.code).toBe('ASSET_NOT_FOUND')

    await app.close()
  })
})

describe('POST /sync/assets/:assetId', () => {
  it('checksum 一致写盘并更新 DB；篡改后 409 且不覆盖已有文件', async () => {
    const { db, dir } = createDb('dev_desktop_01')
    seedProduct(db)
    const original = Buffer.from('original-bytes')
    seedLocalAsset({ db, dir, assetId: 'ast_1', bytes: original, isThumbnail: true })
    pairRows(db, createDb('dev_mobile_01').db)

    const app = buildSyncServer({ db, userDataDir: dir })
    const tampered = Buffer.from('tampered-bytes')
    const bad = await app.inject({
      method: 'POST',
      url: '/sync/assets/ast_1',
      headers: {
        'x-peer-token': 'token-b-to-a',
        'x-checksum': sha256(original),
        'content-type': 'application/octet-stream',
      },
      payload: tampered,
    })
    expect(bad.statusCode).toBe(409)
    expect((bad.json() as { error: { code: string } }).error.code).toBe('CHECKSUM_MISMATCH')
    expect(readFileSync(join(dir, 'assets', 'p1', 'ast_1.png')).equals(original)).toBe(true)

    const replacement = Buffer.from('replacement-bytes')
    const ok = await app.inject({
      method: 'POST',
      url: '/sync/assets/ast_1',
      headers: {
        'x-peer-token': 'token-b-to-a',
        'x-checksum': sha256(replacement),
        'content-type': 'application/octet-stream',
      },
      payload: replacement,
    })
    expect(ok.statusCode).toBe(200)
    expect(ok.json()).toMatchObject({ asset_id: 'ast_1', stored: true, skipped: false })
    expect(readFileSync(join(dir, 'assets', 'p1', 'ast_1.png')).equals(replacement)).toBe(true)
    const row = db.prepare('SELECT checksum, size FROM assets WHERE asset_id = ?').get('ast_1')
    expect(row).toMatchObject({ checksum: sha256(replacement), size: replacement.length })

    // 重复上传同 checksum → 幂等跳过
    const again = await app.inject({
      method: 'POST',
      url: '/sync/assets/ast_1',
      headers: {
        'x-peer-token': 'token-b-to-a',
        'x-checksum': sha256(replacement),
        'content-type': 'application/octet-stream',
      },
      payload: replacement,
    })
    expect(again.statusCode).toBe(200)
    expect(again.json()).toMatchObject({ stored: false, skipped: true })

    await app.close()
  })

  it('20MB 边界：刚好通过，超出 413 PAYLOAD_TOO_LARGE', async () => {
    const { db, dir } = createDb('dev_desktop_01')
    seedProduct(db)
    seedLocalAsset({ db, dir, assetId: 'ast_big', isThumbnail: true })
    pairRows(db, createDb('dev_mobile_01').db)

    const app = buildSyncServer({ db, userDataDir: dir })
    const exact = Buffer.alloc(SYNC_MAX_ASSET_BYTES, 1)
    const ok = await app.inject({
      method: 'POST',
      url: '/sync/assets/ast_big',
      headers: {
        'x-peer-token': 'token-b-to-a',
        'x-checksum': sha256(exact),
        'content-type': 'application/octet-stream',
      },
      payload: exact,
    })
    expect(ok.statusCode).toBe(200)
    expect(ok.json()).toMatchObject({ stored: true })

    const tooBig = Buffer.alloc(SYNC_MAX_ASSET_BYTES + 1, 1)
    const rejected = await app.inject({
      method: 'POST',
      url: '/sync/assets/ast_big',
      headers: {
        'x-peer-token': 'token-b-to-a',
        'x-checksum': sha256(tooBig),
        'content-type': 'application/octet-stream',
      },
      payload: tooBig,
    })
    expect(rejected.statusCode).toBe(413)
    expect((rejected.json() as { error: { code: string } }).error.code).toBe('PAYLOAD_TOO_LARGE')

    await app.close()
  })
})

describe('runSync 资产传输', () => {
  it('full 模式下载写盘、checksum 一致，重复执行幂等', async () => {
    const a = createDb('dev_desktop_01')
    const b = createDb('dev_mobile_01')
    seedProduct(a.db)
    seedProduct(b.db)
    const bytes = Buffer.concat([PNG_SIGNATURE, Buffer.from('asset-a-bytes')])
    seedLocalAsset({ db: a.db, dir: a.dir, assetId: 'ast_1', bytes, isThumbnail: true })
    pairRows(a.db, b.db)

    const serverA = await startSyncServer({ db: a.db, userDataDir: a.dir, broadcast: false })
    runtimes.push(serverA)
    const peer = {
      baseUrl: `http://127.0.0.1:${serverA.port}`,
      peerToken: 'token-b-to-a',
      peerDeviceId: 'dev_desktop_01',
    }

    const first = await runSync(b.db, {
      localDeviceId: 'dev_mobile_01',
      peer,
      userDataDir: b.dir,
      assetMode: 'full',
      now: NOW,
    })
    expect(first.assets).toMatchObject({ downloaded: 1, skipped_url_only: 0, failed: [] })
    const localPath = join(b.dir, 'assets', 'p1', 'ast_1.png')
    expect(existsSync(localPath)).toBe(true)
    expect(readFileSync(localPath).equals(bytes)).toBe(true)
    expect(b.db.prepare('SELECT checksum, size FROM assets WHERE asset_id = ?').get('ast_1')).toMatchObject({
      checksum: sha256(bytes),
      size: bytes.length,
    })

    const second = await runSync(b.db, {
      localDeviceId: 'dev_mobile_01',
      peer,
      userDataDir: b.dir,
      assetMode: 'full',
      now: NOW,
    })
    expect(second.assets).toMatchObject({ downloaded: 0, skipped_existing: 1 })
    const count = b.db.prepare('SELECT COUNT(*) AS total FROM assets').get() as { total: number }
    expect(Number(count.total)).toBe(1)
  })

  it('metadata 模式不传二进制；on_demand 只传缩略图；URL-only 计入跳过', async () => {
    const a = createDb('dev_desktop_01')
    const b = createDb('dev_mobile_01')
    seedProduct(a.db)
    seedProduct(b.db)
    seedLocalAsset({ db: a.db, dir: a.dir, assetId: 'ast_thumb', bytes: Buffer.concat([PNG_SIGNATURE, Buffer.from('thumb')]), isThumbnail: true })
    seedLocalAsset({ db: a.db, dir: a.dir, assetId: 'ast_other', bytes: Buffer.concat([PNG_SIGNATURE, Buffer.from('other')]), sortOrder: 1 })
    seedLocalAsset({ db: a.db, dir: a.dir, assetId: 'ast_url', sortOrder: 2 })
    pairRows(a.db, b.db)

    const serverA = await startSyncServer({ db: a.db, userDataDir: a.dir, broadcast: false })
    runtimes.push(serverA)
    const peer = {
      baseUrl: `http://127.0.0.1:${serverA.port}`,
      peerToken: 'token-b-to-a',
      peerDeviceId: 'dev_desktop_01',
    }

    const metadata = await runSync(b.db, {
      localDeviceId: 'dev_mobile_01',
      peer,
      userDataDir: b.dir,
      assetMode: 'metadata',
      now: NOW,
    })
    expect(metadata.assets).toMatchObject({ downloaded: 0, skipped_mode: 2, skipped_url_only: 1 })
    expect(existsSync(join(b.dir, 'assets', 'p1', 'ast_thumb.png'))).toBe(false)

    const onDemand = await runSync(b.db, {
      localDeviceId: 'dev_mobile_01',
      peer,
      userDataDir: b.dir,
      now: NOW,
    })
    expect(onDemand.assets).toMatchObject({ downloaded: 1, skipped_mode: 1, skipped_url_only: 1 })
    expect(existsSync(join(b.dir, 'assets', 'p1', 'ast_thumb.png'))).toBe(true)
    expect(existsSync(join(b.dir, 'assets', 'p1', 'ast_other.png'))).toBe(false)
  })

  it('单个资产失败只记录，不回滚已完成的商品合并', async () => {
    const a = createDb('dev_desktop_01')
    const b = createDb('dev_mobile_01')
    seedProduct(a.db)
    seedProduct(b.db)
    seedAssetRowOnly(a.db, 'ast_missing')
    pairRows(a.db, b.db)

    const serverA = await startSyncServer({ db: a.db, userDataDir: a.dir, broadcast: false })
    runtimes.push(serverA)
    const result = await runSync(b.db, {
      localDeviceId: 'dev_mobile_01',
      peer: {
        baseUrl: `http://127.0.0.1:${serverA.port}`,
        peerToken: 'token-b-to-a',
        peerDeviceId: 'dev_desktop_01',
      },
      userDataDir: b.dir,
      assetMode: 'full',
      now: NOW,
    })
    expect(result.assets?.downloaded).toBe(0)
    expect(result.assets?.failed).toHaveLength(1)
    expect(result.assets?.failed[0]).toMatchObject({ asset_id: 'ast_missing', code: 'ASSET_NOT_FOUND' })
    expect(result.pulled).toBe(0)
  })
})

/** 行内声明有 checksum 但磁盘文件缺失，用于模拟下载失败。 */
function seedAssetRowOnly(db: DatabaseSync, assetId: string): void {
  db.prepare(
    `INSERT INTO assets
      (asset_id, product_id, file_path, url, checksum, size, sort_order, is_thumbnail,
       is_ai_generated, needs_ai_watermark, created_at)
     VALUES (?, 'p1', NULL, 'https://example.test/missing.png', ?, 4, 0, 1, 0, 0, ?)`,
  ).run(assetId, sha256(Buffer.from('x')), NOW)
}

describe('readAssetBytes', () => {
  it('URL-only 资产直接抛 ASSET_NOT_FOUND', () => {
    const { db, dir } = createDb('dev_desktop_01')
    seedProduct(db)
    seedLocalAsset({ db, dir, assetId: 'ast_url' })
    expect(() => readAssetBytes(db, dir, 'ast_url')).toThrowError(/没有本地文件/)
  })
})
