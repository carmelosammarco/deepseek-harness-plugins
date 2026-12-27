import { createHash } from 'node:crypto'

const STORE = 'openrouter-cost-tracker/management'
const API = 'https://openrouter.ai/api/v1/'
const now = () => new Date().toISOString()

async function readData(transport, path, authorization, signal) {
  const response = await transport(API + path, {
    headers: { authorization }, redirect: 'error', cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw Object.assign(new Error('OpenRouter'), { status: response.status })
  }
  return (await response.json()).data
}

function reason(error) {
  if (error.status === 401) return 'Chiave non valida o scaduta.'
  if (error.status === 403) return 'Verifica che la Management Key abbia ambito organizzazione e accesso in lettura.'
  if (error.status === 429) return 'Limite di richieste raggiunto. Riprova tra poco.'
  return 'Saldo non disponibile. Controlla la rete e riprova.'
}

export function createWallet(ctx, signal, transport) {
  let balance = null
  let budget = null
  let currentKey = ''
  let lastCheck = 0
  let queue = Promise.resolve()

  // Use the inference key only for its own limit. Retain neither header nor key.
  async function observe(authorization) {
    if (!authorization || signal.aborted) return
    const id = createHash('sha256').update(authorization).digest('hex')
    if (id === currentKey && Date.now() - lastCheck < 60000) return
    currentKey = id
    lastCheck = Date.now()
    const sample = { pending: true }
    budget = sample
    try {
      const data = await readData(transport, 'key', authorization, signal)
      if (budget !== sample) return
      if (data?.limit === null) budget = { unlimited: true, at: now() }
      else if (Number.isFinite(data?.limit_remaining)) budget = { remaining: data.limit_remaining, at: now() }
      else budget = { unavailable: true }
    } catch {
      if (budget === sample) budget = { unavailable: true }
    }
  }

  async function handle({ action, key }) {
    const store = ctx.get?.('credentials') ?? ctx.credentials
    if (!store?.readRecord || !store.modifyRecord || !store.deleteRecord) {
      return { error: 'Servizio credenziali Harness non disponibile.', budget }
    }
    if (action === 'remove') {
      await store.deleteRecord(STORE)
      balance = null
      return { connected: false, budget }
    }
    const record = await store.readRecord(STORE)
    const saved = record?.kind === 'grant' ? record.payload?.apiKey : undefined
    const state = { connected: !!saved, balance, budget }
    if (action === 'status') return state
    const candidate = action === 'connect' ? key?.trim() : saved
    if (!candidate && action === 'refresh') return state
    if (!/^[\x21-\x7e]{8,512}$/.test(candidate ?? '')) return { ...state, error: 'Inserisci una Management API Key valida.' }
    let data
    try {
      data = await readData(transport, 'credits', 'Bearer ' + candidate, signal)
      if (!Number.isFinite(data?.total_credits) || !Number.isFinite(data?.total_usage)) throw new Error('Invalid balance')
    } catch (error) { return { ...state, error: reason(error) } }
    if (action === 'connect') {
      await store.modifyRecord(STORE, async () => ({ kind: 'grant', payload: { version: 1, apiKey: candidate } }))
    }
    balance = {
      credits: data.total_credits, used: data.total_usage,
      remaining: Number((data.total_credits - data.total_usage).toFixed(10)), at: now(),
    }
    return { connected: true, balance, budget }
  }

  return {
    observe,
    get budget() { return budget },
    run(body) {
      const result = queue.then(() => handle(body)).catch(() => ({
        error: 'Impossibile leggere o aggiornare le credenziali in Harness.', balance, budget,
      }))
      queue = result.then(() => {})
      return result
    },
  }
}
