<script setup lang="ts">
import { storefront, launchSignup, soldOutSignup } from '~/content/storefront'
import plushBlanketTitle from '~/assets/images/plush-blanket-title.svg'

// This Nuxt page owns search/social metadata; Shopify's listing describes its own storefront.
const canonicalUrl = 'https://flatgirl.net/'
const description = 'Plush blanket featuring the Boring Flat Girl design. Includes one blanket.'
const sharePhoto = useImages().find(image => image.id === 'flatgirl-shoota-chair03')
const shareImage = sharePhoto ? new URL(sharePhoto.full, canonicalUrl).href : undefined
useSeoMeta({
  title: storefront.title,
  description,
  ogTitle: storefront.title,
  ogDescription: description,
  ogType: 'website',
  ogUrl: canonicalUrl,
  ogSiteName: 'Flat Girl',
  ogImage: shareImage,
  ogImageAlt: sharePhoto ? 'The Boring Flat Girl plush blanket draped over a chair' : undefined,
  ogImageWidth: sharePhoto?.width,
  ogImageHeight: sharePhoto?.height,
  twitterCard: 'summary_large_image',
  twitterTitle: storefront.title,
  twitterDescription: description,
  twitterImage: shareImage,
  twitterImageAlt: sharePhoto ? 'The Boring Flat Girl plush blanket draped over a chair' : undefined,
})
useHead({ link: [{ rel: 'canonical', href: canonicalUrl }] })

const config = useRuntimeConfig().public
const route = useRoute()
const commerce = computed(() => import.meta.dev && config.commerceSource === 'local'
  ? route.query.commerce !== 'waitlist'
  : config.storefrontMode === 'commerce')
const { product, quantity, maxQuantity, state, submitting, message, refresh, buy } = useCommerce(commerce)
const signupCopy = computed(() => state.value === 'sold-out' ? soldOutSignup
  : state.value === 'closed' ? launchSignup : null)
const commerceRegion = ref<HTMLElement>()
watch(state, async (next, previous) => {
  if (previous !== 'available' || !['sold-out', 'closed', 'failed'].includes(next)) return
  await nextTick()
  const target = commerceRegion.value?.querySelector<HTMLElement>('h2') ?? commerceRegion.value
  target?.focus()
})
</script>

<template>
  <main class="product-page">
    <h1>
      <span class="sr-only">{{ storefront.title }}</span>
      <img :src="localAssetPath(plushBlanketTitle)" alt="" width="839" height="368">
    </h1>
    <SarahCarousel />
    <div class="description">
      <p>Making plush blankets because we can't be the only ones who saw this commercial as kids 🤧</p>
    </div>
    <div ref="commerceRegion" tabindex="-1">
      <p v-if="state === 'loading'" class="commerce-status" role="status">🤖 LOADING 🤖</p>
      <PurchasePanel v-if="product && (state === 'available' || state === 'sold-out')" v-model:quantity="quantity"
        :product="product.product" :max-quantity="maxQuantity" :submitting="submitting" @buy="buy" />
      <SignupForm v-if="signupCopy" :key="state" v-bind="signupCopy"
        :endpoint="config.signupEndpoint" :site-key="config.turnstileSiteKey"
        unavailable-message="Email updates aren't available just yet. Please check back." />
      <p v-if="commerce" role="status" class="purchase-message">{{ message }}</p>
      <button v-if="state === 'failed'" type="button" class="retry" @click="refresh()">Try again? 🥺👉👈</button>
      <noscript v-if="commerce">Enable JavaScript to check availability and buy a blanket.</noscript>
    </div>
    <FlatspaceRow />
    <p class="parody-note">Flat Girl is an independent work of parody art. We are not affiliated with or endorsed by the makers of the original commercial.</p>
  </main>
</template>

<style scoped>
.product-page { width: calc(100% - 2rem); max-width: 40rem; margin-inline: auto; padding-block: 1rem 1.5rem; }
h1 { max-width: 24rem; margin: 0 auto 1rem; }
.description { max-width: 28rem; margin: 2rem auto 0; }
.purchase + .signup { margin-top: 3rem; }
.commerce-status { max-width: 28rem; margin: 1.5rem auto 0; min-height: 17rem; text-align: center; }
.purchase-message:not(:empty) { max-width: 28rem; margin: 1rem auto 0; font-size: .875rem; text-align: center; }
.retry { display: block; margin: .75rem auto 0; }
.parody-note { max-width: 28rem; margin: 2.5rem auto 0; font-size: .75rem; color: #555; text-align: center; }
@media (min-width: 48rem) { .product-page { width: calc(100% - 4rem); } }
</style>
