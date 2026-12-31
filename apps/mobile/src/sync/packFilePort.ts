/**
 * 离线包文件 I/O 端口：与 `scanner.ts` 的 `ScannerPort` 同一套路——
 * 生产实现惰性 `import()` Capacitor 插件，测试注入假实现，
 * 这样 node 环境的单元测试不必拉起 Capacitor。
 */
export interface PackFilePort {
  /** 缓存目录内的 `.allegro-pack` 文件名（不含路径）；移动端没有系统文件选择器，只能列目录让用户挑。 */
  listPackFiles(): Promise<string[]>
  /** 读缓存目录内的包文件。 */
  readBytes(fileName: string): Promise<Uint8Array>
  /** 写包到缓存目录，返回可直接交给系统分享的 URI。 */
  writePack(fileName: string, bytes: Uint8Array): Promise<string>
  /** 交系统分享面板（AirDrop / 蓝牙 / 网盘 / 邮件等由系统决定）。 */
  share(uri: string, fileName: string): Promise<void>
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK))
  }
  return btoa(binary)
}

export const PACK_FILE_EXTENSION = '.allegro-pack'

export function isPackFileName(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(PACK_FILE_EXTENSION)
}

export const pluginPackFilePort: PackFilePort = {
  async listPackFiles() {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    try {
      const listed = await Filesystem.readdir({ path: '', directory: Directory.Cache })
      return listed.files
        .filter((entry) => entry.type !== 'directory' && isPackFileName(entry.name))
        .map((entry) => entry.name)
    } catch {
      // 缓存目录尚未创建时 readdir 会抛错；此时确实没有可导入的包
      return []
    }
  },

  async readBytes(fileName) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const result = await Filesystem.readFile({ path: fileName, directory: Directory.Cache })
    if (typeof result.data !== 'string') {
      throw new Error(`无法读取离线包 ${fileName}：平台返回了非 base64 数据`)
    }
    return base64ToBytes(result.data)
  },

  async writePack(fileName, bytes) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    await Filesystem.writeFile({
      path: fileName,
      data: bytesToBase64(bytes),
      directory: Directory.Cache,
      recursive: true,
    })
    const uri = await Filesystem.getUri({ path: fileName, directory: Directory.Cache })
    return uri.uri
  },

  async share(uri, fileName) {
    const { Share } = await import('@capacitor/share')
    await Share.share({
      title: fileName,
      text: 'Allegro 离线包（仅元数据，不含图片二进制）',
      url: uri,
      dialogTitle: '分享离线包',
    })
  },
}
