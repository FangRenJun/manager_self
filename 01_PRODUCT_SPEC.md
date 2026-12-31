# 01_PRODUCT_SPEC.md

# Allegro 商品管理与 CSV 工作台 — 产品规格

## 1. 产品定位

本地优先的电商商品管理工具，面向单个 Allegro 卖家自用。

- 桌面端：主工作台，负责 CSV 导入、字段映射、校验、商品库、模板管理、档案库、合并导出、局域网同步服务。
- 移动端：轻量客户端，负责查看商品、快速编辑、新建简化商品、产生变更日志、扫码同步、离线包导入导出。
- 无云服务、无账号体系、无登录、无云同步。
- 不内置 AI 功能：不做 AI 面板、不做 API Key 管理、不嵌入第三方 AI 网页。
- 只保留与 AI 图片合规相关的字段标记：`is_ai_generated`、`needs_ai_watermark`。

## 2. 产品边界

### 保留
- CSV 导入、编码识别、分隔符识别、字段映射、预览校验、错误报告
- 商品库列表、搜索、筛选、详情编辑
- 商品模板：默认值、类目默认值、档案引用、字段策略、自动编号
- 制造商档案库、负责人档案库、安全信息模板库
- 多选商品合并导出 CSV
- 导出任务记录
- 变更日志、局域网同步、冲突处理
- `.allegro-pack` 离线包导入导出
- 纯手动辅助入口：复制字段内容、导出待处理清单

### 不做
- 云同步、账号体系、登录、OAuth
- 内置 AI 侧边栏、AI API Key 管理
- 自动翻译、自动生成描述、AI 生图
- 移动端 CSV 字段映射
- 移动端批量合并导出
- 移动端编辑模板和档案
- 实时协同编辑

## 3. 核心实体

1. `products` 商品
2. `manufacturer_profiles` 制造商档案
3. `responsible_person_profiles` 负责人档案
4. `safety_info_templates` 安全信息模板
5. `category_param_defs` 类目参数定义
6. `product_templates` 商品模板
7. `code_counters` 自动编号计数器
8. `assets` 图片资产
9. `change_logs` 变更日志
10. `change_log_peer_state` 按对端的变更推送状态
11. `conflict_logs` 冲突日志
12. `sync_state` 同步状态
13. `export_jobs` 导出任务
14. `import_mappings` 导入映射
15. `app_settings` 应用设置

## 4. 商品字段字典

> 本表“必填”指 `ready` / 导出前必填；`draft` 期允许为空的字段见附录 A.1。技术实现、DDL 与 API 见 `02_TECH_SPEC.md`。

### 4.1 商品基础字段

| 字段 | 编码 | 类型 | 必填 | 模板策略/说明 |
|---|---|---|---|---|
| 商品 ID | `product_id` | string | 是 | 系统生成，不可由模板设置 |
| 内部标识 | `sygnatura` | string | 创建可省略 / 生成后必填 | ≤100 字符，唯一，仅卖家可见可搜索；可 `prefix_auto`；创建时可省略由系统生成，手填则 `sygnatura_manual_override=true` |
| 内部标识手动覆盖 | `sygnatura_manual_override` | boolean | 是 | 系统字段；默认 false；手动修改后 true，后续自动编号跳过 |
| 标题 | `name` | string | 是 | ≤75 字符，波兰语；可设前缀/格式，不建议固定整段 |
| 主类目 ID | `category_id` | string \| null | 否 | 如 259497；CSV 空类目落 `NULL`；模板可预设 |
| 类目路径 | `category_path` | string | ready 前是 | 内部统一用 `/` 分层，如 `Dziecko/Zabawki/Antystresowe`；draft 可空 |
| 商品数量模式 | `offer_product_mode` | enum | 是 | `single` / `multi`，创建默认 `single` |
| GTIN/EAN | `gtin` | string | ready / 导出前是 | **`must_fill`，模板不得静默填充**；draft 可空；8/12/13/14 位数字，校验位不符仅 warning |
| 品牌 | `brand` | string | 是 | 可为 `bez marki`；模板可设默认 |
| 商品状况 | `condition` | enum | 是 | 默认 `new`；模板可设默认 |
| 制造商代码 | `manufacturer_code` | string | 否 | ≤45 字符；模板可设默认 |
| 包装状况 | `package_condition` | enum | 否 | 暂定枚举；模板可设默认 |
| 价格 | `price` | decimal(12,2) | ready / 导出前是 | PLN，含税；**`must_fill`，模板不得静默填充**；领域值为 PLN，SQLite 存储列为 `price_minor INTEGER`（格罗希），读写层 ×100/÷100；draft 可空；合并/冲突/判等一律用 `price_minor` 整数 |
| 库存 | `stock` | integer | 是 | 默认 0；模板可设默认 |
| 描述 | `description` | text | 否 | 波兰语，支持 HTML；模板可给框架，不整段固定 |
| 描述语言 | `description_language` | enum | 是 | 默认 `polski` |
| 安全信息 | `safety_info` | text | ready / 导出前是 | 可由安全信息模板预置，但必须人工确认；draft 可空 |
| 安全信息确认 | `safety_info_confirmed` | boolean | 系统字段 | 默认 false；仅“安全信息人工确认”动作可置 true；创建/更新入参不可携带；导出前必须 true |
| 制造商档案 ID | `manufacturer_profile_id` | string | ready 前是 | 引用档案库；draft 可空 |
| 制造商快照 | `manufacturer_snapshot` | json | 否 | 系统字段，导出/同步时保存，防档案后改；入参不得携带 |
| 负责人档案 ID | `responsible_person_profile_id` | string | ready 前是 | 引用档案库；draft 可空 |
| 负责人快照 | `responsible_person_snapshot` | json | 否 | 系统字段，同上 |
| 类目参数 | `category_params` | json | 按类目 | 支持 `multi_enum` 数组 |
| 商品状态 | `product_status` | enum | 是 | `draft` / `ready` / `exported` / `archived`；系统字段，模板不得设置 |
| 创建时间 | `created_at` | datetime | 是 | 系统字段，不可模板设置 |
| 更新时间 | `updated_at` | datetime | 是 | 系统字段，不可模板设置 |
| 删除时间 | `deleted_at` | datetime | 系统字段 | 默认 NULL；软删除时写入时间；非空商品不进入导出与桌面默认列表、移动端列表；模板不得设置；可 `recover` 清空并写日志 |

> 系统字段清单：`product_id`、`created_at`、`updated_at`、`sygnatura_manual_override`、`safety_info_confirmed`、`manufacturer_snapshot`、`responsible_person_snapshot`、`deleted_at`。模板 `defaults` / `field_policies` 均不得设置。

### 4.1.1 CSV 导出映射（新工具 `Importuj i wystaw`）

| 内部字段 | CSV 列 | 说明 |
|---|---|---|
| `gtin` | `GTIN` | 必填 |
| `sygnatura` | `EXTERNAL_ID` | 内部标识；CSV 内重复直接报错，不自动 update；已存在且未删除的 `sygnatura` 跳过该行并进错误报告 |
| `name` | `NAME` | 标题长度在录入时限制 75 字符（含 DB CHECK），导出侧不再重复校验 |
| `price` | `PRICE` | 仅数字，不带货币符号；**固定两位小数**（`2499.00`、`119.50`），不去尾零 |
| `stock` | `STOCK` | 整数；始终写入，不依赖 Allegro 默认值 1 |
| `manufacturer_code` | `MPN` | 可选；导入时 trim 两侧空格 |
| `description` | `DESCRIPTION` | 纯文本导出；**含 HTML 标签时该列留空**（商品照常导出，不 blocked） |
| `category_path` | `CATEGORY` | `/` 分层路径（如 `AGD Duże/Kuchnia`）；**允许为空**，不阻断导出 |
| `brand` | `BRAND` | 字符串 |
| `category_params.<param_id>` | 动态列 `<param_id>` | 每个参数一列，列名用 `param_id` 原样；`multi_enum` 用 `\|` 分隔，**不拆 `/`** |

**图片与 AI 标记不进 CSV**：CSV 导出不生成 `IMAGE1..IMAGE16`、`AI_COCREATED` 列，CSV 导入也不读这两列。图片、AI 生成标记、水印需求只在软件自身 `.allegro-pack` 导入导出中携带，HTML 原样保留（见 §10.5）。

**不通过 CSV 导出的字段**：`condition`、`package_condition`、`safety_info`、`safety_info_confirmed`、`manufacturer_profile_id`、`responsible_person_profile_id`、`listing_settings`（配送/付款/发货地）、`needs_ai_watermark`、`product_status`、`deleted_at`，以及全部图片字段。以上（除图片）需在 Allegro 后台（`Mój asortyment` 或 `ustaw GPSR`）设置；`product_status` 不进列，但导出成功后仍置 `exported`；`listing_settings` 仅随 `.allegro-pack` 与同步携带。

### 4.2 制造商档案

`profile_id`、`name`、`address_line`、`postal_city`、`country`、`email`、`phone`、`created_at`、`updated_at`

### 4.3 负责人档案

`profile_id`、`name`、`address_line`、`postal_city`、`country`、`email`、`phone`、`created_at`、`updated_at`

### 4.4 安全信息模板

`template_id`、`name`、`category_scope`、`content_pl`、`requires_manual_confirm` 默认 true、`created_at`、`updated_at`

- `requires_manual_confirm=false` 时仍不豁免人工确认：`safety_info_confirmed` 只能由“安全信息人工确认”动作置 true；00 硬约束 9 是底线。

### 4.5 图片资产

`asset_id`、`product_id`、`file_path`、`url`、`checksum`、`size`、`sort_order`、`is_thumbnail`、`is_ai_generated`、`needs_ai_watermark`、`deleted_at`、`created_at`

约束：
- 每商品最多 16 张（不含 `deleted_at` 非空的行）
- 必须且仅有一张缩略图，默认第一张，用户可调整顺序；缩略图唯一约束只统计 `deleted_at IS NULL` 的行
- `file_path` 与 `url` 至少一个非空（允许仅外部 URL 图）
- `checksum` 为 sha256 hex，本地上传时计算；URL-only 图可为 NULL；`size` 为字节数，同样可空
- 单张图片 ≤20MB（`MAX_ASSET_BYTES`，本地添加与同步接收同一常量），超限报 `ASSET_TOO_LARGE`（同步接收为 `PAYLOAD_TOO_LARGE`）
- 每张图独立标记 AI 生成与 AI 水印需求
- 若 `is_ai_generated=true`，UI 必须提示平台要求 AI 标记/水印
- 软删除写 `deleted_at`；已删除资产不计入 16 张上限，不参与缩略图唯一约束，不进入导出与默认列表
- 新增资产 `sort_order = COALESCE(MAX(sort_order), -1) + 1`，统计所有行（含已删除）；删除不重排。
- 用户调整顺序：事务内先把该商品**所有行（含已删除）**的 `sort_order` 整体加偏移（`+1000000`），再把未删除行按目标顺序写回 `0..n-1`，已删除行保持偏移后的值；DDL 的 `CHECK (sort_order >= 0)` 不允许负数中转。

### 4.6 类目参数定义

`param_id`、`category_id`、`label_pl`、`label_zh`、`value_type`、`required`、`allowed_values` JSON、`sort_order`

`value_type` 枚举：
- `string`
- `number`
- `enum`
- `multi_enum`
- `boolean`

示例：

```json
{
  "param_id": "material",
  "label_pl": "Materiał",
  "value_type": "multi_enum",
  "required": true,
  "allowed_values": ["drewno","pianka","guma","plastik","kauczuk","korek","metal","papier","szkło","sznurek","tkanina","inny"]
}
```

规则：
- 主类目变化时重新加载 `category_param_defs`；旧参数中不属于新类目的键标记为“待处理”，不静默删除。
- `required=true` 的参数在 `ready` / 导出前必须有值；`draft` 期仅 warning。
- `multi_enum` 值为字符串数组，元素必须在 `allowed_values` 内且去重；若 `required`，至少选一项。
- `enum` 不接受数组。

---

## 5. 枚举与状态机

### 5.1 枚举
- `ProductStatus`：`draft` / `ready` / `exported` / `archived`
- `OfferProductMode`：`single` / `multi`（创建默认 `single`）
- `Condition`：`new` / `used` / `refurbished` / `damaged`（默认 `new`）
- `PackageCondition`：`original` / `damaged` / `missing`（暂定，Phase 4 前对照 Allegro 模板复核）
- `DescriptionLanguage`：`polski`
- `CategoryParamValueType`：`string` / `number` / `enum` / `multi_enum` / `boolean`
- `TemplateFieldPolicy`：`prefill` / `must_fill` / `default_value` / `prefix_auto` / `profile_ref` / `empty`
- `TemplateType`：`manufacturer` / `category` / `global`
- `CounterScope`：`template` / `manufacturer` / `global`
- `ChangeEntityType`：`product` / `asset` / `manufacturer_profile` / `responsible_person_profile` / `safety_info_template` / `product_template`
- `ChangeAction`：`create` / `update` / `delete`
- `ChangeSource`：`desktop` / `mobile` / `import` / `pack` / `remote`
- `ConflictStatus`：`unresolved` / `resolved`
- `ConflictResolution`：`keep_local` / `keep_remote` / `manual`
- `SyncRunStatus`：`idle` / `running` / `blocked_by_conflict` / `success` / `failed`
- `ExportJobStatus`：`queued` / `running` / `succeeded` / `failed` / `cancelled`
- `PackExportType`：`full` / `changes`

### 5.2 状态机
允许：`draft → ready`（需 `validateProductForReady` 通过且 `safety_info_confirmed=true`）、`ready → exported`（进入导出文件后系统置位）、`exported → ready`（再次编辑）、`exported → archived`（用户归档）。
禁止：`draft → exported`、`draft → archived`、`ready → archived`、`exported → draft`、`archived → *`。

软删除与状态机独立：`deleted_at` 非空表示已删除，不改变 `product_status`；恢复（清空 `deleted_at`）后沿用原 `product_status`。


---

## 6. 商品模板机制

### 6.1 模板字段
`template_id`、`name`、`template_type`（`manufacturer`/`category`/`global`）、`priority`（同类型内越大越优先）、`match_rules`（`category_ids`/`brand`/`sygnatura_prefixes`/`name_keywords`）、`defaults`、`category_defaults`、`field_policies`、`manufacturer_profile_id`、`responsible_person_profile_id`、`safety_info_template_id`、`version`、`created_at`、`updated_at`。

### 6.2 字段策略语义
- `field_policies` 只存策略字符串，不携带默认值/前缀/档案 id。
- 默认值统一放 `defaults`；`prefix_auto` 的前缀取 `defaults.sygnatura_prefix`；`profile_ref` 统一用模板级档案引用。
- `price`/`gtin`：只允许 `must_fill` 或 `empty`；`defaults` 不得含 `price`/`gtin`。
- `sygnatura`：只允许 `prefix_auto` 或 `empty`；`defaults` 不得含 `sygnatura`。
- `safety_info`：只允许 `prefill` 或 `empty`；`prefill` 来源为 `safety_info_template_id`，不得放 `defaults`。
- `safety_info_confirmed`：不得出现在 `field_policies`，也不得进 `defaults`。
- `deleted_at`：系统字段，不得出现在 `field_policies` 或 `defaults`。
- `defaults` 不得含 `manufacturer_profile_id`、`responsible_person_profile_id`、`safety_info`、`safety_info_confirmed`、`deleted_at`。
- 允许字段分三层，不要混为一谈：
  - `defaults`：键允许为商品字段字典 ∪ `{ sygnatura_prefix, sygnatura_digits }`；且不得属于 `TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS`（含 `price`/`gtin`/`sygnatura`/`safety_info`/`safety_info_confirmed`/两个档案 id/`deleted_at`）；未知键报 `TEMPLATE_UNKNOWN_FIELD`。
  - `field_policies`：键必须是商品字段字典；键属于 `TEMPLATE_FORBIDDEN_FIELDS` 报 `TEMPLATE_FORBIDDEN_FIELD`；值须同时满足字段级与策略级双白名单（字段级：`price`/`gtin` → `must_fill`/`empty`，`sygnatura` → `prefix_auto`/`empty`，`safety_info` → `prefill`/`empty`；策略级：`prefix_auto` 仅 `sygnatura`，`profile_ref` 仅两个档案 id，`default_value` 仅 `description`/`name`/`brand`/`condition`/`manufacturer_code`/`package_condition`/`stock`/`description_language`），违反报 `TEMPLATE_POLICY_NOT_ALLOWED`。
  - `category_defaults`：顶层键是 `category_id`；值是该类目的参数键值；校验时按 `category_id` 取 `category_param_defs` 再校验参数键与值；未知 `category_id` 或参数键报 `CATEGORY_PARAM_UNKNOWN`。
- 错误码：`field_policies` 键禁区用 `TEMPLATE_FORBIDDEN_FIELD`；`field_policies` 值违反 allowlist 用 `TEMPLATE_POLICY_NOT_ALLOWED`；`defaults` 含禁区字段用 `TEMPLATE_FORBIDDEN_DEFAULT`；`defaults` 允许键值非法用 `TEMPLATE_DEFAULTS_INVALID`；三处 JSON 未知键用 `TEMPLATE_UNKNOWN_FIELD`；`category_defaults` 未知用 `CATEGORY_PARAM_UNKNOWN`。

### 6.3 应用顺序与填充规则
- 顺序：`manufacturer(3) > category(2) > global(1)`；同类型按 `priority` 降序、`created_at` 升序。
- 默认只填空字段；开启 `overwrite_existing` 才覆盖已有值，并写 `change_logs`。
- 多模板同字段值不同 → 弹冲突提示，不静默覆盖。
- 模板修改不自动回写已有商品；仅新建商品或批量应用模板写入。
- 批量应用模板不递增模板版本；模板每次保存 `version + 1`。
- 模板预填的初始值合并进新建商品的 `create` 日志，不单独写“预填”日志。
- `safety_info` 的 `prefill` 仅在新建商品时由 `safety_info_template_id` 的内容预填；批量应用模板不写 `safety_info`，也不改 `safety_info_confirmed`；`safety_info_confirmed` 始终只由 `confirmSafetyInfo` 置 true。

### 6.4 自动编号
- 计数器表 `code_counters`，主键 `(template_id, scope, scope_ref_id, prefix)`；`digits` 默认 6，范围 1–10。
- `scope` 选择：有模板 → `template`（`scope_ref_id=template_id`、`prefix=defaults.sygnatura_prefix`、`digits=defaults.sygnatura_digits`）；无模板 → `global`（`scope_ref_id=''`）。`manufacturer`（`scope_ref_id=manufacturer_profile_id`）分支保留但不启用，需要时再扩展判定（例如模板绑定制造商且要求按制造商共享序列）。
- 事务内递增；自动编号撞号继续递增直到可用；达到 `digits` 上限仍冲突报 `SYGNATURA_DUPLICATE`；手动传入 `sygnatura` 撞号直接报 `SYGNATURA_DUPLICATE` 并置 `sygnatura_manual_override=true`；后续自动编号跳过 `manual_override=true` 的商品。
- `digits` 取 `defaults.sygnatura_digits`，默认 6，范围 1–10；未配置时用默认 6。
- 新建 `code_counters` 行时用模板 `defaults.sygnatura_digits`（未配置用 6）；已有 counter 行以 `code_counters.digits` 为准；模板修改 `defaults.sygnatura_digits` 不自动回写已有 counter 行。
---

## 7. 变更日志与同步

### 7.1 变更日志
- 字段级：一行 = 一个实体一个字段一次变更。
- 字段：`seq`、`change_id`、`device_id`、`entity_type`、`entity_id`、`field`、`action`、`old_value`、`new_value`、`source`、`changed_at`。
- 不存 `synced`；按对端推送状态记在 `change_log_peer_state(change_id, peer_device_id, synced, updated_at)`；水位用 `sync_state.last_sent_seq` / `last_received_seq`。
- 写日志：
  - 新建商品（`action='create'`，`field='__entity__'`，实体级一条，`old_value=null`、`new_value={ sygnatura }`）
  - CSV 首次导入创建商品（`source='import'`）
  - 编辑已有商品/资产/档案/模板
  - 批量应用模板
  - `product_status` 变更
  - 软删除（`field='deleted_at'`，`action='delete'`）
  - 恢复（清空 `deleted_at`，写 `update`）
  - 同步合并本机变化（`source='remote'`，不推送）
  - pack 导入本机变化（`source='pack'`）
  - 冲突解决
- 不写日志：
  - 仅纯系统字段的自动更新（`updated_at`、快照写入、`safety_info_confirmed` 由人工确认动作触发的 `updated_at` 同步更新不单独写；`safety_info_confirmed` 值本身由人工确认动作写日志）
  - 模板预填的初始值合并进新建的 `create` 日志，不单独写
- `field='price'` 时，`old_value` / `new_value` 存 `price_minor` 整数；领域 PLN 值只在读写层转换。

### 7.2 配对与同步
- 桌面端起本地 HTTP 服务（默认 9527，仅局域网），展示配对二维码 `allegro-sync://<ip>:<port>?token=<one_time_token>&device=<desktop_id>`。
- 移动端扫码 → `POST /pair` → 保存 `peer_token` 与 `peer_device_id`；后续请求头 `x-peer-token`。
- `sync_state` 多 peer：`peer_device_id` 主键、`peer_name`、`peer_token`、`last_sent_seq`、`last_received_seq`、`last_sync_at`、`sync_status`；本机身份存 `app_settings`。
- 水位语义：`last_sent_seq` 是“本机 seq 空间已推送到该对端的水位”；`last_received_seq` 是“对端 seq 空间已接收的水位”；两者不跨空间比较。`base_last_seq` 属导出方 seq 空间。
- 同步流程：拉取对端 `seq > last_received_seq` 的变更 → 字段级合并 → 推送本地未推送变更 → 冲突返回 → 更新水位。
- 共识快照：每个 peer 在 `entity_field_snapshots` 保存字段级 base；同步合并完成后更新。首次无快照时 base 视为“对端未修改”，走单边合并。
- 字段级合并：仅一方改取该方；双方同值视为一致；双方异值写 `conflict_logs`（`status='unresolved'`）；均未改跳过。
- `price` 判等一律用 `price_minor` 整数；`multi_enum` 数组按集合比较（顺序无关）。
- 存在 `unresolved` 冲突时不得标记同步完成；统一错误码 `SYNC_BLOCKED_BY_CONFLICT`。
- 冲突解决：`keep_local` / `keep_remote` / `manual`；`manual` 必须提供 `resolved_value`；解决后 `status='resolved'`、`resolved_at` 非空；只允许一条同键 `unresolved` 冲突，历史 `resolved` 保留。
- 同步 manifest 的 `assets` 项必须含 `asset_id`、`product_id`、`url`、`checksum`、`size`、`sort_order`、`is_thumbnail`、`is_ai_generated`、`needs_ai_watermark`、`deleted_at`，移动端才能还原排序与 AI 标记。
- `changes` 中的 `field='deleted_at'` 表示软删除；`field='__entity__'` 表示实体级冲突。
- 实体级冲突：双方各自新建同一 `sygnatura`，或一方删除、另一方修改非 `deleted_at` 字段时，写 `conflict_logs.field='__entity__'`；解决后更新实体并写普通字段日志。
- 冲突列表（桌面 `/sync/conflicts`）：每条显示实体、字段（双语，`formatFieldLabel`）、本机值、对端值、发生时间、对端设备名（取冲突时刻的 `sync.peer_names` 快照）；三种动作「保留本机 / 保留对端 / 手动合并」逐条解决，重复点击幂等；未解决数归零后顶栏阻塞提示消失、「立即同步」解封。
- 同步结果块（桌面 `/sync`）：按 peer 展示拉取/推送/应用字段/新冲突条数，以及图片下载、已存在跳过、URL-only 跳过、模式跳过与失败原因；资产模式可选「仅元数据 / 按需（默认）/ 全量」。
- `on_demand` 下点击商品图片区的缺图占位可「拉取原图」，失败只提示该张图，不影响页面。
- 资产默认 `on_demand`：列表与详情只带元数据，缩略图与显式请求的图片按需下载。

### 7.3 离线包
- ZIP 容器 + SHA-256；`manifest.json` 含 `format`、`pack_version`、`export_type`（`full`/`changes`）、`base_last_seq`（`full` 必须 0）、`record_count`、`includes_assets`、`created_at`、`device_id`、`app_version`、`checksum_algorithm`、`checksum`。
- payload 为实体数组 + `PackAssetEntry[]`（不含 `file_path`、`deleted_at`）+ 可选 `base_snapshots`（Phase 5 再定结构）；**不含 `change_logs`**。
- `PackAssetEntry` 由 `assets` 表映射；`checksum`/`size` 直接取列值；`deleted_at IS NOT NULL` 或 `file_path IS NULL` 的资产不进入 pack。
- **离线包资产只收本地文件**：`file_path` 为空的纯 URL 资产一律不进包（`includes_assets` 两种模式口径一致），导出结果与 `export_jobs.validation_snapshot.skipped_url_assets` 记录跳过数量，UI 概览提示；商品本身照常进包。
- 导入走同一合并引擎；不灌历史日志，合并产生的新变化写 `change_logs`（`source='pack'`）；冲突同样写 `conflict_logs` 并阻塞。
- `includes_assets=false` 时仅元数据；导入只用 `asset_id`/`url`/`checksum`/`size` 与排序/AI 标记，不读 `file_path`。
- 软删除按字段级合并：`deleted_at` 作为字段参与；双方都改 `deleted_at` 走字段级冲突；一方删除、另一方修改非 `deleted_at` 字段，或双方各自新建同一 `sygnatura`，写实体级冲突 `conflict_logs.field='__entity__'`。

### 7.4 软删除与恢复
- 删除商品/资产 = 写 `deleted_at` + 写 `change_logs(field='deleted_at', action='delete')`。
- 已删除商品/资产不进入导出、桌面默认列表、移动端列表。
- 恢复 = 清空 `deleted_at` + 写 `change_logs(field='deleted_at', action='update')`；恢复后沿用原 `product_status`。
- 软删除不改变 `product_status`；状态机与删除独立。


---

## 8. 导出前强制校验

逐商品检查，任意 error 则该商品不进入导出文件：

- `deleted_at` 必须为空（已删除商品不导出）
- `name` 非空且 ≤75
- `sygnatura` 非空、≤100、唯一
- `category_id` 非空；该类目必填类目参数齐全；`multi_enum` 若 required 至少选一项
- `gtin` 非空；8/12/13/14 位数字；校验位不符仅 warning
- `price` > 0；以 `price_minor` 整数格罗希校验
- `stock` ≥ 0
- 制造商档案或完整快照存在
- 负责人档案或完整快照存在
- `safety_info` 非空且 `safety_info_confirmed=true`
- 图片 ≤16（不含 `deleted_at` 非空行）；必须且仅有一张缩略图（不含已删除行）；每张 `file_path`/`url` 至少一个非空
- 若 `is_ai_generated=true`，提示 `needs_ai_watermark`
- `product_status` 必须为 `ready`

---

## 9. 页面规格

### 9.1 桌面端
1. 商品库列表：搜索 `sygnatura`/`name`；筛选 `product_status`/类目/待同步/是否已删除；多选批量操作条；行内状态徽标；点击行展开详情抽屉。默认列表只显示 `deleted_at IS NULL`；可通过筛选项查看已删除。
   - 表头统一两行：第一行中文 + 全角冒号（如 `卖家自定义货号：`），第二行波兰语（如 `Sygnatura`）；中文缺失时第一行显示波兰语、第二行留空；所有列头一致，不得写成一行。
   - 列宽可拖动调整并持久化在渲染层 `localStorage`（键 `ui.productTable.columnWidths`，值 `{ [columnKey]: number }`，单列宽 80–800px）；不写 `app_settings` 表、不走 IPC。
   - `Sygnatura`（`sygnatura`）与 `Tytuł`（`name`）两列左固定（`fixed: 'left'`），其余列在表格容器内横向滚动；固定列宽同样参与持久化，避免错位。
   - 多选商品后可从工具栏打开「批量应用模板」：仅应用选中的单个模板，先预览（字段双语 / 当前值 / 模板值 / 策略 / 动作），切换 `overwrite_existing` 后重算预览，确认后单事务写入并每字段写变更日志；`price`/`gtin` 永不由模板填充。
2. 商品详情抽屉：基础字段、类目参数动态区（支持 `multi_enum`）、档案引用选择、安全信息确认（独立动作）、图片区（≤16，必须且仅一张缩略图，可调序，AI 标记）、变更记录、复制字段、删除/恢复入口；抽屉内“快速编辑”表单 label 顶部对齐（`label-placement="top"`），与新建/编辑页保持一致。
3. 新建/编辑商品页（独立路由，非弹窗）：表单分区按 Allegro 实际顺序排列——类目 → 基本信息（`name`/`gtin`/`brand`/`manufacturer_code`/`condition`/`stock`/`price`）→ 类目参数（本阶段仅占位）→ GPSR 安全信息 → 描述 → 图片 → Dostawa i płatność（配送与付款：配送方式/付款方式/发货时效/退货期限/发货国/运费价目表/发货地址/退货地址/付款说明）→ 档案引用 → 模板（只读展示本次使用的模板与版本）。选模板 → 预填非禁区字段 → `sygnatura` 自动编号 → `price`/`gtin` 必须手填；表单 label 统一顶部对齐（`label-placement="top"`）；富文本描述编辑器 PC 高度 300px 且可纵向拉伸（`resize: vertical`），`max-width: 768px` 视为移动端，高度 600px 且禁止拉伸；保存后跳转：新建保存成功返回商品库列表（`/products`）并刷新列表，编辑保存成功停留在当前页（不回列表）。新建页模板选择器放在最后一节，选中后只填空字段，并只读展示「本次使用：模板名 · v版本」；编辑页该节显示「未记录创建时模板」。选中模板时 `sygnatura` 走 `template` 计数器（前缀/位数取模板 `defaults`），未选则走 `global` 计数器。
   - GPSR 安全信息结构化：负责人`姓名`/`地址`/`邮箱`/`电话` + 声明项复选框；存储在现有 `products.safety_info` 列（JSON 字符串，形如 `{"kind":"gpsr","responsible_person":{...},"declarations":{...}}`），零 DDL 变更；`safety_info_confirmed` 仍只由 `confirmSafetyInfo` 置 true。
   - 兼容旧值：`safety_info` 非该 JSON 形态时按纯文本处理，界面提示“旧格式，可切换为结构化”，切换后不回填旧文本。
   - 上架设置（`listing_settings`）：固定项（配送方式/付款方式/发货时效/退货期限/发货国）用双语下拉按 code 存，自定义项（运费价目表、发货地址、退货地址、付款说明）按带 ULID 的数组存；整体存在 `products.listing_settings` 单 JSON 列（`0002` 迁移），**CSV 导入导出不含这批字段**，仅随 `.allegro-pack` 与同步携带；导出前缺失只给 warning。
   - 内联新建档案：制造商/负责人/安全信息模板三处下拉旁提供「新建」，弹窗内创建（复用 `profiles:create` / `safetyInfo:create`），成功后刷新列表并自动选中新 id。
4. CSV 导入向导：四步——选文件（编码/分隔符可手动覆盖）→ 字段映射（可载入/保存历史映射，支持 `category_params.*`）→ 预览前 50 行（错误行高亮，可切换是否套模板并重新预览）→ 导入结果（成功/失败计数 + 错误报告下载）。
5. 合并导出：多选 → 选导出模板/主键 `sygnatura`/冲突策略 → 预览 → 强制校验（过滤已删除）→ 生成 CSV → `export_jobs` 记录。
6. 模板管理：列表、编辑（匹配规则、模板作用域/`priority`、默认值、类目默认值、字段策略、档案引用、编号配置、上架设置默认值）、预览应用效果。模板作用域 UI 只显示「通用 / 类目」两档；`template_type='manufacturer'` 的旧数据按「通用」展示与保存，DB 枚举与 CHECK 不变、不迁移；制造商/品牌专属用匹配规则表达。上架设置默认值写入 `defaults.listing_settings` 并自动置策略 `default_value`，新建商品时预填（商品侧已有值不覆盖）。
7. 档案库：制造商、负责人、安全信息模板列表与编辑。
8. 同步设置与冲突：服务开关、二维码、已配对设备（`peer_name`）、立即同步、结果摘要、冲突弹窗（含 `__entity__` 实体级冲突）、日志。

### 9.2 移动端
1. 商品列表：搜索、筛选、待同步徽标；默认过滤已删除。
2. 快速编辑：改价格、库存、标题、状态等；保存写变更日志。
3. 新建简化商品：选只读模板 → 预填 → `price`/`gtin` 手填。
4. 同步页：扫码配对、立即同步、结果摘要、冲突处理。
5. 包交换：导出/导入 `.allegro-pack`。
6. 模板/档案只读列表。
7. 设置：设备名、数据目录、清缓存。

移动端禁止：CSV 字段映射、批量合并导出、编辑模板和档案。

---

## 10. CSV 导入导出规则

### 10.1 格式与编码

- 导出/导入均为 **新工具 `Importuj i wystaw`** 结构：固定列 + 动态参数列；不按类目分组。
- 编码：**UTF-8**（Allegro 强制）；导出时写 UTF-8 BOM。
- 分隔符：`,`；字段含逗号或换行时用双引号包裹，内部双引号双写。
- 文件大小：导入 ≤50MB，导出一份 CSV 建议 ≤50MB；超限时报错。
- 行数：单文件最多 10,000 行（导出前校验，超限报错）。

### 10.2 列结构

**固定列**（顺序建议按官方示例）：

```text
GTIN, EXTERNAL_ID, NAME, STOCK, PRICE, MPN, DESCRIPTION,
IMAGE1, IMAGE2, ..., IMAGE16, AI_COCREATED,
CATEGORY, BRAND
```

**动态参数列**：`category_params` 的每个键一列；列名使用 `param_id` 原样；`multi_enum` 值用 `|` 分隔、无空格，**解析时不拆 `/`**（如 `Stal nierdzewna 18/10` 视为单值）。示例中的 `COLOR`、`SIZE`、`MATERIAL` 属于此类。

**`IMAGE1..IMAGE16` / `AI_COCREATED`**：导出不生成这两组列、导入不读取；图片与 AI 标记只在 `.allegro-pack` 中携带。

**基本格式**（产品已在 Allegro 目录时）：`GTIN, NAME, PRICE, STOCK, EXTERNAL_ID`；Phase 4 导出始终使用完整列结构，不切基本格式。

**字段映射**见 §4.1“CSV 导出映射”表。

### 10.3 导入

- 编码识别：固定自动识别，不做手动覆盖（向导只读展示）——有 BOM → UTF-8 BOM，无 BOM → 严格 UTF-8；非 UTF-8 字节（如 CP1250）报 `CSV_ENCODING_UNSUPPORTED` + 中文提示，不静默乱码。
- 分隔符识别：自动识别 `,` 或 `;`，由用户确认；以 `,` 为准。
- 首行表头；重复列名报错。
- 导入必填映射列：`GTIN`、`EXTERNAL_ID`、`NAME`、`PRICE`、`STOCK`、`BRAND`；`CATEGORY` 非必填，空值时 `category_path` 与 `category_id` 都落 `NULL`，预览只给 warning，不阻断提交（与导出侧允许为空一致）。
- `STOCK` 空值按 `0` 入库，并在预览/结果里如实展示；`0` 不算空值，因此套模板时不会被填充。
- 字段映射：`import_mappings` 保存；`field_map` 为 `Record<string, string>`，键是 CSV 列名，值是商品字段名、`category_params.<param_id>` 或 `__ignore__`（显式忽略列）；非法值报 `CSV_MAPPING_INVALID`。
- 预览前 50 行；错误行高亮。
- 值清洗：`MPN`/`BRAND`/`NAME`/`EXTERNAL_ID` 两侧空格 trim；`CATEGORY` 按 `/` 原样保存，不做分隔符转换。
- 错误类型至少：必填缺失、`EXTERNAL_ID` 重复、`PRICE` 格式错误、`GTIN` 缺失、类目参数缺失。
- 已存在且**未删除**的 `sygnatura`（`EXTERNAL_ID`）：**跳过该行**并进错误报告，其余行照常提交，不整批失败。
- 错误报告 CSV：列固定为 `row, csv_column, field, code, message, raw_value`；`row` 为 CSV 文件行号（表头为第 1 行），`csv_column` 为 CSV 列名原文，`field` 为内部字段名（可为空）；文件名 `import_errors_YYYYMMDD_HHmmss.csv`。
- 图片列 `IMAGE1..IMAGE16`、`AI_COCREATED` 不读取，映射下拉不提供。
- 可选套用商品模板补空字段。
- 首次导入创建商品写 `change_logs(action='create', source='import')`。
- 已存在 `deleted_at` 非空的 `sygnatura` 视为冲突，不静默复活。
- `import_mappings.field_map` 的键值校验在导入向导第二步完成；非法值阻止继续，不落库。

### 10.4 导出

- 文件名：`allegro_export_YYYYMMDD_HHmm.csv`。
- 未通过强制校验的商品不进入导出文件，并在结果中列出；校验失败统一错误码 `EXPORT_VALIDATION_FAILED`。
- 导出前强制校验按 §8 执行；另外增加：
  - 标题长度在录入时限制 75 字符（`draft`/`ready` error + DB CHECK），导出侧不再重复校验
  - `price` 固定两位小数输出（`2499.00`），不去尾零
  - `stock` 始终写入数值（`0` 也写入，不省略）
  - `description` 含 HTML 标签时该列留空，商品照常导出（不 blocked）
  - `CATEGORY` 允许为空，不阻断导出
  - `IMAGE1..IMAGE16`、`AI_COCREATED` 与 `listing_settings` 不写入 CSV（导出列只有 9 个固定列 + 动态参数列）
  - 仅 `product_status='ready'` 的商品可导出；`safety_info_confirmed` 未确认直接阻断
  - `multi_enum` 用 `|` 连接、无空格；不拆 `/`
- 导出成功后 `product_status` 置 `exported`，并写 `change_logs`。
- 生成 `export_jobs` 记录（`selected_count`/`warnings_count`/`status`/`file_name`/`file_path`/`validation_snapshot`）；`template_id`/`template_version` Phase 4 固定写 `NULL`。
- 已删除商品不进入导出。
- **导出预览页**必须显示：“`condition`、`package_condition`、`safety_info`、GPSR 数据不通过 CSV 导出；请在 Allegro 后台设置。”并提示“图片请在 Allegro 后台或 `.allegro-pack` 中处理”。
- **一次导出可含多个类目**：固定列结构一致，动态参数列按 `category_params` 并集生成；不同商品缺某参数时该格留空。

### 10.5 图片与 AI 标记（仅离线包）

- CSV **不含任何图片信息**：导出文件不生成 `IMAGE1..IMAGE16`、`AI_COCREATED` 列；CSV 导入遇到这两列按忽略处理。
- 图片、`is_ai_generated`、`needs_ai_watermark` 只随 `.allegro-pack` 导入导出，包内 HTML/描述原样保留。
- 离线包只打包含本地文件（`file_path` 非空）的图片；纯 URL 图片不进包，导出概览提示“跳过 N 张无本地文件的图片”，商品照常进包。
- Allegro 侧图片与 AI 声明需在后台或 `Importuj i wystaw` 之外的处理路径完成；导出预览页给出提示，不做阻断。

## 11. 验收标准

1. 无云服务、无账号、无登录、无 AI 模块。
2. 桌面端可完成 CSV 导入、校验、商品库管理、模板应用、合并导出。
3. 模板不会静默填充 `price` 和 `gtin`。
4. `sygnatura` 自动编号不重复，手动修改后不被覆盖。
5. 制造商/负责人使用档案库引用，商品保存快照。
6. 安全信息导出前必须人工确认。
7. 类目参数支持 `multi_enum` 数组。
8. 移动端可扫码配对、修改商品、产生变更日志、同步到桌面端。
9. 冲突未解决时同步不显示完成。
10. `.allegro-pack` 可跨网络导入并预览冲突。
11. 所有核心逻辑在 `packages/core` 有单元测试。
12. `safety_info_confirmed` 不得由创建/更新入参或模板设置；只能由人工确认动作置 true。
13. `price` 领域值为 PLN，存储列为 `price_minor` 整数格罗希；模板不得填充；合并/冲突判等用整数。
14. `.allegro-pack` 不包含 `change_logs`；导入写新日志，`source='pack'`。
15. 软删除可同步：删除写 `deleted_at` 与日志，对端合并后不进入导出与默认列表。
16. 字段级合并使用 `entity_field_snapshots` 作为 base，A→B→C 对 A→D 能正确判冲突。
17. 新建、CSV 首次导入、`product_status` 变更都写 `change_logs`，移动端可拉到新商品与状态变更。
18. 实体级冲突使用 `conflict_logs.field='__entity__'`，适用于双创建、一方删除且另一方修改非 `deleted_at` 字段。
19. CSV 导出使用新工具固定列 + 动态参数列结构；`GTIN`、`EXTERNAL_ID`、`NAME`、`STOCK`、`PRICE`、`MPN`、`DESCRIPTION`、`CATEGORY`、`BRAND` 映射正确；`IMAGE1..IMAGE16`、`AI_COCREATED` 保留列名但一律留空。
20. CSV 导入支持 UTF-8/BOM，`,` 或 `;` 自动识别；`field_map` 非法值报 `CSV_MAPPING_INVALID`；错误报告 CSV 列固定 `row, csv_column, field, code, message, raw_value`；已存在且未删除的 `EXTERNAL_ID` 跳过该行进错误报告，其余行照常提交。
21. 不通过 CSV 导出的字段（`condition`、`package_condition`、`safety_info`、GPSR 数据等）在导出预览页有明确提示。
22. CSV 不含图片与 AI 信息（`IMAGE*`/`AI_COCREATED` 一律留空）；图片与 AI 标记只随 `.allegro-pack` 导入导出，HTML 原样保留。
23. `name` 长度、`stock=0` 写入、`price` 固定两位小数、`description` 含 HTML 留空、`CATEGORY` 允许为空等导出前校验按 §10.4 执行。
24. 创建入参结构或禁止键校验失败使用 `INPUT_INVALID`（兜底码），不用于字段内容校验。

---

## 12. 字段标签双语规则

### 12.1 范围与格式

- 双语只用于 **UI 层**，覆盖三类：
  1. 字段 label
  2. 枚举/策略选项
  3. 类目参数 label
- 字段 label（含类目参数 label）格式统一为 `中文：波兰语`，冒号用中文全角 `：`；枚举/策略选项保持 `波兰语：中文`。
- 波兰语 label 自带括号时保留原样，中文放在冒号前，例如 `GTIN/EAN：EAN (GTIN)`、`卖家自定义货号：Sygnatura (opcjonalnie)`。
- 固定字典，不提供切换开关；所有 UI label/选项从 `packages/core` 的 `FIELD_LABELS`、`ENUM_OPTION_LABELS` 读取，不得在页面手写。
- 帮助文本、字段说明、校验报错、导入错误报告**全部只用中文**，不保留波兰语原文。
- 商品数据值只填波兰语：`name` 只存波兰语标题，`description` 只存波兰语描述，参数值只填波兰语；不得写入“标题：Title”这类拼接值。
- CSV 导入/导出表头不参与双语，仍用 Allegro 官方列名或用户 CSV 列名。
- 类目参数沿用 `category_param_defs.label_pl` + `label_zh`；`label_zh` 为空时只显示 `label_pl`。

### 12.2 商品表单字段对照

| 字段 | 表单 label |
|---|---|
| `name` | `Tytuł：标题` |
| `sygnatura` | `Sygnatura：卖家自定义货号` |
| `sygnatura_manual_override` | `Ręczne nadpisanie Sygnatury：手动覆盖内部标识` |
| `category_id` | `Kategoria główna：主类目` |
| `category_path` | `Kategoria：类目路径` |
| `offer_product_mode` | `Produkty w ofercie：商品数量模式` |
| `gtin` | `EAN (GTIN)：GTIN/EAN` |
| `brand` | `Marka：品牌` |
| `condition` | `Stan：商品状况` |
| `manufacturer_code` | `Kod producenta：制造商代码` |
| `package_condition` | `Stan opakowania：包装状况` |
| `price` | `Cena：价格` |
| `stock` | `Ilość：库存` |
| `description` | `Opis przedmiotu：商品描述` |
| `description_language` | `Język uzupełniania oferty：描述语言` |
| `safety_info` | `Informacje o bezpieczeństwie：安全信息` |
| `safety_info_confirmed` | `Potwierdzenie informacji o bezpieczeństwie：安全信息确认` |
| `manufacturer_profile_id` | `Dane producenta：制造商信息` |
| `responsible_person_profile_id` | `Osoba odpowiedzialna：负责人` |
| `category_params` | `Parametry：类目参数` |
| `product_status` | `Status：商品状态` |
| `manufacturer_snapshot` | `Migawka danych producenta：制造商快照` |
| `responsible_person_snapshot` | `Migawka danych osoby odpowiedzialnej：负责人快照` |
| `product_id` | `Product ID：商品 ID` |
| `created_at` | `Data utworzenia：创建时间` |
| `updated_at` | `Data aktualizacji：更新时间` |
| `deleted_at` | `Data usunięcia：删除时间` |

### 12.3 模板、档案、安全信息、图片字段对照

| 字段 | 表单 label |
|---|---|
| `template_id` | `Identyfikator szablonu：模板 ID` |
| `template_name` | `Nazwa szablonu：模板名称` |
| `template_type` | `Typ szablonu：模板类型` |
| `priority` | `Priorytet：优先级` |
| `match_rules` | `Reguły dopasowania：匹配规则` |
| `defaults` | `Domyślne wartości：默认值` |
| `category_defaults` | `Domyślne wartości kategorii：类目默认值` |
| `field_policies` | `Polityki pól：字段策略` |
| `safety_info_template_id` | `Szablon informacji o bezpieczeństwie：安全信息模板` |
| `version` | `Wersja：版本` |
| `profile_id` | `Identyfikator profilu：档案 ID` |
| `profile_name` | `Nazwa：名称` |
| `address_line` | `Adres：地址` |
| `postal_city` | `Kod pocztowy i miasto：邮编城市` |
| `country` | `Kraj：国家` |
| `email` | `E-mail：邮箱` |
| `phone` | `Telefon：电话` |
| `category_scope` | `Zakres kategorii：类目范围` |
| `content_pl` | `Treść informacji o bezpieczeństwie：安全信息内容` |
| `requires_manual_confirm` | `Wymaga ręcznego potwierdzenia：需要人工确认` |
| `asset_id` | `Identyfikator zdjęcia：图片 ID` |
| `file_path` | `Ścieżka pliku：文件路径` |
| `url` | `URL：链接` |
| `checksum` | `Suma kontrolna：校验和` |
| `size` | `Rozmiar：大小` |
| `sort_order` | `Kolejność：排序` |
| `is_thumbnail` | `Miniatura：缩略图` |
| `is_ai_generated` | `Wygenerowane przez AI：AI 生成` |
| `needs_ai_watermark` | `Wymaga znaku wodnego AI：需要 AI 水印` |

> `name` 在商品、档案、模板中 label 不同：商品用 `name` → `Tytuł：标题`；档案用 `profile_name` → `Nazwa：名称`；模板用 `template_name` → `Nazwa szablonu：模板名称`。实现层按上下文取键，不混用。

### 12.4 枚举/策略选项双语

| 枚举 | 选项 |
|---|---|
| `Condition` | `Nowy：全新` / `Używany：二手` / `Odnowiony：翻新` / `Uszkodzony：有瑕疵` |
| `OfferProductMode` | `Pojedyncza sztuka：单件` / `Wiele sztuk w jednej ofercie：多件一份报价` |
| `ProductStatus` | `Szkic：草稿` / `Gotowy：可导出` / `Wyeksportowany：已导出` / `Zarchiwizowany：已归档` |
| `TemplateFieldPolicy` | `Wstępne wypełnienie：预填` / `Wymagane ręcznie：必须手填` / `Wartość domyślna：默认值` / `Prefiks + automatyczny numer：前缀+自动编号` / `Odwołanie do profilu：档案引用` / `Puste：留空` |
| `TemplateType` | `Producent：制造商` / `Kategoria：类目` / `Globalny：全局` |
| `ConflictResolution` | `Zachowaj lokalne：保留本机` / `Zachowaj zdalne：保留对端` / `Ręczne scalenie：手动合并` |
| `PackageCondition` | `Oryginalne：原装` / `Uszkodzone：破损` / `Brak：缺失` |
| `DescriptionLanguage` | `Polski：波兰语` |

> 上表为 UI 显示文本；数据库存英文枚举值，不存中文。`package_condition` 与 `description_language` 取值暂定，Phase 4 前对照 Allegro 实际模板复核；变更需写 DDL 迁移。

### 12.5 类目参数

- 显示规则：`label_zh：label_pl`；`label_zh` 为空时只显示 `label_pl`。
- 例：`材质：Materiał`、`类型：Rodzaj`、`儿童年龄：Wiek dziecka`。
- `multi_enum` 选项同样 `波兰语：中文`；选项值本身仍存英文/波兰语原值。

### 12.6 帮助文本与报错

- 表单帮助文本、占位符提示、校验错误、导入错误报告全部只用中文。
- 例：标题过长只显示“标题最多 75 字符”，不显示 `Tytuł jest za długi`。
- `ValidationIssue.message` 用中文；`code` 仍用英文枚举，便于程序判断。

---

## 附录 A：Phase 1 数据契约补充

本附录只保留正文未展开的创建入参与可空字段速查；其余数据契约以正文为准，避免双源漂移。

### A.1 商品可空字段（速查，以 §4.1 为准）

| 字段 | draft | ready | export | 说明 |
|---|---|---|---|---|
| `sygnatura` | 可省略（系统生成） | 必须存在 | 必须存在 | 手填时置 `sygnatura_manual_override=true` |
| `price` | 允许空 | 必填且 > 0 | 必填 | `must_fill`，模板不得填充 |
| `gtin` | 允许空 | 必填 | 必填 | `must_fill`；8/12/13/14 位数字，校验位不符仅 warning |
| `category_path` | 允许空 | 建议非空（warning） | 必填 | 由类目选择带出 |
| `safety_info` | 允许空 | 必填 | 必填 | 模板可预置，仍需人工确认 |
| `manufacturer_profile_id` / `responsible_person_profile_id` | 允许空 | 必填且档案存在 | 必填 | 引用档案库 |
| `manufacturer_snapshot` / `responsible_person_snapshot` | 系统字段 | 系统字段 | 系统字段 | 入参不得携带 |
| `safety_info_confirmed` | 系统字段 | 系统字段 | 必须 true | 仅人工确认动作可置 true；入参不得携带 |
| `deleted_at` | 允许空 | 允许空 | 必须空 | 软删除后非空；已删除不导出 |

补充约定：

- 空串读写层归一化为 `null`。
- 单一 `Product` 类型承载所有状态，不拆 `ProductDraft` / `Product`。
- `must_fill` 语义：**进入 `ready` 与导出前必须人工填写，且任何模板策略都不得填充**。

### A.2 `ProductCreateInput`（创建入参）

```ts
type ProductCreateInput = {
  // 必填
  name: string
  category_id?: string | null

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
| `safety_info_confirmed` | 仅“人工确认”动作可置 true |
| `manufacturer_snapshot` / `responsible_person_snapshot` | 系统字段 |
| `deleted_at` | 系统字段，创建时为 null |

- `sygnatura` 省略 → `allocateSygnatura` 生成；手动传入 → 唯一性校验（重复 `SYGNATURA_DUPLICATE`）并置 `sygnatura_manual_override=true`。
- `price` / `gtin` 允许为空、无默认值、不接受模板注入。
- 除 `name` 外全部可省略；`category_id` 可省略或为 `null`（CSV 空类目）。
- 新建商品写 `change_logs(action='create')`。

### A.3–A.7 已归并正文

模板字段结构见 §6；离线包类型见 §7.3；`change_logs` 同步语义见 §7.1 与 §7.2；状态机见 §5.2；图片资产来源见 §4.5。本附录不再重复，避免双源漂移。