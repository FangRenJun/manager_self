import { randomInt } from 'node:crypto'

import type { DatabaseSync } from 'node:sqlite'

import { ServiceError } from '../services/errors'
import { readSetting, writeSetting } from '../services/settingsService'

export interface PairTokenRecord {
  token: string
  expires_at: string
  used_at: string | null
  created_at: string
}

export type PairTokenFailure = 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'TOKEN_USED'

export const PAIR_TOKENS_KEY = 'sync.pair_tokens'
export const PAIR_TOKEN_TTL_MS = 5 * 60 * 1000
export const PAIR_TOKEN_DIGITS = 6

function readAll(db: DatabaseSync): PairTokenRecord[] {
  const stored = readSetting<PairTokenRecord[]>(db, PAIR_TOKENS_KEY)
  if (!Array.isArray(stored)) return []
  return stored
    .filter((item) => item && typeof item.token === 'string' && typeof item.expires_at === 'string')
    .map((item) => ({
      token: item.token,
      expires_at: item.expires_at,
      used_at: typeof item.used_at === 'string' ? item.used_at : null,
      created_at: typeof item.created_at === 'string' ? item.created_at : item.expires_at,
    }))
}

function isExpired(token: PairTokenRecord, nowMs: number): boolean {
  const expires = Date.parse(token.expires_at)
  return Number.isFinite(expires) && expires <= nowMs
}

/** 读取时清理过期项，避免越积越多。 */
function prune(db: DatabaseSync, nowMs: number): PairTokenRecord[] {
  const kept = readAll(db).filter((token) => !isExpired(token, nowMs))
  writeSetting(db, PAIR_TOKENS_KEY, kept)
  return kept
}

export function listPairTokens(db: DatabaseSync, now = Date.now()): PairTokenRecord[] {
  return prune(db, now)
}

function randomCode(exclude: Set<string>): string {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const code = String(randomInt(0, 10 ** PAIR_TOKEN_DIGITS)).padStart(PAIR_TOKEN_DIGITS, '0')
    if (!exclude.has(code)) return code
  }
  throw new ServiceError('INTERNAL_ERROR', '无法生成唯一配对码，请稍后重试')
}

export function generatePairToken(db: DatabaseSync, now = Date.now()): PairTokenRecord {
  const active = prune(db, now)
  const record: PairTokenRecord = {
    token: randomCode(new Set(active.map((item) => item.token))),
    expires_at: new Date(now + PAIR_TOKEN_TTL_MS).toISOString(),
    used_at: null,
    created_at: new Date(now).toISOString(),
  }
  writeSetting(db, PAIR_TOKENS_KEY, [...active, record])
  return record
}

export function revokePairToken(db: DatabaseSync, token: string, now = Date.now()): boolean {
  const active = prune(db, now)
  const next = active.filter((item) => item.token !== token)
  writeSetting(db, PAIR_TOKENS_KEY, next)
  return next.length !== active.length
}

export function revokeAllPairTokens(db: DatabaseSync, now = Date.now()): number {
  const active = prune(db, now)
  writeSetting(db, PAIR_TOKENS_KEY, [])
  return active.length
}

/** 一次性消费：不存在/已撤销 → `TOKEN_INVALID`，过期 → `TOKEN_EXPIRED`，已用 → `TOKEN_USED`。 */
export function consumePairToken(
  db: DatabaseSync,
  token: string,
  now = Date.now(),
): { ok: true; record: PairTokenRecord } | { ok: false; code: PairTokenFailure } {
  const all = readAll(db)
  const found = all.find((item) => item.token === token)
  if (!found) return { ok: false, code: 'TOKEN_INVALID' }
  if (isExpired(found, now)) {
    writeSetting(
      db,
      PAIR_TOKENS_KEY,
      all.filter((item) => !isExpired(item, now)),
    )
    return { ok: false, code: 'TOKEN_EXPIRED' }
  }
  if (found.used_at !== null) return { ok: false, code: 'TOKEN_USED' }

  const consumed: PairTokenRecord = { ...found, used_at: new Date(now).toISOString() }
  writeSetting(
    db,
    PAIR_TOKENS_KEY,
    all
      .filter((item) => !isExpired(item, now))
      .map((item) => (item.token === token ? consumed : item)),
  )
  return { ok: true, record: consumed }
}
