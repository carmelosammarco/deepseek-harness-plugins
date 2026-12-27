import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../lib/index.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function fixture(t, { connection, activity = true } = {}) {
  const home = await mkdtemp(join(tmpdir(), 'archive-fixture-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const routes = new Map();
  const services = {
    connection,
    webServer: { register(route) { routes.set(route.path, route.handler); } },
    workspaceRegistry: { list: () => [], archivedSessionIds: [], unarchiveSession() {} },
    sessionPersistence: { list: async () => [], locate() {} },
    agents: new Map(), sessions: new Map(),
  };
  const old = process.env.DSH_HOME;
  try {
    process.env.DSH_HOME = home;
    apply({
      get: key => services[key], on() {}, effect: setup => setup(),
      waterfall: activity ? async () => [] : undefined,
    });
  } finally {
    if (old === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = old;
  }
  return async (peer, headers = {}) => {
    const req = { method: 'GET', headers: { 'x-dsh-archive-management-local': '1', ...headers } };
    const res = { writeHead(status) { this.status = status; }, end(body) { this.body = JSON.parse(body); } };
    await routes.get('/plugins/dsh-archive-management-local/state')(req, res, peer);
    return res;
  };
}

const owner = { principal: { kind: 'owner' } };
test('current server accepts only the authenticated owner', async t => {
  const read = await fixture(t, { connection: { requestRejection: () => null } });
  assert.equal((await read(owner)).status, 200);
  assert.equal((await read({ principal: { kind: 'guest' } })).status, 403);
  assert.equal((await read({ ...owner, signal: AbortSignal.abort() })).status, 403);
  assert.equal((await read(owner, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await read(owner, { 'x-dsh-archive-management-local': '' })).status, 403);
});
test('legacy authentication is required when the host supplies no peer', async t => {
  const legacy = await fixture(t, { connection: { requestRejection: () => null } });
  const denied = await fixture(t, { connection: { requestRejection: () => 401 } });
  const unknown = await fixture(t);
  assert.equal((await legacy()).status, 200);
  assert.equal((await denied()).status, 401);
  assert.equal((await unknown()).status, 501);
});
test('missing activity checks keep the archive read-only', async t => {
  const read = await fixture(t, { activity: false });
  assert.equal((await read(owner)).body.deletionUnavailable, 'host-unsupported');
});
