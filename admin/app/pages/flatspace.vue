<script setup lang="ts">
useHead({ title: 'Flatspace · Flat Girl Admin' })
const { environment } = useAdminEnvironment()
</script>

<template>
  <div>
    <FlatspaceModeration v-if="environment === 'beta'" />
    <main v-else class="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-8 sm:py-8">
      <div>
        <p class="eyebrow">Moderation</p>
        <h1 class="mt-1 text-3xl font-semibold tracking-tight">Flatspace</h1>
      </div>
      <p v-if="environment" role="status" class="panel p-5 text-sm text-slate-600">
        Production moderation is unavailable. Select Beta in the header to review posts.
      </p>
    </main>
  </div>
</template>
