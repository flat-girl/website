<script setup lang="ts">
import flatspaceTitle from '~/assets/images/flatspace-title.svg'
import { flatspacePosts } from '~/content/flatspace'

const portrait = useImages().find(image => image.id === 'sarah-icon')
useHead({
  title: 'Flatspace — Boring Flat Girl',
  link: [{ rel: 'canonical', href: 'https://flatgirl.net/flatspace/' }],
})
</script>

<template>
  <main>
    <h1>
      <span class="sr-only">Flatspace — a place for flat girl</span>
      <img :src="localAssetPath(flatspaceTitle)" alt="" width="1166" height="490">
    </h1>
    <NuxtLink to="/"><span aria-hidden="true">← </span>Back to blanket</NuxtLink>
    <section aria-labelledby="profile-name">
      <h2 id="profile-name">Flat Girl</h2>
      <div class="profile">
        <img v-if="portrait" :src="portrait.src" :srcset="portrait.srcset" sizes="96px" width="96" height="96" alt="">
        <p><strong>Current mood</strong> horizontal</p>
      </div>
    </section>
    <section aria-labelledby="wall-title">
      <h2 id="wall-title">The wall</h2>
      <div class="wall">
        <FlatspacePost v-for="post in flatspacePosts" :key="post.picture" :post="post" />
      </div>
    </section>
  </main>
</template>

<style scoped>
main { max-width: 48rem; width: calc(100% - 2rem); margin: 2rem auto 4rem; font-family: Arial, sans-serif; }
h1 { max-width: 24rem; margin: 0 auto 1.5rem; }
a { color: #164895; font-weight: bold; }
section { margin-top: 1rem; border: 2px solid #8bbafa; }
h2 { font-size: 1.125rem; padding: .25rem .75rem; background: #1857b9; color: white; }
.profile { display: flex; align-items: center; gap: 1rem; padding: 1rem; }
.wall { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: 1rem; padding: 1rem; }
strong { display: block; color: #164895; }
</style>
