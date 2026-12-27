window.__ModuleLoader__.load({
  id: '@local/composio-platform',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React
    const endpoint = '/api/composio-platform/settings'
    const names = { github: 'GitHub', dropbox: 'Dropbox', googledrive: 'Google Drive', gmail: 'Gmail' }
    const statuses = {
      ACTIVE: 'Attivo', EXPIRED: 'Scaduto', FAILED: 'Non riuscito', DISABLED: 'Disabilitato',
      INITIATED: 'In attesa', INITIALIZING: 'In attesa', REVOKED: 'Revocato',
    }

    const css = `
      .dsh-composio {
        --cp-line: var(--dsw-alias-line, color-mix(in srgb, currentColor 19%, transparent));
        --cp-bg: color-mix(in srgb, currentColor 5%, transparent);
        --cp-mint: #a7f3d9;
        --cp-green: #12604e;
        display: grid; gap: 16px; max-width: 860px; min-width: 0;
      }
      .dsh-composio * { box-sizing: border-box; }
      .dsh-composio h2, .dsh-composio h3, .dsh-composio p { margin: 0; }
      .dsh-composio h2 { font-size: clamp(24px, 3.8vw, 35px); letter-spacing: -.045em; line-height: 1.12; }
      .dsh-composio h3 { font-size: 15px; font-weight: 680; }
      .dsh-composio .cp-small { font-size: 12px; line-height: 1.55; opacity: .8; overflow-wrap: anywhere; }
      .dsh-composio .cp-hero {
        display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap;
        padding: 21px 23px; border-radius: 16px; color: #f1fff9;
        background: radial-gradient(ellipse at 93% -35%, #246e63, transparent 75%), #162f2e;
      }
      .dsh-composio .cp-hero p { margin-top: 6px; }
      .dsh-composio .cp-hero .cp-small { opacity: .9; }
      .dsh-composio .cp-pill {
        display: inline-flex; align-items: center; gap: 6px; color: var(--cp-mint);
        padding: 5px 8px; border: 1px solid #ffffff3d; border-radius: 999px;
        font-size: 11px; font-weight: 650; white-space: nowrap;
      }
      .dsh-composio .cp-pill::before {
        content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor;
      }
      .dsh-composio .cp-heading, .dsh-composio .cp-actions {
        display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px;
      }
      .dsh-composio .cp-heading { justify-content: space-between; }
      .dsh-composio .cp-form, .dsh-composio .cp-app, .dsh-composio .cp-empty {
        border: 1px solid var(--cp-line); border-radius: 13px;
      }
      .dsh-composio .cp-form, .dsh-composio .cp-empty { padding: 15px; }
      .dsh-composio .cp-form { display: grid; gap: 12px; }
      .dsh-composio .cp-form .cp-small { margin-top: 4px; }
      .dsh-composio .cp-fields {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(min(190px, 100%), 1fr)); gap: 10px;
      }
      .dsh-composio label { display: grid; gap: 5px; font-size: 12px; font-weight: 640; }
      .dsh-composio input, .dsh-composio select {
        width: 100%; color: inherit; background: var(--cp-bg); border: 1px solid var(--cp-line);
        border-radius: 8px; padding: 8px 10px; font: inherit; font-weight: 500;
      }
      .dsh-composio button {
        border: 1px solid var(--cp-line); border-radius: 8px; padding: 7px 10px;
        font: inherit; font-size: 12px; font-weight: 640; line-height: 1.25;
        color: inherit; background: transparent; cursor: pointer;
      }
      .dsh-composio button:hover:enabled { background: var(--cp-bg); }
      .dsh-composio button:disabled { opacity: .52; cursor: default; }
      .dsh-composio .cp-primary { color: white; background: var(--cp-green); border-color: transparent; }
      .dsh-composio .cp-primary:hover:enabled { color: white; background: #0e4e40; }
      .dsh-composio :is(button,input,select):focus-visible { outline: 2px solid #278e75; outline-offset: 3px; }
      .dsh-composio .cp-apps { display: grid; gap: 9px; }
      .dsh-composio .cp-app {
        display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center;
        gap: 12px; padding: 12px 14px;
      }
      .dsh-composio .cp-identity { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 10px; }
      .dsh-composio .cp-icon {
        display: grid; place-items: center; width: 37px; height: 37px;
        border-radius: 11px; background: var(--cp-bg); border: 1px solid var(--cp-line);
        font-size: 12px; font-weight: 750;
      }
      .dsh-composio .cp-icon[data-app=dropbox] { background: #e8f1ff; color: #154eac; }
      .dsh-composio .cp-icon[data-app=github] { background: #272d35; color: #fff; }
      .dsh-composio .cp-test { grid-column: 1 / -1; }
      .dsh-composio .cp-account { grid-column: 1 / -1; max-width: 340px; }
      .dsh-composio button.cp-switch {
        display: inline-flex; align-items: center; gap: 7px; padding: 4px 0;
        border: 0; background: transparent;
      }
      .dsh-composio button.cp-switch:hover:enabled { background: transparent; }
      .dsh-composio .cp-track {
        display: inline-flex; align-items: center; width: 34px; height: 21px;
        padding: 3px; border-radius: 999px;
        background: color-mix(in srgb, currentColor 13%, transparent); border: 1px solid var(--cp-line);
      }
      .dsh-composio .cp-track::after {
        content: ''; width: 13px; height: 13px; border-radius: 50%; background: currentColor;
        transition: transform 120ms ease;
      }
      .dsh-composio button[aria-checked=true] .cp-track { background: var(--cp-green); color: white; }
      .dsh-composio button[aria-checked=true] .cp-track::after { transform: translateX(12px); }
      .dsh-composio .cp-alert { padding: 9px 12px; border-inline-start: 3px solid #c86831; background: var(--cp-bg); }
      .dsh-composio .cp-verified { border-inline-start: 3px solid #339779; padding-inline-start: 8px; }
      @media (max-width: 560px) {
        .dsh-composio .cp-app { grid-template-columns: minmax(0, 1fr); }
      }
      @media (prefers-reduced-motion: reduce) { .dsh-composio .cp-track::after { transition: none; } }
    `

    async function request(body, signal) {
      const response = await fetch(endpoint, body ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-dsh-composio-platform': '1' },
        body: JSON.stringify(body),
        signal,
      } : { signal })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data) throw new Error(data?.error || 'DeepSeek Harness non ha risposto (' + response.status + ').')
      return data
    }

    function ConnectForm({ userId, connected, busy, onSave, onCancel, onDisconnect }) {
      const [key, setKey] = useState('')
      const [user, setUser] = useState(userId)
      const [confirmDisconnect, setConfirmDisconnect] = useState(false)
      return h('form', {
        className: 'cp-form',
        onSubmit: async event => {
          event.preventDefault()
          if (await onSave({ action: 'connect', userId: user, apiKey: key })) setKey('')
        },
      },
      h('div', null,
        h('h3', null, connected ? 'Modifica collegamento' : 'Collega il progetto'),
        h('p', { className: 'cp-small' }, 'Usa la chiave del progetto Platform e lo User ID associato agli account.'),
      ),
      h('div', { className: 'cp-fields' },
        h('label', null, 'Chiave API di progetto', h('input', {
          type: 'password', required: true, autoComplete: 'off', spellCheck: false, value: key, disabled: busy,
          onChange: event => setKey(event.target.value),
        })),
        h('label', null, 'User ID', h('input', {
          required: true, autoComplete: 'off', spellCheck: false, value: user, disabled: busy,
          onChange: event => setUser(event.target.value),
        })),
      ),
      h('div', { className: 'cp-actions' },
        h('button', { type: 'submit', className: 'cp-primary', disabled: busy }, busy ? 'Attendi…' : 'Salva e carica le app'),
        connected && h('button', { type: 'button', disabled: busy, onClick: onCancel }, 'Annulla'),
        connected && h('button', {
          type: 'button', disabled: busy, onClick: () => setConfirmDisconnect(true),
        }, 'Scollega da DeepSeek'),
      ),
      confirmDisconnect && h('div', { className: 'cp-alert' },
        h('p', { className: 'cp-small' }, 'Rimuovere la chiave salvata e spegnere tutte le app in questo plugin?'),
        h('button', { type: 'button', disabled: busy, onClick: onDisconnect }, 'Conferma scollegamento'),
      ),
      )
    }

    function AppRow({ app, busy, verification, onToggle, onTest }) {
      const label = Object.hasOwn(names, app.slug) ? names[app.slug] : app.slug.replace(/[_-]/g, ' ')
      const enabled = !!app.enabledId
      const active = app.accounts.filter(account => account.status === 'ACTIVE')
      const [choice, setChoice] = useState('')
      const selected = app.enabledId || (active.some(a => a.id === choice) ? choice : active[0]?.id)
      const account = app.accounts.find(item => item.id === selected) || app.accounts[0]
      const status = statuses[account.status] || 'Da verificare'
      return h('article', { className: 'cp-app' },
        h('div', { className: 'cp-identity' },
          h('span', { className: 'cp-icon', 'data-app': app.slug, 'aria-hidden': true }, label.slice(0, 2).toUpperCase()),
          h('div', null,
            h('h3', null, label),
            h('p', { className: 'cp-small' }, account.label + ' · ' + status),
          ),
        ),
        h('div', { className: 'cp-actions' },
          app.canTest && enabled && h('button', { type: 'button', disabled: busy, onClick: () => onTest(app.slug) }, 'Verifica'),
          h('button', {
            type: 'button', className: 'cp-switch', role: 'switch', 'aria-checked': enabled,
            'aria-label': label + ' disponibile in DeepSeek', disabled: busy || !selected,
            onClick: () => onToggle(app.slug, enabled ? null : selected),
          },
          h('span', { className: 'cp-track', 'aria-hidden': true }),
          enabled ? 'Attiva' : 'Spenta',
          ),
        ),
        active.length > 1 && h('label', { className: 'cp-account' }, 'Account da usare',
          h('select', {
            value: selected, disabled: busy, onChange: event => {
              setChoice(event.target.value)
              if (enabled) onToggle(app.slug, event.target.value)
            },
          }, active.map(a => h('option', { key: a.id, value: a.id }, a.label))),
        ),
        verification && h('p', {
          role: 'status', className: 'cp-small cp-test ' + (verification.ok ? 'cp-verified' : 'cp-alert'),
        }, verification.message),
      )
    }

    function Panel() {
      const [data, setData] = useState(null)
      const [editing, setEditing] = useState(false)
      const [busy, setBusy] = useState(true)
      const [error, setError] = useState('')
      const [verified, setVerified] = useState({})
      const [notice, setNotice] = useState('')

      useEffect(() => {
        const controller = new AbortController()
        request(null, controller.signal).then(result => setData(result))
          .catch(err => { if (!controller.signal.aborted) setError(err.message) })
          .finally(() => { if (!controller.signal.aborted) setBusy(false) })
        return () => controller.abort()
      }, [])

      async function change(body) {
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const result = await request(body)
          setData(result)
          if (body.action === 'connect' || body.action === 'disconnect') {
            setEditing(false)
            setVerified({})
          }
          if (body.action === 'refresh') {
            setVerified({})
            setNotice('Elenco aggiornato.')
          }
          if (body.action === 'set') {
            setVerified(previous => ({ ...previous, [body.slug]: undefined }))
          }
          return true
        } catch (error) {
          setError(error.message)
          return false
        } finally {
          setBusy(false)
        }
      }

      async function verify(slug) {
        setBusy(true)
        setNotice('')
        setVerified(previous => ({ ...previous, [slug]: { ok: false, message: 'Verifica in corso…' } }))
        try {
          await request({ action: 'test', slug })
          setVerified(previous => ({ ...previous, [slug]: { ok: true, message: 'Lettura di prova riuscita.' } }))
        } catch (error) {
          setVerified(previous => ({ ...previous, [slug]: { ok: false, message: error.message } }))
        } finally {
          setBusy(false)
        }
      }

      const connected = !!data?.connected
      const apps = data?.apps ?? []
      const enabledCount = apps.filter(app => app.enabledId).length
      return h('section', { className: 'dsh-composio', 'aria-label': 'Composio Platform' },
        h('style', null, css),
        h('header', { className: 'cp-hero' },
          h('div', null,
            h('h2', null, 'Composio Platform'),
            h('p', { className: 'cp-small' }, 'Scegli quali app collegate può usare DeepSeek.'),
          ),
          connected && h('span', { className: 'cp-pill' }, enabledCount + (enabledCount === 1 ? ' app attiva' : ' app attive')),
        ),
        error && h('p', { className: 'cp-alert', role: 'alert' }, error),
        data?.warning && h('p', { className: 'cp-alert', role: 'status' }, data.warning),
        notice && h('p', { className: 'cp-small', role: 'status' }, notice),
        !data && busy && h('p', { className: 'cp-empty', role: 'status' }, 'Caricamento…'),
        !data && !busy && h('button', { type: 'button', onClick: () => change({ action: 'refresh' }) }, 'Riprova'),
        data && (!connected || editing) && h(ConnectForm, {
          userId: data.userId, connected, busy, onSave: change, onCancel: () => setEditing(false),
          onDisconnect: () => change({ action: 'disconnect' }),
        }),
        connected && h('div', { className: 'cp-heading' },
          h('div', null,
            h('h3', null, 'App collegate'),
            h('p', { className: 'cp-small' }, 'User ID · ' + data.userId),
          ),
          h('div', { className: 'cp-actions' },
            h('button', { type: 'button', disabled: busy, onClick: () => change({ action: 'refresh' }) }, 'Aggiorna'),
            !editing && h('button', { type: 'button', disabled: busy, onClick: () => setEditing(true) }, 'Modifica collegamento'),
          ),
        ),
        connected && !apps.length && h('p', { className: 'cp-empty' },
          'Nessuna app trovata. Verifica lo User ID e lo stato degli account in Composio Platform, poi scegli Aggiorna.'),
        !!apps.length && h('div', { className: 'cp-apps' }, apps.map(app =>
          h(AppRow, {
            key: app.slug, app, busy, verification: verified[app.slug],
            onToggle: (slug, accountId) => change({ action: 'set', slug, accountId }), onTest: verify,
          }),
        )),
        !!apps.length && h('p', { className: 'cp-small' },
          'Spegnere un’app la rimuove da DeepSeek. La connessione in Composio resta attiva.'),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'composio-platform', order: 55, label: 'Composio',
        }, Panel))
      },
    }
  },
})
