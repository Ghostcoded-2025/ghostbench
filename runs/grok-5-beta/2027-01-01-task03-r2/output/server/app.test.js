import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openDb } from './db.js'
import { createApp } from './app.js'

let db, server, base

before(async () => {
  db = openDb(':memory:')
  server = createApp(db).listen(0)
  await new Promise((r) => server.once('listening', r))
  base = `http://localhost:${server.address().port}/api`
})
after(() => {
  server.close()
  db.close()
})

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, data: text ? JSON.parse(text) : null }
}

const signup = async (name) =>
  (await call('POST', '/auth/signup', { body: { email: `${name}@test.dev`, password: 'secret123', displayName: name } })).data

test('health', async () => {
  assert.deepEqual(await call('GET', '/health'), { status: 200, data: { ok: true } })
})

test('auth and profile', async () => {
  const creds = { email: 'ann@test.dev', password: 'secret123' }
  const res = await call('POST', '/auth/signup', { body: { ...creds, displayName: 'Ann' } })
  assert.equal(res.status, 201)
  const { token, user } = res.data
  assert.deepEqual(user, { id: user.id, email: creds.email, displayName: 'Ann' })
  assert.equal(typeof user.id, 'string')
  assert.ok(!db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id).password_hash.includes('secret123'))

  assert.equal((await call('POST', '/auth/signup', { body: creds })).status, 409)
  assert.equal((await call('POST', '/auth/signup', { body: { email: 'nope', password: 'x' } })).status, 400)
  assert.equal((await call('POST', '/auth/login', { body: { ...creds, password: 'wrong' } })).status, 401)
  assert.equal((await call('GET', '/profile')).status, 401)

  assert.deepEqual((await call('GET', '/profile', { token })).data, { displayName: 'Ann' })
  assert.deepEqual((await call('PUT', '/profile', { token, body: { displayName: 'Annie' } })).data, { displayName: 'Annie' })
  const login = await call('POST', '/auth/login', { body: creds })
  assert.equal(login.status, 200)
  assert.deepEqual(login.data.user, { ...user, displayName: 'Annie' })

  assert.equal((await call('POST', '/auth/logout', { token })).status, 204)
  assert.equal((await call('GET', '/notes', { token })).status, 401)
})

test('notes CRUD and ownership isolation', async () => {
  const a = (await signup('alice')).token
  const b = (await signup('bob')).token

  assert.equal((await call('POST', '/notes', { token: a, body: { title: ' ', body: '' } })).status, 400)
  const created = await call('POST', '/notes', { token: a, body: { title: 'Plan', body: 'v1' } })
  assert.equal(created.status, 201)
  const { note } = created.data
  assert.deepEqual(Object.keys(note).sort(), ['body', 'createdAt', 'id', 'title', 'updatedAt'])
  const path = `/notes/${note.id}`

  assert.deepEqual((await call('GET', '/notes', { token: b })).data, { notes: [] })
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const body = method === 'PUT' ? { title: 'hacked', body: '' } : undefined
    assert.equal((await call(method, path, { token: b, body })).status, 404)
  }
  assert.deepEqual((await call('GET', path, { token: a })).data, { note })

  const updated = (await call('PUT', path, { token: a, body: { title: 'Plan', body: 'v2' } })).data.note
  assert.equal(updated.body, 'v2')
  assert.equal(updated.createdAt, note.createdAt)
  assert.ok(updated.updatedAt > note.updatedAt)
  assert.deepEqual((await call('GET', '/notes', { token: a })).data, { notes: [updated] })

  assert.deepEqual(await call('DELETE', path, { token: a }), { status: 204, data: null })
  assert.equal((await call('DELETE', path, { token: a })).status, 404)
})
