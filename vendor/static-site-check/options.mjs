// Argument checks, one line of safe text and a wait with a limit, shared by the server, the sweep and the command.

/** A wrong argument. The caller can tell it from every other error by its code. */
export function optionError(message) {
  return Object.assign(new TypeError(message), { code: 'ERR_OPTION' })
}

/** A plain object: not null, not an array, not an instance of a class. */
export function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)
  return proto === null || Object.getPrototypeOf(proto) === null
}

/** Refuse anything but a plain object holding known names. A misspelt option is never ignored. */
export function checkNames(options, known, what) {
  if (!isPlainObject(options)) throw optionError(`${what} must be a plain object`)
  for (const name of Object.keys(options)) {
    if (!known.includes(name)) throw optionError(`${what} has no field "${name}", only ${known.join(', ')}`)
  }
}

export function checkOneOf(value, allowed, name) {
  if (!allowed.includes(value)) throw optionError(`${name} must be one of ${allowed.join(', ')}`)
  return value
}

export function checkInteger(value, name, min, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw optionError(`${name} must be a whole number ${max === Number.MAX_SAFE_INTEGER ? `of at least ${min}` : `from ${min} to ${max}`}`)
  }
  return value
}

export function checkFunction(value, name) {
  if (value !== undefined && typeof value !== 'function') throw optionError(`${name} must be a function`)
  return value
}

export function checkList(value, name) {
  if (!Array.isArray(value) || value.length === 0) throw optionError(`${name} must be a list with at least one entry`)
  return value
}

// Control characters, the two Unicode line separators and the marks that reorder text on screen.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g

/**
 * One harmless line for a terminal or a CI log, whatever a page or an address put in the text.
 * The browser's own "net::ERR_" codes are left whole, since they start no CI command and people copy them.
 */
export function oneLine(text, max = 300) {
  const line = String(text).replace(UNSAFE, ' ').replace(/(?<!\bnet(?=::ERR_)):(?=:)/g, ': ').replace(/##(?=\[)/g, '## ').trim()
  return line.length > max ? `${line.slice(0, max - 3)}...` : line
}

/** Wait for work, but no longer than a limit. Work that ends badly later is ignored. */
export async function within(work, ms = 5000) {
  let timer
  const limit = new Promise((done) => { timer = setTimeout(done, ms) })
  await Promise.race([work.catch(() => {}), limit])
  clearTimeout(timer)
}

/** The text of anything that was thrown, an error or not. */
export function messageOf(thrown) {
  try {
    return String(thrown?.message || thrown)
  } catch {
    return 'a value with no text was thrown'
  }
}
