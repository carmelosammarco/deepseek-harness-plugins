import { lstat, readdir, realpath, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, normalize, relative, sep } from 'node:path';

export const problem = (code, status = 409) => Object.assign(new Error(code), { code, status });

const logName = /^session(?:\.v[1-9]\d*)?\.jsonl(?:\.zstd)?$/u;
export const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 1024 &&
  !['.', '..', '__proto__', 'constructor', 'prototype'].includes(id) && !/[/\\:\u0000-\u001f]/u.test(id);

function nested(parent, child) {
  const path = relative(parent, child);
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep));
}

async function stat(path) {
  try { return await lstat(path); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

export function storageAdapter(raw) {
  if (typeof raw?.list !== 'function') throw problem('archive-unavailable', 501);

  async function inventory() {
    const entries = await raw.list();
    if (!Array.isArray(entries)) throw problem('inventory-invalid', 503);
    const rows = new Map();
    for (const entry of entries) {
      const header = entry?.header ?? entry;
      if (!validId(header?.id) || rows.has(header.id)) throw problem('inventory-invalid', 503);
      rows.set(header.id, { header, location: entry?.header ? entry.location : undefined });
    }
    return rows;
  }

  async function locate(row) {
    // Some providers expose a location directly on a list snapshot. Older
    // JSONL providers derive their exact append path from the Host header.
    if (row.location) return row.location;
    if (typeof raw.locate === 'function') return raw.locate(row.header);
    if (typeof raw.stat === 'function') {
      const snapshot = await raw.stat(row.header.id);
      if (snapshot?.header?.id === row.header.id) return snapshot.location;
    }
  }

  async function title(row) {
    if (typeof row.header.title === 'string' && row.header.title.trim()) return row.header.title;
    const id = row.header.id;
    if (typeof raw.readTitle === 'function') return raw.readTitle(id);
    let events;
    if (typeof raw.inspect === 'function') {
      events = (await raw.inspect(id))?.events;
    } else if (typeof raw.open === 'function') {
      const reader = await raw.open(id, 'read');
      if (!reader) return;
      try {
        const result = await reader.read();
        events = Array.isArray(result) ? result : result?.events;
      } finally { await reader.close(); }
    }
    if (!Array.isArray(events)) return;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i];
      if (event?.type === 'session/title' && typeof event.data?.title === 'string') return event.data.title;
    }
  }

  return { inventory, locate, title, canLocate: typeof raw.locate === 'function' || typeof raw.stat === 'function' };
}

async function directoryFor(location, id) {
  if (location?.kind !== 'jsonl') throw problem('storage-unsupported', 501);
  const file = location.path;
  if (typeof file !== 'string' || file.includes('\0') || !isAbsolute(file) || normalize(file) !== file ||
      !logName.test(basename(file)) || basename(dirname(file)) !== id) {
    throw problem('storage-unsafe');
  }
  const folder = dirname(file);
  const projectFolder = dirname(folder);
  const storageFolder = dirname(projectFolder);
  for (const ancestor of new Set([storageFolder, projectFolder, folder])) {
    const details = await stat(ancestor);
    if (details && !details.isDirectory()) throw problem('storage-unsafe');
    if (!details && ancestor === folder) return { exists: false, folder };
  }
  const canonical = await realpath(folder);
  if (basename(canonical) !== id) throw problem('storage-unsafe');
  // Inspect all committed generations. Some releases report a prospective
  // append filename even when the only log is an older compressed generation.
  let logs = 0;
  for (const entry of await readdir(canonical, { withFileTypes: true })) {
    if (!logName.test(entry.name)) continue;
    if (!entry.isFile()) throw problem('storage-unsafe');
    logs += 1;
  }
  return { exists: true, folder: canonical, logs };
}

export async function verifyDirectories(storage, inventory, targetIds, { resuming = false } = {}) {
  const targets = new Set(targetIds);
  const directories = new Map();
  const occupied = new Map();
  for (const [id, row] of inventory) {
    const location = await storage.locate(row);
    if (!location && !targets.has(id)) continue;
    const directory = await directoryFor(location, id);
    if (!directory.exists) {
      if (targets.has(id) && !resuming) throw problem('session-missing');
      continue;
    }
    if (occupied.has(directory.folder)) throw problem('storage-unsafe');
    occupied.set(directory.folder, id);
    if (targets.has(id)) {
      if (directory.logs === 0 && !resuming) throw problem('session-missing');
      directories.set(id, directory.folder);
    }
  }
  for (const [id, folder] of directories) {
    for (const [other, otherId] of occupied) {
      if (otherId !== id && (nested(folder, other) || nested(other, folder))) throw problem('storage-unsafe');
    }
  }
  if (!resuming && directories.size !== targets.size) throw problem('session-missing');
  return directories;
}

export async function removeDirectory(folder) {
  if (!folder) return;
  const details = await stat(folder);
  if (!details) return;
  if (!details.isDirectory() || await realpath(folder) !== folder) throw problem('storage-unsafe');
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 60 });
  if (await stat(folder)) throw problem('storage-delete-incomplete');
}
