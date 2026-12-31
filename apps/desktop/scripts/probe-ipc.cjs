/* Phase 2B-1 端到端自证：加载渲染产物 → 经 preload IPC 取商品列表/详情 → 打印后退出。
 * 默认使用临时库并建表；`--userdata` 使用默认 userData 库（配合 pnpm seed:dev）。 */
const { readFileSync, mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const { app, BrowserWindow, ipcMain } = require('electron')
const { DatabaseSync } = require('node:sqlite')

const useUserData = process.argv.includes('--userdata')
const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')

let db
let dbPath
let tempDir = ''

if (useUserData) {
  const userData = join(process.env.APPDATA || process.env.HOME || '.', 'Allegro Workbench')
  dbPath = join(userData, 'allegro.sqlite')
  db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys = ON')
} else {
  tempDir = mkdtempSync(join(tmpdir(), 'allegro-ipc-'))
  dbPath = join(tempDir, 'allegro.sqlite')
  db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 1')
  db.exec('COMMIT')
}

ipcMain.handle('app:getInfo', () => ({
  node_version: process.versions.node,
  electron_version: process.versions.electron,
  db_path: dbPath,
  table_count: db
    .prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .get().count,
  schema_version: db.prepare('PRAGMA user_version').get().user_version,
}))

ipcMain.handle('products:list', () => {
  const items = db
    .prepare(
      `SELECT product_id, sygnatura, name, brand, product_status, price_minor, stock, updated_at
       FROM products WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 50`,
    )
    .all()
  const total = db.prepare('SELECT COUNT(*) AS count FROM products WHERE deleted_at IS NULL').get().count
  return { ok: true, data: { items, total } }
})

ipcMain.handle('products:get', (_event, payload) => {
  const product = db.prepare('SELECT * FROM products WHERE product_id = ?').get(payload.productId) ?? null
  return { ok: true, data: product }
})

ipcMain.handle('profiles:list', (_event, payload) => {
  const table = payload && payload.type === 'responsible' ? 'responsible_person_profiles' : 'manufacturer_profiles'
  return { ok: true, data: db.prepare(`SELECT * FROM ${table} ORDER BY name`).all() }
})

ipcMain.handle('templates:list', () => ({ ok: true, data: db.prepare('SELECT * FROM product_templates').all() }))

app.whenReady().then(async () => {
  setTimeout(() => {
    process.stdout.write('IPC_RESULT {"error":"timeout"}\n')
    process.exit(2)
  }, 20000).unref()

  try {
    const window = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: join(__dirname, '../out/preload/preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    await window.loadFile(join(__dirname, '../out/renderer/index.html'))
    const result = await window.webContents.executeJavaScript(`(async () => {
      const info = await window.allegroAPI.getAppInfo()
      const list = await window.allegroAPI.listProducts({})
      const first = list.ok && list.data.items.length > 0 ? list.data.items[0] : null
      const detail = first ? await window.allegroAPI.getProduct(first.product_id) : null
      const profiles = await window.allegroAPI.listProfiles('manufacturer')
      const templates = await window.allegroAPI.listTemplates()
      return {
        db: info.db_path,
        node: info.node_version,
        total: list.ok ? list.data.total : -1,
        first_sygnatura: first ? first.sygnatura : null,
        detail_fields: detail && detail.ok && detail.data ? Object.keys(detail.data).length : 0,
        manufacturer_count: profiles.ok ? profiles.data.length : -1,
        template_count: templates.ok ? templates.data.length : -1,
      }
    })()`)
    process.stdout.write(`IPC_RESULT ${JSON.stringify(result)}\n`)
  } catch (error) {
    process.stdout.write(`IPC_RESULT ${JSON.stringify({ error: error instanceof Error ? error.message : String(error) })}\n`)
  } finally {
    db.close()
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
    app.quit()
    process.exit(0)
  }
})
