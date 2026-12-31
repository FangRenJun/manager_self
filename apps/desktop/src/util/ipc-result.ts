import type { IpcResult, ValidationIssueView } from '../api'

export class IpcError extends Error {
  readonly code: string
  readonly issues: ValidationIssueView[]

  constructor(code: string, message: string, issues: ValidationIssueView[] = []) {
    super(message)
    this.name = 'IpcError'
    this.code = code
    this.issues = issues
  }
}

/** 解包 IPC 信封；失败抛 `IpcError`（保留 code 与 issues）。 */
export function unwrap<T>(result: IpcResult<T>): T {
  if (result.ok) return result.data
  throw new IpcError(result.code, result.message, result.issues ?? [])
}
