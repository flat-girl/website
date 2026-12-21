<script setup lang="ts">
import { flatspaceIcons, type FlatspacePost } from '#shared/utils/flatspace'

const props = defineProps<Pick<FlatspacePost, 'iconId' | 'score'>>()
const emoji = computed(() => Object.hasOwn(flatspaceIcons, props.iconId)
  ? flatspaceIcons[props.iconId as keyof typeof flatspaceIcons]
  : props.iconId)
const sarah = computed(() => useImages().find(image => image.id === 'sarah-icon'))
</script>

<template>
  <span class="rating" role="img" :aria-label="`${score} out of 5 ${emoji ?? 'Flat Girl'}`">
    <span v-if="emoji" aria-hidden="true">{{ emoji.repeat(score) }}</span>
    <template v-else-if="sarah">
      <img v-for="n in score" :key="n" :src="sarah.src" width="22" height="22" alt="">
    </template>
  </span>
</template>

<style scoped>
.rating { display: flex; justify-content: center; gap: .125rem; margin-top: .25rem; font-size: 1.25rem; }
</style>
