<script setup lang="ts">
import flatspaceTitle from '~/assets/images/flatspace-title.svg'
import { profile } from '~/content/flatspace'

const portrait = useImages().find(image => image.id === 'sarah-icon')
const { posts, state, retry } = useFlatspaceFeed('wall')
const composer = useTemplateRef('composer')
const ready = ref(false)
onMounted(() => { ready.value = true })
useHead({
  title: 'Flatspace — Boring Flat Girl',
  link: [{ rel: 'canonical', href: 'https://flatgirl.net/flatspace/' }],
})
</script>

<template>
  <main class="flatspace">
    <header>
      <h1>
        <span class="sr-only">Flatspace — a place for flat girl</span>
        <img :src="localAssetPath(flatspaceTitle)" alt="" width="1166" height="490">
      </h1>
      <nav aria-label="Flatspace">
        <NuxtLink to="/"><span aria-hidden="true">← </span>Back to blanket</NuxtLink>
        <a href="#about">About me</a>
        <a href="#friends">Top 8</a>
        <a href="#wall">The wall</a>
      </nav>
    </header>
    <div class="columns">
      <div class="sidebar">
        <section aria-labelledby="profile-name">
          <div class="profile-header">
            <h2 id="profile-name">{{ profile.name }}</h2>
            <button class="shortcut" type="button" aria-haspopup="dialog" :disabled="!composer" @click="composer?.open($event)">Post a photo</button>
          </div>
          <div class="profile">
            <img v-if="portrait" :src="portrait.src" :srcset="portrait.srcset" sizes="144px" width="144" height="144" alt="">
            <div>
              <p class="quote">{{ profile.quote }}</p>
              <p>{{ profile.location }}</p>
              <p class="online">Online Now!</p>
              <p><strong>Current mood</strong><br>{{ profile.mood }} <span aria-hidden="true">🫠</span></p>
            </div>
          </div>
        </section>
        <section class="panel">
          <h2>Flat Girl’s Details</h2>
          <dl>
            <div v-for="[key, value] in profile.details" :key="key">
              <dt>{{ key }}</dt><dd>{{ value }}</dd>
            </div>
          </dl>
        </section>
        <section id="friends" class="panel" tabindex="-1">
          <h2>Flat Girl’s Top 8</h2>
          <ol>
            <li v-for="(friend, i) in profile.friends" :key="friend">
              {{ friend }}
              <span class="friend" :style="{ backgroundPosition: (i % 4) * 100 / 3 + '% ' + Math.floor(i / 4) * 100 + '%' }" />
            </li>
          </ol>
        </section>
      </div>
      <div class="content">
        <section id="about" class="blurbs" tabindex="-1">
          <h2>Flat Girl’s Blurbs</h2>
          <h3>About me</h3>
          <p>{{ profile.about }}</p>
          <h3>Who I’d like to meet</h3>
          <p>{{ profile.meet }}</p>
        </section>
        <section class="bulletin">
          <h2><span aria-hidden="true">📌</span> Latest bulletin</h2>
          <p>{{ profile.bulletin }}</p>
        </section>
        <section id="wall" tabindex="-1" aria-labelledby="wall-title">
          <div class="wall-header">
            <h2 id="wall-title">The wall</h2>
            <FlatspacePostPhoto ref="composer" />
          </div>
          <div v-if="posts.length" class="posts">
            <FlatspacePost v-for="post in posts" :key="post.picture" :post="post" />
          </div>
          <div v-else class="notice" role="status">
            <template v-if="state === 'loading'">Loading photos…</template>
            <template v-else-if="state === 'error'">
              Couldn’t load the wall. <button type="button" :disabled="!ready" @click="retry">Try again</button>
            </template>
            <template v-else>First one here? Post a photo of Flat Girl!</template>
          </div>
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
:global(body:has(main.flatspace)) { background: #e6eef9; }
main {
  max-width: 60rem; margin: 0 auto 1.75rem; background: white; color: #141414;
  font: .9375rem/1.4 Arial, sans-serif; border: 1px solid #a6bfe1; border-top: 0;
}
h1 {
  margin: 0; padding: 1rem 3%; background: #a3d6ff url('~/assets/flatspace/sky.svg') right center / cover;
}
h1 img { width: min(56%, 14.75rem); }
nav { display: flex; align-items: center; background: #124eaa; border-top: 1px solid #457ecd; }
nav a { padding: .55rem 1rem; color: white; font-weight: bold; font-size: .875rem; text-underline-offset: .15rem; }
nav a:first-child { margin-right: auto; }
nav a:hover { background: #053277; }
.columns { display: grid; grid-template-columns: 34% minmax(0, 1fr); gap: 1.25rem; padding: 1.25rem; }
.sidebar, .content { display: flex; min-width: 0; flex-direction: column; gap: 1rem; }
section { scroll-margin-top: .75rem; }
h2, h3 { font-size: 1rem; margin: 0; }
.profile-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: .5rem; }
.shortcut { display: none; border: 0; font-weight: bold; color: #124eaa; text-decoration: underline; padding: .5rem 0; }
#profile-name { font-size: 1.5rem; line-height: 1.15; }
.profile { display: grid; grid-template-columns: 46% 1fr; gap: .875rem; align-items: center; font-size: .875rem; }
.profile img { background: #d4eaff; border: 1px solid #a6bfe1; width: 100%; }
.quote { margin-bottom: .65rem; font-style: italic; }
.online { font-weight: bold; font-size: .8125rem; color: #287323; margin: .25rem 0 .6rem; }
.online::before { content: ''; display: inline-block; height: .55rem; width: .55rem; margin-right: .3rem; background: #69dc37; border: 1px solid #40811a; border-radius: 50%; }
.panel { border: 2px solid #73a6e6; }
.panel h2 { padding: .25rem .5rem; background: #73a6e6; color: #082a58; }
dl { margin: 0; padding: 2px; }
dl div { display: grid; grid-template-columns: 39% 1fr; gap: 2px; }
dl div + div { margin-top: 2px; }
dt, dd { margin: 0; padding: .25rem .35rem; font-size: .875rem; }
dt { background: #bedbfa; color: #174582; font-weight: bold; }
dd { background: #e6f2ff; }
ol { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .7rem .35rem; padding: .55rem; list-style: none; margin: 0; }
li { display: flex; flex-direction: column; justify-content: end; font-size: .75rem; font-weight: bold; color: #134683; text-align: center; }
.friend { display: block; aspect-ratio: 1; background-image: url('~/assets/flatspace/top-eight.webp'); background-size: 400% 200%; margin-top: .2rem; }
.blurbs h2 { color: #8f3200; background: #ffd4a0; padding: .3rem .55rem; }
.blurbs h3 { color: #b33b00; margin: .625rem .5rem .125rem; font-size: .9375rem; }
.blurbs p { margin-inline: .5rem; }
.bulletin { border: 1px dashed #c3a553; padding: .6rem .75rem; background: #fffbe3; }
.bulletin h2 { color: #843a15; font-size: .875rem; margin-bottom: .15rem; }
#wall { border: 2px solid #1857b9; }
.wall-header { display: flex; align-items: center; justify-content: space-between; padding: .35rem .55rem .45rem; background: #1857b9; color: white; }
.wall-header h2 { font-size: 1.1rem; }
.posts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .75rem; padding: .75rem; }
.notice { text-align: center; padding: 2rem 1rem; }
@media (max-width: 50rem) {
  .columns { grid-template-columns: minmax(0, 1fr); padding: .875rem; gap: 1rem; }
  .sidebar, .content { display: contents; }
  .shortcut { display: block; }
  .profile { grid-template-columns: min(40%, 9rem) 1fr; }
  .panel { order: 1; }
  #wall { order: 2; }
  .posts { grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); }
  nav a { padding: .6rem .65rem; font-size: .8125rem; }
}
@media (max-width: 34rem) {
  nav a { padding-inline: .5rem; }
  nav a:nth-child(2) { display: none; }
  h1 { background-position: right -2rem center; background-size: auto 100%; }
  .wall-header { padding-inline: .5rem; }
  .posts { grid-template-columns: 1fr; gap: 1.25rem; }
}
</style>
