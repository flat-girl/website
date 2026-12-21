import { useFlatspaceDevQuery } from '~/dev/flatspace'
import { flatspacePosts } from '#shared/flatspaceSamples'
import type { FlatspacePost } from '#shared/utils/flatspace'
import { landingLimit } from '~/content/flatspace'

export function useFlatspaceFeed(surface: 'landing' | 'wall') {
  const limit = surface === 'landing' ? landingLimit : undefined
  const state = ref<'ready' | 'empty' | 'error' | 'loading'>('loading')
  const posts = shallowRef<FlatspacePost[]>([])
  let current: AbortController | undefined

  async function load(query = '') {
    if (!import.meta.dev) return
    current?.abort()
    const controller = new AbortController()
    current = controller
    state.value = 'loading'
    posts.value = []
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
      const result = await readFlatspacePosts(limit, signal, query)
      if (controller.signal.aborted) return
      posts.value = result
      state.value = result.length ? 'ready' : 'empty'
    } catch {
      if (!controller.signal.aborted) state.value = 'error'
    }
  }

  if (import.meta.dev) {
    const query = useFlatspaceDevQuery('posts')
    onMounted(() => watch(query, load, { immediate: true }))
    onBeforeUnmount(() => current?.abort())
  } else {
    // Prerender with Vite's hashed URLs. Static hosting has no mock API.
    const assets = import.meta.glob<string>('../assets/flatspace/*.webp', { eager: true, import: 'default' })
    posts.value = flatspacePosts.slice(0, limit).map(post => ({
      ...post, picture: assets['../assets/flatspace/' + post.picture]!,
    }))
    state.value = posts.value.length ? 'ready' : 'empty'
  }
  return { posts, state, retry: () => load() }
}
