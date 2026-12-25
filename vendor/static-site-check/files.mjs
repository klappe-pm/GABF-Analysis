// The only code that opens a served file, lists a folder or writes a file, and the one content type table.
import { constants, mkdirSync, realpathSync, statSync } from 'node:fs'
import { open, readdir, realpath } from 'node:fs/promises'
import { extname, join, parse, resolve, sep } from 'node:path'
import { optionError } from './options.mjs'
import { isHidden } from './paths.mjs'

const text = (type) => `${type}; charset=utf-8`

export const TYPES = new Map(Object.entries({
  '.html': text('text/html'),
  '.htm': text('text/html'),
  '.js': text('text/javascript'),
  '.mjs': text('text/javascript'),
  '.css': text('text/css'),
  '.txt': text('text/plain'),
  '.md': text('text/markdown'),
  '.csv': text('text/csv'),
  '.xml': text('application/xml'),
  '.json': text('application/json'),
  '.map': text('application/json'),
  '.webmanifest': text('application/manifest+json'),
  '.svg': text('image/svg+xml'),
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
}))

/** The content type of a file name. The case of the ending does not matter, and an unknown ending is plain bytes. */
export function typeOf(file, types) {
  return types.get(extname(file).toLowerCase()) ?? 'application/octet-stream'
}

// A name that is not there, is not readable or is not a file is a miss, not a fault of the server.
const MISSES = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG', 'ELOOP', 'EACCES', 'EPERM', 'EISDIR', 'ENXIO'])
// O_NONBLOCK keeps a named pipe from blocking the open. O_NOFOLLOW refuses a link put in place after the check.
const FLAGS = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW

/** Is each name in its folder with exactly this spelling? A disk that ignores case would open it either way. */
async function isSpelled(root, segments) {
  let folder = root
  for (const segment of segments) {
    if (!(await readdir(folder)).includes(segment)) return false
    folder = join(folder, segment)
  }
  return true
}

/**
 * Read root/segments, or answer null for a miss. `root` must be a real path already.
 * The real path of the file must be inside the root, and that real path is what is opened, so a link that leaves the folder
 * is a miss at any depth. The size and the bytes come from the same open file.
 */
export async function readInside(root, segments) {
  try {
    const asked = join(root, ...segments)
    const real = await realpath(asked)
    if (!real.startsWith(root + sep)) return null
    if (real.slice(root.length + 1).split(sep).some(isHidden)) return null
    if (real !== asked && !(await isSpelled(root, segments))) return null
    const handle = await open(real, FLAGS)
    try {
      if (!(await handle.stat()).isFile()) return null
      return { file: segments.join('/'), body: await handle.readFile() }
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (MISSES.has(error.code)) return null
    throw error
  }
}

/** The real path of a folder to serve or read. The root of the file system is refused, and so is anything but a folder. */
export function openRoot(folder, verb = 'serve') {
  if (typeof folder !== 'string' || folder === '') throw optionError('folder must be the path of a folder')
  const refuse = (why) => Object.assign(new Error(`cannot ${verb} ${resolve(folder)}: ${why}`), { code: 'ERR_FOLDER' })
  let root
  let isFolder
  try {
    root = realpathSync.native(resolve(folder))
    isFolder = statSync(root).isDirectory()
  } catch (error) {
    throw refuse(error.code === 'ENOENT' ? 'it does not exist' : `it cannot be opened (${error.code})`)
  }
  if (!isFolder) throw refuse('it is not a folder')
  if (parse(root).root === root) throw refuse('it is the root of the file system')
  return root
}

/**
 * Every name under root that is not a folder, as lists of segments in a fixed order. `root` must be a real path already.
 * Hidden names are left out as the server leaves them out, and a linked folder is not entered. A linked file is listed,
 * and readInside then decides whether it may be read.
 */
export async function listInside(root) {
  const found = []
  const walk = async (segments) => {
    const entries = await readdir(join(root, ...segments), { withFileTypes: true })
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const entry of entries) {
      if (isHidden(entry.name, segments.length)) continue
      if (entry.isDirectory()) await walk([...segments, entry.name])
      else found.push([...segments, entry.name])
    }
  }
  await walk([])
  return found
}

/** Make a folder for files this package writes, and answer its real path. Nothing is written by this call. */
export function openOutput(folder, what) {
  if (typeof folder !== 'string' || folder === '') throw optionError(`${what} must be the path of a folder`)
  try {
    mkdirSync(resolve(folder), { recursive: true })
    return realpathSync.native(resolve(folder))
  } catch (error) {
    throw Object.assign(new Error(`cannot write ${what} in ${resolve(folder)} (${error.code})`), { code: 'ERR_FOLDER' })
  }
}

// O_NOFOLLOW refuses a link that has the name of the file, so nothing is ever written outside the folder.
const WRITE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW

/** Write folder/name, replacing a file of that name. `name` must be one plain name, and `folder` a real path. */
export async function writeInside(folder, name, bytes) {
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(name)) throw new Error('not a plain file name')
  const handle = await open(join(folder, name), WRITE_FLAGS, 0o644)
  try {
    await handle.writeFile(bytes)
  } finally {
    await handle.close()
  }
}
