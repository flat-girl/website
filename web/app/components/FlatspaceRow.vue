<script setup lang="ts">
import flatspaceTitle from '~/assets/images/flatspace-title.svg'
import { landingPosts } from '~/content/flatspace'
</script>

<template>
  <section v-if="landingPosts.length" aria-labelledby="flatspace-title">
    <h2 id="flatspace-title">
      <span class="sr-only">Flatspace — a place for flat girl</span>
      <img :src="localAssetPath(flatspaceTitle)" alt="" width="1166" height="490">
    </h2>
    <div class="posts" tabindex="0" role="group" aria-label="Flatspace posts">
      <FlatspacePost v-for="post in landingPosts" :key="post.picture" :post="post" />
    </div>
    <NuxtLink to="/flatspace/">Visit Flatspace</NuxtLink>
  </section>
</template>

<style scoped>
section { margin: 2.5rem auto 0; text-align: center; }
h2 { max-width: 18rem; margin: 0 auto 1rem; }
.posts { display: flex; gap: 1rem; overflow-x: auto; scroll-snap-type: x proximity; margin-bottom: 1rem; }
.posts > figure { flex: 0 0 max(15rem, calc(50% - .5rem)); scroll-snap-align: start; }
a { color: #1857b9; font-weight: 700; }
</style>
