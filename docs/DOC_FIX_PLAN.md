# DOC_FIX_PLAN.md

> 目的：修复 Vibe Coding 复核指出的 A1–A8 高优先级问题与关键中优先级问题，使 00–03 四份文档自洽，可进入 Phase 1 编码。
> 范围：只改根目录 `00_SYSTEM_PROMPT.md`、`01_PRODUCT_SPEC.md`、`02_TECH_SPEC.md`、`03_IMPLEMENTATION_PLAN.md`。
> `DOC_PATCH.md`、`PHASE1_CORE_DESIGN.md` 标记为历史，不再作为实现输入。

## 一、已锁定决策（A3/A4/A5）

| 项 | 决策 |
|---|---|
| A3 合并 base | 新增 `entity_field_snapshots(entity_type, entity_id, field, peer_device_id, base_value, updated_at)`；同步合并完成后更新；首次无快照时 base 视为“对端未修改”，走单边合并 |
| A4 删除 | 软删除：`products`/`assets` 增加 `deleted_at TEXT`；删除写 `change_logs(action='delete', field='deleted_at')`；同步按字段级合并；`deleted_at IS NOT NULL` 的商品不进入导出与桌面列表 |
| A5 日志 | 新建、CSV 首次导入、状态变更、软删除都写 `change_logs`；仅纯系统字段自动更新（`updated_at`、快照写入）不写日志 |

## 二、高优先级修复映射

| 项 | 修改位置 |
|---|---|
| A1 允许字段三层拆分 | 02 §4 常量 + §6.2；01 §6.2 |
| A2 assets 补 checksum/size | 02 §5 DDL + §6 新增 6.9 `assets`；01 §4.5 |
| A3 共识快照 | 02 §5 新增 DDL + §12 合并引擎；01 §7.1 |
| A4 软删除 | 02 §5 DDL + §8.3 + §12；01 §4.1/§4.5/§7.1/§7.2/§8/§11 |
| A5 日志规则 | 01 §7.1 重写；02 §12 补充 |
| A6 SYSTEM_FIELDS 统一 8 项（含 `deleted_at`） | 02 §4 已改；PHASE1_CORE_DESIGN 标记历史 |
| A7 DOC_PATCH 失效 | DOC_PATCH 顶部标记历史 |
| A8 01 双源去重 | 01 附录 A 精简，保留 A.1 速查 + A.2 完整；A.3–A.7 改为指向正文 |

## 三、中优先级关键项

| 项 | 处理 |
|---|---|
| 02 缺校验/合并两章 | 新增 §11 校验模块、§12 合并引擎 |
| `price` 判等 | 一律用 `price_minor` 整数；领域 `price` 仅读写层转换 |
| seq 水位 | `last_sent_seq` 本机 seq 空间已推送；`last_received_seq` 对端 seq 空间已接收；不跨空间比较；`base_last_seq` 属导出方 seq 空间 |
| 同步资产清单字段 | `GET /sync/manifest` 的 `assets` 补 `sort_order`/`is_thumbnail`/`is_ai_generated`/`needs_ai_watermark` |
| 实体级冲突 | 约定 `conflict_logs.field = '__entity__'` 表示实体级冲突（双创建、delete vs update） |
| `requires_manual_confirm=false` | 不豁免人工确认；00 硬约束 9 是底线 |
| CP1250 / field_map / 快照失效 / code_counters template 约束 | 在对应章节补一句说明 |

## 四、低优先级清理

- 02 §10 “01 硬约束 12” → “00 硬约束 12”
- 02 §4 `TEMPLATE_FORBIDDEN_FIELDS` 注释去重
- 01 §4.6 类目参数、§10 CSV 加 CP1250 说明（Phase 4 才实现）
- `allegro-sync://` 协议说明补入 02 §8.1
- 建表顺序说明保留

## 五、执行顺序

1. 00：小改硬约束 12
2. 01：§4、§6.2、§7、§8、§11、附录 A
3. 02：§4 常量、§5 DDL、§6 新增 6.9、§7 对齐、§8 manifest、§10 修正、新增 §11/§12
4. 03：Phase 1/2/4/5 验收补充
5. 标记 DOC_PATCH / PHASE1_CORE_DESIGN 为历史

## 六、回归复核修复摘要（H1–H3 / C1–C10）

| 问题 | 修复位置 | 结论 |
|---|---|---|
| H1 删除 vs 更新粒度矛盾 | 00 硬约束 12；01 §7.2/§7.3/§11；02 §8.3/§10/§12.2；03 Phase 5 | 已修复：`deleted_at` 字段级合并；一方删除 + 另一方改非 `deleted_at` 字段 → 实体级 `__entity__` |
| H2 `checksum` 格式不一致 | 01 §4.5；02 §6.9/§7/§8.2/§8.5 | 已修复：资产列、pack、同步请求/响应、`x-checksum` 统一 64 位裸 hex |
| H3 模板禁区错误码三源 | 01 §6.2；02 §4/§11.2/§13；03 Phase 1 | 已修复：`FORBIDDEN_FIELD`（键禁区）/ `FORBIDDEN_DEFAULT`（defaults 禁区）/ `POLICY_NOT_ALLOWED`（策略越界）/ `UNKNOWN_FIELD`（未知键）职责唯一 |
| C1 `sygnatura_digits` 契约 | 01 §6.2/§6.4；02 §6.2/§11.2/§11.3/§13；03 Phase 1 | 已修复：1–10 正整数、默认 6；新增 `TEMPLATE_DEFAULTS_INVALID`；counter 行以自身 `digits` 为准、模板修改不回写 |
| C2 函数入参占位 + `match_rules` 弱类型 | 02 §11.1/§13 | 已修复：补齐 `resolveSygnatura`/`allocateSygnatura` 入参，新增 `TemplateMatchRules` |
| C3 `sort_order` 新旧规则并存 | 01 §4.5；02 §5/§6.9 | 已修复：新增 `MAX+1`（含已删除行）、删除不重排、调序用临时负数重写 `0..n-1` |
| C4 `__entity__` 语义与载荷 | 01 §7.1；02 §8.2/§12.2；03 Phase 5 | 已修复：`create`（`old_value=null`、`new_value={ sygnatura }`）与 `update`（实体级冲突）两分支；接收端分别走新建合并/冲突 |
| C5 拉取通道未排除 `source='remote'` | 02 §8.2 | 已修复：`changes` 列表排除 `source='remote'` |
| C6 三个错误码无触发条件 | 02 §11.2/§11.3 | 已修复：补 `TEMPLATE_PROFILE_REF_INVALID`、`TEMPLATE_PRIORITY_INVALID`、`CATEGORY_CHANGED_PARAMS_STALE` 触发条件与矩阵行 |
| C7 `base_last_seq` 语义 | 02 §8.3；01 §7.2 | 延后：Phase 5 前定稿 |
| C8 CSV 编码阶段错误 / CP1250 | 01 §10 | 已修复：01 §10 改为“Phase 4 要求 UTF-8/BOM，可扩展 CP1250”；02 §5 编码 CHECK 仍为 utf-8/utf-8-bom，CP1250 落地时需迁移 |
| C9 manifest `assets` 增量/分页 | 02 §8.2 | 延后：Phase 5 前定稿 |
| C10 `requires_manual_confirm` 行为 | 01 §4.4 | 延后：Phase 4/5 前定稿 |

本轮同时修复：02 §2 目录树补 `labels/`、03 Phase 1 范围补标签字典、02 §14 补标签、`validateTemplate`/`checkCategoryChange` 上下文与 `defsByCategory`、`TEMPLATE_PROFILE_REF_INVALID` 措辞、01 §12.4 枚举补齐与暂定注记、01 §7.1 新建日志载荷、01 §10 编码阶段；其余低危项仍待处理。

---

## 七、Phase 1 完成记录

| 阶段 | 范围 | 测试文件与用例 |
|---|---|---|
| 1A 契约层 | workspace、`enums/`、`types/`、`src/constants.ts`、`schemas/`、`db/`（DDL + 迁移） | `enums` 6、`schemas` 36、`ddl` 12 = 54 |
| 1B 校验层 | `validation/`（价格、商品、类目参数、资产、模板、导出、状态机、编号、编号服务）、`labels/` | `price` 5、`sygnatura` 11、`labels` 6、`product.validation` 10、`category-param` 6、`asset.validation` 5、`status-machine` 4、`template.validation` 18、`export.validation` 6 = 71 |
| 1C 合并与包 | `merge/`（字段、实体、冲突、解决）、`pack/`（格式、校验和、写、读） | `merge.field` 9、`merge.entity` 6、`pack` 11 = 26 |
| 收尾 | `src/index.ts` barrel、全量 typecheck 与测试、依赖审计 | `tsc --noEmit` 0 错误；**151 通过 / 151** |

**实现偏差与结论**

1. `better-sqlite3` → DDL 测试使用 Node 内置 `node:sqlite`（Node ≥ 22.13）；运行时驱动待 Phase 2 桌面打包阶段确定（02 §3.4）。
2. `node:crypto` 保留为 `packages/core/src` 唯一平台特例，且仅经 `Sha256Fn` 注入点使用；`computeChecksum`/`writeAllegroPack`/`readAllegroPack` 均支持 `hashFn`，Phase 5 移动端注入纯 JS sha256，签名不变。
3. `INPUT_INVALID` 保留为创建入参结构/禁止键的兜底错误码（02 §11.2、§13，01 §11-19，03 Phase 1 验收）。
4. `code_counters` 以 `current_seq > 0` 判定“已有行”：新建取模板 `defaults.sygnatura_digits`，已有行以行内 `digits` 为准并忽略入参，模板修改不回写（02 §6.6、§11.1）。
5. `validateAssets` 不带 `stage`，资产 issue 固定 `error`，`draft` 阶段 warning 由调用层映射（02 §11.3）。
6. `writeAllegroPack` 增加可选 `assets` 二进制入参与 `Sha256Fn`；`includes_assets=true` 时缺资产或路径与 `payload.assets` 的 `asset_id` 不匹配抛 `PackContractError`（02 §7）。