import type {
  ValidationIssue,
  ValidationIssueCode,
  ValidationResult,
  ValidationSeverity,
} from '../types'

export function makeIssue(
  code: ValidationIssueCode,
  message: string,
  options: { field?: string; severity?: ValidationSeverity; context?: Record<string, unknown> } = {},
): ValidationIssue {
  const issue: ValidationIssue = { code, message, severity: options.severity ?? 'error' }
  if (options.field !== undefined) issue.field = options.field
  if (options.context !== undefined) issue.context = options.context
  return issue
}

/** `ok` 只由 error 决定；warning 不阻塞。 */
export function toResult(issues: ValidationIssue[]): ValidationResult {
  return { ok: !issues.some((issue) => issue.severity === 'error'), issues }
}

export function isEmptyValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0)
  )
}
