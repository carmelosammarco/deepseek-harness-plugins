import { registerHooks } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
const host = '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@deepseek-ai/')) {
    return nextResolve(specifier, {...context, parentURL:pathToFileURL(host+'package.json').href});
  }
  return nextResolve(specifier, context);
}});
let ctx, timer;
try {
  if (!process.env.CODEX_CLI_PATH) throw new Error('Set CODEX_CLI_PATH to the CLI you explicitly want to test');
  const { Context } = await import('@deepseek-ai/cordis');
  const { LocalSubprocessRuntime } = await import('@deepseek-ai/dsh-subprocess-local');
  const plugin = await import(pathToFileURL(fileURLToPath(new URL('../lib/index.js',import.meta.url))).href);
  ctx = new Context();
  ctx.logger = {warn: console.warn,debug:()=>{},info:()=>{},error:console.error};
  const runtime = new LocalSubprocessRuntime(ctx);
  let provider;
  plugin.apply({subagents:{registerProvider(p){provider=p}},subprocess:runtime,logger:ctx.logger}, {
    executablePath:process.env.CODEX_CLI_PATH,env:{},disposeGraceMs:3000,
  });
  const controller = new AbortController();
  timer=setTimeout(()=>controller.abort(),75000);
  const run = await provider.start({cwd:process.cwd(),prompt:[{type:'text',text:'Rispondi soltanto con OK. Non eseguire comandi e non modificare file.'}],signal:controller.signal});
  const result = await run.result;
  clearTimeout(timer);
  assert.equal(result.stopReason, 'completed');
  assert.equal(result.output.map(x=>x.text ?? '').join('').trim(), 'OK');
  console.log('PLUGIN_RESULT',JSON.stringify(result));
  await run.dispose?.();
} catch(e) {
  console.error('TEST_ERROR',e.message, e.stack?.split('\n').slice(1,5).join('\n'));
  process.exitCode=1;
} finally {
  clearTimeout(timer);
  await ctx?.fiber.dispose();
}
