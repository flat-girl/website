<script setup lang="ts">
import sarahFavicon from '~/assets/images/favicon.ico?url'
provideAdminEnvironment()
useHead({ link: [{ key: 'sarah-favicon', rel: 'icon', type: 'image/x-icon', href: sarahFavicon }] })
</script>

<template>
  <AdminHeader />
  <NuxtPage :keepalive="{ include: ['AnalyticsPage'] }" />
</template>
