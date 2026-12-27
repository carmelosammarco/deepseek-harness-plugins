import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const host = '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@deepseek-ai/')) {
    return nextResolve(specifier, {...context, parentURL:pathToFileURL(host+'package.json').href});
  }
  return nextResolve(specifier, context);
}});

assert.ok(process.env.DSH_HOME && process.env.CODEX_CLI_PATH);
const { Context } = await import('@deepseek-ai/cordis');
const { LocalSubprocessRuntime } = await import('@deepseek-ai/dsh-subprocess-local');
const { CodexChatAdapter, MODE, resolveChatSelection, validateChatSelection } = await import('../lib/chat-mode.js');
const ctx = new Context();
ctx.logger = {warn: console.warn,debug:()=>{},info:()=>{},error:console.error};
ctx.subprocess = new LocalSubprocessRuntime(ctx);
const agent = { id: randomUUID(), ctx: {}, session: {header:{cwd:process.cwd()}} };
ctx.agentPresets = { composedPreset: () => MODE };
ctx.agents = { currentInitiator: () => agent };
const config = {executablePath: process.env.CODEX_CLI_PATH, env:{}, disposeGraceMs:3000};
const inputs = new WeakMap();
function create() { return new CodexChatAdapter(ctx, config, inputs); }
try {
  const adapter = create();
  const models = await adapter.listModels();
  assert.ok(models.some(x => x.id === 'gpt-6.2-sol'), JSON.stringify(models));
  assert.ok(!models.some(x => x.id === 'codex-cli-default'))
  const catalog = await adapter.catalog(process.cwd())
  const migrated = resolveChatSelection(catalog, {provider:MODE, model:'codex-cli-default', reasoningEffort:'codex-cli-default'})
  validateChatSelection(catalog, migrated)
  assert.equal(migrated.model, 'gpt-6.2-sol')
  assert.equal(migrated.reasoningEffort, catalog.config.model_reasoning_effort)
  assert.deepEqual(resolveChatSelection(catalog, {...migrated, reasoningEffort:'low'}), {...migrated, reasoningEffort:'low'})
  assert.throws(() => validateChatSelection(catalog, {...migrated, model:'removed-model'}), /non è più nel catalogo/)
  assert.throws(() => validateChatSelection(catalog, {...migrated, reasoningEffort:'removed-effort'}), /non offre più/)
  const resolved = await adapter.resolveModel(MODE, migrated.model);
  assert.match(resolved.name, /gpt-6.2-sol/i);
  assert.equal(resolved.reasoning.defaultEffort, migrated.reasoningEffort);
  assert.ok(!resolved.reasoning.efforts.some(x => x.id === 'codex-cli-default'));
  assert.ok(resolved.reasoning.efforts.some(x => x.id === 'medium'));
  console.log('CATALOG', models.length, resolved.name, resolved.reasoning.defaultEffort, resolved.reasoning.efforts.map(x=>x.id).join(', '));
  async function turn(adapter, text, overrides={}) {
    inputs.set(agent, [{content:[{type:'text',text}]}]);
    const chunks = [];
    for await (const chunk of adapter.stream({
      ...migrated,
      sessionId:agent.id, signal: AbortSignal.timeout(75_000), ...overrides,
    })) chunks.push(chunk);
    assert.equal(chunks[0].type, 'block-start');
    assert.equal(chunks.at(-1).type, 'finish');
    const end = chunks.find(x => x.type === 'block-end');
    assert.equal(chunks.filter(x=>x.type==='text-delta').map(x=>x.text).join(''),end.block.text);
    return end.block.text.trim();
  }
  const first = await turn(adapter, 'Ricorda il codice ZAFFIRO-815, non usare strumenti e scrivi soltanto OK.');
  assert.equal(first, 'OK');
  const second = await turn(create(), 'Quale codice ti ho chiesto di ricordare? Scrivi soltanto il codice e non usare strumenti.', {
    model: 'gpt-6.2-sol', reasoningEffort: 'medium',
  });
  assert.equal(second, 'ZAFFIRO-815');
  console.log('SESSION', first, second);
} finally {
  await ctx.fiber.dispose();
}
