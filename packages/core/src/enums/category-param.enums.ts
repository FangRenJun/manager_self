export const CATEGORY_PARAM_VALUE_TYPES = [
  'string',
  'number',
  'enum',
  'multi_enum',
  'boolean',
] as const
export type CategoryParamValueType = (typeof CATEGORY_PARAM_VALUE_TYPES)[number]
