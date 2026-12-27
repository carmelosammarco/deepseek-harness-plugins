import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const host = '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/'
registerHooks({ resolve(specifier, context, next) {
  if (!specifier.startsWith('@deepseek-ai/')) return next(specifier, context)
  return next(specifier, { ...context, parentURL: pathToFileURL(host + 'package.json').href })
} })

assert.ok(process.env.DSH_HOME, 'Use a separate DSH_HOME for this test')
const { Context } = await import('@deepseek-ai/cordis')
const { LocalSubprocessRuntime } = await import('@deepseek-ai/dsh-subprocess-local')
const { CodexChatAdapter, MODE, resolveChatSelection, validateChatSelection } = await import('../lib/chat-mode.js')
const ctx = new Context()
ctx.logger = { warn: console.warn, debug() {}, info() {}, error: console.error }
ctx.subprocess = new LocalSubprocessRuntime(ctx)
const agent = { id: randomUUID(), ctx: {}, session: { header: { cwd: process.cwd() } } }
ctx.agentPresets = { composedPreset: () => MODE }
ctx.agents = { currentInitiator: () => agent }
const approvals = []
let allowed = false
ctx.approval = {
  overrideOf: () => 'ask',
  async request(request) {
    approvals.push(request)
    return allowed ? 'allowed-once' : 'rejected'
  },
}
const inputs = new WeakMap()
const executablePath = fileURLToPath(new URL('fake-codex.mjs', import.meta.url))
const adapter = new CodexChatAdapter(ctx, { executablePath, env: {}, disposeGraceMs: 500 }, inputs)
async function run(prompt, controller = new AbortController()) {
  inputs.set(agent, [{ content: [{ type: 'text', text: prompt }] }])
  let text
  for await (const chunk of adapter.stream({
    model: 'codex-cli-default', sessionId: agent.id,
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]),
  })) {
    if (chunk.type === 'text-delta' && prompt === 'interrupt') controller.abort(new Error('user stop'))
    if (chunk.type === 'block-end') text = chunk.block.text
  }
  return text
}
try {
  assert.equal(await run('deny'), 'decline')
  assert.match(approvals[0].reason, /echo demo/)
  assert.equal(approvals[0].agent, agent)
  allowed = true
  assert.equal(await run('allow'), 'accept')
  assert.equal(await run('foreign'), 'decline')
  assert.equal(approvals.length, 2, 'Foreign thread must not create an approval')
  await assert.rejects(run('interrupt'), /user stop/)
  assert.equal(await run('allow again'), 'accept', 'A stopped turn releases its session')
  const fixture = join(process.env.DSH_HOME, 'catalog-' + randomUUID() + '.json')
  const dynamic = new CodexChatAdapter(ctx, {
    executablePath, env:{CODEX_TEST_CATALOG:fixture}, disposeGraceMs:500,
  }, inputs)
  const record = (model, effort) => ({
    model, displayName:model, isDefault:true, defaultReasoningEffort:effort,
    supportedReasoningEfforts:[{reasoningEffort:effort}],
  })
  await writeFile(fixture, JSON.stringify({ config:{model:'old-model'}, models:[record('old-model','low')] }))
  const oldCatalog = await dynamic.catalog(process.cwd(), true)
  const saved = resolveChatSelection(oldCatalog)
  assert.equal(saved.model, 'old-model')
  await writeFile(fixture, JSON.stringify({ config:{model:'new-model'}, models:[record('new-model','high')] }))
  const newCatalog = await dynamic.catalog(process.cwd(), true)
  assert.deepEqual((await dynamic.listModels()).map(entry=>entry.id), ['new-model'])
  assert.equal(resolveChatSelection(newCatalog).reasoningEffort, 'high')
  assert.equal(resolveChatSelection(newCatalog, saved).model, 'old-model')
  assert.throws(() => validateChatSelection(newCatalog, saved), /non è più nel catalogo/)
  assert.throws(() => validateChatSelection(newCatalog, {...saved,model:'new-model'}), /non offre più/)
  console.log('Catalog replacement and retained selections passed.')
  console.log('Approval allow/deny, foreign-thread isolation, interruption and next-turn recovery passed.')
} finally {
  await ctx.fiber.dispose()
}

// Exercise the same endpoints used by the plugin page without running an inference.
const { apply } = await import('../lib/index.js')
const panelContext = new Context()
panelContext.logger = { warn: console.warn, debug() {}, info() {}, error: console.error }
let route
let provider
const cleanup = []
const scope = {
  subprocess: new LocalSubprocessRuntime(panelContext),
  subagents: { registerProvider(value) { provider = value } },
  connection: { fetch: { register(value) { route = value; return () => {} } } },
  inject(keys, setup) { if (keys.includes('connection')) setup(this) },
  effect(setup) { cleanup.push(setup()) },
}
const catalogFile = join(process.env.DSH_HOME, 'panel-models.json')
const sample = model => ({ model, displayName: model, isDefault: true })
async function panel(action) {
  const request = new Request('http://localhost/api/codex-personale/catalog', action && {
    method: 'POST', headers: { 'x-codex-panel': '1' }, body: JSON.stringify(action),
  })
  const response = await route.fetch(request)
  assert.equal(response.status, 200)
  return response.json()
}
try {
  await writeFile(catalogFile, JSON.stringify({ models: [sample('first'), { model: 'private', hidden: true }] }))
  apply(scope, { executablePath, env: { CODEX_TEST_CATALOG: catalogFile }, disposeGraceMs: 500 })
  const first = await panel()
  assert.equal(first.active.path, executablePath)
  assert.equal(first.active.version, '0.172.0')
  assert.equal(first.account, 'ChatGPT')
  assert.equal(first.models[1].hidden, true)
  assert.equal((await panel({ automatic: false })).automatic, false)
  await writeFile(catalogFile, JSON.stringify({ models: [sample('second')] }))
  assert.equal((await panel({ picker: true })).models[0].id, 'first')
  assert.equal((await panel({})).models[0].fresh, true)
  await writeFile(catalogFile, JSON.stringify({ models: [] }))
  const fallback = await panel({})
  assert.ok(fallback.problem)
  assert.equal(fallback.models[0].id, 'second')
  const run = await provider.start({
    cwd: process.cwd(), prompt: [{ type: 'text', text: 'codex-integration-ok' }],
    signal: AbortSignal.timeout(7000),
  })
  const result = await run.result
  assert.equal(result.stopReason, 'completed')
  assert.equal(result.output[0].text, 'OK')
  await run.dispose?.()
  console.log('CLI selection, hidden models, refresh, fallback and delegation passed.')
} finally {
  for (const stop of cleanup) stop?.()
  await panelContext.fiber.dispose()
}
