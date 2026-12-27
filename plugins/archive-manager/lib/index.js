import { homedir } from 'node:os';
import { join } from 'node:path';
import { archiveOperations, journal } from './operations.js';
import { problem, storageAdapter } from './storage.js';

export const name = 'archive-management-local';

const prefix = '/plugins/dsh-archive-management-local';
const requiredServices = ['webServer', 'httpServer', 'workspaceRegistry', 'workspace', 'sessionPersistence'];
const asList = value => value instanceof Set || Array.isArray(value) ? [...value] : [];

function workspaceAccess(ctx, source) {
  function workspaces() {
    const rows = source.list?.();
    if (!Array.isArray(rows)) throw problem('archive-unavailable', 501);
    return rows;
  }

  function archived() {
    const ids = source.archivedSessionIds;
    if (!(ids instanceof Set) && !Array.isArray(ids)) throw problem('archive-unavailable', 501);
    return new Set([...ids].map(String));
  }

  function assertWritable() {
    if (typeof source.unarchiveSession !== 'function' ||
        workspaces().some(workspace => typeof workspace.detachSession !== 'function')) {
      throw problem('host-unsupported', 501);
    }
  }

  return {
    workspaces, archived, assertWritable,
    async forget(id) {
      for (const workspace of workspaces()) {
        if (asList(workspace.sessionIds).map(String).includes(id)) await workspace.detachSession(id);
      }
      // Some releases keep an in-memory index apart from the persistence inventory.
      for (const key of ['headers', 'sessionPaths', 'invalidSessionPaths']) {
        if (source[key] instanceof Map) source[key].delete(id);
      }
      if (archived().has(id)) await source.unarchiveSession(id);
      ctx.emit?.('api-session/removed', id);
    },
  };
}

function liveAccess(ctx) {
  function stores() {
    const sessions = ctx.get('sessions');
    const agents = ctx.get('agents');
    if (typeof sessions?.get !== 'function' || typeof agents?.get !== 'function' || typeof ctx.waterfall !== 'function') {
      throw problem('host-unsupported', 501);
    }
    return { sessions, agents };
  }

  async function assertIdle(id) {
    const { sessions, agents } = stores();
    const active = await ctx.waterfall('workspace/session-activity', { sessionId: id }, async () => []);
    if (!Array.isArray(active)) throw problem('activity-unavailable', 503);
    if (active.length > 0) throw problem('session-delete-running');
    const session = sessions.get(id);
    const agent = agents.get(id);
    if (agent && agent.status !== 'idle') throw problem('session-delete-running');
    if (!session && !agent) return;
    if (!session || typeof sessions.flush !== 'function' || typeof sessions.store?.get?.(id)?.detach !== 'function' ||
        (agent && (typeof agent.whenIdle !== 'function' || typeof agent.cancel !== 'function' ||
          typeof agent.scope?.dispose !== 'function' || typeof agents.detachEntered !== 'function' ||
          !agents.store?.get?.(id) || agents.store.get(id).announcing))) throw problem('session-live-unsupported');
  }

  function assertDetached(id) {
    const { sessions, agents } = stores();
    if (sessions.get(id) || agents.get(id)) throw problem('session-live-unsupported');
  }

  async function release(id) {
    await assertIdle(id);
    const { sessions, agents } = stores();
    const session = sessions.get(id);
    if (!session) return;
    const agent = agents.get(id);
    if (agent) {
      const entry = agents.store.get(id);
      agent.cancel({ kind: 'disposed' });
      let timeout;
      try {
        await Promise.race([
          agent.whenIdle(),
          new Promise((_, reject) => { timeout = setTimeout(() => reject(problem('session-live-unsupported')), 20_000); }),
        ]);
      } finally { clearTimeout(timeout); }
      await sessions.flush(session);
      if (sessions.get(id) !== session || agents.get(id) !== agent) throw problem('archive-changed');
      await agent.scope.dispose();
      if (agents.get(id) === agent) agents.detachEntered(entry);
    } else {
      await sessions.flush(session);
      if (sessions.get(id) !== session || agents.get(id)) throw problem('archive-changed');
    }
    if (sessions.get(id) === session) sessions.store.get(id).detach();
    assertDetached(id);
    // Let the release notification drain the already-flushed writer.
    await new Promise(resolve => setTimeout(resolve, 250));
  }

  return { assertAvailable: stores, assertIdle, assertDetached, release };
}

function authorize(ctx, req, res, peer) {
  if (req.headers['x-dsh-archive-management-local'] !== '1' ||
      ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) throw problem('forbidden', 403);
  // Current WebServer authenticates the route before dispatch. Only the
  // owner may inspect or remove archived sessions across all workspaces.
  if (peer !== undefined) {
    if (peer?.principal?.kind !== 'owner' || peer.signal?.aborted) throw problem('forbidden', 403);
    return true;
  }
  // Older hosts delegate authentication to each route.
  const connection = ctx.get('connection');
  if (typeof connection?.requestRejection === 'function') {
    const rejection = connection.requestRejection(req);
    if (rejection != null) throw problem('forbidden', rejection);
    return true;
  }
  const origin = (req.socket?.encrypted ? 'https://' : 'http://') + req.headers.host;
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket?.remoteAddress) &&
    /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(req.headers.host ?? '');
  if (typeof connection?.authorizeIndex === 'function' && loopback &&
      (!req.headers.origin || origin === req.headers.origin)) return connection.authorizeIndex(req, res);
  throw problem('host-authentication-unsupported', 501);
}

function respond(res, status, value) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(value));
}

async function requestBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw problem('invalid-request', 415);
  let length = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 2 * 1024 * 1024) throw problem('invalid-request', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw problem('invalid-request', 400); }
}

function mount(ctx, server, workspace, persistence) {
  const storage = storageAdapter(persistence);
  const registry = workspaceAccess(ctx, workspace);
  const live = liveAccess(ctx);
  const jobs = journal(join(process.env.DSH_HOME ?? join(homedir(), '.dsh'),
    'plugin-data', name, 'operations-v2.json'));
  const operations = archiveOperations({ storage, registry, live, jobs });
  let previous = Promise.resolve();

  async function state() {
    const archive = registry.archived();
    const inventory = await storage.inventory();
    const owners = new Map();
    for (const workspace of registry.workspaces()) {
      for (const id of asList(workspace.sessionIds)) {
        if (!owners.has(String(id))) owners.set(String(id), { id: String(workspace.id), title: workspace.title });
      }
    }
    let deletionUnavailable = null;
    let pending = [];
    try {
      pending = [...(await jobs.load()).values()];
      registry.assertWritable();
      live.assertAvailable();
      const sample = inventory.values().next().value;
      if ((sample && (await storage.locate(sample))?.kind !== 'jsonl') || (!sample && !storage.canLocate)) {
        throw problem('storage-unsupported', 501);
      }
    } catch (error) { deletionUnavailable = error?.code ?? 'host-unsupported'; }
    const hidden = new Set(pending.flatMap(job => job.roots));
    const ids = [...archive].filter(id => !hidden.has(id));
    const sessions = new Array(ids.length);
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(ids.length, 6) }, async () => {
      while (cursor < ids.length) {
        const index = cursor++;
        const id = ids[index];
        const cached = inventory.get(id);
        let title;
        if (cached) {
          try { title = await storage.title(cached); } catch { /* Keep an unreadable title listed by ID. */ }
        }
        const createdAt = cached?.header.createdAt;
        const owner = owners.get(id);
        sessions[index] = {
          id, title: typeof title === 'string' && title.trim() ? title : id,
          workspace: typeof owner?.title === 'string' ? owner.title : null,
          workspaceId: owner?.id ?? null,
          createdAt: Number.isSafeInteger(createdAt) && createdAt >= 0 ? createdAt : null,
        };
      }
    }));
    sessions.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) || a.id.localeCompare(b.id));
    return { deletionUnavailable, sessions,
      pending: pending.map(job => ({
        jobId: job.jobId,
        remaining: job.targets.length - job.completed.length,
        titles: job.targets.filter(row => job.roots.includes(row.id)).map(row => row.title ?? row.id).slice(0, 3),
      })) };
  }

  for (const [path, method, run] of [
    ['/state', 'GET', state], ['/preview', 'POST', operations.preview],
    ['/delete', 'POST', operations.execute], ['/retry', 'POST', operations.retry],
  ]) {
    ctx.effect(() => server.register({
      kind: 'exact',
      path: prefix + path,
      async handler(req, res, peer) {
        try {
          if (req.method !== method) throw problem('method-not-allowed', 405);
          if (!authorize(ctx, req, res, peer)) return;
          const input = method === 'POST' ? await requestBody(req) : undefined;
          const result = previous.then(() => {
            if (peer?.signal?.aborted) throw problem('forbidden', 403);
            return run(input);
          });
          previous = result.catch(() => {});
          respond(res, 200, await result);
        } catch (error) {
          respond(res, error?.status ?? 500, { error: error?.code ?? 'operation-failed' });
        }
      },
    }), name + path);
  }
}

export function apply(ctx) {
  let mounted = false;
  function ready() {
    if (mounted) return;
    const server = ctx.get('webServer') ?? ctx.get('httpServer');
    const workspace = ctx.get('workspaceRegistry') ?? ctx.get('workspace');
    const persistence = ctx.get('sessionPersistence');
    if (typeof server?.register !== 'function' || !workspace || !persistence) return;
    mount(ctx, server, workspace, persistence);
    mounted = true;
  }
  ctx.on('internal/service', key => { if (requiredServices.includes(key)) ready(); });
  ready();
}
