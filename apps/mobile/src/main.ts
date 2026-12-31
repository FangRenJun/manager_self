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

// 必须先 use(router)：路由的首次导航在安装后才开始，若把 use(router) 放进
// isReady() 回调会互相等待（isReady 永不 resolve），导致 #app 一直不挂载白屏。
const app = createApp(App).use(IonicVue).use(createPinia()).use(router)

// @ionic/vue 要求首次导航完成后再挂载，否则 IonRouterOutlet 首屏不渲染。
void router
  .isReady()
  .then(() => {
    app.mount('#app')
  })
  .catch((error: unknown) => {
    console.error('[main] 路由初始化失败，应用未挂载', error)
  })
