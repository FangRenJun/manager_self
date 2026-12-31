import { defineStore } from 'pinia'
import { ref } from 'vue'

import { getAppDb } from '../db/appDb'
import {
  createProfile,
  createSafetyTemplate,
  deleteProfile,
  deleteSafetyTemplate,
  listProfiles,
  listSafetyTemplatesFull,
  updateProfile,
  updateSafetyTemplate,
} from '../repositories/profiles'
import type {
  ProfileInput,
  ProfileRecord,
  ProfileType,
  SafetyInfoInput,
  SafetyInfoTemplate,
} from '../repositories/profiles'
import { getIdentity } from '../sync/identity'

export const useProfilesStore = defineStore('profiles', () => {
  const manufacturers = ref<ProfileRecord[]>([])
  const responsiblePersons = ref<ProfileRecord[]>([])
  const safetyTemplates = ref<SafetyInfoTemplate[]>([])
  const loading = ref(false)
  const error = ref('')

  async function load(): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      const db = await getAppDb()
      manufacturers.value = await listProfiles(db, 'manufacturer')
      responsiblePersons.value = await listProfiles(db, 'responsible')
      safetyTemplates.value = await listSafetyTemplatesFull(db)
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '加载档案失败'
    } finally {
      loading.value = false
    }
  }

  async function create(type: ProfileType, input: ProfileInput): Promise<boolean> {
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await createProfile(db, type, input, identity.device_id)
      await load()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '新建档案失败'
      return false
    }
  }

  async function update(type: ProfileType, profileId: string, patch: Partial<ProfileInput>): Promise<boolean> {
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await updateProfile(db, type, profileId, patch, identity.device_id)
      await load()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '保存档案失败'
      return false
    }
  }

  async function remove(type: ProfileType, profileId: string): Promise<boolean> {
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await deleteProfile(db, type, profileId, identity.device_id)
      await load()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '删除档案失败'
      return false
    }
  }

  async function createSafety(input: SafetyInfoInput): Promise<boolean> {
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await createSafetyTemplate(db, input, identity.device_id)
      await load()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '新建安全模板失败'
      return false
    }
  }

  async function updateSafety(templateId: string, patch: Partial<SafetyInfoInput>): Promise<boolean> {
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await updateSafetyTemplate(db, templateId, patch, identity.device_id)
      await load()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '保存安全模板失败'
      return false
    }
  }

  async function removeSafety(templateId: string): Promise<boolean> {
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await deleteSafetyTemplate(db, templateId, identity.device_id)
      await load()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '删除安全模板失败'
      return false
    }
  }

  return {
    manufacturers,
    responsiblePersons,
    safetyTemplates,
    loading,
    error,
    load,
    create,
    update,
    remove,
    createSafety,
    updateSafety,
    removeSafety,
  }
})
