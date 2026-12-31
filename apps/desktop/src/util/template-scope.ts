import type { TemplateType } from '@allegro/core'

/** UI 只暴露两档作用域；`manufacturer` 旧值按「通用」处理，DB 枚举与 CHECK 不动。 */
export type TemplateScope = 'global' | 'category'

export const TEMPLATE_SCOPES: TemplateScope[] = ['global', 'category']

export function templateScopeOf(value: TemplateType): TemplateScope {
  return value === 'category' ? 'category' : 'global'
}

export function formatTemplateScope(value: TemplateType): string {
  return templateScopeOf(value) === 'category' ? '类目模板（category）' : '通用模板（global）'
}
