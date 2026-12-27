import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import manifest from '../package.json' with { type: 'json' }

const host = createRequire('/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/package.json')
const { evaluatePluginCompatibility, getDshRuntimeVersion } = await import(host.resolve('@deepseek-ai/dsh-app-boot'))
const installed = getDshRuntimeVersion()
for (const version of [installed, '0.3.0-rc.1', '0.3.0', '0.3.2', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.0', '0.4.1', '0.5.0-rc.1', '0.5.0', '0.10.0', '1.0.0', '2.0.0-beta.1', '10.0.0']) {
  assert.equal(evaluatePluginCompatibility(manifest, {}, version), undefined, version)
}
for (const version of ['0.2.2-rc.5', '0.3.0-beta.1', '0.4.0-beta.1']) {
  const issue = evaluatePluginCompatibility(manifest, {}, version)
  assert.equal(Object.keys(issue?.requirements ?? {}).length, 8, version)
}
console.log('Manifest accepted by DSH', installed, 'and version boundaries verified.')
