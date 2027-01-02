<script setup lang="ts">
import { ref } from 'vue'
import type { NoteInput } from './api'

const props = defineProps<{
  initial?: NoteInput
  submitLabel: string
  save: (note: NoteInput) => Promise<void>
  cancelable?: boolean
}>()
const emit = defineEmits<{ cancel: [] }>()

const title = ref(props.initial?.title ?? '')
const body = ref(props.initial?.body ?? '')
const error = ref('')
const busy = ref(false)

async function submit() {
  if (busy.value) return
  error.value = ''
  if (!title.value.trim()) return void (error.value = 'Title is required.')
  busy.value = true
  try {
    await props.save({ title: title.value, body: body.value })
    title.value = ''
    body.value = ''
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="note-form" novalidate @submit.prevent="submit" @input="error = ''" @keydown.ctrl.enter="submit" @keydown.meta.enter="submit">
    <label>
      Title
      <input v-model="title" name="title" placeholder="What are you building?" />
    </label>
    <label>
      Body
      <textarea v-model="body" name="body" rows="5" placeholder="Details, measurements, next steps…"></textarea>
    </label>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div class="actions">
      <button class="primary" type="submit" :disabled="busy">{{ submitLabel }}</button>
      <button v-if="cancelable" type="button" class="ghost" @click="emit('cancel')">Cancel</button>
    </div>
  </form>
</template>
