/**
 * RFC4180 CSV 解析（纯函数，零依赖）。
 * 支持：引号包裹、引号内逗号/换行、`""` 转义、CRLF、BOM 剥离、`,`/`;` 分隔符识别。
 * 不支持 CP1250：非法 UTF-8 直接抛错，不做替换字符兜底。
 */

export type CsvDelimiter = ',' | ';'
export type CsvEncoding = 'utf-8' | 'utf-8-bom'

export interface CsvParseResult {
  headers: string[]
  rows: string[][]
  delimiter: CsvDelimiter
}

const UTF8_BOM = [0xef, 0xbb, 0xbf]

function hasBom(bytes: Uint8Array): boolean {
  return UTF8_BOM.every((byte, index) => bytes[index] === byte)
}

/** 解码 CSV 字节：识别 BOM；非 UTF-8（如 CP1250）直接抛错。 */
export function decodeCsvBytes(bytes: Uint8Array): { text: string; encoding: CsvEncoding } {
  const bom = hasBom(bytes)
  const body = bom ? bytes.subarray(3) : bytes
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    const text = decoder.decode(body)
    return { text, encoding: bom ? 'utf-8-bom' : 'utf-8' }
  } catch {
    throw new Error('CSV_ENCODING_UNSUPPORTED: 仅支持 UTF-8 / UTF-8 BOM（CP1250 暂不支持）')
  }
}

/** 首行（引号外）分别统计 `,` 与 `;`，取多者；平局按 `,`。 */
export function detectDelimiter(text: string): CsvDelimiter {
  let comma = 0
  let semicolon = 0
  let inQuotes = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i += 1
        continue
      }
      inQuotes = !inQuotes
      continue
    }
    if (inQuotes) continue
    if (char === '\n' || char === '\r') break
    if (char === ',') comma += 1
    if (char === ';') semicolon += 1
  }
  return semicolon > comma ? ';' : ','
}

/** 解析 CSV 文本；未指定分隔符时按首行自动识别。尾部空行不计入 `rows`。 */
export function parseCsv(text: string, options: { delimiter?: CsvDelimiter } = {}): CsvParseResult {
  const source = text.startsWith('\uFEFF') ? text.slice(1) : text
  const delimiter = options.delimiter ?? detectDelimiter(source)

  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  const pushField = (): void => {
    row.push(field)
    field = ''
  }
  const pushRow = (): void => {
    pushField()
    rows.push(row)
    row = []
  }

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"'
          i += 1
          continue
        }
        inQuotes = false
        continue
      }
      field += char
      continue
    }
    if (char === '"') {
      inQuotes = true
      continue
    }
    if (char === delimiter) {
      pushField()
      continue
    }
    if (char === '\r') {
      if (source[i + 1] === '\n') i += 1
      pushRow()
      continue
    }
    if (char === '\n') {
      pushRow()
      continue
    }
    field += char
  }
  if (field.length > 0 || row.length > 0) pushRow()

  const headers = rows.shift() ?? []
  const nonEmptyRows = rows.filter((cells) => !(cells.length === 1 && cells[0] === ''))
  return { headers, rows: nonEmptyRows, delimiter }
}

/** 单元格转义：含分隔符/引号/换行时用双引号包裹，内部 `"` 双写。 */
export function escapeCsvField(value: string, delimiter: CsvDelimiter = ','): string {
  const needsQuote = value.includes('"') || value.includes('\n') || value.includes('\r') || value.includes(delimiter)
  if (!needsQuote) return value
  return `"${value.replaceAll('"', '""')}"`
}
