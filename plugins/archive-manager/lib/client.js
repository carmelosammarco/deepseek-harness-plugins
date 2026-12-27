window.__ModuleLoader__.load({
  id: 'dsh-archive-management-local',
  factory(require) {
    const { createElement: h, Fragment, useEffect, useId, useRef, useState } = require('react');
    const namespace = 'settings.archive-management-local';
    const path = '/plugins/dsh-archive-management-local';
    const en = {
      title: 'Archive Management', intro: 'Review archived conversations and remove the ones you no longer need.',
      archive: 'Archived chats', search: 'Search archived chats', workspaces: 'All workspaces', ungrouped: 'Ungrouped',
      refresh: 'Refresh archive', select: 'Select visible', selected: 'selected', remove: 'Delete selected',
      all: 'Delete all archived chats', trash: 'Delete archived chat', cancel: 'Cancel', confirm: 'Delete permanently',
      warning: 'This permanently removes the local conversation data. It cannot be undone.',
      confirmTitle: 'Delete archived chats?', oneTitle: 'Delete archived chat?', resumeTitle: 'Resume deletion?',
      contain: 'Associated subagent sessions', more: 'more', pending: 'Pending deletions', retry: 'Review and retry',
      retryIntro: 'Continue removing the sessions included in the original confirmation.',
      empty: 'The archive is empty', emptyText: 'Chats you archive in Harness will appear here.',
      noMatches: 'No conversations match your filters.', reset: 'Clear filters', loading: 'Loading your archive…',
      missing: 'Session storage unavailable', done: 'Sessions deleted', remaining: 'sessions remaining',
      error: 'The operation could not be completed.', partial: 'Deletion paused.',
      readonly: 'This storage backend does not expose deletable JSONL session files.',
      denied: 'Open Harness as the owner and refresh the archive.',
      host: 'This version of Harness does not provide the required archive controls.',
      activity: 'Stop any work in the selected chats or their subagents and try again.',
      open: 'Harness could not release an open session. Restart Harness and retry before reopening it.',
      changed: 'The archive changed. Refresh it and review the selection again.',
      unsafe: 'Harness could not verify the storage location for this selection.',
      unavailable: 'Some archive entries have no available session data. You can still delete individual available chats.',
    };
    const it = {
      title: 'Archive Management', intro: 'Rivedi le conversazioni archiviate ed elimina quelle che non ti servono più.',
      archive: 'Chat archiviate', search: 'Cerca nelle chat archiviate', workspaces: 'Tutti i workspace', ungrouped: 'Senza workspace',
      refresh: 'Aggiorna archivio', select: 'Seleziona visibili', selected: 'selezionate', remove: 'Elimina selezionate',
      all: 'Elimina tutte le chat archiviate', trash: 'Elimina chat archiviata', cancel: 'Annulla', confirm: 'Elimina definitivamente',
      warning: 'L’eliminazione rimuove definitivamente i dati locali delle conversazioni. Non può essere annullata.',
      confirmTitle: 'Eliminare le chat archiviate?', oneTitle: 'Eliminare la chat archiviata?', resumeTitle: 'Riprendere l’eliminazione?',
      contain: 'Sessioni dei subagenti associate', more: 'altre', pending: 'Eliminazioni in sospeso', retry: 'Rivedi e riprova',
      retryIntro: 'Riprendi l’eliminazione delle sessioni incluse nella conferma originale.',
      empty: 'L’archivio è vuoto', emptyText: 'Le chat che archivi in Harness compariranno qui.',
      noMatches: 'Nessuna conversazione corrisponde ai filtri.', reset: 'Azzera filtri', loading: 'Caricamento archivio…',
      missing: 'Dati della sessione non disponibili', done: 'Sessioni eliminate', remaining: 'sessioni rimanenti',
      error: 'Impossibile completare l’operazione.', partial: 'Eliminazione in sospeso.',
      readonly: 'Questo backend non espone file di sessione JSONL eliminabili.',
      denied: 'Accedi come proprietario di Harness e aggiorna l’archivio.',
      host: 'Questa versione di Harness non espone i controlli richiesti per l’archivio.',
      activity: 'Ferma le attività delle chat selezionate o dei loro subagenti e riprova.',
      open: 'Harness non riesce a rilasciare una sessione aperta. Riavvia Harness e riprova prima di riaprirla.',
      changed: 'L’archivio è cambiato. Aggiornalo e rivedi la selezione.',
      unsafe: 'Harness non ha potuto verificare il percorso dei dati per questa selezione.',
      unavailable: 'Alcune voci non hanno dati disponibili. Puoi ancora eliminare singolarmente le altre chat.',
    };

    const paths = {
      archive: 'M4 8h16M6 8v11a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8M4 4h16v4H4zM10 12h4',
      search: 'M20 20l-4-4m-1.5-1.5a6 6 0 1 1 0-8.5 6 6 0 0 1 0 8.5Z',
      trash: 'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',
      refresh: 'M20 10a8 8 0 1 0-1 7m1-12v5h-5',
      chat: 'M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z',
      warning: 'M12 8v5m0 3h.01M10.4 4.5 3 17.5A1.7 1.7 0 0 0 4.5 20h15a1.7 1.7 0 0 0 1.5-2.5l-7.5-13a1.8 1.8 0 0 0-3.1 0Z',
    };
    const icon = (name, size = 18) => h('svg', {
      width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
    }, h('path', { d: paths[name] }));

    const css = `
      .arc-management {
        --arc-accent: var(--dsw-alias-state-business-primary,#525ac2);
        --arc-danger: var(--dsw-alias-state-error-primary,#a02236);
        --arc-line: var(--dsw-alias-border-l2,#e2e4ef);
        --arc-panel: var(--dsw-alias-bg-layer-1,#fff);
        --arc-muted: var(--dsw-alias-label-secondary,#5c6072);
        --arc-fill: var(--dsw-alias-bg-layer-2,#f6f7fb);
        display:grid; gap:16px; width:100%; min-width:0; color:inherit; font-family:inherit;
      }
      .arc-management * { box-sizing:border-box; }
      .arc-management :is(button,input,select) { font:inherit; }
      .arc-management :is(button,input,select):focus-visible { outline:2px solid var(--arc-accent); outline-offset:3px; }
      .arc-management :is(h2,h3,p,ul) { margin:0; }
      .arc-management button { border:1px solid var(--arc-line); border-radius:9px; color:inherit; background:var(--arc-panel);
        display:inline-flex; gap:7px; align-items:center; justify-content:center; cursor:pointer; min-height:36px; padding:6px 11px; }
      .arc-management button:hover:enabled { background:var(--arc-fill); }
      .arc-management button:disabled { cursor:default; opacity:.52; }
      .arc-management button.arc-danger { color:var(--arc-danger); }
      .arc-management button.arc-danger:hover:enabled { background:color-mix(in srgb,var(--arc-danger) 10%,var(--arc-panel)); }
      .arc-management .arc-icon-button { width:36px; padding:0; flex:none; }
      .arc-management .arc-hero { display:flex; align-items:center; gap:14px; padding:18px;
        border:1px solid var(--arc-line); border-radius:15px; background:var(--arc-panel);
        background:linear-gradient(120deg,color-mix(in srgb,var(--arc-accent) 11%,var(--arc-panel)),var(--arc-panel) 85%); }
      .arc-management .arc-mark { display:grid; place-items:center; border-radius:11px; color:var(--arc-accent);
        background:var(--arc-fill); background:color-mix(in srgb,var(--arc-accent) 13%,var(--arc-panel)); width:44px; height:44px; flex:none; }
      .arc-management .arc-hero h2 { font-size:1.24em; line-height:1.25; margin-bottom:4px; }
      .arc-management .arc-hero p { color:var(--arc-muted); }
      .arc-management .arc-search { display:flex; align-items:center; flex:1 1 194px; gap:8px; min-width:0; padding:0 10px;
        min-height:36px; color:var(--arc-muted); border:1px solid var(--arc-line); border-radius:9px; background:var(--arc-panel); }
      .arc-management .arc-search:focus-within { outline:2px solid var(--arc-accent); outline-offset:1px; }
      .arc-management .arc-search input { width:100%; min-width:0; padding:6px 0; border:0; background:transparent; color:inherit; outline:none; }
      .arc-management select { max-width:100%; min-height:36px; padding:6px 9px; border-radius:9px;
        color:inherit; background:var(--arc-panel); border:1px solid var(--arc-line); }
      .arc-management .arc-bar { display:flex; align-items:center; flex-wrap:wrap; gap:9px; }
      .arc-management .arc-push { margin-inline-start:auto; }
      .arc-management .arc-card { border:1px solid var(--arc-line); border-radius:13px; background:var(--arc-panel); overflow:hidden; }
      .arc-management .arc-card-head { padding:11px 13px; border-bottom:1px solid var(--arc-line); background:var(--arc-fill); }
      .arc-management .arc-check { display:flex; gap:7px; align-items:center; min-width:0; cursor:pointer; }
      .arc-management input[type=checkbox] { width:16px; height:16px; accent-color:var(--arc-accent); flex:none; }
      .arc-management .arc-count { font-size:.86em; color:var(--arc-muted); font-variant-numeric:tabular-nums; }
      .arc-management ul { padding:0; list-style:none; }
      .arc-management .arc-row { min-width:0; display:flex; align-items:center; gap:10px; padding:9px 12px; }
      .arc-management .arc-row + .arc-row { border-top:1px solid var(--arc-line); }
      .arc-management .arc-row:has(input:checked) { background:color-mix(in srgb,var(--arc-accent) 8%,var(--arc-panel)); }
      .arc-management .arc-row .arc-check { flex:1; }
      .arc-management .arc-row .arc-chat-icon { color:var(--arc-muted); display:flex; }
      .arc-management .arc-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:550; }
      .arc-management .arc-title-wrap { display:grid; min-width:0; }
      .arc-management .arc-meta { display:block; color:var(--arc-muted); font-size:.84em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .arc-management .arc-row .arc-icon-button { border-color:transparent; background:transparent; }
      .arc-management .arc-empty { display:grid; gap:7px; justify-items:center; text-align:center; padding:27px 16px; color:var(--arc-muted); }
      .arc-management .arc-empty h3 { color:inherit; font-size:1em; }
      .arc-management .arc-note { padding:10px 12px; border-radius:9px; border:1px solid var(--arc-line); background:var(--arc-fill); }
      .arc-management .arc-note[data-tone=error] { color:var(--arc-danger); }
      .arc-management dialog { width:min(420px,calc(100vw - 32px)); max-width:none; padding:0; color:inherit;
        background:var(--arc-panel); border:1px solid var(--arc-line); border-radius:16px; box-shadow:0 22px 64px #0005; }
      .arc-management dialog::backdrop { background:#10142388; }
      .arc-management .arc-dialog-body { display:grid; gap:13px; padding:20px; }
      .arc-management .arc-dialog-body h3 { font-size:1.18em; }
      .arc-management .arc-dialog-body ul { padding:8px 10px; border-radius:8px; background:var(--arc-fill); overflow-wrap:anywhere; }
      .arc-management .arc-dialog-body li + li { margin-top:4px; }
      .arc-management .arc-dialog-actions { justify-content:flex-end; padding:12px 15px; border-top:1px solid var(--arc-line); }
      .arc-management button.arc-confirm { background:#a02236; color:#fff; border-color:transparent; }
      .arc-management button.arc-confirm:hover:enabled { background:#8b1b2e; }
      @media (max-width:540px) {
        .arc-management .arc-push { margin-inline-start:0; }
        .arc-management .arc-hero { padding:13px; }
        .arc-management .arc-chat-icon { display:none !important; }
      }
    `;

    async function api(route, options = {}) {
      const { signal, body } = options;
      const headers = { 'x-dsh-archive-management-local': '1' };
      if (body !== undefined) headers['content-type'] = 'application/json';
      const response = await fetch(path + route, {
        credentials: 'same-origin', cache: 'no-store', headers, signal,
        ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      });
      let payload;
      try { payload = await response.json(); }
      catch {
        const code = [401, 403].includes(response.status) ? 'forbidden' : 'archive-unavailable';
        throw Object.assign(new Error('invalid-response'), { code });
      }
      if (!response.ok) throw Object.assign(new Error('archive-operation'), { code: payload.error });
      return payload;
    }

    function message(t, code) {
      const messages = {
        'forbidden': 'denied', 'activity-unavailable': 'host',
        'storage-unsupported': 'readonly', 'storage-unsafe': 'unsafe', 'host-unsupported': 'host',
        'host-authentication-unsupported': 'host', 'archive-unavailable': 'host',
        'session-delete-running': 'activity', 'session-live-unsupported': 'open',
        'archive-changed': 'changed', 'session-missing': 'missing',
      };
      return messages[code] ? t(messages[code]) : t('error') + (code ? ' (' + code + ')' : '');
    }

    function Confirm({ t, plan, busy, close, submit }) {
      const titleId = useId();
      const dialog = useRef(null);
      const cancel = useRef(null);
      useEffect(() => {
        const node = dialog.current;
        const trigger = document.activeElement;
        node.showModal();
        cancel.current.focus();
        return () => {
          if (node.open) node.close();
          if (trigger?.isConnected && !trigger.disabled) trigger.focus();
        };
      }, []);
      const titles = plan.retry ? plan.retry.titles : plan.rows.slice(0, 4).map(row => row.title);
      return h('dialog', { ref: dialog, 'aria-labelledby': titleId, onCancel(event) {
        event.preventDefault();
        if (!busy) close();
      } },
      h('div', { className: 'arc-dialog-body' },
        h('div', { className: 'arc-mark' }, icon('warning', 22)),
        h('h3', { id: titleId }, t(plan.retry ? 'resumeTitle' : plan.rows.length === 1 ? 'oneTitle' : 'confirmTitle')),
        plan.retry && h('p', null, t('retryIntro')),
        h('ul', null, titles.map((title, i) => h('li', { key: i }, title)),
          !plan.retry && plan.rows.length > titles.length &&
            h('li', { className: 'arc-count' }, '+ ' + (plan.rows.length - titles.length) + ' ' + t('more'))),
        !plan.retry && plan.subagentCount > 0 && h('p', null, t('contain') + ' · ' + plan.subagentCount),
        h('p', { className: 'arc-count' }, t('warning'))),
      h('div', { className: 'arc-dialog-actions arc-bar' },
        h('button', { type: 'button', ref: cancel, disabled: busy, onClick: close }, t('cancel')),
        h('button', { type: 'button', className: 'arc-confirm', disabled: busy, onClick: submit }, icon('trash'), t('confirm'))));
    }

    const sessionsBody = rows => rows.map(({ id, createdAt }) => ({ id, createdAt }));

    function Page({ t, refreshHost }) {
      const [archive, setArchive] = useState(null);
      const [query, setQuery] = useState('');
      const [workspace, setWorkspace] = useState('');
      const [selection, setSelection] = useState(new Set());
      const [busy, setBusy] = useState(true);
      const [notice, setNotice] = useState(null);
      const [plan, setPlan] = useState(null);
      const locked = useRef(true);
      const toggleVisible = useRef(null);
      const emptyWorkspace = '0';
      const keyOf = row => row.workspaceId === null ? emptyWorkspace : '1' + row.workspaceId;
      const rows = archive?.sessions ?? [];
      const workspaces = [...new Map(rows.map(row => [keyOf(row), row.workspace || t('ungrouped')]))]
        .sort((a, b) => a[1].localeCompare(b[1]));
      const filter = query.trim().toLocaleLowerCase();
      const visible = rows.filter(row => (!workspace || keyOf(row) === workspace) &&
        (!filter || [row.title, row.workspace].some(text => text?.toLocaleLowerCase().includes(filter))));
      const selectable = visible.filter(row => row.createdAt !== null);
      const chosen = rows.filter(row => selection.has(row.id) && row.createdAt !== null);
      const checked = selectable.length > 0 && selectable.every(row => selection.has(row.id));
      const readOnly = !archive || archive.deletionUnavailable !== null;
      const hasMissing = rows.some(row => row.createdAt === null);

      async function refresh(signal) {
        const result = await api('/state', { signal });
        if (signal?.aborted) return;
        setArchive(result);
        setSelection(new Set());
        setWorkspace(previous => previous && result.sessions.some(row => keyOf(row) === previous) ? previous : '');
      }

      useEffect(() => {
        const loading = new AbortController();
        refresh(loading.signal)
          .catch(error => { if (!loading.signal.aborted) setNotice({ text: message(t, error.code), error: true }); })
          .finally(() => { if (!loading.signal.aborted) { locked.current = false; setBusy(false); } });
        return () => loading.abort();
      }, []);

      useEffect(() => {
        if (toggleVisible.current) toggleVisible.current.indeterminate = !checked && selectable.some(row => selection.has(row.id));
      }, [checked, selectable, selection]);

      async function run(action) {
        if (locked.current) return;
        locked.current = true;
        setBusy(true);
        setNotice(null);
        try { await action(); }
        catch (error) { setNotice({ text: message(t, error.code), error: true }); }
        finally { locked.current = false; setBusy(false); }
      }

      function review(picked, all = false) {
        return run(async () => {
          const result = await api('/preview', { body: { sessions: sessionsBody(picked), all } });
          setPlan({ rows: picked, all, fingerprint: result.fingerprint, subagentCount: result.subagentCount });
        });
      }

      function commit() {
        return run(async () => {
          try {
            const result = plan.retry
              ? await api('/retry', { body: { jobId: plan.retry.jobId, permanent: true } })
              : await api('/delete', { body: { sessions: sessionsBody(plan.rows), all: plan.all,
                fingerprint: plan.fingerprint, permanent: true } });
            let text = t('done') + ' · ' + result.deleted.length;
            if (result.failed.length) text += '  ' + t('partial') + ' ' + message(t, result.failed[0].reason);
            setNotice({ text, error: result.failed.length > 0 });
          } finally {
            setPlan(null);
            await Promise.allSettled([refresh().catch(() => setArchive(null)), refreshHost()]);
          }
        });
      }

      function select(ids, enabled) {
        setSelection(previous => {
          const next = new Set(previous);
          for (const id of ids) {
            if (enabled) next.add(id);
            else next.delete(id);
          }
          return next;
        });
      }

      return h('section', { className: 'arc-management', 'aria-label': t('title'), 'aria-busy': busy },
        h('style', null, css),
        h('header', { className: 'arc-hero' },
          h('div', { className: 'arc-mark' }, icon('archive', 24)),
          h('div', null, h('h2', null, t('title')), h('p', null, t('intro')))),
        h('div', { className: 'arc-bar' },
          h('label', { className: 'arc-search' }, icon('search'),
            h('input', { type: 'search', value: query, 'aria-label': t('search'), placeholder: t('search'),
              onChange: event => setQuery(event.target.value) })),
          workspaces.length > 1 && h('select', { value: workspace, 'aria-label': t('workspaces'),
            onChange: event => setWorkspace(event.target.value) },
          h('option', { value: '' }, t('workspaces')),
          workspaces.map(([key, title]) => h('option', { key, value: key }, title))),
          h('button', { className: 'arc-icon-button', type: 'button', title: t('refresh'), 'aria-label': t('refresh'),
            disabled: busy, onClick: () => run(() => refresh()) }, icon('refresh'))),
        notice && h('p', { className: 'arc-note', role: 'status', 'data-tone': notice.error ? 'error' : 'success' }, notice.text),
        archive?.deletionUnavailable && h('p', { className: 'arc-note', role: 'status' }, message(t, archive.deletionUnavailable)),
        hasMissing && !readOnly && h('p', { className: 'arc-note' }, t('unavailable')),
        !archive && busy && h('p', { role: 'status' }, t('loading')),
        archive && h('div', { className: 'arc-card' },
          h('div', { className: 'arc-card-head arc-bar' },
            h('label', { className: 'arc-check' },
              h('input', { type: 'checkbox', ref: toggleVisible, checked,
                disabled: busy || readOnly || !selectable.length,
                onChange: event => select(selectable.map(row => row.id), event.target.checked) }),
              t('select')),
            h('span', { className: 'arc-count' }, chosen.length ? chosen.length + ' ' + t('selected') :
              visible.length + (visible.length !== rows.length ? ' / ' + rows.length : '') + ' · ' + t('archive')),
            h('button', { className: 'arc-push arc-danger', disabled: busy || readOnly || !chosen.length,
              type: 'button', onClick: () => review(chosen) }, icon('trash'), t('remove'))),
          visible.length ? h('ul', null, visible.map(row => {
            const label = t('trash') + ' · ' + row.title;
            const meta = row.createdAt === null ? t('missing') :
              [row.workspace ?? t('ungrouped'), new Date(row.createdAt).toLocaleDateString()].join(' · ');
            const disabled = busy || readOnly || row.createdAt === null;
            return h('li', { className: 'arc-row', key: row.id },
              h('label', { className: 'arc-check' },
                h('input', { type: 'checkbox', checked: selection.has(row.id), disabled, 'aria-label': row.title,
                  onChange: event => select([row.id], event.target.checked) }),
                h('span', { className: 'arc-chat-icon' }, icon('chat')),
                h('span', { className: 'arc-title-wrap' },
                  h('span', { className: 'arc-title', title: row.title }, row.title),
                  h('span', { className: 'arc-meta', title: meta }, meta))),
              h('button', { className: 'arc-icon-button arc-danger', type: 'button', disabled,
                'aria-label': label, title: label, onClick: () => review([row]) }, icon('trash')));
          })) : h('div', { className: 'arc-empty' }, icon(rows.length ? 'search' : 'archive', 26),
            h('h3', null, t(rows.length ? 'noMatches' : 'empty')),
            rows.length
              ? h('button', { type: 'button', onClick: () => { setQuery(''); setWorkspace(''); } }, t('reset'))
              : h('p', null, t('emptyText')))),
        !!rows.length && h('div', { className: 'arc-bar' },
          h('button', { className: 'arc-danger arc-push', type: 'button', disabled: busy || readOnly || hasMissing,
            onClick: () => review(rows, true) }, icon('trash'), t('all'))),
        !!archive?.pending.length && h(Fragment, null, h('h3', null, t('pending')),
          h('ul', { className: 'arc-card' }, archive.pending.map(job => h('li', { className: 'arc-row', key: job.jobId },
            h('span', { className: 'arc-title-wrap' },
              h('span', { className: 'arc-title', title: job.titles.join(', ') }, job.titles.join(', ')),
              h('span', { className: 'arc-meta' }, job.remaining + ' ' + t('remaining'))),
            h('button', { type: 'button', className: 'arc-push', disabled: busy || readOnly,
              onClick: () => setPlan({ retry: job }) }, t('retry')))))),
        plan && h(Confirm, { t, plan, busy, close: () => setPlan(null), submit: commit }));
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(namespace, { en, it }), namespace);
      const t = ctx.locale.bind(namespace);
      const refreshHost = () => Promise.allSettled(['sessions', 'workspaces'].map(service =>
        Promise.resolve().then(() => ctx.get(service)?.refresh?.())));
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section', id: 'archive-management-local', order: 30,
        label: () => t('title'), locale: namespace, inject: () => ({ t, refreshHost }),
      }, Page));
    }

    return { apply, inject: ['slots', 'locale'] };
  },
});
