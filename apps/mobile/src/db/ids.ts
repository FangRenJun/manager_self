const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/**
 * 26 位 ULID（48 位时间 + 80 位随机），零依赖，满足 core `ulidSchema` 约束。
 * 移动端不引第三方 ulid 包（02 §3.3 依赖白名单）。
 */
export function ulid(now = Date.now()): string {
  let time = ''
  let remaining = Math.floor(now)
  for (let index = 0; index < 10; index += 1) {
    time = CROCKFORD[remaining % 32] + time
    remaining = Math.floor(remaining / 32)
  }

  const random = new Uint8Array(16)
  crypto.getRandomValues(random)
  let randomPart = ''
  let buffer = 0
  let bits = 0
  for (const byte of random) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 5) {
      randomPart += CROCKFORD[(buffer >>> (bits - 5)) & 31]
      bits -= 5
    }
  }

  return `${time}${randomPart}`.slice(0, 26)
}

/** `prod_` 前缀与桌面 `productWriteService` 保持一致，避免同步后 ID 风格分裂。 */
export function newProductId(now = Date.now()): string {
  return `prod_${now.toString(36)}${ulid(now).slice(-6).toLowerCase()}`
}
