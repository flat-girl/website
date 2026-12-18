import { loadTurnstile, type TurnstileApi } from '~/utils/turnstile'

// Each form owns its widget and token. Only the script loader is shared.
export function useTurnstile(siteKey: string, action: 'subscribe' | 'flatspace_submit') {
  const challenge = ref<HTMLElement>()
  const token = ref('')
  const verificationMessage = ref('')
  const verificationFailed = ref(false)
  let turnstile: TurnstileApi | undefined
  let widgetId: string | undefined
  let attempt = 0

  function clearVerification() {
    ++attempt
    token.value = ''
    verificationMessage.value = ''
    verificationFailed.value = false
    if (widgetId !== undefined) turnstile?.remove(widgetId)
    widgetId = undefined
  }

  async function verify() {
    clearVerification()
    const current = attempt
    const active = () => current === attempt && !verificationFailed.value
    function fail(text = 'Verification could not finish. Please try again.') {
      if (!active()) return
      token.value = ''
      verificationFailed.value = true
      verificationMessage.value = text
    }

    verificationMessage.value = 'Checking for bots...'
    try {
      const api = await loadTurnstile()
      if (!active() || !challenge.value) return
      turnstile = api
      widgetId = api.render(challenge.value, {
        sitekey: siteKey, action, theme: 'light',
        size: 'compact', appearance: 'interaction-only', retry: 'never',
        'response-field': false, 'refresh-expired': 'manual', 'refresh-timeout': 'manual',
        callback: value => {
          if (!active()) return
          token.value = value
          verificationMessage.value = ''
        },
        'error-callback': () => fail(),
        'expired-callback': () => fail('Verification expired. Please try again.'),
        'timeout-callback': () => fail(),
        'before-interactive-callback': () => { if (active()) verificationMessage.value = "Verify you're not a bot." },
        'after-interactive-callback': () => {},
      })
      if (widgetId === undefined) fail()
    } catch {
      fail('Verification could not load. Check your connection and try again.')
    }
  }

  onBeforeUnmount(clearVerification)
  return { challenge, token, verificationMessage, verificationFailed, verify, clearVerification }
}
