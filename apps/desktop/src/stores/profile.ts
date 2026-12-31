import { defineStore } from 'pinia'

import type { ProfileInput, ProfileRecord, ProfileType } from '../api'
import { unwrap } from '../util/ipc-result'

export const useProfileStore = defineStore('profile', {
  state: () => ({
    manufacturers: [] as ProfileRecord[],
    responsible: [] as ProfileRecord[],
    loading: false,
    error: '',
  }),
  actions: {
    async load(): Promise<void> {
      this.loading = true
      this.error = ''
      try {
        const [manufacturers, responsible] = await Promise.all([
          window.allegroAPI.listProfiles('manufacturer'),
          window.allegroAPI.listProfiles('responsible'),
        ])
        this.manufacturers = unwrap(manufacturers)
        this.responsible = unwrap(responsible)
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
      this.loading = false
    },
    async create(type: ProfileType, input: ProfileInput): Promise<ProfileRecord> {
      const created = unwrap(await window.allegroAPI.createProfile(type, input))
      await this.load()
      return created
    },
    async update(type: ProfileType, profileId: string, patch: Partial<ProfileInput>): Promise<ProfileRecord> {
      const next = unwrap(await window.allegroAPI.updateProfile(type, profileId, patch))
      await this.load()
      return next
    },
    async remove(type: ProfileType, profileId: string): Promise<void> {
      unwrap(await window.allegroAPI.deleteProfile(type, profileId))
      await this.load()
    },
  },
})
