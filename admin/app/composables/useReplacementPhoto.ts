import { prepareFlatspacePhoto } from '../../../web/app/utils/flatspaceEncode'
import { flatspacePreview } from '../../../web/app/utils/flatspacePreview'

export function useReplacementPhoto() {
  const file = shallowRef<Blob>()
  const url = ref('')
  const preparing = ref(false)
  const error = ref('')
  let version = 0

  function undo() {
    ++version
    if (url.value) URL.revokeObjectURL(url.value)
    file.value = undefined
    url.value = error.value = ''
    preparing.value = false
  }

  async function choose(event: Event) {
    const input = event.target as HTMLInputElement
    const source = input.files?.[0]
    input.value = ''
    if (!source) return
    undo()
    if (source.size > 20 * 1024 * 1024 || !source.type.startsWith('image/')) {
      error.value = 'Choose an image up to 20 MiB.'
      return
    }
    const current = version
    preparing.value = true
    try {
      const preview = await flatspacePreview(source).catch(() => source)
      const photo = await prepareFlatspacePhoto(preview)
      if (current !== version) return
      file.value = photo
      url.value = URL.createObjectURL(photo)
    } catch {
      if (current === version) error.value = 'Could not open this photo. Try another image.'
    } finally {
      if (current === version) preparing.value = false
    }
  }
  onBeforeUnmount(undo)
  return { file, url, preparing, error, choose, undo }
}
