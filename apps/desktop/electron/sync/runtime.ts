import type { DatabaseSync } from 'node:sqlite'

import { Bonjour } from 'bonjour-service'

import { getIdentity } from './identity'
import { getLanIp } from './lan'
import { buildSyncServer, DEFAULT_SYNC_PORT, MAX_SYNC_PORT_ATTEMPTS } from './server'

export interface SyncServerRuntime {
  port: number
  lanIp: string
  close(): Promise<void>
}

function isPortInUse(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'EADDRINUSE'
}

/** 端口从 `9527` 起顺延，监听 `0.0.0.0`；bonjour 广播失败只记日志，不影响配对。 */
export async function startSyncServer(options: {
  db: DatabaseSync
  userDataDir?: string
  preferredPort?: number
  broadcast?: boolean
}): Promise<SyncServerRuntime> {
  const app = buildSyncServer({ db: options.db, userDataDir: options.userDataDir })
  const start = options.preferredPort ?? DEFAULT_SYNC_PORT
  let boundPort = 0
  let lastError: unknown = null

  for (let attempt = 0; attempt < MAX_SYNC_PORT_ATTEMPTS; attempt += 1) {
    const port = start + attempt
    try {
      await app.listen({ port, host: '0.0.0.0' })
      boundPort = port
      lastError = null
      break
    } catch (error) {
      lastError = error
      if (!isPortInUse(error)) break
    }
  }

  if (boundPort === 0) {
    await app.close().catch(() => undefined)
    throw lastError instanceof Error ? lastError : new Error('同步服务启动失败：无可用端口')
  }

  const lanIp = getLanIp()
  let bonjour: Bonjour | null = null
  if (options.broadcast !== false) {
    try {
      bonjour = new Bonjour()
      bonjour.publish({
        name: `Allegro Workbench ${getIdentity(options.db).device_id}`,
        type: 'allegro-sync',
        port: boundPort,
        txt: { device: getIdentity(options.db).device_id },
      })
    } catch (error) {
      console.warn('[sync] bonjour 广播失败:', error)
      bonjour = null
    }
  }

  return {
    port: boundPort,
    lanIp,
    async close() {
      try {
        bonjour?.unpublishAll(() => undefined)
        bonjour?.destroy()
      } catch (error) {
        console.warn('[sync] bonjour 关闭失败:', error)
      }
      await app.close()
    },
  }
}
