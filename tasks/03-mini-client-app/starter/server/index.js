import express from 'express'
import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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
    if (stripped) db.exec(sql)
    db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(file)
  }
}

if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })

const db = new Database(dbPath)
runMigrations(db)

const app = express()
app.use(express.json())

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, database: 'sqlite', path: 'data/app.db' })
})

const port = 3847
app.listen(port, () => {
  console.log(`API http://localhost:${port}`)
})