#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { readFileSync } from 'node:fs'
if (process.argv.includes('--version')) {
  console.log('codex-cli 0.172.0')
  process.exit(0)
}
const lines = createInterface({ input: process.stdin })
const send = frame => process.stdout.write(JSON.stringify(frame) + '\n')
const threadId = 'test-thread'
const turnId = 'test-turn'
const notify = (method, params) => send({ method, params })
const answer = (id, result) => send({ id, result })
function finish(text) {
  notify('item/agentMessage/delta', { threadId, turnId, itemId: 'answer', delta: text })
  notify('item/completed', { threadId, turnId, item: { id: 'answer', type: 'agentMessage', phase: 'final_answer', text } })
  notify('turn/completed', { threadId, turn: { id: turnId, status: 'completed' } })
}
const fixture = () => process.env.CODEX_TEST_CATALOG
  ? JSON.parse(readFileSync(process.env.CODEX_TEST_CATALOG, 'utf8')) : null
lines.on('line', line => {
  const { id, method, params = {}, result } = JSON.parse(line)
  switch (method) {
    case 'initialize': return answer(id, {})
    case 'initialized': return
    case 'account/read': return answer(id, { account: { type: 'chatgpt' } })
    case 'config/read': return answer(id, { config: fixture()?.config ?? { model: 'test-model', model_reasoning_effort: 'medium' } })
    case 'model/list': return answer(id, { data: fixture()?.models ?? [{
      model: 'test-model', displayName: 'Test model', isDefault: true,
      supportedReasoningEfforts: [{reasoningEffort:'medium'}], defaultReasoningEffort:'medium',
    }] })
    case 'thread/start':
    case 'thread/resume': return answer(id, { thread: { id: threadId, ephemeral: params.ephemeral === true }, model: 'test-model' })
    case 'turn/start': {
      answer(id, { turn: { id: turnId } })
      notify('turn/started', { threadId, turn: { id: turnId } })
      const prompt = params.input[0].text
      if (prompt.includes('codex-integration-ok')) return finish('OK')
      if (prompt === 'interrupt') {
        notify('item/agentMessage/delta', { threadId, turnId, itemId: 'partial', delta: 'partial' })
        return
      }
      send({ id: 100, method: 'item/commandExecution/requestApproval', params: {
        threadId: prompt === 'foreign' ? 'other-thread' : threadId, turnId,
        command: 'echo demo', cwd: process.cwd(), availableDecisions: ['accept', 'decline', 'cancel'],
      } })
      return
    }
    case 'turn/interrupt':
      answer(id, {})
      notify('turn/completed', { threadId, turn: { id: turnId, status: 'interrupted' } })
      return
    default:
      if (id === 100 && result) finish(result.decision)
  }
})
