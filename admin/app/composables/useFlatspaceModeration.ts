import { moderation, ModerationError } from '~/utils/flatspaceApi'
import { ordered, parsePriority, validCaption, validIcon, flatspaceIcons, type Changes, type Detail, type Status, type Submission } from '#shared/flatspace'

const message = (e: unknown) => e instanceof ModerationError ? e.message : 'Flatspace did not respond. Try again.'
const priorityText = (row: Submission) => row.position == null ? '' : String(row.position + 1)

export function useFlatspaceModeration() {
  const status = ref<Status>('pending')
  const rows = shallowRef<Submission[]>([])
  const selected = ref('')
  const detail = shallowRef<Detail>()
  const caption = ref('')
  const priority = ref('')
  const score = ref(1)
  const iconId = ref('')
  const photo = useReplacementPhoto()
  const scoreChanged = computed(() => !!detail.value && score.value !== detail.value.score)
  const iconChanged = computed(() => !!detail.value && iconId.value !== detail.value.iconId)
  const iconValid = computed(() => validIcon(iconId.value) || (!iconChanged.value && Object.hasOwn(flatspaceIcons, iconId.value)))
  const loading = ref(false)
  const reading = ref(false)
  const writing = ref(false)
  const notice = ref('')
  const listError = ref('')
  const reviewError = ref('')
  const stale = ref(false)
  const preview = ref<'loading' | 'ready' | 'failed'>('loading')
  watch(photo.url, () => { preview.value = 'loading' }, { flush: 'sync' })
  const captionChanged = computed(() => !!detail.value && caption.value !== detail.value.caption)
  const placementChanged = computed(() => !!detail.value && priority.value !== priorityText(detail.value))
  const dirty = computed(() => captionChanged.value || placementChanged.value || scoreChanged.value
    || iconChanged.value || photo.preparing.value || !!photo.file.value)
  const position = computed(() => parsePriority(priority.value))
  const canSave = computed(() => validCaption(caption.value) && iconValid.value && position.value !== undefined
    && !photo.preparing.value && (!photo.file.value || preview.value === 'ready') && !stale.value && !writing.value)
  const displayRows = computed(() => {
    if (!placementChanged.value || position.value === undefined) return rows.value
    return ordered(rows.value.map(row => row.id === selected.value
      ? { ...row, position: position.value ?? undefined } : row), 'accepted')
  })
  let listRead: AbortController | undefined
  let detailRead: AbortController | undefined
  const lifetime = new AbortController()

  function discard() {
    photo.undo()
    score.value = detail.value?.score ?? 1
    iconId.value = detail.value?.iconId ?? ''
    caption.value = detail.value?.caption ?? ''
    priority.value = detail.value ? priorityText(detail.value) : ''
  }

  function clear() {
    detailRead?.abort()
    detail.value = undefined
    selected.value = ''
    preview.value = 'loading'
    reading.value = stale.value = false
    reviewError.value = ''
    discard()
  }

  function apply(current: Detail, preserve = false) {
    const keepCaption = preserve && captionChanged.value && !current.deleting
    const keepPriority = preserve && placementChanged.value && !current.deleting
    if (!preserve || !scoreChanged.value || current.deleting) score.value = current.score
    if (!preserve || !iconChanged.value || current.deleting) iconId.value = current.iconId
    if (!preserve || current.deleting) photo.undo()
    if (current.updatedAt !== detail.value?.updatedAt && !photo.file.value) preview.value = 'loading'
    detail.value = current
    if (!keepCaption) caption.value = current.caption
    if (!keepPriority) priority.value = priorityText(current)
    // Never copy the IP into queue state.
    const { submittedIp, deleting, ...row } = current
    rows.value = ordered(rows.value.map(item => item.id === row.id ? row : item), status.value)
  }

  async function select(id: string) {
    clear()
    selected.value = id
    reading.value = true
    detailRead = new AbortController()
    const { signal } = detailRead
    try {
      const current = await moderation.detail(id, signal)
      if (signal.aborted) return
      if (current.status !== status.value) throw new ModerationError(409)
      apply(current)
    } catch (e) {
      if (!signal.aborted) reviewError.value = message(e)
    } finally {
      if (!signal.aborted) reading.value = false
    }
  }

  async function load(next = status.value, prefer = selected.value, index = 0) {
    listRead?.abort()
    const changed = next !== status.value
    if (changed) rows.value = []
    clear()
    status.value = next
    listError.value = ''
    loading.value = true
    listRead = new AbortController()
    const { signal } = listRead
    try {
      const list = ordered(await moderation.list(next, signal), next)
      if (signal.aborted) return false
      rows.value = list
      const match = list.find(row => row.id === prefer)
      const first = window.matchMedia('(min-width: 768px)').matches ? list[Math.min(index, list.length - 1)] : null
      loading.value = false
      if (match || first) await select((match ?? first)!.id)
      return true
    } catch (e) {
      if (!signal.aborted) listError.value = message(e)
      return false
    } finally {
      if (!signal.aborted) loading.value = false
    }
  }

  // Read before a decision and reconcile an uncertain write before allowing a retry.
  async function write(changes: Changes | 'delete', success: string) {
    const before = detail.value
    if (!before || writing.value || stale.value || lifetime.signal.aborted) return false
    if (changes === 'delete' && before.status !== 'declined') return false
    if (before.deleting && changes !== 'delete') return false
    const { id } = before
    const index = rows.value.findIndex(row => row.id === id)
    const { signal } = lifetime
    writing.value = true
    notice.value = reviewError.value = ''
    let sent = false
    try {
      const latest = await moderation.detail(id, signal)
      if (latest.status !== before.status) throw new ModerationError(409)
      if (latest.updatedAt !== before.updatedAt || latest.deleting !== before.deleting) {
        apply(latest, true)
        reviewError.value = 'This post changed. Review the latest version before continuing.'
        return false
      }
      sent = true
      if (changes === 'delete') {
        await moderation.remove(id, signal, before.updatedAt)
        rows.value = rows.value.filter(row => row.id !== id)
        clear()
      } else {
        const saved = await moderation.patch(id, changes, signal, before.updatedAt, photo.file.value)
        if (saved.status !== (changes.status ?? before.status) || saved.caption !== (changes.caption ?? before.caption)
          || saved.score !== (changes.score ?? before.score) || saved.iconId !== (changes.iconId ?? before.iconId)) {
          throw new ModerationError(409)
        }
        if (saved.status === status.value) apply({ ...saved, submittedIp: before.submittedIp })
        else {
          rows.value = rows.value.filter(row => row.id !== id)
          clear()
        }
      }
      notice.value = success
      if (!signal.aborted) await load(status.value, selected.value, index)
      return true
    } catch (e) {
      if (signal.aborted) return false
      const error = message(e)
      if (e instanceof ModerationError && [400, 401, 403, 413, 415].includes(e.status)) {
        reviewError.value = error
        return false
      }
      try {
        const current = await moderation.detail(id, signal)
        if (current.status !== status.value) {
          await load(status.value, '', index)
          notice.value = 'The post is now ' + current.status + '. Check that queue before taking further action.'
        } else {
          apply(current, true)
          reviewError.value = error + ' The latest saved details are shown. Check them before retrying.'
        }
      } catch (readError) {
        if (readError instanceof ModerationError && readError.status === 404) {
          clear()
          const ok = await load(status.value, '', index)
          notice.value = changes === 'delete' && sent && ok && !rows.value.some(row => row.id === id)
            ? 'Post no longer present after deletion.' : 'Post unavailable. Check the refreshed queue.'
        } else {
          stale.value = true
          reviewError.value = 'Could not confirm the current post. Refresh before trying another action.'
        }
      }
      return false
    } finally { writing.value = false }
  }

  function save(accept = false) {
    if (!canSave.value || (accept && preview.value !== 'ready')) return Promise.resolve(false)
    const changes: Changes = {}
    if (scoreChanged.value) changes.score = score.value
    if (iconChanged.value) changes.iconId = iconId.value
    if (captionChanged.value) changes.caption = caption.value
    if (placementChanged.value) changes.position = position.value
    if (accept) changes.status = 'accepted'
    return write(changes, accept ? 'Post accepted.' : 'Changes saved.')
  }

  function beforeUnload(event: BeforeUnloadEvent) {
    if (dirty.value || writing.value) {
      event.preventDefault()
      event.returnValue = true
    }
  }
  onMounted(() => {
    window.addEventListener('beforeunload', beforeUnload)
    void load()
  })
  onBeforeUnmount(() => {
    lifetime.abort()
    listRead?.abort()
    clear()
    window.removeEventListener('beforeunload', beforeUnload)
  })
  return { status, rows, selected, detail, caption, priority, score, iconId, iconValid, photo, loading, reading, writing, notice,
    listError, reviewError, stale, preview, dirty, canSave, position, displayRows, placementChanged,
    discard, clear, select, load, write, save }
}
