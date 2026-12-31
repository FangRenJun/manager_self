# 02_TECH_SPEC.md

# Allegro 商品管理与 CSV 工作台 — 技术规格

## 1. 总原则

1. 本地优先：所有业务数据存本地 SQLite，不依赖云服务。
2. 无账号体系：无登录、无 OAuth、无云端用户。
3. 无云同步：只支持局域网直连同步和 `.allegro-pack` 文件交换。
4. 无内置 AI：不做 AI 面板、不做 API Key 管理、不嵌入第三方 AI 网页。
5. 桌面端为主库，移动端为轻量客户端。
6. 两端共用 `packages/core` 的数据模型、枚举、Zod 校验、合并引擎、离线包读写逻辑。
7. 所有代码使用 TypeScript 严格模式。
8. 未在本文档指定的框架、云服务、数据库、登录体系一律不得引入。

---

## 2. Monorepo 结构

使用 `pnpm workspace`。

```text
allegro-workbench/
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── apps/
│   ├── desktop/
│   │   ├── package.json
│   │   ├── electron/
│   │   │   ├── main.ts
│   │   │   ├── preload.ts
│   │   │   └── ipc/
│   │   ├── src/
│   │   │   ├── pages/
│   │   │   ├── components/
│   │   │   ├── stores/
│   │   │   ├── App.vue
│   │   │   └── main.ts
│   │   └── vite.config.ts
│   └── mobile/
│       ├── package.json
│       ├── capacitor.config.ts
│       ├── index.html
│       ├── src/
│       │   ├── pages/
│       │   ├── components/
│       │   ├── stores/
│       │   └── db/
│       ├── App.vue
│       └── main.ts
└── packages/
    └── core/
        ├── package.json
        ├── tsconfig.json
        ├── vitest.config.ts
        ├── src/
        │   ├── constants.ts
        │   ├── types/
        │   ├── enums/
        │   ├── schemas/
        │   ├── validation/
        │   ├── merge/
        │   ├── pack/
        │   ├── labels/
        │   ├── db/
        │   │   ├── table-names.ts
        │   │   ├── schema.sql
        │   │   ├── migrations/
        │   │   │   └── 0001_init.sql
        │   │   └── index.ts
        │   ├── csv/
        │   └── index.ts
        └── tests/
            ├── fixtures/
            └── *.test.ts
```

> 目录树为最终结构。Phase 1 只建 `packages/core`；`apps/desktop` 属 Phase 2，`apps/mobile` 属 Phase 5。`packages/core/src/csv/` 为 Phase 4 预留目录，Phase 1 不实现。
> `electron/main.ts` 为 Electron 主进程入口，`src/main.ts` 为 Vue 渲染进程入口，二者路径与职责不同。


---

## 3. 技术栈与运行规格

### 3.1 共享层 `packages/core`

| 依赖 | 类型 | 用途 |
|---|---|---|
| `zod` | 运行时依赖 | 类型与 Schema 校验（两端唯一来源） |
| `ulid` | 运行时依赖 | 主键/ID 生成（`product_id`、`asset_id`、`change_id`、`conflict_id` 等） |
| `jszip` | 运行时依赖 | `.allegro-pack` ZIP 容器读写（桌面端与移动端共用） |
| `vitest` | 开发依赖 | 单元测试 |
| `typescript` | 开发依赖 | 类型检查与构建 |
| Node 内置 `node:sqlite` | 测试环境（Node ≥ 22.13，非 npm 依赖） | DDL 测试用真实 SQLite；运行时不依赖数据库驱动 |

`packages/core` 运行时不依赖 Electron、Vue/Capacitor 等 UI 框架、数据库驱动；DDL 以 `.sql` 文件形式提供，不内置连接实现。`packages/core/src` 允许 `node:crypto` 作为唯一平台特例（仅经 `Sha256Fn` 注入点使用）；`tests/` 允许 `node:sqlite`；其它 `node:*` 模块禁止。
CSV 解析库 `papaparse` 仅在 `apps/desktop` 引入，不作为 `packages/core` 依赖；`packages/core/src/csv/` 只放纯 TS 的类型与校验函数（列结构常量、`field_map` 校验、错误报告结构），不引第三方 CSV 库。

### 3.2 桌面端（主工作台）

| 依赖 | 用途 | 引入阶段 |
|---|---|---|
| `electron` | 桌面壳（当前稳定版；内置 Node ≥ 22.13，Phase 2 启动时以 `process.versions.node` 实测为准，不写死版本号） | Phase 2 |
| `vue` + `typescript` | 渲染层（Vue 3） | Phase 2 |
| `vite` + `electron-vite` | 构建与开发服务器；默认三入口（main/preload/renderer），不自定义打包配置 | Phase 2 |
| `pinia` | 状态管理 | Phase 2 |
| `tailwindcss` + `naive-ui` | 样式与组件 | Phase 2 |
| `node:sqlite`（Node 内置，非 npm） | 运行时 SQLite 驱动（仅主进程；零原生编译）；回退：若内置 Node 低于 22.13 或打包异常，回退 `better-sqlite3` 并文档化预编译 / VS Build Tools 前置 | Phase 2 |
| `papaparse` | CSV 解析与导出（编码/分隔符） | Phase 4 |
| `fastify` | 局域网同步 HTTP 服务 | Phase 5 |
| `bonjour-service` | mDNS 局域网设备发现 | Phase 5 |
| `qrcode` | 配对二维码生成 | Phase 5 |

### 3.3 移动端（轻量客户端）

| 依赖 | 用途 | 引入阶段 |
|---|---|---|
| `@capacitor/core` + `@capacitor/cli` | 客户端运行时（Capacitor + Vue 3） | Phase 5 |
| `vue` + `typescript` + `vite` | 渲染层与构建 | Phase 5 |
| `pinia` | 客户端状态管理 | Phase 5 |
| `vue-router` | 页面路由（hash 模式，避免 Capacitor WebView 起始路径 404） | Phase 5 |
| `@capacitor-community/sqlite` | 本地 SQLite | Phase 5 |
| `@capacitor-mlkit/barcode-scanning` | 扫码配对（应用内二维码解码，仅 `QR_CODE` 格式） | Phase 5（5E 增补，见下「移动端能力边界」） |
| `@capacitor/camera` | 拍照取图（当前代码零引用，5E 遗留声明，是否移除待用户确认） | Phase 5 |
| `@capacitor/filesystem` | 离线包导入导出 | Phase 5 |
| `@capacitor/share` | 离线包导出后的系统分享 | Phase 5 |

移动端不引入 CSV 解析库、不做批量导出、不编辑模板与档案；数据契约全部来自 `packages/core`。移动端能力与插件一一对应：扫码用 `@capacitor-mlkit/barcode-scanning`，离线包读写用 `@capacitor/filesystem`，本地库用 `@capacitor-community/sqlite`，系统分享用 `@capacitor/share`。

**`@allegro/core/web` 子入口（5E 落地）**：移动端只允许从 `@allegro/core/web` 取用契约（`enums`/`types`/`schemas`/`validation`/`merge`/`labels`/`csv`/pack 读写），该入口不引用 `pack/checksum-node.ts`，因此打包不命中 `node:crypto`；sha256 必须显式注入——移动端在 `main.ts` 调 `setDefaultSha256(webSha256)`（`packages/core/src/pack/checksum-web.ts` 的纯 JS 实现），未注入时 `computeChecksum`/`sha256Hex` 直接抛错而非静默降级。边界由 `packages/core/tests/webEntry.test.ts` 静态遍历导入图守住。

**SQLite 访问层**：移动端把 `@capacitor-community/sqlite` 适配成与桌面 `DatabaseSync` 同形的异步子集（`execute`/`query`/`run`/`transaction`，见 `apps/mobile/src/db/sqlite.ts`），DDL 直接复用 `packages/core/src/db/schema.sql`（`user_version = 3`），不另立 schema；单测用 Node 内置 `node:sqlite` 实现同一契约。移动端本机身份存 `app_settings['sync.identity']`（`device_id` 形如 `dev_mobile_<8 hex>`），本机编辑写 `change_logs` 且 `source='mobile'`，合并桌面变更写 `source='remote'`。

**移动端能力边界（5E 明确，扫码部分已按用户确认增补）**：

- 扫码解码由 `@capacitor-mlkit/barcode-scanning@^9`（peer `@capacitor/core >=9.0.0`，与实装 9.2.1 匹配）承担，Android 侧 ML Kit 扫码模块**打包进 APK**（离线可用，不走 Google Play 动态下发）。`@capacitor-community/barcode-scanner` 的 peer 为 `^5.0.0`，与 Capacitor 9 不兼容，明确不采用。
- 落点在 `apps/mobile/src/sync/scanner.ts`：`ScannerPort`（`isNativePlatform`/`isSupported`/`ensurePermission`/`scanQrCode`）为插件适配端口，生产用 `pluginScannerPort`（惰性 `import()`，模块本身不静态依赖 Capacitor，故可在 vitest `node` 环境跑），测试注入假实现。`probeScanner` 决定配对页是否显示「扫一扫」；`scanPairCode` 识别成功后复用 `parsePairScan`，与「粘贴二维码内容」走完全相同的校验与 `pairWithDesktop` 链路。
- 失败原因六值：`NOT_NATIVE` / `UNSUPPORTED`（环境不支持，隐藏入口）、`PERMISSION_DENIED`、`NO_RESULT`、`PAYLOAD_INVALID`（非本应用二维码，文案沿用 `parsePairScan`）、`SCAN_FAILED`。插件 web 实现的 `scan()` 抛 `unimplemented`，故必须先过 `isNativePlatform()`；vite dev 浏览器与桌面端一律 `NOT_NATIVE`。
- 粘贴二维码内容与手输「`IP:端口` + 6 位配对码」两条入口保留为降级路径，不因扫码可用而移除。
- **仍存在的缺口（用户已确认本期不补）**：Capacitor WebView 不监听端口，移动端无可达地址，桌面「立即同步」无法主动连移动端；打通需给移动端加本地 HTTP 服务插件，超出依赖白名单，故维持「移动端推送 + 桌面手动拉」。此外 `apps/mobile` 尚无 `android/`、`ios/` 原生工程，需先 `npx cap add android` 才能落 ML Kit 打包配置并做真机扫码验证。

**测试栈**：移动端沿用桌面同一套 dev 依赖（`vitest` + `@vue/test-utils` + `jsdom` + `@vitejs/plugin-vue` + `vue-tsc`），不新增运行时依赖；SQLite 单测用 Node 内置 `node:sqlite` 实现 `MobileDb` 契约。

### 3.4 运行规格

| 项 | 规格 |
|---|---|
| 同步服务端口 | 默认 `9527` |
| 监听范围 | 仅局域网地址，不监听公网，不做端口穿透 |
| 协议 | HTTP（局域网直连）；配对后请求头 `x-peer-token` |
| 数据库位置 | `app.getPath('userData')/allegro.sqlite`；单文件 SQLite；`PRAGMA journal_mode = WAL`、`PRAGMA foreign_keys = ON` |
| DDL 测试数据库 | Node 内置 `node:sqlite`（Node ≥ 22.13，仅 dev，不作为 npm 依赖） |
| 运行时 SQLite 驱动 | `node:sqlite`，仅主进程；不引入 ORM，SQL 直接手写 |
| 预期警告 | `ExperimentalWarning: SQLite is an experimental feature`（Node 22/24 的 `node:sqlite` 特性；不影响功能） |
| 进程边界 | `node:sqlite`、文件系统等 Node 能力只在主进程；preload 用 `contextBridge` 暴露 `window.allegroAPI`，渲染进程只调用该 API，不得 `import` Node 模块 |
| 编码 | 所有文本 UTF-8；CSV 导入导出保证波兰语字符不乱码 |
| 渲染层 UI 偏好 | 列宽等纯展示偏好存渲染层 `localStorage`（如 `ui.productTable.columnWidths`），不入 SQLite、不写 `app_settings`、不走 IPC；丢失只影响观感，不影响数据 |
| 无网络 | 本地功能全部可用（导入、编辑、模板、导出、离线包） |
| 时间格式 | ISO 8601 UTC 字符串 |
| ID | `ulid`（规范形式由实现层统一） |

### 3.5 禁止项

- 禁止 Supabase、Firebase、任何云数据库、云函数、对象存储。
- 禁止 OAuth、账号体系、登录、云端用户、云同步。
- 禁止内置 AI 面板、AI API Key 管理、第三方 AI 网页嵌入、自动翻译、自动生图。
- 禁止 React 生态依赖：`react`、`react-dom`、`react-native`、`expo-*`、`shadcn/ui`、`zustand`；前端统一 Vue 3（桌面 Naive UI，移动 Capacitor）。
- 禁止引入本文未列出的第三方依赖；新增依赖须先说明理由并确认。
- 禁止在移动端实现 CSV 字段映射、批量合并导出、模板/档案编辑。

### 3.6 Phase 1 依赖白名单

Phase 1 只允许新增：

- 运行时：`zod`、`ulid`、`jszip`
- 开发/测试：`vitest`、`typescript`、`@types/node`（仅类型定义）、Node 内置 `node:sqlite`（Node ≥ 22.13，用于 DDL 测试，不作为 npm 依赖）

其他依赖须先说明理由并等待确认。

---

## 4. 枚举清单（Phase 1 定义）

唯一定义于 `packages/core/src/enums/`，两端只引用不重写。

| 枚举 | 取值 | 说明 |
|---|---|---|
| `ProductStatus` | `draft` \| `ready` \| `exported` \| `archived` | 状态机见 01 §5.2 |
| `OfferProductMode` | `single` \| `multi` | 创建默认 `single` |
| `Condition` | `new` \| `used` \| `refurbished` \| `damaged` | 默认 `new` |
| `PackageCondition` | `original` \| `damaged` \| `missing` | **暂定**，Phase 4 前对照 Allegro 模板复核；扩值需迁移 CHECK |
| `DescriptionLanguage` | `polski` | 暂定仅此值；扩值需迁移 CHECK |
| `CategoryParamValueType` | `string` \| `number` \| `enum` \| `multi_enum` \| `boolean` | 类目参数类型 |
| `TemplateFieldPolicy` | `prefill` \| `must_fill` \| `default_value` \| `prefix_auto` \| `profile_ref` \| `empty` | 模板字段策略（唯一命名，不使用 `TemplateFieldStrategy`） |
| `TemplateType` | `manufacturer` \| `category` \| `global` | 模板类型，决定应用顺序；**UI 只暴露 `global`/`category` 两档**，`manufacturer` 旧值读取时按 `global` 处理，枚举与 CHECK 不变、不迁移 |
| `CounterScope` | `template` \| `manufacturer` \| `global` | 自动编号作用域；当前只启用 `template`（有模板）与 `global`（无模板），`manufacturer` 保留未启用，需要时再扩展判定 |
| `ChangeEntityType` | `product` \| `asset` \| `manufacturer_profile` \| `responsible_person_profile` \| `safety_info_template` \| `product_template` | 变更/冲突实体 |
| `ChangeAction` | `create` \| `update` \| `delete` | 变更动作；软删除用 `delete` |
| `ChangeSource` | `desktop` \| `mobile` \| `import` \| `pack` \| `remote` | 变更来源；`remote` 为同步合并拉回的本机日志，不推送 |
| `ConflictStatus` | `unresolved` \| `resolved` | 冲突状态 |
| `ConflictResolution` | `keep_local` \| `keep_remote` \| `manual` | 冲突解决方式 |
| `SyncRunStatus` | `idle` \| `running` \| `blocked_by_conflict` \| `success` \| `failed` | 同步状态 |
| `ExportJobStatus` | `queued` \| `running` \| `succeeded` \| `failed` \| `cancelled` | 导出任务状态 |
| `PackExportType` | `full` \| `changes` | 离线包类型 |

> 字段值格式约定：`products.safety_info` 允许两种形态——① GPSR 结构化 JSON `{"kind":"gpsr","responsible_person":{"name","address","email","phone"},"declarations":{...}}`（桌面端表单写入）；② 旧纯文本。读取时 JSON 且 `kind='gpsr'` 视为结构化，其余按纯文本；两种形态都不影响 `safety_info_confirmed`（只由 `confirmSafetyInfo` 置 true）。渲染层解析/序列化逻辑在 `apps/desktop/src/util/gpsr.ts`，不写入 core 契约。

**常量**

```ts
SYSTEM_FIELDS = [
  'product_id','created_at','updated_at',
  'sygnatura_manual_override','safety_info_confirmed',
  'manufacturer_snapshot','responsible_person_snapshot',
  'deleted_at'
]

// 模板不得设置：系统字段 + product_status
TEMPLATE_FORBIDDEN_FIELDS = [...SYSTEM_FIELDS, 'product_status']

// 模板 defaults 额外禁止
TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS = [
  ...TEMPLATE_FORBIDDEN_FIELDS,
  'price','gtin','sygnatura',
  'manufacturer_profile_id','responsible_person_profile_id','safety_info'
]

// defaults 额外允许的非商品字段键
TEMPLATE_DEFAULTS_ALLOWED_EXTRA = ['sygnatura_prefix','sygnatura_digits']

MUST_FILL_FIELDS = ['price','gtin']        // 只允许 must_fill / empty 策略
DEFAULT_SYGNATURA_PREFIX = ''
DEFAULT_SYGNATURA_DIGITS = 6
GTIN_ALLOWED_LENGTHS = [8, 12, 13, 14]

// 字段级白名单：这些字段只能用指定策略
FIELD_POLICY_FIELD_RESTRICTIONS = {
  sygnatura: ['prefix_auto','empty'],
  price: ['must_fill','empty'],
  gtin: ['must_fill','empty'],
  safety_info: ['prefill','empty'],
}

// 策略级白名单：这些策略只能用于指定字段
FIELD_POLICY_STRATEGY_RESTRICTIONS = {
  prefix_auto: ['sygnatura'],
  profile_ref: ['manufacturer_profile_id','responsible_person_profile_id'],
  default_value: ['description','name','brand','condition','manufacturer_code','package_condition','stock','description_language'],
}

// 双白名单判定：键命中字段级 → 值必须在其内；值命中策略级 → 键必须在其内；
// 两者都不命中 → 允许；命中任一且不满足 → TEMPLATE_POLICY_NOT_ALLOWED
// safety_info_confirmed、deleted_at 属 TEMPLATE_FORBIDDEN_FIELDS，不参与双白名单
```

**允许字段三层校验规则**

1. `defaults`：键允许为商品字段字典 ∪ `TEMPLATE_DEFAULTS_ALLOWED_EXTRA`；键属于 `TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS` → `TEMPLATE_FORBIDDEN_DEFAULT`；未知键 → `TEMPLATE_UNKNOWN_FIELD`。
2. `field_policies`：键必须是商品字段字典；键属于 `TEMPLATE_FORBIDDEN_FIELDS` → `TEMPLATE_FORBIDDEN_FIELD`；值必须同时满足字段级白名单 `FIELD_POLICY_FIELD_RESTRICTIONS` 与策略级白名单 `FIELD_POLICY_STRATEGY_RESTRICTIONS`，违反 → `TEMPLATE_POLICY_NOT_ALLOWED`。
3. `category_defaults`：顶层键是 `category_id`；值是该类目的参数键值；校验时按 `category_id` 取 `category_param_defs` 再校验参数键与值；未知 `category_id` 或参数键 → `CATEGORY_PARAM_UNKNOWN`。

**保留字段名**

- `__entity__`：实体级保留字段名，用于实体级冲突（双创建、一方删除且另一方修改非 `deleted_at` 字段）以及实体级 `create` 日志；不得用于普通字段变更。
- `defaults.sygnatura_prefix`：模板默认值中的前缀键，不属于商品字段。


## 5. 数据模型与 SQLite DDL（Phase 1）

约定：时间 `TEXT`（ISO 8601 UTC）；布尔 `INTEGER 0/1` + `CHECK`；JSON `TEXT` + `json_valid()`；`updated_at` 由应用层维护。
落盘：`packages/core/src/db/schema.sql`、`packages/core/src/db/migrations/0001_init.sql`、`packages/core/src/db/migrations/0002_listing_settings.sql`、`packages/core/src/db/migrations/0003_products_category_nullable.sql`。

迁移规则：`user_version=0` 跑完整 `schema.sql` 并直接置为最新；`0 < user_version < 最新` 按 `MIGRATIONS` 逐条执行增量 SQL（`0002` 为 `ALTER TABLE products ADD COLUMN listing_settings TEXT`；`0003` 重建 `products` 表把 `category_id` 改为可空——建新表 → 复制数据 → 删旧表 → 改名 → 重建索引，迁移期间在事务外关闭外键、提交前 `PRAGMA foreign_key_check` 自检）；整个过程包在单事务内，失败回滚且不改版本号；`user_version` 已是最新则跳过。当前 `SCHEMA_VERSION = 3`。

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
  category_id                   TEXT,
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
  price_minor                   INTEGER,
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
  deleted_at                    TEXT,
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
CREATE INDEX idx_products_deleted  ON products (deleted_at);

CREATE TABLE assets (
  asset_id           TEXT PRIMARY KEY,
  product_id         TEXT NOT NULL REFERENCES products (product_id) ON DELETE CASCADE,
  file_path          TEXT,
  url                TEXT,
  checksum           TEXT,
  size               INTEGER CHECK (size IS NULL OR size >= 0),
  sort_order         INTEGER NOT NULL CHECK (sort_order >= 0),
  is_thumbnail       INTEGER NOT NULL DEFAULT 0 CHECK (is_thumbnail IN (0,1)),
  is_ai_generated    INTEGER NOT NULL DEFAULT 0 CHECK (is_ai_generated IN (0,1)),
  needs_ai_watermark INTEGER NOT NULL DEFAULT 0 CHECK (needs_ai_watermark IN (0,1)),
  deleted_at         TEXT,
  created_at         TEXT NOT NULL,
  UNIQUE (product_id, sort_order),
  CHECK (file_path IS NOT NULL OR url IS NOT NULL)
);
CREATE UNIQUE INDEX ux_assets_single_thumbnail
  ON assets (product_id) WHERE is_thumbnail = 1 AND deleted_at IS NULL;
CREATE INDEX idx_assets_product ON assets (product_id, sort_order);
CREATE INDEX idx_assets_deleted ON assets (deleted_at);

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
    (scope = 'template' AND template_id <> '' AND scope_ref_id = template_id) OR
    (scope = 'manufacturer' AND scope_ref_id <> '')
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
  source      TEXT NOT NULL CHECK (source IN ('desktop','mobile','import','pack','remote')),
  changed_at  TEXT NOT NULL
);
CREATE INDEX idx_change_logs_entity ON change_logs (entity_type, entity_id, seq);
CREATE INDEX idx_change_logs_seq    ON change_logs (seq);

-- 字段级共识快照：每个 peer 的 base
CREATE TABLE entity_field_snapshots (
  entity_type    TEXT NOT NULL CHECK (entity_type IN (
                   'product','asset','manufacturer_profile',
                   'responsible_person_profile','safety_info_template','product_template')),
  entity_id      TEXT NOT NULL,
  field          TEXT NOT NULL,
  peer_device_id TEXT NOT NULL,
  base_value     TEXT,
  updated_at     TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id, field, peer_device_id)
);
CREATE INDEX idx_entity_field_snapshots_entity
  ON entity_field_snapshots (entity_type, entity_id);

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

**约束边界**：DDL 只保证主键/外键、枚举 CHECK、`sygnatura` 唯一、系统字段非空、JSON 合法性、缩略图唯一（仅未删除行）、资产来源非空、计数器作用域一致；业务必填在 `validation/` 按 `draft`/`ready`/`export` 三阶段强制；已删除商品/资产由查询层过滤。

**建表顺序**：`sync_state` 必须先于 `change_log_peer_state` 创建（外键依赖）；`entity_field_snapshots` 无外键依赖，放在 `change_logs` 之后即可。

**软删除与唯一约束**：

- `products.sygnatura` 仍全局唯一；已删除商品的 `sygnatura` 不自动释放，恢复时沿用原值。
- `assets` 的 `UNIQUE(product_id, sort_order)` 仍约束所有行；删除不重排、不复用 `sort_order`；新增取 `COALESCE(MAX(sort_order), -1) + 1`（统计含已删除行）；用户调整顺序按 §6.9 的临时负数方案执行。
- 缩略图唯一索引 `ux_assets_single_thumbnail` 仅约束 `deleted_at IS NULL` 的行，已删除缩略图不占用唯一名额。
---

## 6. 关键表字段说明（Phase 1）
> 未列出的表以 §5 DDL 为准。

### 6.1 `products`

| 字段 | 可空 | 默认 | 说明 |
|---|---|---|---|
| `product_id` / `created_at` / `updated_at` | 否 | — | 系统字段（`ulid` 生成） |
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
| `manufacturer_profile_id` / `responsible_person_profile_id` | 是 | NULL | ready 前必须存在 |
| `manufacturer_snapshot` / `responsible_person_snapshot` | 是 | NULL | 系统字段，入参不得携带 |
| `category_params` | 否 | `{}` | 可省略；`multi_enum` 为数组 |
| `product_status` | 否 | `draft` | 系统字段 |
| `deleted_at` | 是 | NULL | 软删除时间；非空不进入导出与默认列表；模板不得设置 |

**金额换算**：`price_minor = Math.round(price * 100)`；`price = price_minor / 100`；测试断言用整数。

### 6.2 `product_templates`

| 字段 | 说明 |
|---|---|
| `template_type` | `manufacturer` / `category` / `global`，应用权重 3/2/1 |
| `priority` | 同 `template_type` 内越大越优先 |
| `match_rules` | `category_ids` / `brand` / `sygnatura_prefixes` / `name_keywords` |
| `defaults` | 唯一默认值来源；可含 `sygnatura_prefix`（字符串）与 `sygnatura_digits`（正整数 1–10，默认 6，非法报 `TEMPLATE_DEFAULTS_INVALID`）；键不得属 `TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS` |
| `category_defaults` | `{ [category_id]: CategoryParams }` |
| `field_policies` | `{ [field]: TemplateFieldPolicy }`，值仅为策略字符串；键不得属 `TEMPLATE_FORBIDDEN_FIELDS` |
| `manufacturer_profile_id` / `responsible_person_profile_id` | 档案引用；`profile_ref` 统一用此处 |
| `safety_info_template_id` | 安全信息模板引用 |
| `version` | 每次保存 +1 |

**允许字段**：按 §4「允许字段三层校验规则」执行：
- `defaults`：键允许为商品字段字典 ∪ `{ sygnatura_prefix, sygnatura_digits }`；不得属 `TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS`；
- `field_policies`：键必须是商品字段字典；不得属 `TEMPLATE_FORBIDDEN_FIELDS`；值需同时满足字段级与策略级双白名单；
- `category_defaults`：顶层键是 `category_id`，值为该类目参数键值。
未知键 → `TEMPLATE_UNKNOWN_FIELD`。

**逐字段/逐策略双白名单**：

| 白名单 | 内容 | 判据 |
|---|---|---|
| 字段级 | `price` / `gtin` → `must_fill` / `empty`；`sygnatura` → `prefix_auto` / `empty`；`safety_info` → `prefill` / `empty` | 键命中字段级时，值必须在其内 |
| 策略级 | `prefix_auto` → 仅 `sygnatura`；`profile_ref` → 仅 `manufacturer_profile_id` / `responsible_person_profile_id`；`default_value` → 仅 `description` / `name` / `brand` / `condition` / `manufacturer_code` / `package_condition` / `stock` / `description_language` | 值命中策略级时，键必须在其内 |

两者都不命中 → 允许（如 `description: prefill`）；命中任一且不满足 → `TEMPLATE_POLICY_NOT_ALLOWED`（如 `name: prefix_auto`、`stock: prefix_auto`）。`safety_info_confirmed`、`deleted_at` 属于 `TEMPLATE_FORBIDDEN_FIELDS`，直接报 `TEMPLATE_FORBIDDEN_FIELD`，不参与双白名单；`safety_info='prefill'` 的来源为 `safety_info_template_id`。

**档案引用**：`field_policies` 出现 `profile_ref` 时至少需要一个非空档案引用；两个档案引用均为空、或所引用的 id 不存在报 `TEMPLATE_PROFILE_REF_INVALID`。`safety_info='prefill'` 时 `safety_info_template_id` 必须非空且存在，否则同码。

**应用顺序**：`manufacturer(3) > category(2) > global(1)`；同权重按 `priority` 降序、`created_at` 升序。

**取值来源**：默认值一律取 `defaults[field]`；`field_policies` 只表达“用不用默认值/如何处理”；`price`/`gtin` 任何策略都不得填充。

### 6.3 `change_logs`

`seq`（全局自增，增量基准）、`change_id`（幂等）、`device_id`、`entity_type`（6 类）、`entity_id`、`field`、`action`、`old_value`、`new_value`、`source`、`changed_at`；**无 `synced`**。

### 6.4 `change_log_peer_state`

`(change_id, peer_device_id)` 主键；`synced` 0/1；`updated_at`；随 `change_logs` / `sync_state` 级联删除。

### 6.5 `conflict_logs`

`field`、三方值、`local_changed_at`/`remote_changed_at`、双方设备与 seq、`status`/`resolution`/`resolved_value`/`resolved_at`；唯一性用部分唯一索引 `ux_conflict_unresolved`（仅 `unresolved`），历史冲突保留。

### 6.6 `code_counters`

`template_id`（无模板 `''`）、`scope`（`template` / `manufacturer` / `global`）、`scope_ref_id`、`prefix`、`current_seq`、`digits`（默认 6）；主键 `(template_id, scope, scope_ref_id, prefix)`。新建行 `digits` 取模板 `defaults.sygnatura_digits`（未配置 6）；已有行以行内 `digits` 为准并忽略入参（读写层以 `current_seq > 0` 判定已有行）；模板修改不回写。

### 6.7 `sync_state`

`peer_device_id` 主键、`peer_name`、`peer_token`、`last_sent_seq`、`last_received_seq`、`last_sync_at`、`sync_status`；本机身份存 `app_settings`。

### 6.8 `export_jobs`

`template_id` + `template_version`、`selected_count`、`warnings_count`、5 值状态、`validation_snapshot`、`created_at`/`finished_at`（`succeeded` 必填）。

### 6.9 `assets`

`file_path`/`url` 至少一个非空；`checksum`（sha256 hex，可空）、`size`（字节，可空）；`sort_order`、`is_thumbnail`、`is_ai_generated`、`needs_ai_watermark`、`deleted_at`、`created_at`。
单张大小上限 `MAX_ASSET_BYTES = 20MB`：本地添加超限报 `ASSET_TOO_LARGE`，同步接收超限报 `413 PAYLOAD_TOO_LARGE`，两处引用同一常量（见 §8.5）。
约束：`UNIQUE(product_id, sort_order)` 仍约束所有行；缩略图唯一索引 `ux_assets_single_thumbnail` 仅约束 `deleted_at IS NULL` 的行；已删除资产不计入 16 张上限与导出；`PackAssetEntry` 由本表映射，`checksum`/`size` 直接取列值，不带 `file_path`/`deleted_at`。新增资产 `sort_order = COALESCE(MAX(sort_order), -1) + 1`，统计所有行（含已删除）；删除不重排。调整顺序：在同一事务内先把该商品**所有行（含已删除）**的 `sort_order` 整体加偏移 `+1000000`，再把未删除行按目标顺序写回 `0..n-1`，已删除行保持偏移后的值；因 DDL `CHECK (sort_order >= 0)`，不得使用负数中转。

### 6.10 `entity_field_snapshots`

主键 `(entity_type, entity_id, field, peer_device_id)`；`base_value` 为上次双方一致时的字段值（JSON 文本）；`updated_at` 应用层维护。同步合并完成后写入；首次无快照时 base 视为对端未修改，走单边合并。

### 6.11 `products.deleted_at` 与软删除

`deleted_at TEXT`，默认 NULL；非空表示软删除。软删除写 `change_logs(field='deleted_at', action='delete')`；恢复清空 `deleted_at` 写 `action='update'`。已删除商品不进入导出与默认列表，不改变 `product_status`。
---

## 7. `.allegro-pack` 容器与 manifest 契约（Phase 1）

```text
allegro-pack.zip
├── manifest.json
├── data/
│   ├── products.json
│   ├── assets.json
│   ├── manufacturer_profiles.json
│   ├── responsible_person_profiles.json
│   ├── safety_info_templates.json
│   ├── product_templates.json
│   ├── category_param_defs.json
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
| `record_count` | number | products + assets + manufacturer_profiles + responsible_person_profiles + safety_info_templates + product_templates + category_param_defs 的记录数之和；`base_snapshots` 不计入 |
| `includes_assets` | boolean | 是否含图片二进制 |
| `created_at` / `device_id` / `app_version` | string | 生成信息 |
| `checksum_algorithm` | `"sha256"` | 摘要算法 |
| `checksum` | string | 规范化摘要 hex |

**资产元数据（`PackAssetEntry`）**：

```ts
interface PackAssetEntry {
  asset_id: string
  product_id: string
  url: string | null
  checksum: string | null     // sha256 hex；无二进制时可为 null
  size: number | null
  sort_order: number
  is_thumbnail: boolean
  is_ai_generated: boolean
  needs_ai_watermark: boolean
}
```

**不包含 `file_path`**：本地路径由导入端决定；`includes_assets=false` 时仅同步元数据，导入端只用 `asset_id` / `url` / `checksum` / `size`。

**离线包资产只收本地文件**：进包资产集合 = `assets.file_path` 非空且未删除的行；纯 URL 资产（`file_path IS NULL`）两种模式都**不进包**（离线包要能离线使用），导出结果与 `export_jobs.validation_snapshot.skipped_url_assets` 记录跳过数量；商品本身照常进包，不因无本地图片而失败。

**payload**：实体数组（products / assets / profiles / safety_info_templates / product_templates / category_param_defs）+ 可选 `base_snapshots`（Phase 5 再定结构，Phase 1 不校验）。
**资产映射**：`PackAssetEntry` 由 `assets` 表映射；`checksum`/`size` 直接取列值；不含 `file_path`、`deleted_at`；`deleted_at IS NOT NULL` 或 `file_path IS NULL` 的资产不进入 pack。
**不含 `change_logs`**：包内不携带历史日志；导入产生的实体变化写新日志（`source='pack'`）。
**checksum**：规范化 JSON（键排序 + UTF-8）逐文件摘要 + `assets/` 按路径排序摘要，合并为 SHA-256；`includes_assets=false` 时不含资产二进制。

```ts
export type Sha256Fn = (bytes: Uint8Array) => string

computeChecksum(input: {
  data: Uint8Array
  assets: Array<{ path: string; bytes: Uint8Array }>
  hashFn?: Sha256Fn          // 默认 node:crypto sha256 hex
}): string
verifyChecksum(manifest: AllegroPackManifest, computed: string): boolean
writeAllegroPack(input: {
  payload: AllegroPackPayload
  export_type: PackExportType
  base_last_seq: number
  includes_assets: boolean
  device_id: string
  app_version: string
  assets?: Array<{ path: string; bytes: Uint8Array }>   // includes_assets=true 时必填
  hashFn?: Sha256Fn
}): Promise<Uint8Array>
readAllegroPack(bytes: Uint8Array, options?: { hashFn?: Sha256Fn }): Promise<{ manifest; payload; checksum_ok: boolean; assets: Array<{ path: string; bytes: Uint8Array }> }>
inspectAllegroPack(bytes: Uint8Array): Promise<AllegroPackManifest>
```

- `includes_assets=true` 且 `assets` 缺失，或路径集合（去扩展名）与 `payload.assets` 的 `asset_id` 不匹配 → 抛 `PackContractError`。
- `verifyChecksum` 不依赖 `node:crypto`；`packages/core` 运行时唯一允许的 Node 内置模块是 `node:crypto`，且仅经 `Sha256Fn` 注入点使用；Phase 5 移动端注入纯 JS sha256，接口与同步签名不变。
- `readAllegroPack` 的 `assets` 为 5F 增补：读包时本就为算校验和收集了 `assets/` 下的二进制，直接回传给导入侧落盘，`path` 已去掉 `assets/` 前缀（形如 `<asset_id>.<ext>`）。

### 7.1 离线包导入契约（Phase 5 / 5F）

导入分两步且**预览只读**：`previewPackImport` 不写库不落文件，`applyPackImport` 先落资产二进制再在单个事务里写库（事务失败只留下无引用的孤儿文件，不会出现「库里有 `file_path`、磁盘上没文件」）。落点在 `apps/desktop/electron/services/packImportService.ts`，IPC 为 `dialog:openPack` / `packs:previewImport` / `packs:import`，页面 `/pack-import`。

**四道校验门**（任一不过则预览给错误、`applyPackImport` 抛 `PACK_IMPORT_BLOCKED`）：

| 错误码 | 触发条件 |
|---|---|
| `PACK_FILE_MISSING` / `PACK_STRUCTURE_INVALID` | 文件不存在；不是 ZIP；缺 `manifest.json`/`payload.json`；`format` 不是 `allegro-pack` |
| `PACK_VERSION_UNSUPPORTED` | `pack_version` 非整数或大于当前 `PACK_VERSION`（`PackVersionError`） |
| `PACK_CHECKSUM_MISMATCH` | `checksum_ok=false`（篡改或损坏） |
| `PACK_PAYLOAD_INVALID` | payload 含 `change_logs`；`includes_assets=true` 时二进制与 `payload.assets` 不一一对应（`PackContractError`） |
| `PACK_EXPORT_TYPE_UNSUPPORTED` | `export_type='changes'`：增量包的 `base_last_seq` 语义未定，本期只导入 `full` |

**合并口径**（与同步共用 core `sync/field-specs.ts` 的白名单与 `sameMergeValue`，但 pack 不带基线快照）：

- 包内是**领域值**（`price` 为 PLN、JSON 列为对象、布尔为 boolean），不经同步那套 `price_minor` 解码；写 `change_logs` 时 `price` 仍转 `price_minor` 整数。
- 以本地当前值为基线：字段值相同 → `skip`（`与本地一致，无需变更`）；不同且本地在 `manifest.created_at` **之后**没有该字段的 `change_logs`（同 `device_id`）→ 直接采纳，写 `update` 日志；不同且本地此后改过同一字段 → 判**字段级冲突**，不覆盖本地值，写 `conflict_logs`（`base_value=null`，`remote_device_id=manifest.device_id`，`remote_seq=null`）并按同步口径阻塞。
- 本地不存在该 `product_id` → `create`：按 `insertEntityFromCreate` 建最小行后逐字段落值，写一条 `__entity__` 的 `create` 日志 + 各字段日志，`source` 一律 `pack`。
- 不写 `entity_field_snapshots`：快照是按 peer 划分的同步基线，离线包没有 peer；导入产生的 `change_logs(source='pack')` 会在下次同步时正常推给对端。
- 包内 `product_templates` 与 `category_param_defs` **不导入**，仅给 warning；档案（`manufacturer_profiles`/`responsible_person_profiles`/`safety_info_templates`）按 id **缺失即补、已存在不覆盖**，以满足商品的 FK 引用。

**跳过原因**（`PACK_SKIP_REASONS`，文案直接进 `PackImportRow.reason`）：`INVALID_RECORD`（缺 `product_id`/`sygnatura` 或 `asset_id`/`product_id`）、`PACK_DELETED`（包内已标记删除）、`LOCAL_DELETED`（本地软删除）、`DUPLICATE_SYGNATURA`（`EXTERNAL_ID` 撞上本地另一 `product_id`）、`UNCHANGED`、`ASSET_NO_SOURCE`、`ASSET_SORT_TAKEN`、`ASSET_PRODUCT_MISSING`。

**资产口径**：`includes_assets=false` 时只用 `asset_id`/`url`/`checksum`/`size` 与排序、AI 标记，**不读也不改本地 `file_path`**；本地不存在且包内无二进制、`url` 又为空的图片无法建条（`assets` 的 `CHECK (file_path IS NOT NULL OR url IS NOT NULL)`），落 `ASSET_NO_SOURCE` 跳过并给 warning。带二进制时按本机布局 `assets/<product_id>/<asset_id>.<ext>` 落盘并回写 `file_path`（该列不在同步白名单内，各机路径不同）；仅当本机路径不同或文件缺失时才判定需要重写，避免同库往返被误判成更新。`is_thumbnail=1` 时先把同商品其它未删除图片降级并记 `source='pack'` 日志，以满足 `ux_assets_single_thumbnail`。

### 7.2 判定逻辑下沉 core 与移动端离线包（Phase 5 / 5G）

**规划层抽成纯函数**：5F 的四道校验门、逐条 `create`/`update`/`conflict`/`skip` 判定与跳过原因全部移到 `packages/core/src/pack/pack-import-plan.ts` 的 `planPackImport()`——不触库、不触文件系统、不改入参，同输入必得同 plan。桌面 `packImportService.ts` 与移动端 `src/sync/packImport.ts` 各自只负责「读包 → 采集本地状态视图（`PackImportLocalView`）→ 调 planner → 按 plan 落库」，判定口径因此不可能再分叉。

- 本地状态视图由各端的采集器产出：桌面 `collectLocalView()`（同步 `DatabaseSync`）、移动端 `collectPackLocalView()`（异步 `MobileDb`）。两者都一次性把整行解码成领域值，避免逐字段重查库。
- 校验门已通过却拿不到 `local` 时 planner **显式抛错**，不静默降级（与 `resolveSha256` 同风格）。
- 同步白名单同步下沉到 `packages/core/src/sync/field-specs.ts`（`SYNC_FIELD_SPECS` + 值编解码），此前桌面 `entitySync.ts` 与移动端 `src/sync/entities.ts` 各存一份逐字节相同的副本，现只保留各自的 DB 适配层。包内值的归一（`packFieldValue`）改为按白名单的 `kind` 派生，不再另维护 `JSON_FIELDS`/`PROFILE_BOOL_FIELDS`/`INT_FIELDS` 三张易漂移的字段名表。

**`persists_asset_files`**：planner 用它区分「本机是否落盘图片二进制」。桌面为 `true`（按 `assets/<product_id>/<asset_id>.<ext>` 落盘并回写 `file_path`）；移动端为 `false`——Capacitor 侧只持有元数据，包内即使带二进制也只按元数据导入：`file_path` 恒写 NULL、`written_asset_files` 恒为 0、`ASSET_NO_SOURCE` 跳过无 URL 的纯文件图片，并追加一条「本机不落盘图片二进制，包内 N 张图片仅按元数据导入」警告。这样导入后不会出现「库里有 `file_path`、磁盘上没文件」的悬空引用。

**`PackFilePort`**（`apps/mobile/src/sync/packFilePort.ts`）：移动端离线包的文件 I/O 端口，`listPackFiles` / `readBytes` / `writePack` / `share`。生产实现 `pluginPackFilePort` 用惰性 `import()` 调 `@capacitor/filesystem`（`Directory.Cache`）与 `@capacitor/share`，测试注入 fake port，因此 Capacitor 不会进 node 环境的测试。与 `ScannerPort`（5E）同一个模式。移动端**没有** `fileExists`：不落盘二进制，planner 也就永远不读 `file_exists`。

**移动端导出**（`src/sync/packExport.ts`）：范围为未删除且状态 `ready`/`exported` 的商品，走与桌面同一个 `validateForExport`，产出 `export_type='full'`、`includes_assets=false` 的元数据包，写进缓存目录后交系统分享。导出门有一处**有意偏差**：

- 省略 `profileExists`。档案是引用数据、不随同步下发（§3.3 移动端不编辑档案），移动端档案表恒为空，做这道检查只会把每个商品都判成 `PROFILE_MISSING`。档案引用有效性的权威判定留在桌面（CSV 导出 / 桌面离线包导出）。`ExportValidationContext` 里 `profileExists` 本就是可选，无需改 core 类型。
- `defsByCategory` 传空表（`category_param_defs` 同样不下发），此时 `validateProduct` 会跳过整段类目参数校验。为避免「口径变了却静默放行」，`buildMobileExportContext` 在表里真有行时**直接抛错**而不是按空表继续。
- `product_templates` 与 `category_param_defs` 在 payload 里恒为 `[]`（从不下发到移动端）。

**`safety_info_confirmed` 进同步白名单**：00 硬约束 9 禁止的是「创建/更新入参」与「模板」把这个字段置位，不禁止同步与离线包搬运——它记录的是**对端**人工确认动作的结果。此前它不在 `SYNC_FIELD_SPECS` 里，而移动端又没有「安全信息人工确认」动作（§3.3），于是导出硬门 `SAFETY_NOT_CONFIRMED`（§11.3 阶段校验矩阵里 `ready`/`exported` 阶段均标 `error`）在移动端永远过不去、导出恒为空。补进白名单后真值随同步下发，移动端才能如实判定。

**跨端 round-trip**：移动端导出的包能被桌面 5F 直接导入——桌面补建缺失档案用的列（`profile_id, name, address_line, postal_city, country, email, phone`）与移动端导出的档案列一一对应，缺列走 `?? ''` 兜底。

---

## 8. 局域网同步 API 契约（Phase 5 实现，Phase 1 定义）

- Fastify，默认端口 `9527`，仅监听局域网；配对后请求头 `x-peer-token`。
- 端口占用时自动顺延（`9528` 起逐个尝试，上限 20 次），配对页显示实际端口，二维码中的端口必须与实际监听端口一致。
- 请求超时 10 秒；失败不自动重试。同步页以手动触发为主，另提供「进入页面自动拉一次」开关，默认关闭。
- 错误体：`{ "error": { "code": string, "message": string, "details"?: unknown } }`
- 错误码：`TOKEN_INVALID`（不存在/已撤销）、`TOKEN_EXPIRED`、`TOKEN_USED`、`VERSION_UNSUPPORTED`、`CHECKSUM_MISMATCH`、`SYNC_BLOCKED_BY_CONFLICT`、`ASSET_NOT_FOUND`、`PAYLOAD_TOO_LARGE`（不使用 `CONFLICT_UNRESOLVED`）。
- 冲突期间：接收端照常接收变更并返回 `200` + `sync_status="blocked_by_conflict"`；`409 SYNC_BLOCKED_BY_CONFLICT` 只用于「想标记 `success` 但存在未解决冲突」的路径。
- 资产端点（`GET/POST /sync/assets/:assetId`）在 5C 前返回 `501` + `{ "error": { "code": "NOT_IMPLEMENTED" } }`，5C 实现后移除该占位。
- 配对二维码内容：`allegro-sync://<ip>:<port>?token=<one_time_token>&device=<desktop_id>`；移动端扫码后调用 `POST /pair`。

### 8.1 `POST /pair`

```http
POST /pair
Content-Type: application/json

{
  "token": "<one_time_token>",
  "device_id": "dev_mobile_01",
  "device_name": "My Phone",
  "peer_endpoint": { "ip": "192.168.1.50", "port": 9600 }
}
```

`peer_endpoint` 可选：只有对端自建了可访问的 HTTP 服务时才传（Capacitor WebView 客户端本身不监听端口，通常为 `null`）。桌面收到后写入自己的 `app_settings['sync.peer_endpoints'][device_id]`，「立即同步」才能主动连对端；缺省则桌面只记录 `sync_state`，桌面 → 移动的推送由移动端发起同步完成（见 §8.6）。

```json
// 200
{
  "peer_token": "long_random_token",
  "desktop_device_id": "dev_desktop_01",
  "desktop_name": "My PC"
}
```

配对成功后移动端保存 `peer_token` 与 `desktop_device_id`；后续请求头：

```http
x-peer-token: <peer_token>
```

### 8.2 `GET /sync/manifest?since_seq=<number>`

```json
{
  "device_id": "dev_desktop_01",
  "latest_seq": 1024,
  "unresolved_conflict_count": 0,
  "changes": [
    {
      "change_id": "chg_0001",
      "seq": 1020,
      "device_id": "dev_desktop_01",
      "entity_type": "product",
      "entity_id": "prd_0001",
      "field": "price",
      "action": "update",
      "old_value": 1999,
      "new_value": 2150,
      "source": "desktop",
      "changed_at": "2026-12-25T08:00:00.000Z"
    }
  ],
  "assets": [
    {
      "asset_id": "ast_0001",
      "product_id": "prd_0001",
      "url": null,
      "checksum": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      "size": 245123,
      "sort_order": 0,
      "is_thumbnail": true,
      "is_ai_generated": false,
      "needs_ai_watermark": false,
      "deleted_at": null
    }
  ]
}
```

- `changes` 项不含 `synced`：推送状态按对端记录在 `change_log_peer_state`，水位在 `sync_state.last_sent_seq` / `last_received_seq`。
- `changes` 中的 `field='deleted_at'` 表示软删除；`field='__entity__'` 且 `action='create'` 表示新建商品的实体级日志（`old_value=null`、`new_value={ sygnatura }`）；`field='__entity__'` 且 `action='update'` 表示实体级冲突。
- `changes` 列表排除 `source='remote'` 的日志，避免对端拉取回声；接收端对 `field='__entity__'` 且 `action='create'` 走新建合并（不建冲突），对 `field='__entity__'` 且 `action='update'` 走实体级冲突。
- `last_sent_seq` 属本机 seq 空间；`last_received_seq` 属对端 seq 空间；不跨空间比较。
- 同步 manifest 的 `assets` 必须含 `sort_order`/`is_thumbnail`/`is_ai_generated`/`needs_ai_watermark`/`deleted_at`，移动端才能还原排序与 AI 标记。
> 说明：`change_logs.field='price'` 时，`old_value` / `new_value` 一律为 `price_minor` 整数（格罗希），不是 PLN 浮点；领域 PLN 值只在 UI/读写层转换。其他字段仍按各自类型序列化为 JSON。
> 说明：`checksum` 一律为裸 sha256 hex（64 位，无 `sha256:` 前缀）；资产列、`PackAssetEntry`、manifest 示例、请求体、响应体与 `x-checksum` 头格式一致。

### 8.3 `POST /sync/changes`

```json
// 请求
{
  "device_id": "dev_mobile_01",
  "base_last_seq": 1010,
  "changes": []
}
```

```json
// 200
{
  "accepted": 12,
  "applied": [
    { "entity_type": "product", "entity_id": "prd_0001", "field": "stock", "from": "remote" }
  ],
  "conflicts": [],
  "latest_seq": 1030,
  "sync_status": "blocked_by_conflict"
}
```

- 同字段双方修改且值不同 → 写 `conflict_logs`（`unresolved`），`sync_status="blocked_by_conflict"`。
- 接收端合并的本地侧取当前实体值（`price` 在 PLN 领域值比较，等价于 `price_minor` 整数），远端侧取请求中的 `new_value`；`price` 的 `new_value` 是 `price_minor` 整数，接收端先除以 100 再比较与落库。
- 首次无快照（`entity_field_snapshots` 无行）时 base 视为“对端未修改”，走远端单边合并，不建冲突；合并成功后写快照。
- 本机已是最新（合并结果为本机值）时不重复写实体与日志，只把快照推进到本机值。
- `manifest.assets` 返回全部资产行（含 `deleted_at` 非空与纯 URL 资产），二进制按需在 5C 拉取；`includes_assets` 概念只属于离线包。
- 客户端 `runSync` 顺序：拉对端 manifest → 本地合并 → 推送本机增量（`POST /sync/changes`）→ 更新 `last_sent_seq`/`last_received_seq` 与 `change_log_peer_state`；超时 10 秒、失败不自动重试，失败时水位不变。
- 存在 `unresolved` 冲突时不得把同步标记完成（不写 `sync_state.sync_status='success'`）。
- 合并产生的本机字段变化写新 `change_logs`（`source='remote'`，`device_id=本机`），不导入对端历史日志；推送时排除 `source='remote'`，避免回声。
- 冲突响应中的 `conflicts` 为 `ConflictLog[]`，`status` 恒为 `unresolved`。
- 软删除按字段级合并：`deleted_at` 作为字段参与；双方都改 `deleted_at` 走字段级冲突；一方删除、另一方修改非 `deleted_at` 字段，或双方各自新建同一 `sygnatura`，写实体级冲突 `conflict_logs.field='__entity__'`。
- `price` 判等一律用 `price_minor` 整数；`multi_enum` 数组按集合比较（顺序无关）。
- 共识快照随合并更新：合并完成后写 `entity_field_snapshots`；`resolved` 冲突解决后同样更新。

### 8.4 `GET /sync/assets/:assetId`

`200` 二进制流 + `x-checksum`（裸 sha256 hex，64 位，无前缀）；`404` → `ASSET_NOT_FOUND`。

### 8.5 `POST /sync/assets/:assetId`

`Content-Type: application/octet-stream`，请求体为图片二进制（不使用 base64，避免体积膨胀），`x-checksum` 为裸 sha256 hex。

```http
POST /sync/assets/ast_0002
Content-Type: application/octet-stream
x-checksum: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08

<binary>
```

```json
// 200
{
  "asset_id": "ast_0002",
  "stored": true,
  "checksum": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
}
```

```json
// 409
{
  "error": { "code": "CHECKSUM_MISMATCH", "message": "..." }
}
```

- 单图上限 20MB，超出返回 `413` + `PAYLOAD_TOO_LARGE`；不做分块续传。
- 幂等：先按 `asset_id` 查本地，`checksum` 一致则直接返回 `stored: true` 不再写盘；不一致才落盘覆盖。重复下载不重复写盘、不写日志。
- 落盘：`userData/assets/<product_id>/<asset_id>.<ext>`；扩展名优先沿用本地 `file_path`，其次按请求 `content-type`（png/jpeg/webp）推断，再按文件头魔数兜底，最后用 `.bin`。
- 图片可只同步元数据（`includes_assets=false` 或按需拉取）；`file_path IS NULL` 的纯 URL 资产不参与二进制传输（`GET` 返回 404，接收端计入「跳过」不报错）。

### 8.7 资产同步模式（Phase 5 / 5C）

`app_settings['sync.asset_mode']`，三值，默认 `on_demand`（零 DDL）：

| 值 | 行为 |
|---|---|
| `metadata` | 完全不传输二进制，只同步 manifest 里的资产元数据 |
| `on_demand` | 只传缩略图（`is_thumbnail=true`）与调用方显式请求的 `asset_id` |
| `full` | 传输全部带 `checksum` 的未删除资产 |

- `runSync` 在商品合并与增量推送完成后按该模式执行资产传输；单张失败只记录 `{asset_id, code, message}`，不回滚已完成的合并，结果里返回 `downloaded`/`skipped_existing`/`skipped_url_only`/`skipped_mode`/`skipped_deleted`/`failed`。
- 已删除资产（`deleted_at` 非空）不传输；接收端按 manifest 元数据补建资产行（仅当本地商品存在）。

### 8.8 冲突处理与同步结果 UI（Phase 5 / 5D）

- **冲突列表**（路由 `/sync/conflicts`）：`GET` 侧由 `sync:conflicts` 返回 `{ conflicts, unresolved }`；每条含 `entity_type`/`entity_id`/`field`/`base_value`/`local_value`/`remote_value`/`created_at`/`peer_name`。`field` 用 `formatFieldLabel` 双语展示（`__entity__` 原样显示），`peer_name` 取 `sync.peer_names` 中冲突 `created_at` 时刻的最近快照，peer 已移除也可回显。
- **解决动作**：`sync:resolveConflict { conflictId, resolution, manualValue }`，`resolution ∈ {keep_local, keep_remote, manual}`；`manual` 必填 `manualValue`（输入为 JSON 或纯文本，数字自动转 number）。服务层复用 `resolveConflictAndApply`：写 `conflict_logs` → 应用实体并写 `source='desktop'` 日志 → 更新快照 → 未解决数为 0 时把该 peer 的 `blocked_by_conflict` 解封回 `idle`；已解决冲突重复提交为幂等（不再写实体）。
- **阻塞口径**：`sync:overview.unresolved_conflict_count > 0` 时 `/sync` 顶部显示阻塞提示、「立即同步」按钮 `disabled`；冲突全部解决后自动解除。
- **同步结果**：`sync:runSync { peerDeviceId? }` 按已记录对端地址（`app_settings['sync.peer_endpoints']`）逐个执行 `runSync`，返回每个 peer 的 `pulled`/`pushed`/`applied`/`conflicts` 与 `assets`（`downloaded`/`skipped_existing`/`skipped_url_only`/`skipped_mode`/`failed`）；单个 peer 失败只记录 `{code, message}`，不中断其它 peer。
- **按需拉图**：`sync:fetchAsset { assetId }` 选第一个已记录地址的 peer，`fetchAssetById` 下载单张并落盘；失败只影响该图。`sync:assetMode`/`sync:setAssetMode` 读写 `sync.asset_mode`。
- 渲染层 IPC 入参一律重建纯对象；store 只保存 UI 状态。

### 8.6 配对与设备身份（Phase 5 / 5A）

**本机身份**：存 `app_settings['sync.identity'] = { device_id, device_name, created_at }`（零 DDL）。首次启动生成：`device_id='dev_desktop_01'`、`device_name` 取主机名、`created_at` 为生成时间。`device_name` 允许用户在配对页修改，改名不影响 `device_id` 与既有 `change_logs.device_id`。

**一次性配对 token**：存 `app_settings['sync.pair_tokens'] = [{ token, expires_at, used_at, created_at }]`。

| 规则 | 口径 |
|---|---|
| token 形态 | 6 位数字配对码（同一时刻唯一，生成时查重；二维码与手输共用同一 token） |
| TTL | 生成起 5 分钟；过期项在读取时清理 |
| 一次性 | `POST /pair` 成功后立即写 `used_at`，再次使用返回 `TOKEN_USED` |
| 撤销 | 支持单条撤销与全部撤销；撤销后按 `TOKEN_INVALID` 处理 |
| 失败码 | 不存在/已撤销 `TOKEN_INVALID`；过期 `TOKEN_EXPIRED`；已用 `TOKEN_USED`（均 HTTP 401） |

**配对方式**：优先二维码（内容见 §8），同时展示「`<ip>:<port>` + 6 位配对码」供手输；配对页显示实际监听端口与局域网 IPv4。移动端扫码配对页三条入口，共用同一 token 与同一解析/落库链路：应用内「扫一扫」（`@capacitor-mlkit/barcode-scanning`，仅原生平台且探测通过时显示）、粘贴 `allegro-sync://…` 内容、手输地址与 6 位配对码。

**peer 身份**：
- `sync_state` 即 peer 表：`peer_device_id` 主键、`peer_name`、`peer_token`、`last_sent_seq`、`last_received_seq`、`last_sync_at`、`sync_status`；`/pair` 成功按 `peer_device_id` upsert。
- `POST /pair` 生成 32 字节随机 `peer_token`（hex）返回给移动端；除 `/pair` 外所有路由校验 `x-peer-token`，匹配 `sync_state.peer_token` 才算通过。
- 移除 peer = 删除 `sync_state` 行，`change_log_peer_state` 按外键 `ON DELETE CASCADE` 同步清理，该 peer 的 token 立即失效（401）。
- 设备名快照：`app_settings['sync.peer_names'] = { <device_id>: [{ name, updated_at }] }` 追加记录改名历史；冲突列表展示 `conflict_logs.created_at` 时刻最近的一条名称，peer 已移除时仍可回显当时名称（5B 使用）。

**监听与广播**：`0.0.0.0` 监听，端口从 `9527` 起顺延（上限 20 次）；bonjour 广播服务类型 `_allegro-sync._tcp`，TXT 携带 `device=<device_id>` 与实际端口。广播失败只记日志，不影响配对。

**配对落点（两侧，5E 落地）**：
- 移动端：`POST /pair` 成功后写本机 `sync_state`（`peer_device_id`=桌面 `device_id`、`peer_name`、`peer_token`、水位 0）与 `app_settings['sync.peer_endpoints'][<desktop_device_id>] = { ip, port }`；「立即同步」用后者拼 `http://ip:port` + 前者 `peer_token` 请求桌面。移动端 `sync_state` 与桌面同表结构，`mobile` 侧只是方向相反。
- 桌面端：`/pair` 若收到可选 `peer_endpoint`，同样写 `app_settings['sync.peer_endpoints'][<mobile_device_id>]`，`sync:runSync` 才会把移动端列入主动连接对象；未收到时桌面侧只记录 token，桌面 → 移动的增量由移动端发起同步时在 `POST /sync/changes` 中带上 `base_last_seq` 完成。
- **已知缺口（诚实口径）**：Capacitor WebView 客户端不监听端口，因此「桌面主动连移动端」在真机上不具备网络可达性；桌面 `app_settings['sync.peer_endpoints']` 只有在移动端自建可访问服务（或未来引入本地 HTTP 服务插件）时才有意义。当前产品的完整链路是「移动端发起同步 → 拉桌面增量 + 推本机增量」，桌面「立即同步」对移动 peer 会因无地址而跳过（不报错）。该缺口由 `apps/mobile/tests/syncRun.test.ts`（T175）用真实桌面 Fastify 服务验证移动侧链路，桌面侧端点写入由同一用例断言。


---

## 9. `product_templates.version` 与自增规则

- `version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)`。
- 每次保存模板即 `version + 1`（`nextTemplateVersion(prev) = prev + 1`），由 Phase 3 保存动作调用；Phase 1 只提供纯函数与类型。
- 批量应用模板不递增版本；模板修改不自动回写已有商品。
- 合并导出时把当前 `version` 写入 `export_jobs.template_version`，用于溯源。

---

## 10. 冲突 `status` 与 `resolution` 的关系

- 00 硬约束 12：同字段冲突写 `conflict_logs`，状态 `unresolved` 阻塞同步完成 → `status`。
- 03 Phase 5：冲突处理后 `resolution` 正确落库 → `resolution`。

| `status` | `resolution` | 含义 |
|---|---|---|
| `unresolved` | 必须 `NULL` | 未处理，阻塞同步完成 |
| `resolved` | `keep_local` / `keep_remote` / `manual` | 已处理，`resolved_at` 必须非空 |

**历史冲突保留**：部分唯一索引 `ux_conflict_unresolved` 只约束 `unresolved` 行；同字段可积累多条 `resolved` 历史。
阻塞同步时统一返回 `SYNC_BLOCKED_BY_CONFLICT`。
解决动作只更新冲突行与目标实体字段，不静默覆盖；`manual` 必须提供 `resolved_value`。
**实体级冲突**：双方各自新建同一 `sygnatura`，或一方删除、另一方修改非 `deleted_at` 字段时，`conflict_logs.field='__entity__'`；解决后更新实体并写普通字段日志。`__entity__` 为保留字段名，用于实体级冲突与实体级 `create` 日志。

---

## 11. 校验模块（Phase 1）

落盘目录：`packages/core/src/validation/`

```text
price.ts
product.validation.ts
category-param.validation.ts
asset.validation.ts
template.validation.ts
export.validation.ts
status-machine.ts
sygnatura.ts
sygnatura.service.ts
index.ts
```

> 常量（`SYSTEM_FIELDS`、双白名单等）落在 `packages/core/src/constants.ts`，不在本目录。

### 11.1 职责与函数签名

```ts
// price.ts
function priceToMinor(price: number): number        // Math.round(price * 100)
function priceFromMinor(minor: number | null): number | null
function validatePrice(price: unknown): ValidationResult

// product.validation.ts
function validateProduct(product: Partial<Product>, ctx: ProductValidationContext): ValidationResult
function validateProductCreateInput(input: unknown): ValidationResult
function applyCreateDefaults(input: ProductCreateInput): Omit<
  Product,
  'product_id' | 'sygnatura' | 'sygnatura_manual_override' | 'created_at' | 'updated_at' | 'product_status'
> & { deleted_at: null }
function validateProductForReady(product: Product, ctx: ProductValidationContext): ValidationResult

// 上下文类型见 §13：ProductValidationContext / TemplateValidationContext

// category-param.validation.ts
function validateCategoryParams(params: CategoryParams, defs: CategoryParamDef[], stage: 'draft'|'ready'|'export'): ValidationResult
function validateCategoryParamValue(def: CategoryParamDef, value: CategoryParamValue): ValidationResult
function checkCategoryChange(
  nextCategoryId: string,
  prevCategoryId: string,
  params: CategoryParams,
  nextDefs: CategoryParamDef[]
): ValidationResult
// nextCategoryId === prevCategoryId 直接 ok；params 中不属于 nextDefs 的参数键 → CATEGORY_CHANGED_PARAMS_STALE

// asset.validation.ts
function validateAssets(assets: Asset[]): ValidationResult

// template.validation.ts
function validateTemplate(
  template: ProductTemplate,
  ctx?: TemplateValidationContext
): ValidationResult
// 不传 ctx 时只做结构/策略校验，跳过引用存在性
function resolveTemplateOrder(templates: ProductTemplate[]): ProductTemplate[]
function validateTemplateMatch(template: ProductTemplate, product: Product): ValidationResult
function validateTemplateApply(
  template: ProductTemplate,
  product: Product,
  options: { overwrite_existing: boolean }
): { patches: FieldPatch[]; issues: ValidationIssue[] }
// safety_info 的 prefill 不产出 patch：仅新建商品时由 safety_info_template_id 内容预填；
// 批量应用不写 safety_info，也不改 safety_info_confirmed（只由 confirmSafetyInfo 置 true）
function nextTemplateVersion(prev: number): number

// export.validation.ts
function validateForExport(products: Product[], ctx: ExportValidationContext): ExportValidationResult

// status-machine.ts
function canTransition(from: ProductStatus, to: ProductStatus): boolean
function assertTransition(from: ProductStatus, to: ProductStatus, product: Product): ValidationResult

// sygnatura.ts / sygnatura.service.ts
function formatSygnatura(prefix: string, seq: number, digits: number, separator?: string): string
function parseSygnatura(prefix: string, sygnatura: string): number | null
function resolveSygnatura(input: {
  manualValue?: string | null
  manualOverride: boolean
  currentSygnatura?: string
  counter: Pick<CodeCounter, 'prefix' | 'current_seq' | 'digits'>
  existingSygnaturas?: string[]
}): { sygnatura: string; sygnatura_manual_override: boolean; current_seq: number }

function allocateSygnatura(
  port: SygnaturaTransactionPort,
  input: {
    counterKey: Pick<CodeCounter, 'template_id' | 'scope' | 'scope_ref_id' | 'prefix'>
    digits?: number
    manualValue?: string | null
    current?: { sygnatura: string; sygnatura_manual_override: boolean }
  }
): Promise<{ sygnatura: string; sygnatura_manual_override: boolean; current_seq: number }>
// digits：新建 counter 行用入参（缺省 6）；已有行（current_seq > 0）忽略入参、以行内 digits 为准；入参越界抛 RangeError
```

### 11.2 错误码

`ValidationIssueCode` 至少包含：

```text
REQUIRED_MISSING
INPUT_INVALID
NAME_TOO_LONG
SYGNATURA_TOO_LONG
SYGNATURA_DUPLICATE
PRICE_INVALID
PRICE_PRECISION_INVALID
GTIN_INVALID
GTIN_CHECKSUM_INVALID
MANUFACTURER_CODE_TOO_LONG
CATEGORY_PARAM_UNKNOWN
CATEGORY_PARAM_REQUIRED_MISSING
CATEGORY_PARAM_TYPE_INVALID
CATEGORY_PARAM_VALUE_NOT_ALLOWED
CATEGORY_PARAM_MULTI_DUPLICATE
SAFETY_INFO_MISSING
SAFETY_NOT_CONFIRMED
PROFILE_MISSING
PROFILE_IN_USE
ASSET_LIMIT_EXCEEDED
ASSET_THUMBNAIL_COUNT_INVALID
ASSET_ORDER_DUPLICATE
ASSET_SOURCE_MISSING
ASSET_TOO_LARGE
ASSET_UNSUPPORTED_TYPE
ENTITY_DELETED
STATUS_TRANSITION_INVALID
TEMPLATE_FORBIDDEN_FIELD
TEMPLATE_FORBIDDEN_DEFAULT
TEMPLATE_DEFAULTS_INVALID
TEMPLATE_POLICY_NOT_ALLOWED
TEMPLATE_UNKNOWN_FIELD
TEMPLATE_PROFILE_REF_INVALID
TEMPLATE_PRIORITY_INVALID
CATEGORY_CHANGED_PARAMS_STALE
SYNC_BLOCKED_BY_CONFLICT
```

- `INPUT_INVALID`：创建入参结构失败或包含禁止键时使用（兜底码），不用于字段内容校验。
- `ENTITY_DELETED`：导出校验发现 `deleted_at` 非空时使用。
- `TEMPLATE_FORBIDDEN_FIELD`：仅指 `field_policies` 键属于 `TEMPLATE_FORBIDDEN_FIELDS`（系统字段、`product_status`、`deleted_at`）。
- `TEMPLATE_FORBIDDEN_DEFAULT`：`defaults` 出现 `TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS`。
- `TEMPLATE_DEFAULTS_INVALID`：`defaults` 出现允许键但值类型/范围非法（如 `sygnatura_digits` 非 1–10 的整数）。
- `TEMPLATE_POLICY_NOT_ALLOWED`：`field_policies` 值不满足字段级白名单 `FIELD_POLICY_FIELD_RESTRICTIONS` 或策略级白名单 `FIELD_POLICY_STRATEGY_RESTRICTIONS`（命中任一且不满足即拒绝）。
- `TEMPLATE_UNKNOWN_FIELD`：三处 JSON 出现未知键。
- `CATEGORY_PARAM_UNKNOWN`：`category_defaults` 出现未知 `category_id` 或参数键。
- `TEMPLATE_PROFILE_REF_INVALID`：`field_policies` 出现 `profile_ref` 但模板级 `manufacturer_profile_id` 与 `responsible_person_profile_id` 均为空，或所引用的 id 不存在（`profileExists`）；或 `field_policies.safety_info='prefill'` 但 `safety_info_template_id` 为空或不存在（`safetyInfoTemplateExists`）。
- `TEMPLATE_PRIORITY_INVALID`：`priority` 非整数或 `< 0`。
- `CATEGORY_CHANGED_PARAMS_STALE`：`checkCategoryChange` 检测到 `category_params` 中存在不属于新 `category_id` 的参数键。
- `SYNC_BLOCKED_BY_CONFLICT`：存在 `unresolved` 冲突时阻塞同步完成。
- `ASSET_TOO_LARGE`：图片字节数超过 `MAX_ASSET_BYTES`（20MB）时使用；本地添加与同步接收共用该常量，`fastify` `bodyLimit` 取 `MAX_ASSET_BYTES + 1MB`。
- `ASSET_UNSUPPORTED_TYPE`：图片扩展名不在 `png/jpg/jpeg/webp` 白名单时使用。
- `PROFILE_IN_USE`：删除制造商/负责人档案时，该 id 仍被任一商品引用。
- `EXPORT_VALIDATION_FAILED`：合并导出前 `validateForExport` 返回 blocked 或强制校验未通过时，主进程 IPC 返回此码；`issues` 携带逐条 `ValidationIssue`。
- `CSV_MAPPING_INVALID`：`import_mappings.field_map` 出现非商品字段、非 `category_params.<param_id>` 形式、或指向 `TEMPLATE_FORBIDDEN_FIELDS`；导入向导第二步校验失败时使用；不进入商品字段错误域。

### 11.3 阶段校验矩阵

| 规则 | draft | ready | export |
|---|---|---|---|
| `name` 非空且 ≤75 | error | error | error |
| `sygnatura` 存在 | error（创建后必须有） | error | error |
| `gtin` 非空 | 允许 | error | error |
| `price` > 0 且 `price_minor` 合法 | 允许 | error | error |
| `category_path` 非空 | 允许 | warning | error |
| 两个档案 id 存在 | 允许 | error | error |
| `safety_info` 非空 | 允许 | error | error |
| `safety_info_confirmed=true` | 不强制 | error | error |
| 类目参数 `required` 齐全 | warning | error | error |
| `multi_enum` 值合法且去重 | error | error | error |
| 图片 ≤16（未删除行）且恰好 1 张缩略图（未删除行） | warning | error | error |
| `deleted_at` 非空 | 不参与 | 不参与 | `ENTITY_DELETED` |
| 模板任何策略填充 `price`/`gtin` | error | error | error |
| `field_policies` 违反字段级/策略级双白名单 | error | error | error |
| `defaults` 含禁区字段 | error | error | error |
| `defaults.sygnatura_digits` 非法（非 1–10 整数） | error | error | error |
| `profile_ref` / `safety_info=prefill` 引用缺失或 id 不存在 | error | error | error |
| `priority` 非整数或 `< 0` | error | error | error |
| `category_params` 含不属于当前类目的键 | error | error | error |
| 三处 JSON 未知键 | error | error | error |

补充规则：

- `price` 判等、导出校验、合并比较一律使用 `price_minor` 整数；`validatePrice` 负责领域值到格罗希的精度校验，`priceToMinor` 使用四舍五入到分。
- `multi_enum` 按集合比较，顺序无关；重复值报 `CATEGORY_PARAM_MULTI_DUPLICATE`。
- `validateForExport` 先过滤 `deleted_at IS NOT NULL`，这些商品直接返回 `ENTITY_DELETED`，不进入 `passed`。
- `validateTemplate` 必须执行三层允许字段校验：`defaults`、`field_policies`、`category_defaults`。
- `defaults` 允许额外键 `sygnatura_prefix`、`sygnatura_digits`、`listing_settings`；`listing_settings` 由 `listingSettingsSchema`（strict）校验，非法结构报 `TEMPLATE_DEFAULTS_INVALID`，其字段策略只允许 `default_value`。
- `validateForExport` 对 `listing_settings` 为空只产出 `REQUIRED_MISSING` 的 **warning**（`field='listing_settings'`），不阻塞导出；`listing_settings` 不属于 `ExportValidationContext` 必填项。
- `validateProduct`/`validateProductForReady` 在 `ctx.defsByCategory` 缺失时跳过类目参数阶段校验，仅做结构校验；`validateForExport` 的 `defsByCategory` 必填。
- `resolveTemplateOrder`：`manufacturer(3) > category(2) > global(1)`；同类型按 `priority` 降序、`created_at` 升序。
- `nextTemplateVersion(prev) = prev + 1`；批量应用模板不调用该函数。
- `validateAssets` 不接收 `stage`，资产类 issue 固定为 `error`；`draft` 阶段如需 warning，由调用层映射 `ASSET_*` 严重级别。
- `validateTemplate` 的 `category_defaults` 校验：`ctx.categoryExists` 缺省时跳过 `category_id` 存在性；`ctx.defsByCategory` 缺省时只做结构校验（值为对象、键为字符串），传了则校验参数键与值，未知键报 `CATEGORY_PARAM_UNKNOWN`。

---

## 12. 合并引擎（Phase 1）

落盘目录：`packages/core/src/merge/`

```text
field-merge.ts   # mergeField
entity-merge.ts  # mergeEntity
conflict.ts      # buildConflict / dedupeConflicts / conflictsBlockSync
resolution.ts    # resolveConflict / applyResolutions / assertSyncCompletable
index.ts
```

### 12.1 接口

```ts
interface FieldPatch<T = unknown> {
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  base_value: T
  new_value: T
  device_id: string
  seq: number | null
  source: ChangeSource
  changed_at: string
}

type FieldMergeOutcome =
  | { kind: 'noop' }
  | { kind: 'apply'; value: unknown; reason: 'local_only' | 'remote_only' | 'same_value' }
  | { kind: 'conflict'; conflict: ConflictLog }

function mergeField(input: {
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  base: unknown
  local: { value: unknown; device_id: string; seq: number | null; changed_at: string; source: ChangeSource } | null
  remote: { value: unknown; device_id: string; seq: number | null; changed_at: string; source: ChangeSource } | null
}): FieldMergeOutcome

function mergeEntity(input: {
  entity_type: ChangeEntityType
  entity_id: string
  base: Record<string, unknown> | null
  localChanges: FieldPatch[]
  remoteChanges: FieldPatch[]
  localDeviceId: string
  remoteDeviceId: string
}): {
  merged: Record<string, unknown>
  applied: Array<{ field: string; value: unknown; from: 'local' | 'remote' }>
  conflicts: ConflictLog[]
  blocked: boolean
}

function buildConflict(input: {
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  base_value: unknown
  local: { value: unknown; device_id: string; seq: number | null; changed_at: string }
  remote: { value: unknown; device_id: string; seq: number | null; changed_at: string }
}): ConflictLog

function dedupeConflicts(conflicts: ConflictLog[]): ConflictLog[]
function conflictsBlockSync(conflicts: ConflictLog[]): boolean
function resolveConflict(conflict: ConflictLog, choice: { resolution: ConflictResolution; manual_value?: unknown }): ConflictLog
function applyResolutions(entity: Record<string, unknown>, conflicts: ConflictLog[]): {
  entity: Record<string, unknown>
  patches: FieldPatch[]
  pending: ConflictLog[]
}
function assertSyncCompletable(conflicts: ConflictLog[]): ValidationResult

function buildEntityCreateLog(input: {
  entity_type: 'product'
  entity_id: string
  sygnatura: string
  device_id: string
  seq: number
  source: ChangeSource
  changed_at: string
}): ChangeLog   // field='__entity__'、action='create'、old_value=null、new_value={ sygnatura }

function filterPushableLogs(logs: ChangeLog[]): ChangeLog[]   // 排除 source='remote'
```

### 12.2 核心规则

1. **base 来源**：`entity_field_snapshots` 中 `(entity_type, entity_id, field, peer_device_id)` 的 `base_value`。首次无快照时 base 视为“对端未修改”，走单边合并；合并完成后写入/更新快照；`resolved` 冲突解决后同样更新。
2. **值比较**：`price` 一律用 `price_minor` 整数比较；领域 `price` 仅在读写层转换。`multi_enum` 数组按集合比较（顺序无关）；`null` 与空串在读写层统一归一化为 `null`。
3. **字段级合并**：仅本地改取本地；仅远端改取远端；双方同值视为一致；双方异值写 `conflict_logs`（`unresolved`）；均未改跳过。
4. **软删除**：`deleted_at` 作为普通字段参与字段级合并；双方都改 `deleted_at` 走字段级冲突；一方删除、另一方修改非 `deleted_at` 字段时走实体级冲突 `field='__entity__'`；已删除商品/资产不进入导出与默认列表。
5. **实体级冲突**：双方各自新建同一 `sygnatura`，或一方删除、另一方修改非 `deleted_at` 字段时，写 `conflict_logs.field='__entity__'`；解决后更新实体并写普通字段日志。
6. **阻塞判定**：存在 `unresolved` 冲突时 `conflictsBlockSync` 返回 `true`；`assertSyncCompletable` 返回 `{ ok: false, code: 'SYNC_BLOCKED_BY_CONFLICT' }`，同步不得标记完成。
7. **冲突落库**：冲突行含 `field`（或 `__entity__`）、`base_value`、`local_value`、`remote_value`、`local_changed_at`、`remote_changed_at`、双方设备与 seq、`status='unresolved'`、`resolution=NULL`。部分唯一索引保证同键只保留一条 `unresolved`，历史 `resolved` 保留。
8. **冲突解决**：`keep_local` / `keep_remote` / `manual`；`manual` 必须提供 `resolved_value`；解决后 `status='resolved'`、`resolved_at` 非空；解决动作只更新冲突行与目标实体字段，不静默覆盖。
9. **日志写入**：合并产生的本机字段变化写新 `change_logs`（`source='remote'`，`device_id=本机`）；不导入对端历史日志；推送时排除 `source='remote'` 的日志，避免回声；`.allegro-pack` 导入写 `source='pack'`；`field='price'` 时 `old_value`/`new_value` 为 `price_minor` 整数；新建商品写 `field='__entity__'`、`action='create'`、`old_value=null`、`new_value={ sygnatura }` 一条；接收端按新建合并处理，不建冲突。批量应用模板按字段逐条写日志，但 `safety_info` 不在其中（`validateTemplateApply` 对 `prefill` 不产出 patch），`safety_info_confirmed` 也不在日志写入范围（只能由 `confirmSafetyInfo` 置 true）。
10. **水位**：`last_sent_seq` 属本机 seq 空间，`last_received_seq` 属对端 seq 空间，不跨空间比较；`base_last_seq` 属导出方 seq 空间；合并引擎不直接改水位，水位由同步服务在合并成功后更新。
11. **幂等**：`applyResolutions` 产出的 patches 可复用 `mergeEntity`；重复应用同一批变更不产生重复冲突。

---

## 13. 类型定义（Phase 1）
> `Product` 为领域模型：`price` 为 PLN 数值；DB 行 `price_minor`（格罗希）由读写层转换，不出现在领域类型中。
落盘：`packages/core/src/types/`。枚举类型由 §4 的 `enums/` 导出；以下接口与 §5 DDL、01 §4 字段字典一致。

```ts
import type {
  ProductStatus, OfferProductMode, Condition, PackageCondition,
  DescriptionLanguage, CategoryParamValueType, TemplateFieldPolicy, TemplateType,
  CounterScope, ChangeEntityType, ChangeAction, ChangeSource,
  ConflictStatus, ConflictResolution, SyncRunStatus, ExportJobStatus, PackExportType
} from '../enums'

export type CategoryParamValue = string | number | boolean | string[] | null
export type CategoryParams = Record<string, CategoryParamValue>

export interface ProfileSnapshot {
  profile_id: string
  name: string
  address_line: string
  postal_city: string
  country: string
  email: string
  phone: string
  snapshot_at: string
}

export interface Product {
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
  price: number | null
  stock: number
  description: string | null
  description_language: DescriptionLanguage
  safety_info: string | null
  safety_info_confirmed: boolean
  manufacturer_profile_id: string | null
  manufacturer_snapshot: ProfileSnapshot | null
  responsible_person_profile_id: string | null
  responsible_person_snapshot: ProfileSnapshot | null
  category_params: CategoryParams
  product_status: ProductStatus
  deleted_at: string | null
  created_at: string
  updated_at: string
}

export type ProductCreateInput = {
  name: string
  category_id: string
  offer_product_mode?: OfferProductMode
  brand?: string
  condition?: Condition
  description_language?: DescriptionLanguage
  stock?: number
  category_params?: CategoryParams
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

export interface Asset {
  asset_id: string
  product_id: string
  file_path: string | null
  url: string | null
  checksum: string | null
  size: number | null
  sort_order: number
  is_thumbnail: boolean
  is_ai_generated: boolean
  needs_ai_watermark: boolean
  deleted_at: string | null
  created_at: string
}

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

export interface ChangeLog {
  change_id: string
  seq: number
  device_id: string
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  action: ChangeAction
  old_value: unknown
  new_value: unknown
  source: ChangeSource
  changed_at: string
}

export interface ChangeLogPeerState {
  change_id: string
  peer_device_id: string
  synced: boolean
  updated_at: string
}

export interface SyncState {
  peer_device_id: string
  peer_name: string
  peer_token: string | null
  last_sent_seq: number
  last_received_seq: number
  last_sync_at: string | null
  sync_status: SyncRunStatus
  updated_at: string
}

export interface ConflictLog {
  conflict_id: string
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  base_value: unknown
  local_value: unknown
  remote_value: unknown
  local_changed_at: string | null
  remote_changed_at: string | null
  local_device_id: string
  remote_device_id: string
  local_seq: number | null
  remote_seq: number | null
  status: ConflictStatus
  resolution: ConflictResolution | null
  resolved_value: unknown
  resolved_at: string | null
  created_at: string
  updated_at: string
}

export interface FieldPatch<T = unknown> {
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  base_value: T
  new_value: T
  device_id: string
  seq: number | null
  source: ChangeSource
  changed_at: string
}

export type FieldMergeOutcome =
  | { kind: 'noop' }
  | { kind: 'apply'; value: unknown; reason: 'local_only' | 'remote_only' | 'same_value' }
  | { kind: 'conflict'; conflict: ConflictLog }

export type ValidationSeverity = 'error' | 'warning'

export type ValidationIssueCode =
  | 'REQUIRED_MISSING' | 'INPUT_INVALID' | 'NAME_TOO_LONG' | 'SYGNATURA_TOO_LONG' | 'SYGNATURA_DUPLICATE'
  | 'PRICE_INVALID' | 'PRICE_PRECISION_INVALID' | 'GTIN_INVALID' | 'GTIN_CHECKSUM_INVALID'
  | 'MANUFACTURER_CODE_TOO_LONG'
  | 'CATEGORY_PARAM_UNKNOWN' | 'CATEGORY_PARAM_REQUIRED_MISSING'
  | 'CATEGORY_PARAM_TYPE_INVALID' | 'CATEGORY_PARAM_VALUE_NOT_ALLOWED'
  | 'CATEGORY_PARAM_MULTI_DUPLICATE'
  | 'SAFETY_INFO_MISSING' | 'SAFETY_NOT_CONFIRMED' | 'PROFILE_MISSING' | 'PROFILE_IN_USE'
  | 'ASSET_LIMIT_EXCEEDED' | 'ASSET_THUMBNAIL_COUNT_INVALID'
  | 'ASSET_ORDER_DUPLICATE' | 'ASSET_SOURCE_MISSING' | 'ENTITY_DELETED'
  | 'ASSET_TOO_LARGE' | 'ASSET_UNSUPPORTED_TYPE'
  | 'STATUS_TRANSITION_INVALID'
  | 'TEMPLATE_FORBIDDEN_FIELD' | 'TEMPLATE_FORBIDDEN_DEFAULT' | 'TEMPLATE_DEFAULTS_INVALID'
  | 'TEMPLATE_POLICY_NOT_ALLOWED' | 'TEMPLATE_UNKNOWN_FIELD'
  | 'TEMPLATE_PROFILE_REF_INVALID' | 'TEMPLATE_PRIORITY_INVALID'
  | 'CATEGORY_CHANGED_PARAMS_STALE' | 'SYNC_BLOCKED_BY_CONFLICT'
  | 'EXPORT_VALIDATION_FAILED' | 'CSV_MAPPING_INVALID'

export interface ValidationIssue {
  code: ValidationIssueCode
  field?: string
  message: string
  severity: ValidationSeverity
  context?: Record<string, unknown>
}

export interface ValidationResult {
  ok: boolean
  issues: ValidationIssue[]
}

export interface ProductValidationContext {
  existingSygnaturas?: string[]
  profileExists?: (id: string) => boolean
  defsByCategory?: Record<string, CategoryParamDef[]>
  stage: 'draft' | 'ready' | 'export'
}

export interface TemplateValidationContext {
  profileExists?: (id: string) => boolean
  safetyInfoTemplateExists?: (id: string) => boolean
  categoryExists?: (id: string) => boolean
  defsByCategory?: Record<string, CategoryParamDef[]>
}

export interface ExportValidationContext
  extends Pick<ProductValidationContext, 'profileExists'> {
  defsByCategory: Record<string, CategoryParamDef[]>
  templateId?: string
}

export interface ExportValidationResult {
  ok: boolean
  passed: string[]
  blocked: Array<{ product_id: string; sygnatura: string; issues: ValidationIssue[] }>
  warnings_count: number
  warnings: ValidationIssue[]
  issues: ValidationIssue[]
}

export interface SygnaturaTransactionPort {
  readCounter(key: Pick<CodeCounter, 'template_id' | 'scope' | 'scope_ref_id' | 'prefix'>): Promise<Pick<CodeCounter, 'current_seq' | 'digits'>>
  writeCounter(
    key: Pick<CodeCounter, 'template_id' | 'scope' | 'scope_ref_id' | 'prefix'>,
    seq: number,
    options?: { digits?: number },
  ): Promise<void>
  isSygnaturaTaken(sygnatura: string): Promise<boolean>
  withTransaction<T>(fn: () => Promise<T>): Promise<T>
}

export interface PackAssetEntry {
  asset_id: string
  product_id: string
  url: string | null
  checksum: string | null
  size: number | null
  sort_order: number
  is_thumbnail: boolean
  is_ai_generated: boolean
  needs_ai_watermark: boolean
}

export interface AllegroPackManifest {
  format: 'allegro-pack'
  pack_version: number
  export_type: PackExportType
  base_last_seq: number
  record_count: number
  includes_assets: boolean
  created_at: string
  device_id: string
  app_version: string
  checksum_algorithm: 'sha256'
  checksum: string
}
```

---

## 14. 字段标签与枚举选项字典（Phase 1）

落盘：`packages/core/src/labels/`

```text
field-labels.ts      # FIELD_LABELS / formatFieldLabel
enum-option-labels.ts # ENUM_OPTION_LABELS / formatEnumOption
index.ts
```

### 14.1 字段标签

```ts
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
}

export function formatFieldLabel(field: string): string {
  const label = FIELD_LABELS[field]
  if (!label) return field
  return label.zh ? `${label.pl}：${label.zh}` : label.pl
}
```

规则：

- 冒号统一中文全角 `：`；波兰语原 label 自带括号时保留，中文放冒号后，不再加括号。
- 所有商品信息相关表单 label 必须调用 `formatFieldLabel(field)`，不得在页面手写。
- `name` 仅用于商品；模板名称用 `template_name`；档案名称用 `profile_name`。
- 类目参数不进 `FIELD_LABELS`，使用 `category_param_defs.label_pl` + `label_zh`，渲染为 `label_zh：label_pl`；`label_zh` 为空只显示 `label_pl`。
- 帮助文本、占位符、校验错误、导入错误全部中文，不读波兰语原文。

### 14.2 枚举/策略选项标签

```ts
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
}

export function formatEnumOption(enumName: string, value: string): string {
  const item = ENUM_OPTION_LABELS[enumName]?.[value]
  if (!item) return value
  return item.zh ? `${item.pl}：${item.zh}` : item.pl
}
```

规则：

- 数据库存英文枚举值；双语只用于 UI 显示。
- 类目参数 `enum` / `multi_enum` 选项用 `allowed_values` 原值 + 对应中文；若 `category_param_defs` 没有选项级中文，Phase 4 再补，不在 Phase 1 强求。
- 未在字典中的枚举值回退显示原值，不报错。

---

## 15. CSV 契约（Phase 4）

以新工具 `Importuj i wystaw` 为准；撤销原方案 B（`category_csv_templates`），**CSV 导入导出本身不新增任何表/列**；`user_version` 经 `0002_listing_settings`、`0003_products_category_nullable` 升至 3（`products.category_id` 可空）。

### 15.1 文件格式

| 项 | 规则 |
|---|---|
| 编码 | UTF-8；导出写 UTF-8 BOM；导入支持 UTF-8 / UTF-8 BOM；CP1250 暂不支持，遇到报 `INPUT_INVALID` 并提示“编码不支持” |
| 分隔符 | `,`；导入时自动识别 `,` 或 `;` 并由用户确认 |
| 引号 | 字段含逗号或换行时用双引号包裹，内部双引号双写 |
| 大小 | 导入 ≤50MB；导出单文件建议 ≤50MB |
| 行数 | 导入/导出单文件 ≤10,000 行，超限报错 |
| 表头 | 首行；重复列名报错；空列名保留但标“空列，将跳过” |

### 15.2 列结构

固定列：

```text
GTIN, EXTERNAL_ID, NAME, STOCK, PRICE, MPN, DESCRIPTION,
IMAGE1..IMAGE16, AI_COCREATED, CATEGORY, BRAND
```

动态参数列：`category_params` 的每个键一列，列名使用 `param_id` 原样；`multi_enum` 用 `|` 分隔无空格，解析时不拆 `/`。

`IMAGE1..IMAGE16`、`AI_COCREATED` 保留官方列名但一律留空（CSV 不读不写图片信息；图片与 AI 标记仅随 `.allegro-pack`）。

固定列 ↔ 内部字段映射（必填以 ★ 标记）：

| CSV 列 | 内部字段 | 说明 |
|---|---|---|
| `GTIN` ★ | `gtin` | 必填 |
| `EXTERNAL_ID` ★ | `sygnatura` | 必填；CSV 内重复报错；已存在且未删除 → 跳过该行进错误报告 |
| `NAME` ★ | `name` | 必填；标题长度在录入时限制 75 字符，导出侧不再重复校验 |
| `STOCK` ★ | `stock` | 必填；导出始终写入数值（`0` 也写）；导入空值按 `0` 入库且不算空值 |
| `PRICE` ★ | `price` | 必填；仅数字；导出固定两位小数（`2499.00`） |
| `MPN` | `manufacturer_code` | 可选；导入 trim |
| `DESCRIPTION` | `description` | 可选；纯文本导出；含 HTML 标签时该列留空 |
| `IMAGE1..IMAGE16` | —（不映射） | 保留列名，一律留空 |
| `AI_COCREATED` | —（不映射） | 保留列名，一律留空 |
| `CATEGORY` | `category_path` | 导出必填列名、值允许为空；导入非必填，空值仅 warning 并按空值入库（`category_id` 占位 `uncategorized`）；`/` 分层 |
| `BRAND` ★ | `brand` | 必填 |
| `<param_id>`（动态） | `category_params.<param_id>` | `multi_enum` 用 `\|`，不拆 `/` |

不通过 CSV 导出的字段：`condition`、`package_condition`、`safety_info`、`safety_info_confirmed`、`manufacturer_profile_id`、`responsible_person_profile_id`、`needs_ai_watermark`、`product_status`、`deleted_at`。导出预览页必须提示“需在 Allegro 后台设置”。

### 15.3 `packages/core/src/csv/` 模块

落盘职责：

```text
csv/parse.ts          # RFC4180 解析、BOM/编码识别、`,`/`;` 分隔符识别
csv/export-columns.ts # FIXED_EXPORT_COLUMNS（9 列）、字段格式化（PRICE 两位小数、`|` 多值、DESCRIPTION HTML 判定）
csv/mapping.ts        # CSV_IMPORTABLE_FIELDS、resolveFieldTarget、validateFieldMap（含 __ignore__）
csv/error-report.ts   # ImportRowIssue 六列结构 + CSV 序列化（BOM + CRLF）+ 文件名 import_errors_YYYYMMDD_HHmmss.csv
csv/index.ts          # barrel
```

依赖白名单定稿：CSV 解析使用 `packages/core/src/csv/` 自研纯函数，`packages/core` 与 `apps/desktop` **均不引入 `papaparse`** 或其他 CSV 解析依赖（不新增运行时依赖）。

### 15.4 导入链路

1. 文件选择 + 编码/分隔符识别（core `csv/parse.ts`）；编码固定按 BOM 自动识别（有 BOM → `utf-8-bom`，无 BOM → 严格 UTF-8；非 UTF-8 字节报 `CSV_ENCODING_UNSUPPORTED`），向导只读展示、不支持手动覆盖；分隔符自动识别 `,`/`;`，可由用户在第一步覆盖后重新识别。
2. 读取表头与前 5 行样例、总行数；重复列名报 `INPUT_INVALID`；空列名保留并标“空列，将跳过”；文件 >50MB 或 >10,000 行报 `INPUT_INVALID`。
3. 字段映射：`import_mappings.field_map` 保存；键是 CSV 列名，值是商品字段名、`category_params.<param_id>` 或 `__ignore__`；非法值报 `CSV_MAPPING_INVALID`，阻止继续，不落库；表头签名一致的历史映射自动套用。
4. 逐行校验：`GTIN`/`EXTERNAL_ID`/`NAME`/`PRICE`/`STOCK`/`BRAND` 必填（`CATEGORY` 非必填，空值仅 warning，`category_path` 与 `category_id` 都落 `NULL`）；`PRICE` 仅数字（允许 `,` 小数分隔符）；`STOCK` 空值按 `0` 入库且不算空值（套模板不会填充）；`MPN`/`BRAND`/`NAME`/`EXTERNAL_ID` trim。
5. 已存在且未删除的 `sygnatura`：跳过该行并写错误报告（`SYGNATURA_DUPLICATE`），其余行照常提交，不整批失败；同文件内重复的 `EXTERNAL_ID` 同样按行跳过。
6. 错误报告 CSV：列固定 `row, csv_column, field, code, message, raw_value`；文件名 `import_errors_YYYYMMDD_HHmmss.csv`；`message` 为中文。
7. 可选套用商品模板补空字段：只应用模板策略允许且当前为空的字段，`price`/`gtin`/`sygnatura`/`safety_info`/`safety_info_confirmed` 永不写入。
8. 首次导入创建商品写 `change_logs(action='create', source='import')`；已存在 `deleted_at` 非空的 `sygnatura` 视为冲突，不静默复活；不提供“已存在就 update”的自动模式。
9. 图片列 `IMAGE1..IMAGE16`、`AI_COCREATED`、`listing_settings` 不读取，映射下拉不提供；图片、AI 标记与上架设置只随 `.allegro-pack` 携带。

IPC 通道（入参一律纯对象，返回 `{ ok, data } | { ok:false, code, message, issues? }`）：

`csv:inspect`、`csv:previewImport`、`csv:commitImport`、`csv:saveErrorReport`、`mappings:list`、`mappings:save`、`mappings:delete`、`dialog:openCsv`、`dialog:saveCsv`。

### 15.5 导出链路

1. 多选商品 → 导出预览页 → 展示固定列（9 列）+ 动态参数列；`category_params` 并集生成动态列；不同商品缺参数留空。
2. 强制校验 `validateForExport`；失败返回 `EXPORT_VALIDATION_FAILED` 并展示 issues。另加两条链路规则：仅 `product_status='ready'` 可导出；同一次导出内 `EXTERNAL_ID` 重复同样阻断。
3. 额外规则：`PRICE` 固定两位小数、`STOCK` 始终写入、`CATEGORY` 允许为空、`DESCRIPTION` 含 HTML 时该列留空（不 blocked）、`IMAGE1..IMAGE16`/`AI_COCREATED`/`listing_settings` 不写列、`multi_enum` 用 `|` 不拆 `/`；标题长度只在录入侧校验，导出不产出 `NAME_TOO_LONG`。
4. 生成 CSV：`allegro_export_YYYYMMDD_HHmm.csv`，UTF-8 BOM，`,` 分隔，双引号规则按 §15.1。
5. 成功置 `product_status='exported'` 并写 `change_logs`；`export_jobs` 记录 `selected_count`/`warnings_count`/`status`/`file_name`/`file_path`/`validation_snapshot`；`template_id`/`template_version` Phase 4 固定 `NULL`。
6. 已删除商品不进入导出。
7. 预览页顶部提示：“`condition`、`package_condition`、`safety_info`、GPSR 数据不通过 CSV 导出；请在 Allegro 后台设置。”并提示图片需后台或 `.allegro-pack` 处理。

IPC 通道（入参纯对象，返回 `{ ok, data } | { ok:false, code, message, issues? }`）：`export:preview`、`export:run`、`export:jobs`、`export:cancel`、`dialog:saveExport`、`packs:export`、`dialog:savePack`。

### 15.6 `EXTERNAL_ID` 重复处理

- 同一次导出内出现重复 `EXTERNAL_ID` → 报错，导出失败，返回 `EXPORT_VALIDATION_FAILED`。
- 导入时 CSV 内 `EXTERNAL_ID` 重复 → 报 `SYGNATURA_DUPLICATE`，跳过该行并写错误报告，其余行照常提交（按行错误策略，不整批回滚）。
- 已存在且未删除的 `EXTERNAL_ID` → 跳过该行进错误报告；已删除（`deleted_at` 非空）→ 判冲突，不复活、不覆盖。
- 不提供“sygnatura 已存在就 update”的自动模式；修改已刊登 offer 走 Allegro 后台路径。

### 15.7 错误码对照

| 场景 | 错误码 |
|---|---|
| 导出被强制校验挡住 | `EXPORT_VALIDATION_FAILED` |
| 导出任务状态不允许执行/取消（非 `queued`） | `EXPORT_JOB_STATE_INVALID` |
| `field_map` 非法值 | `CSV_MAPPING_INVALID` |
| 编码不支持（CP1250 等非 UTF-8 字节） | `CSV_ENCODING_UNSUPPORTED` + 中文提示 |
| 文件超 50MB / 超 10,000 行 | `INPUT_INVALID` + 中文提示 |
| 重复列名 / 空列名 | `INPUT_INVALID` + 中文提示；空列名允许但跳过 |
| 单文件内 `EXTERNAL_ID` 重复 | `SYGNATURA_DUPLICATE` |

### 15.8 测试编号与归属（Phase 4）

- 4A（CSV 基础设施）：`columns.ts`、`field-map.ts`、`error-report.ts` 单元测试；不依赖官方模板。
- 4B（导入向导）：字段映射、编码/分隔符、错误报告、首次导入 create 日志。
- 4C（导出链路）：强制校验接线、`EXPORT_VALIDATION_FAILED`、`export_jobs`、`product_status='exported'`。
- 4D（离线包接线）：导出页把「导出离线包」与 CSV 并列；Phase 4 只写 `export_type='full'`（`base_last_seq=0`），`includes_assets` 由开关控制，`export_jobs.validation_snapshot.export_kind='pack'` 区分 CSV；**资产只收本地文件**（`file_path IS NULL` 的 URL 资产两种模式都不进包，`skipped_url_assets` 记跳过数并在概览提示）；包导入预览留 Phase 5；`.allegro-pack` 与 CSV 互不干扰；不新增交叉规则。