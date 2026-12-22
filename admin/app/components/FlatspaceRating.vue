<script setup lang="ts">
import sarah from '~/assets/images/sarah-icon.png'
import type { Submission } from '#shared/flatspace'
import { flatspaceIcons as icons } from '#shared/flatspace'
const props = defineProps<{ post: Pick<Submission, 'score' | 'iconId'> }>()
const icon = computed(() => Object.hasOwn(icons, props.post.iconId) ? icons[props.post.iconId as keyof typeof icons] : props.post.iconId)
</script>

<template>
  <span class="inline-flex items-center" role="img" :aria-label="post.score + ' out of 5 ' + (icon === null ? 'Flat Girl' : icon)">
    <template v-if="icon === null">
      <img v-for="i in post.score" :key="i" :src="sarah" alt="" class="size-[1.25em]">
    </template>
    <span v-else aria-hidden="true">{{ icon?.repeat(post.score) }}</span>
  </span>
</template>
