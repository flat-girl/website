<script setup lang="ts">
import sarahIcon from '~/assets/images/sarah-icon.png'

const { environment, switching, switchTo } = useAdminEnvironment()
function selectEnvironment(event: Event) {
  const select = event.target as HTMLSelectElement
  const next = select.value
  // Keep the current environment visible until any pending edits are resolved.
  select.value = environment.value ?? ''
  void switchTo(next)
}
</script>

<template>
  <header class="border-b border-slate-200 bg-white">
    <div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-4 sm:px-8">
      <div class="flex items-center gap-1 sm:gap-6">
        <div class="flex items-center gap-2">
          <img :src="sarahIcon" alt="" width="36" height="36" class="hidden size-9 rounded-lg min-[400px]:block">
          <span class="hidden font-semibold tracking-tight sm:inline">Flat Girl</span>
        </div>
        <nav aria-label="Dashboard" class="flex gap-1 text-sm font-medium text-slate-500">
          <NuxtLink v-for="(path, name) in { Analytics: '/', Flatspace: '/flatspace/' }" :key="path"
            :to="path" class="rounded-lg px-2 py-2 hover:bg-slate-50 sm:px-3" exact-active-class="bg-indigo-50 text-indigo-700">{{ name }}</NuxtLink>
        </nav>
      </div>
      <label class="flex items-center gap-2 text-xs text-slate-500">
        <span class="size-2 rounded-full" :class="!environment ? 'bg-slate-300' :
          environment === 'production' ? 'bg-emerald-500' : 'bg-amber-500'" />
        <span class="sr-only">Environment</span>
        <select :value="environment ?? ''" :disabled="!environment || switching" @change="selectEnvironment"
          class="rounded-md bg-slate-50 px-2 py-1.5 font-medium text-slate-700">
          <option v-if="!environment" value="" disabled>Loading…</option>
          <option value="production">Production</option>
          <option value="beta">Beta</option>
        </select>
      </label>
    </div>
  </header>
</template>
