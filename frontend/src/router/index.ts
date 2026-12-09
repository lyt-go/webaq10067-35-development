import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import ObservationView from '@/views/ObservationView.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/observation', name: 'observation', component: ObservationView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
