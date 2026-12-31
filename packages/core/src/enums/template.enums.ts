export const TEMPLATE_FIELD_POLICIES = [
  'prefill',
  'must_fill',
  'default_value',
  'prefix_auto',
  'profile_ref',
  'empty',
] as const
export type TemplateFieldPolicy = (typeof TEMPLATE_FIELD_POLICIES)[number]

export const TEMPLATE_TYPES = ['manufacturer', 'category', 'global'] as const
export type TemplateType = (typeof TEMPLATE_TYPES)[number]
