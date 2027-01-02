<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { api, ApiError, type Note } from './api'

defineProps<{ email: string }>()
const emit = defineEmits<{ signout: []; expired: [] }>()

const displayName = ref('')
const notes = ref<Note[]>([])
const loading = ref(true)
const pageError = ref('')
const toast = ref('')
let toastTimer: number | undefined

const draft = ref({ title: '', body: '' })
const draftError = ref('')
const creating = ref(false)

const query = ref('')
const editingId = ref<string | null>(null)
const edit = ref({ title: '', body: '' })
const editError = ref('')
const saving = ref(false)
const confirmId = ref<string | null>(null)

const editingProfile = ref(false)
const profileDraft = ref('')
const profileError = ref('')

// Deep link: #/notes/<id> fetches that single note from the API.
const focusId = ref<string | null>(null)
const focused = ref<Note | null>(null)
const focusError = ref('')

function message(e: unknown) {
  if (e instanceof ApiError && e.status === 401) emit('expired')
  return (e as Error).message
}

function notify(text: string) {
  toast.value = text
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.value = ''), 2500)
}

const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? notes.value.filter((n) => `${n.title}\n${n.body}`.toLowerCase().includes(q)) : notes.value
})

const shown = computed(() => (focusId.value ? (focused.value ? [focused.value] : []) : visible.value))

const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const when = (iso: string) => fmt.format(new Date(iso))

async function syncRoute() {
  const match = /^#\/notes\/(.+)$/.exec(location.hash)
  editingId.value = confirmId.value = null
  focused.value = null
  focusError.value = ''
  if (!match) {
    focusId.value = null
    return
  }
  let id = match[1]
  try {
    id = decodeURIComponent(id)
  } catch {
    /* keep raw id */
  }
  focusId.value = id
  try {
    const note = await api.note(id)
    if (focusId.value === id) focused.value = note
  } catch (e) {
    if (focusId.value !== id) return
    focusError.value =
      e instanceof ApiError && (e.status === 404 || e.status === 403)
        ? `The server returned ${e.status}: this note does not exist or belongs to another account.`
        : message(e)
  }
}

function backToList() {
  location.hash = ''
}

onMounted(async () => {
  window.addEventListener('hashchange', syncRoute)
  syncRoute()
  try {
    const [profile, list] = await Promise.all([api.profile(), api.notes()])
    displayName.value = profile.displayName
    notes.value = list
  } catch (e) {
    pageError.value = message(e)
  } finally {
    loading.value = false
  }
})
onUnmounted(() => {
  window.removeEventListener('hashchange', syncRoute)
  clearTimeout(toastTimer)
})

async function create() {
  if (!draft.value.title.trim()) {
    draftError.value = 'Title is required.'
    return
  }
  draftError.value = ''
  creating.value = true
  try {
    notes.value.unshift(await api.createNote(draft.value))
    draft.value = { title: '', body: '' }
    query.value = ''
    if (focusId.value) backToList()
    notify('Note added')
  } catch (e) {
    draftError.value = message(e)
  } finally {
    creating.value = false
  }
}

function startEdit(note: Note) {
  confirmId.value = null
  editingId.value = note.id
  edit.value = { title: note.title, body: note.body }
  editError.value = ''
}

async function save(id: string) {
  if (!edit.value.title.trim()) {
    editError.value = 'Title is required.'
    return
  }
  saving.value = true
  try {
    const updated = await api.updateNote(id, edit.value)
    notes.value = [updated, ...notes.value.filter((n) => n.id !== id)]
    if (focused.value?.id === id) focused.value = updated
    editingId.value = null
    notify('Changes saved')
  } catch (e) {
    editError.value = message(e)
  } finally {
    saving.value = false
  }
}

async function remove(id: string) {
  try {
    await api.deleteNote(id)
    notes.value = notes.value.filter((n) => n.id !== id)
    confirmId.value = null
    if (focusId.value) backToList()
    notify('Note deleted')
  } catch (e) {
    pageError.value = message(e)
  }
}

function startProfile() {
  profileDraft.value = displayName.value
  profileError.value = ''
  editingProfile.value = true
}

async function saveProfile() {
  if (!profileDraft.value.trim()) {
    profileError.value = 'Display name is required.'
    return
  }
  try {
    displayName.value = (await api.updateProfile(profileDraft.value)).displayName
    editingProfile.value = false
    notify('Profile updated')
  } catch (e) {
    profileError.value = message(e)
  }
}
</script>

<template>
  <header class="topbar">
    <a class="brand" href="#"><span class="logo" aria-hidden="true"></span>Build Notes</a>
    <div class="account">
      <form v-if="editingProfile" class="profile-form" @submit.prevent="saveProfile" @keydown.esc="editingProfile = false">
        <input v-model="profileDraft" aria-label="Display name" maxlength="100" />
        <button class="primary small">Save</button>
        <button type="button" class="ghost small" @click="editingProfile = false">Cancel</button>
        <span v-if="profileError" class="field-error" role="alert">{{ profileError }}</span>
      </form>
      <template v-else>
        <span class="avatar" aria-hidden="true">{{ displayName.charAt(0).toUpperCase() }}</span>
        <span class="who"><strong>{{ displayName }}</strong><small>{{ email }}</small></span>
        <button class="ghost small" @click="startProfile">Edit profile</button>
      </template>
      <button class="ghost small" @click="emit('signout')">Sign out</button>
    </div>
  </header>

  <main class="workspace">
    <aside>
      <form class="composer" novalidate @submit.prevent="create" @keydown.ctrl.enter="create" @keydown.meta.enter="create">
        <h2>New note</h2>
        <p v-if="draftError" class="alert" role="alert">{{ draftError }}</p>
        <label>
          Title
          <input v-model="draft.title" name="title" maxlength="200" placeholder="What did you work on?" />
        </label>
        <label>
          Details
          <textarea v-model="draft.body" name="body" rows="8" maxlength="20000" placeholder="Decisions, measurements, what to try next…"></textarea>
        </label>
        <button class="primary wide" :disabled="creating">{{ creating ? 'Adding…' : 'Add note' }}</button>
      </form>
    </aside>

    <section class="list">
      <div class="list-head">
        <template v-if="focusId">
          <h1>Note</h1>
          <button class="ghost" @click="backToList">← All notes</button>
        </template>
        <template v-else>
          <h1>Your notes <span class="count">{{ notes.length }}</span></h1>
          <input v-if="notes.length" v-model="query" class="search" type="search" placeholder="Search notes" aria-label="Search notes" />
        </template>
      </div>

      <p v-if="pageError" class="alert" role="alert">{{ pageError }}</p>
      <div v-if="focusError" class="empty denied" role="alert">
        <h2>Note not found</h2>
        <p>{{ focusError }}</p>
        <code>{{ focusId }}</code>
      </div>
      <p v-else-if="loading || (focusId && !focused)" class="muted">Loading…</p>
      <div v-else-if="!shown.length && !pageError" class="empty">
        <h2>{{ notes.length ? 'No matching notes' : 'No notes yet' }}</h2>
        <p>{{ notes.length ? 'Try a different search.' : 'Add your first note. Only your account can see it.' }}</p>
      </div>

      <article v-for="note in shown" :key="note.id" class="note">
        <form v-if="editingId === note.id" class="editor" novalidate @submit.prevent="save(note.id)" @keydown.esc="editingId = null">
          <p v-if="editError" class="alert" role="alert">{{ editError }}</p>
          <input v-model="edit.title" aria-label="Edit title" maxlength="200" />
          <textarea v-model="edit.body" aria-label="Edit details" rows="6" maxlength="20000"></textarea>
          <div class="actions">
            <button class="primary small" :disabled="saving">Save changes</button>
            <button type="button" class="ghost small" @click="editingId = null">Cancel</button>
          </div>
        </form>
        <template v-else>
          <h2><a :href="`#/notes/${note.id}`">{{ note.title }}</a></h2>
          <p v-if="note.body" class="body">{{ note.body }}</p>
          <footer>
            <time :datetime="note.updatedAt" :title="`Created ${when(note.createdAt)}`">
              {{ note.updatedAt === note.createdAt ? 'Created' : 'Edited' }} {{ when(note.updatedAt) }}
            </time>
            <div v-if="confirmId === note.id" class="actions">
              <span class="muted">Delete this note?</span>
              <button class="danger small" @click="remove(note.id)">Confirm delete</button>
              <button class="ghost small" @click="confirmId = null">Keep</button>
            </div>
            <div v-else class="actions">
              <button class="ghost small" @click="startEdit(note)">Edit</button>
              <button class="ghost small" @click="confirmId = note.id">Delete</button>
            </div>
          </footer>
        </template>
      </article>
    </section>
  </main>

  <div v-if="toast" class="toast" role="status">{{ toast }}</div>
</template>
