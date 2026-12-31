# 03_IMPLEMENTATION_PLAN.md

# 分阶段实现计划

## 总原则

1. 严格按阶段推进，不要一次性生成桌面端、移动端、同步全部代码。
2. 每个阶段先输出：范围、文件清单、类型/接口定义、数据模型变更、测试清单、验收标准。
3. 等待确认后再写代码。
4. 不得自行引入未指定依赖、云服务、AI SDK、登录体系。
5. 不得自行修改字段名、枚举值、状态机、表结构。
6. 核心业务逻辑必须放在 `packages/core`，并配单元测试。
7. 所有代码使用 TypeScript 严格模式。

---

## Phase 1：packages/core 与数据层

### 目标
建立两端共用的数据契约、校验、合并引擎和离线包读写基础。

### 范围
- 初始化 pnpm workspace
- 创建 `packages/core`
- 定义 TypeScript 类型、枚举、Zod Schema
- 实现字段标签与枚举选项字典 `FIELD_LABELS` / `ENUM_OPTION_LABELS` / `formatFieldLabel` / `formatEnumOption`
- 定义 SQLite 建表与迁移
- 实现商品字段校验
- 实现类目参数校验，支持 `multi_enum`
- 实现导出前强制校验
- 实现 `sygnatura` 自动编号纯函数与事务接口
- 实现字段级变更合并引擎
- 实现冲突生成与冲突解决类型
- 实现 `.allegro-pack` 读写与 checksum 接口
- 编写单元测试

### 不做
- 不生成任何 UI
- 不生成 Electron 主进程/渲染进程页面
- 不生成移动端页面
- 不实现局域网 HTTP 服务
- 不引入 AI 相关模块

### 必须先输出
1. 文件清单
2. 核心类型与枚举定义
3. Zod Schema 清单
4. SQLite DDL
5. 校验函数签名
6. 合并引擎函数签名
7. 单元测试清单
8. 依赖白名单与新增依赖说明

### 验收标准
- `price` 和 `gtin` 无法被模板静默填充
- `ProductCreateInput` 最小必填为 `name` + `category_id`；其余字段按契约可省略并由服务层取默认值
- `safety_info_confirmed` 禁止出现在创建/更新入参；服务层创建时固定为 `false`
- 模板 `defaults` 不得包含 `price`、`gtin`、`sygnatura`、`safety_info`、`safety_info_confirmed`、`deleted_at`、`manufacturer_profile_id`、`responsible_person_profile_id`
- `field_policies` 按字段级与策略级双白名单校验：`sygnatura` 仅 `prefix_auto`/`empty`；`price`/`gtin` 仅 `must_fill`/`empty`；`safety_info` 仅 `prefill`/`empty`；`prefix_auto` 仅 `sygnatura`；`profile_ref` 仅两个档案 id；`default_value` 仅 8 个白名单字段；`safety_info_confirmed`、`deleted_at` 不得出现；违反报 `TEMPLATE_POLICY_NOT_ALLOWED`
- 错误码：`field_policies` 键禁区用 `TEMPLATE_FORBIDDEN_FIELD`；`field_policies` 值违反 allowlist 用 `TEMPLATE_POLICY_NOT_ALLOWED`；`defaults` 含禁区字段用 `TEMPLATE_FORBIDDEN_DEFAULT`；`defaults` 允许键值非法用 `TEMPLATE_DEFAULTS_INVALID`；三处 JSON 未知键用 `TEMPLATE_UNKNOWN_FIELD`；`category_defaults` 未知用 `CATEGORY_PARAM_UNKNOWN`；同步阻塞统一用 `SYNC_BLOCKED_BY_CONFLICT`；导出校验发现已删除用 `ENTITY_DELETED`；`INPUT_INVALID` 用于创建入参结构/禁止键失败
- `sygnatura` 自动编号不重复
- `sygnatura_manual_override=true` 后自动编号跳过
- 多 peer 同步模型：`sync_state` 含 `peer_device_id`、`peer_name`、`last_sent_seq`、`last_received_seq`；新增 `change_log_peer_state`
- `change_logs` 不存 `synced`；按 peer 推送状态记在 `change_log_peer_state`
- `conflict_logs` 使用部分唯一索引：同键仅允许一条 `unresolved`，历史 `resolved` 可保留
- 实体级冲突使用 `conflict_logs.field='__entity__'`
- 新增 `entity_field_snapshots` 表；字段级合并用其 `base_value`；首次无快照走单边合并；合并完成后更新快照
- `multi_enum` 参数校验正确
- 字段级合并冲突写入 `conflict_logs`
- `unresolved` 冲突阻塞同步完成
- `.allegro-pack` 读写与 checksum 测试通过
- pack 不包含 `change_logs`；pack 导入只写本机新日志，`source='pack'`，不灌入包内历史日志
- `price` 领域值为 PLN；SQLite 存储列为 `price_minor INTEGER`（格罗希），读写层 ×100/÷100；合并/冲突判等一律用 `price_minor` 整数
- `assets` 有 `checksum`/`size`；本地图计算 sha256 与字节数，URL-only 可空
- `products`/`assets` 有 `deleted_at`；删除写 `deleted_at` + `change_logs(action='delete')`；导出与默认列表过滤已删除
- 新建、CSV 首次导入、`product_status` 变更都写 `change_logs`
- `assets.file_path` 与 `assets.url` 至少一个非空；允许仅外部 URL 图
- 校验模块落在 `packages/core/src/validation/`，合并引擎落在 `packages/core/src/merge/`
- 无云依赖、无登录、无 AI 模块
- Phase 1 依赖白名单：运行依赖 `zod`、`ulid`、`jszip`；开发依赖 `vitest`、`typescript`、`@types/node`（仅类型）、Node 内置 `node:sqlite`（Node ≥ 22.13，仅 DDL 测试，不作为 npm 依赖）
- 单元测试全部通过
- 新建商品写实体级 create 日志（`field='__entity__'`）
- `ChangeSource` 包含 `remote`；`change_logs.source` CHECK 允许 `remote`；推送时排除 `source='remote'`
- `packages/core/src/labels/` 包含 `FIELD_LABELS`、`formatFieldLabel`、`ENUM_OPTION_LABELS`、`formatEnumOption`；冒号为中文全角 `：`
---

## Phase 2：桌面端商品库与详情

### 目标
完成桌面端主工作台的最小可用商品管理闭环。

### 范围
- Electron + Vue 3 + TypeScript + Vite + Pinia + Tailwind CSS + Naive UI 初始化
- 数据访问层与运行时 SQLite 驱动落地（不引入 ORM，SQL 直接手写；DDL 测试仍用 `node:sqlite`）
- 通过 preload 暴露受控 IPC API
- 商品库列表：搜索 `sygnatura` / `name`，筛选 `product_status` / 类目 / 待同步，多选
- 商品详情抽屉：基础字段、类目参数动态区、档案引用选择、安全信息确认、图片区、变更记录
- 新建商品弹窗：选模板、预填、自动编号、`price` / `gtin` 手填
- 图片区：最多 16 张，必须且仅有一张缩略图，默认第一张，可调整顺序，保留 `is_ai_generated` / `needs_ai_watermark`
- 图片文件存 `userData/assets/<product_id>/<asset_id>.<ext>`（DB 存相对路径），扩展名白名单 `png/jpg/jpeg/webp`，单张上限 20MB（`MAX_ASSET_BYTES`，本地添加与同步接收同源）；本地图经自定义协议 `allegro-asset://` 渲染（仅放行 `userData/assets/`），URL-only 图直接使用 `url`

### 不做
- 不做 CSV 导入
- 不做合并导出
- 不做模板管理页
- 不做局域网同步服务
- 不做移动端

### 实现约束（2B-2）
- 测试隔离 `userData`：测试通过 `ALLEGRO_USER_DATA` 环境变量或 `app.setPath('userData', ...)` 指向临时目录，结束后清理；不得读写真实 `userData`
- `sygnatura` 省略 → `allocateSygnatura`（事务内读 counter → 递增 → 写 counter → 插商品，`sygnatura_manual_override=false`）；手填 → 唯一性校验，通过则 `true` 且不碰 counter，冲突报 `SYGNATURA_DUPLICATE`；两条路径都用 `buildEntityCreateLog` 写 create 日志
- `safety_info_confirmed=true` 只能由 `confirmSafetyInfo` 写入；`products:update` 显式拒绝该字段；确认动作写 `field='safety_info_confirmed'` 日志
- 图片 sha256 在主进程用 `node:crypto` 计算并写 `assets.checksum`；渲染进程不接触 `node:crypto`

### 必须先输出
1. 页面与组件清单
2. IPC API 清单
3. 商品详情字段分组与控件清单
4. 状态与交互说明
5. 验收测试清单

### 验收标准
- 可创建商品并保存到 SQLite
- 新建商品时模板只填空字段
- `price` / `gtin` 必须手填
- `sygnatura` 自动编号生效
- 手动修改 `sygnatura` 后设置 `sygnatura_manual_override=true`
- `safety_info_confirmed` 只能通过“安全信息人工确认”动作置 `true`；创建/更新入参不可携带该字段
- 类目参数支持单选和多选数组
- 安全信息未确认时不能变为 `ready`
- 图片数量与缩略图约束生效：最多 16 张、必须且仅有一张缩略图、默认第一张、可调整顺序
- 商品状态迁移符合 `draft → ready → exported → ready/archived`
- 禁止 `draft → exported`、`draft → archived`、`ready → archived`、`exported → draft`、`archived → *`
- 商品库默认列表与导出只包含 `deleted_at IS NULL` 的商品
- 删除商品为软删除，可恢复；恢复清空 `deleted_at` 并写 `change_logs(field='deleted_at', action='update')`
- 图片区只统计 `deleted_at IS NULL` 的资产；缩略图唯一约束仅约束未删除行
- 商品库/详情/新建/图片表单的字段 label 使用 `formatFieldLabel` 渲染，格式为 `中文：波兰语`；帮助文本与校验报错只用中文；不得在页面手写 label
- 商品表单枚举/策略选项使用 `formatEnumOption` 渲染，格式为 `波兰语：中文`
- 图片扩展名与大小限制生效：仅 `png/jpg/jpeg/webp`，单张 ≤20MB（`MAX_ASSET_BYTES`，本地与同步同一常量），超出报 `ASSET_UNSUPPORTED_TYPE` / `ASSET_TOO_LARGE`
- 本地图经 `allegro-asset://` 渲染且不能穿越 `userData/assets/`；URL-only 图正常显示
- 删除当前缩略图时，若仍有未删除图片，自动把 `sort_order` 最小的设为缩略图；无图时缩略图为空，不出现“多图但无缩略图”状态
- 商品库列表表头统一两行渲染：第一行中文 + 全角冒号（如 `卖家自定义货号：`），第二行波兰语（如 `Sygnatura`）；中文缺失时第一行显示波兰语、第二行留空；不得合成一行
- 商品库列宽可拖动调整，并持久化在渲染层 `localStorage`（键 `ui.productTable.columnWidths`，值 `{ [columnKey]: number }`，单列宽 80–800px）；刷新/重开应用后列宽保留，不写 `app_settings`、不走 IPC；非法 JSON 与越界值回退默认
- 商品库 `sygnatura`、`name` 两列左固定（`fixed: 'left'`），其余列在容器内横向滚动；固定列宽同样参与持久化，不出现固定列与其他列错位
- 新建/编辑商品页表单 `label-placement="top"`（label 顶部对齐），不使用左侧固定宽度 label
- 商品详情抽屉“快速编辑”表单同样 `label-placement="top"`，与新建/编辑页一致；抽屉内其余区块（安全信息确认）无表单 label，保持按钮 + 状态标签
- 新建商品保存成功后返回商品库列表（`/products`）并刷新列表；编辑页保存成功后停留在当前页（不回列表）
- 富文本描述编辑器 PC 高度 300px 且可纵向拉伸（`resize: vertical`）；`max-width: 768px` 视为移动端，高度 600px 且禁止拉伸
- 新建/编辑商品页分区顺序固定为：类目 → 基本信息（`name`/`gtin`/`brand`/`manufacturer_code`/`condition`/`stock`/`price`）→ 类目参数（占位）→ GPSR 安全信息 → 描述 → 图片 → 档案引用 → 模板（只读）；模板选择器不在首屏
- GPSR 安全信息安全化：负责人姓名/地址/邮箱/电话 + 声明项，序列化为 JSON 写入现有 `safety_info` 列（零 DDL 变更）；`safety_info_confirmed` 仍只由 `confirmSafetyInfo` 置 true；旧的纯文本 `safety_info` 按纯文本展示与保存，并提示可切换为结构化
- 模板节只读展示「本次使用：模板名 · v版本」；编辑页显示「未记录创建时模板」，不提供回写
- 新建/编辑页含「Dostawa i płatność：配送与付款」分区（固定项双语下拉、自定义费率/地址可增删，条目带 ULID），位置在图片之后、档案引用之前；数据结构存 `products.listing_settings` 单 JSON 列
- 制造商/负责人/安全信息模板下拉旁提供「新建」内联弹窗，创建成功后刷新列表并自动选中新 id；不改 IPC 通道
- `listing_settings` 不进入 CSV 导入导出，仅随 `.allegro-pack` 与同步携带（`0002_listing_settings` 迁移；`0003_products_category_nullable` 后 `user_version=3`）
---

## Phase 3：模板与档案库

### 目标
完成模板、制造商档案、负责人档案、安全信息模板管理。

### 范围
- 商品模板列表与编辑页
- 模板字段策略：`prefill`、`must_fill`、`default_value`、`prefix_auto`、`profile_ref`、`empty`
- 模板默认值配置
- 类目参数默认值配置，支持 `multi_enum`
- 制造商档案库：列表、编辑、删除
- 负责人档案库：列表、编辑、删除
- 安全信息模板库：列表、编辑
- 批量应用模板到已有商品：预览、`overwrite_existing` 开关、写变更日志
- 多模板冲突提示

### 不做
- 不做 CSV 导入
- 不做合并导出
- 不做同步
- 移动端不编辑模板和档案

### 必须先输出
1. 模板编辑页字段分组
2. 档案库表单字段
3. 批量应用模板预览结构
4. 冲突提示交互
5. 验收测试清单

### 验收标准
- 模板可创建、编辑、复制、删除
- 模板默认值可正确预填新建商品
- 批量应用模板默认只填空字段
- 批量应用模板只应用「选中的单个模板」；多模板叠加应用留 Phase 4
- 批量应用模板不写 `safety_info`、不改 `safety_info_confirmed`（`prefill` 仅新建商品时按 `safety_info_template_id` 内容预填；确认仍走 `confirmSafetyInfo`）
- 打开 `overwrite_existing` 才覆盖已有值
- 批量应用模板写变更日志
- 多模板字段冲突弹窗提示，不静默覆盖
- 模板修改不自动回写已有商品
- 制造商/负责人档案可被模板引用
- 安全信息模板可被模板引用，且商品仍需人工确认
- `resolveTemplateOrder` 排序正确：`manufacturer > category > global`；同类型按 `priority` 降序、`created_at` 升序
- `nextTemplateVersion` 每次保存模板 `+1`；批量应用模板不递增版本
- `field_policies` allowlist 与 `defaults` 禁用键按 `01_PRODUCT_SPEC.md` 执行
- 模板三处 JSON 出现未知字段键时报 `TEMPLATE_UNKNOWN_FIELD`
- `field_policies.safety_info` 仅允许 `prefill`/`empty`；`prefill` 来源为 `safety_info_template_id`
- `safety_info_confirmed` 不得出现在 `field_policies` 或 `defaults`
- 模板、制造商档案、负责人档案、安全信息模板表单 label 使用 `formatFieldLabel` 渲染
- 类目参数使用 `label_zh：label_pl`；`label_zh` 为空只显示 `label_pl`
- 模板字段策略选项使用 `formatEnumOption('template_field_policy', value)`
- 模板编辑页「模板作用域」只显示「通用 / 类目」两档；`template_type='manufacturer'` 旧值按通用展示与保存，DB 枚举与 CHECK 不变、不迁移；制造商/品牌专属用匹配规则表达
- 模板编辑页支持「上架设置默认值」，保存写入 `defaults.listing_settings` 并自动置 `field_policies.listing_settings='default_value'`；新建商品预填、已有值不覆盖；CSV 不导出
- 实现状态：3A（模板管理，含服务层版本自增与 `template` 计数器）/ 3B（档案库、安全信息模板）/ 3C（商品库多选批量应用单模板 + 预览 + `overwrite_existing`）已实现并跑绿自动化测试；正式关段仍需用户 `pnpm dev` 自验
---

## Phase 4：CSV 导入与导出（新工具 `Importuj i wystaw` 结构）

### 目标
完成 CSV 导入向导、导出链路、错误报告与导出任务记录；使用 Allegro 新工具固定列 + 动态参数列结构；不按类目分组、不做类目模板管理。

### 范围
- **4A CSV 基础设施**（`packages/core/src/csv/`，纯 TS，不引 papaparse）
  - `columns.ts`：固定列常量、CSV 列 ↔ 内部字段双向映射、必填列集合、动态参数列规则
  - `field-map.ts`：`validateFieldMap` 校验 `import_mappings.field_map` 值合法（商品字段或 `category_params.<param_id>`），非法报 `CSV_MAPPING_INVALID`
  - `error-report.ts`：错误报告结构（`row, field, code, message, raw_value`）、CSV 序列化辅助
- **4B 导入链路**（`apps/desktop`）
  - `papaparse` 解析、UTF-8/BOM 识别、分隔符自动识别 + 用户确认、重复列名/空列名处理
  - 字段映射：导入 `import_mappings` 保存/复用；映射下拉允许 `category_params.<param_id>`
  - 预览前 50 行、错误行高亮、错误报告 CSV（`allegro_import_errors_YYYYMMDD_HHmm.csv`）
  - 首次导入创建商品写 `change_logs(action='create', source='import')`；已存在 `deleted_at` 非空的 `sygnatura` 冲突不复活
  - 可选套用商品模板补空字段
- **4C 导出链路**
  - 多选商品 → 导出预览页（固定列 + 动态参数列并集）→ 强制校验 → 生成 CSV
  - 强制校验接线：复用 `validateForExport`；额外链路规则：仅 `ready` 可导出、`STOCK` 始终写入、导出内 `EXTERNAL_ID` 重复阻断
  - `IMAGE1..IMAGE16`/`AI_COCREATED`/`listing_settings` 不写列（图片与上架设置走后台或 `.allegro-pack`）
  - 失败返回 `EXPORT_VALIDATION_FAILED` + issues；成功生成 `allegro_export_YYYYMMDD_HHmm.csv`（UTF-8 BOM、`,` 分隔）
  - 导出成功置 `product_status='exported'` 并写 `change_logs`；`export_jobs` 记录 `selected_count`/`warnings_count`/`status`/`file_name`/`file_path`/`validation_snapshot`
  - 预览页提示：“`condition`、`package_condition`、`safety_info`、GPSR 数据不通过 CSV 导出；请在 Allegro 后台设置”
- **4D 收尾**
  - 全量 `tsc --noEmit` + `vitest` 绿；`schema.sql` 与 `0001+0002+0003` 列级等价，`user_version=3`；`0003` 之后 Phase 4 零 DDL 变更
  - 03 的 Phase 4 验收逐条对齐

### 不做
- 不做类目模板管理页面，不建 `category_csv_templates` 表；Phase 4 仅 `0003` 一次 DDL（`products.category_id` 可空）
- 不按类目分组导出；一次导出可含多类目，动态参数列取并集
- 不做 `EXTERNAL_ID` 已存在自动 update；CSV 内重复 `EXTERNAL_ID` 直接报错
- 不做 CP1250 解码；遇到时 `INPUT_INVALID` + 中文提示
- 不做自动填充 `category_param_defs`；参数定义仍手工维护
- 不做同步（Phase 5）
- 不做移动端
- 不做 AI 辅助

### 必须先输出
1. 文件清单（core/csv 三个文件 + desktop 导入导出相关组件与 IPC）
2. `columns.ts` 的列常量与映射表（固定列 + 动态参数列规则）
3. `field-map.ts` 的 `validateFieldMap` 签名与错误码
4. `error-report.ts` 的结构与 CSV 序列化辅助签名
5. 导入向导四步状态机与每步校验点
6. 导出预览页的列渲染逻辑与强制校验接线
7. `export_jobs` 字段填充时机（`queued` → `running` → `succeeded`/`failed`/`cancelled`）
8. 单元测试清单（4A/4B/4C 分段）
9. 依赖白名单（定稿）：`packages/core` 与 `apps/desktop` 均**不引入 `papaparse`** 或其他 CSV 解析依赖；解析、分隔符识别、BOM 检测全部使用 `packages/core/src/csv/` 自研纯函数
10. 对 01 §10 / 02 §15 的逐条验收映射
11. 对 `export_jobs.template_id`/`template_version` 的 Phase 4 处理口径（见下）

**`export_jobs.template_id`/`template_version` 的 Phase 4 口径**：新工具 CSV 导出不选商品模板，导出时所有商品已应用过模板；`export_jobs.template_id` 和 `template_version` 在 Phase 4 固定写 `NULL`，保留列以备 Phase 5 若需要追溯导出时的模板版本再填充。请在计划中明确这一条，避免实现时误填。
### 验收标准

#### 4A CSV 基础设施（`packages/core/src/csv/`）

- `parse.ts` 提供 RFC4180 解析、BOM/编码识别（UTF-8 / UTF-8 BOM，CP1250 抛 `CSV_ENCODING_UNSUPPORTED`）与 `,`/`;` 自动识别；`export-columns.ts` 定义 `FIXED_EXPORT_COLUMNS` 与列格式化（PRICE 两位小数、`|` 多值、DESCRIPTION HTML 判定），与 01 §4.1“CSV 导出映射”、02 §15.2 一致；不引 papaparse；无 `any`
- `mapping.ts` 的 `validateFieldMap` 接受合法值：商品字段名（`gtin`/`sygnatura`/`name` 等）、`category_params.<param_id>`、`__ignore__`；拒绝：非商品字段、`category_params.` 后为空；拒绝时返回 `CSV_MAPPING_INVALID`
- `error-report.ts` 结构固定 `row, csv_column, field, code, message, raw_value`；`message` 为中文；序列化函数输出 BOM + CRLF 的 CSV 文本（含双引号转义）；文件名 `import_errors_YYYYMMDD_HHmmss.csv`
- 4A 单元测试不依赖官方模板，不依赖 papaparse

#### 4B 导入链路（`apps/desktop`）

- 编码固定按 BOM 自动识别（有 BOM → `utf-8-bom`，无 BOM → 严格 UTF-8），向导只读展示、不做手动覆盖；非 UTF-8 字节报 `CSV_ENCODING_UNSUPPORTED` + 中文提示，不静默乱码
- 分隔符自动识别 `,`/`;` 并由用户确认（可覆盖后重新识别）；默认 `,`
- 重复列名报错（`INPUT_INVALID`）；空列名保留并标“空列，将跳过”
- 字段映射：`import_mappings` 保存/复用；映射下拉包含 `category_params.<param_id>`；非法值报 `CSV_MAPPING_INVALID` 并阻止继续，不落库
- 预览前 50 行；错误行高亮；错误报告可下载 CSV（`import_errors_YYYYMMDD_HHmmss.csv`，列 `row, csv_column, field, code, message, raw_value`，`message` 中文）
- 必填映射列：`GTIN`、`EXTERNAL_ID`、`NAME`、`PRICE`、`STOCK`、`BRAND`；`CATEGORY` 非必填——空值 warning、`category_path` 与 `category_id` 都落 `NULL`，不阻断提交
- `STOCK` 空值按 `0` 入库，预览/结果如实展示；`0` 不算空值，套模板时不会被填充
- `EXTERNAL_ID` 单文件内重复报 `SYGNATURA_DUPLICATE`；按行跳过并进错误报告，其余行照常提交；已存在且未删除的 `EXTERNAL_ID` 同样跳过该行
- `PRICE` 只接受数字（允许 `,` 小数分隔符）；带货币符号报错
- `DESCRIPTION` 按纯文本读取，不解析 HTML
- `IMAGE1..IMAGE16`、`AI_COCREATED`、`listing_settings` 不读取，映射下拉不提供
- 首次导入创建商品写 `change_logs(action='create', source='import')`；已存在 `deleted_at` 非空的 `sygnatura` 冲突，不静默复活
- 可选套用商品模板补空字段（只补空，`price`/`gtin`/`sygnatura`/`safety_info` 永不写）；未传模板时不阻塞
- 导入完成后商品列表可见新增/更新结果；`import_mappings` 持久化
- 导入的 `category_params.<param_id>` 写入商品 `category_params` JSON；`multi_enum` 拆 `|` 后去重
- 导入链路不修改 `schema.sql` 之外的结构；`user_version` 由 `0003_products_category_nullable` 升至 3（`products.category_id` 可空，导入空类目落 `NULL`）

#### 4C 导出链路

- 多选商品 → 导出预览页；预览页列固定列（9 列）+ 动态参数列并集；不同商品缺某参数留空
- 强制校验接线 `validateForExport`；失败返回 `EXPORT_VALIDATION_FAILED`，issues 展示给用户
- 额外校验：
  - 标题长度在录入侧限制 75 字符（`draft`/`ready` error + DB CHECK），导出侧不产出 `NAME_TOO_LONG`
  - `STOCK` 始终写入数值（`0` 也写），不省略
  - `IMAGE1..IMAGE16`、`AI_COCREATED`、`listing_settings` 不写列（图片与上架设置走后台或 `.allegro-pack`）
  - 重复 `EXTERNAL_ID` → 报错 `EXPORT_VALIDATION_FAILED`，不导出
  - 已删除商品不进入导出；非 `ready` 商品（`draft`/`exported`/`archived`）同样阻断
  - 文件 >50MB 或 >10,000 行 → 报错
- 导出文件命名 `allegro_export_YYYYMMDD_HHmm.csv`；UTF-8 BOM；`,` 分隔；字段含逗号/换行用双引号包裹、内部双引号双写
- 导出成功后 `product_status='exported'`，写 `change_logs`（`field='product_status'`）
- `export_jobs` 记录：`file_name`、`file_path`、`selected_count`、`warnings_count`、`status`、`validation_snapshot`、`created_at`/`finished_at`；`template_id`/`template_version` 固定写 `NULL`
- 导出预览页顶部提示：“`condition`、`package_condition`、`safety_info`、GPSR 数据不通过 CSV 导出；请在 Allegro 后台设置”
- 取消导出落 `status='cancelled'`，不置 `exported`
- 实现状态：4C 已落地 `apps/desktop/electron/db/validation-context.ts`（模板校验与导出校验共用 `profileExists`/`defsByCategory`）、`services/csvExportService.ts`、`services/exportJobService.ts`、`ipc/export.ts`、`src/stores/export.ts`、`src/pages/ExportPage.vue`、`src/pages/ExportJobsPage.vue`，路由 `/export`、`/export/jobs`，商品库多选条新增「导出 CSV」入口；`tests/exportCsv.test.ts`（10 条）与 `tests/exportPage.test.ts`（3 条）跑绿

#### 4D 收尾

- 离线包导出接线既有 `writeAllegroPack`：manifest 写 `pack_version`/`export_type`/`base_last_seq`/`record_count`/`includes_assets`；`record_count` 含 assets；`includes_assets` 由导出页开关控制，`false` 时只带 `PackAssetEntry` 元数据（`asset_id`/`url`/`checksum`/`size`，不含 `file_path`）；checksum 为裸 hex（`^[0-9a-f]{64}$`）
- 离线包资产只收本地文件：进包资产集合 = `assets.file_path` 非空且未删除的行；纯 URL 资产两种模式都不进包，导出结果与 `export_jobs.validation_snapshot.skipped_url_assets` 记跳过数、概览提示；`record_count`/`asset_count` 只统计实际进包记录与资产；无本地图片的商品照常进包
- Phase 4 只做 `export_type='full'`（`base_last_seq=0`）；`changes` 因 `base_last_seq` 语义未定留到 Phase 5，UI 不暴露该选项
- 导出页「导出离线包」入口与 CSV 并列；成功后展示记录数、资产数、文件大小、sha256，并写一条 `export_jobs` 记录（`validation_snapshot.export_kind='pack'` 区分 CSV，不新增列）
- 包不含 `change_logs`；payload 含 `listing_settings`；`includes_assets=false` 时包内无二进制且校验和仍通过；篡改 payload 后 `checksum_ok=false`；商品范围只含未删除且过校验的商品；包**导入预览**留 Phase 5（已由 5F 落地，见 02 §7.1）
- 全量 `tsc --noEmit` 0 错误
- 全量 `vitest` 绿：core（Phase 1 151 + 4A 新增）+ desktop（Phase 2/3 原有 + 4B/4C/4D 新增）
- `schema.sql` 与 `0001+0002+0003` 列级等价，`user_version` 保持 3
- 依赖白名单：`packages/core` 不新增依赖；`apps/desktop` 不新增 CSV 解析依赖（沿用 core 自研 `csv` 模块），离线包复用 `jszip`（经 core）
- 03 的 Phase 4 验收逐条与 01 §10、02 §15 对齐
- 手工走一遍：导入一份 CSV → 商品出现在列表 → 导出预览 → 生成 CSV → 导出文件内容与预期一致 → `product_status='exported'`；再导出一次 `.allegro-pack` 并核对概览
- 实现状态：4D 已落地 `services/packExportService.ts`、`ipc/export.ts`（`packs:export` / `dialog:savePack`）、`stores/export.ts` 与 `ExportPage.vue`（离线开关 + 导出离线包 + 包概览）；`tests/packExport.test.ts`（6 条）与 `tests/exportPage.test.ts`（4 条）跑绿

### 对齐关系（01 §10 / 02 §15）

| 文档条目 | 对应 4A/4B/4C/4D |
|---|---|
| 01 §10.1 格式与编码 | 4A `columns.ts` 常量 + 4B 编码/分隔符识别 + 4C 导出编码 |
| 01 §10.2 列结构 | 4A `columns.ts` 双向映射 |
| 01 §10.3 导入 | 4B 导入链路全段 |
| 01 §10.4 导出 | 4C 导出链路全段 |
| 01 §10.5 `AI_COCREATED` | 4C 导出 `AI_COCREATED` 规则 + 4B 导入解析 |
| 02 §15.1 文件格式 | 4A 常量 + 4B/4C 文件格式 |
| 02 §15.2 列结构 | 4A `columns.ts` |
| 02 §15.3 csv 模块 | 4A 三个文件 |
| 02 §15.4 导入链路 | 4B |
| 02 §15.5 导出链路 | 4C |
| 02 §15.6 `EXTERNAL_ID` 重复 | 4B/4C 均覆盖 |
| 02 §15.7 错误码对照 | 4A/4B/4C 对应测试 |
| 02 §15.8 测试编号与归属 | 4A/4B/4C 各自单元测试 |
| 01 §11 第 19–23 条 | 4C 验收 |


---

## Phase 5：同步服务与移动端

### 目标
完成桌面端局域网同步服务、移动端轻量客户端、增量同步、冲突处理和离线包交换。

### 范围
- 桌面端 Fastify 本地 HTTP 服务，默认端口 9527，仅监听局域网
- 二维码配对与一次性 token
- 配对后保存 `peer_device_id` 和 `peer_token`
- 同步 API：
  - `POST /pair`
  - `GET /sync/manifest?since_seq=`
  - `POST /sync/changes`
  - `GET /sync/assets/:id`
  - `POST /sync/assets`
- 移动端 Capacitor + Vue 3 初始化
- 移动端页面：商品列表、商品详情、快速编辑、新建简化商品、扫码配对、同步页（手动同步 + 结果摘要 + 冲突处理）、离线包导入、系统分享（`@capacitor/share`）
- 移动端商品列表与快速编辑
- 移动端新建简化商品
- 移动端同步页：扫码配对、立即同步、结果摘要、冲突处理
- 同步页「进入页面自动拉一次」开关（默认关闭）；请求超时 10 秒，失败不自动重试
- 配对同时提供二维码与「`IP:端口` + 6 位配对码」；一次性 token TTL 5 分钟，支持单个撤销与全部撤销
- 端口固定 `9527`，占用时自动顺延（上限 20 次），配对页显示实际端口；bonjour 广播 `_allegro-sync._tcp`
- 资产传输走 `application/octet-stream` 单次上传（单图 ≤20MB，不分块续传，按 `asset_id + checksum` 幂等跳过）
- 冲突弹窗：保留本机、保留对端、手动合并
- `.allegro-pack` 导出导入，复用合并引擎（桌面端导入预览与应用已由 5F 落地，口径见 02 §7.1；移动端离线包导入拆到 5G）
- 本阶段不含 CSV 导入导出；CSV 链路已在 Phase 4 完成
### 不做
- 不做云同步
- 不做账号体系
- 不做移动端 CSV 字段映射
- 不做移动端批量合并导出
- 不做移动端编辑模板和档案

### 前置
- `packages/core` 拆出 `pack/checksum-node.ts`（`node:crypto` 实现）并新增 `@allegro/core/web` 子入口（不含 node 专属模块），否则移动端 WebView 打包会在 `checksum.ts` 的顶层 `node:crypto` 处失败
- 移动端注入纯 JS 版 `Sha256Fn`（`packages/core/src/pack/checksum-web.ts` 的 `webSha256`）；不用 WebCrypto `subtle.digest`，它只有异步 API 而 `computeChecksum` 是同步的
- 允许新增依赖：桌面 `fastify`、`qrcode`、`bonjour-service`；移动端 `@capacitor/*`、`@capacitor-community/sqlite` 与 `@capacitor-mlkit/barcode-scanning`（扫码解码，用户已确认；Android ML Kit 模块打包进 APK）

### 必须先输出
1. 同步 API 请求/响应结构
2. 配对流程时序
3. 冲突处理 UI 状态
4. 移动端页面清单
5. 离线包读写流程
6. 验收测试清单

### 验收标准
- 同一 Wi-Fi 下可扫码配对
- 移动端可修改商品并写入变更日志
- 同步可拉取对端增量、推送本地增量
- 同字段冲突写入 `conflict_logs`
- 存在 `unresolved` 冲突时不得标记同步完成
- 冲突处理后 `resolution` 正确落库
- 移动端只读模板和档案
- `.allegro-pack` 可导出、导入预览、冲突处理
- `change_log_peer_state` 按 peer 记录推送状态；`sync_state` 为多 peer 且含 `peer_name`
- 冲突部分唯一索引允许历史 `resolved` 冲突保留
- pack 导入不灌入历史日志，合并产生的新变化写 `change_logs`，`source='pack'`
- 同步阻塞统一错误码 `SYNC_BLOCKED_BY_CONFLICT`
- 图片资产可按需传输或仅同步元数据
- 移动端不编辑模板、档案、安全信息模板
- pack 内资产元数据不依赖 `file_path`，导入只用 `asset_id`/`url`/`checksum`/`size`
- `includes_assets=false` 且仅 URL 资产时 `checksum` 可为 `null`，导入不校验远端
- 同步 manifest 的 `assets` 含 `sort_order`/`is_thumbnail`/`is_ai_generated`/`needs_ai_watermark`/`deleted_at`
- 软删除可同步：`deleted_at` 字段按字段级合并；双方都改 `deleted_at` 走字段级冲突；一方删除、另一方修改非 `deleted_at` 字段，或双创建，写实体级冲突 `field='__entity__'`
- 共识快照随合并更新；`last_sent_seq`/`last_received_seq` 不跨 seq 空间比较
- `changes` 中 `field='deleted_at'` 表示软删除；`field='__entity__'` 且 `action='create'` 表示新建商品的实体级日志；`field='__entity__'` 且 `action='update'` 表示实体级冲突
- 端口 9527 被占用时自动顺延并在配对页显示实际端口；配对支持二维码与「IP:端口 + 6 位配对码」两种方式
- 一次性 token 5 分钟过期，过期/已用/已撤销分别返回明确错误码；单个撤销与全部撤销均生效
- 撤销 peer 后其 `peer_token` 立即失效（401 `TOKEN_INVALID`）
- 本机 `device_name` 可修改，改名后 peer 列表与 `/pair` 响应显示新名称
- 资产上传走 `application/octet-stream`，单图超过 20MB 返回 413 `PAYLOAD_TOO_LARGE`；重复上传同 `asset_id` 且 `checksum` 一致时幂等跳过
- 同步请求超时 10 秒、失败不自动重试；「进入页面自动拉一次」默认关闭

- 实现状态：5B 已落地 `electron/sync/manifestService.ts`（`filterPushableLogs` + 资产元数据）、`electron/sync/incomingService.ts`（字段级三方合并、软删除实体级判定、快照读写）、`electron/sync/conflictStore.ts`（`ux_conflict_unresolved` 手写查重）、`electron/sync/snapshotService.ts`、`electron/sync/resolutionService.ts`（`resolveConflict` + `applyResolutions` + 解封）、`electron/sync/client.ts`（10 秒超时）、`electron/sync/runSync.ts`（拉→合并→推→水位）、`electron/sync/syncStatusService.ts`；`server.ts` 的 `manifest`/`changes` 由 501 占位换成真实实现；core 新增 `syncChangesRequestSchema`/`syncManifestQuerySchema`；`productWriteService` 的 `price` 日志改为 `price_minor` 整数；`tests/syncMerge.test.ts`（12 条）跑绿；冲突处理 UI 留 5D
- 实现状态：5C 已落地 `electron/sync/assetTransferService.ts`（`octet-stream` 收发、20MB 上限、`x-checksum` 校验、幂等跳过、`asset_mode` 三值、跳过/失败计数）、`client.downloadAsset`、`server` 资产端点（`GET` 404 `ASSET_NOT_FOUND`、`POST` 409 `CHECKSUM_MISMATCH` / 413 `PAYLOAD_TOO_LARGE`）、`runSync` 串接资产步骤并透传 `userDataDir`；`tests/syncAssets.test.ts`（8 条）跑绿
- 实现状态：5D 已落地 `electron/sync/conflictQueryService.ts`（冲突 + 对端名快照）、`electron/sync/peerEndpoints.ts`（`sync.peer_endpoints`）、`assetTransferService.fetchAssetById`、`ipc/sync.ts` 新增 `sync:conflicts|resolveConflict|runSync|fetchAsset|assetMode|setAssetMode`、`overview` 增加 `unresolved_conflict_count`；渲染层 `SyncPage` 增加同步结果/资产模式/阻塞提示/立即同步，新增 `SyncConflictsPage`（路由 `/sync/conflicts`）与三种 resolution、`AssetGrid` 缺图占位「拉取原图」；`tests/syncConflictUi.test.ts`（2 条）+ `tests/syncConflictsPage.test.ts`（3 条）跑绿

- 实现状态：5A 已落地 `electron/sync/identity.ts`（`app_settings['sync.identity']`）、`electron/sync/pairingService.ts`（6 位一次性配对码、5 分钟 TTL、单个/全部撤销）、`electron/sync/peers.ts`、`electron/sync/pairService.ts`、`electron/sync/server.ts`（fastify 骨架 + `x-peer-token` 校验 + 501 占位）、`electron/sync/runtime.ts`（端口顺延 + bonjour 广播）、`electron/sync/overview.ts`、`electron/ipc/sync.ts`、`src/stores/sync.ts`、`src/pages/SyncPage.vue`（路由 `/sync`）；`tests/syncPairing.test.ts`（12 条）跑绿；`manifest`/`changes` 由 5B 接手，资产端点在 5C 前仍是 501
- 实现状态：5E 已落地 `packages/core/src/pack/checksum-node.ts`（`node:crypto` 唯一落点，导入即注册）、`pack/checksum-web.ts`（纯 JS `webSha256`）、`pack/checksum.ts`（`setDefaultSha256`/`resolveSha256`，无注入时显式抛错）、`src/web.ts` 与 `package.json` 的 `"./web"`/`"./db/schema.sql"` 子入口；`apps/mobile` 新建 Capacitor 9 + Vue 3 + Pinia + Vite 工程（`@capacitor-community/sqlite` 适配成 `MobileDb` 异步子集、复用 `schema.sql` 且 `user_version=3`、`appDb` 单例）、页面（商品列表/详情/快速编辑/简化新建/扫码配对/同步/冲突/模板档案只读）、`src/repositories/products.ts`（快速编辑逐字段写 `change_logs`，`source='mobile'`、`device_id=dev_mobile_*`、`price` 按 `price_minor`）、`src/sync/*`（identity/peerState/pairing/client/incoming/conflicts/snapshots/manifest/runSync/resolution，与桌面同口径的字段级合并与冲突解决）；桌面 `pairService` 增加可选 `peer_endpoint`，收到时写 `sync.peer_endpoints`。`tests/webEntry.test.ts`（core，边界静态扫描 + sha256 等价 + 未注入报错）与 mobile 6 个测试文件（21 条，含真实桌面 Fastify 服务双向增量 T175）跑绿；**已知缺口**：Capacitor WebView 不监听端口，桌面「立即同步」无法主动连移动端（桌面 peer_endpoints 需移动端自报地址才有意义）——用户确认本期不补本地 HTTP 服务插件，维持「移动端推送 + 桌面手动拉」；扫码解码缺口已按下条增补闭合。
- 实现状态：5E 扫码增补（用户确认项 2）已落地 `apps/mobile/src/sync/scanner.ts`（`ScannerPort` 端口 + `probeScanner`/`scanPairCode` + `pluginScannerPort` 惰性 `import()`，仅解 `QR_CODE`）、`stores/sync.ts` 新增 `scannerAvailable`/`scanning`/`pairByScan()`（识别成功后复用既有 `pair({ scan })` → `parsePairScan` → `pairWithDesktop` 链路）、`pages/PairPage.vue` 条件渲染「扫一扫」并保留粘贴与手输两条降级入口；新增依赖 `@capacitor-mlkit/barcode-scanning@^9.0.0`（`@capacitor-community/barcode-scanner` peer `^5.0.0` 与 Capacitor 9.2.1 不兼容，不采用）；`tests/scanner.test.ts`（T177–T182，12 条）跑绿，mobile 全量 33 条 + `vue-tsc --noEmit` 通过。**遗留**：`apps/mobile` 无 `android/`、`ios/` 原生工程，ML Kit 模块打包进 APK 的 gradle 配置与真机扫码验证需先执行 `npx cap add android`；`@capacitor/camera` 现为零引用声明，是否移除待用户确认。
- 实现状态：5G（离线包判定下沉 core + 移动端导入/导出/分享）已落地 core `src/sync/field-specs.ts`（`SYNC_FIELD_SPECS` 统一同步白名单与值编解码，桌面 `entitySync.ts` 与移动端 `src/sync/entities.ts` 此前各存一份逐字节相同的副本，现只留各自 DB 适配层）与 `src/pack/pack-import-plan.ts`（`planPackImport` 纯函数规划层：四道校验门、逐条 create/update/conflict/skip、8 种跳过原因、`persists_asset_files` 决定是否落盘二进制；不触库不触文件系统不改入参）；`pack/pack-format.ts` 导出 `assetIdFromPath` 并把 `assertAssetsMatchPayload` 入参放宽到 `Array<{ path: string }>`（其函数体从不读 `bytes`，纯门因此无需构造占位字节）；两个入口 `src/index.ts`/`src/web.ts` 增补 `./sync` 与 `pack-import-plan` 导出（显式列举，不用 `export *`，避免 `assetIdFromPath` 重复导出）。桌面 `services/packImportService.ts` 改为「读包 → `collectLocalView` 采集本地状态视图 → 调 planner → 按 plan 落库」，删掉约 300 行本地判定副本，`buildPlan` 改返回 `{ plan, assetBytes }` 以免应用时二次解包；对外导出（`PACK_SKIP_REASONS`、`PackImportPreview` 等）全部保留，现有 importer 不受影响。移动端新增 `src/sync/packFilePort.ts`（`PackFilePort` + `pluginPackFilePort` 惰性 `import()` `@capacitor/filesystem`/`@capacitor/share`，与 5E `ScannerPort` 同模式）、`packLocal.ts`（`collectPackLocalView`）、`packExport.ts`（`previewMobilePackExport`/`buildMobilePackBytes`，元数据包 `includes_assets=false`）、`packImport.ts`（`previewMobilePackImport`/`applyMobilePackImport`，`persists_asset_files=false`、`written_asset_files` 恒 0）、`stores/pack.ts`、`pages/PackPage.vue`（路由 `/pack` + 底部导航「离线包」）。**按用户确认**：`safety_info_confirmed` 补进同步白名单（00 硬约束 9 只禁「创建/更新入参」与「模板」置位，不禁同步与离线包搬运），否则移动端没有「安全信息人工确认」动作、导出硬门 `SAFETY_NOT_CONFIRMED` 永远过不去；移动端导出上下文**省略 `profileExists`**（档案不下发、移动端档案表恒为空，做这道检查会把每个商品都判成 `PROFILE_MISSING`），`defsByCategory` 传空表且**表里真有行时显式抛错**（静默跳过类目参数校验比报错危险）。`tests/packImportPlan.test.ts`（T194–T199，14 条）与 mobile `tests/pack.test.ts`（T200–T205，6 条）跑绿，全量回归 core 205 / mobile 39 / desktop 203 = 447 通过，三包 typecheck 干净，T183–T193 断言一字未改。**口径详见 02 §7.2**。**遗留缺口**：`PackPage.vue` 无组件测试（5F 的 `PackImportPage.vue` 有 T191–T193）；`@capacitor/filesystem`/`@capacitor/share` 真实代码路径只经 fake port 覆盖，未上真机（`apps/mobile` 仍无 `android/`、`ios/` 工程）；跨端 round-trip（移动导出 → 桌面导入）分两半验证而非单条测试贯穿两端——桌面 T189 已覆盖导入 `includes_assets=false` 的元数据包，且桌面补建档案用的列与移动端导出的档案列一一对应（缺列 `?? ''` 兜底），但仓库没有根级测试工程，无法写一条同时 import 两个 app 源码的测试；根 `package.json` 的 `typecheck` 脚本只覆盖 core + desktop，mobile 需单独 `pnpm --filter @allegro/mobile typecheck`。 `packages/core/src/pack/pack-reader.ts`（`ReadPackResult` 增补 `assets`，读包时为算校验和已收集的二进制直接回传）、`apps/desktop/electron/services/packImportService.ts`（`previewPackImport` 只读预览 + `applyPackImport` 先落二进制再单事务写库；四道校验门、以本地当前值为基线的字段级判定、档案缺失即补、资产 `file_path` 按本机布局重写）、`electron/sync/entitySync.ts` 导出 `syncFieldNames`、`ipc/export.ts` 新增 `dialog:openPack`/`packs:previewImport`/`packs:import`、`preload.ts` 与 `src/api.d.ts` 对应类型、`src/stores/packImport.ts`、`src/pages/PackImportPage.vue`（路由 `/pack-import`），`AppShell.vue` 增「离线包导入」导航、`ExportPage.vue` 增入口按钮；`tests/packImport.test.ts`（T183–T190，11 条，含双库 round-trip）与 `tests/packImportPage.test.ts`（T191–T193，5 条）跑绿，全量回归 core 191 / mobile 33 / desktop 203 通过。**口径详见 02 §7.1**。**本期不做**：`export_type='changes'` 的增量包导入（`base_last_seq` 语义未定，直接拒绝）、包内 `product_templates`/`category_param_defs` 导入（仅给 warning）、移动端离线包导入（拆到 5G）。
- 实现状态：5G 遗留缺口闭合（2026-12-30）已落地 `apps/mobile/tests/packPage.test.ts`（T206–T209，8 条，jsdom 组件测试：导出区渲染与 `SAFETY_NOT_CONFIRMED` 阻断禁用、导入预览只读与双语字段标签、应用后幂等重预览与冲突页入口、导出分享端口调用与失败降级；注入方式——`appDb` 桩 + `packFilePort` 模块级委托对象，测试期间 `pluginPackFilePort` 始终解析到当前 fake port）；根 `package.json` 的 `typecheck` 脚本补上 `pnpm --filter @allegro/mobile typecheck`，三包类型检查一条命令全覆盖。全量回归 core 205 / mobile 47 / desktop 203 = 455 通过，根级 `pnpm typecheck` 干净。**仍未闭合的缺口**（非本环境可做）：① `@capacitor/filesystem`/`@capacitor/share` 真实代码路径未上真机——需先 `npx cap add android` 生成原生工程再装机验证；② 跨端 round-trip 仍是分半验证——受限于仓库无根级测试工程；③ `@capacitor/camera` 复核仍为零引用（仅 `package.json` 声明），是否移除待用户确认。
---

## Phase 6：打磨与发布

### 目标
完成同步日志、冲突恢复、错误报告、备份恢复和打包。

### 范围
- 同步日志页
- 冲突恢复 UI
- 导出错误报告下载
- 数据备份与恢复
- Electron 打包：Windows NSIS、macOS dmg、Linux AppImage 可选
- 移动端构建说明：Android APK、iOS 本地开发/TestFlight 可选
- Naive UI 按需引入（`unplugin-vue-components`）；改后必须跑全量回归，重点检查 `Modal`/`Drawer`/`message` 等函数调用或异步渲染组件，构建后逐页走查并触发一次弹窗与抽屉
- `seed:dev` 路径跨平台：现用 `process.env.APPDATA`，macOS/Linux 与 Electron `userData` 不一致；打包前改为优先 `--db-path`，否则按平台解析
- 全流程回归测试

### 验收标准
- 全流程可跑通：CSV 导入 → 商品库 → 模板 → 合并导出 → 同步 → 离线包
- 无网络时本地功能可用
- 无任何云服务依赖
- 无 AI 模块
- 打包产物可启动并读写本地 SQLite
- 备份恢复覆盖 `change_logs`、`conflict_logs`、`change_log_peer_state`，不丢失字段和变更日志

- 实现状态：6A-① 同步日志页（任务 #2）已落地 `electron/sync/syncLogService.ts`（`buildSyncLog`：对端水位 + `pending_count`（`change_logs.seq > last_sent_seq` 现算，不新建 `sync_runs` 表）、变更流水按 seq 倒序（默认 200 条 / 上限 1000）、值 JSON 反序列化并标记本机来源、未知 `source` 抛 `INPUT_INVALID`）、`ipc/sync.ts` 新增 `sync:log`、`preload.ts` `getSyncLog`、`src/api.d.ts`（`SyncLogPeer/SyncLogEntry/SyncLogView`）、`src/stores/sync.ts` `loadLog(source?)`、`src/pages/SyncLogPage.vue`（路由 `/sync/log`：对端状态表 + 变更流水表 + 未解决冲突数提醒与冲突页入口 + 来源过滤下拉，字段走 `formatFieldLabel` 双语口径）、`AppShell.vue`「同步日志」导航、`SyncPage.vue` 入口按钮；`tests/syncLog.test.ts`（T210–T213，4 条）+ `tests/syncLogPage.test.ts`（3 条）跑绿。
- 实现状态：6A-② 导出错误报告下载（任务 #3）已落地 core `packages/core/src/csv/export-error-report.ts`（`buildExportErrorReportCsv` 逐 issue 展开一行、UTF-8 BOM + `\r\n` + RFC4180 转义、`exportErrorFileName` → `export_errors_YYYYMMDD_HHmmss.csv`、`EXPORT_ERROR_HEADERS` 五列；`csv/index.ts` 导出）、`ipc/export.ts` 新增 `export:saveErrorReport`（`writeFileSync` 落盘）、`preload.ts` `saveExportErrorReport`、`src/api.d.ts` 声明、`src/stores/export.ts` `saveErrorReport()`（复用 `dialog:saveCsv` 取路径，与导入侧 `csv:saveErrorReport` 同模式）、`ExportPage.vue` 阻断提示内「下载错误报告」按钮（`blockedCount>0` 才出现）；core `tests/csv.test.ts` T214–T215 + `apps/desktop/tests/exportPage.test.ts` T216–T217 跑绿。
- 实现状态：6A-③ 数据备份与恢复（任务 #4）已落地 `electron/services/backupService.ts`（整库文件级备份：`createBackup` = `wal_checkpoint(TRUNCATE)` + `copyFile` + 备份侧 `journal_mode=DELETE` 自包含化 + 自校验；`verifyBackupFile` = 只读连接 `PRAGMA integrity_check` + `user_version=3` 核对 + schema 全表清点与逐表行数；`restoreBackup` = 先校验 → 当前库 checkpoint 后关闭 → 生成 `allegro_pre_restore_<时间戳>.sqlite` 安全副本 → 覆盖主库 → 回调重开连接；不合法一律 `BACKUP_INVALID`）、`electron/ipc/backup.ts`（`dialog:saveDb` / `dialog:openDb` / `backup:create|verify|restore`；恢复成功后 `onRestored` 由 main.ts 替换当前库句柄并重启同步服务）、`preload.ts` 对应四个方法、`src/api.d.ts`（`BackupTableStat/BackupSummary/RestoreResult`）、`src/stores/backup.ts`、`src/pages/BackupPage.vue`（路由 `/backup`「备份恢复」：备份卡 + 恢复卡，恢复前校验摘要与二次确认）、`AppShell.vue`「备份恢复」导航；`tests/backup.test.ts`（T218–T220）+ `tests/backupPage.test.ts`（T221–T223）跑绿。**验收硬标准核对**：整库复制天然覆盖 `change_logs`/`conflict_logs`/`change_log_peer_state`，T218 专门断言三表行数与抽样字段值不丢。
- 实现状态：6A 全量回归（任务 #5，2026-12-30）：`pnpm test` core 207 / mobile 47 / desktop 218 = 472 通过（6A 前基线 455，+17 只增不减）；根 `pnpm typecheck` 三包干净。Phase 6 范围项现状：同步日志页 / 导出错误报告下载 / 数据备份与恢复 ✅ 本批落地；冲突恢复 UI 已由 5D 落地（本批仅补同步日志可视化）；Electron 打包（NSIS/dmg/AppImage）、Naive UI 按需引入、`seed:dev` 跨平台、移动端构建说明 **未启动**（属 6B/6C 范围，待用户排期）。
- 实现状态：6A 后 UI 修复批（2026-12-30，用户报障驱动）：① **首页白屏修复**——渲染进程 `SyncConflictsPage.vue` 对 `@allegro/core` 根入口的运行时导入会经 pack barrel 把 `checksum-node.ts`（顶层 `node:crypto`）打进浏览器 bundle 导致 Vite externalized 崩溃，改用子入口 `@allegro/core/labels`；约定渲染进程一律只走 labels/enums/csv/constants/types 子入口。② **导航双高亮修复**——`AppShell.vue` active 判定在 `/sync` 前单独判 `/sync/log` 归「同步日志」组。③ **离线包导入页宽度统一**——`PackImportPage.vue` 根容器改为与列表页一致的 `mx-auto flex max-w-6xl flex-col gap-4`。④ **全站表格列宽可拖拽**——`util/column-widths.ts` 新增按表分键（`columnWidthsStorageKey`：products 沿用旧键 `ui.productTable.columnWidths` 保用户数据，其余 `ui.<tableId>.columnWidths`）+ `loadTableColumnWidths/saveTableColumnWidths`；新建 `composables/useResizableColumns.ts`（`size/scrollX/onColumnResize`，MIN 80 / MAX 800，落盘用 naive 收敛后的 limitedWidth）；ProductTable 重构复用之，另接入 13 张表：sync-log-peers / sync-log-entries / sync-conflicts / sync-peers / export-preview（含动态列按 key 存宽）/ export-jobs / import-preview / import-errors / pack-import-rows / backup-tables / profiles / safety-info / templates / template-apply。回归：desktop 38 文件 224 用例全绿（+6：T224–T226 分键持久化 + T227–T229 组合式函数行为），三包 typecheck 干净。

- 实现状态：6A-UI3 商品图片上传批（2026-12-30，用户需求驱动）：① **新建/编辑商品页图片上传**——新建 `src/components/product/ProductImageUpload.vue`（Naive UI `NUpload list-type="image-card"`、`:default-upload="false"` 全受控 `file-list`；编辑态选图立即走 `store.addAsset` 落库，新建态暂存内存 blob 预览、保存拿到新 product_id 后 `uploadPending()` 逐张落库；扩展名白名单/单张 ≤20MB/每商品 ≤16 张校验在 `@update:file-list` 回调中执行并 `message.error` 提示；删除先弹组件内本地 `NModal` 二次确认，确认后移除，不依赖全局 DialogProvider）。② **删除物理落盘**——`electron/services/assetWriteService.ts` `removeAsset` 在事务 COMMIT 后 `rmSync` 尽力删除 `userData/assets/` 下的本地文件（数据库保留墓碑行供同步对账；packExport 只收未删除资产、`planAssetTransfers` 跳过 deleted、incoming 有 file_exists 容错，影响面已核查）。③ **接入**——`ProductFormPage.vue` 图片区换用 ProductImageUpload（新建/编辑均可见），编辑态下方保留 `AssetGrid` 作管理区（排序/缩略图/AI 标记），`AssetGrid.vue` 删除钮改 `NPopconfirm` 确认后删除。④ **双语口径变更**——`formatFieldLabel` 改为 `中文：波兰语`（用户手改 core），`util/labels.ts` 的 `fieldLabelParts`/`twoLineHeader` 与表头两行渲染同步反转（第一行中文+全角冒号、第二行波兰语）；枚举选项 `formatEnumOption` 保持 `波兰语：中文` 不变；同步更新 labels/productDetail/productTable/syncLogPage/syncConflictsPage 相关断言。回归：desktop 41 文件 234 用例全绿（+5：T233–T237，另 assetWrite 删除用例新增本地文件移除断言）、core 207 / mobile 47 全绿，三包 typecheck 干净。

- 实现状态：6B 移动端改造批（2026-12-30~12-31，用户要求「移动端 UI 换成与 Capacitor + Vue 3 适配的开源 UI，参考桌面端完善商品/模板/档案库/CSV」；**原约束破例**：Phase 5「移动端不编辑模板和档案」「不做移动端 CSV 字段映射」等条目经用户本轮授权落地）：① **Ionic 化**——引入 `@ionic/vue` + `@ionic/vue-router` 9.x，全站（商品列表/表单/详情、同步、离线包、配对、冲突）改造为 IonPage/IonCard 风格，hash 路由保留；测试不装真 Ionic，用 `tests/helpers/ionicStubs.ts` 原生标签替身 + `setup.ts` 全局 stubs。② **商品完善**——图片仓储、状态迁移/删除恢复/安全确认、详情页（T238–T240）。③ **模板**——`repositories/templates.ts` + `stores/templates.ts` + `TemplatesPage`/`TemplateCreatePage`/`TemplateDetailPage`（路由 `/templates*`；匹配规则四键、应用白名单排除 price/gtin/sygnatura、预览/应用复用 core `validateTemplateApply`）（T241–T243）。④ **档案库**——`repositories/profiles.ts` + `stores/profiles.ts` + `CatalogPage.vue` 重写（制造商/责任人/安全信息模板三分区 CRUD，country 空回落 `PL`，删除前查 products 与模板引用阻断 `PROFILE_IN_USE`，两段式确认；原只读 `readOnly.ts` 删除）（T244–T245）。⑤ **CSV**——移植桌面口径：`repositories/csvFilePort.ts`（缓存目录扫描 + Share，惰性 `import()`，与 `PackFilePort` 同模式）、`csvExport.ts`（core `validateForExport` + 仅 ready + 同批 EXTERNAL_ID 重复阻断、UTF-8 BOM + CRLF、10000 行 / 50MB 守卫、`allegro_export_YYYYMMDD_HHmm.csv`）、`csvMapping.ts`（映射 CRUD，非法目标 `CSV_MAPPING_INVALID` 阻止落库）、`csvImport.ts`（编码/分隔符探测、REQUIRED_TARGETS 校验、price `','→'.'`、stock 空→0、行判定 ok/error/duplicate/conflict 四态、补空模板套用、确认导入逐行建商品且**保留外部 EXTERNAL_ID**、错误清单 `import_errors_YYYYMMDD_HHmmss.csv`）；`util/csv-mapping.ts`（guessFieldMap/签名匹配）、`stores/csv.ts`、`CsvPage.vue`（路由 `/csv` + 底部导航「CSV」）。配套改动：core `priceSchema` 精度守放宽为容差（`|v*100 − round(v*100)| ≤ 1e-9`，修 19.99 类浮点误判，桌面同享）；移动端 `createProduct` 经 `allocateSygnatura` 的 `manualValue` 支持人工号/CSV 外部号。回归：mobile 18 文件 89 用例全绿（T238–T252 共 +42）、core 207 / desktop 234 全绿，根级 `pnpm typecheck` 三包干净。**遗留缺口**：`@capacitor/filesystem`/`@capacitor/share` 真实代码路径仍只经 fake port 覆盖（无 `android/`/`ios/` 原生工程，未上真机）。

---

## Phase 1 测试编号清单（索引）

> 1A/1B/1C 已跑通，编号定稿；当前 `packages/core` 15 个测试文件、149 条用例全绿。每条用例的具体断言在对应测试文件中。

| 编号 | 测试文件 | 覆盖要点 |
|---|---|---|
| T01–T02 | `enums.test.ts` | 17 个枚举；`SYSTEM_FIELDS` 8 项、`TEMPLATE_FORBIDDEN_FIELDS`=8+`product_status`、默认值额外键 |
| T03–T06 | `product.validation.test.ts` | 最小入参、默认值、禁止键、名称超长、重复 `sygnatura` |
| T07 | `price.test.ts` | PLN ↔ `price_minor` 转换与精度 |
| T08–T09 | `schemas.test.ts` | GTIN 位数、校验位 warning、边界 |
| T10–T11 | `schemas.test.ts` | 资产结构、冲突状态一致性 |
| T12–T14 | `schemas.test.ts` | 模板三处 JSON：未知键、`defaults` 禁区、双白名单 |
| T15–T20 | `template.validation.test.ts` | 双白名单、模板顺序、匹配规则、应用 patch、版本 +1 |
| T21–T26 | `schemas.test.ts` | pack/export/counter/sync/change log（含 `source='remote'`） |
| T27–T30 | `product.validation.test.ts` | draft/ready/export 三阶段矩阵、档案存在性、`category_path` 分级 |
| T31–T34、T72 | `category-param.test.ts` | `multi_enum`、`enum` 拒数组、required 分级、未知键、切类目 `nextDefs` |
| T35 | `template.validation.test.ts` | 三处 JSON 系统字段 → `FORBIDDEN_FIELD`/`FORBIDDEN_DEFAULT` |
| T36、T74 | `export.validation.test.ts` | 混合 passed/blocked/warnings、纯函数不改入参、`defsByCategory` 必填 |
| T37、T77 | `asset.validation.test.ts` | 15/16/17 张、缩略图 0/1/2、排序重复、来源缺失 |
| T38–T42、T68 | `sygnatura.test.ts` | 不重复、补零、跳过 override、撞号、三作用域、digits 口径与越界抛错 |
| T43–T44 | `status-machine.test.ts` | 允许/禁止迁移、未确认安全信息不能 `ready` |
| T45、T47–T49 | `merge.field.test.ts` | 字段四组合与 base 三方合并、冲突去重与阻塞、三种 resolution 幂等 |
| T46、T75–T76 | `merge.entity.test.ts` | 实体合并、删除 vs 更新升级 `__entity__`、实体级 create 日志、回声过滤 |
| T50–T54、T80 | `pack.test.ts` | `record_count` 含 assets、往返（波兰语/`multi_enum`）、篡改检测、`includes_assets=false`、版本不支持、裸 hex |
| T55–T65、T81 | `ddl.test.ts` | 约束、软删除、部分唯一索引、`scope='template'` 约束、`entity_field_snapshots` |
| T67、T69–T71、T73 | `schemas.test.ts` / `template.validation.test.ts` / `product.validation.test.ts` | `sygnatura_digits` 校验、判定顺序、`ctx` 引用存在性、`defsByCategory` 可选 |
| T78 | `labels.test.ts` | 全角冒号、未命中回退、`FIELD_LABELS`/`ENUM_OPTION_LABELS` 完整性 |
| T79 | `schemas.test.ts` | `match_rules` 四键数组结构 |
| T66、T82 | `tsc --noEmit` + 依赖审计 | 全量类型检查、白名单与禁用项 |
### Phase 4 测试编号（T83 起）

Phase 4/5 的测试编号从 **T83** 起，与 T01–T82 使用同一索引表格式；**4A 落地时一次性回填**，1A/4B 期间不反复改本索引节。分段归属：

| 段 | 范围 | 编号区间 | 测试文件 |
|---|---|---|---|
| 4A | `packages/core/src/csv/` 单元测试（解析/编码、field_map、导出列格式化、错误报告） | T83–T96 | `tests/csv.test.ts` |
| 4B | 导入链路（编码/分隔符、字段映射、错误报告、首次导入日志、向导） | T97–T112 | `tests/csvImport.test.ts`、`tests/importWizard.test.ts` |
| 4C | 导出链路（强制校验接线、`EXPORT_VALIDATION_FAILED`、`export_jobs`、`product_status='exported'`） | T113–T126 | `tests/exportCsv.test.ts`、`tests/exportPage.test.ts` |
| 4D | 收尾（离线包导出接线、typecheck、全量 vitest、schema 等价） | T127–T128 | 全量、`tests/packExport.test.ts`、`tests/exportPage.test.ts` |
| 5A | 配对与设备身份（身份读写、一次性配对码 TTL/撤销、`/pair`、`x-peer-token`、端口顺延、多 peer 独立） | T129–T140 | `tests/syncPairing.test.ts` |
| 5B | 增量同步与合并（三方合并四象限、`price_minor`、`multi_enum` 集合、软删除三情形、幂等、`blocked_by_conflict`、水位与 per-peer 推送状态） | T141–T152 | `tests/syncMerge.test.ts` |
| 5C | 资产传输（`octet-stream` 收发、`x-checksum`、20MB 边界、409 不覆盖、幂等、URL-only 跳过、三种 `asset_mode`） | T153–T160 | `tests/syncAssets.test.ts` |
| 5D | 冲突处理与同步结果 UI（列表双语字段、三种 resolution、解封、幂等、阻塞提示与按钮禁用、按需拉图入口） | T161–T165 | `tests/syncConflictUi.test.ts`、`tests/syncConflictsPage.test.ts` |
| 5E | core `web` 入口边界（导入图无 `node:`、`nodeSha256` 不进 web、纯 JS sha256 与 node 等价、未注入报错）+ 移动端（建库 `user_version=3`、扫码串解析、配对写两侧 endpoint、简化新建、快速编辑写日志、冲突落库与三种解决、组件标签全角冒号、真实桌面服务双向增量） | T166–T182 | core `tests/webEntry.test.ts`；mobile `tests/db.test.ts`、`tests/pairing.test.ts`、`tests/productEdit.test.ts`、`tests/productEditPage.test.ts`、`tests/syncConflicts.test.ts`、`tests/syncRun.test.ts`、`tests/scanner.test.ts`（T177–T182：扫码入口探测、复用配对解析链路、权限被拒、未识别、非本应用二维码、插件异常） |
| 5F | 离线包导入（四道校验门拒绝应用、预览只读不写库、create 写 `source='pack'` 日志且价格按 `price_minor`、一致记录 skip 与单边差异采纳、本地导出后改过同一字段判冲突且不覆盖本地值、软删除与重复 `EXTERNAL_ID` 跳过、`includes_assets=false` 仅元数据且不改 `file_path`、双库导出→改→导入 round-trip 第二次判 UNCHANGED） | T183–T190 | `tests/packImport.test.ts` |
| 5F | 离线包导入页（预览渲染包信息与判定计数、双语字段标签全角冒号、取消选择不进预览态、校验未通过禁用「确认导入」并展示错误码、导入结果与阻塞提示、冲突页入口、后端拒绝落 `store.error`） | T191–T193 | `tests/packImportPage.test.ts` |
| 6A | 同步日志服务（对端水位与 `pending_count`、seq 倒序与 limit、来源过滤与 `INPUT_INVALID`、未解决冲突数联动） | T210–T213 | `tests/syncLog.test.ts` |
| 6A | 同步日志页 UI（挂载加载渲染双语字段、来源过滤重请求、接口失败落错误文案） | 未编号（3 条） | `tests/syncLogPage.test.ts` |
| 6A | 导出错误报告 CSV（五列逐 issue 展开与转义、BOM 往返、空输入仅表头、时间戳文件名） | T214–T215 | core `tests/csv.test.ts` |
| 6A | 导出页错误报告下载（阻断时对话框取路径后落盘、无阻断不出现按钮） | T216–T217 | `tests/exportPage.test.ts` |
| 6A | 备份恢复服务（整库自包含且三关键表行数/字段值不丢、校验拒绝垃圾/缺表/版本不符、恢复往返与 pre-restore 安全副本） | T218–T220 | `tests/backup.test.ts` |
| 6A | 备份恢复页（创建备份走对话框并回显摘要、恢复二次确认后执行并显示安全副本、校验失败无恢复按钮、对话框取消不调接口） | T221–T223 | `tests/backupPage.test.ts` |
| 6A-UI | 列宽按表分键（products 沿用旧键、其余 `ui.<tableId>.columnWidths`、表间互不干扰、新旧接口同键） | T224–T226 | `tests/uiPrefs.test.ts` |
| 6A-UI | 列宽拖拽组合式函数（默认值与已存值合并且已存优先、size 可拖拽配置与未知键回退 120、拖拽落盘与非法宽度忽略） | T227–T229 | `tests/useResizableColumns.test.ts` |
| 6A-UI2 | 商品表行点击守卫（勾选多选框不触发 select、普通单元格点击仍触发）与 updated_at 列按 YYYY-MM-DD HH:mm:ss 展示 | T230–T231 | `tests/productTable.test.ts` |
| 6A-UI2 | 时间格式化工具（ISO 按本地时间渲染、空值破折号、非法值原样返回） | T232 | `tests/datetime.test.ts` |
| 6A-UI3 | 商品图片上传组件（image-card 受控列表、新建暂存不落库、非白名单格式拒绝、uploadPending 保存时落库、删除需二次确认后才调 removeAsset） | T233–T237 | `tests/productImageUpload.test.ts` |
| 6B-M | 移动端图片仓储（落库/排序/删除墓碑与状态联动） | T238–T238 | mobile `tests/productAssets.test.ts` |
| 6B-M | 移动端状态迁移 / 删除恢复 / 安全确认 | T239–T239 | mobile `tests/productStatus.test.ts` |
| 6B-M | 移动端商品详情页（jsdom：渲染/快速编辑/图片区） | T240–T240 | mobile `tests/productDetailPage.test.ts` |
| 6B-M | 移动端模板仓储（创建/更新/删除）与匹配/预览/应用 | T241–T242 | mobile `tests/templates.test.ts` |
| 6B-M | 移动端模板页面（jsdom：列表/新建/详情预览应用） | T243–T243 | mobile `tests/templatePage.test.ts` |
| 6B-M | 移动端档案仓储（创建/更新/删除 + 安全模板 + 引用阻断） | T244–T244 | mobile `tests/profiles.test.ts` |
| 6B-M | 移动端档案库页面（jsdom：三分区渲染/新增/编辑回填/删除两段式） | T245–T245 | mobile `tests/catalogPage.test.ts` |
| 6B-M | 移动端 CSV 仓储（导出评估仅 ready + 重复阻断、序列化 BOM+CRLF、映射 CRUD 非法目标拒存、导入解析编码/分隔符/必填/行级判定、应用导入保留外部 EXTERNAL_ID 与错误明细） | T246–T250 | mobile `tests/csv.test.ts` |
| 6B-M | 移动端 CSV 页面（jsdom：导出勾选→预览→生成分享；导入解析→猜映射→预览→确认导入） | T251–T252 | mobile `tests/csvPage.test.ts` |

> 6B-M 之后下一段测试编号从 **T253** 起。

编号区间为预估，4A 结束时按实际用例数回填；具体断言写在 `describe`/`it` 名称里带 T 号，索引表回填只抄描述。
历史用例按现文档改写：T02、T13、T14、T15、T26、T38–T42、T50、T56、T58、T59、T64。

---

## 推荐推进顺序

1. Phase 1：`packages/core`
2. Phase 2：桌面端商品库与详情
3. Phase 3：模板与档案库
4. Phase 4：CSV 导入与合并导出
5. Phase 5：同步服务与移动端
6. Phase 6：打磨与发布

每个阶段结束后，必须先跑单元测试或验收清单，通过后再进入下一阶段。
