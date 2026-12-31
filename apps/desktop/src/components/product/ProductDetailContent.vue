<script setup lang="ts">
import { formatEnumOption } from '@allegro/core/labels'

import type { ProductDetail } from '../../api'
import { sanitizeHtml } from '../../util/sanitize'
import { describeSafetyInfo } from '../../util/gpsr'
import FieldLabel from '../common/FieldLabel.vue'

defineProps<{ detail: ProductDetail }>()

const basicFields = ['sygnatura', 'name', 'brand', 'gtin', 'price', 'stock', 'category_path', 'product_status']
const safetyFields = ['safety_info', 'safety_info_confirmed']
const profileFields = ['manufacturer_profile_id', 'responsible_person_profile_id']
</script>

<template>
  <div class="flex flex-col gap-5">
    <section>
      <h3 class="mb-2 text-sm font-semibold text-neutral-700">基本信息</h3>
      <dl class="grid grid-cols-[220px_1fr] gap-y-2 text-sm">
        <template v-for="field in basicFields" :key="field">
          <dt class="text-neutral-500"><FieldLabel :field="field" /></dt>
          <dd class="text-neutral-800">
            <template v-if="field === 'product_status'">
              {{ formatEnumOption('product_status', detail.product.product_status) }}
            </template>
            <template v-else-if="field === 'price'">
              {{ detail.product.price === null ? '—' : detail.product.price.toFixed(2) }}
            </template>
            <template v-else>
              {{ (detail.product as unknown as Record<string, unknown>)[field] ?? '—' }}
            </template>
          </dd>
        </template>
      </dl>
    </section>

    <section>
      <h3 class="mb-2 text-sm font-semibold text-neutral-700">描述</h3>
      <p v-if="!detail.product.description" class="text-sm text-neutral-500">—</p>
      <div
        v-else
        class="prose prose-sm max-w-none text-neutral-800"
        v-html="sanitizeHtml(detail.product.description)"
      />
    </section>

    <section>
      <h3 class="mb-2 text-sm font-semibold text-neutral-700">安全与合规</h3>
      <dl class="grid grid-cols-[220px_1fr] gap-y-2 text-sm">
        <template v-for="field in safetyFields" :key="field">
          <dt class="text-neutral-500"><FieldLabel :field="field" /></dt>
          <dd class="text-neutral-800">
            <template v-if="field === 'safety_info_confirmed'">
              <span :class="detail.product.safety_info_confirmed ? 'text-green-700' : 'text-amber-600'">
                {{ detail.product.safety_info_confirmed ? '已确认' : '未确认' }}
              </span>
            </template>
            <template v-else>{{ describeSafetyInfo(detail.product.safety_info) }}</template>
          </dd>
        </template>
      </dl>
    </section>

    <section>
      <h3 class="mb-2 text-sm font-semibold text-neutral-700">档案引用</h3>
      <dl class="grid grid-cols-[220px_1fr] gap-y-2 text-sm">
        <template v-for="field in profileFields" :key="field">
          <dt class="text-neutral-500"><FieldLabel :field="field" /></dt>
          <dd class="text-neutral-800">
            {{ (detail.product as unknown as Record<string, unknown>)[field] ?? '—' }}
          </dd>
        </template>
      </dl>
    </section>

    <section>
      <h3 class="mb-2 text-sm font-semibold text-neutral-700">图片（{{ detail.assets.length }} / 16）</h3>
      <p v-if="detail.assets.length === 0" class="text-sm text-neutral-500">暂无图片（Phase 2B-2 支持上传）</p>
      <ul v-else class="list-disc pl-5 text-sm text-neutral-700">
        <li v-for="asset in detail.assets" :key="asset.asset_id">
          {{ asset.asset_id }}（排序 {{ asset.sort_order }}<span v-if="asset.is_thumbnail">，缩略图</span>）
        </li>
      </ul>
    </section>

    <section>
      <h3 class="mb-2 text-sm font-semibold text-neutral-700">变更记录（最近 20 条）</h3>
      <p v-if="detail.changeLogs.length === 0" class="text-sm text-neutral-500">暂无变更记录</p>
      <ul v-else class="flex flex-col gap-1 text-sm text-neutral-700">
        <li v-for="log in detail.changeLogs" :key="log.change_id">
          <span class="text-neutral-500">{{ log.changed_at }}</span>
          <span class="mx-2">·</span>
          <FieldLabel :field="log.field" />
          <span class="mx-1">/</span>
          <span>{{ log.action }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>
