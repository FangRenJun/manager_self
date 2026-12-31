import { IonicVue } from '@ionic/vue'
import { createPinia } from 'pinia'
import { createApp } from 'vue'

import App from './App.vue'
import { router } from './router'
import { installWebSha256 } from './sync/sha256'

/* Ionic 官方样式：core + 基础排版 + 间距工具类 */
import '@ionic/vue/css/core.css'
import '@ionic/vue/css/normalize.css'
import '@ionic/vue/css/structure.css'
import '@ionic/vue/css/typography.css'
import '@ionic/vue/css/padding.css'
import '@ionic/vue/css/float-elements.css'
import '@ionic/vue/css/text-alignment.css'
import '@ionic/vue/css/text-transformation.css'
import '@ionic/vue/css/flex-utils.css'
import '@ionic/vue/css/display.css'

import './styles.css'

// `@allegro/core/web` 不含 node:crypto，必须先注入纯 JS sha256 再打开任何 checksum 路径。
installWebSha256()

const app = createApp(App).use(IonicVue).use(createPinia())

// @ionic/vue 要求路由就绪后再挂载，否则 IonRouterOutlet 首屏不渲染。
void router.isReady().then(() => {
  app.use(router).mount('#app')
})
