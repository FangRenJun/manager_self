> **状态：历史设计稿，正文已作废，禁止用于实现。**
>
> 正文中的“6 项系统字段”“DDL 见 DOC_PATCH”“02 目录树未含 db/”“01 止于 §4.6”等均为历史描述，已与当前 00–03 不一致；所有定义以根目录 `00_SYSTEM_PROMPT.md`、`01_PRODUCT_SPEC.md`、`02_TECH_SPEC.md`、`03_IMPLEMENTATION_PLAN.md` 为准。
>
> 其中 `SYSTEM_FIELDS` 等枚举以 02 为准；合并引擎 base 已改为 `entity_field_snapshots`；删除改为软删除 `deleted_at`；创建/导入/状态变更写日志。最新实现依据以 `00_SYSTEM_PROMPT.md`、`01_PRODUCT_SPEC.md`、`02_TECH_SPEC.md`、`03_IMPLEMENTATION_PLAN.md` 为准。
>
> 技术栈描述（React / React Native / Expo / better-sqlite3）同样已过时：当前为 Vue 3 + Naive UI（桌面）、Capacitor + Vue 3（移动）、DDL 测试用 Node 内置 `node:sqlite`。

> 状态：**待确认，不含实现代码**。仅给设计稿（文件清单、类型/枚举、Zod Schema 清单、SQLite DDL、校验函数签名、合并引擎接口、测试清单）。
> 依据：`00_SYSTEM_PROMPT.md` → `02_TECH_SPEC.md` → `01_PRODUCT_SPEC.md` → `03_IMPLEMENTATION_PLAN.md`。
>
> **v4 相对 v3 的变更摘要**
> 1. 01 补丁插入位置改为「**附录 A：Phase 1 数据契约补充**」，所有引用由 `01 §5.x` 改为 `01 附录 A.x`；不改写 01 原有任何章节。
> 2. 02 补丁新增 §3「技术栈与运行规格」，原有枚举/DDL 等顺延为 §4–§10；补齐 Electron/Expo 依赖与禁止项。
> 3. `ProductCreateInput` 放宽为「最小必填 `name` + `category_id`」，其余可省略并由服务层取默认值；`safety_info_confirmed` 从入参彻底移除，服务层固定写 `false`。
> 4. `TEMPLATE_FORBIDDEN_FIELDS` 增加 `safety_info_confirmed`；新增 `TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS`；模板三个 JSON 的键必须属于允许字段，未知键拒绝；`field_policies.sygnatura` 仅 `prefix_auto`/`empty`。
> 5. 修正「模板填充 price/gtin」判定：只有 `prefill`/`default_value`/`prefix_auto`/`profile_ref` 报 `TEMPLATE_MUST_FILL_OVERRIDE`；`must_fill`/`empty` 合法；`defaults` 含 price/gtin 报 `TEMPLATE_FORBIDDEN_DEFAULT`。
> 6. 错误码统一：只用 `SYNC_BLOCKED_BY_CONFLICT`，删除 `CONFLICT_UNRESOLVED`。
> 7. 离线包导入的日志语义写死：同步合并且 pack 导入均写**新** `change_logs`（pack 来源 `source='pack'`），但**不灌入**包内历史日志。
> 8. `match_rules.sygnatura_prefix` → `sygnatura_prefixes`（字符串数组），与 `defaults.sygnatura_prefix`（字符串）明确区分。
> 9. `base_snapshots` 明确「Phase 5 再定」，Phase 1 不做结构断言（`unknown`，不做 payload 深比较）。
> 10. `includes_assets=false` 时资产元数据不依赖 `file_path`；pack 内资产改用 `PackAssetEntry`（`asset_id`/`url`/`checksum`/`size` 等）。
> 11. ZIP 依赖由 `fflate` 改为 `jszip`（与 02 技术栈一致），ID 生成用 `ulid`。
> 12. `package_condition` 标注为仍暂定；B1–B6 为「已给出结论，其中 `package_condition` 仍暂定」。

---

## 0. 范围与非目标

### 本阶段范围（03_IMPLEMENTATION_PLAN Phase 1）
pnpm workspace 骨架（仅 `packages/core`）· 类型/枚举/Zod Schema · SQLite DDL 与迁移 · 商品与类目参数校验（含 `multi_enum`）· 导出前强制校验 · `sygnatura` 自动编号纯函数与事务接口 · 字段级合并引擎与冲突类型 · `.allegro-pack` 读写与 checksum · 单元测试。

### 非目标
UI/页面/组件/store · Electron 主进程与渲染进程、preload、IPC · 移动端页面与 Expo 工程 · 局域网 HTTP 服务实现与配对流程 · CSV 导入向导与导出文件生成（Phase 4，`src/csv/` 仅预留） · AI 模块（仅保留两个 AI 图片标记字段） · 云服务/账号/登录/云同步。

### 数据层职责边界
- **DDL 只保证**：主键/外键、枚举 CHECK、`sygnatura` 唯一、系统字段非空、状态默认、JSON 合法性、缩略图唯一、资产来源非空、计数器作用域一致。
- **业务必填在 `validation/`**：`price`/`gtin`/`safety_info`/档案引用/`category_path` 在 `draft` 可空，`ready`/导出前强制。
- **服务层默认值**：创建入参省略的字段由服务层补默认（见 §2.2），不靠 DDL 默认值兜底业务语义。
- **`price` 领域模型 PLN**，库列 `price_minor`（整数格罗希），读写层 ×100/÷100。

---

## 1. 文件清单

```text
allegro-manage/
├── package.json                              # 根：private，typecheck / test
├── pnpm-workspace.yaml                       # packages/*（apps/* 预留）
├── tsconfig.base.json                        # strict
└── packages/core/
    ├── package.json                          # deps: zod, ulid; devDeps: vitest, typescript, better-sqlite3(仅测试), jszip
    ├── tsconfig.json
    ├── vitest.config.ts
    ├── src/
    │   ├── index.ts
    │   ├── enums/
    │   │   ├── product.enums.ts              # ProductStatus/OfferProductMode/Condition/PackageCondition/DescriptionLanguage
    │   │   ├── template.enums.ts             # TemplateFieldPolicy/TemplateType
    │   │   ├── counter.enums.ts              # CounterScope
    │   │   ├── sync.enums.ts                 # ChangeEntityType/ChangeAction/ChangeSource/ConflictStatus/ConflictResolution/SyncRunStatus
    │   │   ├── export.enums.ts               # ExportJobStatus/PackExportType
    │   │   ├── category-param.enums.ts
    │   │   └── index.ts
    │   ├── types/
    │   │   ├── product.types.ts              # Product / ProductCreateInput / ProductRow / ProfileSnapshot
    │   │   ├── profile.types.ts
    │   │   ├── category-param.types.ts
    │   │   ├── template.types.ts             # ProductTemplate / TemplateMatchRules
    │   │   ├── asset.types.ts
    │   │   ├── change.types.ts               # ChangeLog / ChangeLogPeerState
    │   │   ├── conflict.types.ts
    │   │   ├── sync.types.ts                 # SyncState（多 peer + peer_name）
    │   │   ├── counter.types.ts              # CodeCounter
    │   │   ├── export.types.ts
    │   │   ├── import-mapping.types.ts
    │   │   ├── settings.types.ts
    │   │   ├── validation.types.ts
    │   │   ├── merge.types.ts
    │   │   ├── pack.types.ts                 # Manifest / Payload / PackAssetEntry
    │   │   └── index.ts
    │   ├── schemas/
    │   │   ├── primitives.schema.ts
    │   │   ├── product.schema.ts
    │   │   ├── profile.schema.ts
    │   │   ├── category-param.schema.ts
    │   │   ├── template.schema.ts
    │   │   ├── asset.schema.ts
    │   │   ├── change.schema.ts
    │   │   ├── conflict.schema.ts
    │   │   ├── sync.schema.ts
    │   │   ├── counter.schema.ts
    │   │   ├── export.schema.ts
    │   │   ├── import-mapping.schema.ts
    │   │   ├── settings.schema.ts
    │   │   ├── pack.schema.ts
    │   │   └── index.ts
    │   ├── validation/
    │   │   ├── constants.ts                  # SYSTEM_FIELDS / TEMPLATE_FORBIDDEN_FIELDS / TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS / MUST_FILL_FIELDS / 上限
    │   │   ├── price.ts
    │   │   ├── product.validation.ts
    │   │   ├── category-param.validation.ts
    │   │   ├── asset.validation.ts
    │   │   ├── template.validation.ts
    │   │   ├── export.validation.ts
    │   │   ├── status-machine.ts
    │   │   ├── sygnatura.ts
    │   │   ├── sygnatura.service.ts
    │   │   └── index.ts
    │   ├── merge/
    │   │   ├── field-merge.ts
    │   │   ├── entity-merge.ts
    │   │   ├── conflict.ts
    │   │   ├── resolution.ts
    │   │   └── index.ts
    │   ├── pack/
    │   │   ├── pack-format.ts
    │   │   ├── checksum.ts
    │   │   ├── pack-writer.ts
    │   │   ├── pack-reader.ts
    │   │   └── index.ts
    │   ├── db/
    │   │   ├── table-names.ts
    │   │   ├── schema.sql
    │   │   ├── migrations/0001_init.sql
    │   │   └── index.ts
    │   └── csv/                              # 预留（Phase 4）
    └── tests/
        ├── fixtures/
        ├── enums.test.ts
        ├── schemas.test.ts
        ├── product.create.test.ts
        ├── validation.product.test.ts
        ├── validation.category-param.test.ts
        ├── validation.template.test.ts
        ├── validation.export.test.ts
        ├── asset.validation.test.ts
        ├── price.test.ts
        ├── sygnatura.test.ts
        ├── status-machine.test.ts
        ├── merge.field.test.ts
        ├── merge.entity.test.ts
        ├── merge.conflict.test.ts
        ├── merge.resolution.test.ts
        ├── pack.test.ts
        └── ddl.test.ts
```

**目录差异**：02 目录树未含 `db/`，Phase 1 需 DDL 与迁移文件，新增 `packages/core/src/db/`（已确认允许）。

---

## 2. 核心类型与枚举

### 2.1 枚举

| 枚举 | 取值 | 状态 |
|---|---|---|
| `ProductStatus` | `draft` \| `ready` \| `exported` \| `archived` | 定稿 |
| `OfferProductMode` | `single` \| `multi` | 定稿（创建默认 `single`） |
| `Condition` | `new` \| `used` \| `refurbished` \| `damaged` | 定稿 |
| `PackageCondition` | `original` \| `damaged` \| `missing` | **仍暂定**（Phase 4 前对照 Allegro 模板复核） |
| `DescriptionLanguage` | `polski` | 暂定（仅此值；扩展需 DDL 迁移） |
| `CategoryParamValueType` | `string` \| `number` \| `enum` \| `multi_enum` \| `boolean` | 定稿 |
| `TemplateFieldPolicy` | `prefill` \| `must_fill` \| `default_value` \| `prefix_auto` \| `profile_ref` \| `empty` | 定稿（唯一命名） |
| `TemplateType` | `manufacturer` \| `category` \| `global` | 定稿 |
| `CounterScope` | `template` \| `manufacturer` \| `global` | 定稿 |
| `ChangeEntityType` | `product` \| `asset` \| `manufacturer_profile` \| `responsible_person_profile` \| `safety_info_template` \| `product_template` | 定稿 |
| `ChangeAction` | `create` \| `update` \| `delete` | 定稿 |
| `ChangeSource` | `desktop` \| `mobile` \| `import` \| `pack` | 定稿 |
| `ConflictStatus` | `unresolved` \| `resolved` | 定稿 |
| `ConflictResolution` | `keep_local` \| `keep_remote` \| `manual` | 定稿 |
| `SyncRunStatus` | `idle` \| `running` \| `blocked_by_conflict` \| `success` \| `failed` | 定稿 |
| `ExportJobStatus` | `queued` \| `running` \| `succeeded` \| `failed` \| `cancelled` | 定稿 |
| `PackExportType` | `full` \| `changes` | 定稿 |

**状态机**：允许 `draft → ready`、`ready → exported`、`exported → ready`、`exported → archived`；禁止 `draft → exported`、`draft → archived`、`ready → archived`、`exported → draft`、`archived → *`。

### 2.2 商品类型与创建入参

```ts
interface Product {
  product_id: string
  sygnatura: string
  sygnatura_manual_override: boolean
  name: string
  category_id: string
  category_path: string | null
  offer_product_mode: OfferProductMode
  gtin: string | null
  brand: string
  condition: Condition
  manufacturer_code: string | null
  package_condition: PackageCondition | null
  price: number | null                  // 领域值 PLN；库列 price_minor
  stock: number
  description: string | null
  description_language: DescriptionLanguage
  safety_info: string | null
  safety_info_confirmed: boolean        // 系统字段，创建固定 false
  manufacturer_profile_id: string | null
  manufacturer_snapshot: ProfileSnapshot | null
  responsible_person_profile_id: string | null
  responsible_person_snapshot: ProfileSnapshot | null
  category_params: CategoryParams
  product_status: ProductStatus
  created_at: string
  updated_at: string
}
```

**ProductCreateInput（v4：最小必填，其余可省略）**

```ts
type ProductCreateInput = {
  // 必填
  name: string
  category_id: string

  // 可省略，服务层取默认值
  offer_product_mode?: OfferProductMode          // 默认 'single'
  brand?: string                                 // 默认 'bez marki'
  condition?: Condition                          // 默认 'new'
  description_language?: DescriptionLanguage     // 默认 'polski'
  stock?: number                                 // 默认 0
  category_params?: CategoryParams               // 默认 {}

  // 可省略，默认 null
  sygnatura?: string
  price?: number | null
  gtin?: string | null
  category_path?: string | null
  safety_info?: string | null
  description?: string | null
  manufacturer_code?: string | null
  package_condition?: PackageCondition | null
  manufacturer_profile_id?: string | null
  responsible_person_profile_id?: string | null
}
```

**入参禁止出现的键（出现即 `TEMPLATE_FORBIDDEN_FIELD` 同源错误，Schema `.strict()` 直接失败）**：

`product_id`、`created_at`、`updated_at`、`product_status`、`sygnatura_manual_override`、`safety_info_confirmed`、`manufacturer_snapshot`、`responsible_person_snapshot`。

| 省略字段 | 服务层默认 |
|---|---|
| `offer_product_mode` | `single` |
| `brand` | `bez marki` |
| `condition` | `new` |
| `description_language` | `polski` |
| `stock` | `0` |
| `category_params` | `{}` |
| `safety_info_confirmed` | **恒为 `false`**（不可通过入参改变） |
| `sygnatura` | `allocateSygnatura` 生成 → `sygnatura_manual_override=false` |
| 其余可空字段 | `null` |

> `safety_info_confirmed` 只能通过「安全信息人工确认」动作置 true（硬约束 9），任何创建/更新入参均不得携带。

```ts
interface ProfileSnapshot {
  profile_id: string; name: string; address_line: string; postal_city: string
  country: string; email: string; phone: string; snapshot_at: string
}

type CategoryParamValue = string | number | boolean | string[] | null
type CategoryParams = Record<string, CategoryParamValue>
```

### 2.3 模板类型

```ts
interface ProductTemplate {
  template_id: string
  name: string
  template_type: TemplateType               // manufacturer / category / global
  priority: number                          // 同类型内越大越优先
  match_rules: TemplateMatchRules
  defaults: Record<string, unknown>         // 所有默认值（含 sygnatura_prefix）
  category_defaults: Record<string, CategoryParams>
  field_policies: Record<string, TemplateFieldPolicy>  // 只存策略字符串
  manufacturer_profile_id: string | null
  responsible_person_profile_id: string | null
  safety_info_template_id: string | null
  version: number
  created_at: string
  updated_at: string
}

type TemplateMatchRules = {
  category_ids?: string[]
  brand?: string[]
  sygnatura_prefixes?: string[]             // v4 改名：匹配用（数组）
  name_keywords?: string[]
}
```

### 2.4 常量（v4 扩展）

```ts
const SYSTEM_FIELDS = ['product_id','created_at','updated_at',
  'sygnatura_manual_override','manufacturer_snapshot','responsible_person_snapshot'] as const

// 模板不得设置：系统字段 + 状态 + 安全信息确认
const TEMPLATE_FORBIDDEN_FIELDS = [...SYSTEM_FIELDS, 'product_status', 'safety_info_confirmed'] as const

// 模板 defaults 额外禁止：硬约束字段 + 引用字段 + 安全信息正文
const TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS = [
  ...TEMPLATE_FORBIDDEN_FIELDS,
  'price', 'gtin', 'sygnatura',
  'manufacturer_profile_id', 'responsible_person_profile_id',
  'safety_info',
] as const

// 只能使用 must_fill / empty 两个策略的字段
const MUST_FILL_FIELDS = ['price','gtin'] as const

const NAME_MAX_LENGTH = 75
const SYGNATURA_MAX_LENGTH = 100
const MANUFACTURER_CODE_MAX_LENGTH = 45
const ASSET_MAX_PER_PRODUCT = 16
const DEFAULT_SYGNATURA_PREFIX = ''
const DEFAULT_SYGNATURA_DIGITS = 6
const DEFAULT_SYGNATURA_SEPARATOR = ''
const GTIN_ALLOWED_LENGTHS = [8, 12, 13, 14] as const

// field_policies 每个字段允许的策略
const FIELD_POLICY_ALLOWLIST: Record<string, readonly TemplateFieldPolicy[]> = {
  sygnatura: ['prefix_auto', 'empty'],
  price: ['must_fill', 'empty'],
  gtin: ['must_fill', 'empty'],
  // 其余允许字段：6 种策略均可（safety_info_confirmed 不在允许字段内）
}
```

### 2.5 其他实体类型

```ts
interface ChangeLog {                       // 无 synced
  change_id: string; seq: number; device_id: string
  entity_type: ChangeEntityType; entity_id: string; field: string
  action: ChangeAction; old_value: unknown; new_value: unknown
  source: ChangeSource; changed_at: string
}
interface ChangeLogPeerState { change_id: string; peer_device_id: string; synced: boolean; updated_at: string }

interface SyncState {
  peer_device_id: string; peer_name: string; peer_token: string | null
  last_sent_seq: number; last_received_seq: number
  last_sync_at: string | null; sync_status: SyncRunStatus; updated_at: string
}

interface CodeCounter {
  template_id: string
  scope: CounterScope
  scope_ref_id: string        // template→模板id；manufacturer→制造商档案id；global→''
  prefix: string
  current_seq: number
  digits: number              // 默认 6
  updated_at: string
}

interface ConflictLog {                     // 结构同 v3（field / 双方 changed_at）
  conflict_id: string; entity_type: ChangeEntityType; entity_id: string; field: string
  base_value: unknown; local_value: unknown; remote_value: unknown
  local_changed_at: string | null; remote_changed_at: string | null
  local_device_id: string; remote_device_id: string
  local_seq: number | null; remote_seq: number | null
  status: ConflictStatus; resolution: ConflictResolution | null
  resolved_value: unknown; resolved_at: string | null
  created_at: string; updated_at: string
}

interface Asset {
  asset_id: string; product_id: string
  file_path: string | null; url: string | null    // 至少一个非空
  sort_order: number; is_thumbnail: boolean
  is_ai_generated: boolean; needs_ai_watermark: boolean
  created_at: string
}

interface ExportJob {
  job_id: string; file_name: string; file_path: string
  template_id: string | null; template_version: number | null
  selected_count: number; warnings_count: number
  status: ExportJobStatus; error_message: string | null
  validation_snapshot: unknown; created_at: string; finished_at: string | null
}
```

### 2.6 pack 类型（v4）

```ts
interface AllegroPackManifest {
  format: 'allegro-pack'
  pack_version: number
  export_type: PackExportType            // 'full' | 'changes'
  base_last_seq: number                  // full 必须 0
  record_count: number
  includes_assets: boolean
  created_at: string
  device_id: string
  app_version: string
  checksum_algorithm: 'sha256'
  checksum: string
}

// 资产以元数据形式入包，不依赖本地 file_path
interface PackAssetEntry {
  asset_id: string
  product_id: string
  url: string | null
  checksum: string | null                // sha256 hex，无二进制时可为 null
  size: number | null
  sort_order: number
  is_thumbnail: boolean
  is_ai_generated: boolean
  needs_ai_watermark: boolean
}

interface AllegroPackPayload {
  products: Product[]
  assets: PackAssetEntry[]
  manufacturer_profiles: ManufacturerProfile[]
  responsible_person_profiles: ResponsiblePersonProfile[]
  safety_info_templates: SafetyInfoTemplate[]
  product_templates: ProductTemplate[]
  category_param_defs: CategoryParamDef[]
  base_snapshots?: unknown               // Phase 5 再定结构；Phase 1 不做断言、不深比较
}
```

**导入端资产处理**：只用 `asset_id` / `url` / `checksum` / `size` 与排序、AI 标记；**不读取 `file_path`**；本地路径由导入端决定（`includes_assets=false` 时无二进制，仅更新元数据）。

### 2.7 校验类型（v4 增补错误码）

```ts
type ValidationIssueCode =
  | 'REQUIRED_MISSING' | 'NAME_TOO_LONG' | 'SYGNATURA_TOO_LONG' | 'SYGNATURA_DUPLICATE'
  | 'PRICE_INVALID' | 'PRICE_PRECISION_INVALID' | 'GTIN_INVALID' | 'GTIN_CHECKSUM_INVALID'
  | 'MANUFACTURER_CODE_TOO_LONG'
  | 'CATEGORY_PARAM_UNKNOWN' | 'CATEGORY_PARAM_REQUIRED_MISSING'
  | 'CATEGORY_PARAM_TYPE_INVALID' | 'CATEGORY_PARAM_VALUE_NOT_ALLOWED'
  | 'CATEGORY_PARAM_MULTI_DUPLICATE'
  | 'SAFETY_INFO_MISSING' | 'SAFETY_NOT_CONFIRMED' | 'PROFILE_MISSING'
  | 'ASSET_LIMIT_EXCEEDED' | 'ASSET_THUMBNAIL_COUNT_INVALID'
  | 'ASSET_ORDER_DUPLICATE' | 'ASSET_SOURCE_MISSING'
  | 'STATUS_TRANSITION_INVALID'
  | 'TEMPLATE_FORBIDDEN_FIELD' | 'TEMPLATE_STATUS_FORBIDDEN'
  | 'TEMPLATE_FORBIDDEN_DEFAULT' | 'TEMPLATE_UNKNOWN_FIELD'
  | 'TEMPLATE_POLICY_NOT_ALLOWED'
  | 'TEMPLATE_MUST_FILL_OVERRIDE' | 'TEMPLATE_PROFILE_REF_INVALID'
  | 'TEMPLATE_PRIORITY_INVALID'
  | 'CATEGORY_CHANGED_PARAMS_STALE'
  | 'SYNC_BLOCKED_BY_CONFLICT'        // 唯一同步阻塞码，不再使用 CONFLICT_UNRESOLVED
```

```ts
interface FieldPatch<T = unknown> {
  entity_type: ChangeEntityType; entity_id: string; field: string
  base_value: T; new_value: T; device_id: string; seq: number | null
  source: ChangeSource; changed_at: string
}
type FieldMergeOutcome =
  | { kind: 'noop' }
  | { kind: 'apply'; value: unknown; reason: 'local_only' | 'remote_only' | 'same_value' }
  | { kind: 'conflict'; conflict: ConflictLog }
```

---

## 3. Zod Schema 清单

| # | Schema | 关键规则 |
|---|---|---|
| 1 | `idSchema` | 1–64 字符，`[A-Za-z0-9_-]` |
| 2 | `isoDateTimeSchema` | ISO 8601 |
| 3 | `priceSchema` | 可空；非空时 `>0`、≤2 位小数、≤`9999999999.99` |
| 4 | `gtinSchema` | 可空；非空时 8/12/13/14 位数字；校验位不符 → warning |
| 5 | `productBaseSchema` | 长度/枚举/可空集合；`stock ≥0`；`category_params` 为对象 |
| 6 | `productCreateInputSchema` | **仅 `name` + `category_id` 必填**；其余按 §2.2 可省略；**不含** `safety_info_confirmed`、两个 snapshot、`product_id`/`created_at`/`updated_at`/`product_status`/`sygnatura_manual_override`（`.strict()`，出现即失败）；`price`/`gtin` 无默认值 |
| 7 | `productUpdateInputSchema` | `partial`；禁止键同上（含 `safety_info_confirmed`） |
| 8 | `productRowSchema` | 读库行；`price_minor`→`price`；0/1→boolean；`''`→null |
| 9 | `categoryParamValueSchema` | `string\|number\|boolean\|string[]\|null`；数组非空元素、去重 |
| 10 | `categoryParamsSchema` | `record(string, 值)`，键 ≤64 |
| 11 | `categoryParamDefSchema` | `enum`/`multi_enum` 必须有非空 `allowed_values`；其他类型为 null |
| 12 | `categoryParamDefListSchema` | 同 `category_id` 下 `param_id` 唯一 |
| 13 | 档案 Schema ×2 | `name` 非空；`country` 长度 2；`email` 格式；`phone` ≤32 |
| 14 | `safetyInfoTemplateSchema` | `requires_manual_confirm` 默认 true |
| 15 | `templateFieldPolicySchema` | 6 个策略字符串之一 |
| 16 | `templateMatchRulesSchema` | 四个键均为字符串数组（含 `sygnatura_prefixes`） |
| 17 | `productTemplateSchema` | `template_type` 枚举；`priority ≥0`；`field_policies` 值为策略字符串；`defaults`/`category_defaults`/`field_policies` 键必须在**允许字段**内（未知键 → `TEMPLATE_UNKNOWN_FIELD`）；`defaults` 键不得属 `TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS`（→ `TEMPLATE_FORBIDDEN_DEFAULT`）；`field_policies` 键不得属 `TEMPLATE_FORBIDDEN_FIELDS`；`field_policies.sygnatura` 仅 `prefix_auto`/`empty`；`field_policies[price\|gtin]` 仅 `must_fill`/`empty`；`version ≥1` |
| 18 | `assetSchema` | `sort_order ≥0`；`file_path`/`url` 至少一个非空 |
| 19 | `assetListSchema` | ≤16；缩略图恰好 1；`sort_order` 不重复 |
| 20 | `changeLogSchema` | `field` 非空；无 `synced` |
| 21 | `changeLogPeerStateSchema` | 复合键非空；`synced` 布尔 |
| 22 | `conflictLogSchema` | `resolved` 需 `resolution`+`resolved_at`；`unresolved` 需 `resolution=null` |
| 23 | `syncStateSchema` | `peer_device_id` 非空；`peer_name` 默认 `''`；两个 seq ≥0 |
| 24 | `codeCounterSchema` | `scope` 枚举；`global`⇒`scope_ref_id=''`；否则非空；`digits` 1–10 默认 6 |
| 25 | `exportJobSchema` | 文件名正则；5 值状态；`succeeded` 需 `finished_at` |
| 26 | `importMappingSchema` | 分隔符/编码枚举；`field_map` 值须为商品字段（Phase 4 扩展 `category_params.*`） |
| 27 | `appSettingsSchema` | `record(string, unknown)` |
| 28 | `packManifestSchema` | 字段固定；`export_type='full'`⇒`base_last_seq=0` |
| 29 | `packPayloadSchema` | 实体数组；`assets` 为 `PackAssetEntry[]`；**无 `change_logs`**；`base_snapshots` 为 `unknown` 不校验 |
| 30 | `sygnaturaSchema` | 1–100 字符；无首尾空白 |

---

## 4. SQLite DDL

与 v3 一致（表结构未变），要点如下；完整 DDL 见 `docs/DOC_PATCH.md` 02 §5。

| 表 | v4 关键点 |
|---|---|
| `products` | `price_minor INTEGER`；`condition` CHECK 四值；`safety_info_confirmed` 系统字段默认 0 |
| `product_templates` | `template_type` + `priority` + 四段 JSON + 三个引用 + `version` |
| `assets` | `file_path` 可空 + `CHECK (file_path IS NOT NULL OR url IS NOT NULL)` |
| `code_counters` | 主键 `(template_id, scope, scope_ref_id, prefix)`；`scope_ref_id` 与 `scope` 一致性 CHECK；`digits` 默认 6 |
| `change_logs` | 无 `synced`；6 类 `entity_type`；`field`/`changed_at` |
| `change_log_peer_state` | `(change_id, peer_device_id)` 主键，双外键级联 |
| `conflict_logs` | 部分唯一索引 `ux_conflict_unresolved ... WHERE status='unresolved'` |
| `sync_state` | `peer_device_id` 主键 + `peer_name` + `last_sent_seq`/`last_received_seq` |
| `export_jobs` | `template_version`/`selected_count`/`warnings_count`；5 值状态；`succeeded` 需 `finished_at` |

**建表顺序**：`sync_state` 必须先于 `change_log_peer_state`。

---

## 5. 校验函数与创建流程（v4）

```ts
// validation/price.ts
function priceToMinor(price: number): number        // Math.round(price * 100)
function priceFromMinor(minor: number | null): number | null
function validatePrice(price: unknown): ValidationResult

// validation/product.validation.ts
function validateProduct(product: Partial<Product>, ctx: ProductValidationContext): ValidationResult
function validateProductCreateInput(input: unknown): ValidationResult   // 结构 + 禁止键
function applyCreateDefaults(input: ProductCreateInput): Omit<Product,
  'product_id'|'sygnatura'|'sygnatura_manual_override'|'created_at'|'updated_at'|'product_status'>
function validateProductForReady(product: Product, ctx: ProductValidationContext): ValidationResult

// validation/template.validation.ts
function validateTemplate(template: ProductTemplate): ValidationResult
function resolveTemplateOrder(templates: ProductTemplate[]): ProductTemplate[]
function validateTemplateMatch(template: ProductTemplate, product: Product): ValidationResult
function validateTemplateApply(template, product, options: { overwrite_existing: boolean }):
  { patches: FieldPatch[]; issues: ValidationIssue[] }
function nextTemplateVersion(prev: number): number
```

**创建流程（Phase 2 实现）**
1. `productCreateInputSchema.parse` → 出现禁止键立即失败。
2. `applyCreateDefaults`：补 `single`/`bez marki`/`new`/`polski`/`0`/`{}`/`null`，`safety_info_confirmed=false`。
3. `sygnatura` 已传 → 唯一性校验 + `manual_override=true`；未传 → `allocateSygnatura`（scope 见下）。
4. `price` 非空 → `priceToMinor`；空 → `NULL`。
5. `product_status='draft'`，写 `change_logs`。

**计数器作用域选择**：有模板 → `scope='template'`、`scope_ref_id=template_id`、`prefix=defaults.sygnatura_prefix ?? ''`；模板绑定制造商 → `scope='manufacturer'`、`scope_ref_id=manufacturer_profile_id`；否则 `scope='global'`、`scope_ref_id=''`；`digits` 默认 6。

**模板策略校验矩阵（v4 修正 T28 语义）**

| 字段 | 允许策略 | 说明 |
|---|---|---|
| `price` / `gtin` | `must_fill`、`empty` | 只允许标注不填充；其他策略 → `TEMPLATE_POLICY_NOT_ALLOWED` |
| `price` / `gtin`（defaults 键） | 不允许出现 | `TEMPLATE_FORBIDDEN_DEFAULT` |
| `sygnatura` | `prefix_auto`、`empty` | 其他策略 → `TEMPLATE_POLICY_NOT_ALLOWED`；前缀取 `defaults.sygnatura_prefix` |
| `safety_info_confirmed` | 不允许出现在 `field_policies` | `TEMPLATE_FORBIDDEN_FIELD` |
| `safety_info` / 两个档案 id / `sygnatura` | 不允许出现在 `defaults` | `TEMPLATE_FORBIDDEN_DEFAULT` |
| 未知字段键 | 不允许 | `TEMPLATE_UNKNOWN_FIELD` |
| 其余允许字段 | 6 种策略 | `profile_ref` 使用模板级档案引用 |

**`TEMPLATE_MUST_FILL_OVERRIDE` 触发条件（收窄）**：`field_policies[price|gtin]` 为 `prefill` / `default_value` / `prefix_auto` / `profile_ref` 之一，**或** `defaults` 中出现 `price`/`gtin`（后者同时报 `TEMPLATE_FORBIDDEN_DEFAULT`）。`must_fill` / `empty` **不报错**。

**其余函数**（签名同 v3）：`validateCategoryParams` / `validateCategoryParamValue` / `checkCategoryChange` / `validateAssets` / `validateForExport` / `canTransition` / `assertTransition` / `formatSygnatura` / `parseSygnatura` / `resolveSygnatura` / `allocateSygnatura`。

**阶段矩阵**（同 v3，`draft` 允许缺 `price`/`gtin`/`category_path`/`safety_info`/档案 id）。

---

## 6. 合并引擎与 pack（v4）

合并判定与接口同 v3（`mergeField` / `mergeEntity` / `buildConflict` / `dedupeConflicts` / `conflictsBlockSync` / `resolveConflict` / `applyResolutions` / `assertSyncCompletable`）。

**日志语义（v4 写死）**

| 场景 | 历史日志 | 新日志 |
|---|---|---|
| 局域网同步合并 | 不导入对端历史日志到本机库（按 `seq` 水位增量拉取变更，合并后本机只保留本机产生的日志） | **写新 `change_logs`**，`source='desktop'`/`'mobile'`，`device_id=本机` |
| `.allegro-pack` 导入 | **不灌入**包内历史日志 | **写新 `change_logs`**，`source='pack'`，便于同步推给对端 |
| 冲突解决 | — | 写新 `change_logs`（被更新的字段） |

```ts
// pack
function computeChecksum(input: { data: Uint8Array; assets: Array<{ path: string; bytes: Uint8Array }> }): string
function verifyChecksum(manifest: AllegroPackManifest, computed: string): boolean
function writeAllegroPack(input: {
  payload: AllegroPackPayload          // 无 change_logs；assets 为 PackAssetEntry[]
  export_type: PackExportType
  base_last_seq: number                // full 必须 0
  includes_assets: boolean
  device_id: string; app_version: string
}): Promise<Uint8Array>
function readAllegroPack(bytes: Uint8Array): Promise<{ manifest; payload; checksum_ok: boolean }>
function inspectAllegroPack(bytes: Uint8Array): Promise<AllegroPackManifest>
```

- 容器 ZIP（`jszip`）+ `manifest.json` + `data/*.json` +（可选）`assets/`。
- checksum：规范化 JSON（键排序 + UTF-8）逐文件摘要 + `assets/` 按路径排序摘要，合并为 SHA-256 总摘要；`includes_assets=false` 时不参与。
- `changes` 包：`base_last_seq` 界定变更集合；`base_snapshots` 结构 **Phase 5 再定**，Phase 1 不校验、不做 payload 深比较（T50 只比较实体数组）。
- 导入资产：仅用 `asset_id`/`url`/`checksum`/`size` 与排序/标记，**不读 `file_path`**。
- `unresolved` 冲突阻塞：唯一错误码 `SYNC_BLOCKED_BY_CONFLICT`。

---

## 7. 单元测试清单（v4）

| # | 文件 | 用例 |
|---|---|---|
| T01 | `enums.test.ts` | 全部枚举；`TemplateFieldPolicy` 6 字符串；`PackExportType=full\|changes`；`TemplateType`/`CounterScope` |
| T02 | `enums.test.ts` | `TEMPLATE_FORBIDDEN_FIELDS` = 6 系统字段 + `product_status` + `safety_info_confirmed`；`TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS` 含 price/gtin/sygnatura/两个档案 id/safety_info；`MUST_FILL_FIELDS` |
| T03 | `product.create.test.ts` | **仅 `name`+`category_id` 的最小入参**可创建：默认 `single`/`bez marki`/`new`/`polski`/`0`/`{}`/`null`，`safety_info_confirmed=false` |
| T04 | `product.create.test.ts` | 缺 `sygnatura` → `allocateSygnatura` 生成（prefix+6 位补零，`manual_override=false`） |
| T05 | `product.create.test.ts` | 手填 `sygnatura` → 唯一性校验；重复 `SYGNATURA_DUPLICATE`；通过则 `manual_override=true` |
| T06 | `product.create.test.ts` | 入参出现 `safety_info_confirmed` → 失败（同时覆盖 `product_status`/两个 snapshot/`product_id`） |
| T07 | `price.test.ts` | `priceToMinor(0.01)=1`、`(12.34)=1234`、`(99.99)=9999`；`0`/`-1`/`1.234`/`"abc"` 拒绝；`priceFromMinor(null)=null` |
| T08 | `schemas.test.ts` | `gtin` 8/12/13/14 通过；校验位错误 → warning；draft 可空 |
| T09 | `schemas.test.ts` | 长度边界 `name` 74/75/76、`sygnatura` 100/101、`manufacturer_code` 45/46 |
| T10 | `schemas.test.ts` | `assetListSchema` 17 张 / 0 缩略图 / 2 缩略图拒绝；URL-only 通过；皆空 `ASSET_SOURCE_MISSING` |
| T11 | `schemas.test.ts` | `conflictLogSchema` 状态/解决一致性；`field` 命名 |
| T12 | `schemas.test.ts` | `productTemplateSchema`：`field_policies` 仅字符串；**未知字段键 → `TEMPLATE_UNKNOWN_FIELD`** |
| T13 | `schemas.test.ts` | `defaults` 含 `price`/`gtin` → `TEMPLATE_FORBIDDEN_DEFAULT`；含 `sygnatura`/两个档案 id/`safety_info`/`safety_info_confirmed` → 报错 |
| T14 | `schemas.test.ts` | `field_policies.sygnatura` 仅 `prefix_auto`/`empty`；`security_info_confirmed` 出现 → `TEMPLATE_FORBIDDEN_FIELD`；`field_policies[price]=prefill` → `TEMPLATE_POLICY_NOT_ALLOWED` |
| T15 | `validation.template.test.ts` | **`field_policies[price\|gtin]` 为 `must_fill`/`empty` 不报错**；为 `prefill`/`default_value`/`prefix_auto`/`profile_ref` → `TEMPLATE_MUST_FILL_OVERRIDE` |
| T16 | `validation.template.test.ts` | `resolveTemplateOrder`：manufacturer>category>global；同类型按 `priority` 降序、`created_at` 升序 |
| T17 | `validation.template.test.ts` | `prefix_auto` 前缀取 `defaults.sygnatura_prefix`；`profile_ref` 用模板级档案引用 |
| T18 | `validation.template.test.ts` | 批量应用默认只填空；`overwrite_existing=true` 才覆盖；patches 不含 price/gtin |
| T19 | `validation.template.test.ts` | `validateTemplateMatch`：`category_ids`/`brand`/`sygnatura_prefixes`/`name_keywords` 命中与不命中 |
| T20 | `validation.template.test.ts` | `nextTemplateVersion(3)=4` |
| T21 | `schemas.test.ts` | `packManifestSchema`：`delta` 拒绝；`full` 且 `base_last_seq>0` 拒绝；缺 `record_count` 拒绝 |
| T22 | `schemas.test.ts` | `packPayloadSchema`：`assets` 为 `PackAssetEntry`（无 `file_path`）；含 `change_logs` 键 → 拒绝（`.strict()`）；`base_snapshots` 任意值不报错 |
| T23 | `schemas.test.ts` | `exportJobSchema` 旧状态 `success` 拒绝；`succeeded` 缺 `finished_at` 拒绝 |
| T24 | `schemas.test.ts` | `codeCounterSchema` scope/scope_ref_id 一致性；`digits` 默认 6、0/11 拒绝 |
| T25 | `schemas.test.ts` | `syncStateSchema`：`peer_name` 默认 `''`；两个 seq 必填 |
| T26 | `schemas.test.ts` | `changeLogSchema` 含 `synced` 被拒绝；`changeLogPeerStateSchema` 通过 |
| T27 | `validation.product.test.ts` | draft 缺 `price`/`gtin` 无 issue |
| T28 | `validation.product.test.ts` | ready 缺 `price`/`gtin`/`safety_info` → error |
| T29 | `validation.product.test.ts` | `safety_info_confirmed=false` 不能 ready |
| T30 | `validation.product.test.ts` | ready 档案 id/espace → `PROFILE_MISSING`；`category_path` 空 → warning |
| T31 | `validation.category-param.test.ts` | `multi_enum` 合法/非法/重复 |
| T32 | `validation.category-param.test.ts` | `enum` 传数组 → 类型错误 |
| T33 | `validation.category-param.test.ts` | `required` 缺失：draft warning / ready error |
| T34 | `validation.category-param.test.ts` | 切换主类目 → `CATEGORY_CHANGED_PARAMS_STALE` |
| T35 | `validation.template.test.ts` | 三处 JSON 含 `product_status`/系统字段 → error |
| T36 | `validation.export.test.ts` | 3 商品混合 → passed/blocked/`warnings_count`；纯函数不改入参 |
| T37 | `asset.validation.test.ts` | 15/16/17 张；缩略图 0/1/2；`sort_order` 重复；URL-only/file-only |
| T38 | `sygnatura.test.ts` | 连续 100 次不重复；`digits=6` 补零 |
| T39 | `sygnatura.test.ts` | `manual_override=true` 跳过自增 |
| T40 | `sygnatura.test.ts` | 手填撞号 → `SYGNATURA_DUPLICATE` |
| T41 | `sygnatura.test.ts` | `template`/`manufacturer`/`global` 三作用域互不影响；同 scope 不同 `scope_ref_id` 独立自增 |
| T42 | `sygnatura.test.ts` | `parse(format(...))` 往返；>100 字符报错 |
| T43 | `status-machine.test.ts` | 允许 4 条；禁止 5 类（含 `draft→archived`、`ready→archived`） |
| T44 | `status-machine.test.ts` | `draft→ready` 未确认安全信息失败 |
| T45 | `merge.field.test.ts` | 四组合；`multi_enum` 顺序无关视为同值 |
| T46 | `merge.entity.test.ts` | 2 合并 + 1 冲突 → 保留 base、`blocked=true` |
| T47 | `merge.conflict.test.ts` | 冲突行字段完整（`field`/双方 `changed_at`）；去重 |
| T48 | `merge.conflict.test.ts` | `conflictsBlockSync` 与 `assertSyncCompletable` 返回 `SYNC_BLOCKED_BY_CONFLICT` |
| T49 | `merge.resolution.test.ts` | 三种 resolution 落库形态；`applyResolutions` 幂等 |
| T50 | `pack.test.ts` | 写读往返：实体数组深相等、`record_count` 正确、`checksum_ok`、**不含 `change_logs`**、`assets` 为 `PackAssetEntry` 且字段不含 `file_path` |
| T51 | `pack.test.ts` | 篡改 payload → checksum 失败；不支持 `pack_version` → 报错 |
| T52 | `pack.test.ts` | `includes_assets=false`：仅元数据，导入只用 `asset_id/url/checksum`；`changes` 包带 `base_last_seq` |
| T53 | `pack.test.ts` | 导入后**写新 `change_logs`**（`source='pack'`），包内历史日志不落库 |
| T54 | `pack.test.ts` | 波兰语字符与 `multi_enum` 往返不乱码 |
| T55 | `ddl.test.ts` | 内存库执行 DDL 成功、可重复执行 |
| T56 | `ddl.test.ts` | 缩略图唯一索引；`sygnatura` 唯一 |
| T57 | `ddl.test.ts` | 非法 `condition`/`export_jobs.status` 被 CHECK 拒绝 |
| T58 | `ddl.test.ts` | draft 行可空字段全 NULL 插入；`price_minor=0` 拒绝 |
| T59 | `ddl.test.ts` | `assets` 仅 url 可插入；皆空拒绝 |
| T60 | `ddl.test.ts` | `sync_state` 多行 + `peer_name`；主键去重 |
| T61 | `ddl.test.ts` | `code_counters` 四列主键；scope 一致性 CHECK；`digits` 越界拒绝 |
| T62 | `ddl.test.ts` | `change_logs` 无 `synced` 列；6 类 entity_type 可插入 |
| T63 | `ddl.test.ts` | `change_log_peer_state` 主键去重 + 级联删除 |
| T64 | `ddl.test.ts` | 部分唯一索引：多条 `resolved` 历史 + 仅一条 `unresolved` |
| T65 | `ddl.test.ts` | `product_templates` 默认 `template_type='global'`；`priority` 负数拒绝 |
| T66 | 全量 | `tsc --noEmit` 严格模式零报错；`pnpm -C packages/core test` 全绿 |

---

## 8. 验收对照（Phase 1）

| 验收标准 | 覆盖 |
|---|---|
| `price`/`gtin` 无法被模板静默填充 | T02, T13, T14, T15, T18 |
| `sygnatura` 自动编号不重复 | T04, T38, T41 |
| `sygnatura_manual_override=true` 后跳过自动编号 | T05, T39 |
| `multi_enum` 参数校验正确 | T31, T32 |
| 字段级合并冲突写 `conflict_logs` | T46, T47, T64 |
| `unresolved` 冲突阻塞同步完成 | T48 |
| `.allegro-pack` 读写与 checksum 通过 | T50–T54 |
| 无云依赖、无登录、无 AI 模块 | 依赖白名单见 02 §3 |
| 单元测试全部通过 | T01–T66 |

---

## 9. 结论与暂定项（v4）

### 9.1 B1–B6 已给出结论（`package_condition` 仍暂定）

| 项 | 结论 |
|---|---|
| B1 `price` | `INTEGER` 格罗希，列 `price_minor`；领域 `price` 为 PLN；测试断言整数 |
| B2 `sygnatura` | prefix 默认 `''`、digits 6、分隔符空；`scope` 三值 + `scope_ref_id`；唯一性 BINARY |
| B3 枚举 | `condition` 四值定稿；**`package_condition` 仍暂定**（`original`/`damaged`/`missing`，Phase 4 前复核）；扩值需迁移 CHECK |
| B4 `gtin` | 8/12/13/14 位数字；校验位 warning；draft 可空 |
| B5 pack | ZIP + SHA-256，ZIP 实现用 `jszip`（替代 `fflate`）；`full\|changes`；不含 `change_logs` |
| B6 目录与依赖 | 允许 `db/`；`zod`/`ulid`/`jszip`/`vitest`/`typescript`/`better-sqlite3`(dev)；不引入其他库 |

### 9.2 暂定项

| 项 | 暂定 |
|---|---|
| `package_condition` 取值 | `original/damaged/missing`（Phase 4 复核） |
| `description_language` | 仅 `polski`（扩展需迁移） |
| `archived` 是否可恢复 | 不允许 |
| `ConflictResolution` 是否加 `ignored` | 不加 |
| `TemplateMatchRules` 结构 | `category_ids`/`brand`/`sygnatura_prefixes`/`name_keywords` |
| `base_snapshots` | **Phase 5 再定结构**；Phase 1 不校验、不深比较 |
| `PackAssetEntry.checksum` | 无二进制时为 `null` |
| `assets` 是否加 `file_hash` | Phase 5 视同步完整性再议 |
| `import_mappings` 类目参数映射 | Phase 4 支持 `category_params.*` |
| 模板 `priority` 语义 | 同 `template_type` 内数值越大越优先 |
| `product_templates.version` | 每次保存 +1（`nextTemplateVersion`） |
| 图片排序唯一约束 | 保留 `UNIQUE (product_id, sort_order)`，调序需事务内临时偏移 |
| `code_counters.template_id` 空值 | `''` |

---

## 10. 引用约定

- 本文引用 01 时统一写 `01 附录 A.x`（01 补丁采用「附录 A」插入方案，不改写原有章节）。
- 本文引用 02 时使用补丁后的编号：`02 §3` 技术栈 / `§4` 枚举 / `§5` DDL / `§6` 表字段 / `§7` pack / `§8` 同步 API / `§9` 模板版本 / `§10` 冲突状态。

> 确认 v4 后按本文落地 `packages/core`；当前仓库无实现代码，01/02 未改动。
