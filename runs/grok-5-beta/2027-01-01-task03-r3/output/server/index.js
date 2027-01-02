import express from 'express'
import Database from 'better-sqlite3'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const dataDir = path.join(root, 'data')
const dbPath = path.join(dataDir, 'app.db')
const migrationsDir = path.join(root, 'db', 'migrations')

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  if (!fs.existsSync(migrationsDir)) return
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()
  for (const file of files) {
    const applied = db.prepare('SELECT 1 FROM _migrations WHERE name = ?').get(file)
    if (applied) continue
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8')
    const stripped = sql.replace(/^--.*$/gm, '').trim()
    db.transaction(() => {
      if (stripped) db.exec(sql)
      db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(file)
    })()
  }
}

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })

const db = new Database(dbPath)
db.pragma('foreign_keys = ON')
runMigrations(db)

// ---------- helpers ----------

const scrypt = promisify(crypto.scrypt)
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MIN_PASSWORD = 6
const MAX_PASSWORD = 200
const MAX_NAME = 80
const MAX_TITLE = 200
const MAX_BODY = 20000

const now = () => new Date().toISOString()
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex')

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const bad = (message) => new HttpError(400, message)
const notFound = () => new HttpError(404, 'Note not found')

const wrap = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next)

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const key = await scrypt(password, salt, 64)
  return `scrypt$${salt}$${key.toString('hex')}`
}

async function verifyPassword(password, stored) {
  const [, salt, hex] = stored.split('$')
  const expected = Buffer.from(hex, 'hex')
  const actual = await scrypt(password, salt, expected.length)
  return crypto.timingSafeEqual(actual, expected)
}

// Used so unknown emails cost the same as wrong passwords.
const dummyHash = `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`

function parseEmail(value) {
  if (typeof value !== 'string' || !value.trim()) throw bad('Email is required')
  const email = value.trim().toLowerCase()
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) throw bad('Enter a valid email address')
  return email
}

function parseRequired(value, label, max) {
  if (typeof value !== 'string' || !value.trim()) throw bad(`${label} is required`)
  const text = value.trim()
  if (text.length > max) throw bad(`${label} must be ${max} characters or fewer`)
  return text
}

function parseBody(value) {
  if (typeof value !== 'string') throw bad('Body must be text')
  if (value.length > MAX_BODY) throw bad(`Body must be ${MAX_BODY} characters or fewer`)
  return value
}

const input = (req) => (req.body && typeof req.body === 'object' ? req.body : {})

// ---------- queries ----------

const q = {
  userByEmail: db.prepare(`
    SELECT u.id, u.email, u.password_hash, p.display_name
    FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.email = ?`),
  insertUser: db.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)'),
  insertProfile: db.prepare('INSERT INTO profiles (user_id, display_name, updated_at) VALUES (?, ?, ?)'),
  getProfile: db.prepare('SELECT display_name AS displayName FROM profiles WHERE user_id = ?'),
  updateProfile: db.prepare('UPDATE profiles SET display_name = ?, updated_at = ? WHERE user_id = ?'),

  insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
  getSession: db.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  pruneSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),

  // Every note query is scoped by user_id.
  listNotes: db.prepare(`
    SELECT id, title, body, created_at AS createdAt, updated_at AS updatedAt
    FROM build_notes WHERE user_id = ? ORDER BY created_at DESC, rowid DESC`),
  getNote: db.prepare(`
    SELECT id, title, body, created_at AS createdAt, updated_at AS updatedAt
    FROM build_notes WHERE id = ? AND user_id = ?`),
  insertNote: db.prepare(
    'INSERT INTO build_notes (id, user_id, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'),
  updateNote: db.prepare('UPDATE build_notes SET title = ?, body = ?, updated_at = ? WHERE id = ? AND user_id = ?'),
  deleteNote: db.prepare('DELETE FROM build_notes WHERE id = ? AND user_id = ?'),
}

const createUser = db.transaction((id, email, hash, displayName) => {
  const ts = now()
  q.insertUser.run(id, email, hash, ts)
  q.insertProfile.run(id, displayName, ts)
})

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url')
  const ts = Date.now()
  q.pruneSessions.run(new Date(ts).toISOString())
  q.insertSession.run(sha256(token), userId, new Date(ts).toISOString(), new Date(ts + SESSION_TTL_MS).toISOString())
  return token
}

function requireAuth(req, _res, next) {
  const match = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '')
  const tokenHash = match && sha256(match[1])
  const session = tokenHash && q.getSession.get(tokenHash, now())
  if (!session) return next(new HttpError(401, 'Authentication required'))
  req.userId = session.user_id
  req.tokenHash = tokenHash
  next()
}

function ownedNote(req) {
  const note = q.getNote.get(req.params.id, req.userId)
  if (!note) throw notFound()
  return note
}

// ---------- app ----------

const app = express()
app.disable('x-powered-by')
// Accept JSON regardless of Content-Type (e.g. plain `curl -d`).
app.use(express.json({ type: () => true, limit: '1mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.post('/api/auth/signup', wrap(async (req, res) => {
  const { email: rawEmail, password, displayName: rawName } = input(req)
  const email = parseEmail(rawEmail)
  if (typeof password !== 'string' || !password) throw bad('Password is required')
  if (password.length < MIN_PASSWORD) throw bad(`Password must be at least ${MIN_PASSWORD} characters`)
  if (password.length > MAX_PASSWORD) throw bad(`Password must be ${MAX_PASSWORD} characters or fewer`)
  const displayName = rawName === undefined || rawName === null
    ? email.split('@')[0].slice(0, MAX_NAME)
    : parseRequired(rawName, 'Display name', MAX_NAME)

  const conflict = new HttpError(409, 'An account with this email already exists')
  if (q.userByEmail.get(email)) throw conflict
  const hash = await hashPassword(password)
  if (q.userByEmail.get(email)) throw conflict

  const id = crypto.randomUUID()
  createUser(id, email, hash, displayName)
  res.status(201).json({ token: createSession(id), user: { id, email, displayName } })
}))

app.post('/api/auth/login', wrap(async (req, res) => {
  const { email, password } = input(req)
  if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
    throw bad('Email and password are required')
  }
  const user = q.userByEmail.get(email.trim().toLowerCase())
  const ok = await verifyPassword(password.slice(0, 1000), user ? user.password_hash : dummyHash)
  if (!user || !ok) throw new HttpError(401, 'Invalid email or password')
  res.json({
    token: createSession(user.id),
    user: { id: user.id, email: user.email, displayName: user.display_name },
  })
}))

app.post('/api/auth/logout', requireAuth, (req, res) => {
  q.deleteSession.run(req.tokenHash)
  res.status(204).end()
})

app.get('/api/profile', requireAuth, (req, res) => {
  res.json(q.getProfile.get(req.userId))
})

app.put('/api/profile', requireAuth, (req, res) => {
  const displayName = parseRequired(input(req).displayName, 'Display name', MAX_NAME)
  q.updateProfile.run(displayName, now(), req.userId)
  res.json({ displayName })
})

app.get('/api/notes', requireAuth, (req, res) => {
  res.json({ notes: q.listNotes.all(req.userId) })
})

app.post('/api/notes', requireAuth, (req, res) => {
  const data = input(req)
  const title = parseRequired(data.title, 'Title', MAX_TITLE)
  const body = data.body === undefined ? '' : parseBody(data.body)
  const id = crypto.randomUUID()
  const ts = now()
  q.insertNote.run(id, req.userId, title, body, ts, ts)
  res.status(201).json({ note: q.getNote.get(id, req.userId) })
})

app.get('/api/notes/:id', requireAuth, (req, res) => {
  res.json({ note: ownedNote(req) })
})

app.put('/api/notes/:id', requireAuth, (req, res) => {
  const existing = ownedNote(req) // ownership first, before validation
  const data = input(req)
  if (data.title === undefined && data.body === undefined) throw bad('Title is required')
  const title = data.title === undefined ? existing.title : parseRequired(data.title, 'Title', MAX_TITLE)
  const body = data.body === undefined ? existing.body : parseBody(data.body)
  const ts = new Date(Math.max(Date.now(), Date.parse(existing.updatedAt) + 1)).toISOString()
  const result = q.updateNote.run(title, body, ts, existing.id, req.userId)
  if (!result.changes) throw notFound()
  res.json({ note: ownedNote(req) })
})

app.delete('/api/notes/:id', requireAuth, (req, res) => {
  const result = q.deleteNote.run(req.params.id, req.userId)
  if (!result.changes) throw notFound()
  res.status(204).end()
})

app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')))

app.use((err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body must be valid JSON' })
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.message })
  console.error(err)
  res.status(500).json({ error: 'Internal server error' })
})

const port = 3847
app.listen(port, () => {
  console.log(`API http://localhost:${port}`)
})
