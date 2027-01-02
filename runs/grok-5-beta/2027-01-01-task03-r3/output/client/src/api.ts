export interface User {
  id: string
  email: string
  displayName: string
}

export interface Note {
  id: string
  title: string
  body: string
  createdAt: string
  updatedAt: string
}

export interface Session {
  token: string
  user: User
}

const KEY = 'build-notes.session'

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Session) : null
  } catch {
    return null
  }
}

export function saveSession(session: Session | null) {
  if (session) localStorage.setItem(KEY, JSON.stringify(session))
  else localStorage.removeItem(KEY)
}

let onUnauthorized: () => void = () => {}
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = loadSession()?.token
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that it is running.')
  }

  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith('/auth/')) onUnauthorized()
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status}). Is the API server running?`)
  }
  return data as T
}

const notePath = (id: string) => `/notes/${encodeURIComponent(id)}`

export const api = {
  signup: (email: string, password: string, displayName: string) =>
    request<Session>('POST', '/auth/signup', { email, password, displayName }),
  login: (email: string, password: string) => request<Session>('POST', '/auth/login', { email, password }),
  logout: () => request<void>('POST', '/auth/logout'),
  getProfile: () => request<{ displayName: string }>('GET', '/profile'),
  updateProfile: (displayName: string) => request<{ displayName: string }>('PUT', '/profile', { displayName }),
  listNotes: () => request<{ notes: Note[] }>('GET', '/notes').then((r) => r.notes),
  getNote: (id: string) => request<{ note: Note }>('GET', notePath(id)).then((r) => r.note),
  createNote: (title: string, body: string) =>
    request<{ note: Note }>('POST', '/notes', { title, body }).then((r) => r.note),
  updateNote: (id: string, title: string, body: string) =>
    request<{ note: Note }>('PUT', notePath(id), { title, body }).then((r) => r.note),
  deleteNote: (id: string) => request<void>('DELETE', notePath(id)),
}

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong')
