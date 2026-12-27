import { JsonRpcLineTransport } from '@deepseek-ai/dsh-sdk-protocol'
import { codexAppServerArgv } from './executable'

export async function withCodex(ctx, config, cwd, signal, work, onRequest?) {
  await config.runtime?.ready
  signal.throwIfAborted()
  const child = ctx.subprocess.spawn({
    argv: codexAppServerArgv(config.runtime?.path ?? config.executablePath), cwd,
    env: config.env, graceMs: config.disposeGraceMs,
    stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
  })
  child.stderr?.on('error', () => {})
  child.stderr?.resume()
  const wire = new JsonRpcLineTransport(child.stdout, child.stdin)
  const failed = Promise.withResolvers<never>()
  void failed.promise.catch(() => {})
  const processFailed = () => failed.reject(new Error('Codex App Server chiuso prima di completare la richiesta.'))
  void child.done.then(processFailed, processFailed)
  child.stdout.on('error', processFailed)
  child.stdin.on('error', processFailed)
  wire.onRequest((method, params) => onRequest
    ? onRequest(method, params)
    : Promise.reject(new Error('Richiesta Codex inattesa durante la lettura delle impostazioni.')))
  wire.start()
  const rpc = (method, params = {}, requestSignal = signal) => Promise.race([
    wire.request(method, params, requestSignal), failed.promise,
  ])
  try {
    await rpc('initialize', {
      clientInfo: { name: 'dsh-personal-codex', title: 'Codex CLI personale', version: '1.0.1' },
      capabilities: { experimentalApi: false },
    })
    wire.notify('initialized')
    await wire.flush()
    return await work(wire, rpc, failed.promise)
  } finally {
    wire.close()
    child.stdin.end()
    child.terminate()
    await child.waitForExit()
  }
}

export async function readCatalog(rpc, cwd, includeHidden = false) {
  const { config } = await rpc('config/read', { cwd })
  const models = []
  const hidden = []
  const seen = new Set()
  let cursor
  do {
    const page = await rpc('model/list', { limit: 100, includeHidden, ...(cursor ? { cursor } : {}) })
    if (includeHidden) hidden.push(...page.data.filter(model => model.hidden))
    models.push(...page.data.filter(model => !model.hidden))
    cursor = page.nextCursor
    if (seen.has(cursor)) throw new Error('Codex ha ripetuto una pagina del catalogo.')
    seen.add(cursor)
  } while (cursor)
  return {
    config: { model: config.model, model_reasoning_effort: config.model_reasoning_effort },
    models, hidden,
  }
}
