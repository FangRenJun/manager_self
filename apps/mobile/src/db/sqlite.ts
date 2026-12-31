/**
 * 移动端 SQLite 访问层：与桌面 `node:sqlite` 的 `DatabaseSync` 保持同形的最小异步子集
 * （`execute` / `query` / `run` / `transaction`），让 core 的校验、合并、标签逻辑原样复用。
 *
 * 实现有两份：生产用 `capacitorDb.ts`（`@capacitor-community/sqlite`），
 * 测试用 `tests/helpers/nodeDb.ts`（Node 内置 `node:sqlite`）。
 */
export interface RunResult {
  changes: number
  lastId: number
}

export interface MobileDb {
  /** 执行不带参数的语句（DDL、PRAGMA、多语句脚本）。 */
  execute(sql: string): Promise<void>
  /** 查询多行；`PRAGMA` 之类返回列的结果同样走这里。 */
  query(sql: string, params?: unknown[]): Promise<Record<string, unknown>[]>
  /** 写入并返回受影响行数。 */
  run(sql: string, params?: unknown[]): Promise<RunResult>
  /** 事务包装；内部抛错回滚。 */
  transaction<T>(work: () => Promise<T>): Promise<T>
}
