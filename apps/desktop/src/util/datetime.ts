/**
 * 表格时间展示统一格式化：ISO 字符串 → 本地时间 YYYY-MM-DD HH:mm:ss。
 * 空值显示破折号；无法解析的值原样返回，便于排查脏数据。
 */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  )
}
