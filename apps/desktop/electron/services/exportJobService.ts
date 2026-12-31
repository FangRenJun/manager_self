import { writeFileSync } from 'node:fs'
import { basename } from 'node:path'

import type { DatabaseSync } from 'node:sqlite'

import { assertTransition } from '@allegro/core'
import type { ExportJob } from '@allegro/core'

import { assertExportSize, evaluateExport, serializeExportCsv } from './csvExportService'
import { ServiceError } from './errors'
import { logFieldChange } from './logService'

export interface ExportStartInput {
  productIds: string[]
  /** 用户选择的完整保存路径（默认文件名由 `exportFileName()` 提供）。 */
  filePath: string
}

interface ExportSnapshot {
  product_ids: string[]
  selected_count: number
  warnings_count: number
  target_path: string
  warnings: unknown[]
  blocked: unknown[]
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function mapExportJobRow(row: Record<string, unknown>): ExportJob {
  return {
    job_id: String(row.job_id),
    file_name: String(row.file_name),
    file_path: String(row.file_path ?? ''),
    template_id: (row.template_id as string | null) ?? null,
    template_version: row.template_version === null || row.template_version === undefined ? null : Number(row.template_version),
    selected_count: Number(row.selected_count),
    warnings_count: Number(row.warnings_count),
    status: row.status as ExportJob['status'],
    error_message: (row.error_message as string | null) ?? null,
    validation_snapshot: parseJson(row.validation_snapshot),
    created_at: String(row.created_at),
    finished_at: (row.finished_at as string | null) ?? null,
  }
}

export function getExportJob(db: DatabaseSync, jobId: string): ExportJob | null {
  const row = db.prepare('SELECT * FROM export_jobs WHERE job_id = ?').get(jobId) as
    | Record<string, unknown>
    | undefined
  return row ? mapExportJobRow(row) : null
}

export function listExportJobs(db: DatabaseSync, limit = 50): ExportJob[] {
  const rows = db
    .prepare('SELECT * FROM export_jobs ORDER BY created_at DESC, job_id DESC LIMIT ?')
    .all(Math.min(200, Math.max(1, limit))) as Array<Record<string, unknown>>
  return rows.map(mapExportJobRow)
}

/** `queued`：校验通过后先落任务行；阻断时不建任务（不产文件）。 */
export function createExportJob(db: DatabaseSync, input: ExportStartInput): ExportJob {
  const targetPath = String(input.filePath ?? '').trim()
  if (targetPath.length === 0) throw new ServiceError('INPUT_INVALID', '请先选择保存位置')

  const evaluation = evaluateExport(db, input.productIds)
  if (evaluation.blocked.length > 0) {
    throw new ServiceError('EXPORT_VALIDATION_FAILED', '导出校验未通过，存在阻断项', evaluation.issues)
  }
  assertExportSize(evaluation, serializeExportCsv(evaluation))

  const now = new Date().toISOString()
  const snapshot: ExportSnapshot = {
    product_ids: evaluation.products.map((product) => product.product_id),
    selected_count: evaluation.products.length,
    warnings_count: evaluation.warnings_count,
    target_path: targetPath,
    warnings: evaluation.warnings,
    blocked: [],
  }
  const job: ExportJob = {
    job_id: `job_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    file_name: basename(targetPath),
    file_path: '',
    template_id: null,
    template_version: null,
    selected_count: evaluation.products.length,
    warnings_count: evaluation.warnings_count,
    status: 'queued',
    error_message: null,
    validation_snapshot: snapshot,
    created_at: now,
    finished_at: null,
  }

  db.prepare(
    `INSERT INTO export_jobs
      (job_id, file_name, file_path, template_id, template_version, selected_count, warnings_count,
       status, error_message, validation_snapshot, created_at, finished_at)
     VALUES (?, ?, ?, NULL, NULL, ?, ?, 'queued', NULL, ?, ?, NULL)`,
  ).run(
    job.job_id,
    job.file_name,
    job.file_path,
    job.selected_count,
    job.warnings_count,
    JSON.stringify(snapshot),
    job.created_at,
  )

  return job
}

/** `queued` → `running` → `succeeded`/`failed`；成功后只处理未删除且通过校验的商品。 */
export function executeExportJob(db: DatabaseSync, jobId: string, deviceId: string): ExportJob {
  const job = getExportJob(db, jobId)
  if (!job) throw new ServiceError('ENTITY_NOT_FOUND', `导出任务不存在：${jobId}`)
  if (job.status !== 'queued') {
    throw new ServiceError('EXPORT_JOB_STATE_INVALID', `任务状态不可执行：${job.status}`)
  }

  const snapshot = (job.validation_snapshot ?? {}) as Partial<ExportSnapshot>
  const productIds = Array.isArray(snapshot.product_ids) ? snapshot.product_ids.map((id) => String(id)) : []
  const targetPath = typeof snapshot.target_path === 'string' && snapshot.target_path.length > 0
    ? snapshot.target_path
    : job.file_name

  db.prepare("UPDATE export_jobs SET status = 'running' WHERE job_id = ?").run(jobId)
  let inTransaction = false
  try {
    const evaluation = evaluateExport(db, productIds)
    if (evaluation.blocked.length > 0) {
      throw new ServiceError('EXPORT_VALIDATION_FAILED', '导出校验未通过，存在阻断项', evaluation.issues)
    }
    const csv = serializeExportCsv(evaluation)
    assertExportSize(evaluation, csv)

    const now = new Date().toISOString()
    db.exec('BEGIN')
    inTransaction = true
    writeFileSync(targetPath, csv, 'utf8')

    for (const product of evaluation.passed) {
      const transition = assertTransition(product.product_status, 'exported', product)
      if (!transition.ok) {
        const first = transition.issues[0]
        throw new ServiceError(
          first?.code ?? 'STATUS_TRANSITION_INVALID',
          first?.message ?? '状态迁移不允许',
          transition.issues,
        )
      }
      db.prepare("UPDATE products SET product_status = 'exported', updated_at = ? WHERE product_id = ?").run(
        now,
        product.product_id,
      )
      logFieldChange(db, {
        entity_type: 'product',
        entity_id: product.product_id,
        field: 'product_status',
        action: 'update',
        old_value: product.product_status,
        new_value: 'exported',
        device_id: deviceId,
        source: 'desktop',
        changed_at: now,
      })
    }

    db.prepare(
      "UPDATE export_jobs SET status = 'succeeded', file_path = ?, error_message = NULL, finished_at = ? WHERE job_id = ?",
    ).run(targetPath, now, jobId)
    db.exec('COMMIT')
    inTransaction = false
  } catch (error) {
    if (inTransaction) db.exec('ROLLBACK')
    db.prepare(
      "UPDATE export_jobs SET status = 'failed', error_message = ?, finished_at = ? WHERE job_id = ?",
    ).run(error instanceof Error ? error.message : String(error), new Date().toISOString(), jobId)
    throw error
  }

  return getExportJob(db, jobId) as ExportJob
}

/** 取消只改任务状态，不产文件、不改商品状态。 */
export function cancelExportJob(db: DatabaseSync, jobId: string): ExportJob {
  const job = getExportJob(db, jobId)
  if (!job) throw new ServiceError('ENTITY_NOT_FOUND', `导出任务不存在：${jobId}`)
  if (job.status !== 'queued' && job.status !== 'running') {
    throw new ServiceError('EXPORT_JOB_STATE_INVALID', `任务已结束，无法取消：${job.status}`)
  }

  db.prepare("UPDATE export_jobs SET status = 'cancelled', finished_at = ? WHERE job_id = ?").run(
    new Date().toISOString(),
    jobId,
  )
  return getExportJob(db, jobId) as ExportJob
}

export function runExport(db: DatabaseSync, input: ExportStartInput, deviceId: string): ExportJob {
  const job = createExportJob(db, input)
  return executeExportJob(db, job.job_id, deviceId)
}
