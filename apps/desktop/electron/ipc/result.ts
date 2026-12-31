import type { ValidationIssue } from '@allegro/core'

export type IpcResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string; issues?: ValidationIssue[] }

function toFailure(error: unknown): { ok: false; code: string; message: string; issues?: ValidationIssue[] } {
  const code = error instanceof Error && 'code' in error ? String((error as { code: unknown }).code) : 'INTERNAL_ERROR'
  const issues =
    error instanceof Error && 'issues' in error
      ? ((error as { issues?: ValidationIssue[] }).issues ?? [])
      : undefined
  console.error(`[ipc] ${code}:`, error)
  return {
    ok: false,
    code,
    message: error instanceof Error ? error.message : String(error),
    issues: issues && issues.length > 0 ? issues : undefined,
  }
}

export function wrap<T>(fn: () => T): IpcResult<T> {
  try {
    return { ok: true, data: fn() }
  } catch (error) {
    return toFailure(error)
  }
}

export async function wrapAsync<T>(fn: () => Promise<T>): Promise<IpcResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (error) {
    return toFailure(error)
  }
}
