import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { problem, removeDirectory, validId, verifyDirectories } from './storage.js';

const identity = ({ id, createdAt }) => [id, createdAt];
const normalized = id => typeof id === 'string' ? id.toLowerCase().replace(/^session-/u, '') : null;
const validTime = time => Number.isSafeInteger(time) && time >= 0;
const ordered = rows => [...rows].sort((a, b) => a.id.localeCompare(b.id));

function assertStored(job) {
  if (!validId(job?.jobId) || !Array.isArray(job.targets) || !Array.isArray(job.roots) ||
      !Array.isArray(job.completed) || !Array.isArray(job.started) || job.roots.length === 0 ||
      job.targets.some(row => !validId(row?.id) || !validTime(row.createdAt) ||
        (row.title !== undefined && typeof row.title !== 'string'))) throw problem('journal-invalid', 503);
  const ids = new Set(job.targets.map(row => row.id));
  if (ids.size !== job.targets.length ||
      [job.roots, job.completed, job.started].some(list => new Set(list).size !== list.length || list.some(id => !ids.has(id))) ||
      job.completed.some(id => !job.started.includes(id))) throw problem('journal-invalid', 503);
  return job;
}

export function journal(file) {
  async function load() {
    try {
      const envelope = JSON.parse(await readFile(file, 'utf8'));
      if (envelope?.version !== 2 || !Array.isArray(envelope.jobs)) throw problem('journal-invalid', 503);
      const jobs = new Map(envelope.jobs.map(job => [assertStored(job).jobId, job]));
      if (jobs.size !== envelope.jobs.length) throw problem('journal-invalid', 503);
      return jobs;
    } catch (error) {
      if (error.code === 'ENOENT') return new Map();
      throw problem('journal-invalid', 503);
    }
  }

  async function save(jobs) {
    const directory = dirname(file);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = file + '.' + randomUUID();
    const handle = await open(temporary, 'wx', 0o600);
    try {
      try {
        await handle.writeFile(JSON.stringify({ version: 2, jobs: [...jobs.values()] }));
        await handle.sync();
      } finally { await handle.close(); }
      await rename(temporary, file);
      if (process.platform !== 'win32') {
        const parent = await open(directory, 'r');
        try { await parent.sync(); } finally { await parent.close(); }
      }
    } finally { await unlink(temporary).catch(() => {}); }
  }

  return { load, save };
}

function descendants(inventory, rootIds) {
  const byCanonical = new Map();
  for (const [id] of inventory) {
    const key = normalized(id);
    if (!key || byCanonical.has(key)) throw problem('inventory-invalid', 503);
    byCanonical.set(key, id);
  }
  const children = new Map();
  for (const [id, { header }] of inventory) {
    if (header.origin !== 'subagent') continue;
    const parent = byCanonical.get(normalized(header.parentSession));
    if (!parent || parent === id) continue;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(id);
  }
  const scope = new Set(rootIds);
  const queue = [...rootIds];
  while (queue.length) {
    for (const child of children.get(queue.pop()) ?? []) {
      if (scope.has(child)) continue;
      scope.add(child);
      queue.push(child);
    }
  }
  return scope;
}

export function archiveOperations({ storage, registry, live, jobs }) {
  function selectedRows(body) {
    const rows = body?.sessions;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 10_000 ||
        rows.some(row => !validId(row?.id) || !validTime(row.createdAt)) ||
        new Set(rows.map(row => row.id)).size !== rows.length) throw problem('invalid-selection', 400);
    return ordered(rows);
  }

  async function makePlan(body) {
    live.assertAvailable();
    registry.assertWritable();
    const rows = selectedRows(body);
    const rootIds = rows.map(row => row.id);
    const current = await storage.inventory();
    const archive = registry.archived();
    const pending = new Set([...((await jobs.load()).values())].flatMap(job => job.targets.map(row => row.id)));
    const relevant = [...archive].filter(id => !pending.has(id));
    if (body.all === true && (relevant.length !== rootIds.length || relevant.some(id => !rootIds.includes(id)))) {
      throw problem('archive-changed');
    }
    for (const row of rows) {
      if (!archive.has(row.id) || current.get(row.id)?.header.createdAt !== row.createdAt) throw problem('archive-changed');
    }
    const scope = descendants(current, rootIds);
    const targets = [...scope].map(id => {
      const header = current.get(id)?.header;
      if (!validTime(header?.createdAt)) throw problem('session-missing');
      if (pending.has(id)) throw problem('deletion-pending');
      return { id, createdAt: header.createdAt };
    });
    await verifyDirectories(storage, current, scope);
    for (const { id } of targets) await live.assertIdle(id);
    const fingerprint = createHash('sha256').update(JSON.stringify([
      body.all === true, rows.map(identity), ordered(targets).map(identity),
    ])).digest('hex');
    return { roots: rootIds, targets, fingerprint, subagentCount: targets.length - rows.length };
  }

  async function currentTargets(job) {
    const inventory = await storage.inventory();
    // Retain the last confirmed identity in the graph even after its files are
    // gone so a new descendant cannot silently enter a resumed operation.
    const graph = new Map(inventory);
    const archive = registry.archived();
    for (const target of job.targets) {
      const current = inventory.get(target.id)?.header;
      if (current && current.createdAt !== target.createdAt) throw problem('archive-changed');
      if (!current && !job.started.includes(target.id)) throw problem('archive-changed');
      if (current && job.roots.includes(target.id) && !archive.has(target.id) &&
          !job.completed.includes(target.id)) throw problem('archive-changed');
      if (!current) graph.set(target.id, { header: target });
    }
    const allowed = new Set(job.targets.map(row => row.id));
    if ([...descendants(graph, allowed)].some(id => !allowed.has(id))) throw problem('archive-changed');
    return inventory;
  }

  async function complete(job, records) {
    live.assertAvailable();
    registry.assertWritable();
    const deleted = [];
    const failed = [];
    for (const target of job.targets) {
      const { id } = target;
      if (job.completed.includes(id)) continue;
      try {
        const starting = await currentTargets(job);
        const present = starting.has(id);
        if (present) {
          await live.assertIdle(id);
          await live.release(id);
        }
        const current = await currentTargets(job);
        const alreadyStarted = job.started.includes(id);
        // Path checks precede recording "started". A missing path before
        // the first attempt is an error, not proof that removal succeeded.
        const locations = await verifyDirectories(storage, current, [id], { resuming: alreadyStarted });
        if (!alreadyStarted) {
          job.started.push(id);
          await jobs.save(records);
        }
        if (locations.has(id) && job.roots.includes(id) && !registry.archived().has(id)) throw problem('archive-changed');
        live.assertDetached(id);
        await removeDirectory(locations.get(id));
        await registry.forget(id);
        job.completed.push(id);
        await jobs.save(records);
        deleted.push(id);
      } catch (error) {
        failed.push({ id, reason: error?.code ?? 'operation-failed' });
        break;
      }
    }
    if (job.completed.length === job.targets.length) {
      records.delete(job.jobId);
      await jobs.save(records);
    }
    return { deleted, failed, pending: failed.length > 0 };
  }

  return {
    preview: makePlan,
    async execute(body) {
      if (body?.permanent !== true || typeof body.fingerprint !== 'string') throw problem('confirmation-required', 400);
      const plan = await makePlan(body);
      if (body.fingerprint !== plan.fingerprint) throw problem('archive-changed');
      const inventory = await storage.inventory();
      const rootSet = new Set(plan.roots);
      const targets = [];
      // The root chat is kept until its associated subagent sessions have
      // been removed. That retains the root's archive marker for all of them.
      for (const row of [...plan.targets.filter(row => !rootSet.has(row.id)), ...plan.targets.filter(row => rootSet.has(row.id))]) {
        let title;
        try {
          const entry = inventory.get(row.id);
          if (entry?.header.createdAt !== row.createdAt) throw problem('archive-changed');
          title = await storage.title(entry);
        } catch (error) { if (error?.code === 'archive-changed') throw error; }
        targets.push({ ...row, ...(typeof title === 'string' ? { title: title.slice(0, 256) } : {}) });
      }
      const records = await jobs.load();
      const job = { jobId: randomUUID(), roots: plan.roots, targets, started: [], completed: [] };
      records.set(job.jobId, job);
      await jobs.save(records);
      return complete(job, records);
    },
    async retry(body) {
      if (body?.permanent !== true || !validId(body.jobId)) throw problem('confirmation-required', 400);
      const records = await jobs.load();
      const job = records.get(body.jobId);
      if (!job) throw problem('archive-changed');
      return complete(job, records);
    },
  };
}
