<script setup lang="ts">
import { ref } from 'vue'
import { api, loadSession, saveSession, type AuthResult, type Session } from './api'
import AuthView from './AuthView.vue'
import NotesView from './NotesView.vue'

const session = ref<Session | null>(loadSession())
const notice = ref('')

function setSession(next: Session | null) {
  saveSession(next)
  session.value = next
}

function onAuthed({ token, user }: AuthResult) {
  notice.value = ''
  setSession({ token, email: user.email })
}

async function signOut() {
  await api.logout().catch(() => {})
  setSession(null)
}

function onExpired() {
  notice.value = 'Your session has expired. Please sign in again.'
  setSession(null)
}
</script>

<template>
  <NotesView v-if="session" :key="session.token" :email="session.email" @signout="signOut" @expired="onExpired" />
  <AuthView v-else :notice="notice" @authed="onAuthed" />
</template>
