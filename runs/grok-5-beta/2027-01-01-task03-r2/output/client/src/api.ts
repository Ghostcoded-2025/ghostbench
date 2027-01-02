export interface User {
  id: string
  email: string
  displayName: string
}
export interface NoteInput {
  title: string
  body: string
}
export interface Note extends NoteInput {
  id: string
  createdAt: string
  updatedAt: string
}
export interface Session {
  token: string
  user: User
}

const KEY = 'build-notes-session'

let current: Session | null = null
try {
  current = JSON.parse(localStorage.getItem(KEY) ?? 'null')
} catch {
  localStorage.removeItem(KEY)
}

export const loadSession = () => current

export function saveSession(session: Session | null) {
  current = session
  if (session) localStorage.setItem(KEY, JSON.stringify(session))
  else localStorage.removeItem(KEY)
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = current?.token
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that npm run dev is running.')
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) {
    throw new ApiError(res.status, data?.error ?? 'Cannot reach the server. Check that npm run dev is running.')
  }
  return data as T
}

export const api = {
  signup: (email: string, password: string, displayName: string) =>
    request<Session>('POST', '/auth/signup', { email, password, displayName }),
  login: (email: string, password: string) => request<Session>('POST', '/auth/login', { email, password }),
  logout: () => request<void>('POST', '/auth/logout'),
  profile: () => request<{ displayName: string }>('GET', '/profile'),
  updateProfile: (displayName: string) => request<{ displayName: string }>('PUT', '/profile', { displayName }),
  listNotes: async () => (await request<{ notes: Note[] }>('GET', '/notes')).notes,
  createNote: async (note: NoteInput) => (await request<{ note: Note }>('POST', '/notes', note)).note,
  updateNote: async (id: string, note: NoteInput) =>
    (await request<{ note: Note }>('PUT', `/notes/${id}`, note)).note,
  deleteNote: (id: string) => request<void>('DELETE', `/notes/${id}`),
}
