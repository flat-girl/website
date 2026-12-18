<script setup lang="ts">
import flatspaceTitle from '~/assets/images/flatspace-title.svg'

const { posts } = useFlatspaceFeed('landing')
const strip = ref<HTMLElement>()
const canGoBack = ref(false)
const canGoForward = ref(false)

function measure() {
  const row = strip.value
  canGoBack.value = !!row && row.scrollLeft > 1
  canGoForward.value = !!row && row.scrollLeft + row.clientWidth < row.scrollWidth - 1
}

function move(direction: number) {
  const row = strip.value
  if (!row) return
  row.scrollBy({ left: direction * row.clientWidth })
}

watch(strip, (row, _, onCleanup) => {
  if (row) {
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    onCleanup(() => observer.disconnect())
  }
  measure()
}, { flush: 'post' })
</script>

<template>
  <section v-if="posts.length" aria-labelledby="flatspace-title">
    <h2 id="flatspace-title">
      <span class="sr-only">Flatspace — a place for flat girl</span>
      <img :src="localAssetPath(flatspaceTitle)" alt="" width="1166" height="490">
    </h2>
    <div class="gallery">
      <div ref="strip" class="posts" role="group" aria-label="Flatspace posts" @scroll="measure">
        <FlatspacePost v-for="post in posts" :key="post.picture" :post="post" />
      </div>
      <template v-if="canGoBack || canGoForward">
        <button type="button" aria-label="Previous Flatspace post" :aria-disabled="!canGoBack"
          @click="canGoBack && move(-1)">‹</button>
        <button type="button" aria-label="Next Flatspace post" :aria-disabled="!canGoForward"
          @click="canGoForward && move(1)">›</button>
      </template>
    </div>
    <div class="actions">
      <NuxtLink class="visit" to="/flatspace/">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <circle cx="8" cy="8" r="7" />
          <ellipse cx="8" cy="8" rx="3" ry="7" />
          <path d="M1 8h14" />
        </svg>
        Visit Flatspace
      </NuxtLink>
      <FlatspacePostPhoto />
    </div>
  </section>
</template>

<style scoped>
section {
  margin: 2.5rem auto 0; text-align: center;
  outline: 1px solid #a6bfe1; outline-offset: -1px;
}
h2 {
  margin-bottom: 1rem; padding: .75rem;
  background: #a3d6ff url('~/assets/flatspace/sky.svg#no-sun') center / cover;
}
h2 img { width: 18rem; margin-inline: auto; }
@media (max-width: 42rem) {
  section { margin-inline: -1rem; }
  .gallery { width: calc(100% - 2rem); }
}
.gallery { position: relative; max-width: 27rem; margin-inline: auto; }
.posts {
  margin-inline: auto; max-width: min(20rem, 100% - 4rem);
  display: flex; gap: 1rem; overflow-x: auto; scroll-snap-type: x mandatory;
  scrollbar-width: none; overscroll-behavior-x: contain;
}
/* Keep the first snap point at zero even before the global figure reset loads. */
.posts > figure { margin: 0; flex: 0 0 100%; scroll-snap-align: start; }
@media (prefers-reduced-motion: no-preference) { .posts { scroll-behavior: smooth; } }
button {
  position: absolute; top: 42%; transform: translateY(-50%); left: 0;
  padding: 0; width: 2.5rem; height: 2.5rem; background: #1857b9; border: 2px solid white;
  color: white; border-radius: 50%; font: 2rem/1 Arial, sans-serif;
}
button:last-child { left: auto; right: 0; }
button[aria-disabled="true"] { background: #becce2; cursor: default; }
.actions {
  display: flex; justify-content: center; align-items: center; flex-wrap: wrap; gap: .625rem;
  margin-top: 1rem; padding: 1rem .5rem; background: #e6eef9; border-top: 1px solid #a6bfe1;
}
.visit {
  display: inline-flex; align-items: center; gap: .4rem; white-space: nowrap;
  background: linear-gradient(#fff, #c3d3e8); color: #104585; border: 1px solid #5178a8;
  border-radius: 2px; box-shadow: inset 0 0 0 1px #fff8; padding: .45rem .8rem;
  font: bold .9rem Arial, sans-serif; text-decoration: none;
}
.visit:hover { background: #e3efff; }
@media (max-width: 21rem) {
  .actions { gap: .375rem; }
  .visit { padding-inline: .45rem; }
}
</style>
