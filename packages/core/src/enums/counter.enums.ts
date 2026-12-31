export const COUNTER_SCOPES = ['template', 'manufacturer', 'global'] as const
export type CounterScope = (typeof COUNTER_SCOPES)[number]
