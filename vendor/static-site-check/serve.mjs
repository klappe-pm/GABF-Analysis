// A small server for a built static folder. It answers GET and HEAD from plain files inside one folder, on this machine only.
import { createServer, validateHeaderName, validateHeaderValue } from 'node:http'
import { TYPES, openRoot, readInside, typeOf } from './files.mjs'
import { checkFunction, checkInteger, checkNames, checkOneOf, isPlainObject, messageOf, oneLine, optionError } from './options.mjs'
import { RULES, buildLocation, candidates, isRefused, parseBasePath, parseTarget } from './paths.mjs'

const HANDLER_OPTIONS = ['basePath', 'rules', 'trailingSlash', 'notFound', 'headers', 'types', 'onError']
const HOST = '127.0.0.1'
const PLAIN = 'text/plain; charset=utf-8'
/** Headers the server works out itself. A wrong value of any of these breaks the answer. */
const OWN_HEADERS = ['content-length', 'transfer-encoding', 'connection', 'trailer']

/** Lower case names and proven values, so writing the answer cannot fail on one of them. */
function checkHeaders(headers) {
  if (!isPlainObject(headers)) throw optionError('headers must be a plain object of names and values')
  const checked = {}
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase()
    if (OWN_HEADERS.includes(lower)) throw optionError(`headers cannot set ${lower}, which the server sets itself`)
    if (typeof value !== 'string' && typeof value !== 'number') throw optionError(`headers: the value of ${oneLine(name)} must be text or a number`)
    try {
      validateHeaderName(name)
      validateHeaderValue(name, String(value))
    } catch (error) {
      throw optionError(`headers: ${oneLine(messageOf(error))}`)
    }
    checked[lower] = String(value)
  }
  return checked
}

function checkTypes(types) {
  if (!isPlainObject(types)) throw optionError('types must be a plain object such as { ".ext": "content type" }')
  const table = new Map(TYPES)
  for (const [ending, type] of Object.entries(types)) {
    if (!/^\.[^./\\]+$/.test(ending)) throw optionError(`types: "${oneLine(ending)}" is not an ending such as ".ext"`)
    if (typeof type !== 'string' || type === '') throw optionError(`types: ${ending} needs a content type`)
    try {
      validateHeaderValue('content-type', type)
    } catch {
      throw optionError(`types: the content type of ${ending} cannot be sent in a header`)
    }
    table.set(ending.toLowerCase(), type)
  }
  return table
}

function checkNotFound(notFound) {
  if (notFound === false) return null
  const segments = typeof notFound === 'string' ? notFound.split('/') : ['']
  if (segments.some(isRefused)) throw optionError('notFound must be a plain path inside the folder, such as 404.html, or false')
  return segments
}

const report = (error, path) => { process.stderr.write(`${oneLine(`static-site-check: ${path}: ${messageOf(error)}`)}\n`) }

/** Send a whole answer. A HEAD request gets the same status and headers, and no body. */
function send(request, response, status, headers, body) {
  response.writeHead(status, { 'cache-control': 'no-store', ...headers, 'content-length': body.length })
  response.end(request.method === 'HEAD' ? undefined : body)
}

const sendText = (request, response, status, text, headers = {}) => send(request, response, status, { 'content-type': PLAIN, ...headers }, Buffer.from(text))

/**
 * A request handler for one folder, for a caller that has its own server. It can answer its own addresses first, or hold
 * several folders, each with its own base path. The promise it returns never rejects.
 */
export function createHandler(folder, options = {}) {
  checkNames(options, HANDLER_OPTIONS, 'options')
  const { basePath = '', rules = 'folders', trailingSlash = 'serve', notFound = '404.html', headers = {}, types = {}, onError = report } = options
  const base = parseBasePath(basePath)
  checkOneOf(rules, RULES, 'rules')
  checkOneOf(trailingSlash, ['serve', 'redirect'], 'trailingSlash')
  if (rules === 'cloudfront' && trailingSlash === 'redirect') throw optionError('trailingSlash "redirect" cannot be used with rules "cloudfront", which never redirects')
  const missing = checkNotFound(notFound)
  const fixed = typeof headers === 'function' ? null : checkHeaders(headers)
  const table = checkTypes(types)
  checkFunction(onError, 'onError')
  const root = openRoot(folder)

  const sendFile = async (request, response, status, found, path) => {
    const type = typeOf(found.file, table)
    const extra = fixed ?? checkHeaders(await headers({ path, file: found.file, status, type, body: found.body }))
    send(request, response, status, { 'content-type': type, ...extra }, found.body)
  }

  const answer = async (request, response, target) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return sendText(request, response, 405, 'Method Not Allowed', { allow: 'GET, HEAD' })
    }
    if (target.status === 400) return sendText(request, response, 400, 'Bad Request')
    if (target.redirect) return sendText(request, response, 308, '', { location: target.redirect })
    for (const candidate of target.status ? [] : candidates(target, rules)) {
      const found = await readInside(root, candidate.segments)
      if (!found) continue
      if (candidate.folder && trailingSlash === 'redirect') {
        return sendText(request, response, 308, '', { location: buildLocation([...base, ...target.segments], target.query) })
      }
      return sendFile(request, response, 200, found, target.path)
    }
    const page = missing && await readInside(root, missing)
    if (page) return sendFile(request, response, 404, page, target.path)
    return sendText(request, response, 404, 'Not Found')
  }

  return async (request, response) => {
    let path = ''
    try {
      const target = parseTarget(request.url, base)
      path = target.path
      await answer(request, response, target)
    } catch (error) {
      try {
        await onError(error, path)
      } catch {
        // A reporter that fails must not take the server down.
      }
      try {
        if (response.headersSent) response.destroy()
        else sendText(request, response, 500, 'Internal Server Error')
      } catch {
        response.destroy()
      }
    }
  }
}

/** Serve a folder on 127.0.0.1. Rejects when the folder cannot be served, an option is wrong or the port is taken. */
export async function serve(folder, options = {}) {
  checkNames(options, ['port', ...HANDLER_OPTIONS], 'options')
  const { port: asked = 0, ...rest } = options
  checkInteger(asked, 'port', 0, 65535)
  const server = createServer(createHandler(folder, rest))
  await new Promise((done, failed) => {
    server.once('error', failed)
    server.listen(asked, HOST, () => { server.off('error', failed); done() })
  })
  const { port } = server.address()
  const base = parseBasePath(rest.basePath ?? '')
  let closing
  // close() alone waits for every open connection, and a browser may hold one that never sends a request.
  const close = () => closing ??= new Promise((done) => { server.close(() => done()); server.closeAllConnections() })
  return { url: `http://${HOST}:${port}${base.map((segment) => `/${segment}`).join('')}`, port, server, close }
}
