export interface FieldLabel {
  pl: string
  zh: string
}

export const FIELD_LABELS: Record<string, FieldLabel> = {
  // 商品字段
  name: { pl: 'Tytuł', zh: '标题' },
  sygnatura: { pl: 'Sygnatura', zh: '卖家自定义货号' },
  sygnatura_manual_override: { pl: 'Ręczne nadpisanie Sygnatury', zh: '手动覆盖内部标识' },
  category_id: { pl: 'Kategoria główna', zh: '主类目' },
  category_path: { pl: 'Kategoria', zh: '类目路径' },
  offer_product_mode: { pl: 'Produkty w ofercie', zh: '商品数量模式' },
  gtin: { pl: 'EAN (GTIN)', zh: 'GTIN/EAN' },
  brand: { pl: 'Marka', zh: '品牌' },
  condition: { pl: 'Stan', zh: '商品状况' },
  manufacturer_code: { pl: 'Kod producenta', zh: '制造商代码' },
  package_condition: { pl: 'Stan opakowania', zh: '包装状况' },
  price: { pl: 'Cena', zh: '价格' },
  stock: { pl: 'Ilość', zh: '库存' },
  description: { pl: 'Opis przedmiotu', zh: '商品描述' },
  description_language: { pl: 'Język uzupełniania oferty', zh: '描述语言' },
  safety_info: { pl: 'Informacje o bezpieczeństwie', zh: '安全信息' },
  safety_info_confirmed: { pl: 'Potwierdzenie informacji o bezpieczeństwie', zh: '安全信息确认' },
  manufacturer_profile_id: { pl: 'Dane producenta', zh: '制造商信息' },
  responsible_person_profile_id: { pl: 'Osoba odpowiedzialna', zh: '负责人' },
  category_params: { pl: 'Parametry', zh: '类目参数' },
  listing_settings: { pl: 'Ustawienia oferty', zh: '上架设置' },
  product_status: { pl: 'Status', zh: '商品状态' },
  manufacturer_snapshot: { pl: 'Migawka danych producenta', zh: '制造商快照' },
  responsible_person_snapshot: { pl: 'Migawka danych osoby odpowiedzialnej', zh: '负责人快照' },
  product_id: { pl: 'Product ID', zh: '商品 ID' },
  created_at: { pl: 'Data utworzenia', zh: '创建时间' },
  updated_at: { pl: 'Data aktualizacji', zh: '更新时间' },
  deleted_at: { pl: 'Data usunięcia', zh: '删除时间' },

  // 模板
  template_id: { pl: 'Identyfikator szablonu', zh: '模板 ID' },
  template_name: { pl: 'Nazwa szablonu', zh: '模板名称' },
  template_type: { pl: 'Typ szablonu', zh: '模板类型' },
  priority: { pl: 'Priorytet', zh: '优先级' },
  match_rules: { pl: 'Reguły dopasowania', zh: '匹配规则' },
  defaults: { pl: 'Domyślne wartości', zh: '默认值' },
  category_defaults: { pl: 'Domyślne wartości kategorii', zh: '类目默认值' },
  field_policies: { pl: 'Polityki pól', zh: '字段策略' },
  safety_info_template_id: { pl: 'Szablon informacji o bezpieczeństwie', zh: '安全信息模板' },
  version: { pl: 'Wersja', zh: '版本' },
  sygnatura_prefix: { pl: 'Prefiks Sygnatury', zh: '内部标识前缀' },
  sygnatura_digits: { pl: 'Liczba cyfr Sygnatury', zh: '内部标识位数' },

  // 档案
  profile_id: { pl: 'Identyfikator profilu', zh: '档案 ID' },
  profile_name: { pl: 'Nazwa', zh: '名称' },
  address_line: { pl: 'Adres', zh: '地址' },
  postal_city: { pl: 'Kod pocztowy i miasto', zh: '邮编城市' },
  country: { pl: 'Kraj', zh: '国家' },
  email: { pl: 'E-mail', zh: '邮箱' },
  phone: { pl: 'Telefon', zh: '电话' },

  // 安全信息模板
  category_scope: { pl: 'Zakres kategorii', zh: '类目范围' },
  content_pl: { pl: 'Treść informacji o bezpieczeństwie', zh: '安全信息内容' },
  requires_manual_confirm: { pl: 'Wymaga ręcznego potwierdzenia', zh: '需要人工确认' },

  // 图片
  asset_id: { pl: 'Identyfikator zdjęcia', zh: '图片 ID' },
  file_path: { pl: 'Ścieżka pliku', zh: '文件路径' },
  url: { pl: 'URL', zh: '链接' },
  checksum: { pl: 'Suma kontrolna', zh: '校验和' },
  size: { pl: 'Rozmiar', zh: '大小' },
  sort_order: { pl: 'Kolejność', zh: '排序' },
  is_thumbnail: { pl: 'Miniatura', zh: '缩略图' },
  is_ai_generated: { pl: 'Wygenerowane przez AI', zh: 'AI 生成' },
  needs_ai_watermark: { pl: 'Wymaga znaku wodnego AI', zh: '需要 AI 水印' },

  //配送与付款
  delivery_method: { pl: 'Sposób dostawy', zh: '配送方式' },
  payment_method: { pl: 'Płatność', zh: '付款方式' },
  shipping_time: { pl: 'Czas wysyłki', zh: '发货时效' },
  return_period: { pl: 'Zwrot', zh: '退货期限' },
  shipping_country: { pl: 'Wysyłka z', zh: '发货国' },
  payment_notes: { pl: 'Uwagi do płatności', zh: '付款说明' },
  shipping_price_list: { pl: 'Cennik dostawy', zh: '运费价目表' },
  shipping_address: { pl: 'Magazyn', zh: '发货地址' },
  return_address: { pl: 'Adres zwrotu', zh: '退货地址' },
}

export function formatFieldLabel(field: string): string {
  const label = FIELD_LABELS[field]
  if (!label) return field
  return label.zh ? `${label.zh}：${label.pl}` : label.pl
}
