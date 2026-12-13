'use strict'

const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

const officialGameOrigin = 'https://nadgames.com'
const officialGameLoginPath = '/PHP/Combat5/bl_Login_new.php'
const officialOrigin = 'https://combatonline2.com'
const officialLoginPath = '/content/_PHP/Login.php'
const officialAvatarPath = '/content/images/avatars/upload/'
const usernamePattern = /^[A-Za-z0-9_.-]{1,40}$/
const avatarIdPattern = /^[A-Za-z0-9_-]{1,64}$/
const maxRequestBytes = 4096
const maxResponseBytes = 16 * 1024
const maxAvatarBytes = 2 * 1024 * 1024

async function readLimited(stream, limit) {
  const reader = stream.getReader()
  const chunks = []
  let size = 0
  while (true) {
    const {done, value} = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      throw new Error('Response too large')
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks, size)
}

async function readRequest(request, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new Error('Request too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size).toString('utf8')
}

function parseLoginResponse(text, requestedUsername) {
  const fields = text.trim().split('|')
  if (fields[0] !== 'Login Done' || fields.length < 8) return null

  const [userIdText, role, username, avatarId, killsText, deathsText, xpText, country, region] = fields.slice(1)
  const userId = Number(userIdText)
  if (!Number.isSafeInteger(userId) || !role || !username ||
      username.toLowerCase() !== requestedUsername.toLowerCase()) return null
  if (avatarId && !avatarIdPattern.test(avatarId)) return null

  const numberOrZero = value => /^\d+$/.test(value) ? Number(value) : 0
  return {
    username,
    userId,
    role,
    avatarUrl: avatarId ? `/api/avatar/${avatarId}.jpg` : '',
    kills: numberOrZero(killsText),
    deaths: numberOrZero(deathsText),
    xp: numberOrZero(xpText),
    country: country || '',
    region: region || ''
  }
}

function json(response, status, value, headers = {}) {
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    ...headers
  }).end(JSON.stringify(value))
}

function createServer({publicDir = path.join(__dirname, '..', 'public'), fetchImpl = fetch} = {}) {
  const requestsByIp = new Map()

  function rateLimited(request, limit) {
    const forwarded = request.headers['x-forwarded-for']
    const ip = (typeof forwarded === 'string' ? forwarded.split(',')[0] : request.socket.remoteAddress) || 'unknown'
    const now = Date.now()
    const current = requestsByIp.get(ip)
    if (!current || current.resetAt <= now) {
      requestsByIp.set(ip, {count: 1, resetAt: now + 60_000})
      return false
    }
    current.count++
    return current.count > limit
  }

  function sameOrigin(request) {
    const origin = request.headers.origin
    const host = request.headers['x-forwarded-host'] || request.headers.host
    if (typeof origin !== 'string' || typeof host !== 'string') return false
    try {
      return new URL(origin).host.toLowerCase() === host.toLowerCase()
    } catch {
      return false
    }
  }

  async function officialProfileText(credentials) {
    try {
      const upstream = await fetchImpl(officialOrigin + officialLoginPath, {
        method: 'POST',
        headers: {
          Accept: 'text/plain',
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams(credentials).toString(),
        redirect: 'manual',
        signal: AbortSignal.timeout(7000)
      })
      if (!upstream.ok) return ''
      return (await readLimited(upstream.body, maxResponseBytes)).toString('utf8')
    } catch (error) {
      console.warn('Official profile lookup failed:', error.message)
      return ''
    }
  }

  async function gameLogin(request, response) {
    if (request.method !== 'POST') {
      response.writeHead(405, {Allow: 'POST'}).end()
      return
    }
    if (!sameOrigin(request)) {
      json(response, 403, {error: 'Same-origin request required'})
      return
    }
    if (rateLimited(request, 12)) {
      json(response, 429, {error: 'Too many login attempts'}, {'Retry-After': '60'})
      return
    }
    if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers['content-type'] || '')) {
      json(response, 415, {error: 'Form-encoded request required'})
      return
    }
    if (Number(request.headers['content-length']) > maxRequestBytes) {
      json(response, 413, {error: 'Request too large'})
      return
    }

    let fields
    try {
      fields = new URLSearchParams(await readRequest(request, maxRequestBytes))
    } catch {
      json(response, 413, {error: 'Request too large'})
      return
    }
    const credentials = {
      name: fields.get('name')?.trim() || '',
      password: fields.get('password') || '',
      hash: fields.get('hash') || ''
    }
    if (!usernamePattern.test(credentials.name) ||
        !credentials.password || credentials.password.length > 256 ||
        !/^[A-Za-z0-9_-]{16,128}$/.test(credentials.hash)) {
      json(response, 400, {error: 'Invalid login fields'})
      return
    }

    try {
      const upstream = await fetchImpl(officialGameOrigin + officialGameLoginPath, {
        method: 'POST',
        headers: {
          Accept: 'text/plain',
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams(credentials).toString(),
        redirect: 'manual',
        signal: AbortSignal.timeout(7000)
      })
      if (!upstream.ok) {
        response.writeHead(502, {'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8'})
          .end('Official login service unavailable')
        return
      }
      let text = (await readLimited(upstream.body, maxResponseBytes)).toString('utf8')
      // bl_Login_new.php now answers only "Login Done". The game expects the
      // original pipe-separated account fields, so append them from the same
      // account service that the original login used.
      if (/^Login Done\s*$/.test(text)) {
        const profileText = await officialProfileText(credentials)
        if (parseLoginResponse(profileText, credentials.name)) {
          const fields = profileText.trim().split('|')
          while (fields.length < 20) fields.push('0')
          text = fields.map((value, index) => index && value === '' ? '0' : value).join('|')
        }
      }
      response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': 'text/plain; charset=utf-8'
      }).end(text)
    } catch (error) {
      console.warn('Official game login failed:', error.message)
      response.writeHead(502, {'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8'})
        .end('Official login service unavailable')
    }
  }

  async function accountProfile(request, response) {
    if (request.method !== 'POST') {
      response.writeHead(405, {Allow: 'POST'}).end()
      return
    }
    if (!sameOrigin(request)) {
      json(response, 403, {error: 'Same-origin request required'})
      return
    }
    if (rateLimited(request, 12)) {
      json(response, 429, {error: 'Too many login attempts'}, {'Retry-After': '60'})
      return
    }
    if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers['content-type'] || '')) {
      json(response, 415, {error: 'Form-encoded request required'})
      return
    }
    if (Number(request.headers['content-length']) > maxRequestBytes) {
      json(response, 413, {error: 'Request too large'})
      return
    }

    let fields
    try {
      fields = new URLSearchParams(await readRequest(request, maxRequestBytes))
    } catch {
      json(response, 413, {error: 'Request too large'})
      return
    }
    const credentials = {
      name: fields.get('name')?.trim() || '',
      password: fields.get('password') || '',
      hash: fields.get('hash') || ''
    }
    if (!usernamePattern.test(credentials.name) ||
        !credentials.password || credentials.password.length > 256 ||
        !/^[A-Za-z0-9_-]{16,128}$/.test(credentials.hash)) {
      json(response, 400, {error: 'Invalid login fields'})
      return
    }

    try {
      const upstream = await fetchImpl(officialOrigin + officialLoginPath, {
        method: 'POST',
        headers: {
          Accept: 'text/plain',
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams(credentials).toString(),
        redirect: 'manual',
        signal: AbortSignal.timeout(7000)
      })
      if (!upstream.ok) {
        json(response, 502, {error: 'Official profile service unavailable'})
        return
      }
      const text = (await readLimited(upstream.body, maxResponseBytes)).toString('utf8')
      const profile = parseLoginResponse(text, credentials.name)
      if (!profile) {
        json(response, 401, {error: 'Official profile was not returned'})
        return
      }
      json(response, 200, profile)
    } catch (error) {
      console.warn('Official profile lookup failed:', error.message)
      json(response, 502, {error: 'Official profile service unavailable'})
    }
  }

  async function avatar(request, response, avatarId) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, {Allow: 'GET, HEAD'}).end()
      return
    }
    if (!avatarIdPattern.test(avatarId)) {
      response.writeHead(400).end('Invalid avatar')
      return
    }
    if (rateLimited(request, 120)) {
      response.writeHead(429, {'Retry-After': '60'}).end('Too many avatar requests')
      return
    }

    try {
      const upstream = await fetchImpl(
        `${officialOrigin}${officialAvatarPath}${avatarId}.jpg`,
        {headers: {Accept: 'image/jpeg'}, redirect: 'manual', signal: AbortSignal.timeout(7000)}
      )
      const contentType = upstream.headers.get('content-type')?.split(';')[0].toLowerCase()
      if (!upstream.ok || contentType !== 'image/jpeg') {
        response.writeHead(upstream.status === 404 ? 404 : 502).end('Avatar unavailable')
        return
      }
      const body = await readLimited(upstream.body, maxAvatarBytes)
      response.writeHead(200, {
        'Cache-Control': 'public, max-age=3600',
        'Content-Length': body.length,
        'Content-Type': 'image/jpeg'
      }).end(request.method === 'HEAD' ? undefined : body)
    } catch (error) {
      console.warn('Official avatar lookup failed:', error.message)
      response.writeHead(502).end('Avatar unavailable')
    }
  }

  return http.createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Referrer-Policy', 'no-referrer')
    let url
    try {
      url = new URL(request.url, 'http://localhost')
    } catch {
      response.writeHead(400).end('Bad request')
      return
    }

    if (url.pathname === '/healthz') {
      response.writeHead(200, {'Content-Type': 'text/plain; charset=utf-8'}).end('ok')
      return
    }
    if (url.pathname === '/api/game-login') {
      await gameLogin(request, response)
      return
    }
    if (url.pathname === '/api/account-profile') {
      await accountProfile(request, response)
      return
    }
    const avatarMatch = /^\/api\/avatar\/([A-Za-z0-9_-]{1,64})\.jpg$/.exec(url.pathname)
    if (avatarMatch) {
      await avatar(request, response, avatarMatch[1])
      return
    }

    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, {Allow: 'GET, HEAD'}).end()
      return
    }
    let pathname
    try {
      pathname = decodeURIComponent(url.pathname)
    } catch {
      response.writeHead(400).end('Bad request')
      return
    }
    if (pathname === '/') pathname = '/index.html'
    const root = path.resolve(publicDir)
    const file = path.resolve(root, `.${pathname}`)
    if (file !== root && !file.startsWith(root + path.sep)) {
      response.writeHead(404).end('Not found')
      return
    }

    fs.stat(file, (error, stats) => {
      if (error || !stats.isFile()) {
        response.writeHead(404).end('Not found')
        return
      }
      let contentType = ({
        '.css': 'text/css; charset=utf-8',
        '.html': 'text/html; charset=utf-8',
        '.ico': 'image/x-icon',
        '.jpg': 'image/jpeg',
        '.js': 'text/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.png': 'image/png',
        '.svg': 'image/svg+xml'
      })[path.extname(file).toLowerCase()] || 'application/octet-stream'
      if (file.endsWith('.wasm.code.unityweb')) contentType = 'application/wasm'
      if (file.endsWith('.wasm.framework.unityweb')) contentType = 'text/javascript; charset=utf-8'
      response.writeHead(200, {
        'Cache-Control': 'no-cache',
        'Content-Length': stats.size,
        'Content-Type': contentType
      })
      if (request.method === 'HEAD') response.end()
      else fs.createReadStream(file).pipe(response)
    })
  })
}

if (require.main === module) {
  const server = createServer()
  server.listen(Number(process.env.PORT || 10000), '0.0.0.0', () => {
    console.log(`Combat Online web service listening on port ${process.env.PORT || 10000}`)
  })
}

module.exports = {createServer, parseLoginResponse}
