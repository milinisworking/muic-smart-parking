import { createRouter, createWebHistory } from 'vue-router'
import Screens from './views/Screens.vue'
import { useAuthStore } from './stores/auth'
import { useParkingStore } from './stores/parking'
import { routeAccess } from './router/access'

const RESERVATION_ENABLED = import.meta.env.VITE_FEATURE_RESERVATION === 'true'
  && import.meta.env.VITE_USE_MOCK === 'true'
const routeDefinitions = [
  { path: '/', redirect: '/login' },
  { path: '/login', component: Screens },
  { path: '/signup', component: Screens },
  { path: '/zones', component: Screens },
  { path: '/zones/:id', component: Screens },
  { path: '/profile', component: Screens },
  { path: '/operator/update', component: Screens },
  { path: '/operator/log', component: Screens },
  ...(RESERVATION_ENABLED ? [
    { path: '/zones/:id/spots', component: Screens },
    { path: '/spots', component: Screens },
    { path: '/session', component: Screens },
    { path: '/payment', component: Screens },
    { path: '/success', component: Screens },
  ] : []),
  { path: '/:pathMatch(.*)*', redirect: '/login' },
]

const router = createRouter({
  history: createWebHistory(),
  routes: routeDefinitions,
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  const parking = useParkingStore()
  const isOperatorRoute = to.path.startsWith('/operator/')

  await auth.ensureInitialized()
  const access = routeAccess(to.path, auth.sessionRole)
  if (auth.sessionRole === 'driver' && isOperatorRoute && access !== true) {
    parking.showToast('No access')
  }
  return access
})

export default router
