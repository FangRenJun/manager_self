import {
  DEFAULT_SYGNATURA_DIGITS,
  SYGNATURA_DIGITS_MAX,
  SYGNATURA_DIGITS_MIN,
} from '../constants'
import type { CodeCounter, SygnaturaTransactionPort } from '../types'
import { formatSygnatura } from './sygnatura'

export class SygnaturaDuplicateError extends Error {
  readonly code = 'SYGNATURA_DUPLICATE'

  constructor(sygnatura: string) {
    super(`SYGNATURA_DUPLICATE: ${sygnatura}`)
    this.name = 'SygnaturaDuplicateError'
  }
}

export class SygnaturaDigitsError extends RangeError {
  readonly code = 'SYGNATURA_DIGITS_INVALID'

  constructor(digits: unknown) {
    super(`SYGNATURA_DIGITS_INVALID: ${String(digits)}`)
    this.name = 'SygnaturaDigitsError'
  }
}

export interface AllocateSygnaturaInput {
  counterKey: Pick<CodeCounter, 'template_id' | 'scope' | 'scope_ref_id' | 'prefix'>
  digits?: number
  manualValue?: string | null
  current?: { sygnatura: string; sygnatura_manual_override: boolean }
}

export interface AllocatedSygnatura {
  sygnatura: string
  sygnatura_manual_override: boolean
  current_seq: number
}

/**
 * 事务内分配 `sygnatura`。
 * digits 口径：新建计数器行用入参（模板 `defaults.sygnatura_digits`，缺省 6）；
 * 已有行（`current_seq > 0`）忽略入参，以行内 `digits` 为准；入参越界直接抛错，不静默回退。
 */
export async function allocateSygnatura(
  port: SygnaturaTransactionPort,
  input: AllocateSygnaturaInput,
): Promise<AllocatedSygnatura> {
  const requestedDigits = input.digits ?? DEFAULT_SYGNATURA_DIGITS
  if (
    !Number.isInteger(requestedDigits) ||
    requestedDigits < SYGNATURA_DIGITS_MIN ||
    requestedDigits > SYGNATURA_DIGITS_MAX
  ) {
    throw new SygnaturaDigitsError(requestedDigits)
  }

  return port.withTransaction(async () => {
    const counter = await port.readCounter(input.counterKey)
    const effectiveDigits = counter.current_seq > 0 ? counter.digits : requestedDigits
    const manual = input.manualValue?.trim() ?? ''

    if (manual) {
      if (await port.isSygnaturaTaken(manual)) throw new SygnaturaDuplicateError(manual)
      return {
        sygnatura: manual,
        sygnatura_manual_override: true,
        current_seq: counter.current_seq,
      }
    }

    let seq = counter.current_seq + 1
    let candidate = formatSygnatura(input.counterKey.prefix, seq, effectiveDigits)

    for (let guard = 0; await port.isSygnaturaTaken(candidate); guard += 1) {
      if (guard > 1_000_000) throw new SygnaturaDuplicateError(candidate)
      seq += 1
      candidate = formatSygnatura(input.counterKey.prefix, seq, effectiveDigits)
    }

    await port.writeCounter(input.counterKey, seq, { digits: effectiveDigits })
    return {
      sygnatura: candidate,
      sygnatura_manual_override: false,
      current_seq: seq,
    }
  })
}
