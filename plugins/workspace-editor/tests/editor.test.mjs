import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtemp,
  readFile,
  writeFile,
  rm,
  realpath,
  stat,
  unlink,
  rename,
  symlink,
} from 'node:fs/promises'
import { join, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { apply } from '../index.js'
import { moved, documentFor, serialize, dirty } from '../src/model.js'

test('drafts preserve CRLF, including the final newline', () => {
  const file = documentFor('notes.md', { text: 'a\r\nb\r\n' })
  assert.equal(dirty(file), false)
  file.text = 'c\n' + file.text
  assert.equal(dirty(file), true)
  assert.equal(serialize(file), 'c\r\na\r\nb\r\n')
})
test('folder rename respects path boundaries', () => {
  assert.equal(moved('src/ui/a.js', 'src', 'app'), 'app/ui/a.js')
  assert.equal(moved('src2/a.js', 'src', 'app'), 'src2/a.js')
})
async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'editor-test-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = join(root, 'hello.txt')
  await writeFile(path, 'hello')
  let route
  const version = async (p) => {
    const s = await stat(p, { bigint: true })
    return String(s.ino) + '-' + s.mtimeNs
  }
  async function check(p, v) {
    if (v !== (await version(p)))
      throw Object.assign(Error('stale'), { code: 'FS_STALE_VERSION' })
  }
  const fs = {
    processPathFromHostPath: (p) => p,
    resolve: (p) => p,
    contains: (a, b) => a === b || b.startsWith(a + sep),
    stat: async (p) => ({
      type: 'file',
      size: (await stat(p)).size,
      version: await version(p),
    }),
    readBytes: (p) => readFile(p),
    writeBytes: (p, bytes) => writeFile(p, bytes, { flag: 'wx' }),
    async writeText(p, text, mode) {
      if (mode.kind === 'replaceIfVersion') await check(p, mode.version)
      await writeFile(p, text, {
        flag: mode.kind === 'createIfAbsent' ? 'wx' : 'w',
      })
      return { version: await version(p) }
    },
    async moveFile(a, b, mode) {
      await check(a, mode.expectedSource.version)
      await rename(a, b)
      return { version: await version(b) }
    },
    async deleteFile(p, mode) {
      await check(p, mode.version)
      await unlink(p)
    },
  }
  let mode = 'workspace-write'
  apply({
    effect: (fn) => {
      const cleanup = fn()
      if (cleanup) t.after(cleanup)
    },
    connection: {
      fetch: {
        register: (r) => {
          route = r
        },
      },
    },
    sessions: { get: () => ({ header: { cwd: root } }) },
    fs,
    sandboxPolicy: { resolve: () => ({ mode }) },
  })
  async function call(action, args = {}, headers = {}) {
    const response = await route.fetch(
      new Request('http://localhost' + route.path, {
        method: 'POST',
        headers: { 'x-dsh-workspace-editor': '1', ...headers },
        body: JSON.stringify({
          sessionId: 'a',
          root,
          path: 'hello.txt',
          action,
          ...args,
        }),
      }),
    )
    return { status: response.status, ...(await response.json()) }
  }
  return {
    root,
    call,
    path,
    lock: () => {
      mode = 'read-only'
    },
  }
}
test('file reads, external edit conflicts and read-only mode', async (t) => {
  const { call, path, lock } = await fixture(t)
  const file = await call('read')
  assert.equal(file.text, 'hello')
  await writeFile(path, 'new on disk')
  assert.equal(
    (await call('save', { version: file.version, text: 'stale' })).status,
    409,
  )
  assert.equal(await readFile(path, 'utf8'), 'new on disk')
  lock()
  assert.equal(
    (await call('create', { path: '', type: 'file', name: 'test' })).status,
    403,
  )
  assert.equal((await call('read')).writable, false)
})
test('create, save, rename and search', async (t) => {
  const { call } = await fixture(t)
  const { path } = await call('create', {
    path: '',
    type: 'file',
    name: 'new.js',
  })
  assert.equal(path, 'new.js')
  const { version } = await call('read', { path })
  const saved = await call('save', { path, version, text: 'const a=1' })
  assert.equal(saved.status, 200)
  const next = await call('rename', {
    path,
    version: saved.version,
    name: 'app.js',
  })
  assert.equal(next.path, 'app.js')
  assert.equal(
    (await call('search', { query: 'APP' })).entries[0].path,
    'app.js',
  )
  assert.equal((await call('read', { path: next.path })).text, 'const a=1')
})
test('deletion requires confirmation and restore is session-bound', async (t) => {
  const { call, path } = await fixture(t)
  const { version } = await call('inspect')
  assert.equal((await call('delete', { version })).status, 409)
  const { token } = await call('delete', { version, confirm: 'hello.txt' })
  assert.ok(token)
  assert.equal((await call('restore', { sessionId: 'b', token })).status, 404)
  assert.equal((await call('restore', { token })).status, 200)
  assert.equal(await readFile(path, 'utf8'), 'hello')
  assert.equal((await call('restore', { token })).status, 404)
})
test('workspace, origin, symbolic links and binary previews', async (t) => {
  const { call, root, path } = await fixture(t)
  assert.equal((await call('list', { root: root + '2' })).status, 409)
  assert.equal(
    (await call('list', {}, { 'sec-fetch-site': 'cross-site' })).status,
    403,
  )
  await symlink(path, join(root, 'link'))
  assert.equal((await call('read', { path: 'link' })).status, 403)
  await writeFile(path, Buffer.from([0, 2]))
  assert.equal((await call('read')).preview, true)
})
