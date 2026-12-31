import type {
  CategoryParamValueType,
  CounterScope,
  TemplateFieldPolicy,
  TemplateType,
} from '../enums'
import type { CategoryParams } from './product.types'

export interface CategoryParamDef {
  param_id: string
  category_id: string
  label_pl: string
  label_zh: string | null
  value_type: CategoryParamValueType
  required: boolean
  allowed_values: string[] | null
  sort_order: number
}

export interface TemplateMatchRules {
  category_ids?: string[]
  brand?: string[]
  sygnatura_prefixes?: string[]
  name_keywords?: string[]
}

export interface ProductTemplate {
  template_id: string
  name: string
  template_type: TemplateType
  priority: number
  match_rules: TemplateMatchRules
  defaults: Record<string, unknown>
  category_defaults: Record<string, CategoryParams>
  field_policies: Record<string, TemplateFieldPolicy>
  manufacturer_profile_id: string | null
  responsible_person_profile_id: string | null
  safety_info_template_id: string | null
  version: number
  created_at: string
  updated_at: string
}

export interface CodeCounter {
  template_id: string
  scope: CounterScope
  scope_ref_id: string
  prefix: string
  current_seq: number
  digits: number
  updated_at: string
}
