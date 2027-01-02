import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const migrationsDir = path.join(root, 'db', 'migrations')

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()
  for (const file of files) {
    if (db.prepare('SELECT 1 FROM _migrations WHERE name = ?').get(file)) continue
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8')
    db.transaction(() => {
      db.exec(sql)
      db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(file)
    })()
  }
}

export function openDb(dbPath) {
  if (!dbPath) {
    const dataDir = path.join(root, 'data')
    fs.mkdirSync(dataDir, { recursive: true })
    dbPath = path.join(dataDir, 'app.db')
  }
  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  return db
}
