import { importErrorFileName } from '@allegro/core/csv'
import type { ProductTemplate } from '@allegro/core'
import { defineStore } from 'pinia'

import type {
  CsvDelimiter,
  CsvEncoding,
  CsvInspectResult,
  ImportCommitResult,
  ImportMappingRecord,
  ImportPreviewResult,
  ImportRowIssue,
  ImportSourceInput,
} from '../api'
import {
  guessFieldMap,
  mappingMatchesSignature,
  missingRequiredTargets,
  toPlainFieldMap,
} from '../util/csv-import'
import { unwrap } from '../util/ipc-result'

export type ImportStep = 1 | 2 | 3 | 4

export const useImportStore = defineStore('import', {
  state: () => ({
    /** 纯 UI 状态：文件、映射、预览与结果都不跨页面复用。 */
    step: 1 as ImportStep,
    filePath: '',
    encoding: null as CsvEncoding | null,
    delimiter: null as CsvDelimiter | null,
    detected: null as CsvInspectResult | null,
    headers: [] as string[],
    headerSignature: [] as string[],
    fieldMap: {} as Record<string, string>,
    mappingId: null as string | null,
    mappingName: '',
    mappings: [] as ImportMappingRecord[],
    templates: [] as ProductTemplate[],
    applyTemplate: false,
    applyTemplateId: null as string | null,
    preview: null as ImportPreviewResult | null,
    result: null as ImportCommitResult | null,
    inspecting: false,
    previewing: false,
    committing: false,
    savingMapping: false,
    error: '',
  }),
  getters: {
    missingTargets: (state) => missingRequiredTargets(state.fieldMap),
    canPreview: (state) =>
      state.headers.length > 0 && missingRequiredTargets(state.fieldMap).length === 0,
  },
  actions: {
    async loadMappings(): Promise<void> {
      try {
        this.mappings = unwrap(await window.allegroAPI.listMappings())
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
    },
    async loadTemplates(): Promise<void> {
      try {
        this.templates = unwrap(await window.allegroAPI.listTemplates())
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
    },
    async pickFile(): Promise<void> {
      this.error = ''
      try {
        const filePath = unwrap(await window.allegroAPI.openCsvDialog())
        if (!filePath) return
        this.filePath = filePath
        this.encoding = null
        this.delimiter = null
        this.mappingId = null
        this.mappingName = ''
        this.preview = null
        this.result = null
        this.step = 1
        await this.inspect()
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
    },
    async inspect(): Promise<void> {
      if (!this.filePath) return
      this.inspecting = true
      this.error = ''
      try {
        const result = unwrap(
          await window.allegroAPI.inspectCsv({
            filePath: this.filePath,
            delimiter: this.delimiter ?? undefined,
          }),
        )
        this.detected = result
        this.encoding = result.encoding
        this.delimiter = result.delimiter
        this.headers = [...result.headers]
        this.headerSignature = [...result.header_signature]
        this.preview = null
        const matched = this.mappings.find((mapping) =>
          mappingMatchesSignature(mapping, this.headerSignature),
        )
        if (matched) this.applyMapping(matched)
        else if (!this.mappingId) this.fieldMap = guessFieldMap(this.headers)
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.inspecting = false
      }
    },
    applyMapping(mapping: ImportMappingRecord): void {
      this.mappingId = mapping.mapping_id
      this.mappingName = mapping.name
      this.encoding = mapping.encoding
      this.delimiter = mapping.delimiter
      this.fieldMap = { ...mapping.field_map }
      this.preview = null
    },
    async setDelimiter(delimiter: CsvDelimiter): Promise<void> {
      this.delimiter = delimiter
      await this.inspect()
    },
    sourceInput(): ImportSourceInput {
      return {
        filePath: this.filePath,
        delimiter: this.delimiter ?? undefined,
        fieldMap: toPlainFieldMap(this.fieldMap),
        applyTemplateId: this.applyTemplate ? this.applyTemplateId : null,
      }
    },
    async previewImport(limit = 50): Promise<void> {
      if (!this.canPreview) return
      this.previewing = true
      this.error = ''
      try {
        this.preview = unwrap(
          await window.allegroAPI.previewImport({ ...this.sourceInput(), limit }),
        )
        this.step = 3
      } catch (error) {
        this.preview = null
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.previewing = false
      }
    },
    async saveMapping(name: string): Promise<void> {
      this.savingMapping = true
      this.error = ''
      try {
        const saved = unwrap(
          await window.allegroAPI.saveMapping({
            mappingId: this.mappingId,
            name,
            encoding: this.encoding ?? 'utf-8',
            delimiter: this.delimiter ?? ',',
            headerSignature: [...this.headerSignature],
            fieldMap: toPlainFieldMap(this.fieldMap),
          }),
        )
        this.mappingId = saved.mapping_id
        this.mappingName = saved.name
        await this.loadMappings()
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.savingMapping = false
      }
    },
    async commit(): Promise<void> {
      this.committing = true
      this.error = ''
      try {
        this.result = unwrap(await window.allegroAPI.commitImport(this.sourceInput()))
        this.step = 4
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.committing = false
      }
    },
    async saveErrorReport(): Promise<string | null> {
      const issues: ImportRowIssue[] = (this.result?.errors ?? []).map((issue) => ({
        row: Number(issue.row),
        csv_column: String(issue.csv_column ?? ''),
        field: issue.field ?? null,
        code: String(issue.code),
        message: String(issue.message),
        raw_value: String(issue.raw_value ?? ''),
      }))
      try {
        const filePath = unwrap(await window.allegroAPI.saveCsvDialog(importErrorFileName()))
        if (!filePath) return null
        unwrap(await window.allegroAPI.saveImportErrorReport({ filePath, issues }))
        return filePath
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
        return null
      }
    },
    reset(): void {
      this.$reset()
    },
  },
})
