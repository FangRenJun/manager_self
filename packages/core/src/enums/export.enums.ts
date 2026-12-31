export const EXPORT_JOB_STATUSES = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
] as const
export type ExportJobStatus = (typeof EXPORT_JOB_STATUSES)[number]

export const PACK_EXPORT_TYPES = ['full', 'changes'] as const
export type PackExportType = (typeof PACK_EXPORT_TYPES)[number]
