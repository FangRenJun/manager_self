// vitest setupFiles：全局注入 Ionic 替身，页面组件里的 @ionic/vue 组件在 jsdom 下渲染为原生标签。
import { config } from '@vue/test-utils'

import { ionicStubs } from './helpers/ionicStubs'

config.global.stubs = { ...config.global.stubs, ...ionicStubs }
