<script setup lang="ts">
import { useFlatspaceDevQuery } from '~/dev/flatspace'
import { captionLength, flatspacePickerIcons, isFlatspaceEmoji, type FlatspacePost } from '#shared/utils/flatspace'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const picker = ref<HTMLInputElement>()
const captionField = ref<HTMLTextAreaElement>()
const receipt = ref<HTMLElement>()
const config = useRuntimeConfig().public
const mock = config.flatspaceTarget === 'mock'
let prepared: Blob | undefined
let requestId = ''
let lastEntry = ''
const photo = ref('')
const decoded = ref(false)
const preparing = ref(false)
const photoError = ref('')
const caption = ref('')
const selection = ref<keyof typeof flatspacePickerIcons | 'custom'>('crown')
const emojiField = ref<HTMLInputElement>()
const customEmoji = ref('')
const iconId = computed(() => {
  if (selection.value !== 'custom') return selection.value
  return isFlatspaceEmoji(customEmoji.value) ? customEmoji.value : ''
})
const emojiError = computed(() => !iconId.value && (customEmoji.value.length > 0 || attempted.value))

function selectCustomEmoji() {
  if (customEmoji.value) selection.value = 'custom'
  emojiField.value?.select()
}

const score = ref<FlatspacePost['score']>()
const attempted = ref(false)
const busy = ref(false)
const failed = ref(false)
const complete = ref(false)
const { challenge, token, verificationMessage, verificationFailed, verify, clearVerification } =
  useTurnstile(config.flatspaceSiteKey, 'flatspace_submit')
const devQuery = import.meta.dev && mock ? useFlatspaceDevQuery('submissions') : undefined
const acceptsSubmissions = !mock || import.meta.dev
const controller = new AbortController()

const count = computed(() => captionLength(caption.value))
const captionError = computed(() => {
  if (count.value > 128) return 'Keep the caption to 128 characters or fewer.'
  if (attempted.value && !caption.value.trim()) return 'Add a caption.'
  return ''
})

function setPhoto(file?: Blob, error = '') {
  preparing.value = false
  if (photo.value) URL.revokeObjectURL(photo.value)
  prepared = file
  requestId = ''
  photo.value = file ? URL.createObjectURL(file) : ''
  decoded.value = false
  photoError.value = error
  if (!file && picker.value) picker.value.value = ''
}

async function choosePhoto() {
  const file = picker.value?.files?.[0]
  if (!file) return
  if (file.size > 20 * 1024 * 1024) return setPhoto(undefined, 'Choose a photo up to 20 MiB.')
  if (!file.type.startsWith('image/')) return setPhoto(undefined, 'Choose an image file.')
  preparing.value = true
  photoError.value = ''
  decoded.value = false
  // Keep the original as a fallback if the browser cannot run the color transform.
  const preview = await flatspacePreview(file).catch(() => file)
  try {
    const result = await prepareFlatspacePhoto(preview)
    if (picker.value?.files?.[0] === file && !controller.signal.aborted) setPhoto(result)
  } catch {
    if (picker.value?.files?.[0] === file) setPhoto(undefined, 'Couldn’t open this photo. Try another one.')
  }
}

async function submit() {
  if (busy.value || preparing.value || complete.value || !token.value) return
  attempted.value = true
  if (!decoded.value || !prepared) {
    if (!photo.value && !photoError.value) photoError.value = 'Choose a photo.'
    picker.value?.focus()
    return
  }
  if (captionError.value) return captionField.value?.focus()
  if (!iconId.value) return emojiField.value?.focus()
  if (!score.value) return dialog.value?.querySelector<HTMLInputElement>('input[name=score]')?.focus()

  busy.value = true
  const submittedToken = token.value
  clearVerification()
  const query = failed.value ? undefined : devQuery?.value
  failed.value = false
  try {
    if (acceptsSubmissions) {
      const entry = { caption: caption.value, iconId: iconId.value, score: score.value }
      const serialized = JSON.stringify(entry)
      if (!requestId || lastEntry !== serialized) requestId = crypto.randomUUID()
      lastEntry = serialized
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(25000)])
      await submitFlatspacePost(entry, prepared, requestId, submittedToken, signal, query)
    }
    if (controller.signal.aborted) return
    complete.value = true
    if (acceptsSubmissions) setPhoto()
    await nextTick()
    receipt.value?.focus()
  } catch {
    if (controller.signal.aborted) return
    failed.value = true
    void verify()
  } finally {
    busy.value = false
  }
}

function wrapFocus(event: KeyboardEvent) {
  const buttons = dialog.value!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
  const first = buttons[0]!
  const last = buttons[buttons.length - 1]!
  if (complete.value) {
    event.preventDefault()
    first.focus()
  } else if (event.shiftKey && event.target === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && event.target === last) {
    event.preventDefault()
    first.focus()
  }
}

onMounted(() => {
  dialog.value?.showModal()
  void verify()
})
onBeforeUnmount(() => {
  controller.abort()
  setPhoto()
  dialog.value?.close()
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="flatspace-dialog" aria-labelledby="photo-heading" @cancel.prevent="emit('close')" @keydown.tab="wrapFocus">
      <header>
        <h2 id="photo-heading">Post a photo</h2>
        <button type="button" autofocus @click="emit('close')">Close <span aria-hidden="true">×</span></button>
      </header>
      <div v-if="complete" ref="receipt" :class="{ receipt: acceptsSubmissions }" tabindex="-1" role="status">
        <template v-if="acceptsSubmissions">Thanks! Your photo is pending review.</template>
        <FlatspacePost v-else class="finished-post" preview :post="{ picture: photo, caption, iconId, score }" />
      </div>
      <form v-else novalidate :aria-busy="busy" @submit.prevent="submit">
        <div class="editor">
          <div class="preview">
            <FlatspacePost v-if="photo" :key="photo" preview
              :post="{ picture: photo, caption: count <= 128 ? caption : '', iconId, score: iconId ? score : undefined }"
              @load="decoded = true" @error="setPhoto(undefined, 'Couldn’t open this photo. Try another one.')" />
            <div class="photo-actions">
              <label class="picker">
                <span v-if="!photo" class="empty">
                  <svg viewBox="0 0 18 16" width="54" height="48" fill="currentColor" aria-hidden="true">
                    <path fill-rule="evenodd" d="M0 3h5l1-2h6l1 2h5v12H0z M13 9a4 4 0 1 0-8 0 4 4 0 1 0 8 0M2 5h3v1H2z" />
                    <circle cx="9" cy="9" r="2.5" />
                  </svg>
                  One photo up to 20 MiB
                </span>
                <span class="choose">{{ photo ? 'Replace photo' : 'Choose a photo' }}</span>
                <input ref="picker" type="file" accept="image/*" aria-label="Choose a photo" required
                  :disabled="busy" :aria-invalid="!!photoError" aria-describedby="photo-error" @change="choosePhoto">
              </label>
              <button v-if="photo" type="button" class="remove" :disabled="busy" @click="setPhoto(); picker?.focus()">Remove photo</button>
            </div>
            <p v-if="preparing || (photo && !decoded)" role="status">Opening photo…</p>
            <p id="photo-error" role="alert">{{ photoError }}</p>
          </div>

          <div class="fields">
            <div>
              <div class="line">
                <label for="flatspace-caption">Caption</label>
                <span id="caption-count" :class="{ over: count > 128 }" aria-live="polite">{{ count }} / 128</span>
              </div>
              <textarea id="flatspace-caption" ref="captionField" v-model="caption" required rows="3"
                placeholder="What’s Flat Girl up to?" :disabled="busy" :aria-invalid="!!captionError"
                aria-describedby="caption-count caption-error" />
              <p id="caption-error" role="alert">{{ captionError }}</p>
            </div>
            <fieldset :disabled="busy">
              <legend>Pick your icon</legend>
              <div class="options icons">
                <label v-for="(emoji, id) in flatspacePickerIcons" :key="id">
                  <input v-model="selection" type="radio" name="icon" :value="id" :aria-label="emoji ?? 'Flat Girl'">
                  <FlatspaceRating aria-hidden="true" :icon-id="id" :score="1" />
                </label>
                <label class="custom" :class="{ chosen: selection === 'custom' && iconId }">
                  <input ref="emojiField" v-model="customEmoji" type="text" placeholder="+" autocomplete="off"
                    aria-label="Custom emoji" title="Type or paste an emoji" :spellcheck="false"
                    aria-describedby="emoji-error" :aria-invalid="emojiError"
                    @focus="emojiField?.select()" @click="selectCustomEmoji" @input="selection = 'custom'">
                </label>
              </div>
              <p id="emoji-error" role="alert">{{ emojiError ? 'Enter one emoji or pick an icon.' : '' }}</p>
            </fieldset>
            <fieldset :disabled="busy">
              <legend>Rate it out of 5</legend>
              <div class="options scores">
                <label v-for="n in [1, 2, 3, 4, 5]" :key="n">
                  <input v-model="score" type="radio" name="score" :value="n" :aria-label="n + ' out of 5'"
                    required aria-describedby="score-error" :aria-invalid="attempted && !score">
                  {{ n }} <FlatspaceRating v-if="iconId" aria-hidden="true" :icon-id="iconId" :score="1" />
                </label>
              </div>
              <p id="score-error" role="alert">{{ attempted && !score ? 'Choose a score.' : '' }}</p>
            </fieldset>
            <p class="note">Our team chooses what goes on the wall and may edit captions, ratings and emoji or replace photos.
              <template v-if="!mock">Share only photos you have permission to publish. We save your IP for abuse reports.
                <NuxtLink to="/policies/contact-information/">Request removal</NuxtLink>.</template></p>
          </div>
        </div>
        <footer>
          <div>
            <div ref="challenge" />
            <p role="status">{{ verificationMessage }}</p>
            <button v-if="verificationFailed" class="retry" type="button" @click="verify">Retry verification</button>
            <p v-if="failed" role="alert">Couldn’t submit your photo. Please try again.</p>
          </div>
          <button type="submit" :aria-disabled="busy || preparing || !token">
            {{ busy ? 'Submitting…' : failed ? 'Try again' : acceptsSubmissions ? 'Submit for review' : 'Preview post' }}
          </button>
        </footer>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
:global(html:has(.flatspace-dialog[open])) { overflow: hidden; }
dialog {
  width: min(46rem, 95vw); max-width: none; max-height: 94dvh; overflow-y: auto; overscroll-behavior: contain;
  scroll-padding-top: 3.5rem; padding: 0; border: 2px solid #1857b9; color: #162e53; font: .9375rem/1.4 Arial, sans-serif;
}
dialog::backdrop { background: #07193599; }
header, .line, footer { display: flex; align-items: center; justify-content: space-between; }
header { background: #1857b9; color: white; padding: .45rem .75rem; position: sticky; top: 0; z-index: 1; }
h2 { font-size: 1.125rem; }
header button { color: white; border-color: #93b9f4; padding: .1rem .5rem; }
header button:hover { background: #104585; }
header button:focus-visible { outline-color: white; }
header span { font-size: 1.15rem; vertical-align: middle; }
.editor { display: grid; grid-template-columns: 15.5rem minmax(0, 1fr); gap: 1.25rem; padding: 1rem; }
.preview { text-align: center; min-width: 0; }
.preview figure { width: 100%; max-width: clamp(9rem, 22dvh, 12rem); margin: 0 auto .625rem; }
.photo-actions { display: flex; align-items: center; justify-content: center; gap: .5rem; flex-wrap: wrap; }
.picker { display: block; position: relative; }
.picker:only-child { width: 100%; }
.picker input, .options input[type=radio] {
  position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; margin: 0;
}
.picker:has(:focus-visible), .options label:has(:focus-visible) { outline: 2px solid #155dfc; outline-offset: 2px; }
.empty {
  height: min(19dvh, 10rem);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .75rem;
  background: #dceeff url('~/assets/flatspace/sky.svg#no-sun') center / cover;
  color: #144580; font-weight: bold; font-size: .875rem;
}
.choose, [type=submit] {
  display: block; padding: .5rem .625rem; font-weight: bold; border-radius: 2px; box-shadow: inset 0 0 0 1px #fff8;
  background: linear-gradient(#fff, #c3d3e8); color: #104585; border: 1px solid #5178a8;
}
.picker:hover .choose { background: #e3efff; }
.remove, .retry { border: none; padding-inline: 0; font-size: .875rem; text-decoration: underline; color: #104585; }
.fields { display: grid; gap: .875rem; align-content: start; grid-template-columns: minmax(0, 1fr); }
fieldset, legend { border: none; padding: 0; margin: 0; min-width: 0; }
legend, .line label { font-weight: bold; color: #104585; }
#caption-count { font-size: .875rem; }
textarea {
  width: 100%; display: block; margin-top: .25rem; font: 1rem/1.35 Arial, sans-serif;
  border: 1px solid #7d97bc; padding: .45rem; resize: vertical;
}
@supports (field-sizing: content) {
  textarea { field-sizing: content; min-height: calc(3lh + .9rem + 2px); resize: none; }
}
.options { display: grid; gap: .32rem; grid-template-columns: repeat(5, minmax(0, 1fr)); margin-top: .35rem; }
.icons { grid-template-columns: repeat(10, minmax(0, 1fr)); }
.options label {
  position: relative; display: flex; align-items: center; justify-content: center; gap: .25rem; height: 2.65rem;
  border: 1px solid #a6bfe1; background: #f4f8ff; font-weight: bold;
}
.options .rating { margin: 0; }
.icons .custom { border: 1px dashed #5178a8; background: white; }
.custom input {
  width: 100%; height: 100%; min-width: 0; text-align: center; padding: 0;
  border: 0; outline: none; font-size: 1.25rem;
}
.custom input::placeholder { color: #1857b9; font-weight: bold; opacity: 1; }
.custom:has([aria-invalid=true]) { border-color: #a51f12; }
.options label:hover { background: #dfedff; }
.options label:is(:has(:checked), .chosen) { border: 2px solid #1556b8; background: #fff0c5; }
.options label:is(:has(:checked), .chosen)::after {
  content: '✓'; background: #1556b8; color: white; position: absolute; right: -.2rem; top: -.35rem;
  font-size: .68rem; line-height: .9rem; width: .9rem; text-align: center; border-radius: 50%;
}
.note, .receipt { border: 1px dashed #c3a553; background: #fffbe3; padding: .55rem .75rem; }
.note, footer { font-size: .875rem; }
.receipt { margin: 1.25rem; }
.finished-post { max-width: min(20rem, 48dvh); margin: 1.25rem auto; padding-inline: .75rem; }
[role=alert], .over { color: #a51f12; font-weight: bold; font-size: .875rem; }
[role=alert]:not(:empty) { margin-top: .35rem; }
footer { padding: .75rem 1rem; gap: .5rem; flex-wrap: wrap; background: #e6eef9; border-top: 1px solid #a6bfe1; }
[type=submit] { background: linear-gradient(#fff4cb, #ffc45e); color: #522900; border-color: #ab660d; margin-left: auto; }
[type=submit]:hover { background: #ffe398; }
[type=submit][aria-disabled=true] { opacity: .6; cursor: not-allowed; }
@media (max-width: 44rem) {
  dialog {
    inset: 0; width: 100%; height: 100dvh; max-height: none; margin: 0; border: 0;
    scroll-padding-top: calc(3.5rem + env(safe-area-inset-top));
  }
  header { padding-top: calc(.45rem + env(safe-area-inset-top)); }
  header button { min-height: 2.75rem; }
  .editor { grid-template-columns: minmax(0, 1fr); gap: .875rem; }
  header, .editor, footer {
    padding-inline: max(.75rem, env(safe-area-inset-left)) max(.75rem, env(safe-area-inset-right));
  }
  footer { padding-bottom: calc(.75rem + env(safe-area-inset-bottom)); }
}
@media (max-width: 26rem) {
  .editor { gap: .75rem; padding-block: .75rem; }
  .choose, .remove { font-size: .875rem; padding: .4rem .5rem; }
  .empty { gap: .4rem; }
  .empty svg { width: 2.25rem; height: auto; }
  .fields { gap: .7rem; }
  footer { row-gap: 0; }
  .icons { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .scores label { gap: .1rem; }
  [type=submit] { width: 100%; }
  footer p:not(:empty), .retry { margin-bottom: .5rem; }
}
</style>
