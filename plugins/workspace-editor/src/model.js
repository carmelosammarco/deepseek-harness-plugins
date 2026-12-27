export const basename = (path) => path.split('/').pop()
export const parent = (path) => path.split('/').slice(0, -1).join('/')
export const under = (path, dir) => path === dir || path.startsWith(dir + '/')
export const moved = (path, from, to) =>
  under(path, from) ? to + path.slice(from.length) : path
export const dirty = (file) =>
  !!file && !file.preview && file.text !== file.original
export const normalize = (text) => text.replace(/\r\n?/g, '\n')
export function documentFor(path, data) {
  if (data.preview) return { path, ...data }
  const text = normalize(data.text)
  const eol =
    data.text.includes('\r\n') && !/(^|[^\r])\n/.test(data.text) ? '\r\n' : '\n'
  return { ...data, path, text, original: text, eol }
}
export const serialize = (file) => file.text.replaceAll('\n', file.eol)
export const fileEntry = (path) => ({
  path,
  name: basename(path),
  type: 'file',
})
export function newSession() {
  return {
    root: null,
    writable: false,
    files: [],
    active: '',
    selected: null,
    tree: new Map(),
    busy: false,
  }
}
export async function request(sessionId, state, action, params = {}) {
  const response = await fetch('/api/workspace-editor/files', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-dsh-workspace-editor': '1',
    },
    body: JSON.stringify({ sessionId, root: state.root, action, ...params }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result)
    throw Object.assign(
      new Error(result?.error || 'Errore Harness ' + response.status),
      { status: response.status },
    )
  return result
}
