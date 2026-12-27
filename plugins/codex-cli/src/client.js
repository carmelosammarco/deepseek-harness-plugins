window.__ModuleLoader__.load({
  id: '@carmelosammarco/dsh-subagent-codex-cli',
  factory(require) {
    const React = require('react')
    const { Tag } = require('@deepseek-ai/dsh-client-ui-primitives')
    const { createElement: h } = React
    const CODEX_MODE = 'codex-cli-personale'
    const allowed = (preset, provider) => (preset === CODEX_MODE) === (provider === CODEX_MODE)

    const endpoint = '/api/codex-personale/catalog'
    async function requestCatalog(body) {
      const response = await fetch(endpoint, body ? {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-codex-panel': '1' },
        body: JSON.stringify(body),
      } : { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Catalogo non disponibile.')
      return data
    }

    let lastCheck = 0
    function checkPicker() {
      if (Date.now() - lastCheck < 30000) return
      lastCheck = Date.now()
      void requestCatalog({ picker: true }).catch(() => {})
    }

    const styles = `
      .cx-panel{--line:color-mix(in srgb,currentColor 14%,transparent);display:grid;gap:15px;font-size:13px;min-width:0;margin:12px 0 24px}
      .cx-panel *{box-sizing:border-box}
      .cx-panel .cx-flex{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
      .cx-panel .cx-head{background:radial-gradient(ellipse at 98% 0%,#304c79,transparent 70%),#151f33;color:#f5f8ff;padding:19px 21px;border-radius:15px;display:grid;gap:15px}
      .cx-panel strong{font-size:15px;font-weight:600}
      .cx-panel .cx-head strong{font-size:21px;letter-spacing:-.6px}
      .cx-panel small{font-size:12px;opacity:.76;line-height:1.55;overflow-wrap:anywhere}
      .cx-panel button,.cx-panel select{border:1px solid var(--line);border-radius:8px;padding:8px 12px;color:inherit;background:transparent;font:inherit;cursor:pointer;max-width:100%}
      .cx-panel select option{color:CanvasText;background:Canvas}
      .cx-panel .cx-head button{background:#e2ecff;color:#152944;font-weight:600}
      .cx-panel button:hover{filter:brightness(.93);border-color:currentColor}
      .cx-panel :disabled{opacity:.55;cursor:progress}
      .cx-panel label{display:flex;align-items:center;gap:7px;cursor:pointer}
      .cx-panel input{accent-color:#4472cd}
      .cx-panel .cx-list{border:1px solid var(--line);border-radius:13px;overflow:hidden}
      .cx-panel .cx-row{padding:11px 15px;gap:5px 12px}
      .cx-panel .cx-row+.cx-row{border-top:1px solid var(--line)}
      .cx-panel .cx-tag{font-size:11px;background:color-mix(in srgb,#4a8ffd 16%,transparent);padding:3px 7px;border-radius:6px;margin-left:8px}
      .cx-panel .cx-alert{border-left:3px solid #e8a44f;padding:8px 12px;background:color-mix(in srgb,#e8a44f 10%,transparent)}
      .cx-panel .cx-dot{color:#79e6c6;margin-right:6px}
      .cx-panel details{overflow-wrap:anywhere;line-height:1.7}
      .cx-panel summary{cursor:pointer;font-weight:550}
    `

    function Panel() {
      const [data, setData] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const [hidden, setHidden] = React.useState(false)
      const sequence = React.useRef(0)
      async function load(action) {
        const id = ++sequence.current
        setBusy(true)
        setError('')
        try {
          const next = await requestCatalog(action)
          if (id === sequence.current) setData(next)
        } catch (e) {
          if (id === sequence.current) setError(e.message)
        } finally {
          if (id === sequence.current) setBusy(false)
        }
      }
      React.useEffect(() => {
        void load({ picker: true })
        return () => { sequence.current++ }
      }, [])
      React.useEffect(() => {
        if (busy || !data?.automatic) return
        const timer = setInterval(() => { void load() }, 60000)
        return () => clearInterval(timer)
      }, [busy, data])
      const button = (text, action) => h('button', { type: 'button', disabled: busy, onClick: action }, text)
      if (!data) return h('div', { role: 'status' }, error || 'Lettura del catalogo Codex…',
        error && button('Riprova', () => load()))
      const visible = data.models.filter(m => !m.hidden)
      const active = data.active
      const tag = text => h('span', { className: 'cx-tag' }, text)
      const toggle = (label, checked, onChange) => h('label', null,
        h('input', { type: 'checkbox', checked, disabled: busy, onChange: e => onChange(e.target.checked) }), label)
      return h('section', { className: 'cx-panel', 'aria-label': 'Catalogo Codex' },
        h('style', null, styles),
        h('div', { className: 'cx-head' },
          h('div', { className: 'cx-flex' },
            h('strong', null, 'Codex CLI'),
            h('span', null, ['ChatGPT','Chiave API'].includes(data.account) && h('span', { className: 'cx-dot' }, '●'), data.account)),
          h('div', { className: 'cx-flex' },
            h('div', null, active ? active.label + ' · ' + (active.version || 'Versione sconosciuta') : 'CLI non disponibile',
              h('br'), h('small', { role: 'status' }, data.updated ? 'Ultima lettura · ' + new Date(data.updated).toLocaleString('it-IT') : 'In attesa del catalogo')),
            button(busy ? 'Aggiornamento…' : 'Aggiorna modelli', () => load({})))),
        (error || data.problem) && h('div', { className: 'cx-alert', role: 'alert' }, error || data.problem,
          data.updated ? ' È visualizzato l’ultimo catalogo valido.' : ''),
        h('div', { className: 'cx-flex' },
          h('label', { htmlFor: 'cx-source' }, 'Selezione CLI'),
          h('select', { id: 'cx-source', disabled: busy, value: data.selection,
            onChange: e => load({ selection: e.target.value }) },
            h('option', { value: 'auto' }, 'Automatica · più recente'),
            data.selection !== 'auto' && !data.options.some(o => o.id === data.selection) &&
              h('option', { value: data.selection }, 'CLI selezionata assente'),
            data.options.map(o => h('option', { key: o.id, value: o.id }, o.label + ' · ' + (o.version || 'Personalizzata'))))),
        h('div', { className: 'cx-flex' },
          toggle('Aggiornamento automatico', data.automatic, automatic => load({ automatic })),
          toggle('Mostra nascosti (' + (data.models.length - visible.length) + ')', hidden, setHidden)),
        h('strong', null, 'Modelli disponibili · ' + visible.length),
        hidden && h('small', null, 'Le voci nascoste sono consultabili qui. Nel selettore della chat compaiono solo i modelli visibili della CLI.'),
        h('div', { className: 'cx-list' }, (hidden ? data.models : visible).map(m =>
          h('div', { key: m.id, className: 'cx-flex cx-row', title: m.id },
            h('span', null, m.name, m.default && tag('Predefinito'), m.fresh && tag('NEW'), m.hidden && tag('Nascosto')),
            h('small', null, m.efforts.join(' · '))))),
        h('details', null, h('summary', null, 'Diagnostica'),
          h('div', null, 'Harness ', data.host, ' · Plugin 1.0.1'),
          data.options.map(o => h('div', { key: o.id }, o.label, ' · ', o.version || 'Versione sconosciuta',
            h('br'), h('small', null, o.path))),
          data.account === 'Accesso richiesto' && h('p', null, 'Esegui codex login nel Terminale e aggiorna i modelli.'),
          h('small', null, 'Il controllo legge lo stato di accesso locale. La disponibilità effettiva di ogni modello dipende dall’account.')))
    }

    // The toolbar and /model both use this session directory.
    // Keep its native selection, refresh, and reasoning behavior behind a filtered view.
    function filterDirectory(directory, preset) {
      let previous
      let previousMode
      let filtered
      function getSnapshot() {
        const snapshot = directory.store.getSnapshot()
        const mode = preset.getSnapshot()
        if (snapshot === previous && mode === previousMode) return filtered
        const permits = provider => allowed(mode, provider)
        const current = snapshot.current && permits(snapshot.current.provider) ? snapshot.current : null
        previous = snapshot
        previousMode = mode
        filtered = {
          ...snapshot,
          groups: snapshot.groups.filter(group => permits(group.id)),
          failures: snapshot.failures.filter(failure => permits(failure.id)),
          current,
          retainedEffort: current ? snapshot.retainedEffort : undefined,
          routable: current ? snapshot.routable : null,
          pending: snapshot.pending && permits(snapshot.pending.provider) ? snapshot.pending : null,
        }
        return filtered
      }
      return {
        store: {
          getSnapshot,
          subscribe(listener) {
            const stopModels = directory.store.subscribe(listener)
            const stopPreset = preset.subscribe(listener)
            return () => { stopModels(); stopPreset() }
          },
        },
        async load() {
          if (preset.getSnapshot() === CODEX_MODE) checkPicker()
          await directory.load()
          return getSnapshot()
        },
        async select(selection) {
          if (!allowed(preset.getSnapshot(), selection.provider)) {
            return { ok: false, error: {
              code: 'session/model-unavailable',
              message: 'Il modello non è disponibile nella modalità corrente.',
            } }
          }
          return directory.select(selection)
        },
      }
    }

    function installFilter(scope) {
      const resolver = scope.modelDirectories
      const sessions = scope.sessions
      const original = resolver.directoryFor
      if (typeof original !== 'function' || typeof sessions.binding !== 'function') return
      const directories = new WeakMap()

      function directoryFor(sessionId) {
        const directory = original.call(this, sessionId)
        if (!directory?.store?.getSnapshot || !directory.load || !directory.select) return directory
        const cached = directories.get(directory)
        if (cached) return cached
        const binding = sessions.binding(sessionId)
        if (!binding?.session?.projections?.faceOf) return directory
        const preset = binding.session.projections.faceOf('agentPreset')
        const view = filterDirectory(directory, preset)
        directories.set(directory, view)
        return view
      }

      scope.effect(() => {
        try { resolver.directoryFor = directoryFor } catch { return }
        return () => {
          if (resolver.directoryFor === directoryFor) resolver.directoryFor = original
        }
      }, 'codex-personale: mode-aware model picker')
    }

    function ModelLabel({ provider, model, placement, resolveText }) {
      const label = placement === 'option' ? model.name : provider.name + ' · ' + model.name
      const badge = model.badge && h(Tag, { tone: model.badge.tone }, resolveText(model.badge.text))
      return h('span', { title: label },
        placement === 'trigger' && badge ? h(React.Fragment, null, badge, ' ') : null,
        label,
        placement !== 'trigger' && badge ? h(React.Fragment, null, ' ', badge) : null,
      )
    }

    return {
      inject: ['slots', 'sessions', 'locale'],
      apply(ctx) {
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: '@carmelosammarco/dsh-subagent-codex-cli',
        }, Panel))
        ctx.inject(['modelDirectories'], installFilter)
        ctx.slots.inject('conversation.input.model.label', () => ctx.slots.register({
          name: 'conversation.input.model.label',
          inject: () => ({ resolveText: text => ctx.locale.resolveText(text) }),
        }, ModelLabel))
      },
    }
  },
})
