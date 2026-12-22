<script setup lang="ts">
const readOnly = useRuntimeConfig().public.flatspaceTarget === 'production-preview'
const ready = ref(false)
const showing = ref(false)
let opener: HTMLElement | null
onMounted(() => { ready.value = true })

function open(event: MouseEvent) {
  if (readOnly) return
  opener = event.currentTarget as HTMLElement
  showing.value = true
}
defineExpose({ open })

async function close() {
  showing.value = false
  await nextTick()
  opener?.focus({ preventScroll: true })
}
</script>

<template>
  <button v-if="!readOnly" type="button" class="post" aria-haspopup="dialog" :disabled="!ready" @click="open">
    <svg width="18" height="16" viewBox="0 0 18 16" fill="currentColor" aria-hidden="true">
      <path fill-rule="evenodd" d="M0 3h5l1-2h6l1 2h5v12H0z M13 9a4 4 0 1 0-8 0 4 4 0 1 0 8 0M2 5h3v1H2z" />
      <circle cx="9" cy="9" r="2.5" />
    </svg>
    Post a photo
  </button>
  <FlatspaceSubmissionDialog v-if="showing" @close="close" />
</template>

<style scoped>
.post {
  display: inline-flex; align-items: center; gap: .4rem; white-space: nowrap;
  background: linear-gradient(#fff4cb, #ffc45e); color: #522900; border: 1px solid #ab660d;
  border-radius: 2px; box-shadow: inset 0 0 0 1px #fff8; padding: .45rem .8rem;
  font: bold .9rem Arial, sans-serif;
}
.post:hover { background: #ffe398; }
</style>
