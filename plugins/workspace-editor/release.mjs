import { readFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const { version, files } = JSON.parse(await readFile('package.json', 'utf8'))
const dest = resolve(process.argv[2] || 'dist')
await mkdir(dest, { recursive: true })
// Keep the lockfile inside the installable distribution for source rebuilds.
// Use the package/ prefix expected by the local installer.
const bsdtar = execFileSync('tar', ['--version'], {
  encoding: 'utf8',
}).includes('bsdtar')
execFileSync(
  'tar',
  [
    '-czf',
    resolve(dest, 'workspace-editor-' + version + '.tgz'),
    ...(bsdtar
      ? [
          '--uid',
          '0',
          '--gid',
          '0',
          '--uname',
          'root',
          '--gname',
          'root',
          '-s',
          ',^,package/,',
        ]
      : ['--owner=0', '--group=0', '--transform=s,^,package/,']),
    '--exclude=.DS_Store',
    '--exclude=._*',
    'package.json',
    ...files,
  ],
  { env: { ...process.env, COPYFILE_DISABLE: '1' } },
)
