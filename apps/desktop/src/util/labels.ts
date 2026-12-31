import { h } from 'vue'

import { formatFieldLabel } from '@allegro/core/labels'

export interface FieldLabelParts {
  pl: string
  zh: string
}

/** 把 `中文：波兰语` 拆成两段；无全角冒号时整段作为波兰语。 */
export function fieldLabelParts(field: string): FieldLabelParts {
  const text = formatFieldLabel(field)
  const index = text.indexOf('：')
  if (index < 0) return { pl: text, zh: '' }
  return { zh: text.slice(0, index), pl: text.slice(index + 1) }
}

/** 表头统一两行：第一行中文 + 全角冒号，第二行波兰语。 */
export function twoLineHeader(field: string) {
  return () => {
    const parts = fieldLabelParts(field)
    return h('div', { class: 'flex flex-col leading-tight' }, [
      h('span', null, `${parts.zh || parts.pl}：`),
      h('span', { class: 'text-xs font-normal text-neutral-500' }, parts.zh ? parts.pl : ''),
    ])
  }
}
