> **状态：历史草案，正文已作废，禁止用于实现；所有定义以 00–03 为准。**
>
> 本文件写作时 01 止于 §4.6、02 止于 §2；现在 01 已有 §5–§12 加附录 A、02 已有 §3–§14。文档一致性修复见 `DOC_FIX_PLAN.md`。
>
> 技术栈段落（React / React Native / Expo / shadcn / zustand / better-sqlite3）为历史内容，现已被 02 §3 的 Vue 3 + Naive UI / Capacitor + Vue 3 / Node 内置 `node:sqlite` 取代，禁止照抄。

> 用途：待落盘的文档补丁草案。确认后我再应用为 `01_PRODUCT_SPEC.md`、`02_TECH_SPEC.md` 的追加内容。
> 当前状态：**未修改 `00_SYSTEM_PROMPT.md`、`01_PRODUCT_SPEC.md`、`02_TECH_SPEC.md`、`03_IMPLEMENTATION_PLAN.md` 任何字符**。
> 内容基准：`docs/PHASE1_CORE_DESIGN.md` v4。
> 结论状态：**B1–B6 已给出结论，其中 `package_condition` 仍暂定**。
>
> **v3 相对 v2 的变更摘要**
> 1. 01 插入方案改为「**附录 A：Phase 1 数据契约补充**」，不再写成「§4.6 后新增 §5」；所有 `01 §5.x` 引用改为 `01 附录 A.x`，不改写 01 原有章节。
> 2. 02 新增 **§3 技术栈与运行规格**（Electron/Expo 依赖清单 + 禁止项），原 §3–§9 顺延为 §4–§10，全部交叉引用同步更新。
> 3. `ProductCreateInput` 放宽：必填仅 `name` + `category_id`；`description`/`manufacturer_code`/`package_condition` 可省略；`brand`/`condition`/`description_language`/`stock`/`category_params`/`offer_product_mode` 可省略并由服务层取默认；`safety_info_confirmed` 从入参移除。
> 4. `TEMPLATE_FORBIDDEN_FIELDS` 增加 `safety_info_confirmed`；新增 `TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS`；模板三处 JSON 的键必须属于允许字段；`field_policies.sygnatura` 仅 `prefix_auto`/`empty`。
> 5. 模板填充判定收窄：仅 `prefill`/`default_value`/`prefix_auto`/`profile_ref` 报 `TEMPLATE_MUST_FILL_OVERRIDE`；`must_fill`/`empty` 合法；`defaults` 含 price/gtin → `TEMPLATE_FORBIDDEN_DEFAULT`。
> 6. 错误码统一 `SYNC_BLOCKED_BY_CONFLICT`，删除 `CONFLICT_UNRESOLVED`。
> 7. 日志语义写死：同步合并与 pack 导入都写**新**日志（pack 来源 `source='pack'`），不灌入包内历史日志。
> 8. `match_rules.sygnatura_prefix` → `sygnatura_prefixes`。
> 9. `base_snapshots` 明确 Phase 5 再定、Phase 1 不做断言。
> 10. pack 资产元数据改用 `PackAssetEntry`（`asset_id`/`url`/`checksum`/`size`），不依赖 `file_path`。
> 11. ZIP 依赖由 `fflate` 改为 `jszip`；ID 生成 `ulid`。

---

## 0. 变更总览

| 文件 | 章节 | 类型 | 是否改变既有语义 |
|---|---|---|---|
| `02_TECH_SPEC.md` | §3 技术栈与运行规格（P-T0） | 新增 | 否，落实 00「以 02 为准」的空白 |
| `02_TECH_SPEC.md` | §4 枚举清单（P-T1） | 新增 | 否 |
| `02_TECH_SPEC.md` | §5 数据模型 DDL（P-T2） | 新增 | 否 |
| `02_TECH_SPEC.md` | §6 关键表字段说明（P-T3） | 新增 | 否 |
| `02_TECH_SPEC.md` | §7 `.allegro-pack` 契约（P-T4） | 新增 | 否 |
| `02_TECH_SPEC.md` | §8 同步 API 契约（P-T5） | 新增 | 否 |
| `02_TECH_SPEC.md` | §9 模板版本与自增（P-T6） | 新增 | 否 |
| `02_TECH_SPEC.md` | §10 conflict `status`/`resolution`（P-T7） | 新增 | 否 |
| `01_PRODUCT_SPEC.md` | 附录 A.1 商品可空字段（P-A1） | 新增附录 | 否 |
| `01_PRODUCT_SPEC.md` | 附录 A.2 `ProductCreateInput`（P-A2） | 新增附录 | 否 |
| `01_PRODUCT_SPEC.md` | 附录 A.3 商品模板字段结构（P-A3） | 新增附录 | 否 |
| `01_PRODUCT_SPEC.md` | 附录 A.4 离线包类型（P-A4） | 新增附录 | 否 |
| `01_PRODUCT_SPEC.md` | 附录 A.5 `change_logs` 同步语义（P-A5） | 新增附录 | 否 |
| `01_PRODUCT_SPEC.md` | 附录 A.6 状态机允许集（P-A6） | 新增附录 | 否 |
| `01_PRODUCT_SPEC.md` | 附录 A.7 图片资产来源（P-A7） | 新增附录 | 否 |

**插入位置最终方案**：`01_PRODUCT_SPEC.md` 采用「**附录 A：Phase 1 数据契约补充**」，追加在文件最末尾，不重排、不改写原有任何章节编号。
（核对结果：当前仓库 `01_PRODUCT_SPEC.md` 实际内容止于 §4.6，并无 §5–§11；仍按你的要求采用附录 A，这样即使后续补章节也不会产生编号冲突，且所有引用统一为 `01 附录 A.x`。）

---

## 1. 补入 `02_TECH_SPEC.md`

插入位置：现有 §2 Monorepo 结构之后，按序追加 §3 → §10。

### P-T0 新增 §3 技术栈与运行规格

````markdown
---

## 3. 技术栈与运行规格

### 3.1 共享层 `packages/core`

| 依赖 | 版本策略 | 用途 |
|---|---|---|
| `zod` | 运行时依赖 | 类型与 Schema 校验（两端唯一来源） |
| `ulid` | 运行时依赖 | 主键/ID 生成（`product_id`、`asset_id`、`change_id`、`conflict_id` 等） |
| `jszip` | 运行时依赖 | `.allegro-pack` ZIP 容器读写（桌面端与移动端共用） |

`packages/core` 不依赖 Electron、React、Expo、数据库驱动；DDL 以 `.sql` 文件形式提供，不内置连接实现。

### 3.2 桌面端（主工作台）

| 依赖 | 用途 | 引入阶段 |
|---|---|---|
| `electron` | 桌面壳（主进程 / preload / 渲染进程） | Phase 2 |
| `react` + `typescript` | 渲染层 | Phase 2 |
| `vite` | 构建与开发服务器 | Phase 2 |
| `tailwindcss` + `shadcn/ui` | 样式与组件 | Phase 2 |
| `better-sqlite3` | 本地 SQLite 驱动 | Phase 2（Phase 1 仅 devDependency 供 DDL 测试） |
| `papaparse` | CSV 解析与导出（编码/分隔符） | Phase 4 |
| `fastify` | 局域网同步 HTTP 服务 | Phase 5 |
| `bonjour-service` | mDNS 局域网设备发现 | Phase 5 |
| `qrcode` | 配对二维码生成 | Phase 5 |

### 3.3 移动端（轻量客户端）

| 依赖 | 用途 | 引入阶段 |
|---|---|---|
| `react-native` + `expo` | 客户端运行时 | Phase 5 |
| `expo-sqlite` | 本地 SQLite | Phase 5 |
| `expo-camera` | 扫码配对 | Phase 5 |
| `expo-file-system` | 离线包导入导出 | Phase 5 |
| `zustand` | 客户端状态管理 | Phase 5 |

移动端不引入 CSV 解析库、不做批量导出、不编辑模板与档案；数据契约全部来自 `packages/core`。

### 3.4 运行规格

| 项 | 规格 |
|---|---|
| 同步服务端口 | 默认 `9527` |
| 监听范围 | 仅局域网地址，不监听公网，不做端口穿透 |
| 协议 | HTTP（局域网直连）；配对后请求头 `x-peer-token` |
| 数据库位置 | 用户数据目录下的单文件 SQLite；启用 WAL |
| 编码 | 所有文本 UTF-8；CSV 导入导出保证波兰语字符不乱码 |
| 无网络 | 本地功能全部可用（导入、编辑、模板、导出、离线包） |
| 时间格式 | ISO 8601 UTC 字符串 |
| ID | `ulid`（大写规范形式由实现层统一） |

### 3.5 禁止项

- 禁止 Supabase、Firebase、任何云数据库、云函数、对象存储。
- 禁止 OAuth、账号体系、登录、云端用户、云同步。
- 禁止内置 AI 面板、AI API Key 管理、第三方 AI 网页嵌入、自动翻译、自动生图。
- 禁止引入本文未列出的第三方依赖；新增依赖须先说明理由并确认。
- 禁止在移动端实现 CSV 字段映射、批量合并导出、模板/档案编辑。
````

### P-T1 新增 §4 枚举清单

````markdown
---

## 4. 枚举清单（Phase 1 定义）

唯一定义于 `packages/core/src/enums/`，两端只引用不重写。

| 枚举 | 取值 | 说明 |
|---|---|---|
| `ProductStatus` | `draft` \| `ready` \| `exported` \| `archived` | 状态机见 §10 与 01 附录 A.6 |
| `OfferProductMode` | `single` \| `multi` | 创建默认 `single` |
| `Condition` | `new` \| `used` \| `refurbished` \| `damaged` | 默认 `new` |
| `PackageCondition` | `original` \| `damaged` \| `missing` | **暂定**，Phase 4 前对照 Allegro 模板复核；扩值需迁移 CHECK |
| `DescriptionLanguage` | `polski` | 暂定仅此值；扩值需迁移 CHECK |
| `CategoryParamValueType` | `string` \| `number` \| `enum` \| `multi_enum` \| `boolean` | 类目参数类型 |
| `TemplateFieldPolicy` | `prefill` \| `must_fill` \| `default_value` \| `prefix_auto` \| `profile_ref` \| `empty` | 模板字段策略（唯一命名，不使用 `TemplateFieldStrategy`） |
| `TemplateType` | `manufacturer` \| `category` \| `global` | 模板类型，决定应用顺序 |
| `CounterScope` | `template` \| `manufacturer` \| `global` | 自动编号作用域 |
| `ChangeEntityType` | `product` \| `asset` \| `manufacturer_profile` \| `responsible_person_profile` \| `safety_info_template` \| `product_template` | 变更/冲突实体 |
| `ChangeAction` | `create` \| `update` \| `delete` | 变更动作 |
| `ChangeSource` | `desktop` \| `mobile` \| `import` \| `pack` | 变更来源 |
| `ConflictStatus` | `unresolved` \| `resolved` | 冲突状态 |
| `ConflictResolution` | `keep_local` \| `keep_remote` \| `manual` | 冲突解决方式 |
| `SyncRunStatus` | `idle` \| `running` \| `blocked_by_conflict` \| `success` \| `failed` | 同步状态 |
| `ExportJobStatus` | `queued` \| `running` \| `succeeded` \| `failed` \| `cancelled` | 导出任务状态 |
| `PackExportType` | `full` \| `changes` | 离线包类型 |

**常量**

```ts
SYSTEM_FIELDS = ['product_id','created_at','updated_at',
                 'sygnatura_manual_override','manufacturer_snapshot','responsible_person_snapshot']

// 模板不得设置：系统字段 + 状态 + 安全信息确认
TEMPLATE_FORBIDDEN_FIELDS = [...SYSTEM_FIELDS, 'product_status', 'safety_info_confirmed']

// 模板 defaults 额外禁止
TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS = [
  ...TEMPLATE_FORBIDDEN_FIELDS,
  'price','gtin','sygnatura',
  'manufacturer_profile_id','responsible_person_profile_id','safety_info'
]

MUST_FILL_FIELDS = ['price','gtin']        // 只允许 must_fill / empty 策略
DEFAULT_SYGNATURA_PREFIX = ''
DEFAULT_SYGNATURA_DIGITS = 6
GTIN_ALLOWED_LENGTHS = [8, 12, 13, 14]

// field_policies 逐字段允许的策略
FIELD_POLICY_ALLOWLIST = {
  sygnatura: ['prefix_auto','empty'],
  price: ['must_fill','empty'],
  gtin: ['must_fill','empty'],
}
```
````

### P-T2 新增 §5 数据模型 DDL

````markdown
---

## 5. 数据模型与 SQLite DDL（Phase 1）

约定：时间 `TEXT`（ISO 8601 UTC）；布尔 `INTEGER 0/1` + `CHECK`；JSON `TEXT` + `json_valid()`；`updated_at` 由应用层维护。
落盘：`packages/core/src/db/schema.sql`、`packages/core/src/db/migrations/0001_init.sql`。

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE manufacturer_profiles (
  profile_id   TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  address_line TEXT NOT NULL DEFAULT '',
  postal_city  TEXT NOT NULL DEFAULT '',
  country      TEXT NOT NULL DEFAULT 'PL',
  email        TEXT NOT NULL DEFAULT '',
  phone        TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE responsible_person_profiles (
  profile_id   TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  address_line TEXT NOT NULL DEFAULT '',
  postal_city  TEXT NOT NULL DEFAULT '',
  country      TEXT NOT NULL DEFAULT 'PL',
  email        TEXT NOT NULL DEFAULT '',
  phone        TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE safety_info_templates (
  template_id             TEXT PRIMARY KEY,
  name                    TEXT NOT NULL,
  category_scope          TEXT,
  content_pl              TEXT NOT NULL,
  requires_manual_confirm INTEGER NOT NULL DEFAULT 1
                          CHECK (requires_manual_confirm IN (0,1)),
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL
);

CREATE TABLE category_param_defs (
  param_id       TEXT NOT NULL,
  category_id    TEXT NOT NULL,
  label_pl       TEXT NOT NULL,
  label_zh       TEXT,
  value_type     TEXT NOT NULL
                 CHECK (value_type IN ('string','number','enum','multi_enum','boolean')),
  required       INTEGER NOT NULL DEFAULT 0 CHECK (required IN (0,1)),
  allowed_values TEXT CHECK (allowed_values IS NULL OR json_valid(allowed_values)),
  sort_order     INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  PRIMARY KEY (category_id, param_id),
  CHECK (value_type NOT IN ('enum','multi_enum')
         OR (allowed_values IS NOT NULL AND json_array_length(allowed_values) > 0)),
  CHECK (value_type IN ('enum','multi_enum') OR allowed_values IS NULL)
);
CREATE INDEX idx_category_param_defs_category
  ON category_param_defs (category_id, sort_order);

CREATE TABLE product_templates (
  template_id                   TEXT PRIMARY KEY,
  name                          TEXT NOT NULL,
  template_type                 TEXT NOT NULL DEFAULT 'global'
                                CHECK (template_type IN ('manufacturer','category','global')),
  priority                      INTEGER NOT NULL DEFAULT 0 CHECK (priority >= 0),
  match_rules                   TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(match_rules)),
  defaults                      TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(defaults)),
  category_defaults             TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(category_defaults)),
  field_policies                TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(field_policies)),
  manufacturer_profile_id       TEXT REFERENCES manufacturer_profiles (profile_id),
  responsible_person_profile_id TEXT REFERENCES responsible_person_profiles (profile_id),
  safety_info_template_id       TEXT REFERENCES safety_info_templates (template_id),
  version                       INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at                    TEXT NOT NULL,
  updated_at                    TEXT NOT NULL
);
CREATE INDEX idx_product_templates_ordering
  ON product_templates (template_type, priority);

CREATE TABLE products (
  product_id                    TEXT PRIMARY KEY,
  sygnatura                     TEXT NOT NULL UNIQUE,
  sygnatura_manual_override     INTEGER NOT NULL DEFAULT 0
                                CHECK (sygnatura_manual_override IN (0,1)),
  name                          TEXT NOT NULL,
  category_id                   TEXT NOT NULL,
  category_path                 TEXT,
  offer_product_mode            TEXT NOT NULL DEFAULT 'single'
                                CHECK (offer_product_mode IN ('single','multi')),
  gtin                          TEXT,
  brand                         TEXT NOT NULL DEFAULT 'bez marki',
  condition                     TEXT NOT NULL DEFAULT 'new'
                                CHECK (condition IN ('new','used','refurbished','damaged')),
  manufacturer_code             TEXT,
  package_condition             TEXT
                                CHECK (package_condition IS NULL
                                       OR package_condition IN ('original','damaged','missing')),
  price_minor                   INTEGER,   -- 单位：格罗希（1 PLN = 100 gr）
  stock                         INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  description                   TEXT,
  description_language          TEXT NOT NULL DEFAULT 'polski'
                                CHECK (description_language IN ('polski')),
  safety_info                   TEXT,
  safety_info_confirmed         INTEGER NOT NULL DEFAULT 0
                                CHECK (safety_info_confirmed IN (0,1)),
  manufacturer_profile_id       TEXT REFERENCES manufacturer_profiles (profile_id),
  manufacturer_snapshot         TEXT CHECK (manufacturer_snapshot IS NULL
                                            OR json_valid(manufacturer_snapshot)),
  responsible_person_profile_id TEXT REFERENCES responsible_person_profiles (profile_id),
  responsible_person_snapshot   TEXT CHECK (responsible_person_snapshot IS NULL
                                            OR json_valid(responsible_person_snapshot)),
  category_params               TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(category_params)),
  product_status                TEXT NOT NULL DEFAULT 'draft'
                                CHECK (product_status IN ('draft','ready','exported','archived')),
  created_at                    TEXT NOT NULL,
  updated_at                    TEXT NOT NULL,
  CHECK (length(name) <= 75),
  CHECK (length(sygnatura) <= 100),
  CHECK (manufacturer_code IS NULL OR length(manufacturer_code) <= 45),
  CHECK (price_minor IS NULL OR price_minor > 0)
);
CREATE INDEX idx_products_status   ON products (product_status);
CREATE INDEX idx_products_category ON products (category_id);
CREATE INDEX idx_products_updated  ON products (updated_at);
CREATE INDEX idx_products_name     ON products (name);

CREATE TABLE assets (
  asset_id           TEXT PRIMARY KEY,
  product_id         TEXT NOT NULL REFERENCES products (product_id) ON DELETE CASCADE,
  file_path          TEXT,
  url                TEXT,
  sort_order         INTEGER NOT NULL CHECK (sort_order >= 0),
  is_thumbnail       INTEGER NOT NULL DEFAULT 0 CHECK (is_thumbnail IN (0,1)),
  is_ai_generated    INTEGER NOT NULL DEFAULT 0 CHECK (is_ai_generated IN (0,1)),
  needs_ai_watermark INTEGER NOT NULL DEFAULT 0 CHECK (needs_ai_watermark IN (0,1)),
  created_at         TEXT NOT NULL,
  UNIQUE (product_id, sort_order),
  CHECK (file_path IS NOT NULL OR url IS NOT NULL)
);
CREATE UNIQUE INDEX ux_assets_single_thumbnail
  ON assets (product_id) WHERE is_thumbnail = 1;
CREATE INDEX idx_assets_product ON assets (product_id, sort_order);

CREATE TABLE code_counters (
  template_id  TEXT NOT NULL DEFAULT '',
  scope        TEXT NOT NULL CHECK (scope IN ('template','manufacturer','global')),
  scope_ref_id TEXT NOT NULL DEFAULT '',
  prefix       TEXT NOT NULL DEFAULT '',
  current_seq  INTEGER NOT NULL DEFAULT 0 CHECK (current_seq >= 0),
  digits       INTEGER NOT NULL DEFAULT 6 CHECK (digits BETWEEN 1 AND 10),
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (template_id, scope, scope_ref_id, prefix),
  CHECK (
    (scope = 'global' AND scope_ref_id = '') OR
    (scope <> 'global' AND scope_ref_id <> '')
  )
);

CREATE TABLE change_logs (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  change_id   TEXT NOT NULL UNIQUE,
  device_id   TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN (
                'product','asset','manufacturer_profile',
                'responsible_person_profile','safety_info_template','product_template')),
  entity_id   TEXT NOT NULL,
  field       TEXT NOT NULL,
  action      TEXT NOT NULL CHECK (action IN ('create','update','delete')),
  old_value   TEXT,
  new_value   TEXT,
  source      TEXT NOT NULL CHECK (source IN ('desktop','mobile','import','pack')),
  changed_at  TEXT NOT NULL
);
CREATE INDEX idx_change_logs_entity ON change_logs (entity_type, entity_id, seq);
CREATE INDEX idx_change_logs_seq    ON change_logs (seq);

CREATE TABLE conflict_logs (
  conflict_id       TEXT PRIMARY KEY,
  entity_type       TEXT NOT NULL CHECK (entity_type IN (
                      'product','asset','manufacturer_profile',
                      'responsible_person_profile','safety_info_template','product_template')),
  entity_id         TEXT NOT NULL,
  field             TEXT NOT NULL,
  base_value        TEXT,
  local_value       TEXT,
  remote_value      TEXT,
  local_changed_at  TEXT,
  remote_changed_at TEXT,
  local_device_id   TEXT NOT NULL,
  remote_device_id  TEXT NOT NULL,
  local_seq         INTEGER,
  remote_seq        INTEGER,
  status            TEXT NOT NULL DEFAULT 'unresolved'
                    CHECK (status IN ('unresolved','resolved')),
  resolution        TEXT
                    CHECK (resolution IS NULL
                           OR resolution IN ('keep_local','keep_remote','manual')),
  resolved_value    TEXT,
  resolved_at       TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  CHECK (status <> 'resolved' OR (resolution IS NOT NULL AND resolved_at IS NOT NULL)),
  CHECK (status <> 'unresolved' OR resolution IS NULL)
);
CREATE UNIQUE INDEX ux_conflict_unresolved
  ON conflict_logs (entity_type, entity_id, field, local_device_id, remote_device_id)
  WHERE status = 'unresolved';
CREATE INDEX idx_conflict_logs_status ON conflict_logs (status);
CREATE INDEX idx_conflict_logs_entity ON conflict_logs (entity_type, entity_id);

CREATE TABLE sync_state (
  peer_device_id    TEXT PRIMARY KEY,
  peer_name         TEXT NOT NULL DEFAULT '',
  peer_token        TEXT,
  last_sent_seq     INTEGER NOT NULL DEFAULT 0 CHECK (last_sent_seq >= 0),
  last_received_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_received_seq >= 0),
  last_sync_at      TEXT,
  sync_status       TEXT NOT NULL DEFAULT 'idle'
                    CHECK (sync_status IN
                           ('idle','running','blocked_by_conflict','success','failed')),
  updated_at        TEXT NOT NULL
);

CREATE TABLE change_log_peer_state (
  change_id      TEXT NOT NULL REFERENCES change_logs (change_id) ON DELETE CASCADE,
  peer_device_id TEXT NOT NULL REFERENCES sync_state (peer_device_id) ON DELETE CASCADE,
  synced         INTEGER NOT NULL DEFAULT 0 CHECK (synced IN (0,1)),
  updated_at     TEXT NOT NULL,
  PRIMARY KEY (change_id, peer_device_id)
);
CREATE INDEX idx_change_log_peer_state_pending
  ON change_log_peer_state (peer_device_id, synced);

CREATE TABLE export_jobs (
  job_id              TEXT PRIMARY KEY,
  file_name           TEXT NOT NULL,
  file_path           TEXT NOT NULL DEFAULT '',
  template_id         TEXT REFERENCES product_templates (template_id),
  template_version    INTEGER,
  selected_count      INTEGER NOT NULL DEFAULT 0 CHECK (selected_count >= 0),
  warnings_count      INTEGER NOT NULL DEFAULT 0 CHECK (warnings_count >= 0),
  status              TEXT NOT NULL DEFAULT 'queued'
                      CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
  error_message       TEXT,
  validation_snapshot TEXT CHECK (validation_snapshot IS NULL
                                  OR json_valid(validation_snapshot)),
  created_at          TEXT NOT NULL,
  finished_at         TEXT,
  CHECK (status <> 'succeeded' OR finished_at IS NOT NULL)
);
CREATE INDEX idx_export_jobs_created ON export_jobs (created_at);
CREATE INDEX idx_export_jobs_status  ON export_jobs (status);

CREATE TABLE import_mappings (
  mapping_id       TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  encoding         TEXT NOT NULL DEFAULT 'utf-8'
                   CHECK (encoding IN ('utf-8','utf-8-bom')),
  delimiter        TEXT NOT NULL DEFAULT ','
                   CHECK (delimiter IN (',',';')),
  header_signature TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(header_signature)),
  field_map        TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(field_map)),
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE TABLE app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL CHECK (json_valid(value)),
  updated_at TEXT NOT NULL
);
```

**约束边界**：DDL 只保证主键/外键、枚举 CHECK、`sygnatura` 唯一、系统字段非空、JSON 合法性、缩略图唯一、资产来源非空、计数器作用域一致；业务必填在 `validation/` 按 `draft`/`ready`/`export` 三阶段强制。
**建表顺序**：`sync_state` 必须先于 `change_log_peer_state`。
````

### P-T3 新增 §6 关键表字段说明

````markdown
---

## 6. 关键表字段说明（Phase 1）

### 6.1 `products`

| 字段 | 可空 | 默认 | 说明 |
|---|---|---|---|
| `product_id`/`created_at`/`updated_at` | 否 | — | 系统字段（`ulid` 生成） |
| `sygnatura` | 否 | — | ≤100，唯一（BINARY）；创建时可省略由系统生成 |
| `sygnatura_manual_override` | 否 | 0 | 系统字段；手填 `sygnatura` 置 1 |
| `name` | 否 | — | ≤75；创建必填 |
| `category_id` | 否 | — | 创建必填；切换需重新加载参数定义 |
| `category_path` | 是 | NULL | `ready` 前补齐 |
| `offer_product_mode` | 否 | `single` | 可省略 |
| `gtin` | 是 | NULL | `must_fill`：ready/导出必填；8/12/13/14 位数字 |
| `brand` | 否 | `bez marki` | 可省略 |
| `condition` | 否 | `new` | 可省略 |
| `manufacturer_code` | 是 | NULL | ≤45 |
| `package_condition` | 是 | NULL | 枚举暂定 |
| `price_minor` | 是 | NULL | **整数格罗希**；领域 `price` 转换 |
| `stock` | 否 | 0 | 可省略 |
| `description` | 是 | NULL | 可省略 |
| `description_language` | 否 | `polski` | 可省略 |
| `safety_info` | 是 | NULL | 可省略；模板可预置，仍需人工确认 |
| `safety_info_confirmed` | 否 | 0 | **系统字段**，创建固定 false，仅「人工确认」动作可置 1 |
| `manufacturer_profile_id`/`responsible_person_profile_id` | 是 | NULL | ready 前必须存在 |
| `manufacturer_snapshot`/`responsible_person_snapshot` | 是 | NULL | 系统字段，入参不得携带 |
| `category_params` | 否 | `{}` | 可省略；`multi_enum` 为数组 |
| `product_status` | 否 | `draft` | 系统字段 |

**金额换算**：`price_minor = Math.round(price * 100)`；`price = price_minor / 100`；测试断言用整数。

### 6.2 `product_templates`

| 字段 | 说明 |
|---|---|
| `template_type` | `manufacturer`/`category`/`global`，应用权重 3/2/1 |
| `priority` | 同 `template_type` 内越大越优先 |
| `match_rules` | `category_ids`/`brand`/`sygnatura_prefixes`/`name_keywords` |
| `defaults` | 唯一默认值来源；可含 `sygnatura_prefix`；键不得属 `TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS` |
| `category_defaults` | `{ [category_id]: CategoryParams }` |
| `field_policies` | `{ [field]: TemplateFieldPolicy }`，值仅为策略字符串；键不得属 `TEMPLATE_FORBIDDEN_FIELDS` |
| `manufacturer_profile_id`/`responsible_person_profile_id` | 档案引用；`profile_ref` 统一用此处 |
| `safety_info_template_id` | 安全信息模板引用 |
| `version` | 每次保存 +1 |

**允许字段**：三处 JSON 的键必须属于商品字段字典；未知键 → `TEMPLATE_UNKNOWN_FIELD`。
**逐字段策略限制**：`sygnatura` 仅 `prefix_auto`/`empty`；`price`/`gtin` 仅 `must_fill`/`empty`；`safety_info_confirmed` 不允许出现。
**应用顺序**：`manufacturer(3) > category(2) > global(1)`；同权重按 `priority` 降序、`created_at` 升序。

### 6.3 `change_logs`

`seq`（全局自增，增量基准）、`change_id`、`device_id`、`entity_type`（6 类）、`entity_id`、`field`、`action`、`old_value`、`new_value`、`source`、`changed_at`；**无 `synced`**。

### 6.4 `change_log_peer_state`

`(change_id, peer_device_id)` 主键；`synced` 0/1；`updated_at`；随 `change_logs`/`sync_state` 级联删除。

### 6.5 `conflict_logs`

`field`、三方值、`local_changed_at`/`remote_changed_at`、双方设备与 seq、`status`/`resolution`/`resolved_value`/`resolved_at`；唯一性用部分唯一索引 `ux_conflict_unresolved`（仅 `unresolved`），历史冲突保留。

### 6.6 `code_counters`

`template_id`（无模板 `''`）、`scope`（`template`/`manufacturer`/`global`）、`scope_ref_id`、`prefix`、`current_seq`、`digits`（默认 6）；主键 `(template_id, scope, scope_ref_id, prefix)`。

### 6.7 `sync_state`

`peer_device_id` 主键、`peer_name`、`peer_token`、`last_sent_seq`、`last_received_seq`、`last_sync_at`、`sync_status`；本机身份存 `app_settings`。

### 6.8 `export_jobs`

`template_id` + `template_version`、`selected_count`、`warnings_count`、5 值状态、`validation_snapshot`、`created_at`/`finished_at`。
````

### P-T4 新增 §7 `.allegro-pack` 契约

````markdown
---

## 7. `.allegro-pack` 容器与 manifest 契约（Phase 1）

```text
allegro-pack.zip
├── manifest.json
├── data/
│   ├── products.json  assets.json  manufacturer_profiles.json
│   ├── responsible_person_profiles.json  safety_info_templates.json
│   ├── product_templates.json  category_param_defs.json
│   └── base_snapshots.json          # 可选，仅 changes 包；结构 Phase 5 再定
└── assets/                          # includes_assets=false 时缺省
```

`manifest.json`：

| 字段 | 类型 | 说明 |
|---|---|---|
| `format` | `"allegro-pack"` | 固定标识 |
| `pack_version` | number | 容器版本，当前 `1`；不支持版本必须报错 |
| `export_type` | `"full"` \| `"changes"` | 全量 / 增量 |
| `base_last_seq` | number | 增量基线；`full` 必须为 `0` |
| `record_count` | number | 各实体记录数之和 |
| `includes_assets` | boolean | 是否含图片二进制 |
| `created_at` / `device_id` / `app_version` | string | 生成信息 |
| `checksum_algorithm` | `"sha256"` | 摘要算法 |
| `checksum` | string | 规范化摘要 hex |

**资产元数据（`PackAssetEntry`）**：`asset_id`、`product_id`、`url`、`checksum`、`size`、`sort_order`、`is_thumbnail`、`is_ai_generated`、`needs_ai_watermark`。
**不包含 `file_path`**：本地路径由导入端决定；`includes_assets=false` 时仅同步元数据，导入端只用 `asset_id`/`url`/`checksum`。

**payload**：实体数组（products/assets/profiles/safety_info_templates/product_templates/category_param_defs）+ 可选 `base_snapshots`（Phase 5 再定结构，Phase 1 不校验）。
**不含 `change_logs`**：包内不携带历史日志；导入产生的实体变化**写新日志**（`source='pack'`）。
**checksum**：规范化 JSON（键排序 + UTF-8）逐文件摘要 + `assets/` 按路径排序摘要，合并为 SHA-256；`includes_assets=false` 时不含资产二进制。

```ts
computeChecksum(input: { data: Uint8Array; assets: Array<{ path: string; bytes: Uint8Array }> }): string
verifyChecksum(manifest: AllegroPackManifest, computed: string): boolean
writeAllegroPack(input: { payload; export_type; base_last_seq; includes_assets; device_id; app_version }): Promise<Uint8Array>
readAllegroPack(bytes: Uint8Array): Promise<{ manifest; payload; checksum_ok: boolean }>
inspectAllegroPack(bytes: Uint8Array): Promise<AllegroPackManifest>
```
````

### P-T5 新增 §8 同步 API 契约

````markdown
---

## 8. 局域网同步 API 契约（Phase 5 实现，Phase 1 定义）

- Fastify，默认端口 `9527`，仅监听局域网；配对后请求头 `x-peer-token`。
- 错误体：`{ "error": { "code": string, "message": string, "details"?: unknown } }`
- 错误码：`TOKEN_INVALID`、`VERSION_UNSUPPORTED`、`CHECKSUM_MISMATCH`、`SYNC_BLOCKED_BY_CONFLICT`、`ASSET_NOT_FOUND`（**不使用 `CONFLICT_UNRESOLVED`**）。

### 8.1 `GET /sync/manifest?since_seq=<number>`

```json
{
  "device_id": "dev_desktop_01",
  "latest_seq": 1024,
  "unresolved_conflict_count": 0,
  "changes": [
    {
      "change_id": "chg_0001", "seq": 1020, "device_id": "dev_desktop_01",
      "entity_type": "product", "entity_id": "prd_0001", "field": "price",
      "action": "update", "old_value": 19.99, "new_value": 21.5,
      "source": "desktop", "changed_at": "2026-12-25T08:00:00.000Z"
    }
  ],
  "assets": [
    { "asset_id": "ast_0001", "product_id": "prd_0001", "url": null,
      "checksum": "sha256:...", "size": 245123 }
  ]
}
```

`changes` 项不含 `synced`：推送状态按对端记录在 `change_log_peer_state`，水位在 `sync_state.last_sent_seq`/`last_received_seq`。

### 8.2 `POST /sync/changes`

```json
// 请求
{ "device_id": "dev_mobile_01", "base_last_seq": 1010, "changes": [ /* 同上结构 */ ] }
// 200
{
  "accepted": 12,
  "applied": [ { "entity_type": "product", "entity_id": "prd_0001", "field": "stock", "from": "remote" } ],
  "conflicts": [ /* ConflictLog[]，status 恒为 unresolved */ ],
  "latest_seq": 1030,
  "sync_status": "blocked_by_conflict"
}
```

- 同字段双方修改且值不同 → 写 `conflict_logs`（`unresolved`），`sync_status="blocked_by_conflict"`。
- 存在 `unresolved` 冲突时**不得**把同步标记完成（不写 `sync_state.sync_status='success'`）。
- 合并产生的本机字段变化写**新** `change_logs`（`source` 按来源，`device_id=本机`），不导入对端历史日志。

### 8.3 `GET /sync/assets/:assetId`

`200` 二进制流 + `x-checksum`；`404` → `ASSET_NOT_FOUND`。

### 8.4 `POST /sync/assets`

```json
// 请求
{ "asset_id": "ast_0002", "product_id": "prd_0001", "content_base64": "...", "checksum": "sha256:..." }
// 200
{ "asset_id": "ast_0002", "stored": true, "checksum": "sha256:..." }
// 409
{ "error": { "code": "CHECKSUM_MISMATCH", "message": "..." } }
```

图片可只同步元数据（`includes_assets=false` 或按需拉取）。
````

### P-T6 新增 §9 模板版本与自增规则

````markdown
---

## 9. `product_templates.version` 与自增规则

- `version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)`。
- **每次保存模板即 `version + 1`**（`nextTemplateVersion(prev) = prev + 1`），由 Phase 3 保存动作调用；Phase 1 只提供纯函数与类型。
- 批量应用模板不递增版本；模板修改不自动回写已有商品。
- 合并导出时把当前 `version` 写入 `export_jobs.template_version`，用于溯源。
````

### P-T7 新增 §10 conflict `status` / `resolution` 说明

````markdown
---

## 10. 冲突 `status` 与 `resolution` 的关系

- 01 硬约束 12：同字段冲突写 `conflict_logs`，状态 `unresolved` 阻塞同步完成 → `status`。
- 03 Phase 5：冲突处理后 `resolution` 正确落库 → `resolution`。

| `status` | `resolution` | 含义 |
|---|---|---|
| `unresolved` | 必须 `NULL` | 未处理，阻塞同步完成 |
| `resolved` | `keep_local` / `keep_remote` / `manual` | 已处理，`resolved_at` 必须非空 |

**历史冲突保留**：部分唯一索引 `ux_conflict_unresolved` 只约束 `unresolved` 行；同字段可积累多条 `resolved` 历史。
阻塞同步时统一返回 `SYNC_BLOCKED_BY_CONFLICT`。
解决动作只更新冲突行与目标实体字段，不静默覆盖；`manual` 必须提供 `resolved_value`。
````

---

## 2. 补入 `01_PRODUCT_SPEC.md`

插入位置：**文件最末尾，新增「附录 A：Phase 1 数据契约补充」**。不重排、不改写原有章节（当前文件止于 §4.6，仍按附录追加以确保编号安全）。

### P-A1 附录 A.1 商品可空字段

````markdown
---

## 附录 A：Phase 1 数据契约补充

本附录补充 Phase 1 已确定、正文未展开的契约。**不改变正文任何既有规则**：`price` 与 `gtin` 仍为 `must_fill`，模板仍不得静默填充；区别仅在「必填的校验时点」。

### A.1 商品可空字段（draft 期允许为空）

| 字段 | draft | ready | export | 说明 |
|---|---|---|---|---|
| `sygnatura` | 可省略（系统生成） | 必须存在 | 必须存在 | 手填时置 `sygnatura_manual_override=true` |
| `price` | 允许空 | 必填且 > 0 | 必填 | `must_fill`，模板不得填充 |
| `gtin` | 允许空 | 必填 | 必填 | `must_fill`；8/12/13/14 位数字，校验位不符仅 warning |
| `category_path` | 允许空 | 建议非空（warning） | 必填 | 由类目选择带出 |
| `safety_info` | 允许空 | 必填 | 必填 | 模板可预置，仍需人工确认 |
| `manufacturer_profile_id` / `responsible_person_profile_id` | 允许空 | 必填且档案存在 | 必填 | 引用档案库 |
| `manufacturer_snapshot` / `responsible_person_snapshot` | 系统字段 | 系统字段 | 系统字段 | 入参不得携带 |

补充约定：

- 空串读写层归一化为 `null`。
- 单一 `Product` 类型承载所有状态，不拆 `ProductDraft`/`Product`。
- `must_fill` 语义：**进入 `ready` 与导出前必须人工填写，且任何模板策略都不得填充**。
````

### P-A2 附录 A.2 `ProductCreateInput`

````markdown
### A.2 `ProductCreateInput`（创建入参）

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

| 入参不可出现的键 | 原因 |
|---|---|
| `product_id` / `created_at` / `updated_at` | 系统字段 |
| `product_status` | 固定 `draft` |
| `sygnatura_manual_override` | 由是否手填 `sygnatura` 推导 |
| `safety_info_confirmed` | 仅「人工确认」动作可置 true |
| `manufacturer_snapshot` / `responsible_person_snapshot` | 系统字段 |

- `sygnatura` 省略 → `allocateSygnatura` 生成；手动传入 → 唯一性校验（重复 `SYGNATURA_DUPLICATE`）并置 `sygnatura_manual_override=true`。
- `price` / `gtin` 允许为空、无默认值、不接受模板注入。
- 除 `name`/`category_id` 外全部可省略。
````

### P-A3 附录 A.3 商品模板字段结构

````markdown
### A.3 商品模板字段结构

| 字段 | 说明 |
|---|---|
| `template_id` / `name` | 标识与名称 |
| `template_type` | `manufacturer` / `category` / `global` |
| `priority` | 同 `template_type` 内越大越优先 |
| `match_rules` | `category_ids` / `brand` / `sygnatura_prefixes` / `name_keywords` |
| `defaults` | 唯一默认值来源；可含 `sygnatura_prefix`；不得含 `price`/`gtin`/`sygnatura`/两个档案 id/`safety_info`/`safety_info_confirmed` |
| `category_defaults` | `{ [category_id]: CategoryParams }` |
| `field_policies` | `{ [field]: TemplateFieldPolicy }`，值仅为策略字符串 |
| `manufacturer_profile_id` / `responsible_person_profile_id` | 档案引用 |
| `safety_info_template_id` | 安全信息模板引用 |
| `version` | 每次保存 +1 |

```ts
type TemplateFieldPolicy =
  | 'prefill' | 'must_fill' | 'default_value' | 'prefix_auto' | 'profile_ref' | 'empty'
```

逐字段限制：

| 字段 | 允许策略 |
|---|---|
| `price` / `gtin` | 仅 `must_fill` / `empty`；其他策略报 `TEMPLATE_MUST_FILL_OVERRIDE` |
| `sygnatura` | 仅 `prefix_auto` / `empty`；前缀取 `defaults.sygnatura_prefix` |
| `safety_info_confirmed` | 不允许出现在 `field_policies` |
| 其余允许字段 | 6 种策略均可 |

其他约定：

- 默认值统一放 `defaults`；`field_policies` 只表达"用不用默认值"。
- `profile_ref` 不携带 `profile_id`，统一用模板级档案引用；字段级独立档案如确有需要另行设计，不与模板级并存。
- 三处 JSON 的键必须属于商品字段字典，未知键拒绝。
- 应用顺序 `manufacturer > category > global`，同类型按 `priority` 降序、`created_at` 升序；同字段多模板冲突需提示，不静默覆盖。
- 模板不得设置 `product_status` 与 6 个系统字段；批量应用默认只填空字段，`overwrite_existing` 才覆盖并写日志；模板修改不回写已有商品。
````

### P-A4 附录 A.4 离线包类型

````markdown
### A.4 `.allegro-pack` 离线包类型

```ts
type PackExportType = 'full' | 'changes'
```

| 字段 | 说明 |
|---|---|
| `pack_version` | 容器版本，当前 `1` |
| `export_type` | `full`（全量） / `changes`（增量） |
| `base_last_seq` | 增量基线；`full` 必须 `0` |
| `record_count` | 各实体记录数之和 |
| `includes_assets` | 是否含图片二进制；`false` 时仅元数据 |

- 容器 ZIP + SHA-256。
- 资产元数据只含 `asset_id`/`url`/`checksum`/`size`/排序/AI 标记，**不含本地 `file_path`**。
- 包内不含 `change_logs`；导入产生的变化写新日志（`source='pack'`）。
- 导入复用字段级合并引擎，冲突写 `conflict_logs`，`unresolved` 阻塞完成（`SYNC_BLOCKED_BY_CONFLICT`）。
````

### P-A5 附录 A.5 `change_logs` 同步语义

````markdown
### A.5 `change_logs` 同步语义

- **粒度**：字段级；一行 = 一个实体一个字段一次变更。
- **实体范围**：`product`、`asset`、`manufacturer_profile`、`responsible_person_profile`、`safety_info_template`、`product_template`。
- **字段名**：`field`、`changed_at`。
- **序号**：`seq` 全局单调递增，`since_seq` 增量拉取基准。
- **推送状态**：`change_logs` 不存 `synced`；按对端记录在 `change_log_peer_state(change_id, peer_device_id, synced, updated_at)`，水位用 `sync_state.last_sent_seq`/`last_received_seq`（一个对端一行，含 `peer_name`）。
- **冲突**：同字段双方修改且值不同不覆盖，写 `conflict_logs`（`unresolved`）；存在 `unresolved` 时同步不得完成。
- **来源**：`desktop`/`mobile`/`import`/`pack`，仅溯源。

**日志写入规则**

| 场景 | 是否导入历史日志 | 是否写新日志 |
|---|---|---|
| 局域网同步合并 | 否（仅按 `seq` 拉变更） | **是**，`source` 按来源、`device_id` 为本机 |
| `.allegro-pack` 导入 | **否**（包内无日志） | **是**，`source='pack'` |
| 冲突解决 | — | **是**（被更新字段） |
````

### P-A6 附录 A.6 状态机允许集

````markdown
### A.6 商品状态机允许集

| 从 | 到 | 前置条件 |
|---|---|---|
| `draft` | `ready` | `validateProductForReady` 通过（含 `safety_info_confirmed=true`） |
| `ready` | `exported` | 进入导出文件后由系统置位 |
| `exported` | `ready` | 商品再次被编辑 |
| `exported` | `archived` | 用户归档 |

禁止：`draft → exported`、`draft → archived`、`ready → archived`、`exported → draft`、`archived → *`。
与 03_IMPLEMENTATION_PLAN「`draft → ready → exported → ready/archived`」一致。
````

### P-A7 附录 A.7 图片资产来源

````markdown
### A.7 图片资产来源

`assets.file_path` 与 `assets.url` **至少一个非空**：

- 本地上传：`file_path` 非空、`url` 可空。
- 外部 URL：`url` 非空、`file_path` 为空。
- 两者皆空 → `ASSET_SOURCE_MISSING`。

其余不变：每商品最多 16 张、必须且仅一张缩略图、默认第一张、可调顺序、每张独立标记 `is_ai_generated` 与 `needs_ai_watermark`。
````

---

## 3. 明确不修改的既有产品决策

| # | 既有决策 | 出处 | 本补丁态度 |
|---|---|---|---|
| 1 | 业务数据存本地 SQLite，无云数据库 | 00 硬约束 1、02 §1.1 | 不变 |
| 2 | 桌面端主库，移动端轻量客户端 | 00 硬约束 2 | 不变 |
| 3 | 禁止 Supabase/Firebase/OAuth/登录/云同步 | 00 硬约束 3 | 不变；02 §3.5 追加同义禁止项 |
| 4 | `price`、`gtin` 永远 `must_fill`，模板不得静默填充 | 00 硬约束 4、01 §4.1 | 不变；A.1 只明确校验时点，A.3 进一步限定策略 |
| 5 | 模板不得设置 6 个系统字段 | 00 硬约束 5 | 不变；补丁把 `safety_info_confirmed` 也纳入模板禁止字段（加强而非放松） |
| 6 | 模板不得设置 `product_status`；新建固定 `draft` | 00 硬约束 6 | 不变 |
| 7 | `sygnatura` 前缀 + 自动编号，手改置 `sygnatura_manual_override=true` | 00 硬约束 7 | 不变；补充 B2 格式与三作用域 |
| 8 | 制造商/负责人「档案库 + 模板引用」，商品存引用 ID + 快照 | 00 硬约束 8 | 不变 |
| 9 | 安全信息 = 模板段落 + 人工确认，导出前必须 `safety_info_confirmed=true` | 00 硬约束 9 | 不变；A.2 明确该字段不可由入参设置 |
| 10 | 类目参数支持 `multi_enum`，切主类目重载定义 | 00 硬约束 10 | 不变 |
| 11 | 图片最多 16 张、必须且仅一张缩略图、默认第一张、可调序、独立 AI 标记 | 00 硬约束 11、01 §4.5 | 不变；A.7 仅新增「来源至少一个」 |
| 12 | 字段级合并；冲突写 `conflict_logs`，`unresolved` 阻塞；不得静默覆盖 | 00 硬约束 12 | 不变；§10 解释 status/resolution |
| 13 | 两端共用 `packages/core`，不得重复实现 | 00 硬约束 13 | 不变；02 §3 明确共享依赖 |
| 14 | 移动端只读模板/档案/安全信息模板 | 00 硬约束 14 | 不变 |
| 15 | CSV 保证波兰语不乱码，导出前强制校验 | 00 硬约束 15 | 不变（Phase 4） |
| 16 | 不内置 AI 面板/API Key/第三方 AI 网页 | 00 产品定位、01 §2 | 不变；02 §3.5 追加 |
| 17 | 状态机 `draft → ready → exported → ready/archived` | 00 硬约束 6、03 Phase 2 | 不变；A.6 与文档对齐 |
| 18 | 模板修改不回写已有商品；批量应用默认只填空字段 | 03 Phase 3 | 不变 |
| 19 | 多 peer `sync_state`（单 peer 假设不成立） | 本轮修订 | 修正设计稿，非改原文（原文未定义该表） |
| 20 | 技术栈落点（Electron/Expo 依赖） | 本轮修订 | 补 02 空白，未改动 00/03 的任何约束 |

**新增内容性质**：全部为「原文未定义的落地契约」与「原文条款的解释性说明」；**未删除、未改写任何既有句子**。

---

## 4. 落盘方式（确认后执行）

1. `02_TECH_SPEC.md`：§2 之后追加 `---` + §3–§10（P-T0 → P-T7）。
2. `01_PRODUCT_SPEC.md`：文件末尾追加 `---` + 「附录 A：Phase 1 数据契约补充」（A.1–A.7），不重排编号。
3. 不触碰 `00_SYSTEM_PROMPT.md`、`03_IMPLEMENTATION_PLAN.md`。
4. 落盘后按 `docs/PHASE1_CORE_DESIGN.md` v4 开始写 `packages/core` 代码与测试。

---

## 5. 结论落点（原 6 个阻塞项）

| 确认项 | 结论 | 写入位置 |
|---|---|---|
| B1 `price` 精度 | INTEGER 格罗希，列 `price_minor`，领域 `price` 为 PLN | 02 §5 / §6.1，01 A.1/A.2 |
| B2 `sygnatura` 格式 | prefix 默认 `''`、digits 6、分隔符空、三作用域 + `scope_ref_id`、唯一性 BINARY | 02 §4 / §5 / §6.6，01 A.2/A.3 |
| B3 枚举 | `condition` 四项定稿；**`package_condition` 仍暂定**，扩值需迁移 | 02 §4 / §5，01 A.1/A.3 |
| B4 `gtin` | 8/12/13/14 位数字；校验位 warning；draft 可空 | 02 §5 / §6.1，01 A.1 |
| B5 pack | ZIP（`jszip`）+ SHA-256；`full\|changes`；不含 `change_logs` | 02 §7，01 A.4 |
| B6 目录与依赖 | 允许 `db/`；`zod`/`ulid`/`jszip`/`vitest`/`typescript`/`better-sqlite3`(dev) | 02 §3 / §5 路径说明 |

> 确认本 v3 草案后我再落盘 01/02；当前未改动任何原始文档，也未写实现代码。
