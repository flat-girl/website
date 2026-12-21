// Only the first request uses the forced failure. Retries use the normal endpoint.
export function useFlatspaceDevQuery(action: 'posts' | 'submissions') {
  const route = useRoute()
  return computed(() => {
    const scenario = route.query.flatspace
    const supported = action === 'posts' ? ['empty', 'error', 'slow'] : ['submit-error']
    return typeof scenario === 'string' && supported.includes(scenario) ? 'scenario=' + scenario : ''
  })
}
