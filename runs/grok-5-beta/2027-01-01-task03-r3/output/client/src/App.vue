<script setup lang="ts">
import { ref } from 'vue'
import AuthForm from './components/AuthForm.vue'
import Workspace from './components/Workspace.vue'
import { api, loadSession, saveSession, setUnauthorizedHandler, type Session } from './api'

const session = ref<Session | null>(loadSession())
const notice = ref('')

function setSession(next: Session | null) {
  saveSession(next)
  session.value = next
}

function onSignedIn(next: Session) {
  notice.value = ''
  setSession(next)
}

function onRenamed(displayName: string) {
  if (session.value) setSession({ ...session.value, user: { ...session.value.user, displayName } })
}

async function signOut() {
  await api.logout().catch(() => {})
  setSession(null)
}

setUnauthorizedHandler(() => {
  notice.value = 'Your session has expired. Please sign in again.'
  setSession(null)
})
</script>

<template>
  <Workspace
    v-if="session"
    :key="session.user.id"
    :user="session.user"
    @renamed="onRenamed"
    @sign-out="signOut"
  />
  <AuthForm v-else :notice="notice" @signed-in="onSignedIn" />
</template>
