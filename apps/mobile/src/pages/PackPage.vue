<script setup lang="ts">
import { formatFieldLabel } from '@allegro/core/web'
import { IonButton, IonCard, IonCardContent, IonContent, IonPage } from '@ionic/vue'
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'

import { usePackStore } from '../stores/pack'

const store = usePackStore()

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
            <span class="section-title">导出离线包</span>
            <IonButton
              size="small"
              :disabled="!store.canExport || store.exporting"
              @click="store.exportAndShare()"
            >
              {{ store.exporting ? '生成中…' : '生成并分享' }}
            </IonButton>
          </div>
          <p class="muted">
            范围：未删除且状态为 ready / exported 的商品。移动端不持有图片二进制，导出的包
            <strong>只含元数据</strong>（<code>includes_assets=false</code>）。
          </p>
          <div v-if="store.exportPreview" class="stack">
            <div class="row">
              <span class="tag">候选 {{ store.exportPreview.candidate_count }}</span>
              <span class="tag">可导出 {{ store.exportPreview.products.length }}</span>
              <span class="tag">图片 {{ store.exportPreview.asset_count }}</span>
              <span class="tag">警告 {{ store.exportPreview.warnings.length }}</span>
            </div>
            <p v-if="store.blockedCount > 0" class="error">
              存在 {{ store.blockedCount }} 个阻断项，无法生成离线包：
              {{ store.exportPreview?.blocked[0]?.sygnatura }} —
              {{ store.exportPreview?.blocked[0]?.issues.map((issue) => issue.message).join('；') }}
            </p>
            <p v-else-if="store.exportPreview.candidate_count === 0" class="empty">没有可导出的商品。</p>
            <IonButton size="small" fill="outline" :disabled="store.loading" @click="store.refreshExportPreview()">
              重新校验
            </IonButton>
          </div>
          <ul v-if="store.exportResult" class="stack muted">
            <li>文件：{{ store.exportResult.file_name }}</li>
            <li>记录数：{{ store.exportResult.record_count }}（商品 {{ store.exportResult.product_count }}）</li>
            <li>sha256：{{ store.exportResult.sha256 }}</li>
            <li>{{ store.exportResult.shared ? '已交系统分享' : '已写入缓存目录，未分享' }}</li>
          </ul>
          <p class="muted">
            档案引用与类目参数不在移动端校验范围（两者都不随同步下发）；权威导出门在桌面。
          </p>
        </IonCardContent>
      </IonCard>

      <IonCard>
        <IonCardContent>
          <span class="section-title">导入离线包</span>
          <p class="muted">
            从缓存目录选择一个 <code>.allegro-pack</code>。先只读预览判定，确认后才写库；
            包内即使带图片，移动端也只导入元数据。
          </p>
          <p v-if="store.files.length === 0" class="empty">缓存目录内没有离线包。请先用系统「保存到文件」把包放进本应用缓存目录。</p>
          <div v-for="fileName in store.files" :key="fileName" class="row-between list-item">
            <span>{{ fileName }}</span>
            <IonButton size="small" fill="outline" :disabled="store.loading" @click="store.selectFile(fileName)">
              预览
            </IonButton>
          </div>

          <div v-if="store.preview" class="stack">
            <div class="row-between">
              <span class="title">{{ store.preview.file_name }}</span>
              <IonButton
                size="small"
                :disabled="!store.canImport || store.importing"
                @click="store.applyImport()"
              >
                {{ store.importing ? '导入中…' : '确认导入' }}
              </IonButton>
            </div>

            <p v-for="issue in store.preview.errors" :key="issue.code" class="error">
              {{ issue.code }}：{{ issue.message }}
            </p>

            <template v-if="store.preview.payload_ok">
              <div class="row">
                <span class="tag">新建 {{ store.preview.counts.create }}</span>
                <span class="tag">更新 {{ store.preview.counts.update }}</span>
                <span class="tag">冲突 {{ store.preview.counts.conflict }}</span>
                <span class="tag">跳过 {{ store.preview.counts.skip }}</span>
              </div>
              <p v-if="store.preview.manifest" class="muted">
                来自 {{ store.preview.manifest.device_id }}，导出于 {{ store.preview.manifest.created_at }}，
                校验和{{ store.preview.checksum_ok ? '一致' : '不一致' }}。
              </p>
              <p v-for="(warning, index) in store.preview.warnings" :key="`w-${index}`" class="muted">· {{ warning }}</p>
              <p v-if="store.hasConflicts" class="error">
                存在字段级冲突，导入后会阻塞同步。
                <RouterLink class="link" to="/sync/conflicts">去处理冲突</RouterLink>
              </p>

              <div v-for="row in store.preview.rows" :key="`${row.entity_type}:${row.entity_id}`" class="list-item">
                <div class="row-between">
                  <span>{{ row.key }}<span v-if="row.name"> · {{ row.name }}</span></span>
                  <span class="tag">{{ row.action }}</span>
                </div>
                <p v-if="row.fields.length > 0" class="muted">
                  {{ row.fields.map((field) => formatFieldLabel(field)).join('、') }}
                </p>
                <p v-if="row.reason" class="muted">{{ row.reason }}</p>
              </div>
            </template>
          </div>

          <div v-if="store.result" class="stack">
            <span class="section-title">导入结果</span>
            <div class="row">
              <span class="tag">写入字段 {{ store.result.applied_fields }}</span>
              <span class="tag">落盘图片 {{ store.result.written_asset_files }}</span>
              <span class="tag">冲突 {{ store.result.conflicts.length }}</span>
            </div>
            <p v-if="store.result.blocked" class="error">
              存在未解决冲突，同步已阻塞。
              <RouterLink class="link" to="/sync/conflicts">去处理冲突</RouterLink>
            </p>
            <p v-else class="notice">导入完成，同步未被阻塞。</p>
          </div>
        </IonCardContent>
      </IonCard>
    </IonContent>
  </IonPage>
</template>
