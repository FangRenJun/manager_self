import type { ListingSettings } from '@allegro/core'

import type { ProductListFilter } from '../api'

/**
 * `products:list` 的入参必须转换成纯 JSON 对象：
 * Pinia state / Vue ref 都是 Proxy，直接传给 IPC 会抛
 * `An object could not be cloned.`。
 */
export function toPlainListFilter(filter: ProductListFilter): ProductListFilter {
  return {
    query: filter.query ?? '',
    status: filter.status ?? null,
    categoryId: filter.categoryId ?? null,
    includeDeleted: filter.includeDeleted === true,
    page: filter.page,
    pageSize: filter.pageSize,
  }
}

/**
 * 上架设置必须逐字段重建：从 Pinia 商品详情拿到的 `listing_settings` 是 reactive Proxy，
 * 其 `shipping_rates`/`warehouses`/`return_addresses` 的数组项也是 Proxy，直接进 IPC 会抛
 * `An object could not be cloned.`。这里连同数组项一起重建纯对象。
 */
export function toPlainListingSettings(
  value: ListingSettings | null | undefined,
): ListingSettings | null {
  if (!value) return null
  return {
    delivery_method: value.delivery_method ?? null,
    payment_method: value.payment_method ?? null,
    shipping_time: value.shipping_time ?? null,
    return_period: value.return_period ?? null,
    ship_from_country: value.ship_from_country ?? null,
    shipping_rates: (value.shipping_rates ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      price: item.price,
    })),
    warehouses: (value.warehouses ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      address_line: item.address_line,
      postal_city: item.postal_city,
      country: item.country,
    })),
    return_addresses: (value.return_addresses ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      address_line: item.address_line,
      postal_city: item.postal_city,
      country: item.country,
    })),
    payment_note: value.payment_note ?? null,
  }
}
