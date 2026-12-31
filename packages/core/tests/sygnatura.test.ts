import { describe, expect, it, vi } from 'vitest'

import type { CodeCounter, SygnaturaTransactionPort } from '../src/types'
import {
  allocateSygnatura,
  formatSygnatura,
  parseSygnatura,
  resolveSygnatura,
  SygnaturaDigitsError,
  SygnaturaDuplicateError,
} from '../src/validation'

type CounterKey = Pick<CodeCounter, 'template_id' | 'scope' | 'scope_ref_id' | 'prefix'>

const KEY: CounterKey = { template_id: '', scope: 'global', scope_ref_id: '', prefix: 'A-' }

function createPort(options: {
  current_seq?: number
  digits?: number
  taken?: string[]
} = {}): {
  port: SygnaturaTransactionPort
  writes: number[]
  digits: Array<number | undefined>
  readCounter: ReturnType<typeof vi.fn>
} {
  const taken = new Set(options.taken ?? [])
  const writes: number[] = []
  const digits: Array<number | undefined> = []
  const readCounter = vi.fn(async () => ({
    current_seq: options.current_seq ?? 0,
    digits: options.digits ?? 6,
  }))
  const port: SygnaturaTransactionPort = {
    readCounter,
    writeCounter: async (_key, seq, writeOptions) => {
      writes.push(seq)
      digits.push(writeOptions?.digits)
    },
    isSygnaturaTaken: async (sygnatura) => taken.has(sygnatura),
    withTransaction: async (fn) => fn(),
  }
  return { port, writes, digits, readCounter }
}

describe('T38-T40 sygnatura formatting and parsing', () => {
  it('pads sequence to digits', () => {
    expect(formatSygnatura('A-', 7, 6)).toBe('A-000007')
    expect(formatSygnatura('', 12, 4)).toBe('0012')
    expect(formatSygnatura('A', 7, 6, '-')).toBe('A-000007')
  })

  it('parses sequence back and rejects mismatched prefix', () => {
    expect(parseSygnatura('A-', 'A-000012')).toBe(12)
    expect(parseSygnatura('', '000012')).toBe(12)
    expect(parseSygnatura('A-', 'B-000012')).toBeNull()
    expect(parseSygnatura('A-', 'A-')).toBeNull()
    expect(parseSygnatura('A-', 'A-12x')).toBeNull()
  })
})

describe('T41/T42 resolveSygnatura', () => {
  it('allocates next sequence and skips taken values', () => {
    const result = resolveSygnatura({
      manualOverride: false,
      counter: { prefix: 'A-', current_seq: 4, digits: 6 },
      existingSygnaturas: ['A-000005', 'A-000006'],
    })
    expect(result).toEqual({
      sygnatura: 'A-000007',
      sygnatura_manual_override: false,
      current_seq: 7,
    })
  })

  it('keeps a manual value and sets override', () => {
    const result = resolveSygnatura({
      manualValue: 'M-001',
      manualOverride: false,
      counter: { prefix: 'A-', current_seq: 4, digits: 6 },
    })
    expect(result.sygnatura).toBe('M-001')
    expect(result.sygnatura_manual_override).toBe(true)
  })

  it('keeps current sygnatura when override already set', () => {
    const result = resolveSygnatura({
      manualOverride: true,
      currentSygnatura: 'X-9',
      counter: { prefix: 'A-', current_seq: 0, digits: 6 },
    })
    expect(result.sygnatura).toBe('X-9')
    expect(result.sygnatura_manual_override).toBe(true)
  })
})

describe('T68 allocateSygnatura digits 口径', () => {
  it('uses input digits for a new counter row', async () => {
    const { port, writes, digits } = createPort({ current_seq: 0, digits: 6 })
    const result = await allocateSygnatura(port, { counterKey: KEY, digits: 8 })
    expect(result.sygnatura).toBe('A-00000001')
    expect(result.current_seq).toBe(1)
    expect(writes).toEqual([1])
    expect(digits).toEqual([8])
  })

  it('ignores input digits when the counter row already exists', async () => {
    const { port, writes, digits } = createPort({ current_seq: 5, digits: 6 })
    const result = await allocateSygnatura(port, { counterKey: KEY, digits: 8 })
    expect(result.sygnatura).toBe('A-000006')
    expect(writes).toEqual([6])
    expect(digits).toEqual([6])
  })

  it('skips taken values inside the transaction', async () => {
    const { port, writes } = createPort({ current_seq: 4, taken: ['A-000005'] })
    const result = await allocateSygnatura(port, { counterKey: KEY })
    expect(result.sygnatura).toBe('A-000006')
    expect(writes).toEqual([6])
  })

  it('throws on out-of-range digits without writing', async () => {
    for (const digits of [0, 11, 6.5]) {
      const { port, writes, readCounter } = createPort({ current_seq: 0 })
      await expect(allocateSygnatura(port, { counterKey: KEY, digits })).rejects.toBeInstanceOf(
        SygnaturaDigitsError,
      )
      expect(writes).toEqual([])
      expect(readCounter).not.toHaveBeenCalled()
    }
  })

  it('rejects a duplicated manual value', async () => {
    const { port, writes } = createPort({ current_seq: 3, taken: ['M-001'] })
    await expect(
      allocateSygnatura(port, { counterKey: KEY, manualValue: 'M-001' }),
    ).rejects.toBeInstanceOf(SygnaturaDuplicateError)
    expect(writes).toEqual([])
  })

  it('accepts a fresh manual value without touching current_seq', async () => {
    const { port, writes } = createPort({ current_seq: 3 })
    const result = await allocateSygnatura(port, { counterKey: KEY, manualValue: 'M-002' })
    expect(result).toEqual({
      sygnatura: 'M-002',
      sygnatura_manual_override: true,
      current_seq: 3,
    })
    expect(writes).toEqual([])
  })
})
