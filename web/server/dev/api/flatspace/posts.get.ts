import { flatspaceProxy } from '../../../../scripts/flatspace-proxy'
import { flatspacePosts } from '#shared/flatspaceSamples'

export default defineEventHandler(async event => {
  if (useRuntimeConfig(event).public.flatspaceTarget !== 'mock') return flatspaceProxy(event.node.req, event.node.res)
  setHeader(event, 'cache-control', 'no-store')
  const { scenario, limit } = getQuery(event)
  if (scenario === 'slow') await new Promise(resolve => setTimeout(resolve, 2000))
  if (scenario === 'error') throw createError({ statusCode: 503 })
  if (scenario === 'empty') return { posts: [] }
  if (limit !== undefined && (typeof limit !== 'string' || !/^[1-9]\d*$/.test(limit))) {
    throw createError({ statusCode: 400 })
  }
  const posts = flatspacePosts.slice(0, limit === undefined ? undefined : Number(limit))
  return { posts: posts.map(post => ({ ...post, picture: '/_nuxt/assets/flatspace/' + post.picture })) }
})
