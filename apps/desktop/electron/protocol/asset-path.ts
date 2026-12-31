import { resolve, sep } from 'node:path'

/**
 * 将 `allegro-asset://` 的 pathname 解析为磁盘绝对路径。
 * 只允许 `assetsDir` 下的文件；`..`、绝对路径、URL 编码穿越一律返回 null。
 */
export function resolveAssetPath(userDataDir: string, assetsDir: string, pathname: string): string | null {
  let decoded = ''
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const root = resolve(assetsDir)
  const target = resolve(userDataDir, decoded.replace(/^\/+/, ''))
  if (target === root) return null
  if (!target.startsWith(root + sep)) return null
  return target
}
