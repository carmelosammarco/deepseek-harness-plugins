function day(value) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return null
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
}

export function dailyReport(records, from) {
  const step = 86400000
  const today = day(Date.now())
  const amounts = new Map()
  let first = today
  let undated = 0
  for (const record of records) {
    const key = day(record.ts)
    if (key === null || key > today) { undated++; continue }
    first = Math.min(first, key)
    const entry = amounts.get(key) ?? { charged: 0, estimated: 0, missing: 0 }
    if (Number.isFinite(record.charged)) entry.charged += record.charged
    else if (Number.isFinite(record.estimated)) entry.estimated += record.estimated
    else entry.missing++
    amounts.set(key, entry)
  }
  const start = from ? day(from) : first
  const days = []
  const span = Math.max(1, Math.round((today - start) / step) + 1)
  for (let d = Math.max(start, today - 89 * step); d <= today; d += step) {
    days.push({ date: new Date(d).toISOString().slice(0, 10), ...(amounts.get(d) ?? { charged: 0, estimated: 0, missing: 0 }) })
  }
  const observedDays = Math.round((today - first) / step) + 1
  return { days, span, observedDays, undated }
}

function cell(value) {
  let text = String(value ?? '')
  if (typeof value === 'string' && /^\s*[=+@-]/.test(text)) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}

export function exportCsv(records) {
  const lines = [['Data ISO', 'Progetto', 'Provider', 'Modello', 'ID OpenRouter', 'Input', 'Output',
    'Cache letta', 'Cache scritta', 'Ragionamento', 'USD confermati', 'USD stimati', 'Stato', 'Fonte token']]
  for (const r of records) {
    const status = r.charged === 0 ? 'Free' : r.charged != null ? 'Confermato' : r.estimated != null ? 'Stimato' : 'Non disponibile'
    lines.push([r.ts, r.folder, r.provider, r.model, r.generationId, r.inputTokens, r.outputTokens,
      r.cacheReadTokens, r.cacheWriteTokens, r.reasoningTokens, r.charged, r.charged == null ? r.estimated : null, status, r.tokenSource])
  }
  return '\uFEFF' + lines.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
