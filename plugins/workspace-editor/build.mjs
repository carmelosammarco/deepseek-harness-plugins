import { build } from 'esbuild'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const result = await build({
  entryPoints: ['src/main.jsx'],
  outfile: 'client.js',
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: true,
  jsxFactory: 'h',
  jsxFragment: 'Fragment',
  loader: { '.css': 'text' },
  metafile: true,
  legalComments: 'none',
})
const modules = new Set()
for (const path of Object.keys(result.metafile.outputs['client.js'].inputs)) {
  const match = path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)
  if (match) modules.add(match[1])
}
const notices = []
for (const name of [...modules].sort()) {
  const dir = 'node_modules/' + name
  const license = (await readdir(dir)).find((file) =>
    /^licen[cs]e(\.txt|\.md)?$/i.test(file),
  )
  if (!license) throw Error('Missing license for ' + name)
  notices.push(
    name + '\n' + (await readFile(dir + '/' + license, 'utf8')).trim(),
  )
}
await writeFile('THIRD-PARTY.txt', notices.join('\n\n\n') + '\n')
