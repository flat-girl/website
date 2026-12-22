import type { InjectionKey } from 'vue'

type Environment = 'production' | 'beta'
type Guard = () => Promise<boolean>
const key: InjectionKey<ReturnType<typeof provideAdminEnvironment>> = Symbol('adminEnvironment')
const storageKey = 'admin-environment'

export function provideAdminEnvironment() {
  // Wait for the tab's selection before either page starts reading data.
  const environment = ref<Environment>()
  const switching = ref(false)
  let guard: Guard | undefined
  onMounted(() => {
    let saved: string | null = null
    try { saved = sessionStorage.getItem(storageKey) } catch { /* Storage may be disabled. */ }
    environment.value = saved === 'production' || saved === 'beta' ? saved : import.meta.dev ? 'beta' : 'production'
  })

  function beforeChange(check: Guard) {
    guard = check
    onBeforeUnmount(() => { if (guard === check) guard = undefined })
  }

  async function switchTo(next: string) {
    if (switching.value || next === environment.value || (next !== 'beta' && next !== 'production')) return
    switching.value = true
    try {
      if (guard && !await guard()) return
      environment.value = next
      try { sessionStorage.setItem(storageKey, next) } catch { /* Keep the in-memory selection. */ }
    } finally {
      switching.value = false
    }
  }

  const context = { environment: readonly(environment), switching: readonly(switching), switchTo, beforeChange }
  provide(key, context)
  return context
}

export function useAdminEnvironment() {
  return inject(key)!
}
