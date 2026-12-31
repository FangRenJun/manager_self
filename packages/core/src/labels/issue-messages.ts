import type { ValidationIssueCode } from '../types/validation.types'

/** 所有 `ValidationIssueCode` 的中文兜底文案；`Record` 强制穷举，新增码未补文案会编译失败。 */
export const ISSUE_MESSAGES: Record<ValidationIssueCode, string> = {
  REQUIRED_MISSING: '必填字段未填写',
  INPUT_INVALID: '入参不合法',
  NAME_TOO_LONG: '标题超过 75 字符',
  SYGNATURA_TOO_LONG: '内部标识超过 100 字符',
  SYGNATURA_DUPLICATE: '内部标识已存在',
  PRICE_INVALID: '价格不合法',
  PRICE_PRECISION_INVALID: '价格小数位超过 2 位',
  GTIN_INVALID: 'GTIN 必须为 8/12/13/14 位数字',
  GTIN_CHECKSUM_INVALID: 'GTIN 校验位不符（仅提示）',
  MANUFACTURER_CODE_TOO_LONG: '制造商代码超过 45 字符',
  CATEGORY_PARAM_UNKNOWN: '类目参数不属于当前类目',
  CATEGORY_PARAM_REQUIRED_MISSING: '必填类目参数未填写',
  CATEGORY_PARAM_TYPE_INVALID: '类目参数类型不合法',
  CATEGORY_PARAM_VALUE_NOT_ALLOWED: '类目参数值不在允许范围',
  CATEGORY_PARAM_MULTI_DUPLICATE: '多选类目参数存在重复值',
  SAFETY_INFO_MISSING: '安全信息未填写',
  SAFETY_NOT_CONFIRMED: '安全信息尚未人工确认',
  PROFILE_MISSING: '制造商或负责人档案未选择',
  PROFILE_IN_USE: '档案仍被商品引用，无法删除',
  ASSET_LIMIT_EXCEEDED: '图片数量超过 16 张',
  ASSET_THUMBNAIL_COUNT_INVALID: '缩略图必须且仅有一张',
  ASSET_ORDER_DUPLICATE: '图片排序不合法',
  ASSET_SOURCE_MISSING: '缺少图片来源',
  ASSET_TOO_LARGE: '图片超过 20MB 上限',
  ASSET_UNSUPPORTED_TYPE: '图片类型不受支持（仅 png/jpg/jpeg/webp）',
  ENTITY_DELETED: '实体已删除',
  STATUS_TRANSITION_INVALID: '不允许的状态迁移',
  TEMPLATE_FORBIDDEN_FIELD: '模板不可设置系统字段',
  TEMPLATE_FORBIDDEN_DEFAULT: '模板默认值包含禁区字段',
  TEMPLATE_DEFAULTS_INVALID: '模板默认值类型或范围非法',
  TEMPLATE_POLICY_NOT_ALLOWED: '该字段不支持此模板策略',
  TEMPLATE_UNKNOWN_FIELD: '模板包含未知字段',
  TEMPLATE_PROFILE_REF_INVALID: '模板档案引用缺失或不存在',
  TEMPLATE_PRIORITY_INVALID: '模板优先级必须为非负整数',
  CATEGORY_CHANGED_PARAMS_STALE: '切换类目后存在待处理参数',
  SYNC_BLOCKED_BY_CONFLICT: '存在未解决冲突，同步被阻塞',
  CSV_MAPPING_INVALID: 'CSV 字段映射目标非法',
  EXPORT_VALIDATION_FAILED: '导出前强制校验未通过',
}

export function formatIssueMessageByCode(code: ValidationIssueCode): string {
  return ISSUE_MESSAGES[code]
}

/** 优先使用问题自带文案，缺失时回退到中文映射。 */
export function formatIssueMessage(issue: { code: ValidationIssueCode; message?: string }): string {
  return issue.message && issue.message.trim().length > 0 ? issue.message : ISSUE_MESSAGES[issue.code]
}
