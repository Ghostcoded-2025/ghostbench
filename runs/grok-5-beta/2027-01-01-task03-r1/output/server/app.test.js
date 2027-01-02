import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openDb } from './db.js'
import { createApp } from './app.js'

let db, server, base

before(async () => {
  db = openDb(':memory:')
  server = createApp(db).listen(0)
  await new Promise((r) => server.once('listening', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => {
  server.close()
  db.close()
})

async function api(method, path, { token, body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body) headers['content-type'] = 'application/json'
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) })
  const text = await res.text()
  return { status: res.status, data: text ? JSON.parse(text) : null }
}

const signup = (name) =>
  api('POST', '/api/auth/signup', { body: { email: `${name}@test.dev`, password: 'secret-pass', displayName: name } })

test('health', async () => {
  assert.deepEqual(await api('GET', '/api/health'), { status: 200, data: { ok: true } })
})

test('auth and profile', async () => {
  const res = await signup('ada')
  assert.equal(res.status, 201)
  assert.equal(typeof res.data.token, 'string')
  assert.deepEqual(Object.keys(res.data.user).sort(), ['displayName', 'email', 'id'])
  assert.equal(typeof res.data.user.id, 'string')

  const stored = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(res.data.user.id).password_hash
  assert.match(stored, /^scrypt\$/)
  assert.ok(!stored.includes('secret-pass'))

  assert.equal((await signup('ada')).status, 409)
  assert.equal((await api('POST', '/api/auth/signup', { body: { email: 'nope', password: 'x' } })).status, 400)
  assert.equal((await api('POST', '/api/auth/login', { body: { email: 'ada@test.dev', password: 'wrong' } })).status, 401)
  assert.equal((await api('POST', '/api/auth/login', { body: { email: 'who@test.dev', password: 'wrong' } })).status, 401)

  const login = await api('POST', '/api/auth/login', { body: { email: 'ADA@test.dev', password: 'secret-pass' } })
  assert.equal(login.status, 200)
  assert.deepEqual(login.data.user, res.data.user)

  const token = login.data.token
  assert.deepEqual((await api('GET', '/api/profile', { token })).data, { displayName: 'ada' })
  assert.deepEqual((await api('PUT', '/api/profile', { token, body: { displayName: 'Ada L' } })).data, { displayName: 'Ada L' })
  assert.equal((await api('PUT', '/api/profile', { token, body: { displayName: ' ' } })).status, 400)

  assert.equal((await api('GET', '/api/notes')).status, 401)
  assert.equal((await api('GET', '/api/notes', { token: 'bogus' })).status, 401)
  assert.equal((await api('POST', '/api/auth/logout', { token })).status, 204)
  assert.equal((await api('GET', '/api/profile', { token })).status, 401)
})

test('notes CRUD and ownership isolation', async () => {
  const a = (await signup('alice')).data
  const b = (await signup('bob')).data

  const created = await api('POST', '/api/notes', { token: a.token, body: { title: 'Plan', body: 'Ship it', user_id: b.user.id } })
  assert.equal(created.status, 201)
  const { note } = created.data
  assert.deepEqual(Object.keys(note).sort(), ['body', 'createdAt', 'id', 'title', 'updatedAt'])
  assert.equal((await api('POST', '/api/notes', { token: a.token, body: { title: '', body: 'x' } })).status, 400)

  const path = `/api/notes/${note.id}`
  assert.deepEqual((await api('GET', '/api/notes', { token: b.token })).data, { notes: [] })
  assert.equal((await api('GET', path, { token: b.token })).status, 404)
  assert.equal((await api('PUT', path, { token: b.token, body: { title: 'pwned', body: '' } })).status, 404)
  assert.equal((await api('DELETE', path, { token: b.token })).status, 404)

  assert.deepEqual((await api('GET', path, { token: a.token })).data, { note })
  const updated = await api('PUT', path, { token: a.token, body: { title: 'Plan v2', body: 'Shipped' } })
  assert.equal(updated.status, 200)
  assert.equal(updated.data.note.title, 'Plan v2')
  assert.equal(updated.data.note.createdAt, note.createdAt)
  assert.deepEqual((await api('GET', '/api/notes', { token: a.token })).data, { notes: [updated.data.note] })

  assert.deepEqual(await api('DELETE', path, { token: a.token }), { status: 204, data: null })
  assert.equal((await api('GET', path, { token: a.token })).status, 404)
  assert.equal((await api('DELETE', path, { token: a.token })).status, 404)
})
