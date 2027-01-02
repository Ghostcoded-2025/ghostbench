<script setup lang="ts">
import { ref } from 'vue'
import { api, type AuthResult } from './api'

const props = defineProps<{ notice: string }>()
const emit = defineEmits<{ authed: [result: AuthResult] }>()

const RETURNING_KEY = 'build-notes.returning'
const mode = ref<'signup' | 'login'>(localStorage.getItem(RETURNING_KEY) ? 'login' : 'signup')
const displayName = ref('')
const email = ref('')
const password = ref('')
const showPassword = ref(false)
const error = ref('')
const busy = ref(false)

function setMode(next: 'signup' | 'login') {
  mode.value = next
  error.value = ''
}

function validate() {
  if (mode.value === 'signup' && !displayName.value.trim()) return 'Display name is required.'
  if (!email.value.trim()) return 'Email is required.'
  if (!/^[^\s@]+@[^\s@]+$/.test(email.value.trim())) return 'Enter a valid email address.'
  if (!password.value) return 'Password is required.'
  return ''
}

async function submit() {
  error.value = validate()
  if (error.value) return
  busy.value = true
  try {
    const result =
      mode.value === 'signup'
        ? await api.signup(email.value, password.value, displayName.value)
        : await api.login(email.value, password.value)
    localStorage.setItem(RETURNING_KEY, '1')
    emit('authed', result)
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
      <h1>Keep a record of what you build.</h1>
      <p>Decisions, measurements, dead ends and fixes, written down in a notebook only you can open.</p>
      <ul class="auth-points">
        <li>Private to your account</li>
        <li>Stored locally in SQLite</li>
        <li>Works fully offline</li>
      </ul>
    </section>

    <section class="auth-panel">
      <form class="auth-form" novalidate @submit.prevent="submit">
        <div class="tabs" role="tablist">
          <button type="button" role="tab" :aria-selected="mode === 'signup'" @click="setMode('signup')">Sign up</button>
          <button type="button" role="tab" :aria-selected="mode === 'login'" @click="setMode('login')">Sign in</button>
        </div>
        <h2>{{ mode === 'signup' ? 'Create your account' : 'Welcome back' }}</h2>

        <p v-if="error" class="alert" role="alert">{{ error }}</p>
        <p v-else-if="props.notice" class="alert" role="alert">{{ props.notice }}</p>

        <label v-if="mode === 'signup'">
          Display name
          <input v-model="displayName" name="displayName" autocomplete="name" maxlength="100" placeholder="Ada Lovelace" />
        </label>
        <label>
          Email
          <input v-model="email" name="email" type="email" autocomplete="email" placeholder="ada@example.com" />
        </label>
        <label>
          Password
          <span class="password">
            <input
              v-model="password"
              name="password"
              :type="showPassword ? 'text' : 'password'"
              :autocomplete="mode === 'signup' ? 'new-password' : 'current-password'"
            />
            <button type="button" class="link" @click="showPassword = !showPassword">{{ showPassword ? 'Hide' : 'Show' }}</button>
          </span>
        </label>
        <button class="primary wide" :disabled="busy">
          {{ busy ? 'One moment…' : mode === 'signup' ? 'Create account' : 'Sign in' }}
        </button>
      </form>
    </section>
  </main>
</template>
