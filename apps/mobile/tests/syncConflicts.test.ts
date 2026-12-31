import type { ChangeLog } from '@allegro/core/web'

import { applyIncomingChanges } from '../src/sync/incoming'
import { countUnresolvedConflicts, listConflicts } from '../src/sync/conflicts'
import { getIdentity } from '../src/sync/identity'
import { setSnapshotBase } from '../src/sync/snapshots'
import { resolveMobileConflict } from '../src/sync/resolution'
import { createProduct, getProductDetail, updateProductFields } from '../src/repositories/products'
import { createReadyDb } from './helpers/nodeDb'

import { describe, expect, it } from 'vitest'

const DESKTOP = 'dev_desktop_01'

function remoteChange(partial: Partial<ChangeLog> & Pick<ChangeLog, 'entity_id' | 'field' | 'new_value'>): ChangeLog {
  return {
    change_id: `${DESKTOP}:${partial.seq ?? 9}`,
    seq: 9,
    device_id: DESKTOP,
    entity_type: 'product',
    action: 'update',
    old_value: null,
    source: 'desktop',
    changed_at: '2026-02-02T09:00:00.000Z',
    ...partial,
  }
}

describe('T174 移动端冲突落库与解决', () => {
  it('同字段两端都改 → 生成字段级冲突，阻塞同步', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, '2026-01-01T00:00:00.000Z')
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Base' } })
      await setSnapshotBase(db, {
        entityType: 'product',
        entityId: created.productId,
        field: 'name',
        peerDeviceId: DESKTOP,
        value: 'Base',
        now: '2026-01-01T00:00:00.000Z',
      })
      await updateProductFields(db, {
        productId: created.productId,
        deviceId: identity.device_id,
        patch: { name: 'Local' },
        now: '2026-02-01T00:00:00.000Z',
      })

      const result = await applyIncomingChanges(
        db,
        [remoteChange({ entity_id: created.productId, field: 'name', old_value: 'Base', new_value: 'Remote' })],
        { localDeviceId: identity.device_id, peerDeviceId: DESKTOP, now: '2026-02-02T09:00:00.000Z' },
      )

      expect(result.conflicts).toHaveLength(1)
      expect(result.blocked).toBe(true)
      expect(await countUnresolvedConflicts(db)).toBe(1)

      const conflict = (await listConflicts(db))[0]
      expect(conflict).toMatchObject({
        entity_type: 'product',
        entity_id: created.productId,
        field: 'name',
        base_value: 'Base',
        local_value: 'Local',
        remote_value: 'Remote',
        local_device_id: identity.device_id,
        remote_device_id: DESKTOP,
        status: 'unresolved',
      })
      // 冲突未解决时本机值不被远端覆盖
      expect((await getProductDetail(db, created.productId))?.product.name).toBe('Local')
    } finally {
      close()
    }
  })

  it('keep_remote 解决：应用远端值、写 mobile 日志、解除阻塞', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db)
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Base' } })
      await setSnapshotBase(db, {
        entityType: 'product',
        entityId: created.productId,
        field: 'name',
        peerDeviceId: DESKTOP,
        value: 'Base',
        now: '2026-01-01T00:00:00.000Z',
      })
      await updateProductFields(db, {
        productId: created.productId,
        deviceId: identity.device_id,
        patch: { name: 'Local' },
      })
      await applyIncomingChanges(
        db,
        [remoteChange({ entity_id: created.productId, field: 'name', old_value: 'Base', new_value: 'Remote' })],
        { localDeviceId: identity.device_id, peerDeviceId: DESKTOP },
      )
      const conflict = (await listConflicts(db, 'unresolved'))[0]

      const outcome = await resolveMobileConflict(db, {
        conflictId: conflict.conflict_id,
        resolution: 'keep_remote',
        localDeviceId: identity.device_id,
        now: '2026-02-03T00:00:00.000Z',
      })

      expect(outcome.appliedFields).toEqual(['name'])
      expect(outcome.unresolved).toBe(0)
      expect(outcome.unlocked).toBe(true)
      expect((await getProductDetail(db, created.productId))?.product.name).toBe('Remote')

      const latest = (
        await db.query("SELECT * FROM change_logs WHERE field = 'name' ORDER BY seq DESC LIMIT 1")
      )[0] as Record<string, unknown>
      expect(latest.source).toBe('mobile')
      expect(latest.device_id).toBe(identity.device_id)
      expect(JSON.parse(String(latest.new_value))).toBe('Remote')

      // 重复提交幂等
      const again = await resolveMobileConflict(db, {
        conflictId: conflict.conflict_id,
        resolution: 'keep_remote',
        localDeviceId: identity.device_id,
      })
      expect(again.appliedFields).toEqual([])
      expect(again.unresolved).toBe(0)
    } finally {
      close()
    }
  })

  it('keep_local 解决：本机值保持，冲突关闭', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db)
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Base' } })
      await setSnapshotBase(db, {
        entityType: 'product',
        entityId: created.productId,
        field: 'name',
        peerDeviceId: DESKTOP,
        value: 'Base',
        now: '2026-01-01T00:00:00.000Z',
      })
      await updateProductFields(db, {
        productId: created.productId,
        deviceId: identity.device_id,
        patch: { name: 'Local' },
      })
      await applyIncomingChanges(
        db,
        [remoteChange({ entity_id: created.productId, field: 'name', old_value: 'Base', new_value: 'Remote' })],
        { localDeviceId: identity.device_id, peerDeviceId: DESKTOP },
      )
      const conflict = (await listConflicts(db, 'unresolved'))[0]

      const outcome = await resolveMobileConflict(db, {
        conflictId: conflict.conflict_id,
        resolution: 'keep_local',
        localDeviceId: identity.device_id,
      })
      expect(outcome.unlocked).toBe(true)
      expect((await getProductDetail(db, created.productId))?.product.name).toBe('Local')
    } finally {
      close()
    }
  })
})
