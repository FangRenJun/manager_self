const CHARS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** 生成 ULID（26 位 Crockford Base32）：10 位时间 + 16 位随机，满足 core schema 的 ULID 校验。 */
export function newUlid(): string {
  let time = Date.now()
  let timePart = ''
  for (let i = 0; i < 10; i += 1) {
    timePart = CHARS[time % 32] + timePart
    time = Math.floor(time / 32)
  }
  let randomPart = ''
  for (let i = 0; i < 16; i += 1) {
    randomPart += CHARS[Math.floor(Math.random() * 32)]
  }
  return timePart + randomPart
}
