<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { api, ApiError, errorMessage, type Note, type User } from '../api'

const props = defineProps<{ user: User }>()
const emit = defineEmits<{ renamed: [displayName: string]; signOut: [] }>()

const notes = ref<Note[]>([])
const loading = ref(true)
const listError = ref('')
const search = ref('')

const title = ref('')
const body = ref('')
const createError = ref('')
const creating = ref(false)

const editingId = ref<string | null>(null)
const editTitle = ref('')
const editBody = ref('')
const editError = ref('')
const saving = ref(false)

const deleted = ref<Note | null>(null)

const editingProfile = ref(false)
const profileName = ref('')
const profileError = ref('')

// Deep link: #/notes/<id> loads a single note through GET /api/notes/:id
const focusId = ref<string | null>(null)
const focusNote = ref<Note | null>(null)
const focusError = ref('')

const initials = computed(() =>
  props.user.displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join(''),
)

const visibleNotes = computed(() => {
  if (focusId.value) return focusNote.value ? [focusNote.value] : []
  const term = search.value.trim().toLowerCase()
  if (!term) return notes.value
  return notes.value.filter((n) => `${n.title}\n${n.body}`.toLowerCase().includes(term))
})

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

async function syncRoute() {
  const match = /^#\/notes\/(.+)$/.exec(location.hash)
  let id: string | null = null
  if (match) {
    try {
      id = decodeURIComponent(match[1])
    } catch {
      id = match[1]
    }
  }
  focusId.value = id
  focusNote.value = null
  focusError.value = ''
  editingId.value = null
  deleted.value = null
  if (!id) return
  try {
    const note = await api.getNote(id)
    if (focusId.value === id) focusNote.value = note
  } catch (err) {
    if (focusId.value !== id) return
    focusError.value =
      err instanceof ApiError && err.status === 404
        ? 'Note not found. It may have been deleted, or it belongs to another account.'
        : errorMessage(err)
  }
}

function closeFocus() {
  location.hash = ''
}

onMounted(async () => {
  window.addEventListener('hashchange', syncRoute)
  syncRoute()
  try {
    const [profile, list] = await Promise.all([api.getProfile(), api.listNotes()])
    notes.value = list
    if (profile.displayName !== props.user.displayName) emit('renamed', profile.displayName)
  } catch (err) {
    listError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
})
onUnmounted(() => window.removeEventListener('hashchange', syncRoute))

async function createNote() {
  createError.value = title.value.trim() ? '' : 'Title is required'
  if (createError.value || creating.value) return
  creating.value = true
  try {
    const note = await api.createNote(title.value, body.value)
    notes.value.unshift(note)
    title.value = ''
    body.value = ''
    search.value = ''
  } catch (err) {
    createError.value = errorMessage(err)
  } finally {
    creating.value = false
  }
}

function startEdit(note: Note) {
  editingId.value = note.id
  editTitle.value = note.title
  editBody.value = note.body
  editError.value = ''
}

async function saveEdit(id: string) {
  editError.value = editTitle.value.trim() ? '' : 'Title is required'
  if (editError.value || saving.value) return
  saving.value = true
  try {
    const updated = await api.updateNote(id, editTitle.value, editBody.value)
    notes.value = notes.value.map((n) => (n.id === id ? updated : n))
    if (focusNote.value?.id === id) focusNote.value = updated
    editingId.value = null
  } catch (err) {
    editError.value = errorMessage(err)
  } finally {
    saving.value = false
  }
}

async function deleteNote(note: Note) {
  listError.value = ''
  try {
    await api.deleteNote(note.id)
    notes.value = notes.value.filter((n) => n.id !== note.id)
    if (focusId.value) {
      history.replaceState(null, '', location.pathname + location.search)
      await syncRoute()
    }
    deleted.value = note
  } catch (err) {
    listError.value = errorMessage(err)
  }
}

async function undoDelete() {
  const note = deleted.value
  if (!note) return
  deleted.value = null
  try {
    notes.value.unshift(await api.createNote(note.title, note.body))
  } catch (err) {
    listError.value = errorMessage(err)
  }
}

function startProfileEdit() {
  profileName.value = props.user.displayName
  profileError.value = ''
  editingProfile.value = true
}

async function saveProfile() {
  profileError.value = profileName.value.trim() ? '' : 'Display name is required'
  if (profileError.value) return
  try {
    const { displayName } = await api.updateProfile(profileName.value)
    emit('renamed', displayName)
    editingProfile.value = false
  } catch (err) {
    profileError.value = errorMessage(err)
  }
}
</script>

<template>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="#"><span class="logo" aria-hidden="true">◆</span> Build Notes</a>
      <div class="account">
        <span class="avatar" aria-hidden="true">{{ initials }}</span>
        <div class="who">
          <strong data-testid="display-name">{{ user.displayName }}</strong>
          <span>{{ user.email }}</span>
        </div>
        <button class="btn ghost" type="button" @click="startProfileEdit">Profile</button>
        <button class="btn" type="button" @click="emit('signOut')">Sign out</button>
      </div>
    </div>
  </header>

  <main class="workspace">
    <form v-if="editingProfile" class="card profile-form" novalidate @submit.prevent="saveProfile">
      <div class="field grow">
        <label for="profileName">Display name</label>
        <input id="profileName" v-model="profileName" name="displayName" />
      </div>
      <div class="actions">
        <button class="btn primary" type="submit">Save profile</button>
        <button class="btn ghost" type="button" @click="editingProfile = false">Cancel</button>
      </div>
      <p v-if="profileError" class="alert error full" role="alert">{{ profileError }}</p>
    </form>

    <div v-if="focusId" class="focus-head">
      <button class="btn ghost" type="button" @click="closeFocus">← All notes</button>
      <code class="muted">{{ focusId }}</code>
    </div>

    <div v-else class="hero">
      <h1>Hi, {{ user.displayName }}</h1>
      <p class="muted">Only you can see these notes.</p>
    </div>

    <div class="layout" :class="{ single: focusId }">
      <form v-if="!focusId" class="card composer" novalidate @submit.prevent="createNote" @input="createError = ''">
        <h2>New note</h2>
        <div class="field">
          <label for="title">Title</label>
          <input id="title" v-model="title" name="title" placeholder="What did you build?" />
        </div>
        <div class="field">
          <label for="body">Body</label>
          <textarea id="body" v-model="body" name="body" rows="6" placeholder="Details, decisions, next steps…" />
        </div>
        <p v-if="createError" class="alert error" role="alert">{{ createError }}</p>
        <button class="btn primary block" type="submit" :disabled="creating">Add note</button>
      </form>

      <section class="list" aria-label="Notes">
        <div v-if="!focusId" class="list-head">
          <h2>Your notes <span class="count">{{ notes.length }}</span></h2>
          <input v-if="notes.length" v-model="search" class="search" type="search" placeholder="Search notes" aria-label="Search notes" />
        </div>

        <p v-if="listError" class="alert error" role="alert">{{ listError }}</p>
        <div v-if="deleted" class="alert info toast" role="status">
          <span>Deleted “{{ deleted.title }}”.</span>
          <span class="actions">
            <button class="btn small" type="button" @click="undoDelete">Undo</button>
            <button class="btn small ghost" type="button" @click="deleted = null">Dismiss</button>
          </span>
        </div>

        <div v-if="focusError" class="card empty" role="alert">
          <div class="empty-icon" aria-hidden="true">⊘</div>
          <h2>Can’t open this note</h2>
          <p class="muted">{{ focusError }}</p>
        </div>
        <p v-else-if="loading || (focusId && !focusNote)" class="muted">Loading…</p>
        <div v-else-if="!focusId && !notes.length" class="card empty">
          <div class="empty-icon" aria-hidden="true">✎</div>
          <h2>No notes yet</h2>
          <p class="muted">Add your first build note to get started.</p>
        </div>
        <p v-else-if="!visibleNotes.length" class="muted">No notes match “{{ search }}”.</p>

        <article v-for="note in visibleNotes" :key="note.id" class="card note">
          <form v-if="editingId === note.id" novalidate @submit.prevent="saveEdit(note.id)">
            <div class="field">
              <label :for="`edit-title-${note.id}`">Edit title</label>
              <input :id="`edit-title-${note.id}`" v-model="editTitle" name="editTitle" />
            </div>
            <div class="field">
              <label :for="`edit-body-${note.id}`">Edit body</label>
              <textarea :id="`edit-body-${note.id}`" v-model="editBody" name="editBody" rows="5" />
            </div>
            <p v-if="editError" class="alert error" role="alert">{{ editError }}</p>
            <div class="actions">
              <button class="btn primary" type="submit" :disabled="saving">Save</button>
              <button class="btn ghost" type="button" @click="editingId = null">Cancel</button>
            </div>
          </form>
          <template v-else>
            <div class="note-head">
              <h3><a :href="`#/notes/${note.id}`">{{ note.title }}</a></h3>
              <div class="actions">
                <button class="btn small ghost" type="button" @click="startEdit(note)">Edit</button>
                <button class="btn small danger" type="button" @click="deleteNote(note)">Delete</button>
              </div>
            </div>
            <p v-if="note.body" class="note-body">{{ note.body }}</p>
            <p class="meta">
              Created {{ formatDate(note.createdAt) }}
              <template v-if="note.updatedAt !== note.createdAt"> · Edited {{ formatDate(note.updatedAt) }}</template>
            </p>
          </template>
        </article>
      </section>
    </div>
  </main>
</template>
