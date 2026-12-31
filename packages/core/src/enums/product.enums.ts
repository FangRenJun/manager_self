export const PRODUCT_STATUSES = ['draft', 'ready', 'exported', 'archived'] as const
export type ProductStatus = (typeof PRODUCT_STATUSES)[number]

export const OFFER_PRODUCT_MODES = ['single', 'multi'] as const
export type OfferProductMode = (typeof OFFER_PRODUCT_MODES)[number]

export const CONDITIONS = ['new', 'used', 'refurbished', 'damaged'] as const
export type Condition = (typeof CONDITIONS)[number]

export const PACKAGE_CONDITIONS = ['original', 'damaged', 'missing'] as const
export type PackageCondition = (typeof PACKAGE_CONDITIONS)[number]

export const DESCRIPTION_LANGUAGES = ['polski'] as const
export type DescriptionLanguage = (typeof DESCRIPTION_LANGUAGES)[number]
