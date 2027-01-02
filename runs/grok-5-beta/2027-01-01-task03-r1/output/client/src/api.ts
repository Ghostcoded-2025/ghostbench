export interface Note {
  id: string
  title: string
  body: string
  createdAt: string
  updatedAt: string
}

export interface AuthResult {
  token: string
  user: { id: string; email: string; displayName: string }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

const SESSION_KEY = 'build-notes.session'

export interface Session {
  token: string
  email: string
}

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null')
    return s && typeof s.token === 'string' ? s : null
  } catch {
    return null
  }
}

export function saveSession(session: Session | null) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  else localStorage.removeItem(SESSION_KEY)
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  const session = loadSession()
  if (session) headers.Authorization = `Bearer ${session.token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let res: Response
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that npm run dev is running.')
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const fallback = res.status >= 500 ? 'The server is unavailable. Check that npm run dev is running.' : `Request failed (${res.status}).`
    throw new ApiError(res.status, data?.error ?? fallback)
  }
  return data as T
}

type NoteInput = Pick<Note, 'title' | 'body'>
const notePath = (id: string) => `/notes/${encodeURIComponent(id)}`

export const api = {
  signup: (email: string, password: string, displayName: string) =>
    request<AuthResult>('POST', '/auth/signup', { email, password, displayName }),
  login: (email: string, password: string) => request<AuthResult>('POST', '/auth/login', { email, password }),
  logout: () => request<void>('POST', '/auth/logout'),
  profile: () => request<{ displayName: string }>('GET', '/profile'),
  updateProfile: (displayName: string) => request<{ displayName: string }>('PUT', '/profile', { displayName }),
  notes: async () => (await request<{ notes: Note[] }>('GET', '/notes')).notes,
  note: async (id: string) => (await request<{ note: Note }>('GET', notePath(id))).note,
  createNote: async (input: NoteInput) => (await request<{ note: Note }>('POST', '/notes', input)).note,
  updateNote: async (id: string, input: NoteInput) => (await request<{ note: Note }>('PUT', notePath(id), input)).note,
  deleteNote: (id: string) => request<void>('DELETE', notePath(id)),
}
