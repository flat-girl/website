<script setup lang="ts">
const dialog = ref<HTMLDialogElement>()
const picker = ref<HTMLInputElement>()
const photo = ref('')
const message = ref('')

function open() {
  dialog.value?.showModal()
}
defineExpose({ open })

function resetPhoto() {
  if (photo.value) URL.revokeObjectURL(photo.value)
  photo.value = ''
  message.value = ''
  if (picker.value) picker.value.value = ''
}

function choosePhoto() {
  const file = picker.value?.files?.[0]
  if (!file) return
  resetPhoto()
  if (file.size > 20 * 1024 * 1024) message.value = 'Choose a photo up to 20 MiB.'
  else if (!file.type.startsWith('image/')) message.value = 'Choose an image file.'
  else photo.value = URL.createObjectURL(file)
}

function invalidPhoto() {
  resetPhoto()
  message.value = 'Couldn’t open this photo. Try another one.'
}

onBeforeUnmount(resetPhoto)
</script>

<template>
  <button type="button" class="post" aria-haspopup="dialog" :disabled="!dialog" @click="open">
    <svg width="18" height="16" viewBox="0 0 18 16" fill="currentColor" aria-hidden="true">
      <path fill-rule="evenodd" d="M0 3h5l1-2h6l1 2h5v12H0z M13 9a4 4 0 1 0-8 0 4 4 0 1 0 8 0M2 5h3v1H2z" />
      <circle cx="9" cy="9" r="2.5" />
    </svg>
    Post a photo
  </button>
  <dialog ref="dialog" aria-labelledby="photo-heading" @close="resetPhoto">
    <h2 id="photo-heading">Post a photo</h2>
    <form method="dialog">
      <p>Preview only. Your photo stays on this device.</p>
      <input ref="picker" type="file" accept="image/*" aria-label="Choose a photo" @change="choosePhoto">
      <p v-if="message" role="alert">{{ message }}</p>
      <img v-if="photo" :key="photo" :src="photo" alt="Your photo preview" @error="invalidPhoto">
      <footer>
        <button v-if="photo" type="button" @click="resetPhoto">Remove photo</button>
        <button>Close</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.post {
  display: inline-flex; align-items: center; gap: .4rem; white-space: nowrap;
  background: linear-gradient(#fff4cb, #ffc45e); color: #522900; border: 1px solid #ab660d;
  border-radius: 2px; box-shadow: inset 0 0 0 1px #fff8; padding: .45rem .8rem;
  font: bold .9rem Arial, sans-serif;
}
.post:hover { background: #ffe398; }
dialog { width: min(26rem, 94%); padding: 0; border: 2px solid #1857b9; text-align: left; color: #162e53; }
dialog::backdrop { background: #07193599; }
h2 { font-size: 1.1rem; background: #1857b9; color: white; padding: .4rem 1rem; }
form { display: grid; gap: 1rem; padding: 1rem; }
input { min-width: 0; width: 100%; }
img { max-height: 45dvh; margin: auto; }
footer { display: flex; justify-content: end; gap: .5rem; }
</style>
