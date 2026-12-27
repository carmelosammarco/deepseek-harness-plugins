import { randomUUID } from 'node:crypto'
import { lstat, mkdir, opendir, realpath, rename } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'

export const name = 'workspace-editor'
export const inject = ['connection', 'sessions', 'sandboxPolicy', 'fs']
const endpoint = '/api/workspace-editor/files'
const maxBytes = 512 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

class EditorError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

function inside(root, target) {
  const part = relative(root, target)
  return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep)
}

function pathParts(path) {
  if (typeof path !== 'string' || path.length > 4096 || /[\\\x00]/.test(path)) {
    throw new EditorError('Percorso non valido.')
  }
  if (!path) return []
  const parts = path.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..'))
    throw new EditorError('Percorso non valido.')
  return parts
}

function newName(name) {
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name === '.' ||
    name === '..' ||
    /[/\\\x00-\x1f]/.test(name) ||
    Buffer.byteLength(name) > 255
  )
    throw new EditorError('Inserisci un nome valido, senza separatori di percorso.')
  return name
}

function entryType(item) {
  if (item.isDirectory()) return 'folder'
  if (item.isFile()) return 'file'
  return 'unsupported'
}

async function resolvePath(root, path) {
  let target = root
  for (const component of pathParts(path)) {
    target = join(target, component)
    const stat = await lstat(target)
    if (stat.isSymbolicLink())
      throw new EditorError('Il collegamento simbolico non è modificabile in Editor.', 403)
  }
  const canonical = await realpath(target)
  if (!inside(root, canonical)) throw new EditorError('Il percorso è fuori dal progetto.', 403)
  return canonical
}

async function requireAbsent(path) {
  try {
    await lstat(path)
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  throw new EditorError('Esiste già un elemento con questo nome.', 409)
}

function row(parent, item) {
  return { name: item.name, path: parent ? parent + '/' + item.name : item.name, type: entryType(item) }
}

async function list(root, path, signal) {
  const entries = []
  const dir = await opendir(await resolvePath(root, path))
  for await (const item of dir) {
    signal.throwIfAborted()
    entries.push(row(path, item))
  }
  return entries.sort(
    (a, b) =>
      Number(b.type === 'folder') - Number(a.type === 'folder') ||
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  )
}

async function search(root, term, signal) {
  const skipHeavy = new Set(['.git', 'node_modules'])
  const matches = []
  const queue = ['']
  let inspected = 0
  for (let cursor = 0; cursor < queue.length; cursor++) {
    signal.throwIfAborted()
    const rel = queue[cursor]
    let dir
    try {
      dir = await opendir(await resolvePath(root, rel))
    } catch (error) {
      if (rel && ['ENOENT', 'EACCES', 'ENOTDIR'].includes(error.code)) continue
      throw error
    }
    for await (const item of dir) {
      signal.throwIfAborted()
      const entry = row(rel, item)
      if (entry.path.toLocaleLowerCase().includes(term)) matches.push(entry)
      if (++inspected >= 15000 || matches.length >= 100) return { entries: matches, limited: true }
      if (entry.type === 'folder' && !skipHeavy.has(entry.name)) queue.push(entry.path)
    }
  }
  return { entries: matches, limited: false }
}

function safeError(error) {
  if (error instanceof EditorError) return error
  switch (error?.code) {
    case 'ENOENT':
      return new EditorError('Il file o la cartella non esiste più. Aggiorna l’albero.', 404)
    case 'EEXIST':
      return new EditorError('Esiste già un elemento con questo nome.', 409)
    case 'FS_STALE_VERSION':
      return new EditorError('Il file è cambiato sul disco. La tua bozza è ancora nell’editor.', 409)
    case 'EACCES':
    case 'EPERM':
      return new EditorError('Permessi insufficienti per questa operazione.', 403)
    case 'FS_TOO_LARGE':
      return new EditorError('Il file è troppo grande per l’editor. Aprilo in anteprima.', 413)
    default:
      return new EditorError('Impossibile completare l’operazione sul file.', 500)
  }
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

export function apply(ctx) {
  let queue = Promise.resolve()
  const trash = new Map()
  const maxCopy = 8 * 1024 * 1024
  const clear = (key) => {
    const record = trash.get(key)
    if (!record) return
    clearTimeout(record.timer)
    trash.delete(key)
  }
  ctx.effect(
    () => () => {
      for (const key of trash.keys()) clear(key)
    },
    'workspace-editor: temporary undo',
  )
  function remember(root, sessionId, path, bytes) {
    const token = randomUUID()
    const timer = setTimeout(() => clear(token), 30 * 60 * 1000)
    timer.unref?.()
    trash.set(token, { root, sessionId, path, bytes, timer, expires: Date.now() + 30 * 60 * 1000 })
    let total = 0
    for (const entry of trash.values()) total += entry.bytes.length
    while (trash.size > 10 || total > 32 * 1024 * 1024) {
      const oldest = trash.keys().next().value
      total -= trash.get(oldest).bytes.length
      clear(oldest)
    }
    return token
  }

  async function handle(body, signal, mutation) {
    const { sessionId, path = '', action } = body
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200)
      throw new EditorError('Sessione non valida.')
    const session = ctx.sessions.get(sessionId)
    const header = session?.header ?? (await ctx.get('sessionPersistence')?.stat(sessionId))?.header
    if (!header || !isAbsolute(header.cwd ?? ''))
      throw new EditorError('Apri una chat con un progetto locale.', 404)
    const root = await realpath(header.cwd)
    if (ctx.fs.processPathFromHostPath(root) !== root)
      throw new EditorError('Editor richiede un progetto locale.', 403)
    const policy = ctx.sandboxPolicy.resolve({ session, cwd: header.cwd })
    const writable = !!session && policy.mode !== 'read-only'
    if (mutation && !writable)
      throw new EditorError('Apri la sessione con permessi di scrittura per modificare il progetto.', 403)
    if ((mutation || body.root != null) && body.root !== root)
      throw new EditorError('Il progetto è cambiato. Aggiorna l’editor.', 409)

    const mine = (entry) => entry?.root === root && entry.sessionId === sessionId
    const insideProject = async (absolute) => {
      const target = await ctx.fs.resolve(absolute, { signal })
      if (!ctx.fs.contains(await ctx.fs.resolve(root, { signal }), target))
        throw new EditorError('Percorso fuori dal progetto.', 403)
      return target
    }
    switch (action) {
      case 'trash':
        return {
          items: [...trash]
            .filter(([, item]) => mine(item))
            .reverse()
            .map(([token, { path, expires }]) => ({ token, path, expires })),
        }
      case 'restore': {
        const item = trash.get(body.token)
        if (!mine(item) || item.expires <= Date.now())
          throw new EditorError('Ripristino non più disponibile.', 404)
        const parts = pathParts(item.path)
        const name = parts.pop()
        const dest = join(await resolvePath(root, parts.join('/')), name)
        await requireAbsent(dest)
        const target = await insideProject(dest)
        signal.throwIfAborted()
        await ctx.fs.writeBytes(target, item.bytes, { kind: 'createIfAbsent' }, signal, policy)
        clear(body.token)
        return { path: item.path }
      }
      case 'inspect':
      case 'delete': {
        if (!pathParts(path).length) throw new EditorError('La radice del progetto è protetta.', 403)
        const absolute = await resolvePath(root, path)
        const stat = await lstat(absolute)
        if (!stat.isFile()) throw new EditorError('Puoi eliminare solo file regolari.', 403)
        const target = await insideProject(absolute)
        const info = await ctx.fs.stat(target, signal)
        if (info?.type !== 'file' || !info.version) throw new EditorError('File non disponibile.', 404)
        const recoverable =
          info.size <= maxCopy &&
          !(stat.mode & 0o111) &&
          stat.nlink === 1 &&
          typeof ctx.fs.writeBytes === 'function'
        if (action === 'inspect') return { version: info.version, size: info.size, recoverable }
        if (!writable || body.version !== info.version || body.confirm !== path)
          throw new EditorError('File cambiato o conferma mancante. Riapri la richiesta.', 409)
        if (!recoverable && body.permanent !== true)
          throw new EditorError('Conferma l’eliminazione definitiva.', 409)
        const bytes = recoverable ? Buffer.from(await ctx.fs.readBytes(target, signal, maxCopy)) : null
        if (bytes && bytes.length !== info.size) throw new EditorError('Contenuto cambiato. Riprova.', 409)
        signal.throwIfAborted()
        const current = await lstat(absolute)
        if (
          current.ino !== stat.ino ||
          current.dev !== stat.dev ||
          current.mode !== stat.mode ||
          current.nlink !== stat.nlink ||
          current.ctimeMs !== stat.ctimeMs
        )
          throw new EditorError('Il file è cambiato. Riprova.', 409)
        await ctx.fs.deleteFile(target, { version: info.version }, signal, policy)
        return { token: bytes ? remember(root, sessionId, path, bytes) : null }
      }
      case 'list':
        return { root, writable, entries: await list(root, path, signal) }
      case 'search':
        if (typeof body.query !== 'string' || !body.query.trim() || body.query.length > 300)
          throw new EditorError('Ricerca non valida.')
        return search(root, body.query.trim().toLocaleLowerCase(), signal)
      case 'read': {
        const absolute = await resolvePath(root, path)
        const target = await ctx.fs.resolve(absolute, { signal })
        if (!ctx.fs.contains(await ctx.fs.resolve(root, { signal }), target))
          throw new EditorError('Percorso fuori dal progetto.', 403)
        const before = await ctx.fs.stat(target, signal)
        if (!before || before.type !== 'file') throw new EditorError('Seleziona un file regolare.', 422)
        if (before.size > maxBytes)
          return { preview: true, version: before.version, reason: 'File oltre 512 KB' }
        let text
        try {
          text = decoder.decode(await ctx.fs.readBytes(target, signal, maxBytes))
        } catch (error) {
          if (error instanceof TypeError || error.code === 'FS_TOO_LARGE') {
            return {
              preview: true,
              version: before.version,
              reason: 'File non modificabile come testo UTF-8',
            }
          }
          throw error
        }
        if (/\x00/.test(text)) return { preview: true, version: before.version, reason: 'File binario' }
        if (before.version !== (await ctx.fs.stat(target, signal))?.version) {
          throw new EditorError('Il file è cambiato durante la lettura. Riaprilo.', 409)
        }
        return { text, version: before.version, writable }
      }
      case 'save': {
        if (
          typeof body.text !== 'string' ||
          Buffer.byteLength(body.text) > maxBytes ||
          /\x00/.test(body.text) ||
          typeof body.version !== 'string' ||
          !body.version
        )
          throw new EditorError('Salvataggio non valido o file oltre 512 KB.')
        const absolute = await resolvePath(root, path)
        const target = await ctx.fs.resolve(absolute, { signal })
        const rootTarget = await ctx.fs.resolve(root, { signal })
        if (!ctx.fs.contains(rootTarget, target)) throw new EditorError('Percorso fuori dal progetto.', 403)
        const outcome = await ctx.fs.writeText(
          target,
          body.text,
          { kind: 'replaceIfVersion', version: body.version },
          signal,
          policy,
        )
        return { version: outcome.version }
      }
      case 'create': {
        if (!['file', 'folder'].includes(body.type)) throw new EditorError('Tipo di elemento non valido.')
        const parent = await resolvePath(root, path)
        const name = newName(body.name)
        const absolute = join(parent, name)
        await requireAbsent(absolute)
        signal.throwIfAborted()
        if (body.type === 'folder') await mkdir(absolute)
        else {
          const rootTarget = await ctx.fs.resolve(root, { signal })
          const target = await ctx.fs.resolve(absolute, { signal })
          if (!ctx.fs.contains(rootTarget, target)) throw new EditorError('Percorso fuori dal progetto.', 403)
          await ctx.fs.writeText(target, '', { kind: 'createIfAbsent' }, signal, policy)
        }
        return { path: path ? path + '/' + name : name }
      }
      case 'rename': {
        if (!pathParts(path).length)
          throw new EditorError('La cartella del progetto non può essere rinominata da qui.')
        const source = await resolvePath(root, path)
        const name = newName(body.name)
        if (basename(source) === name) return { path }
        const target = join(dirname(source), name)
        const original = await lstat(source)
        if (original.isSymbolicLink() || entryType(original) === 'unsupported')
          throw new EditorError('Elemento non rinominabile.', 403)
        await requireAbsent(target)
        if (original.isFile()) {
          const from = await ctx.fs.resolve(source, { signal })
          const to = await ctx.fs.resolve(target, { signal })
          const rootTarget = await ctx.fs.resolve(root, { signal })
          if (!ctx.fs.contains(rootTarget, from) || !ctx.fs.contains(rootTarget, to))
            throw new EditorError('Percorso fuori dal progetto.', 403)
          const version = (await ctx.fs.stat(from, signal))?.version
          if (body.version && version !== body.version)
            throw new EditorError('Il file è cambiato sul disco. Ricaricalo prima di rinominarlo.', 409)
          if (!version) throw new EditorError('Il file non esiste più.', 404)
          const moved = await ctx.fs.moveFile(
            from,
            to,
            { expectedSource: { version }, expectedDestination: { kind: 'createIfAbsent' } },
            signal,
            policy,
          )
          return { path: [...pathParts(path).slice(0, -1), name].join('/'), version: moved?.version }
        } else {
          signal.throwIfAborted()
          await rename(source, target)
        }
        const parts = pathParts(path)
        parts[parts.length - 1] = name
        return { path: parts.join('/') }
      }
      default:
        throw new EditorError('Operazione non riconosciuta.')
    }
  }

  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: endpoint,
        methods: ['POST'],
        requestBody: 'buffered',
        async fetch(request) {
          if (
            request.headers.get('x-dsh-workspace-editor') !== '1' ||
            ['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site'))
          )
            return json({ error: 'Accesso negato.' }, 403)
          try {
            const body = await request.json().catch(() => null)
            if (!body || typeof body !== 'object') throw new EditorError('Richiesta non valida.')
            const mutation = ['save', 'create', 'rename', 'delete', 'restore'].includes(body.action)
            if (!mutation) return json(await handle(body, request.signal, false))
            const operation = queue.then(() => handle(body, request.signal, true))
            queue = operation.catch(() => {})
            return json(await operation)
          } catch (error) {
            const failure = safeError(error)
            return json({ error: failure.message }, failure.status)
          }
        },
      }),
    'workspace-editor: filesystem endpoint',
  )
}
