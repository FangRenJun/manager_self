import type { CodeCounter } from '../types'

export interface ResolveSygnaturaInput {
  manualValue?: string | null
  manualOverride: boolean
  currentSygnatura?: string
  counter: Pick<CodeCounter, 'prefix' | 'current_seq' | 'digits'>
  existingSygnaturas?: string[]
}

export interface ResolvedSygnatura {
  sygnatura: string
  sygnatura_manual_override: boolean
  current_seq: number
}

export function formatSygnatura(prefix: string, seq: number, digits: number, separator = ''): string {
  return `${prefix}${separator}${String(seq).padStart(digits, '0')}`
}

/** 从完整 `sygnatura` 反解序号；前缀不符或尾部非纯数字返回 null。 */
export function parseSygnatura(prefix: string, sygnatura: string): number | null {
  if (!sygnatura.startsWith(prefix)) return null
  const rest = sygnatura.slice(prefix.length)
  if (!/^\d+$/.test(rest)) return null
  const value = Number(rest)
  return Number.isSafeInteger(value) ? value : null
}

/**
 * 纯函数：给定计数器状态与既有编号，产出下一次写入的 `sygnatura`。
 * 手工值优先并置 `sygnatura_manual_override=true`；自动编号跳过已占用值。
 */
export function resolveSygnatura(input: ResolveSygnaturaInput): ResolvedSygnatura {
  const { manualOverride, currentSygnatura, counter, existingSygnaturas = [] } = input
  const manual = input.manualValue?.trim() ?? ''

  if (manual) {
    return {
      sygnatura: manual,
      sygnatura_manual_override: true,
      current_seq: counter.current_seq,
    }
  }

  if (manualOverride && currentSygnatura) {
    return {
      sygnatura: currentSygnatura,
      sygnatura_manual_override: true,
      current_seq: counter.current_seq,
    }
  }

  const taken = new Set(existingSygnaturas)
  let seq = Math.max(0, counter.current_seq) + 1
  let candidate = formatSygnatura(counter.prefix, seq, counter.digits)

  for (let guard = 0; taken.has(candidate); guard += 1) {
    if (guard > 1_000_000) throw new Error('SYGNATURA_DUPLICATE: 无法分配可用编号')
    seq += 1
    candidate = formatSygnatura(counter.prefix, seq, counter.digits)
  }

  return {
    sygnatura: candidate,
    sygnatura_manual_override: false,
    current_seq: seq,
  }
}
