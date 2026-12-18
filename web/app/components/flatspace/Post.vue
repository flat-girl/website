<script setup lang="ts">
import { flatspaceIcons, type FlatspacePost } from '~/utils/flatspace'

const props = defineProps<{ post: FlatspacePost }>()
const icon = computed(() => flatspaceIcons[props.post.iconId])
const sarah = computed(() => useImages().find(image => image.id === 'sarah-icon'))
</script>

<template>
  <figure>
    <img class="picture" :src="localAssetPath(post.picture)" alt="" width="720" height="960" loading="lazy">
    <figcaption>
      {{ post.caption }}
      <span class="rating" role="img" :aria-label="`${post.score} out of 5 ${icon.label}`">
        <span v-if="icon.emoji" aria-hidden="true">{{ icon.emoji.repeat(post.score) }}</span>
        <template v-else-if="sarah">
          <img v-for="n in post.score" :key="n" :src="sarah.src" width="22" height="22" alt="">
        </template>
      </span>
    </figcaption>
  </figure>
</template>

<style scoped>
figure { min-width: 0; text-align: center; }
.picture { width: 100%; height: auto; }
figcaption { padding: .625rem .25rem 0; font-size: .9375rem; overflow-wrap: anywhere; }
.rating { display: flex; justify-content: center; gap: .125rem; margin-top: .25rem; font-size: 1.25rem; }
</style>
