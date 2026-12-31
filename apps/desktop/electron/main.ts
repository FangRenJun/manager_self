import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { app, BrowserWindow, ipcMain } from 'electron'

import { openDatabase } from './db/connection'
import type { DatabaseHandle } from './db/connection'
import { applyDdl } from './db/ddl'
import { buildAppInfo } from './ipc/app-info'
import { registerAssetIpc } from './ipc/assets'
import { registerBackupIpc } from './ipc/backup'
import { registerCsvIpc } from './ipc/csv'
import { registerExportIpc } from './ipc/export'
import { registerProductIpc } from './ipc/products'
import { registerProfileIpc } from './ipc/profiles'
import { registerSafetyInfoIpc } from './ipc/safety-info'
import { registerSyncIpc } from './ipc/sync'
import { registerTemplateIpc } from './ipc/templates'
import { handleAssetProtocol, registerAssetScheme } from './protocol/asset-protocol'
import { startSyncServer } from './sync/runtime'
import type { SyncServerRuntime } from './sync/runtime'

registerAssetScheme()

let handle: DatabaseHandle | null = null
let syncRuntime: SyncServerRuntime | null = null

function assetsDirOf(dbPath: string): string {
  return join(dirname(dbPath), 'assets')
}

function bootstrapDatabase(): DatabaseHandle {
  const userData = app.getPath('userData')
  mkdirSync(userData, { recursive: true })
  const dbPath = join(userData, 'allegro.sqlite')

  const current = openDatabase(dbPath)
  const state = applyDdl(current.db)
  const assetsDir = assetsDirOf(dbPath)
  mkdirSync(assetsDir, { recursive: true })
  handleAssetProtocol(userData, assetsDir)
  console.info(
    `[allegro] node=${process.versions.node} electron=${process.versions.electron} db=${dbPath} ddl=${state}`,
  )
  return current
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1200,
    minHeight: 800,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  window.once('ready-to-show', () => window.show())

  if (!app.isPackaged) {
    window.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return
      const key = input.key.toLowerCase()
      const devToolsShortcut =
        input.key === 'F12' || ((input.control || input.meta) && input.shift && key === 'i')
      if (devToolsShortcut) {
        event.preventDefault()
        window.webContents.toggleDevTools()
      }
    })
  }

  if (process.env['ELECTRON_RENDERER_URL']) {
    void window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  ipcMain.handle('app:getInfo', () => {
    if (!handle) throw new Error('数据库尚未初始化')
    return buildAppInfo(app, handle)
  })

  const getDb = (): DatabaseHandle => {
    if (!handle) throw new Error('数据库尚未初始化')
    return handle
  }
  registerProductIpc(getDb)
  registerProfileIpc(getDb)
  registerTemplateIpc(getDb)
  registerSafetyInfoIpc(getDb)
  registerCsvIpc(getDb)
  registerExportIpc(getDb)
  registerAssetIpc(() => {
    const current = getDb()
    return { db: current.db, userDataDir: dirname(current.path), assetsDir: assetsDirOf(current.path) }
  })
  registerSyncIpc(
    getDb,
    () => (syncRuntime ? { port: syncRuntime.port, lanIp: syncRuntime.lanIp } : null),
    () => dirname(getDb().path),
  )
  registerBackupIpc({
    getDb,
    onRestored: (restored) => {
      handle = restored
      const previous = syncRuntime
      syncRuntime = null
      void (previous ? previous.close() : Promise.resolve()).then(() => bootSyncServer())
    },
  })
}

async function bootSyncServer(): Promise<void> {
  if (!handle) return
  try {
    syncRuntime = await startSyncServer({ db: handle.db, userDataDir: dirname(handle.path) })
    console.info(`[allegro] sync server http://${syncRuntime.lanIp}:${syncRuntime.port}`)
  } catch (error) {
    console.error('[allegro] 同步服务启动失败:', error)
    syncRuntime = null
  }
}

app.whenReady().then(() => {
  handle = bootstrapDatabase()
  registerIpc()
  createWindow()
  void bootSyncServer()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (syncRuntime) {
    void syncRuntime.close()
    syncRuntime = null
  }
  handle?.db.close()
  handle = null
})
