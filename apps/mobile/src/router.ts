import { createWebHashHistory } from 'vue-router'
import { createRouter } from '@ionic/vue-router'

import CatalogPage from './pages/CatalogPage.vue'
import ConflictsPage from './pages/ConflictsPage.vue'
import CsvPage from './pages/CsvPage.vue'
import PackPage from './pages/PackPage.vue'
import PairPage from './pages/PairPage.vue'
import ProductCreatePage from './pages/ProductCreatePage.vue'
import ProductDetailPage from './pages/ProductDetailPage.vue'
import ProductEditPage from './pages/ProductEditPage.vue'
import ProductListPage from './pages/ProductListPage.vue'
import SyncPage from './pages/SyncPage.vue'
import TemplateCreatePage from './pages/TemplateCreatePage.vue'
import TemplateDetailPage from './pages/TemplateDetailPage.vue'
import TemplatesPage from './pages/TemplatesPage.vue'

/** Capacitor WebView 用 hash 路由，避免 file:// 起始路径导致深层链接 404。 */
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'products', component: ProductListPage },
    { path: '/products/new', name: 'product-create', component: ProductCreatePage },
    { path: '/products/:id', name: 'product-detail', component: ProductDetailPage, props: true },
    { path: '/products/:id/edit', name: 'product-edit', component: ProductEditPage, props: true },
    { path: '/pair', name: 'pair', component: PairPage },
    { path: '/sync', name: 'sync', component: SyncPage },
    { path: '/sync/conflicts', name: 'sync-conflicts', component: ConflictsPage },
    { path: '/pack', name: 'pack', component: PackPage },
    { path: '/csv', name: 'csv', component: CsvPage },
    { path: '/catalog', name: 'catalog', component: CatalogPage },
    { path: '/templates', name: 'templates', component: TemplatesPage },
    { path: '/templates/new', name: 'template-create', component: TemplateCreatePage },
    { path: '/templates/:id', name: 'template-detail', component: TemplateDetailPage, props: true },
  ],
})
