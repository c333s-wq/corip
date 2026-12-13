'use strict'

const assert = require('node:assert/strict')
const {after, before, test} = require('node:test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {createServer, parseLoginResponse} = require('./render-server.cjs')

const accountResponse = 'Login Done|731|Player|eqis|7WVRIuYz15bpd0g4o6|48|127|426|ES|EU|false|false|||||0|0|0|0|'
const upstreamCalls = []
let server
let origin

before(async () => {
  server = createServer({
    fetchImpl: async (input, options) => {
      const url = String(input)
      upstreamCalls.push({url, options})
      if (url === 'https://nadgames.com/PHP/Combat5/bl_Login_new.php') {
        return new Response('Login Done', {status: 200, headers: {'Content-Type': 'text/plain'}})
      }
      if (url === 'https://combatonline2.com/content/_PHP/Login.php') {
        return new Response(accountResponse, {status: 200, headers: {'Content-Type': 'text/plain'}})
      }
      if (url === 'https://combatonline2.com/content/images/avatars/upload/7WVRIuYz15bpd0g4o6.jpg') {
        return new Response(Buffer.from([0xff, 0xd8, 0xff]), {status: 200, headers: {'Content-Type': 'image/jpeg'}})
      }
      throw new Error('Unexpected upstream URL')
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
})

test('forwards game login only to the official authentication endpoint', async () => {
  const form = new URLSearchParams({name: 'eqis', password: 'not-logged', hash: '0123456789abcdef0123456789abcdef'})
  const response = await fetch(`${origin}/api/game-login`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: form
  })
  assert.equal(response.status, 200)
  assert.equal(await response.text(), 'Login Done')
  assert.equal(upstreamCalls.at(-1).url, 'https://nadgames.com/PHP/Combat5/bl_Login_new.php')
  assert.equal(upstreamCalls.at(-1).options.method, 'POST')
  assert.equal(upstreamCalls.at(-1).options.body, form.toString())
})

test('rejects invalid game login fields before forwarding credentials', async () => {
  const calls = upstreamCalls.length
  const response = await fetch(`${origin}/api/game-login`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({name: 'eqis', password: '', hash: '0123456789abcdef0123456789abcdef'})
  })
  assert.equal(response.status, 400)
  assert.equal(upstreamCalls.length, calls)
})

test('forwards credentials only to the official login endpoint and returns profile fields', async () => {
  const form = new URLSearchParams({name: 'eqis', password: 'not-logged', hash: '0123456789abcdef0123456789abcdef'})
  const response = await fetch(`${origin}/api/account-profile`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: form
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    username: 'eqis',
    userId: 731,
    role: 'Player',
    avatarUrl: '/api/avatar/7WVRIuYz15bpd0g4o6.jpg',
    kills: 48,
    deaths: 127,
    xp: 426,
    country: 'ES',
    region: 'EU'
  })
  assert.equal(upstreamCalls.at(-1).url, 'https://combatonline2.com/content/_PHP/Login.php')
  assert.equal(upstreamCalls.at(-1).options.method, 'POST')
  assert.equal(upstreamCalls.at(-1).options.body, form.toString())
})

test('keeps an authenticated profile valid when it has no uploaded avatar', () => {
  const profile = parseLoginResponse(
    'Login Done|731|Player|eqis||48|127|426|ES|EU|',
    'eqis'
  )
  assert.equal(profile.avatarUrl, '')
  assert.equal(profile.username, 'eqis')
})

test('proxies only the official avatar image', async () => {
  const response = await fetch(`${origin}/api/avatar/7WVRIuYz15bpd0g4o6.jpg`)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'image/jpeg')
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [0xff, 0xd8, 0xff])
  assert.equal(upstreamCalls.at(-1).url, 'https://combatonline2.com/content/images/avatars/upload/7WVRIuYz15bpd0g4o6.jpg')
})

test('rejects cross-origin login proxy requests', async () => {
  const response = await fetch(`${origin}/api/account-profile`, {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({name: 'eqis', password: 'not-logged', hash: '0123456789abcdef0123456789abcdef'})
  })
  assert.equal(response.status, 403)
})

test('rejects malformed usernames before forwarding credentials', async () => {
  const calls = upstreamCalls.length
  const response = await fetch(`${origin}/api/account-profile`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({name: 'not a username', password: 'not-logged', hash: '0123456789abcdef0123456789abcdef'})
  })
  assert.equal(response.status, 400)
  assert.equal(upstreamCalls.length, calls)
})

test('does not attach a profile returned for a different account', async () => {
  const response = await fetch(`${origin}/api/account-profile`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      name: 'anotherUser',
      password: 'not-logged',
      hash: '0123456789abcdef0123456789abcdef'
    })
  })
  assert.equal(response.status, 401)
  const text = await response.text()
  assert.equal(text.includes('not-logged'), false)
})

test('serves generated static files and the Render health check', async () => {
  const publicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'combat-render-'))
  fs.writeFileSync(path.join(publicDir, 'index.html'), 'game page')
  const staticServer = createServer({publicDir})
  await new Promise(resolve => staticServer.listen(0, '127.0.0.1', resolve))
  const staticOrigin = `http://127.0.0.1:${staticServer.address().port}`
  try {
    const page = await fetch(staticOrigin)
    assert.equal(page.status, 200)
    assert.equal(await page.text(), 'game page')
    const health = await fetch(`${staticOrigin}/healthz`)
    assert.equal(health.status, 200)
    assert.equal(await health.text(), 'ok')
  } finally {
    staticServer.closeAllConnections()
    await new Promise(resolve => staticServer.close(resolve))
    fs.rmSync(publicDir, {recursive: true, force: true})
  }
})
