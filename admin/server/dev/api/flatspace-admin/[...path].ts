import { moderate } from '../../moderation'
import { demoQueue } from '../../demo'

const demo = demoQueue()
export default defineEventHandler(event => {
  if (!import.meta.dev) throw createError({ statusCode: 404 })
  const isDemo = useRuntimeConfig(event).public.flatspaceDemo
  // A public Nuxt override must never opt the server into real writes.
  if (isDemo !== ((process.env.FLAT_GIRL_ADMIN_FLATSPACE_TARGET ?? 'mock') === 'mock')) {
    throw createError({ statusCode: 503 })
  }
  return moderate(event.node.req, event.node.res, isDemo ? demo : undefined)
})
