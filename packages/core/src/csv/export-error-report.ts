import { escapeCsvField } from './parse'

export interface ExportReportIssue {
  code: string
  message: string
  field?: string | null
}

export interface ExportReportBlockedItem {
  product_id: string
  sygnatura?: string
  issues: ExportReportIssue[]
}

export const EXPORT_ERROR_HEADERS = ['product_id', 'sygnatura', 'field', 'code', 'message'] as const

/** 导出阻断明细 → 错误报告 CSV（UTF-8 BOM 开头，Excel 友好）。 */
export function buildExportErrorReportCsv(blocked: ExportReportBlockedItem[]): string {
  const lines = [EXPORT_ERROR_HEADERS.join(',')]
  for (const item of blocked) {
    for (const issue of item.issues) {
      lines.push(
        [
          item.product_id,
          item.sygnatura ?? '',
          issue.field ?? '',
          issue.code,
          issue.message,
        ]
          .map((value) => escapeCsvField(String(value ?? '')))
          .join(','),
      )
    }
  }
  return `﻿${lines.join('\r\n')}\r\n`
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0')
}

/** `export_errors_YYYYMMDD_HHmmss.csv`（本地时间）。 */
export function exportErrorFileName(date: Date = new Date()): string {
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `export_errors_${day}_${time}.csv`
}
