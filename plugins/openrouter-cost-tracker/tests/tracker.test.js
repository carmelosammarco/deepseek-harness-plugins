import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWallet } from '../wallet.js'
import { apply } from '../index.js'
import { exportCsv, dailyReport } from '../analytics.js'

test('balance, failed replacement, separate inference budget and removal', async () => {
  let saved
  const credentials = {
    readRecord: async () => saved,
    modifyRecord: async (_, change) => { saved = await change() },
    deleteRecord: async () => { saved = undefined },
  }
  let offline = false
  const wallet = createWallet({ credentials }, new AbortController().signal, async (url, opts) => {
    assert.equal(opts.redirect, 'error')
    if (url.endsWith('/key')) {
      assert.equal(opts.headers.authorization, 'Bearer inference-test')
      return Response.json({ data: { limit: 20, limit_remaining: 3 } })
    }
    assert.equal(url, 'https://openrouter.ai/api/v1/credits')
    if (offline || opts.headers.authorization !== 'Bearer test-management') return new Response(null, { status: 403 })
    return Response.json({ data: { total_credits: 75.1, total_usage: 60.3 } })
  })
  const connected = await wallet.run({ action: 'connect', key: 'test-management' })
  assert.equal(connected.balance.remaining, 14.8)
  assert.ok(!JSON.stringify(connected).includes('test-management'))
  assert.ok((await wallet.run({ action: 'connect', key: 'invalid-test' })).error)
  assert.equal(saved.payload.apiKey, 'test-management')
  await wallet.observe('Bearer inference-test')
  assert.equal(wallet.budget.remaining, 3)
  offline = true
  const stale = await wallet.run({ action: 'refresh' })
  assert.ok(stale.error)
  assert.equal(stale.balance.remaining, 14.8)
  assert.equal((await wallet.run({ action: 'remove' })).connected, false)
  assert.equal(saved, undefined)
  assert.equal((await wallet.run({ action: 'status' })).balance, null)
})

test('old ledger, provider isolation, streaming, free calls, settings, complete CSV and project cleanup', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'openrouter-fixture-'))
  const dataFile = join(temp, 'history.json')
  const original = globalThis.fetch
  const hooks = {}
  const cleanup = []
  t.after(async () => {
    for (const stop of cleanup) stop?.()
    globalThis.fetch = original
    await rm(temp, { recursive: true, force: true })
  })
  const ts = new Date().toISOString()
  const records = Array.from({ length: 32 }, () => ({ provider: 'openrouter', folder: '/old', ts, cost: 0.1, model: 'test' }))
  records.push({ provider: 'other', folder: '/old', ts, cost: 42, model: 'test' })
  await writeFile(dataFile, JSON.stringify({ version: 1, ledger: records, catalogUpdatedAt: ts }))
  globalThis.fetch = async (url, init) => {
    if (url.endsWith('/key')) return Response.json({ data: { limit: null } })
    const payload = { id: init.body, model: 'test', usage: { prompt_tokens: 80, completion_tokens: 15, cost: init.body === 'free' ? 0 : 0.2 } }
    return new Response('data: ' + JSON.stringify(payload) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
  }
  let route
  const services = {
    sessions: new Map([['s', { header: { cwd: '/new' } }]]),
    workspaceRegistry: { list: () => [{ path: '/new', sessionIds: new Set(['s']) }] },
  }
  apply({
    get: name => services[name], on: (name, fn) => { hooks[name] = fn },
    effect: fn => cleanup.push(fn()), connection: { fetch: { register: r => { route = r } } },
  }, { dataFile })
  for (const [host, body] of [['openrouter.ai','paid'],['openrouter.ai','free'],['other.example','other'],['openrouter.ai','paid']]) {
    const source = hooks['llm/stream']({ sessionId: 's', model: 'test' }, async function* () {
      const result = await fetch('https://' + host + '/api/v1/chat/completions',
        { body, method: 'POST', headers: { authorization: 'Bearer test-only' } })
      yield await result.text()
    })
    for await (const text of source) assert.match(text, /DONE/)
  }
  const get = params => route.fetch(new Request('http://localhost/report' + params))
  const post = data => route.fetch(new Request('http://localhost/report', {
    method: 'POST', headers: { 'x-dsh-openrouter-history': '1' }, body: JSON.stringify(data),
  }))
  const report = await (await get('')).json()
  assert.equal(report.totals.calls, 34)
  assert.equal(report.totals.estimatedCalls, 32)
  assert.equal(report.totals.freeCalls, 1)
  assert.equal(report.totals.charged, 0.2)
  assert.equal(report.folders.find(f => f.path === '/new').inputTokens, 160)
  assert.equal((await (await get('?view=csv&folder=/old')).text()).trim().split('\n').length, 33)
  const filter = async paths => (await post({ action: 'filter', paths })).json()
  const single = await filter(['/new'])
  assert.equal(single.folders.length, 2)
  assert.equal(single.selection.totals.calls, 2)
  assert.equal(single.selection.totals.inputTokens, 160)
  assert.equal(single.selection.daily.days.at(-1).charged, 0.2)
  assert.equal(single.selection.daily.days.at(-1).estimated, 0)
  const combined = await filter(['/old', '/new', '/new'])
  assert.deepEqual(combined.selection.totals, report.totals)
  assert.deepEqual(combined.selection.daily, report.daily)
  assert.equal((await filter(['/missing'])).selection.totals.calls, 0)
  assert.equal((await filter([])).selection, null)
  assert.equal((await post({ action: 'preferences', threshold: 10, minutes: 0 })).status, 200)
  assert.equal((await post({ folder: '/old' })).status, 200)
  const stored = await readFile(dataFile, 'utf8')
  assert.ok(!stored.includes('test-only'))
  assert.equal(JSON.parse(stored).ledger.length, 3)
  assert.equal(JSON.parse(stored).preferences.minutes, 0)
})

test('CSV escapes formulas, daily totals separate estimates and unknown amounts', () => {
  const ts = new Date().toISOString()
  const rows = [{ ts, model: '=formula', charged: 0 }, { ts, estimated: 0.45 }, { ts }]
  assert.match(exportCsv(rows), /'=formula/)
  assert.match(exportCsv(rows), /Free/)
  const today = dailyReport(rows).days.at(-1)
  assert.equal(today.charged, 0)
  assert.equal(today.estimated, 0.45)
  assert.equal(today.missing, 1)
})
