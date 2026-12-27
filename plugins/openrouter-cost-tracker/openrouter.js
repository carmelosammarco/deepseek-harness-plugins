const ORIGIN = 'https://openrouter.ai'
const INFERENCE_PATHS = new Set(['/api/v1/chat/completions', '/api/v1/responses', '/api/v1/messages', '/api/v1/completions'])
const OBSERVATION_LIMIT = 1024 * 1024

export function nonnegative(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function openRouterUrl(input) {
  try {
    const url = new URL(input instanceof Request ? input.url : input)
    return url.origin === ORIGIN && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}

export function isOpenRouterBase(input) {
  return /^\/api\/v1\/?$/.test(openRouterUrl(input)?.pathname ?? '')
}

export function isOpenRouterInference(input, init) {
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
  return method.toUpperCase() === 'POST' && INFERENCE_PATHS.has(openRouterUrl(input)?.pathname)
}

function generationId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,180}$/.test(value) ? value : null
}

function keepNumber(target, key, value) {
  const number = nonnegative(value)
  if (number !== null) target[key] = number
}

function inspectEvent(event, record) {
  if (!event || typeof event !== 'object') return
  const payload = event.response ?? event.message ?? event
  record.generationId ||= generationId(payload.id)
  if (typeof payload.model === 'string' && payload.model) record.model = payload.model

  const usage = payload.usage
  if (!usage) return
  const prompt = usage.prompt_tokens ?? usage.input_tokens
  const output = usage.completion_tokens ?? usage.output_tokens
  const inputDetails = usage.prompt_tokens_details ?? usage.input_tokens_details
  const outputDetails = usage.completion_tokens_details ?? usage.output_tokens_details
  const read = inputDetails?.cached_tokens ?? usage.cache_read_input_tokens
  const write = inputDetails?.cache_write_tokens ?? usage.cache_creation_input_tokens

  // Anthropic Messages reports cached tokens outside input_tokens.
  if (usage.prompt_tokens == null && (usage.cache_read_input_tokens != null || usage.cache_creation_input_tokens != null)) {
    if (nonnegative(prompt) !== null) keepNumber(record, 'uncachedInputTokens', prompt)
    if (nonnegative(read) !== null) keepNumber(record, 'cacheReadTokens', read)
    if (nonnegative(write) !== null) keepNumber(record, 'cacheWriteTokens', write)
    if (record.uncachedInputTokens != null) {
      record.inputTokens = record.uncachedInputTokens + (record.cacheReadTokens ?? 0) + (record.cacheWriteTokens ?? 0)
    }
  } else {
    keepNumber(record, 'inputTokens', prompt)
    keepNumber(record, 'cacheReadTokens', read)
    keepNumber(record, 'cacheWriteTokens', write)
  }
  keepNumber(record, 'outputTokens', output)
  keepNumber(record, 'reasoningTokens', outputDetails?.reasoning_tokens)
  keepNumber(record, 'charged', usage.cost)
}

function observer(sse, record, finish) {
  const decoder = new TextDecoder()
  let buffer = ''
  let oversized = false

  function consume(text) {
    if (text.trim() === '[DONE]') {
      finish()
      return
    }
    try { inspectEvent(JSON.parse(text), record) } catch { /* inference owns malformed frames */ }
  }

  return (chunk, done = false) => {
    if (done) buffer += decoder.decode()
    else buffer += decoder.decode(chunk, { stream: true })
    if (!sse) {
      if (buffer.length > OBSERVATION_LIMIT) {
        oversized = true
        buffer = ''
      }
      if (done && !oversized) consume(buffer)
      return
    }

    let start = 0
    // Each OpenRouter data line is a complete JSON frame. Ignore comments and event names.
    for (let end = buffer.indexOf('\n', start); end !== -1; end = buffer.indexOf('\n', start)) {
      if (!oversized && end - start <= OBSERVATION_LIMIT && buffer.startsWith('data:', start)) {
        consume(buffer.slice(start + 5, end))
      }
      start = end + 1
      oversized = false
    }
    buffer = buffer.slice(start)
    if (buffer.length > OBSERVATION_LIMIT) {
      oversized = true
      buffer = ''
    }
    if (done && !oversized && buffer.startsWith('data:')) consume(buffer.slice(5))
  }
}

export function observeResponse(response, onFinish) {
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  const sse = contentType.includes('text/event-stream')
  if (!response.ok || !response.body || (!sse && !contentType.includes('json'))) return response

  const record = {}
  let settled = false
  function finish() {
    if (settled) return
    settled = true
    if (Object.keys(record).length > 0) {
      try { onFinish({ ...record }) } catch { /* telemetry must not affect the response */ }
    }
  }

  const observe = observer(sse, record, finish)
  const reader = response.body.getReader()
  const body = new ReadableStream({
    async pull(controller) {
      let result
      try {
        result = await reader.read()
      } catch (error) {
        finish()
        controller.error(error)
        return
      }
      if (!settled) {
        try { observe(result.value, result.done) } catch { /* observation never controls inference */ }
      }
      if (result.done) {
        finish()
        controller.close()
      } else {
        controller.enqueue(result.value)
      }
    },
    cancel(reason) {
      finish()
      return reader.cancel(reason)
    },
  }, { highWaterMark: 0 })

  const observed = new Response(body, {
    status: response.status, statusText: response.statusText, headers: response.headers,
  })
  for (const key of ['url', 'redirected', 'type']) {
    Object.defineProperty(observed, key, { value: response[key] })
  }
  return observed
}

export function bearerHeader(input, init) {
  const headers = init?.headers ?? (input instanceof Request ? input.headers : undefined)
  const value = new Headers(headers).get('authorization')
  return /^Bearer [^\s]+$/i.test(value ?? '') ? value : null
}

export async function fetchGeneration(fetch, id, authorization, signal) {
  const url = ORIGIN + '/api/v1/generation?' + new URLSearchParams({ id })
  const response = await fetch(url, {
    headers: { authorization }, redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  })
  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    return { retry: [404, 408, 429, 500, 502, 503, 504].includes(response.status) }
  }
  const { data } = await response.json()
  if (data?.id !== id) return { retry: false }
  return {
    charged: nonnegative(data.total_cost),
    // Prefer the same OpenRouter token fields reported on the response.
    inputTokens: nonnegative(data.tokens_prompt) ?? nonnegative(data.native_tokens_prompt),
    outputTokens: nonnegative(data.tokens_completion) ?? nonnegative(data.native_tokens_completion),
    cacheReadTokens: nonnegative(data.native_tokens_cached),
    reasoningTokens: nonnegative(data.native_tokens_reasoning),
    retry: nonnegative(data.total_cost) === null,
  }
}
