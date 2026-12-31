export const LISTING_DELIVERY_METHODS = [
  'courier',
  'parcel_locker',
  'pickup_point',
  'store_pickup',
] as const
export type ListingDeliveryMethod = (typeof LISTING_DELIVERY_METHODS)[number]

export const LISTING_PAYMENT_METHODS = [
  'bank_transfer',
  'payu',
  'allegro_finance',
  'cash_on_delivery',
] as const
export type ListingPaymentMethod = (typeof LISTING_PAYMENT_METHODS)[number]

/** 发货时效，Phase 4 对照 Allegro 实际取值复核。 */
export const LISTING_SHIPPING_TIMES = ['24h', '48h', '72h', 'five_days'] as const
export type ListingShippingTime = (typeof LISTING_SHIPPING_TIMES)[number]

/** 退货期限，Phase 4 对照 Allegro 实际取值复核。 */
export const LISTING_RETURN_PERIODS = ['14d', '30d', '60d', 'no_return'] as const
export type ListingReturnPeriod = (typeof LISTING_RETURN_PERIODS)[number]

/** 发货国，Phase 4 对照 Allegro 实际市场列表复核。 */
export const LISTING_SHIP_FROM_COUNTRIES = ['PL', 'CZ', 'SK', 'HU', 'DE'] as const
export type ListingShipFromCountry = (typeof LISTING_SHIP_FROM_COUNTRIES)[number]
