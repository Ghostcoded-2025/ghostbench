import express from 'express'
import crypto from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(crypto.scrypt)
const SESSION_MS = 30 * 24 * 60 * 60 * 1000
const NOTE_COLS = 'id, title, body, created_at AS createdAt, updated_at AS updatedAt'

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
const bad = (message) => new HttpError(400, message)
const notFound = () => new HttpError(404, 'Note not found.')
const now = () => new Date().toISOString()
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = await scrypt(password, salt, 64)
  return `scrypt$${salt}$${hash.toString('hex')}`
}

async function verifyPassword(password, stored) {
  const [, salt, hex] = stored.split('$')
  const expected = Buffer.from(hex, 'hex')
  const actual = await scrypt(password, salt, expected.length)
  return crypto.timingSafeEqual(actual, expected)
}

function requiredText(value, label, max) {
  if (typeof value !== 'string' || !value.trim()) throw bad(`${label} is required.`)
  const text = value.trim()
  if (text.length > max) throw bad(`${label} must be ${max} characters or fewer.`)
  return text
}

function validEmail(value) {
  const email = requiredText(value, 'Email', 254)
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw bad('Enter a valid email address.')
  return email
}

function validPassword(value) {
  if (typeof value !== 'string' || !value) throw bad('Password is required.')
  if (value.length > 1024) throw bad('Password must be 1024 characters or fewer.')
  return value
}

function validBody(value) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw bad('Body must be text.')
  if (value.length > 50000) throw bad('Body must be 50000 characters or fewer.')
  return value
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

export function createApp(db) {
  const q = {
    userByEmail: db.prepare(`
      SELECT u.id, u.email, u.password_hash, p.display_name AS displayName
      FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.email = ?`),
    insertUser: db.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)'),
    insertProfile: db.prepare('INSERT INTO profiles (user_id, display_name, updated_at) VALUES (?, ?, ?)'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
    session: db.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    pruneSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    profile: db.prepare('SELECT display_name AS displayName FROM profiles WHERE user_id = ?'),
    updateProfile: db.prepare('UPDATE profiles SET display_name = ?, updated_at = ? WHERE user_id = ?'),
    // Every notes query is scoped by user_id.
    listNotes: db.prepare(`SELECT ${NOTE_COLS} FROM build_notes WHERE user_id = ? ORDER BY updated_at DESC, rowid DESC`),
    getNote: db.prepare(`SELECT ${NOTE_COLS} FROM build_notes WHERE id = ? AND user_id = ?`),
    insertNote: db.prepare('INSERT INTO build_notes (id, user_id, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'),
    updateNote: db.prepare('UPDATE build_notes SET title = ?, body = ?, updated_at = ? WHERE id = ? AND user_id = ?'),
    deleteNote: db.prepare('DELETE FROM build_notes WHERE id = ? AND user_id = ?'),
  }

  function startSession(user) {
    const token = crypto.randomBytes(32).toString('hex')
    q.pruneSessions.run(now())
    q.insertSession.run(sha256(token), user.id, now(), new Date(Date.now() + SESSION_MS).toISOString())
    return { token, user: { id: user.id, email: user.email, displayName: user.displayName } }
  }

  function requireAuth(req, _res, next) {
    const match = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '')
    const tokenHash = match && sha256(match[1])
    const session = tokenHash && q.session.get(tokenHash, now())
    if (!session) return next(new HttpError(401, 'Please sign in to continue.'))
    req.userId = session.user_id
    req.tokenHash = tokenHash
    next()
  }

  function ownNote(req) {
    const note = q.getNote.get(req.params.id, req.userId)
    if (!note) throw notFound()
    return note
  }

  const app = express()
  app.disable('x-powered-by')
  app.disable('etag')
  app.use(express.json({ limit: '1mb' }))
  app.use((req, _res, next) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) req.body = {}
    next()
  })

  app.get('/api/health', (_req, res) => res.json({ ok: true }))

  app.post('/api/auth/signup', wrap(async (req, res) => {
    const email = validEmail(req.body.email)
    const password = validPassword(req.body.password)
    const given = req.body.displayName
    const displayName = given === undefined || given === null || given === ''
      ? email.split('@')[0].slice(0, 100)
      : requiredText(given, 'Display name', 100)
    const hash = await hashPassword(password)
    const user = { id: crypto.randomUUID(), email, displayName }
    db.transaction(() => {
      if (q.userByEmail.get(email)) throw new HttpError(409, 'An account with that email already exists.')
      q.insertUser.run(user.id, email, hash, now())
      q.insertProfile.run(user.id, displayName, now())
    })()
    res.status(201).json(startSession(user))
  }))

  app.post('/api/auth/login', wrap(async (req, res) => {
    const { email, password } = req.body
    const user = typeof email === 'string' ? q.userByEmail.get(email.trim()) : undefined
    const usable = typeof password === 'string' && password.length <= 1024
    if (!user || !usable || !(await verifyPassword(password, user.password_hash))) {
      throw new HttpError(401, 'Invalid email or password.')
    }
    res.json(startSession(user))
  }))

  app.post('/api/auth/logout', requireAuth, (req, res) => {
    q.deleteSession.run(req.tokenHash)
    res.status(204).end()
  })

  app.get('/api/profile', requireAuth, (req, res) => res.json(q.profile.get(req.userId)))

  app.put('/api/profile', requireAuth, (req, res) => {
    const displayName = requiredText(req.body.displayName, 'Display name', 100)
    q.updateProfile.run(displayName, now(), req.userId)
    res.json({ displayName })
  })

  app.get('/api/notes', requireAuth, (req, res) => res.json({ notes: q.listNotes.all(req.userId) }))

  app.post('/api/notes', requireAuth, (req, res) => {
    const title = requiredText(req.body.title, 'Title', 500)
    const body = validBody(req.body.body)
    const id = crypto.randomUUID()
    const at = now()
    q.insertNote.run(id, req.userId, title, body, at, at)
    res.status(201).json({ note: q.getNote.get(id, req.userId) })
  })

  app.get('/api/notes/:id', requireAuth, (req, res) => res.json({ note: ownNote(req) }))

  app.put('/api/notes/:id', requireAuth, (req, res) => {
    const current = ownNote(req)
    if (req.body.title === undefined && req.body.body === undefined) throw bad('Title is required.')
    const title = req.body.title === undefined ? current.title : requiredText(req.body.title, 'Title', 500)
    const body = req.body.body === undefined ? current.body : validBody(req.body.body)
    // Guarantee updatedAt moves forward even within the same millisecond.
    const at = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString()
    q.updateNote.run(title, body, at, current.id, req.userId)
    res.json({ note: ownNote(req) })
  })

  app.delete('/api/notes/:id', requireAuth, (req, res) => {
    if (q.deleteNote.run(req.params.id, req.userId).changes === 0) throw notFound()
    res.status(204).end()
  })

  app.use((_req, _res, next) => next(new HttpError(404, 'Not found.')))

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body must be valid JSON.' })
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'Invalid request.' })
    console.error(err)
    res.status(500).json({ error: 'Something went wrong on the server.' })
  })

  return app
}
