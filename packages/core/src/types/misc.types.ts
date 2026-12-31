import type { ExportJobStatus } from '../enums'

export interface ExportJob {
  job_id: string
  file_name: string
  file_path: string
  template_id: string | null
  template_version: number | null
  selected_count: number
  warnings_count: number
  status: ExportJobStatus
  error_message: string | null
  validation_snapshot: unknown
  created_at: string
  finished_at: string | null
}

export interface ImportMapping {
  mapping_id: string
  name: string
  encoding: 'utf-8' | 'utf-8-bom'
  delimiter: ',' | ';'
  header_signature: string[]
  field_map: Record<string, string>
  created_at: string
  updated_at: string
}

export interface AppSetting {
  key: string
  value: unknown
  updated_at: string
}
