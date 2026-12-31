import { escapeCsvField } from './parse'

export interface ImportRowIssue {
  /** CSV 文件行号（表头为第 1 行）。 */
  row: number
  /** CSV 列名原文。 */
  csv_column: string
  /** 内部字段名；无法归属时为空。 */
  field?: string | null
  code: string
  message: string
  raw_value?: string
}

export const IMPORT_ERROR_HEADERS = ['row', 'csv_column', 'field', 'code', 'message', 'raw_value'] as const

/** UTF-8 BOM 开头，便于 Excel 正确识别波兰语。 */
export function buildImportErrorReportCsv(issues: ImportRowIssue[]): string {
  const lines = [IMPORT_ERROR_HEADERS.join(',')]
  for (const issue of issues) {
    lines.push(
      [
        String(issue.row),
        issue.csv_column,
        issue.field ?? '',
        issue.code,
        issue.message,
        issue.raw_value ?? '',
      ]
        .map((value) => escapeCsvField(value))
        .join(','),
    )
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0')
}

/** `import_errors_YYYYMMDD_HHmmss.csv`（本地时间）。 */
export function importErrorFileName(date: Date = new Date()): string {
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `import_errors_${day}_${time}.csv`
}
