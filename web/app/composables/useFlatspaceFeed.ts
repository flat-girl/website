import { flatspacePosts, landingPosts } from '~/content/flatspace'

export function useFlatspaceFeed(surface: 'landing' | 'wall') {
  const entries = surface === 'landing' ? landingPosts : flatspacePosts
  const state = ref<'ready' | 'empty' | 'error' | 'loading'>('ready')
  const posts = computed(() => state.value === 'ready' ? entries : [])

  // Only development accepts sample feed scenarios from the URL.
  if (import.meta.dev) {
    const route = useRoute()
    watch(() => route.query.flatspace, (scenario, _, onCleanup) => {
      if (scenario === 'slow') {
        state.value = 'loading'
        if (import.meta.client) {
          const timer = window.setTimeout(() => { state.value = 'ready' }, 2000)
          onCleanup(() => window.clearTimeout(timer))
        }
      } else {
        state.value = scenario === 'error' || scenario === 'empty' ? scenario : 'ready'
      }
    }, { immediate: true })
  }

  return { posts, state, retry: () => { state.value = 'ready' } }
}
