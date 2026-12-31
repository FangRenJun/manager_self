import { base64ToBytes, bytesToBase64 } from '../sync/packFilePort'

/**
 * CSV 文件 I/O 端口：与 `packFilePort.ts` 同一套路——
 * 生产实现惰性 `import()` Capacitor 插件，测试注入假实现，
 * 这样 node/jsdom 单元测试不必拉起 Capacitor。
 */
export interface CsvFilePort {
  /** 缓存目录内的 `.csv` 文件名（不含路径）；移动端没有系统文件选择器，只能列目录让用户挑。 */
  listCsvFiles(): Promise<string[]>
  /** 读缓存目录内的 CSV 文件。 */
  readBytes(fileName: string): Promise<Uint8Array>
  /** 写 CSV 到缓存目录，返回可直接交给系统分享的 URI。 */
  writeCsv(fileName: string, bytes: Uint8Array): Promise<string>
  /** 交系统分享面板。 */
  share(uri: string, fileName: string): Promise<void>
}

export const CSV_FILE_EXTENSION = '.csv'

export function isCsvFileName(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(CSV_FILE_EXTENSION)
}

export const pluginCsvFilePort: CsvFilePort = {
  async listCsvFiles() {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    try {
      const listed = await Filesystem.readdir({ path: '', directory: Directory.Cache })
      return listed.files
        .filter((entry) => entry.type !== 'directory' && isCsvFileName(entry.name))
        .map((entry) => entry.name)
    } catch {
      return []
    }
  },

  async readBytes(fileName) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const result = await Filesystem.readFile({ path: fileName, directory: Directory.Cache })
    if (typeof result.data !== 'string') {
      throw new Error(`无法读取 CSV 文件 ${fileName}：平台返回了非 base64 数据`)
    }
    return base64ToBytes(result.data)
  },

  async writeCsv(fileName, bytes) {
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
      text: 'Allegro CSV 文件',
      url: uri,
      dialogTitle: '分享 CSV 文件',
    })
  },
}
