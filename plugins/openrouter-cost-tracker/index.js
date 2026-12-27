import { createWallet } from './wallet.js'
import { dailyReport, exportCsv } from './analytics.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { nonnegative, isOpenRouterBase, isOpenRouterInference, observeResponse, bearerHeader, fetchGeneration } from './openrouter.js'

const MODELS_URL = 'https://openrouter.ai/api/v1/models'
const ROUTE = '/api/openrouter-cost/report'
const STORE_VERSION = 2
const HISTORY_HEADER = 'x-dsh-openrouter-history'
const USAGE_FIELDS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']

export const inject = ['connection']

function defaultDataFile() {
  return join(process.env.DSH_PROFILE_DIR || join(homedir(), '.dsh'), 'openrouter-cost-tracker.json')
}

function price(value) {
  return (typeof value === 'string' && value.trim() !== '') ? nonnegative(Number(value)) : nonnegative(value)
}

function estimate(record, catalog) {
  const tariffs = catalog.get(record.model) ?? catalog.get(record.requestedModel)
  const { inputTokens, outputTokens } = record
  if (!tariffs || nonnegative(inputTokens) === null || nonnegative(outputTokens) === null) return null
  const prompt = price(tariffs.prompt)
  const completion = price(tariffs.completion)
  if (prompt === null || completion === null) return null
  const read = Math.min(inputTokens, record.cacheReadTokens ?? 0)
  const write = Math.min(inputTokens - read, record.cacheWriteTokens ?? 0)
  const total = (inputTokens - read - write) * prompt
    + read * (price(tariffs.cacheRead) ?? prompt) + write * (price(tariffs.cacheWrite) ?? prompt)
    + outputTokens * completion + (price(tariffs.request) ?? 0)
  return nonnegative(total)
}

function normalizedUsage(usage) {
  if (!usage) return {}
  const input = nonnegative(usage.inputTokens)
  const read = nonnegative(usage.cacheReadTokens)
  const write = nonnegative(usage.cacheWriteTokens)
  return {
    inputTokens: input === null ? null : input + (read ?? 0) + (write ?? 0),
    outputTokens: nonnegative(usage.outputTokens),
    cacheReadTokens: read,
    cacheWriteTokens: write,
    reasoningTokens: nonnegative(usage.reasoningTokens),
  }
}

function includeHistory(record) {
  return record.route === 'openrouter' || (!record.route && record.provider === 'openrouter')
}

function upgrade(record) {
  if (record.route || record.provider !== 'openrouter') return record
  return {
    ...record, ...normalizedUsage(record), route: 'openrouter', charged: null,
    estimated: nonnegative(record.cost), legacy: true, tokenSource: 'harness',
  }
}

function metrics() {
  return { calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0,
    reasoningTokens: 0, charged: 0, estimated: 0, chargedCalls: 0, estimatedCalls: 0,
    freeCalls: 0, unknownCostCalls: 0, unknownTokenCalls: 0, harnessTokenCalls: 0 }
}

function count(summary, record) {
  summary.calls += 1
  for (const field of USAGE_FIELDS) summary[field] += nonnegative(record[field]) ?? 0
  if (nonnegative(record.inputTokens) === null || nonnegative(record.outputTokens) === null) summary.unknownTokenCalls++
  if (record.tokenSource === 'harness') summary.harnessTokenCalls++
  if (nonnegative(record.charged) !== null) {
    summary.charged += record.charged
    summary.chargedCalls++
    if (record.charged === 0) summary.freeCalls++
  } else if (nonnegative(record.estimated) !== null) {
    summary.estimated += record.estimated
    summary.estimatedCalls++
  } else {
    summary.unknownCostCalls++
  }
}

function order(a, b) {
  return (b.charged + b.estimated) - (a.charged + a.estimated) || b.calls - a.calls
}

function json(data, status = 200, method = 'GET') {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  return new Response(method === 'HEAD' ? null : JSON.stringify(data), { status, headers })
}

function filterDate(parameters, key) {
  const value = parameters.get(key)
  if (!value) return null
  const time = Date.parse(value)
  if (!Number.isFinite(time)) throw new TypeError('Invalid date')
  return time
}

function paginate(value) {
  const page = Number(value)
  return Number.isSafeInteger(page) && page >= 1 ? page : 1
}

export function apply(ctx, config = {}) {
  const refreshMs = (Number(config.refreshHours) > 0 ? Number(config.refreshHours) : 12) * 3_600_000
  const dataFile = typeof config.dataFile === 'string' && config.dataFile.trim() ? config.dataFile : defaultDataFile()
  const scope = new AsyncLocalStorage()
  const lifetime = new AbortController()
  const wallet = createWallet(ctx, lifetime.signal, globalThis.fetch)
  const diagnostics = { streams: 0, direct: 0, missed: 0, lastSeen: null }
  let installedFetch
  let preferences = { threshold: 5, minutes: 5 }
  let ledger = []
  let catalog = new Map()
  let catalogUpdatedAt = null
  let catalogError = false
  let storageError = false
  let writable = true
  let timer
  let refreshing
  let lastCatalogAttempt = 0

  try {
    const data = JSON.parse(readFileSync(dataFile, 'utf8'))
    if (![1, STORE_VERSION].includes(data.version) || !Array.isArray(data.ledger)) throw new Error('Unsupported ledger')
    if (Number.isFinite(data.preferences?.threshold) && data.preferences.threshold >= 0 &&
        [0, 1, 5, 15, 30, 60].includes(data.preferences.minutes)) {
      preferences = { threshold: data.preferences.threshold, minutes: data.preferences.minutes }
    }
    ledger = data.ledger.filter(record => record && typeof record === 'object').map(upgrade)
    catalogUpdatedAt = data.catalogUpdatedAt ?? null
    catalog = new Map(Object.entries(data.catalog ?? {}))
  } catch (error) {
    if (error.code !== 'ENOENT') {
      writable = false
      storageError = true
    }
  }

  function persist(records = ledger) {
    if (!writable) return false
    const temporary = dataFile + '.' + randomUUID() + '.tmp'
    try {
      mkdirSync(dirname(dataFile), { recursive: true })
      writeFileSync(temporary, JSON.stringify({
        version: STORE_VERSION, preferences, catalogUpdatedAt, catalog: Object.fromEntries(catalog), ledger: records,
      }), { mode: 0o600 })
      renameSync(temporary, dataFile)
      storageError = false
      return true
    } catch {
      try { unlinkSync(temporary) } catch { /* no temporary file left */ }
      storageError = true
      return false
    }
  }

  function scheduleWrite() {
    if (timer || !writable) return
    timer = setTimeout(() => {
      timer = undefined
      persist()
    }, 750)
    timer.unref?.()
  }

  async function refreshCatalog() {
    if (refreshing) return refreshing
    if (lifetime.signal.aborted || Date.now() - lastCatalogAttempt < 60_000) return
    lastCatalogAttempt = Date.now()
    refreshing = (async () => {
      try {
        const response = await fetch(MODELS_URL, {
          redirect: 'error', signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]),
        })
        if (!response.ok) throw new Error('Catalog request failed')
        const { data } = await response.json()
        if (!Array.isArray(data) || data.length === 0) throw new Error('Invalid catalog')
        catalog = new Map(data.filter(model => typeof model?.id === 'string').map(({ id, pricing = {} }) =>
          [id, {
            prompt: price(pricing?.prompt), completion: price(pricing?.completion), request: price(pricing?.request),
            cacheRead: price(pricing?.input_cache_read), cacheWrite: price(pricing?.input_cache_write),
          }],
        ))
        catalogUpdatedAt = new Date().toISOString()
        catalogError = false
        for (const record of ledger) {
          if (record.route === 'openrouter' && !record.legacy && record.charged === null && record.estimated === null) {
            record.estimated = estimate(record, catalog)
          }
        }
        scheduleWrite()
      } catch {
        if (!lifetime.signal.aborted) catalogError = true
      } finally {
        refreshing = undefined
      }
    })()
    return refreshing
  }

  function resolveFolder(sessionId) {
    if (!sessionId) return ''
    let cwd = ''
    try {
      const session = (ctx.get ? ctx.get('sessions') : ctx.sessions)?.get?.(sessionId)
      if (!session) return ''
      cwd = session.header?.cwd || ''
      cwd = (ctx.get ? ctx.get('workingDirectory') : ctx.workingDirectory)?.get?.(session) || cwd
      const workspaces = ctx.get?.('workspaceRegistry')?.list() ?? []
      const linked = workspaces.find(workspace => workspace.sessionIds?.includes?.(sessionId) || workspace.sessionIds?.has?.(sessionId))
      if (linked) return linked.path
      if (!cwd) return ''
      const parents = workspaces.filter(workspace => {
        const path = relative(workspace.path, cwd)
        return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path)
      })
      return parents.reduce((best, workspace) => workspace.path.length > best.length ? workspace.path : best, '') || cwd
    } catch { /* fallback directory below */ }
    return cwd
  }

  async function reconcile(record, authorization, transport) {
    if (!record.generationId || !authorization) return
    const signal = lifetime.signal
    for (const wait of [0, 2000, 8000, 30000, 90000]) {
      try {
        if (wait) await delay(wait, undefined, { signal, ref: false })
        if (signal.aborted || !ledger.includes(record)) return
        const update = await fetchGeneration(transport, record.generationId, authorization, signal)
        if (signal.aborted || !ledger.includes(record)) return
        let changed = false
        if (nonnegative(update.charged) !== null && record.charged === null) {
          record.charged = update.charged
          record.estimated = null
          record.chargeSource = 'generation'
          changed = true
        }
        for (const field of USAGE_FIELDS) {
          if ((record[field] == null || record.tokenSource === 'harness') && nonnegative(update[field]) !== null) {
            record[field] = update[field]
            changed = true
          }
        }
        if (nonnegative(update.inputTokens) !== null && nonnegative(update.outputTokens) !== null) {
          record.tokenSource = 'openrouter'
        }
        if (changed) {
          if (record.charged === null) record.estimated = estimate(record, catalog)
          scheduleWrite()
        }
        if (!update.retry) return
      } catch {
        if (signal.aborted) return
      }
    }
  }

  function recordCall(state, raw, authorization, transport) {
    if (lifetime.signal.aborted) return
    if (raw.generationId && ledger.some(record => record.generationId === raw.generationId)) {
      state.accounted = true
      return
    }
    const record = {
      id: randomUUID(), generationId: raw.generationId ?? null, ts: raw.ts ?? state.ts,
      route: 'openrouter', provider: state.provider, folder: state.folder,
      requestedModel: state.model, model: raw.model || state.model,
      charged: nonnegative(raw.charged), estimated: null,
      chargeSource: raw.charged == null ? null : 'response',
      tokenSource: raw.tokenSource ?? 'openrouter',
    }
    for (const key of USAGE_FIELDS) record[key] = nonnegative(raw[key])
    if (record.charged === null) record.estimated = estimate(record, catalog)
    diagnostics.lastSeen = record.ts
    ledger.push(record)
    state.records.push(record)
    state.accounted = true
    scheduleWrite()
    if (record.charged === null || record.inputTokens === null || record.outputTokens === null) {
      void reconcile(record, authorization, transport)
    }
  }

  ctx.on('llm-pi-ai/request-headers', (request, _headers, next) => {
    const state = scope.getStore()
    if (state && isOpenRouterBase(request.baseURL)) state.openRouter = true
    return next()
  }, true)

  ctx.on('llm/stream', (options, next) => {
    if (lifetime.signal.aborted) return next()
    diagnostics.streams++
    const state = {
      provider: String(options.provider ?? ''), model: String(options.model ?? ''), records: [],
      openRouter: false, accounted: false, folder: resolveFolder(options.sessionId), ts: new Date().toISOString(),
    }
    const source = scope.run(state, next)
    if (!source || typeof source[Symbol.asyncIterator] !== 'function') return source
    const iterator = scope.run(state, () => source[Symbol.asyncIterator]())
    return (async function* () {
      let usage
      let exhausted = false
      try {
        while (true) {
          const result = await scope.run(state, () => iterator.next())
          if (result.done) { exhausted = true; break }
          if (result.value?.type === 'usage') usage = result.value.usage
          yield result.value
        }
      } finally {
        try {
          if (!exhausted && iterator.return) await scope.run(state, () => iterator.return())
        } finally {
          if (state.openRouter && !state.accounted && !lifetime.signal.aborted) diagnostics.missed++
          if (state.openRouter && usage && !lifetime.signal.aborted) {
            const reported = normalizedUsage(usage)
            if (!state.accounted && (reported.inputTokens > 0 || reported.outputTokens > 0)) {
              recordCall(state, { ...reported, tokenSource: 'harness' })
            } else if (state.records.length === 1) {
              const record = state.records[0]
              const missing = (record.inputTokens === null && reported.inputTokens !== null)
                || (record.outputTokens === null && reported.outputTokens !== null)
              if (missing && ledger.includes(record)) {
                for (const field of USAGE_FIELDS) record[field] ??= reported[field]
                record.tokenSource = 'harness'
                if (record.charged === null) record.estimated = estimate(record, catalog)
                scheduleWrite()
              }
            }
          }
        }
      }
    })()
  }, true)

  ctx.effect(() => {
    const transport = globalThis.fetch
    async function observedFetch(input, init) {
      const state = scope.getStore()
      if (!state || lifetime.signal.aborted || !isOpenRouterInference(input, init)) return transport(input, init)
      const ts = new Date().toISOString()
      const response = await transport(input, init)
      if (response.url && !isOpenRouterInference(response.url, { method: 'POST' })) return response
      state.openRouter = true
      diagnostics.direct++
      const authorization = bearerHeader(input, init)
      return observeResponse(response, raw => {
        recordCall(state, { ...raw, ts }, authorization, transport)
        void wallet.observe(authorization)
      })
    }
    try {
      globalThis.fetch = observedFetch
      installedFetch = observedFetch
    } catch { /* Report degraded observation and retain the Harness usage fallback. */ }
    return () => {
      lifetime.abort()
      if (globalThis.fetch === observedFetch) globalThis.fetch = transport
      if (timer) { clearTimeout(timer); persist() }
    }
  }, 'openrouter-cost-tracker: usage observation')

  function matching(parameters) {
    const from = filterDate(parameters, 'from')
    const until = filterDate(parameters, 'until')
    const folder = parameters.get('folder')
    return ledger.filter(record => {
      if (!includeHistory(record) || (folder !== null && (record.folder || '') !== folder)) return false
      if (from === null && until === null) return true
      const time = Date.parse(record.ts)
      return Number.isFinite(time) && (from === null || time >= from) && (until === null || time < until)
    })
  }

  function report(records, parameters, projects) {
    const folders = new Map()
    const totals = metrics()
    const subset = projects.size ? [] : null
    const selectedTotals = metrics()
    for (const record of records) {
      const path = record.folder || ''
      const modelName = record.model || 'unknown'
      if (!folders.has(path)) folders.set(path, { path, ...metrics(), lastActivity: null, models: new Map() })
      const folder = folders.get(path)
      if (!folder.models.has(modelName)) folder.models.set(modelName, { model: modelName, ...metrics() })
      if (subset && projects.has(path)) {
        subset.push(record)
        count(selectedTotals, record)
      }
      count(totals, record)
      count(folder, record)
      count(folder.models.get(modelName), record)
      if (!folder.lastActivity || record.ts > folder.lastActivity) folder.lastActivity = record.ts
    }
    return {
      totals, folders: [...folders.values()].sort(order).map(folder => ({
        ...folder, models: [...folder.models.values()].sort(order),
      })),
      catalogUpdatedAt, catalogError, storageError, preferences, budget: wallet.budget,
      daily: dailyReport(records, parameters.get('from')),
      selection: subset && {
        totals: selectedTotals,
        daily: dailyReport(subset, parameters.get('from')),
      },
      diagnostics: { ...diagnostics, attached: installedFetch === globalThis.fetch,
        unidentified: folders.get('')?.calls ?? 0 },
    }
  }

  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE, methods: ['GET', 'HEAD', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      const projects = new Set()
      if (request.method === 'POST') {
        if (request.headers.get(HISTORY_HEADER) !== '1' || ['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site'))) {
          return json({ error: 'Forbidden' }, 403)
        }
        const payload = await request.json().catch(() => null)
        if (payload?.action === 'filter') {
          if (!Array.isArray(payload.paths) || !payload.paths.every(path => typeof path === 'string')) {
            return json({ error: 'Invalid projects' }, 400)
          }
          for (const path of payload.paths) projects.add(path)
        } else {
          if (payload?.action === 'preferences') {
            const { threshold, minutes } = payload
            if (!Number.isFinite(threshold) || threshold < 0 || ![0, 1, 5, 15, 30, 60].includes(minutes)) {
              return json({ error: 'Invalid preferences' }, 400)
            }
            const previous = preferences
            preferences = { threshold, minutes }
            if (!persist()) {
              preferences = previous
              return json({ error: 'Could not save preferences' }, 500)
            }
            return json(preferences)
          }
          if (['refresh', 'status', 'connect', 'remove'].includes(payload?.action)) {
            return json(await wallet.run(payload))
          }
          if (payload?.action || typeof payload?.folder !== 'string') return json({ error: 'Invalid folder' }, 400)
          const remaining = ledger.filter(record => !includeHistory(record) || (record.folder || '') !== payload.folder)
          if (remaining.length !== ledger.length) {
            if (!persist(remaining)) return json({ error: 'Could not save history' }, 500)
            ledger = remaining
          }
          return json({ ok: true })
        }
      }

      if (!catalogUpdatedAt || !(Date.now() - Date.parse(catalogUpdatedAt) < refreshMs)) void refreshCatalog()
      const parameters = new URL(request.url).searchParams
      let records
      try { records = matching(parameters) } catch { return json({ error: 'Invalid period' }, 400, request.method) }
      if (parameters.get('view') === 'csv') {
        if (projects.size) records = records.filter(record => projects.has(record.folder || ''))
        return new Response(request.method === 'HEAD' ? null : exportCsv(records), {
          headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
            'Content-Disposition': 'attachment; filename="openrouter.csv"' },
        })
      }
      if (parameters.get('view') === 'calls') {
        if (!parameters.has('folder')) return json({ error: 'Folder required' }, 400, request.method)
        const page = paginate(parameters.get('page'))
        const pageSize = 25
        const calls = records.reverse().sort((a, b) => String(b.ts ?? '').localeCompare(String(a.ts ?? '')))
          .slice((page - 1) * pageSize, page * pageSize)
        return json({ calls, page, pages: Math.max(1, Math.ceil(records.length / pageSize)) }, 200, request.method)
      }
      return json(report(records, parameters, projects), 200, request.method)
    },
  }), 'openrouter-cost-tracker: report')
}
