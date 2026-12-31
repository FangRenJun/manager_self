import type { CodeCounter } from './template.types'
import type { CategoryParamDef } from './template.types'

export type ValidationSeverity = 'error' | 'warning'

export type ValidationIssueCode =
  | 'REQUIRED_MISSING'
  | 'INPUT_INVALID'
  | 'NAME_TOO_LONG'
  | 'SYGNATURA_TOO_LONG'
  | 'SYGNATURA_DUPLICATE'
  | 'PRICE_INVALID'
  | 'PRICE_PRECISION_INVALID'
  | 'GTIN_INVALID'
  | 'GTIN_CHECKSUM_INVALID'
  | 'MANUFACTURER_CODE_TOO_LONG'
  | 'CATEGORY_PARAM_UNKNOWN'
  | 'CATEGORY_PARAM_REQUIRED_MISSING'
  | 'CATEGORY_PARAM_TYPE_INVALID'
  | 'CATEGORY_PARAM_VALUE_NOT_ALLOWED'
  | 'CATEGORY_PARAM_MULTI_DUPLICATE'
  | 'SAFETY_INFO_MISSING'
  | 'SAFETY_NOT_CONFIRMED'
  | 'PROFILE_MISSING'
  | 'PROFILE_IN_USE'
  | 'ASSET_LIMIT_EXCEEDED'
  | 'ASSET_THUMBNAIL_COUNT_INVALID'
  | 'ASSET_ORDER_DUPLICATE'
  | 'ASSET_SOURCE_MISSING'
  | 'ASSET_TOO_LARGE'
  | 'ASSET_UNSUPPORTED_TYPE'
  | 'ENTITY_DELETED'
  | 'STATUS_TRANSITION_INVALID'
  | 'TEMPLATE_FORBIDDEN_FIELD'
  | 'TEMPLATE_FORBIDDEN_DEFAULT'
  | 'TEMPLATE_DEFAULTS_INVALID'
  | 'TEMPLATE_POLICY_NOT_ALLOWED'
  | 'TEMPLATE_UNKNOWN_FIELD'
  | 'TEMPLATE_PROFILE_REF_INVALID'
  | 'TEMPLATE_PRIORITY_INVALID'
  | 'CATEGORY_CHANGED_PARAMS_STALE'
  | 'SYNC_BLOCKED_BY_CONFLICT'
  | 'CSV_MAPPING_INVALID'
  | 'EXPORT_VALIDATION_FAILED'

export interface ValidationIssue {
  code: ValidationIssueCode
  field?: string
  message: string
  severity: ValidationSeverity
  context?: Record<string, unknown>
}

export interface ValidationResult {
  ok: boolean
  issues: ValidationIssue[]
}

export interface ProductValidationContext {
  existingSygnaturas?: string[]
  profileExists?: (id: string) => boolean
  defsByCategory?: Record<string, CategoryParamDef[]>
  stage: 'draft' | 'ready' | 'export'
}

export interface TemplateValidationContext {
  profileExists?: (id: string) => boolean
  safetyInfoTemplateExists?: (id: string) => boolean
  categoryExists?: (id: string) => boolean
  defsByCategory?: Record<string, CategoryParamDef[]>
}

export interface ExportValidationContext
  extends Pick<ProductValidationContext, 'profileExists'> {
  defsByCategory: Record<string, CategoryParamDef[]>
  templateId?: string
}

export interface ExportValidationResult {
  ok: boolean
  passed: string[]
  blocked: Array<{ product_id: string; sygnatura: string; issues: ValidationIssue[] }>
  warnings_count: number
  warnings: ValidationIssue[]
  issues: ValidationIssue[]
}

export interface SygnaturaTransactionPort {
  readCounter(
    key: Pick<CodeCounter, 'template_id' | 'scope' | 'scope_ref_id' | 'prefix'>,
  ): Promise<Pick<CodeCounter, 'current_seq' | 'digits'>>
  writeCounter(
    key: Pick<CodeCounter, 'template_id' | 'scope' | 'scope_ref_id' | 'prefix'>,
    seq: number,
    options?: { digits?: number },
  ): Promise<void>
  isSygnaturaTaken(sygnatura: string): Promise<boolean>
  withTransaction<T>(fn: () => Promise<T>): Promise<T>
}
