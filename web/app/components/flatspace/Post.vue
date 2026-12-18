<script setup lang="ts">
import type { FlatspacePost } from '~/utils/flatspace'

const props = defineProps<{ post: FlatspacePost }>()
const photo = ref<HTMLImageElement>()
const failed = ref(false)
watch(() => props.post.picture, () => { failed.value = false })
onMounted(() => {
  // A prerendered photo can fail before Vue attaches the error listener.
  if (photo.value?.complete && !photo.value.naturalWidth) failed.value = true
})
</script>

<template>
  <figure>
    <p v-if="failed" class="missing">Photo unavailable</p>
    <img v-else ref="photo" class="picture" :src="localAssetPath(post.picture)" alt="" width="720" height="960"
      loading="lazy" @error="failed = true">
    <figcaption>
      {{ post.caption }}
      <FlatspaceRating :icon-id="post.iconId" :score="post.score" />
    </figcaption>
  </figure>
</template>

<style scoped>
figure { display: flex; flex-direction: column; min-width: 0; text-align: center; }
.picture, .missing { width: 100%; aspect-ratio: 3 / 4; object-fit: contain; background: #edf4ff; }
.missing { display: grid; place-items: center; color: #405575; font-size: .875rem; }
figcaption { display: flex; flex-direction: column; justify-content: space-between; flex: 1; padding: .625rem .15rem 0; font-size: .9375rem; overflow-wrap: anywhere; text-wrap: balance; }
</style>
