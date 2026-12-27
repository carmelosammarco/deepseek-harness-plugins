import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, chmodSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, relative } from 'node:path';
import { codexAppServerArgv, resolveCodexExecutable } from '../lib/executable.js';

test('explicit native executable is used directly, without Node or a shell', () => {
  assert.deepEqual(codexAppServerArgv(process.execPath), [process.execPath, 'app-server', '--stdio']);
});
test('relative and empty paths are rejected rather than using cwd or PATH', () => {
  for (const path of ['codex', './codex', '../codex', '~other/codex']) {
    assert.throws(() => codexAppServerArgv(path), /must be absolute/);
  }
});
test('missing paths and directories fail with no silent bundled fallback', () => {
  assert.throws(() => codexAppServerArgv('/nonexistent-personal-codex-test'), /accessible executable/);
  assert.throws(() => codexAppServerArgv(tmpdir()), /accessible executable/);
});
test('spaces and shell metacharacters remain a single literal executable argument; symlinks work', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codex plugin '));
  try {
    const executable = join(dir, 'codex $(echo unsafe); binary');
    writeFileSync(executable, '#!/bin/sh\nexit 0\n', {mode: 0o755});
    assert.deepEqual(codexAppServerArgv(executable), [executable, 'app-server', '--stdio']);
    const link = join(dir, 'codex-link'); symlinkSync(executable, link);
    assert.equal(codexAppServerArgv(link)[0], link);
    chmodSync(executable, 0o644);
    assert.throws(() => codexAppServerArgv(executable), /accessible executable/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
test('home notation expands without shell evaluation', () => {
  assert.equal(codexAppServerArgv('~/'+relative(homedir(), process.execPath))[0], process.execPath);
});

test('missing or empty configuration never selects any default CLI', () => {
  for (const value of [undefined, null, '', 123]) assert.throws(() => codexAppServerArgv(value), /executablePath is required/);
});
test('auto discovery finds the local CLI and keeps an explicit path authoritative', () => {
  const home = mkdtempSync(join(tmpdir(), 'codex home '));
  const homeVariable = process.platform === 'win32' ? 'USERPROFILE' : 'HOME';
  const previous = process.env[homeVariable];
  try {
    process.env[homeVariable] = home;
    const bin = join(home, '.local', 'bin');
    mkdirSync(bin, { recursive: true });
    const executable = join(bin, process.platform === 'win32' ? 'codex.exe' : 'codex');
    writeFileSync(executable, '', { mode: 0o755 });
    assert.equal(resolveCodexExecutable(), executable);
    assert.equal(resolveCodexExecutable(process.execPath), process.execPath);
    assert.throws(() => resolveCodexExecutable(join(home, 'missing')), /accessible executable/);
  } finally {
    if (previous === undefined) delete process.env[homeVariable];
    else process.env[homeVariable] = previous;
    rmSync(home, { recursive: true, force: true });
  }
});
