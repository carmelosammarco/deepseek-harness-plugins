import { build } from 'esbuild';
import { copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
await build({
  absWorkingDir: root, entryPoints: ['src/index.ts', 'src/executable.ts', 'src/chat-mode.ts'],
  outdir: 'lib', outExtension: { '.js': '.js' }, bundle: true,
  packages: 'external', platform: 'node', format: 'esm', target: 'node22',
  sourcemap: true, sourcesContent: true,
});
await copyFile(new URL('../src/client.js', import.meta.url), new URL('../lib/client.js', import.meta.url));
