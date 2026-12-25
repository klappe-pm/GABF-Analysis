// Request Guards 0.1.0: the checks a small server makes before it acts on a request. No imports, so one copy is enough.
// Every check returns { ok: true } or { ok: false, status, reason }. A wrong option throws a TypeError. See README.md.

const STATUS = { 'not-loopback': 403, host: 421, 'cross-site': 403, origin: 403, 'too-large': 413, 'not-json': 415, 'bad-json': 400, 'bad-length': 400 }
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const LOOPBACK_NAMES = ['127.0.0.1', 'localhost', '[::1]']
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const HOST_SHAPE = /^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::[0-9]{1,5})?$/
const ORIGIN_SHAPE = /^https?:\/\/(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::[0-9]{1,5})?$/
const REFERRER_POLICIES = ['no-referrer', 'no-referrer-when-downgrade', 'origin', 'origin-when-cross-origin', 'same-origin', 'strict-origin', 'strict-origin-when-cross-origin']

const OK = Object.freeze({ ok: true })
const refuse = (reason) => ({ ok: false, status: STATUS[reason], reason })
/** Lower case for A to Z only, so no other character can turn into an ASCII letter. */
const lower = (text) => text.replace(/[A-Z]/g, (c) => c.toLowerCase())

function only(options, keys, where) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) throw new TypeError(`${where}: options must be an object`)
  for (const key of Object.keys(options)) if (!keys.includes(key)) throw new TypeError(`${where}: unknown option "${key}"`)
}

/** One header by name, whatever the case of the name. A name given twice is joined with ", ", so it matches nothing. */
function header(headers, name) {
  if (headers === null || typeof headers !== 'object') throw new TypeError('headers must be a plain object or a Headers object')
  if (typeof headers.get === 'function') {
    const value = headers.get(name)
    return value === null || value === undefined ? undefined : String(value)
  }
  const found = []
  for (const [key, value] of Object.entries(headers)) {
    if (lower(key) !== name || value === undefined || value === null) continue
    for (const one of Array.isArray(value) ? value : [value]) found.push(String(one))
  }
  return found.length === 0 ? undefined : found.join(', ')
}

function hostSet({ port, allowedHosts = [] }, where) {
  if (port !== undefined && !(Number.isInteger(port) && port >= 1 && port <= 65535)) throw new TypeError(`${where}: port must be a whole number from 1 to 65535`)
  if (!Array.isArray(allowedHosts)) throw new TypeError(`${where}: allowedHosts must be an array`)
  const hosts = new Set(port === undefined ? [] : LOOPBACK_NAMES.map((name) => `${name}:${port}`))
  for (const host of allowedHosts) {
    if (typeof host !== 'string' || !HOST_SHAPE.test(lower(host))) throw new TypeError(`${where}: allowedHosts takes names such as "example.com" or "example.com:8443", with no scheme and no path`)
    hosts.add(lower(host))
  }
  if (hosts.size === 0) throw new TypeError(`${where}: give port, allowedHosts or both, or no Host can pass`)
  return hosts
}

function originList(expectedOrigin, where) {
  const list = Array.isArray(expectedOrigin) ? expectedOrigin : [expectedOrigin]
  if (list.length === 0) throw new TypeError(`${where}: expectedOrigin is empty`)
  return list.map((origin) => {
    if (typeof origin !== 'string' || !ORIGIN_SHAPE.test(lower(origin))) throw new TypeError(`${where}: expectedOrigin takes origins such as "https://example.com", with no path and no final slash`)
    return lower(origin)
  })
}

function missingChoice(missingOrigin, where) {
  if (missingOrigin !== 'refuse' && missingOrigin !== 'allow') throw new TypeError(`${where}: missingOrigin must be 'refuse' or 'allow'`)
  return missingOrigin
}

/** Check 1. The caller is on this machine. Give it the remote address of the socket, never a forwarded header. */
export function checkLoopback(remoteAddress) {
  return typeof remoteAddress === 'string' && LOOPBACK_ADDRESSES.has(remoteAddress) ? OK : refuse('not-loopback')
}

/** Check 2. The Host header names this server. With `port`, the three loopback names on that port pass. */
export function checkHost(host, options = {}) {
  only(options, ['port', 'allowedHosts'], 'checkHost')
  const hosts = hostSet(options, 'checkHost')
  return typeof host === 'string' && hosts.has(lower(host)) ? OK : refuse('host')
}

/** Check 3. A write comes from this server's own pages. GET, HEAD and OPTIONS always pass. */
export function checkSameOriginWrite(request, options = {}) {
  only(request, ['method', 'origin', 'secFetchSite'], 'checkSameOriginWrite')
  only(options, ['expectedOrigin', 'missingOrigin'], 'checkSameOriginWrite')
  const { method, origin, secFetchSite } = request
  if (typeof method !== 'string' || method === '') throw new TypeError('checkSameOriginWrite: method must be text')
  const expected = originList(options.expectedOrigin, 'checkSameOriginWrite')
  const missing = missingChoice(options.missingOrigin ?? 'refuse', 'checkSameOriginWrite')
  if (SAFE_METHODS.has(method)) return OK
  if (secFetchSite !== undefined && secFetchSite !== null) {
    const site = lower(String(secFetchSite))
    if (site !== 'same-origin' && site !== 'none') return refuse('cross-site')
  }
  if (origin === undefined || origin === null) return missing === 'allow' ? OK : refuse('origin')
  return expected.includes(lower(String(origin))) ? OK : refuse('origin')
}

/**
 * Checks 1 to 3 in order, on plain values: { method, headers, remoteAddress }.
 * Without `expectedOrigin`, the expected origin is `scheme` plus the Host header, and only after the Host check passed.
 */
export function checkRequest(request, options = {}) {
  only(request, ['method', 'headers', 'remoteAddress'], 'checkRequest')
  only(options, ['port', 'allowedHosts', 'expectedOrigin', 'scheme', 'missingOrigin', 'loopbackOnly'], 'checkRequest')
  const { loopbackOnly = true, scheme = 'http', missingOrigin = 'refuse' } = options
  if (typeof loopbackOnly !== 'boolean') throw new TypeError('checkRequest: loopbackOnly must be true or false')
  if (scheme !== 'http' && scheme !== 'https') throw new TypeError("checkRequest: scheme must be 'http' or 'https'")
  missingChoice(missingOrigin, 'checkRequest')
  const hosts = hostSet(options, 'checkRequest')
  const fixed = options.expectedOrigin === undefined ? undefined : originList(options.expectedOrigin, 'checkRequest')
  if (typeof request.method !== 'string' || request.method === '') throw new TypeError('checkRequest: method must be text')

  if (loopbackOnly) {
    const local = checkLoopback(request.remoteAddress)
    if (!local.ok) return local
  }
  const host = header(request.headers, 'host')
  if (typeof host !== 'string' || !hosts.has(lower(host))) return refuse('host')
  return checkSameOriginWrite(
    { method: request.method, origin: header(request.headers, 'origin'), secFetchSite: header(request.headers, 'sec-fetch-site') },
    { expectedOrigin: fixed ?? `${scheme}://${lower(host)}`, missingOrigin },
  )
}

function byteLimit(options, where) {
  only(options, ['maxBytes'], where)
  const { maxBytes } = options
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new TypeError(`${where}: maxBytes must be a whole number of bytes, 0 or more`)
  return maxBytes
}

/** The declared length: undefined when there is none, a number, or 'bad' when it cannot be trusted. */
function declaredLength(headers) {
  const length = header(headers, 'content-length')
  if (length === undefined) return undefined
  if (header(headers, 'transfer-encoding') !== undefined) return 'bad'
  return /^[0-9]+$/.test(length) ? Number(length) : 'bad'
}

function join(parts, size) {
  const body = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    body.set(part, at)
    at += part.byteLength
  }
  return body
}

/**
 * Check 4. Read at most `maxBytes` bytes from an async iterable of byte chunks. Bytes are counted as they arrive,
 * and the read stops at the limit. A declared Content-Length over the limit is refused before anything is read.
 */
export async function readBounded(chunks, headers, options) {
  const maxBytes = byteLimit(options, 'readBounded')
  const declared = declaredLength(headers)
  if (declared === 'bad') return refuse('bad-length')
  if (declared > maxBytes) return refuse('too-large')
  const parts = []
  let size = 0
  for await (const part of chunks) {
    if (!(part instanceof Uint8Array)) throw new TypeError('readBounded: a chunk is not bytes. Text would be counted in characters')
    size += part.byteLength
    if (size > maxBytes) return refuse('too-large')
    parts.push(part)
  }
  if (declared !== undefined && size !== declared) return refuse('bad-length')
  return { ok: true, body: join(parts, size) }
}

const isJsonType = (headers) => lower(header(headers, 'content-type') ?? '').split(';')[0].replace(/^[ \t]+|[ \t]+$/g, '') === 'application/json'

function parseJsonObject(body) {
  let value
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body))
  } catch {
    return refuse('bad-json')
  }
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? { ok: true, value } : refuse('bad-json')
}

/** Check 4 for JSON. The type must be application/json (415), and the body one JSON object in UTF-8 (400). */
export async function readJson(chunks, headers, options) {
  byteLimit(options, 'readJson')
  if (!isJsonType(headers)) return refuse('not-json')
  const read = await readBounded(chunks, headers, options)
  return read.ok ? parseJsonObject(read.body) : read
}

/** The response headers every site sets. No Content-Security-Policy: that stays with each site. */
export function securityHeaders(options = {}) {
  only(options, ['referrerPolicy', 'frame', 'permissionsPolicy', 'hsts'], 'securityHeaders')
  const { referrerPolicy = 'strict-origin-when-cross-origin', frame = 'DENY', permissionsPolicy = 'camera=(), microphone=(), geolocation=()', hsts = false } = options
  if (!REFERRER_POLICIES.includes(referrerPolicy)) throw new TypeError(`securityHeaders: referrerPolicy must be one of ${REFERRER_POLICIES.join(', ')}`)
  if (frame !== 'DENY' && frame !== 'SAMEORIGIN') throw new TypeError("securityHeaders: frame must be 'DENY' or 'SAMEORIGIN'")
  if (typeof permissionsPolicy !== 'string' || !/^[\x20-\x7e]+$/.test(permissionsPolicy)) throw new TypeError('securityHeaders: permissionsPolicy must be one line of plain text')
  if (typeof hsts !== 'boolean') throw new TypeError('securityHeaders: hsts must be true or false')
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': referrerPolicy,
    'X-Frame-Options': frame,
    'Permissions-Policy': permissionsPolicy,
    'Cross-Origin-Opener-Policy': 'same-origin',
    ...(hsts ? { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' } : {}),
  }
}

/** Checks 1 to 3 for a `node:http` request. The remote address comes from the socket. */
export function guardNode(req, options = {}) {
  return checkRequest({ method: req.method, headers: req.headers, remoteAddress: req.socket?.remoteAddress }, options)
}

/**
 * Check 4 for a `node:http` request. At the limit the request is paused, not destroyed, so the answer can still be sent.
 * Send a refusal with `connection: close`: the rest of the body is then dropped with the socket.
 */
export async function readNodeBody(req, options) {
  const maxBytes = byteLimit(options, 'readNodeBody')
  if (req.readableEncoding) throw new TypeError('readNodeBody: the request has a text encoding set. Text would be counted in characters')
  const declared = declaredLength(req.headers)
  if (declared === 'bad') return refuse('bad-length')
  if (declared > maxBytes) return refuse('too-large')
  return new Promise((resolve) => {
    const parts = []
    let size = 0
    let settled = false
    const settle = (result) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    req.on('data', (part) => {
      if (settled) return
      size += part.length
      if (size > maxBytes) {
        req.pause()
        settle(refuse('too-large'))
      } else parts.push(part)
    })
    req.on('end', () => settle(declared !== undefined && size !== declared ? refuse('bad-length') : { ok: true, body: join(parts, size) }))
    // A body that stops early. The listener stays, so a later error on this request is never unhandled.
    req.on('error', () => settle(refuse('bad-length')))
    req.on('close', () => settle(refuse('bad-length')))
  })
}

/** Check 4 for JSON on a `node:http` request. */
export async function readNodeJson(req, options) {
  byteLimit(options, 'readNodeJson')
  if (!isJsonType(req.headers)) return refuse('not-json')
  const read = await readNodeBody(req, options)
  return read.ok ? parseJsonObject(read.body) : read
}

/**
 * Checks 2 and 3 for a Fetch `Request`, as a Next.js route handler gets it. A Fetch request does not carry the remote
 * address, so the loopback check is NOT made here. Asking for it is an error, so nobody believes it ran.
 */
export function guardFetch(request, options = {}) {
  only(options, ['port', 'allowedHosts', 'expectedOrigin', 'scheme', 'missingOrigin', 'loopbackOnly'], 'guardFetch')
  if (options.loopbackOnly !== undefined && options.loopbackOnly !== false) throw new TypeError('guardFetch: a Fetch request has no remote address, so loopbackOnly cannot be true here')
  return checkRequest({ method: request.method, headers: request.headers }, { ...options, loopbackOnly: false })
}

async function* streamChunks(stream) {
  const reader = stream.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      yield value
    }
  } finally {
    // Reached at the limit too: the rest of the body is cancelled, not buffered.
    await reader.cancel().catch(() => {})
  }
}

/** Check 4 for a Fetch `Request`. The stream is cancelled at the limit. */
export function readFetchBody(request, options) {
  return readBounded(request.body ? streamChunks(request.body) : [], request.headers, options)
}

/** Check 4 for JSON on a Fetch `Request`. */
export function readFetchJson(request, options) {
  return readJson(request.body ? streamChunks(request.body) : [], request.headers, options)
}
