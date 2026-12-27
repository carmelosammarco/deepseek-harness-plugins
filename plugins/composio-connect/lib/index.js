import {
  ComposioError, TOOLKIT_SLUG, listAccounts, createSession, deleteSession,
  findTools, getSchema, executeTool, stageFile, isAppTool,
} from './composio.js'

export const name = 'composio-platform'
export const inject = ['connection', 'credentials', 'tools']

const ROUTE = '/api/composio-platform/settings'
const STORE_KEY = 'composio-platform/connection'
const WRITE_HEADER = 'x-dsh-composio-platform'
const checks = {
  dropbox: { tool: 'DROPBOX_GET_ABOUT_ME', params: {} },
  github: { tool: 'GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER', params: { per_page: 1 } },
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

function schema(properties, required) {
  return { type: 'object', properties, required, additionalProperties: false }
}

function readConnection(record) {
  const value = record?.kind === 'grant' ? record.payload : undefined
  if (value?.version !== 1 || typeof value.apiKey !== 'string' || typeof value.userId !== 'string') return null
  return { ...value, enabled: value.enabled ?? {} }
}

export function apply(ctx) {
  let connection = null
  let accounts = []
  let refreshedAt = null
  let warning = ''
  let queue = Promise.resolve()
  let stopped = false
  const sessions = new Map()

  function selectedAccount(slug) {
    return connection && accounts.find(account => account.slug === slug && account.status === 'ACTIVE'
      && account.id === connection.enabled[slug])
  }

  function retire(slug) {
    const session = sessions.get(slug)
    if (!session) return
    sessions.delete(slug)
    session.controller.abort(new ComposioError('L’accesso a questa app è cambiato.', 409))
    void session.id.then(id => deleteSession(session.apiKey, id)).catch(() => {})
  }

  function applyAccounts(result) {
    accounts = result
    refreshedAt = new Date().toISOString()
    warning = ''
    for (const [slug, session] of sessions) {
      if (selectedAccount(slug)?.id !== session.accountId) retire(slug)
    }
  }

  function sessionFor(account) {
    let session = sessions.get(account.slug)
    if (!session) {
      session = {
        apiKey: connection.apiKey,
        accountId: account.id,
        controller: new AbortController(),
        id: createSession(connection, account.slug, account.id),
      }
      sessions.set(account.slug, session)
      void session.id.catch(() => {
        if (sessions.get(account.slug) === session) sessions.delete(account.slug)
      })
    }
    return session
  }

  async function withSession(slug, signal, operation) {
    await ready
    const account = selectedAccount(slug)
    if (!account || stopped) throw new ComposioError('Attiva prima questa app in Impostazioni → Composio.', 403)
    const session = sessionFor(account)
    const scope = signal ? AbortSignal.any([signal, session.controller.signal]) : session.controller.signal
    try {
      const sessionId = await session.id
      scope.throwIfAborted()
      const result = await operation(session.apiKey, sessionId, scope)
      scope.throwIfAborted()
      return result
    } catch (error) {
      if ((error?.status === 404 || error?.status === 410) && sessions.get(slug) === session) retire(slug)
      throw error
    }
  }

  function view() {
    const grouped = Map.groupBy(accounts, account => account.slug)
    const apps = [...grouped].sort(([a], [b]) => a.localeCompare(b)).map(([slug, entries]) => ({
      slug, accounts: entries, enabledId: selectedAccount(slug)?.id ?? null,
      canTest: Object.hasOwn(checks, slug),
    }))
    return { connected: !!connection, userId: connection?.userId ?? '', refreshedAt, warning, apps }
  }

  async function store(next) {
    if (next) await ctx.credentials.modifyRecord(STORE_KEY, async () => ({ kind: 'grant', payload: next }))
    else await ctx.credentials.deleteRecord(STORE_KEY)
  }

  async function change(body) {
    switch (body?.action) {
      case 'connect': {
        const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
        const userId = typeof body.userId === 'string' ? body.userId.trim() : ''
        if (!/^[\x21-\x7e]{8,512}$/.test(apiKey) || !userId || userId.length > 240) {
          throw new ComposioError('Inserisci la chiave API di progetto e lo User ID.')
        }
        const same = connection?.apiKey === apiKey && connection?.userId === userId
        const next = { version: 1, apiKey, userId, enabled: same ? connection.enabled : {} }
        const nextAccounts = await listAccounts(next)
        await store(next)
        if (!same) for (const slug of sessions.keys()) retire(slug)
        connection = next
        applyAccounts(nextAccounts)
        break
      }
      case 'refresh':
        if (connection) applyAccounts(await listAccounts(connection))
        break
      case 'disconnect':
        await store(null)
        for (const slug of sessions.keys()) retire(slug)
        connection = null
        accounts = []
        refreshedAt = null
        warning = ''
        break
      case 'set': {
        const { slug, accountId } = body
        if (!connection || typeof slug !== 'string' || !TOOLKIT_SLUG.test(slug) || !accounts.some(a => a.slug === slug)) {
          throw new ComposioError('App non disponibile.')
        }
        if (accountId !== null && !accounts.some(a => a.slug === slug && a.id === accountId && a.status === 'ACTIVE')) {
          throw new ComposioError('Scegli un account con stato Attivo.')
        }
        const enabled = { ...connection.enabled }
        if (accountId === null) delete enabled[slug]
        else enabled[slug] = accountId
        const next = { ...connection, enabled }
        await store(next)
        if (connection.enabled[slug] !== enabled[slug]) retire(slug)
        connection = next
        break
      }
      default:
        throw new ComposioError('Operazione sconosciuta.')
    }
    return view()
  }

  const ready = (async () => {
    try {
      connection = readConnection(await ctx.credentials.readRecord(STORE_KEY))
      if (connection) applyAccounts(await listAccounts(connection))
    } catch (error) {
      warning = error instanceof ComposioError ? error.message : 'Impossibile leggere la configurazione di DeepSeek Harness.'
    }
  })()

  ctx.effect(() => {
    return () => {
      stopped = true
      for (const slug of sessions.keys()) retire(slug)
    }
  }, 'composio-platform: session lifecycle')

  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      await ready
      if (request.method === 'GET') return json(view())
      if (request.headers.get(WRITE_HEADER) !== '1' || ['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site'))) {
        return json({ error: 'Richiesta non autorizzata.' }, 403)
      }
      try {
        const body = await request.json().catch(() => null)
        if (body?.action === 'test') {
          const check = Object.hasOwn(checks, body.slug) && checks[body.slug]
          if (!check) throw new ComposioError('Test non disponibile per questa app.')
          await withSession(body.slug, request.signal, (key, id, signal) =>
            executeTool(key, id, check.tool, check.params, signal))
          return json({ verified: true })
        }
        const result = queue.then(() => change(body))
        queue = result.catch(() => {})
        return json(await result)
      } catch (error) {
        const known = error instanceof ComposioError
        return json({ error: known ? error.message : 'Impossibile completare l’operazione.' }, known ? error.status : 500)
      }
    },
  }), 'composio-platform: settings endpoint')

  const toolOptions = { when: () => !stopped && accounts.some(account => !!selectedAccount(account.slug)) }
  const output = {
    schema: {},
    render(_args, value) { return [{ type: 'text', text: JSON.stringify(value) }] },
  }
  const toolkit = { type: 'string', description: 'Composio toolkit slug, e.g. github or dropbox.' }
  const toolSlug = { type: 'string', description: 'Exact action slug returned by tool discovery.' }
  const appList = () => [...new Set(accounts.map(account => account.slug).filter(selectedAccount))]

  ctx.tools.register({
    name: 'composio_find_tools',
    description: 'Find tools for apps enabled by the user in Composio Platform. Call with no arguments to list enabled apps; provide a toolkit and query to discover actions, or a toolkit and exact tool_slug to get its full argument schema.',
    parameters: schema({
      toolkit, query: { type: 'string', description: 'Describe the action to find.' }, tool_slug: toolSlug,
    }, []),
    output,
    async execute(args, exec) {
      if (!args.toolkit) return { enabled_apps: appList() }
      if (args.tool_slug) {
        if (!isAppTool(args.toolkit, args.tool_slug)) throw new ComposioError('Strumento al di fuori dell’app selezionata.')
        return withSession(args.toolkit, exec.signal, (key, id, signal) =>
          getSchema(key, id, args.tool_slug, signal))
      }
      if (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 1000) {
        throw new ComposioError('Indica quale azione vuoi cercare.')
      }
      return {
        toolkit: args.toolkit,
        tools: await withSession(args.toolkit, exec.signal, (key, id, signal) =>
          findTools(key, id, args.toolkit, args.query, signal)),
      }
    },
  }, toolOptions)

  ctx.tools.register({
    name: 'composio_run_tool',
    description: 'Run one discovered Composio app action that the user asked for. Use composio_find_tools for the exact slug and input schema first. Only the selected active account for the enabled toolkit can be used.',
    parameters: schema({ toolkit, tool_slug: toolSlug, arguments: { type: 'object' } }, ['toolkit', 'tool_slug', 'arguments']),
    timeoutMs: 90_000,
    output,
    async execute(args, exec) {
      if (!isAppTool(args.toolkit, args.tool_slug)) throw new ComposioError('Strumento al di fuori dell’app selezionata.')
      return withSession(args.toolkit, exec.signal, (key, id, signal) =>
        executeTool(key, id, args.tool_slug, args.arguments, signal))
    },
  }, toolOptions)

  ctx.tools.register({
    name: 'composio_upload_file',
    description: 'Upload a file to an app through Composio by staging its bytes and executing the app upload action. Use for actions whose input schema has a file_uploadable "content" object (for example DROPBOX_UPLOAD_FILE). Pass the raw bytes as content (UTF-8 text) or content_base64, and the destination/options in action_arguments; the staged content is injected automatically.',
    parameters: schema({
      toolkit,
      tool_slug: toolSlug,
      filename: { type: 'string', description: 'File name as stored at the destination, e.g. "una-breve-storia.md".' },
      mimetype: { type: 'string', description: 'MIME type of the file, e.g. "text/markdown", "application/pdf".' },
      content: { type: 'string', description: 'Raw UTF-8 text content of the file. Use for text files.' },
      content_base64: { type: 'string', description: 'Base64-encoded file bytes. Use instead of content for binary files.' },
      action_arguments: { type: 'object', description: 'Other arguments for the upload action, e.g. {"path": "/dir/file.md", "mode": "add", "autorename": true}. The "content" field is set automatically.' },
    }, ['toolkit', 'tool_slug', 'filename', 'mimetype', 'action_arguments']),
    timeoutMs: 90_000,
    output,
    async execute(args, exec) {
      if (!isAppTool(args.toolkit, args.tool_slug)) throw new ComposioError('Strumento al di fuori dell’app selezionata.')
      let bytes
      if (typeof args.content_base64 === 'string' && args.content_base64) {
        bytes = Buffer.from(args.content_base64, 'base64')
      } else if (typeof args.content === 'string') {
        bytes = new TextEncoder().encode(args.content)
      } else {
        throw new ComposioError('Fornisci content (testo) oppure content_base64.')
      }
      return withSession(args.toolkit, exec.signal, async (key, id, signal) => {
        const staged = await stageFile(key, {
          toolkitSlug: args.toolkit,
          toolSlug: args.tool_slug,
          filename: args.filename,
          mimetype: args.mimetype,
          content: bytes,
        }, signal)
        const actionArgs = { ...(args.action_arguments ?? {}), content: staged }
        return executeTool(key, id, args.tool_slug, actionArgs, signal)
      })
    },
  }, toolOptions)
}
