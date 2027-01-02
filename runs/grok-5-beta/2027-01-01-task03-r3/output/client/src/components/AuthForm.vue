<script setup lang="ts">
import { computed, ref } from 'vue'
import { api, errorMessage, type Session } from '../api'

defineProps<{ notice: string }>()
const emit = defineEmits<{ signedIn: [session: Session] }>()

const RETURNING = 'build-notes.returning'
const mode = ref<'signup' | 'login'>(localStorage.getItem(RETURNING) ? 'login' : 'signup')
const isSignup = computed(() => mode.value === 'signup')

const displayName = ref('')
const email = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)

function switchMode(next: 'signup' | 'login') {
  mode.value = next
  error.value = ''
}

function validate(): string {
  if (isSignup.value && !displayName.value.trim()) return 'Display name is required'
  if (!email.value.trim()) return 'Email is required'
  if (isSignup.value && !/^[^\s@]+@[^\s@]+$/.test(email.value.trim())) return 'Enter a valid email address'
  if (!password.value) return 'Password is required'
  if (isSignup.value && password.value.length < 6) return 'Password must be at least 6 characters'
  return ''
}

async function submit() {
  error.value = validate()
  if (error.value || busy.value) return
  busy.value = true
  try {
    const session = isSignup.value
      ? await api.signup(email.value, password.value, displayName.value)
      : await api.login(email.value, password.value)
    localStorage.setItem(RETURNING, '1')
    emit('signedIn', session)
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="auth">
    <section class="auth-intro">
      <div class="brand"><span class="logo" aria-hidden="true">◆</span> Build Notes</div>
      <h1>Keep a private log of everything you build.</h1>
      <p>Capture decisions, fixes, and next steps. Your notes stay on this machine and only you can see them.</p>
    </section>

    <section class="card auth-card">
      <div class="tabs" role="tablist">
        <button type="button" role="tab" :aria-selected="isSignup" @click="switchMode('signup')">Sign up</button>
        <button type="button" role="tab" :aria-selected="!isSignup" @click="switchMode('login')">Sign in</button>
      </div>

      <h2>{{ isSignup ? 'Create your account' : 'Welcome back' }}</h2>
      <p v-if="notice && !error" class="alert info" role="status">{{ notice }}</p>

      <form novalidate @submit.prevent="submit" @input="error = ''">
        <div v-if="isSignup" class="field">
          <label for="displayName">Display name</label>
          <input id="displayName" v-model="displayName" name="displayName" autocomplete="name" placeholder="Ada Lovelace" />
        </div>
        <div class="field">
          <label for="email">Email</label>
          <input id="email" v-model="email" name="email" type="email" autocomplete="email" placeholder="you@example.com" />
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input
            id="password"
            v-model="password"
            name="password"
            type="password"
            :autocomplete="isSignup ? 'new-password' : 'current-password'"
            :placeholder="isSignup ? 'At least 6 characters' : 'Your password'"
          />
        </div>
        <p v-if="error" class="alert error" role="alert">{{ error }}</p>
        <button class="btn primary block" type="submit" :disabled="busy">
          {{ busy ? 'Please wait…' : isSignup ? 'Sign up' : 'Sign in' }}
        </button>
      </form>
    </section>
  </main>
</template>
