import { describe, expect, it } from 'vitest'

import type { Product } from '../src/types'
import { assertTransition, canTransition } from '../src/validation'

const PRODUCT = { safety_info_confirmed: true } as Product
const UNCONFIRMED = { safety_info_confirmed: false } as Product

describe('T43/T44 status machine', () => {
  it('allows documented transitions', () => {
    expect(canTransition('draft', 'ready')).toBe(true)
    expect(canTransition('ready', 'exported')).toBe(true)
    expect(canTransition('exported', 'ready')).toBe(true)
    expect(canTransition('exported', 'archived')).toBe(true)
  })

  it('rejects forbidden transitions', () => {
    const forbidden: Array<[Parameters<typeof canTransition>[0], Parameters<typeof canTransition>[1]]> = [
      ['draft', 'exported'],
      ['draft', 'archived'],
      ['ready', 'archived'],
      ['exported', 'draft'],
      ['archived', 'ready'],
      ['archived', 'draft'],
    ]
    for (const [from, to] of forbidden) {
      expect(canTransition(from, to)).toBe(false)
      expect(
        assertTransition(from, to, PRODUCT).issues.map((issue) => issue.code),
      ).toContain('STATUS_TRANSITION_INVALID')
    }
  })

  it('blocks ready without safety confirmation', () => {
    const result = assertTransition('draft', 'ready', UNCONFIRMED)
    expect(result.ok).toBe(false)
    expect(result.issues.map((issue) => issue.code)).toEqual(['SAFETY_NOT_CONFIRMED'])
  })

  it('accepts ready when confirmed', () => {
    expect(assertTransition('draft', 'ready', PRODUCT).ok).toBe(true)
  })
})
