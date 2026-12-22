import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'

const target = process.env.FLAT_GIRL_ADMIN_FLATSPACE_TARGET ?? 'mock'
if (!['mock', 'beta'].includes(target)) throw Error('Admin Flatspace target must be mock or beta')

export default defineNuxtConfig({
  compatibilityDate: '2026-11-08',
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  app: { head: { title: 'Flat Girl · Dashboard', htmlAttrs: { lang: 'en' }, meta: [{ name: 'robots', content: 'noindex, nofollow, noarchive' }] } },
  nitro: { preset: 'static', prerender: { crawlLinks: false, failOnError: true, routes: ['/', '/flatspace/'] } },
  runtimeConfig: { public: { flatspaceDemo: false } },
  $development: {
    runtimeConfig: { public: { flatspaceDemo: target === 'mock' } },
    nitro: { scanDirs: [fileURLToPath(new URL('./server/dev', import.meta.url))] },
  },
  typescript: { strict: true },
})
