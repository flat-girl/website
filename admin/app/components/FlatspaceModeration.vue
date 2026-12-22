<script setup lang="ts">
import { base, captionLength, flatspacePickerIcons, flatspaceIcons, statuses, type Status } from '#shared/flatspace'

const demo = import.meta.dev && useRuntimeConfig().public.flatspaceDemo
const workspace = demo ? 'Demo · sample posts' : 'Beta · live changes'
const {
  status, rows, selected, detail, caption, priority, score, iconId, iconValid, photo, loading, reading, writing, notice,
  listError, reviewError, stale, preview, dirty, canSave, position, displayRows, placementChanged,
  discard, clear, select, load, write, save,
} = useFlatspaceModeration()
const { url: replacement, preparing, error: photoError } = photo
const iconChoice = computed({
  get: () => Object.hasOwn(flatspaceIcons, iconId.value) ? iconId.value : 'custom',
  set: (key: string) => { iconId.value = key === 'custom' ? '' : key },
})
const tabs: Record<Status, string> = { pending: 'Pending', accepted: 'Accepted', declined: 'Declined' }
const stamp = (time: string) => new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
}).format(new Date(time))
const length = computed(() => captionLength(caption.value))
const rank = computed(() => displayRows.value.findIndex(row => row.id === selected.value) + 1)
const tied = computed(() => position.value != null && rows.value.some(row =>
  row.id !== selected.value && row.position === position.value))
const modal = ref<HTMLDialogElement>()
const question = ref<'leave' | 'delete'>('leave')
const queue = ref<HTMLElement>()
const review = ref<HTMLElement>()
const photoKey = ref(0)
let answer: ((value: string) => void) | undefined
let scroll = 0

async function ask(kind: 'leave' | 'delete') {
  question.value = kind
  await nextTick()
  const dialog = modal.value!
  dialog.returnValue = 'cancel'
  dialog.showModal()
  return new Promise<string>(resolve => { answer = resolve })
}

async function leave() {
  if (writing.value || modal.value?.open) return false
  if (!dirty.value) return true
  const choice = await ask('leave')
  if (choice === 'save') return save()
  if (choice === 'discard') { discard(); return true }
  return false
}
onBeforeRouteLeave(leave)
useAdminEnvironment().beforeChange(leave)

function focusQueue(id?: string) {
  nextTick(() => {
    const target = id && queue.value?.querySelector<HTMLElement>('[data-post="' + id + '"]')
    const item = target || queue.value
    item?.focus({ preventScroll: true })
    if (window.innerWidth < 768) window.scrollTo(0, scroll)
    if (target) target.scrollIntoView({ block: 'nearest' })
  })
}
async function back() {
  const id = selected.value
  if (!await leave()) return
  clear()
  focusQueue(id)
}
async function change(next: Status, refresh = false) {
  if (!await leave()) return
  notice.value = ''
  await load(next, refresh ? selected.value : '')
}
async function open(id: string) {
  if (id === selected.value || !await leave()) return
  scroll = window.scrollY
  notice.value = ''
  void select(id)
  await nextTick()
  review.value?.focus({ preventScroll: true })
  if (window.innerWidth < 768) window.scrollTo(0, 0)
}
async function decide(action: 'accept' | 'decline' | 'restore' | 'delete') {
  const id = selected.value
  if (action !== 'accept' && !await leave()) return
  if (selected.value !== id || !detail.value) return
  if (action === 'delete' && await ask('delete') !== 'delete') return
  const done = action === 'accept' ? await save(true)
    : action === 'delete' ? await write('delete', 'Post permanently deleted.')
    : action === 'restore' ? await write({ status: 'pending' }, 'Restored to Pending for review.')
    : await write({ status: 'declined' }, status.value === 'accepted' ? 'Taken down and moved to Declined.' : 'Post declined.')
  if (done || !selected.value) focusQueue(selected.value)
}
</script>

<template>
  <div>
    <main class="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-8 sm:py-8">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p class="eyebrow">Moderation</p>
          <div class="mt-1 flex flex-wrap items-center gap-3">
            <h1 class="text-3xl font-semibold tracking-tight">Flatspace</h1>
            <span class="rounded-full px-2.5 py-1 text-xs font-medium" :class="demo ? 'bg-slate-200 text-slate-700' : 'bg-amber-100 text-amber-900'">{{ workspace }}</span>
          </div>
        </div>
        <button class="control" :disabled="loading || writing" @click="change(status, true)"><span aria-hidden="true">↻ </span>Refresh</button>
      </div>
      <div class="flex gap-1 border-b border-slate-200" aria-label="Filter submissions" role="group">
        <button v-for="tab in statuses" :key="tab" class="border-b-2 px-3 py-3 text-sm font-medium sm:px-5"
          :class="tab === status ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-900'"
          :aria-pressed="tab === status" :disabled="writing" @click="tab !== status && change(tab)">{{ tabs[tab] }}</button>
      </div>
      <p v-if="notice" class="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{{ notice }}</p>
      <p v-if="listError" class="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="alert">
        {{ listError }} {{ rows.length ? 'Showing the previous list.' : '' }}
        <button class="underline" @click="change(status, true)">Retry</button>
      </p>
      <div class="grid items-start gap-5 md:grid-cols-[minmax(260px,1fr)_minmax(0,2fr)]">
        <section ref="queue" class="panel min-w-0 overflow-hidden md:block" :class="{ hidden: selected }"
          aria-label="Submission queue" tabindex="-1">
          <div class="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 class="text-sm font-semibold">{{ tabs[status] }}</h2>
            <span v-if="!loading && !listError" class="text-xs text-slate-500">{{ rows.length }} {{ rows.length === 1 ? 'post' : 'posts' }}</span>
          </div>
          <p v-if="loading" class="p-6 text-sm text-slate-500" role="status">Loading submissions…</p>
          <p v-else-if="!rows.length" class="p-6 text-sm text-slate-500">{{ listError ? 'Queue unavailable.' : 'No ' + status + ' posts.' }}</p>
          <ol v-else class="divide-y divide-slate-100 md:max-h-[70vh] md:overflow-auto">
            <li v-for="(row, i) in displayRows" :key="row.id">
              <button :data-post="row.id" :aria-current="row.id === selected" :disabled="writing || !!listError"
                class="w-full space-y-2 border-l-[3px] p-4 text-left focus-visible:-outline-offset-2"
                :class="row.id === selected ? 'border-indigo-600 bg-indigo-50' : 'border-transparent hover:bg-slate-50'"
                @click="open(row.id)">
                <span v-if="status === 'accepted'" class="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                  #{{ i + 1 }} · {{ row.position == null ? 'Auto' : 'Priority ' + (row.position + 1) }}
                  <span v-if="i < 5" class="rounded bg-indigo-100 px-1.5 py-0.5 text-indigo-800">Landing page</span>
                </span>
                <span class="line-clamp-2 text-sm font-medium wrap-anywhere">{{ row.caption }}</span>
                <span class="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-500">
                  <FlatspaceRating :post="row" />
                  <span>{{ stamp(status === 'declined' ? row.updatedAt : row.createdAt) }}</span>
                </span>
              </button>
            </li>
          </ol>
        </section>

        <section ref="review" class="panel min-w-0 space-y-4 p-4 sm:p-5 md:block" :class="{ hidden: !selected }"
          aria-label="Review submission" tabindex="-1">
          <button class="text-sm font-medium text-indigo-700 md:hidden" :disabled="writing" @click="back"><span aria-hidden="true">← </span>Back to queue</button>
          <p v-if="reading" role="status">Opening submission…</p>
          <div v-else-if="!selected" class="py-20 text-center text-sm text-slate-500">
            {{ rows.length ? 'Select a post to review.' : 'Photos and captions will appear here.' }}
          </div>
          <div v-if="reviewError" role="alert" class="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            {{ reviewError }}
            <button v-if="!detail" class="underline" @click="change(status, true)">Reload queue</button>
            <p v-if="dirty && detail" class="mt-1 wrap-anywhere">Saved caption: {{ detail.caption }}</p>
          </div>
          <template v-if="detail">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">{{ tabs[detail.status] }} post</h2>
              <span class="text-xs text-slate-500">Updated {{ stamp(detail.updatedAt) }}</span>
            </div>
            <div class="grid items-start gap-5 xl:grid-cols-[1.05fr_1fr]">
              <figure class="min-w-0 space-y-3">
                <div class="grid min-h-44 place-items-center rounded-lg bg-slate-100">
                  <img v-if="preview !== 'failed'" :key="replacement || detail.updatedAt + '-' + photoKey" :src="replacement || base + '/' + detail.id + '/preview?v=' + Date.parse(detail.updatedAt)"
                    :alt="replacement ? 'Replacement photo' : 'Submitted photo'" class="max-h-[50vh] w-full rounded-lg object-contain"
                    @load="preview = 'ready'" @error="preview = 'failed'">
                  <p v-else class="p-4 text-sm">Photo unavailable.
                    <button class="text-indigo-700 underline" @click="photoKey++; preview = 'loading'">Retry photo</button>
                  </p>
                </div>
                <figcaption class="space-y-2 text-center">
                  <p class="whitespace-pre-wrap wrap-anywhere text-sm font-medium">{{ caption }}</p>
                  <FlatspaceRating v-if="iconValid" class="text-lg" :post="{ iconId, score }" />
                </figcaption>
                <div v-if="status !== 'declined'" class="flex flex-wrap items-center justify-center gap-2 text-sm">
                  <label class="control cursor-pointer focus-within:outline-2 focus-within:outline-indigo-600">
                    Replace photo
                    <input type="file" class="sr-only" accept="image/*" :disabled="writing" @change="photo.choose">
                  </label>
                  <button v-if="replacement || preparing" class="control" :disabled="writing" @click="photo.undo">Undo replacement</button>
                  <p v-if="preparing" class="w-full text-center" role="status">Preparing photo…</p>
                  <p v-else-if="photoError" class="w-full text-center text-rose-700" role="alert">{{ photoError }}</p>
                  <p v-else class="w-full text-center text-xs text-slate-500">{{ replacement ? 'Saving permanently replaces the previous photo.' : 'One image up to 20 MiB.' }}</p>
                </div>
              </figure>

              <div class="min-w-0 space-y-4 text-sm">
                <fieldset v-if="status !== 'declined'" :disabled="writing" class="space-y-4">
                  <div>
                    <div class="mb-1 flex justify-between">
                      <label for="caption" class="font-medium">Caption</label>
                      <span aria-live="polite" :class="!caption.trim() || length > 128 ? 'text-rose-700' : 'text-slate-500'">{{ length }}/128</span>
                    </div>
                    <textarea id="caption" v-model="caption" class="control w-full resize-y" rows="3" :aria-invalid="!caption.trim() || length > 128" />
                    <p v-if="!caption.trim() || length > 128" class="text-xs text-rose-700">Enter 1–128 characters.</p>
                  </div>
                  <div class="grid grid-cols-[1fr_1.5fr] gap-3">
                    <label class="min-w-0 font-medium">Rating
                      <select v-model="score" class="control mt-1 w-full">
                        <option v-for="n in 5" :key="n" :value="n">{{ n }} / 5</option>
                      </select>
                    </label>
                    <label class="min-w-0 font-medium">Rating icon
                      <select v-model="iconChoice" class="control mt-1 w-full">
                        <option v-for="(emoji, key) in flatspacePickerIcons" :key="key" :value="key">{{ emoji ? emoji + ' ' + key : 'Flat Girl' }}</option>
                        <option v-if="detail.iconId in flatspaceIcons && !(detail.iconId in flatspacePickerIcons)" :value="detail.iconId">Original icon</option>
                        <option value="custom">Custom emoji</option>
                      </select>
                    </label>
                  </div>
                  <div v-if="iconChoice === 'custom'">
                    <label for="emoji" class="font-medium">Custom emoji</label>
                    <input id="emoji" v-model="iconId" class="control mt-1 w-full" :aria-invalid="!iconValid" placeholder="One emoji">
                    <p v-if="!iconValid" class="mt-1 text-xs text-rose-700">Enter a single emoji.</p>
                  </div>
                  <div v-if="status === 'accepted'" class="space-y-2">
                    <label for="priority" class="block font-medium">Manual priority</label>
                    <div class="flex flex-wrap items-center gap-3">
                      <input id="priority" v-model="priority" inputmode="numeric" placeholder="Auto" class="control w-20" :aria-invalid="position === undefined">
                      <button v-if="priority" class="text-xs font-medium text-indigo-700" @click="priority = ''">Return to upload order</button>
                    </div>
                    <p v-if="position === undefined" class="text-xs text-rose-700">Use a positive whole number or leave blank.</p>
                    <p v-else class="text-xs leading-5 text-slate-500">
                      Smaller numbers come first. {{ tied ? 'Tied priority. Earlier uploads appear first.' : 'Unnumbered posts follow in upload order.' }}
                      <strong class="block text-slate-700">{{ placementChanged ? 'Preview' : 'Position' }} · #{{ rank }} {{ rank <= 5 ? '· Landing page and wall' : '· Wall only' }}</strong>
                    </p>
                  </div>
                  <p v-if="dirty && status === 'accepted'" class="text-xs text-amber-800">Changes will appear on the next storefront load.</p>
                  <div class="flex flex-wrap items-center gap-2">
                    <button v-if="status === 'pending'" class="primary" :disabled="!canSave || preview !== 'ready'" @click="decide('accept')">{{ dirty ? 'Save and accept' : 'Accept' }}</button>
                    <button v-if="dirty" :class="status === 'accepted' ? 'primary' : 'control'" :disabled="!canSave" @click="save()">Save changes</button>
                    <button v-if="dirty" class="control" @click="discard">Discard</button>
                  </div>
                </fieldset>
                <details :key="detail.id" class="rounded-lg border border-slate-200 px-3 py-2 text-xs">
                  <summary class="cursor-pointer font-medium text-slate-600">Private details</summary>
                  <dl class="mt-3 space-y-2 wrap-anywhere">
                    <div><dt>Uploaded (UTC)</dt><dd>{{ detail.createdAt }}</dd></div>
                    <div><dt>Source IP</dt><dd>{{ detail.submittedIp }}</dd></div>
                    <div><dt>Submission ID</dt><dd>{{ detail.id }}</dd></div>
                  </dl>
                </details>
                <div class="space-y-2 border-t border-slate-100 pt-4">
                  <template v-if="status !== 'declined'">
                    <button class="control text-rose-700" :disabled="writing || stale" @click="decide('decline')">{{ status === 'pending' ? 'Decline' : 'Take down' }}</button>
                    <p class="text-xs text-slate-500">Moves this post to Declined. You can restore it later.</p>
                  </template>
                  <template v-else>
                    <p v-if="detail.deleting" class="text-amber-800">Deletion incomplete. This post cannot be restored.</p>
                    <button v-else class="primary" :disabled="writing || stale" @click="decide('restore')">Restore for review</button>
                    <button class="block text-xs font-medium text-rose-700 underline" :disabled="writing || stale" @click="decide('delete')">{{ detail.deleting ? 'Retry permanent deletion' : 'Delete permanently' }}</button>
                  </template>
                </div>
                <p v-if="writing" role="status">Saving…</p>
              </div>
            </div>
          </template>
        </section>
      </div>
    </main>
    <dialog ref="modal" class="m-auto w-[min(92vw,26rem)] rounded-xl p-6 shadow-xl backdrop:bg-slate-950/40"
      aria-labelledby="question" @close="answer?.(modal!.returnValue)">
      <form method="dialog" class="space-y-4">
        <p class="eyebrow">{{ workspace }}</p>
        <h2 id="question" class="text-lg font-semibold">{{ question === 'delete' ? 'Delete this post permanently?' : 'Save your changes?' }}</h2>
        <p class="wrap-anywhere text-sm text-slate-600">{{ detail?.caption }}</p>
        <p v-if="question === 'delete'" class="text-sm">The photo, caption and upload details including the IP will be lost. This cannot be undone.</p>
        <div class="flex flex-wrap justify-end gap-2">
          <button autofocus class="control" value="cancel">Cancel</button>
          <button v-if="question === 'delete'" class="rounded-lg bg-rose-700 px-3 py-2 text-sm font-medium text-white" value="delete">Delete permanently</button>
          <template v-else>
            <button class="control" value="discard">Discard</button>
            <button class="primary" value="save" :disabled="!canSave">Save</button>
          </template>
        </div>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
@reference "../assets/css/main.css";
.primary { @apply rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700; }
</style>
