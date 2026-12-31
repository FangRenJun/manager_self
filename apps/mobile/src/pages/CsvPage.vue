<script setup lang="ts">
import { formatFieldLabel } from '@allegro/core/web'
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonCheckbox,
  IonContent,
  IonInput,
  IonPage,
} from '@ionic/vue'
import { onMounted, ref } from 'vue'

import { useCsvStore } from '../stores/csv'
import { IMPORT_TARGET_OPTIONS } from '../util/csv-mapping'

const store = useCsvStore()
const mappingName = ref('')

function statusTag(status: string): string {
  if (status === 'ok') return '可导入'
  if (status === 'duplicate') return '重复跳过'
  if (status === 'conflict') return '已删除冲突'
  return '错误'
}

function targetDisplay(target: string | undefined): string {
  if (!target) return '（未映射）'
  if (target.startsWith('category_params.')) return `类目参数：${target.slice('category_params.'.length)}`
  return target
}

async function saveMapping(): Promise<void> {
  const name = mappingName.value.trim()
  if (!name) {
    store.error = '映射名称不能为空'
    return
  }
  if (await store.saveCurrentMapping(name)) mappingName.value = ''
}

onMounted(() => {
  void store.load()
})
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="store.notice" class="notice">{{ store.notice }}</p>

      <IonCard>
        <IonCardContent>
          <div class="row-between">
            <span class="section-title">导出 CSV</span>
            <IonButton
              size="small"
              :disabled="!store.canExport || store.exporting"
              @click="store.exportAndShare()"
            >
              {{ store.exporting ? '生成中…' : '生成并分享' }}
            </IonButton>
          </div>
          <p class="muted">勾选 ready 商品后生成 Allegro 导入模板（UTF-8 BOM + CRLF）。存在阻断项时不会产文件。</p>

          <p v-if="store.candidates.length === 0" class="empty">没有 ready 状态的商品可导出。</p>
          <div v-for="row in store.candidates" :key="row.product_id" class="row-between list-item">
            <IonCheckbox
              :checked="store.exportIds.includes(row.product_id)"
              :label="`${row.sygnatura} · ${row.name}`"
              @update:checked="(checked: boolean) => store.toggleExport(row.product_id, checked)"
            />
          </div>

          <div v-if="store.exportPreview" class="stack">
            <div class="row">
              <span class="tag">选中 {{ store.exportPreview.selected_count }}</span>
              <span class="tag">列 {{ store.exportPreview.columns.length }}</span>
              <span class="tag">警告 {{ store.exportPreview.warnings_count }}</span>
              <span class="tag">阻断 {{ store.exportBlockedCount }}</span>
            </div>
            <p v-if="store.exportBlockedCount > 0" class="error">
              阻断明细：
              <span v-for="item in store.exportPreview.blocked" :key="item.product_id" class="blocked-line">
                {{ item.sygnatura }} — {{ item.issues.map((issue) => issue.message).join('；') }}
              </span>
            </p>
            <div v-for="row in store.exportPreview.rows" :key="row.product_id" class="list-item">
              <div class="row-between">
                <span>{{ row.sygnatura }} · {{ row.name }}</span>
                <span class="tag">{{ row.blocked ? '阻断' : '通过' }}</span>
              </div>
            </div>
          </div>

          <ul v-if="store.exportResult" class="stack muted">
            <li>文件：{{ store.exportResult.fileName }}</li>
            <li>导出商品：{{ store.exportResult.exportedCount }}</li>
          </ul>
        </IonCardContent>
      </IonCard>

      <IonCard>
        <IonCardContent>
          <span class="section-title">导入 CSV</span>
          <p class="muted">从缓存目录选择 <code>.csv</code>。先解析表头并猜测列映射，确认后才逐行建商品；重复 EXTERNAL_ID 跳过、已删除的不复活。</p>

          <p v-if="store.csvFiles.length === 0" class="empty">缓存目录内没有 CSV 文件。请先用系统「保存到文件」把 CSV 放进本应用缓存目录。</p>
          <div v-for="fileName in store.csvFiles" :key="fileName" class="row-between list-item">
            <span>{{ fileName }}</span>
            <IonButton size="small" fill="outline" :disabled="store.loading" @click="store.selectCsv(fileName)">
              解析
            </IonButton>
          </div>

          <div v-if="store.inspect" class="stack">
            <div class="row-between">
              <span class="title">{{ store.inspect.file_name }}</span>
              <span class="tag">{{ store.inspect.total_rows }} 行 · {{ store.inspect.delimiter === ';' ? '分号' : '逗号' }}</span>
            </div>
            <p v-if="store.mappingNote" class="notice">{{ store.mappingNote }}</p>

            <div v-for="header in store.inspect.headers" :key="header" class="row-between map-row">
              <span class="map-header">{{ formatFieldLabel(header) }}</span>
              <select
                class="map-select"
                :value="store.fieldMap[header] ?? ''"
                @change="store.setTarget(header, ($event.target as HTMLSelectElement).value)"
              >
                <option value="">（未映射）</option>
                <option
                  v-for="option in IMPORT_TARGET_OPTIONS"
                  :key="option.value"
                  :value="option.value"
                >{{ option.label }}</option>
                <option
                  v-if="store.fieldMap[header]?.startsWith('category_params.')"
                  :value="store.fieldMap[header]"
                >{{ targetDisplay(store.fieldMap[header]) }}</option>
              </select>
            </div>

            <div class="row-between">
              <IonButton
                size="small"
                fill="outline"
                :disabled="store.loading"
                @click="store.runPreviewImport()"
              >
                预览导入
              </IonButton>
              <div class="row map-name-row">
                <IonInput v-model="mappingName" placeholder="映射名称" />
                <IonButton size="small" fill="outline" @click="saveMapping()">保存映射</IonButton>
              </div>
            </div>

            <div v-if="store.mappings.length > 0" class="stack">
              <span class="section-title">历史映射</span>
              <div v-for="mapping in store.mappings" :key="mapping.mapping_id" class="row-between list-item">
                <span>{{ mapping.name }}</span>
                <div class="row">
                  <IonButton size="small" fill="outline" @click="store.useMapping(mapping.mapping_id)">套用</IonButton>
                  <IonButton size="small" fill="outline" @click="store.removeMapping(mapping.mapping_id)">删除</IonButton>
                </div>
              </div>
            </div>

            <div v-if="store.templates.length > 0" class="row map-name-row">
              <span class="muted">补空模板：</span>
              <select class="map-select" :value="store.applyTemplateId" @change="store.applyTemplateId = ($event.target as HTMLSelectElement).value">
                <option value="">不套用</option>
                <option v-for="tpl in store.templates" :key="tpl.template_id" :value="tpl.template_id">
                  {{ tpl.name }}
                </option>
              </select>
            </div>

            <div v-if="store.importPreview" class="stack">
              <div class="row-between">
                <div class="row">
                  <span class="tag">可导入 {{ store.importPreview.total - store.importPreview.error_count - store.importPreview.duplicate_count - store.importPreview.conflict_count }}</span>
                  <span class="tag">错误 {{ store.importPreview.error_count }}</span>
                  <span class="tag">重复 {{ store.importPreview.duplicate_count }}</span>
                  <span class="tag">冲突 {{ store.importPreview.conflict_count }}</span>
                </div>
                <IonButton
                  size="small"
                  :disabled="store.importing"
                  @click="store.runImport()"
                >
                  {{ store.importing ? '导入中…' : '确认导入' }}
                </IonButton>
              </div>
              <div v-for="row in store.importPreview.preview_rows" :key="row.row" class="list-item">
                <div class="row-between">
                  <span>行 {{ row.row }}：{{ row.sygnatura || '—' }} · {{ row.name || '—' }}</span>
                  <span class="tag">{{ statusTag(row.status) }}</span>
                </div>
                <p v-for="(issue, index) in row.issues" :key="`i-${row.row}-${index}`" class="muted">
                  · {{ issue.message }}
                </p>
              </div>
              <p v-if="store.importPreview.total > store.importPreview.preview_rows.length" class="muted">
                仅展示前 {{ store.importPreview.preview_rows.length }} 行，共 {{ store.importPreview.total }} 行。
              </p>
            </div>

            <div v-if="store.commitResult" class="stack">
              <span class="section-title">导入结果</span>
              <div class="row">
                <span class="tag">新建 {{ store.commitResult.created }}</span>
                <span class="tag">跳过 {{ store.commitResult.failed }}</span>
              </div>
              <p v-for="(err, index) in store.commitResult.errors.slice(0, 20)" :key="`e-${index}`" class="muted">
                · 行 {{ err.row }} {{ err.code }}：{{ err.message }}
              </p>
              <IonButton v-if="store.errorReport" size="small" fill="outline" @click="store.shareErrorReport()">
                分享错误清单（{{ store.errorReport.fileName }}）
              </IonButton>
            </div>
          </div>
        </IonCardContent>
      </IonCard>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.map-row {
  gap: 12px;
}

.map-header {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.map-select {
  max-width: 46%;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--ion-color-medium, #9d9d9d);
  background: var(--ion-card-background, #fff);
}

.map-name-row {
  gap: 8px;
  align-items: center;
}

.blocked-line {
  display: block;
}
</style>
