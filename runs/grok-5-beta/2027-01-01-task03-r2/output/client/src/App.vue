<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import AuthForm from './AuthForm.vue'
import NoteForm from './NoteForm.vue'
import { api, ApiError, loadSession, saveSession, type Note, type NoteInput, type Session } from './api'

const session = ref<Session | null>(loadSession())
const notes = ref<Note[]>([])
const loading = ref(false)
const error = ref('')
const editingId = ref<string | null>(null)
const query = ref('')

const editingProfile = ref(false)
const nameDraft = ref('')
const profileError = ref('')

const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? notes.value.filter((n) => `${n.title}\n${n.body}`.toLowerCase().includes(q)) : notes.value
})

function setSession(next: Session | null) {
  session.value = next
  saveSession(next)
}

function reset() {
  setSession(null)
  notes.value = []
  editingId.value = null
  editingProfile.value = false
  query.value = ''
  error.value = ''
}

// Drop back to the sign-in screen when the session is no longer valid.
async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) reset()
    throw e
  }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [profile, list] = await guard(() => Promise.all([api.profile(), api.listNotes()]))
    if (session.value) setSession({ ...session.value, user: { ...session.value.user, ...profile } })
    notes.value = list
  } catch (e) {
    if (session.value) error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}

function onSignedIn(next: Session) {
  setSession(next)
  load()
}

async function signOut() {
  await api.logout().catch(() => {})
  reset()
}

async function addNote(input: NoteInput) {
  const note = await guard(() => api.createNote(input))
  notes.value = [note, ...notes.value]
  query.value = ''
}

async function updateNote(id: string, input: NoteInput) {
  const note = await guard(() => api.updateNote(id, input))
  notes.value = [note, ...notes.value.filter((n) => n.id !== id)]
  editingId.value = null
}

async function deleteNote(id: string) {
  error.value = ''
  try {
    await guard(() => api.deleteNote(id))
    notes.value = notes.value.filter((n) => n.id !== id)
  } catch (e) {
    if (session.value) error.value = (e as Error).message
  }
}

function editProfile() {
  nameDraft.value = session.value?.user.displayName ?? ''
  profileError.value = ''
  editingProfile.value = true
}

async function saveProfile() {
  profileError.value = ''
  try {
    const profile = await guard(() => api.updateProfile(nameDraft.value))
    if (session.value) setSession({ ...session.value, user: { ...session.value.user, ...profile } })
    editingProfile.value = false
  } catch (e) {
    profileError.value = (e as Error).message
  }
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

onMounted(() => {
  if (session.value) load()
})
</script>

<template>
  <AuthForm v-if="!session" @signed-in="onSignedIn" />

  <div v-else class="shell">
    <header class="topbar">
      <div class="brand"><span class="logo" aria-hidden="true"></span>Build Notes</div>
      <div class="account">
        <span class="avatar" aria-hidden="true">{{ session.user.displayName.charAt(0).toUpperCase() }}</span>
        <span class="who">
          <strong>{{ session.user.displayName }}</strong>
          <small>{{ session.user.email }}</small>
        </span>
        <button type="button" class="ghost" @click="editProfile">Edit profile</button>
        <button type="button" class="ghost" @click="signOut">Sign out</button>
      </div>
    </header>

    <form v-if="editingProfile" class="card profile-form" novalidate @submit.prevent="saveProfile" @input="profileError = ''">
      <label>
        Display name
        <input v-model="nameDraft" name="displayName" />
      </label>
      <div class="actions">
        <button class="primary" type="submit">Save profile</button>
        <button type="button" class="ghost" @click="editingProfile = false">Cancel</button>
      </div>
      <p v-if="profileError" class="error" role="alert">{{ profileError }}</p>
    </form>

    <main class="workspace">
      <aside class="card composer">
        <h2>New note</h2>
        <NoteForm submit-label="Add note" :save="addNote" />
      </aside>

      <section class="list">
        <div class="list-head">
          <h1>Your notes <span class="count">{{ notes.length }}</span></h1>
          <input v-if="notes.length" v-model="query" type="search" placeholder="Search notes" aria-label="Search notes" />
        </div>

        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <p v-if="loading" class="muted">Loading notes…</p>
        <div v-else-if="!notes.length && !error" class="empty">
          <h3>No notes yet</h3>
          <p>Notes you add are private to {{ session.user.email }}.</p>
        </div>
        <p v-else-if="notes.length && !visible.length" class="muted">No notes match “{{ query }}”.</p>

        <ul v-else class="notes">
          <li v-for="note in visible" :key="note.id" class="card note">
            <NoteForm
              v-if="editingId === note.id"
              :initial="note"
              submit-label="Save"
              cancelable
              :save="(input) => updateNote(note.id, input)"
              @cancel="editingId = null"
            />
            <template v-else>
              <h3>{{ note.title }}</h3>
              <p v-if="note.body" class="note-body">{{ note.body }}</p>
              <footer>
                <time class="muted" :datetime="note.updatedAt">
                  {{ note.updatedAt === note.createdAt ? 'Created' : 'Edited' }} {{ formatDate(note.updatedAt) }}
                </time>
                <div class="actions">
                  <button type="button" class="ghost small" @click="editingId = note.id">Edit</button>
                  <button type="button" class="ghost small danger" @click="deleteNote(note.id)">Delete</button>
                </div>
              </footer>
            </template>
          </li>
        </ul>
      </section>
    </main>
  </div>
</template>
