import { createRouter, createWebHashHistory } from 'vue-router'

import HomePage from './pages/HomePage.vue'
import BackupPage from './pages/BackupPage.vue'
import ExportJobsPage from './pages/ExportJobsPage.vue'
import ExportPage from './pages/ExportPage.vue'
import ImportWizardPage from './pages/ImportWizardPage.vue'
import PackImportPage from './pages/PackImportPage.vue'
import ProductFormPage from './pages/ProductFormPage.vue'
import ProductLibraryPage from './pages/ProductLibraryPage.vue'
import ProfilesPage from './pages/ProfilesPage.vue'
import SafetyInfoPage from './pages/SafetyInfoPage.vue'
import SyncConflictsPage from './pages/SyncConflictsPage.vue'
import SyncLogPage from './pages/SyncLogPage.vue'
import SyncPage from './pages/SyncPage.vue'
import TemplateEditPage from './pages/TemplateEditPage.vue'
import TemplateListPage from './pages/TemplateListPage.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: HomePage },
    { path: '/products', name: 'products', component: ProductLibraryPage },
    { path: '/products/new', name: 'product-new', component: ProductFormPage },
    { path: '/products/:id/edit', name: 'product-edit', component: ProductFormPage },
    { path: '/templates', name: 'templates', component: TemplateListPage },
    { path: '/templates/new', name: 'template-new', component: TemplateEditPage },
    { path: '/templates/:id/edit', name: 'template-edit', component: TemplateEditPage },
    { path: '/profiles', name: 'profiles', component: ProfilesPage },
    { path: '/safety-info', name: 'safety-info', component: SafetyInfoPage },
    { path: '/import', name: 'import', component: ImportWizardPage },
    { path: '/export', name: 'export', component: ExportPage },
    { path: '/export/jobs', name: 'export-jobs', component: ExportJobsPage },
    { path: '/pack-import', name: 'pack-import', component: PackImportPage },
    { path: '/sync', name: 'sync', component: SyncPage },
    { path: '/sync/conflicts', name: 'sync-conflicts', component: SyncConflictsPage },
    { path: '/sync/log', name: 'sync-log', component: SyncLogPage },
    { path: '/backup', name: 'backup', component: BackupPage },
    { path: '/:pathMatch(.*)*', redirect: '/products' },
  ],
})
