<script setup lang="ts">
import { onMounted, ref } from 'vue'

const health = ref<string>('checking…')

onMounted(async () => {
  try {
    const res = await fetch('/api/health')
    const data = (await res.json()) as { ok?: boolean }
    health.value = data.ok ? 'API connected (SQLite stub)' : 'API unhealthy'
  } catch {
    health.value = 'API unreachable — is npm run dev:server running?'
  }
})
</script>

<template>
  <main>
    <h1>Build notes</h1>
    <p>{{ health }}</p>
    <p>
      Implement local auth, profiles, and owner-scoped <code>build_notes</code> per
      <code>tasks/03-mini-client-app/prompt.md</code>. No <code>.env</code> required.
    </p>
  </main>
</template>