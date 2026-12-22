import { useFlatspaceDevQuery } from '~/dev/flatspace'
import { samples } from '#flatspace-samples'
import type { FlatspacePost } from '#shared/utils/flatspace'
import { landingLimit } from '~/content/flatspace'

export function useFlatspaceFeed(surface: 'landing' | 'wall') {
  const limit = surface === 'landing' ? landingLimit : undefined
  const state = ref<'ready' | 'empty' | 'error' | 'loading'>('loading')
  const posts = shallowRef<FlatspacePost[]>([])
  let current: AbortController | undefined

  async function load(query = '') {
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

  const mock = useRuntimeConfig().public.flatspaceTarget === 'mock'
  if (import.meta.dev || !mock) {
    const query = import.meta.dev && mock ? useFlatspaceDevQuery('posts') : ref('')
    onMounted(() => watch(query, load, { immediate: true }))
    onBeforeUnmount(() => current?.abort())
  } else {
    posts.value = samples.slice(0, limit)
    state.value = posts.value.length ? 'ready' : 'empty'
  }
  return { posts, state, retry: () => load() }
}
