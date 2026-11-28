import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import { setNetworkHandler, setUnauthorizedHandler } from './api/client'
import { useAuthStore } from './stores/auth'
import './style.css'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
app.use(router)
setUnauthorizedHandler(() => {
  useAuthStore(pinia).clearSession()
  if (router.currentRoute.value.path !== '/login') void router.replace('/login')
})
setNetworkHandler(() => undefined)
app.mount('#app')
