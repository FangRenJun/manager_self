import type { FieldLabel } from './field-labels'

export const ENUM_OPTION_LABELS: Record<string, Record<string, FieldLabel>> = {
  condition: {
    new: { pl: 'Nowy', zh: '全新' },
    used: { pl: 'Używany', zh: '二手' },
    refurbished: { pl: 'Odnowiony', zh: '翻新' },
    damaged: { pl: 'Uszkodzony', zh: '有瑕疵' },
  },
  offer_product_mode: {
    single: { pl: 'Pojedyncza sztuka', zh: '单件' },
    multi: { pl: 'Wiele sztuk w jednej ofercie', zh: '多件一份报价' },
  },
  product_status: {
    draft: { pl: 'Szkic', zh: '草稿' },
    ready: { pl: 'Gotowy', zh: '可导出' },
    exported: { pl: 'Wyeksportowany', zh: '已导出' },
    archived: { pl: 'Zarchiwizowany', zh: '已归档' },
  },
  template_field_policy: {
    prefill: { pl: 'Wstępne wypełnienie', zh: '预填' },
    must_fill: { pl: 'Wymagane ręcznie', zh: '必须手填' },
    default_value: { pl: 'Wartość domyślna', zh: '默认值' },
    prefix_auto: { pl: 'Prefiks + automatyczny numer', zh: '前缀+自动编号' },
    profile_ref: { pl: 'Odwołanie do profilu', zh: '档案引用' },
    empty: { pl: 'Puste', zh: '留空' },
  },
  template_type: {
    manufacturer: { pl: 'Producent', zh: '制造商' },
    category: { pl: 'Kategoria', zh: '类目' },
    global: { pl: 'Globalny', zh: '全局' },
  },
  // package_condition 与 description_language 取值暂定，Phase 4 前对照 Allegro 实际模板复核；变更需写 DDL 迁移
  package_condition: {
    original: { pl: 'Oryginalne', zh: '原装' },
    damaged: { pl: 'Uszkodzone', zh: '破损' },
    missing: { pl: 'Brak', zh: '缺失' },
  },
  description_language: {
    polski: { pl: 'Polski', zh: '波兰语' },
  },
  conflict_resolution: {
    keep_local: { pl: 'Zachowaj lokalne', zh: '保留本机' },
    keep_remote: { pl: 'Zachowaj zdalne', zh: '保留对端' },
    manual: { pl: 'Ręczne scalenie', zh: '手动合并' },
  },
  // 上架设置固定项：波兰语为暂拟文案，Phase 4 对照 Allegro 后台复核
  listing_delivery_method: {
    courier: { pl: 'Kurier', zh: '快递' },
    parcel_locker: { pl: 'Paczkomat', zh: '快递柜（Phase 4 复核）' },
    pickup_point: { pl: 'Punkt odbioru', zh: '自提点（Phase 4 复核）' },
    store_pickup: { pl: 'Odbiór w sklepie', zh: '门店自提（Phase 4 复核）' },
  },
  listing_payment_method: {
    bank_transfer: { pl: 'Przelew bankowy', zh: '银行转账（Phase 4 复核）' },
    payu: { pl: 'PayU', zh: 'PayU（Phase 4 复核）' },
    allegro_finance: { pl: 'Allegro Finanse', zh: 'Allegro 支付（Phase 4 复核）' },
    cash_on_delivery: { pl: 'Płatność za pobraniem', zh: '货到付款（Phase 4 复核）' },
  },
  listing_shipping_time: {
    '24h': { pl: '24 godziny', zh: '24 小时' },
    '48h': { pl: '48 godzin', zh: '48 小时' },
    '72h': { pl: '72 godziny', zh: '72 小时（Phase 4 复核）' },
    five_days: { pl: '5 dni', zh: '5 天（Phase 4 复核）' },
  },
  listing_return_period: {
    '14d': { pl: '14 dni', zh: '14 天' },
    '30d': { pl: '30 dni', zh: '30 天（Phase 4 复核）' },
    '60d': { pl: '60 dni', zh: '60 天（Phase 4 复核）' },
    no_return: { pl: 'Brak zwrotu', zh: '不支持退货（Phase 4 复核）' },
  },
  listing_ship_from_country: {
    PL: { pl: 'Polska', zh: '波兰' },
    CZ: { pl: 'Czechy', zh: '捷克（Phase 4 复核）' },
    SK: { pl: 'Słowacja', zh: '斯洛伐克（Phase 4 复核）' },
    HU: { pl: 'Węgry', zh: '匈牙利（Phase 4 复核）' },
    DE: { pl: 'Niemcy', zh: '德国（Phase 4 复核）' },
  },
}

export function formatEnumOption(enumName: string, value: string): string {
  const item = ENUM_OPTION_LABELS[enumName]?.[value]
  if (!item) return value
  return item.zh ? `${item.pl}：${item.zh}` : item.pl
}
