// The address rules, as pure functions: nothing here touches the disk.
// The raw target is split first and each segment is decoded once after that, so an encoded slash can never make a new segment.
import { optionError } from './options.mjs'

export const RULES = ['folders', 'clean', 'cloudfront']
const BASE_SEGMENT = /^[A-Za-z0-9_~-][A-Za-z0-9._~-]*$/

/** A dot name. ".well-known" at the top is part of a real site, so it is the one exception. */
export function isHidden(name, index) {
  return name.startsWith('.') && !(index === 0 && name === '.well-known')
}

/** A name that is never looked up. A dot segment is a hidden name, so it is covered too. */
export function isRefused(name, index) {
  return name === '' || /[/\\\0]/.test(name) || isHidden(name, index)
}

/** 'x', '/x' and '/x/' are the same base path. Returns its segments. */
export function parseBasePath(value) {
  if (typeof value !== 'string') throw optionError('basePath must be text')
  if (value === '' || value === '/') return []
  const segments = value.replace(/^\//, '').replace(/\/$/, '').split('/')
  if (!segments.every((segment) => BASE_SEGMENT.test(segment))) {
    throw optionError('basePath may use only letters, digits, ".", "_", "~" and "-", and no part may be empty or start with a dot')
  }
  return segments
}

/** Build an address from decoded segments. It always starts with exactly one slash, so it can never name another host. */
export function buildLocation(segments, query) {
  return `/${segments.map((segment) => `${encodeURIComponent(segment)}/`).join('')}${query}`
}

const joinPath = (segments, slash) => `/${segments.join('/')}${slash && segments.length ? '/' : ''}`

/**
 * Read a raw request target.
 * { status: 400, path } is a target that cannot be read, { status: 404, path } is one that is never looked up,
 * { redirect, path } is the base path without its slash, and { segments, slash, query, path } is one to look up.
 * path is the decoded address without the base path.
 */
export function parseTarget(target, base = []) {
  if (typeof target !== 'string' || !target.startsWith('/')) return { status: 400, path: String(target) }
  const [beforeHash] = target.split('#', 1)
  const mark = beforeHash.indexOf('?')
  const rawPath = mark === -1 ? beforeHash : beforeHash.slice(0, mark)
  const query = mark === -1 ? '' : beforeHash.slice(mark)

  let segments
  try {
    segments = rawPath.slice(1).split('/').map((segment) => decodeURIComponent(segment))
  } catch {
    return { status: 400, path: rawPath }
  }
  const slash = segments.at(-1) === ''
  if (slash) segments.pop()

  if (!base.every((segment, i) => segments[i] === segment)) return { status: 404, path: joinPath(segments, slash) }
  segments = segments.slice(base.length)
  if (base.length && segments.length === 0 && !slash) return { redirect: buildLocation(base, query), path: '/' }

  const path = joinPath(segments, slash)
  if (segments.some(isRefused)) return { status: 404, path }
  return { segments, slash, query, path }
}

/** The files an address may be answered from, in order. `folder` marks one found through a folder asked for without its slash. */
export function candidates({ segments, slash }, rules) {
  const index = [...segments, 'index.html']
  if (slash) return [{ segments: index }]
  const last = segments.at(-1)
  if (rules === 'cloudfront') return [{ segments: last.includes('.') ? segments : index }]
  const list = [{ segments }, { segments: index, folder: true }]
  if (rules === 'clean') list.push({ segments: [...segments.slice(0, -1), `${last}.html`] })
  return list
}
