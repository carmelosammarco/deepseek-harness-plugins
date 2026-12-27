import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { codexAppServerArgv, resolveCodexExecutable } from './executable'
import { withCodex, readCatalog } from './chat-wire'

async function versionOf(ctx, path) {
  const child = ctx.subprocess.spawn({
    argv: [path, '--version'], cwd: process.cwd(), env: {}, graceMs: 500,
    stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' },
  })
  const timer = setTimeout(() => child.terminate(), 3500)
  try {
    let output = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => { if (output.length < 8192) output += chunk })
    child.stdout.on('error', () => {})
    await child.done
    return output.match(stableVersion)?.[1] ?? ''
  } finally { clearTimeout(timer) }
}

const root = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'codex-cli-personale')
const settings = join(root, 'preferences.json')
const history = join(root, 'model-ids.json')
const desktop = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
const stableVersion = /codex(?:-cli)?\s+(\d+\.\d+\.\d+)\b/i
const idFor = path => createHash('sha256').update(path).digest('hex').slice(0, 20)

async function discover(ctx, configured) {
  const paths = new Map<string,string>()
  const add = (path, label) => {
    try {
      const file = codexAppServerArgv(path)[0]
      if (!paths.has(file)) paths.set(file, label)
    } catch { /* Optional installation. */ }
  }
  if (process.platform === 'darwin') add(desktop, 'ChatGPT Desktop')
  add(join(homedir(), '.local', 'bin', process.platform === 'win32' ? 'codex.exe' : 'codex'), 'Codex locale')
  if (process.platform !== 'win32') {
    add('/opt/homebrew/bin/codex', 'Homebrew')
    add('/usr/local/bin/codex', 'Sistema')
  }
  if (configured) add(configured, 'Profilo Harness')
  if (!paths.size && !configured) {
    try { add(resolveCodexExecutable(), 'PATH') } catch { /* Show setup guidance in the panel. */ }
  }
  const options = await Promise.all([...paths].map(async ([path, label]) => {
    let version = ''
    try {
      version = await versionOf(ctx, path)
    } catch { /* Custom wrappers may support only app-server. */ }
    return { id: idFor(path), label, version, path }
  }))
  return options.sort((a,b) => b.version.localeCompare(a.version, 'en', { numeric: true }))
}

export function createRuntime(ctx, config) {
  let host = 'Versione sconosciuta'
  let options = []
  let active
  let prefs = { selection: 'auto', automatic: true }
  let last
  let problem = ''
  let account = 'Da verificare'
  let previousIds
  let newIds = new Set()
  let updated = 0
  let queue = Promise.resolve()
  let disposed = false
  let notify = () => {}
  const configured = config.executablePath
  const runtime = {
    get path() {
      if (!active) throw new Error(problem || 'Codex CLI non disponibile. Apri Plugin → Codex CLI.')
      return active.path
    },
    get last() { return last },
    get ready() { return startup },
    onChange(callback) { notify = callback },
    refresh(action = {}) {
      const task = queue.then(() => update(action))
      queue = task.catch(() => {})
      return task
    },
  }

  async function save(next, destination = settings) {
    await mkdir(root, { recursive: true, mode: 0o700 })
    const tmp = destination + '.' + randomUUID()
    try {
      await writeFile(tmp, JSON.stringify(next), { mode: 0o600 })
      await rename(tmp, destination)
    } finally { await rm(tmp, { force: true }) }
  }

  async function update(action) {
    if (disposed || (action.picker && (!prefs.automatic || Date.now() - updated < 30000))) return
    const next = { ...prefs }
    if (typeof action.automatic === 'boolean') next.automatic = action.automatic
    if (typeof action.selection === 'string') next.selection = action.selection
    if (typeof action.automatic === 'boolean' && action.selection === undefined) {
      await save(next)
      prefs = next
      if (!next.automatic) return
    }
    options = await discover(ctx, configured)
    if (disposed) return
    const candidates = options.filter(item => next.selection === 'auto' || item.id === next.selection)
    for (const candidate of candidates) {
      let result
      try {
        result = await withCodex(ctx, { ...config, executablePath: candidate.path }, process.cwd(),
          AbortSignal.timeout(12000), async (_wire, rpc) => {
            const catalog = await readCatalog(rpc, process.cwd(), true)
            if (!catalog.models.length) throw new Error('Empty catalog')
            let status = 'Da verificare'
            try {
              const data = await rpc('account/read', { refreshToken: false }, AbortSignal.timeout(3000))
              if (data.account?.type === 'chatgpt') status = 'ChatGPT'
              else if (data.account?.type === 'apiKey') status = 'Chiave API'
              else if (data.account === null) status = 'Accesso richiesto'
            } catch { /* Older servers may not expose account/read. */ }
            return { catalog, status }
          })
      } catch { continue }
      if (disposed) return
      if (JSON.stringify(next) !== JSON.stringify(prefs)) await save(next)
      prefs = next
      const previous = last?.models.map(m => m.model) ?? previousIds
      const changed = active?.path !== candidate.path || active?.version !== candidate.version ||
        JSON.stringify(last?.models) !== JSON.stringify(result.catalog.models) ||
        last?.config.model !== result.catalog.config.model ||
        last?.config.model_reasoning_effort !== result.catalog.config.model_reasoning_effort
      if (changed) {
        const ids = result.catalog.models.map(m => m.model)
        newIds = new Set(ids.filter(id => previous && !previous.includes(id)))
        if (JSON.stringify(ids) !== JSON.stringify(previous)) await save(ids, history).catch(() => {})
        if (disposed) return
      }
      active = candidate
      last = result.catalog
      account = result.status
      updated = Date.now()
      problem = candidate !== candidates[0] ? 'La CLI più recente non risponde. È in uso la successiva disponibile.' : ''
      if (changed) notify()
      return
    }
    problem = candidates.length ? 'Catalogo non raggiungibile. Verifica la CLI e riprova.' :
      'CLI non trovata. Seleziona Automatica o verifica il percorso configurato.'
    if (action.selection !== undefined) throw new Error(problem)
    account = 'Da verificare'
  }

  async function initialize() {
    try {
      host = (await import('@deepseek-ai/dsh-llm/package.json', { with: { type: 'json' } })).default.version
    } catch { /* Optional diagnostic metadata. */ }
    try {
      const ids = JSON.parse(await readFile(history, 'utf8'))
      if (Array.isArray(ids)) previousIds = ids
    } catch { /* First use. */ }
    try {
      const saved = JSON.parse(await readFile(settings, 'utf8'))
      if (typeof saved.selection === 'string') prefs.selection = saved.selection
      prefs.automatic = saved.automatic !== false
    } catch {
      // Preserve custom wrappers. Legacy ~/.local/bin/codex participates in automatic selection.
      if (configured) {
        try {
          const file = codexAppServerArgv(configured)[0]
          if (![desktop, join(homedir(), '.local/bin/codex'), '/usr/local/bin/codex', '/opt/homebrew/bin/codex'].includes(file)) {
            prefs.selection = idFor(file)
          }
        } catch { /* Recover with discovery when an old path has disappeared. */ }
      }
    }
    await update({})
  }
  const startup = initialize().catch(() => { problem = 'Impossibile inizializzare Codex.' })
  queue = startup
  function view() {
    const models = [...(last?.models ?? []), ...(last?.hidden ?? [])]
    return {
      ...prefs, host, active, options, updated, problem, account,
      models: models.map(m => ({
        id: m.model, name: m.displayName || m.model, hidden: !!m.hidden,
        fresh: newIds.has(m.model), default: last.config.model ? last.config.model === m.model : !!m.isDefault,
        efforts: (m.supportedReasoningEfforts ?? []).map(e => e.reasoningEffort),
      })),
    }
  }
  ctx.effect?.(() => {
    const timer = setInterval(() => {
      if (prefs.automatic && Date.now() - updated >= 285000) void runtime.refresh().catch(() => {})
    }, 300000)
    timer.unref?.()
    return () => { disposed = true; clearInterval(timer) }
  })
  ctx.inject?.(['connection'], scope => {
    if (!scope.connection?.fetch?.register) return
    scope.effect(() => scope.connection.fetch.register({
      path: '/api/codex-personale/catalog', methods: ['GET','POST'], requestBody: 'buffered',
      async fetch(request) {
        const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
        await startup
        if (request.method === 'POST') {
          if (request.headers.get('x-codex-panel') !== '1' || ['cross-site','same-site'].includes(request.headers.get('sec-fetch-site'))) return json({}, 403)
          const action = await request.json().catch(() => null)
          if (!action || (action.selection !== undefined && action.selection !== 'auto' &&
            !options.some(o => o.id === action.selection))) return json({}, 400)
          try {
            await runtime.refresh(action)
          } catch { return json({ error: 'Modifica non applicata. Controlla la CLI e riprova.' }, 409) }
        }
        return json(view())
      },
    }))
  })
  return runtime
}
