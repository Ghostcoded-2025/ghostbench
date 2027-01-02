<script setup lang="ts">
import { computed, ref } from 'vue'
import { api, type Session } from './api'

const emit = defineEmits<{ signedIn: [session: Session] }>()

const SEEN = 'build-notes-seen'
const mode = ref<'signup' | 'login'>(localStorage.getItem(SEEN) ? 'login' : 'signup')
const isSignup = computed(() => mode.value === 'signup')
const displayName = ref('')
const email = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)

function switchTo(next: 'signup' | 'login') {
  mode.value = next
  error.value = ''
}

async function submit() {
  if (busy.value) return
  error.value = ''
  if (isSignup.value && !displayName.value.trim()) return void (error.value = 'Display name is required.')
  if (!email.value.trim() || !password.value) return void (error.value = 'Email and password are required.')
  busy.value = true
  try {
    const session = isSignup.value
      ? await api.signup(email.value, password.value, displayName.value)
      : await api.login(email.value, password.value)
    localStorage.setItem(SEEN, '1')
    emit('signedIn', session)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="auth">
    <section class="auth-intro">
      <div class="brand"><span class="logo" aria-hidden="true"></span>Build Notes</div>
      <h1>A private logbook for everything you make.</h1>
      <p>Keep plans, measurements and lessons learned in one place. Your notes stay on this machine, and only you can see them.</p>
    </section>

    <section class="card auth-card">
      <div class="tabs" role="tablist">
        <button type="button" role="tab" :aria-selected="isSignup" @click="switchTo('signup')">Sign up</button>
        <button type="button" role="tab" :aria-selected="!isSignup" @click="switchTo('login')">Sign in</button>
      </div>
      <h2>{{ isSignup ? 'Create your account' : 'Welcome back' }}</h2>

      <form novalidate @submit.prevent="submit" @input="error = ''">
        <label v-if="isSignup">
          Display name
          <input v-model="displayName" name="displayName" autocomplete="name" placeholder="Ada Lovelace" />
        </label>
        <label>
          Email
          <input v-model="email" name="email" type="email" autocomplete="email" placeholder="you@example.com" />
        </label>
        <label>
          Password
          <input
            v-model="password"
            name="password"
            type="password"
            :autocomplete="isSignup ? 'new-password' : 'current-password'"
          />
        </label>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button class="primary wide" type="submit" :disabled="busy">
          {{ busy ? 'Please wait…' : isSignup ? 'Create account' : 'Log in' }}
        </button>
      </form>
    </section>
  </main>
</template>
