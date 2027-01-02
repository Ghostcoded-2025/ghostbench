import express from 'express'
import crypto from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(crypto.scrypt)
const SESSION_MS = 7 * 24 * 60 * 60 * 1000
const LIMITS = { email: 254, password: 1024, displayName: 100, title: 200, body: 20000 }

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message)
}
const now = () => new Date().toISOString()
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next)

async function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const key = await scrypt(password, salt, 64)
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`
}

async function verifyPassword(password, stored) {
  const [, salt, hash] = stored.split('$')
  const key = await scrypt(password, Buffer.from(salt, 'hex'), 64)
  return crypto.timingSafeEqual(key, Buffer.from(hash, 'hex'))
}

const digest = (token) => crypto.createHash('sha256').update(token).digest('hex')

function requiredText(value, label, max) {
  if (typeof value !== 'string' || !value.trim()) fail(400, `${label} is required.`)
  const text = value.trim()
  if (text.length > max) fail(400, `${label} must be ${max} characters or fewer.`)
  return text
}

function noteBody(value, fallback = '') {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string') fail(400, 'Body must be text.')
  if (value.length > LIMITS.body) fail(400, `Body must be ${LIMITS.body} characters or fewer.`)
  return value
}

const NOTE_COLS = 'id, title, body, created_at AS createdAt, updated_at AS updatedAt'

export function createApp(db) {
  const q = {
    userByEmail: db.prepare(`
      SELECT u.id, u.email, u.password_hash, p.display_name AS displayName
      FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.email = ?`),
    insertUser: db.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)'),
    insertProfile: db.prepare('INSERT INTO profiles (user_id, display_name, updated_at) VALUES (?, ?, ?)'),
    profile: db.prepare('SELECT display_name AS displayName FROM profiles WHERE user_id = ?'),
    updateProfile: db.prepare('UPDATE profiles SET display_name = ?, updated_at = ? WHERE user_id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
    session: db.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    pruneSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    // Every note query is scoped by user_id.
    listNotes: db.prepare(`SELECT ${NOTE_COLS} FROM build_notes WHERE user_id = ? ORDER BY updated_at DESC, rowid DESC`),
    getNote: db.prepare(`SELECT ${NOTE_COLS} FROM build_notes WHERE id = ? AND user_id = ?`),
    insertNote: db.prepare('INSERT INTO build_notes (id, user_id, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'),
    updateNote: db.prepare('UPDATE build_notes SET title = ?, body = ?, updated_at = ? WHERE id = ? AND user_id = ?'),
    deleteNote: db.prepare('DELETE FROM build_notes WHERE id = ? AND user_id = ?'),
  }

  // Compared against when the email is unknown so both failures cost the same.
  const dummyHash = hashPassword(crypto.randomBytes(16).toString('hex'))

  function issueToken(userId) {
    const token = crypto.randomBytes(32).toString('base64url')
    const created = now()
    q.pruneSessions.run(created)
    q.insertSession.run(digest(token), userId, created, new Date(Date.now() + SESSION_MS).toISOString())
    return token
  }

  const createUser = db.transaction((user, hash) => {
    const created = now()
    q.insertUser.run(user.id, user.email, hash, created)
    q.insertProfile.run(user.id, user.displayName, created)
    return issueToken(user.id)
  })

  function requireAuth(req, _res, next) {
    const match = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') ?? '')
    const tokenHash = match && digest(match[1])
    const session = tokenHash && q.session.get(tokenHash, now())
    if (!session) return next(new HttpError(401, 'Please sign in to continue.'))
    req.userId = session.user_id
    req.tokenHash = tokenHash
    next()
  }

  function ownedNote(req) {
    return q.getNote.get(req.params.id, req.userId) ?? fail(404, 'Note not found.')
  }

  const app = express()
  app.disable('x-powered-by')
  // Also accept JSON sent without a content type (e.g. bare fetch/curl calls).
  app.use(express.json({ limit: '1mb', type: (req) => /json/i.test(req.headers['content-type'] ?? 'json') }))
  app.use((req, _res, next) => {
    if (!req.body || typeof req.body !== 'object') req.body = {}
    next()
  })

  app.get('/api/health', (_req, res) => res.json({ ok: true }))

  app.post('/api/auth/signup', wrap(async (req, res) => {
    const email = requiredText(req.body.email, 'Email', LIMITS.email).toLowerCase()
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address.')
    const { password } = req.body
    if (typeof password !== 'string' || !password) fail(400, 'Password is required.')
    if (password.length > LIMITS.password) fail(400, `Password must be ${LIMITS.password} characters or fewer.`)
    const name = req.body.displayName
    const displayName =
      name === undefined || name === null || (typeof name === 'string' && !name.trim())
        ? email.split('@')[0].slice(0, LIMITS.displayName)
        : requiredText(name, 'Display name', LIMITS.displayName)

    if (q.userByEmail.get(email)) fail(409, 'An account with that email already exists.')
    const hash = await hashPassword(password)
    const user = { id: crypto.randomUUID(), email, displayName }
    let token
    try {
      token = createUser(user, hash)
    } catch (err) {
      if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') fail(409, 'An account with that email already exists.')
      throw err
    }
    res.status(201).json({ token, user })
  }))

  app.post('/api/auth/login', wrap(async (req, res) => {
    const { email, password } = req.body
    if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      fail(400, 'Email and password are required.')
    }
    if (password.length > LIMITS.password) fail(401, 'Incorrect email or password.')
    const row = q.userByEmail.get(email.trim())
    const ok = await verifyPassword(password, row ? row.password_hash : await dummyHash)
    if (!row || !ok) fail(401, 'Incorrect email or password.')
    res.json({ token: issueToken(row.id), user: { id: row.id, email: row.email, displayName: row.displayName } })
  }))

  app.post('/api/auth/logout', requireAuth, (req, res) => {
    q.deleteSession.run(req.tokenHash)
    res.status(204).end()
  })

  app.get('/api/profile', requireAuth, (req, res) => res.json(q.profile.get(req.userId)))

  app.put('/api/profile', requireAuth, (req, res) => {
    const displayName = requiredText(req.body.displayName, 'Display name', LIMITS.displayName)
    q.updateProfile.run(displayName, now(), req.userId)
    res.json(q.profile.get(req.userId))
  })

  app.get('/api/notes', requireAuth, (req, res) => res.json({ notes: q.listNotes.all(req.userId) }))

  app.post('/api/notes', requireAuth, (req, res) => {
    const title = requiredText(req.body.title, 'Title', LIMITS.title)
    const body = noteBody(req.body.body)
    const id = crypto.randomUUID()
    const created = now()
    q.insertNote.run(id, req.userId, title, body, created, created)
    res.status(201).json({ note: q.getNote.get(id, req.userId) })
  })

  app.get('/api/notes/:id', requireAuth, (req, res) => res.json({ note: ownedNote(req) }))

  app.put('/api/notes/:id', requireAuth, (req, res) => {
    const existing = ownedNote(req)
    const title = requiredText(req.body.title, 'Title', LIMITS.title)
    const body = noteBody(req.body.body, existing.body)
    q.updateNote.run(title, body, now(), req.params.id, req.userId)
    res.json({ note: ownedNote(req) })
  })

  app.delete('/api/notes/:id', requireAuth, (req, res) => {
    if (!q.deleteNote.run(req.params.id, req.userId).changes) fail(404, 'Note not found.')
    res.status(204).end()
  })

  app.use((_req, _res, next) => next(new HttpError(404, 'Not found.')))

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body must be valid JSON.' })
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.message })
    console.error(err)
    res.status(500).json({ error: 'Something went wrong on the server.' })
  })

  return app
}
