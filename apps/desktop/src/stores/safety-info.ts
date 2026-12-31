import { defineStore } from 'pinia'

import type { SafetyInfoInput, SafetyInfoTemplate } from '../api'
import { unwrap } from '../util/ipc-result'

export const useSafetyInfoStore = defineStore('safety-info', {
  state: () => ({
    templates: [] as SafetyInfoTemplate[],
    loading: false,
    error: '',
  }),
  actions: {
    async load(): Promise<void> {
      this.loading = true
      this.error = ''
      try {
        this.templates = unwrap(await window.allegroAPI.listSafetyInfoTemplates())
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
      this.loading = false
    },
    async create(input: SafetyInfoInput): Promise<SafetyInfoTemplate> {
      const created = unwrap(await window.allegroAPI.createSafetyInfoTemplate(input))
      await this.load()
      return created
    },
    async update(templateId: string, patch: Partial<SafetyInfoInput>): Promise<SafetyInfoTemplate> {
      const next = unwrap(await window.allegroAPI.updateSafetyInfoTemplate(templateId, patch))
      await this.load()
      return next
    },
    async remove(templateId: string): Promise<void> {
      unwrap(await window.allegroAPI.deleteSafetyInfoTemplate(templateId))
      await this.load()
    },
  },
})
