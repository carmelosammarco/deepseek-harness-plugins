import { createHash } from 'node:crypto'

const API_ROOT = 'https://backend.composio.dev/api/v3.1'
const SESSIONS = '/tool_router/session'
export const TOOLKIT_SLUG = /^[a-z0-9][a-z0-9_-]{0,99}$/
const TOOL_SLUG = /^[A-Z0-9]+(?:_[A-Z0-9]+)+$/

export class ComposioError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

async function request(apiKey, path, { method = 'GET', body, signal, timeout = 20_000 } = {}) {
  const deadline = AbortSignal.timeout(timeout)
  let response
  try {
    response = await fetch(API_ROOT + path, {
      method,
      redirect: 'error',
      headers: { 'x-api-key': apiKey, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    })
  } catch {
    signal?.throwIfAborted()
    throw new ComposioError('Composio non raggiungibile. Riprova tra poco.', 502)
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    const hints = {
      401: 'Composio ha rifiutato la richiesta. Verifica la chiave e i suoi permessi.',
      403: 'Verifica i permessi della chiave di progetto in Composio.',
      429: 'Composio ha raggiunto il limite di richieste. Riprova tra poco.',
    }
    throw new ComposioError(hints[response.status] || `Composio ha risposto con errore ${response.status}.`, response.status)
  }

  if (method === 'DELETE') {
    await response.body?.cancel().catch(() => {})
    return
  }
  return response.json().catch(() => {
    throw new ComposioError('Risposta di Composio non valida.', 502)
  })
}

export async function listAccounts({ apiKey, userId }, signal) {
  const accounts = new Map()
  const cursors = new Set()
  let cursor
  do {
    const query = new URLSearchParams({ user_ids: userId, limit: '100' })
    if (cursor) query.set('cursor', cursor)
    const page = await request(apiKey, '/connected_accounts?' + query, { signal })
    if (!Array.isArray(page?.items)) throw new ComposioError('Elenco account di Composio non valido.', 502)
    for (const item of page.items) {
      if (typeof item?.toolkit?.slug !== 'string') continue
      const slug = item.toolkit.slug.toLowerCase()
      if (item.user_id !== userId || !TOOLKIT_SLUG.test(slug) || typeof item.id !== 'string' || !item.id) continue
      accounts.set(item.id, {
        id: item.id,
        slug,
        label: String(item.alias || item.state?.val?.displayName || item.id).slice(0, 150),
        status: item.is_disabled || item.auth_config?.is_disabled ? 'DISABLED' : item.status,
      })
    }
    cursor = page.next_cursor
    if (cursor && (typeof cursor !== 'string' || cursors.has(cursor) || cursors.size >= 99)) {
      throw new ComposioError('Paginazione degli account di Composio non valida.', 502)
    }
    cursors.add(cursor)
  } while (cursor)
  return [...accounts.values()]
}

export async function createSession({ apiKey, userId }, slug, accountId) {
  const result = await request(apiKey, SESSIONS, {
    method: 'POST',
    body: {
      user_id: userId,
      toolkits: { enable: [slug] },
      connected_accounts: { [slug]: [accountId] },
      instant: false,
      manage_connections: { enable: false },
      workbench: { enable: false },
      proxy_execute: { enable: false },
    },
  })
  if (!/^trs_[A-Za-z0-9_-]+$/.test(result?.session_id ?? '')) {
    throw new ComposioError('Composio non ha restituito una sessione valida.', 502)
  }
  return result.session_id
}

export function deleteSession(apiKey, sessionId) {
  return request(apiKey, SESSIONS + '/' + sessionId, { method: 'DELETE', timeout: 5_000 })
}

export function isAppTool(slug, toolSlug) {
  return typeof slug === 'string' && TOOLKIT_SLUG.test(slug)
    && typeof toolSlug === 'string' && TOOL_SLUG.test(toolSlug)
    && !toolSlug.startsWith('COMPOSIO_') && toolSlug.startsWith(slug.toUpperCase().replaceAll('-', '_') + '_')
}

export async function findTools(apiKey, sessionId, slug, query, signal) {
  const result = await request(apiKey, SESSIONS + '/' + sessionId + '/search', {
    method: 'POST', signal,
    body: { queries: [{ use_case: query }], search_strategy: 'tool_search' },
  })
  if (!result?.success) throw new ComposioError('La ricerca degli strumenti Composio non è riuscita.', 502)
  return Object.values(result.tool_schemas ?? {}).filter(tool => isAppTool(slug, tool?.tool_slug))
    .slice(0, 12).map(tool => ({
      slug: tool.tool_slug,
      description: tool.description,
      parameters: tool.input_schema,
      complete: tool.hasFullSchema !== false && !!tool.input_schema,
    }))
}

export async function getSchema(apiKey, sessionId, toolSlug, signal) {
  const result = await request(apiKey, SESSIONS + '/' + sessionId + '/execute_meta', {
    method: 'POST', signal,
    body: { slug: 'COMPOSIO_GET_TOOL_SCHEMAS', arguments: { tool_slugs: [toolSlug] } },
  })
  if (result?.result_type !== 'completed' || result.error || !result.data) {
    throw new ComposioError('Composio non ha restituito lo schema dello strumento.', 422)
  }
  return result.data
}

export async function executeTool(apiKey, sessionId, toolSlug, args, signal) {
  const result = await request(apiKey, SESSIONS + '/' + sessionId + '/execute', {
    method: 'POST', signal, timeout: 60_000,
    body: { tool_slug: toolSlug, arguments: args },
  })
  if (result?.result_type !== 'completed' || result.error || result.data?.successful === false) {
    throw new ComposioError('L’azione non è riuscita o richiede un’autorizzazione aggiuntiva. Controlla i log in Composio.', 422)
  }
  return result.data ?? null
}

export async function stageFile(apiKey, { toolkitSlug, toolSlug, filename, mimetype, content }, signal) {
  const md5 = createHash('md5').update(content).digest('hex')
  const result = await request(apiKey, '/files/upload/request', {
    method: 'POST', signal,
    body: { toolkit_slug: toolkitSlug, tool_slug: toolSlug, filename, mimetype, md5 },
  })
  const key = result?.key
  const presignedUrl = result?.new_presigned_url || result?.newPresignedUrl
  if (typeof key !== 'string' || !key || typeof presignedUrl !== 'string' || !presignedUrl) {
    throw new ComposioError('Composio non ha restituito un URL di upload valido.', 502)
  }
  let putResponse
  try {
    putResponse = await fetch(presignedUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimetype },
      body: content,
      signal,
    })
  } catch {
    signal?.throwIfAborted()
    throw new ComposioError('Upload del file a Composio non riuscito.', 502)
  }
  if (putResponse.status !== 200) {
    await putResponse.body?.cancel().catch(() => {})
    throw new ComposioError('Upload del file a Composio non riuscito.', 502)
  }
  await putResponse.body?.cancel().catch(() => {})
  return { name: filename, mimetype, s3key: key }
}
