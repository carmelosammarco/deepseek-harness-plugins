window.__ModuleLoader__.load({
  id: '@local/openrouter-cost-tracker',
  factory(require) {
    const React = require('react')
    const { createElement: h, useEffect, useState } = React
    const ROUTE = '/api/openrouter-cost/report'
    const moneyFormat = new Intl.NumberFormat('it-IT', {
      style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: 2, maximumFractionDigits: 8,
    })
    const intFormat = new Intl.NumberFormat('it-IT')
    const timeFormat = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'short' })
    const layouts = [
      ['today', 'Oggi'], ['7', '7 giorni'], ['30', '30 giorni'], ['all', 'Tutto'],
    ]
    const sorters = {
      cost: (a, b) => b.charged - a.charged || b.estimated - a.estimated || b.calls - a.calls,
      input: (a, b) => b.inputTokens - a.inputTokens,
      output: (a, b) => b.outputTokens - a.outputTokens,
      activity: (a, b) => (b.lastActivity ?? '').localeCompare(a.lastActivity ?? ''),
    }

    const styles = `
      .ort { --ort-line: var(--dsw-alias-line, color-mix(in srgb, currentColor 18%, transparent)); --ort-tint: color-mix(in srgb, currentColor 5%, transparent); container-type:inline-size; display:grid; gap:17px; max-width:1100px; min-width:0; font-variant-numeric:tabular-nums }
      .ort *, .ort *::before { box-sizing:border-box }
      .ort :is(h2,h3,p) { margin:0 }
      .ort h2 { font-size:clamp(23px,3vw,32px); line-height:1.13; letter-spacing:-.043em }
      .ort h3 { font-size:15px; font-weight:680 }
      .ort .ort-lineup { display:flex; align-items:center; justify-content:space-between; gap:8px 14px; flex-wrap:wrap }
      .ort .ort-muted { font-size:12px; opacity:.78; line-height:1.45 }
      .ort .ort-head p { margin-top:5px }
      .ort button, .ort input, .ort select { border:1px solid var(--ort-line); border-radius:8px; color:inherit; background:transparent; padding:7px 10px; font:inherit; font-size:12px; line-height:1.25 }
      .ort button { cursor:pointer; font-weight:640 }
      .ort button:hover:enabled { background:var(--ort-tint) }
      .ort button:disabled { opacity:.48; cursor:default }
      .ort :is(button,input,select):focus-visible { outline:2px solid #489c8d; outline-offset:3px }
      .ort .ort-periods { display:flex; flex-wrap:wrap; gap:4px; padding:4px; border:1px solid var(--ort-line); background:var(--ort-tint); border-radius:10px }
      .ort .ort-periods button { border-color:transparent }
      .ort .ort-periods [aria-pressed=true] { border-color:var(--ort-line); background:var(--ort-tint) }
      .ort .ort-metrics { display:grid; gap:9px; grid-template-columns:repeat(4,minmax(0,1fr)) }
      .ort .ort-card { min-width:0; display:grid; align-content:start; gap:6px; border:1px solid var(--ort-line); background:var(--ort-tint); padding:12px 13px; border-radius:12px }
      .ort .ort-card strong { display:block; font-size:clamp(20px,3vw,29px); line-height:1.13; letter-spacing:-.035em; overflow-wrap:anywhere }
      .ort .ort-primary { color:#f2fffc; background:radial-gradient(ellipse at 115% 0%,#267165,transparent 83%),#172f35; border-color:transparent }
      .ort .ort-primary .ort-muted { opacity:.91 }
      .ort .ort-actions { display:flex; flex-wrap:wrap; align-items:center; gap:7px }
      .ort .ort-panel { min-width:0; overflow:hidden; border:1px solid var(--ort-line); border-radius:12px }
      .ort .ort-table-shell { overflow-x:auto; min-width:0 }
      .ort table { border-collapse:collapse; width:100%; font-size:12px }
      .ort :is(th,td) { text-align:right; padding:9px 10px; white-space:nowrap; border-block-end:1px solid var(--ort-line) }
      .ort th { vertical-align:bottom; font-size:11px; background:var(--ort-tint); font-weight:640 }
      .ort :is(th,td):first-child { text-align:left }
      .ort :is(th,td):last-child { padding-inline-end:13px }
      .ort :is(th,td):first-child { padding-inline-start:13px }
      .ort tbody tr:last-child td { border-block-end:0 }
      .ort .ort-filter input { margin:0; padding:0; accent-color:#338778; width:16px; height:16px; cursor:pointer }
      .ort .ort-filter { display:flex; align-items:center; gap:10px }
      .ort .ort-picked { background:color-mix(in srgb,#339987 10%,transparent) }
      .ort .ort-chips button { max-width:100%; overflow-wrap:anywhere; background:var(--ort-tint) }
      .ort .ort-project { display:block; max-width:270px; margin:-3px 0 2px -5px; padding:4px 5px; border:0; text-align:left; overflow-wrap:anywhere; white-space:normal }
      .ort .ort-path { display:block; max-width:250px; overflow:hidden; text-overflow:ellipsis }
      .ort .ort-meter { display:block; width:100%; height:3px; border-radius:5px; margin-top:5px; background:var(--ort-tint) }
      .ort .ort-meter > span { display:block; height:100%; background:#489c8d; border-radius:inherit }
      .ort .ort-details { padding:13px; display:grid; gap:10px; border-block-start:1px solid var(--ort-line); background:var(--ort-tint) }
      .ort .ort-details .ort-panel { background:transparent }
      .ort .ort-empty, .ort .ort-feedback { padding:12px 13px; border:1px solid var(--ort-line); border-radius:10px }
      .ort .ort-feedback[role=alert] { border-inline-start:3px solid #b65b35 }
      .ort .ort-confirm { display:grid; gap:8px; border:1px solid var(--ort-line); border-radius:10px; padding:10px }
      .ort .ort-destructive { background:#a72c23; color:#fff; border-color:transparent }
      .ort .ort-destructive:hover:enabled { background:#912218 }
      .ort .ort-free { display:inline-block; border:1px solid var(--ort-line); background:var(--ort-tint); padding:2px 6px; border-radius:20px; font-size:10px; font-weight:690 }
      .ort .ort-id { display:block; max-width:170px; overflow:hidden; text-overflow:ellipsis }
      .ort .ort-wallet,.ort .ort-stack { display:grid;gap:11px;min-width:0 }
      .ort .ort-wallet { gap:8px }
      .ort .ort-balance { display:grid;gap:12px;padding:18px 20px;border-radius:16px;background:radial-gradient(ellipse at 100% 0%,#235c5c,transparent 79%),#102532;color:#f6fffe;font-size:13px }
      .ort .ort-balance strong { display:block;font-size:clamp(28px,5cqw,42px);line-height:1.2;letter-spacing:-.04em;color:var(--balance);overflow-wrap:anywhere }
      .ort .ort-balance button { border-color:#ffffff55;color:white }
      .ort .ort-credit { height:6px;border-radius:10px;background:#ffffff25;overflow:hidden }
      .ort .ort-credit div { height:100%;background:var(--balance) }
      .ort .ort-config { font-size:13px;padding:8px 0 }
      .ort .ort-config summary { cursor:pointer;font-weight:600 }
      .ort .ort-config .ort-stack { margin-top:12px }
      .ort .ort-config input[type=password] { flex:1;min-width:145px }
      .ort .ort-chart { padding:14px }
      .ort .ort-bars { display:flex;align-items:stretch;gap:2px;height:95px;overflow-x:auto;background:repeating-linear-gradient(to top,var(--ort-line) 0 1px,transparent 1px 33.33%) }
      .ort .ort-bars button { display:flex;flex-direction:column;justify-content:end;flex:1;min-width:4px;max-width:52px;padding:0;border:none;border-radius:3px;overflow:hidden }
      .ort .ort-bars button[aria-pressed=true] { background:var(--ort-tint);outline:1px solid currentColor;outline-offset:-1px }
      .ort .ort-bars span { width:100%;flex-shrink:0 }
      @container(max-width:700px) { .ort .ort-metrics { grid-template-columns:repeat(2,minmax(0,1fr)) } }
      @container(max-width:610px) {
        .ort .ort-path { max-width:155px }
        .ort :is(th,td) { padding-inline:7px }
      }
      @container(max-width:350px) { .ort .ort-actions input { max-width:100% } }
    `

    function usd(value) {
      if (value > 0 && value < 0.00000001) return '< ' + moneyFormat.format(0.00000001)
      return moneyFormat.format(value)
    }

    function integer(value) { return value == null ? '—' : intFormat.format(value) }
    function date(value) {
      const ms = Date.parse(value)
      return Number.isFinite(ms) ? timeFormat.format(ms) : '—'
    }

    function folderName(path) {
      return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path || 'Cartella non identificata'
    }

    function parametersFor(period) {
      const params = new URLSearchParams()
      if (period !== 'all') {
        const start = new Date()
        start.setHours(0, 0, 0, 0)
        if (period !== 'today') start.setDate(start.getDate() - (Number(period) - 1))
        params.set('from', start.toISOString())
      }
      return params
    }

    async function request(params, options) {
      const response = await fetch(ROUTE + (params ? '?' + params : ''), options)
      if (!response.ok) throw new Error('DeepSeek Harness ha risposto con errore ' + response.status + '.')
      return response.json()
    }

    function postOptions(body) {
      return { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-dsh-openrouter-history': '1' },
        body: JSON.stringify(body),
      }
    }

    function post(body) {
      return request(null, postOptions(body))
    }

    function filterOptions(paths) {
      return paths?.length ? postOptions({ action: 'filter', paths }) : {}
    }

    function Csv({ period, path, paths }) {
      const [error, setError] = useState(false)
      async function download() {
        setError(false)
        const params = parametersFor(period)
        params.set('view', 'csv')
        if (path !== undefined) params.set('folder', path)
        try {
          const response = await fetch(ROUTE + '?' + params, filterOptions(paths))
          if (!response.ok || !response.headers.get('content-type')?.includes('text/csv')) throw new Error()
          const link = document.createElement('a')
          link.href = URL.createObjectURL(await response.blob())
          link.download = 'OpenRouter-' + (path !== undefined ? folderName(path) : paths?.length ? 'selezione' : 'tutti') + '-' + period + '.csv'
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 30000)
        } catch { setError(true) }
      }
      return h('button', { type: 'button', onClick: download }, error ? 'Riprova CSV' : path === undefined ? 'Esporta CSV' : 'CSV progetto')
    }

    function Wallet({ data, onRefresh }) {
      const [wallet, setWallet] = useState({})
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState('')
      const [confirm, setConfirm] = useState(false)
      const lock = React.useRef(false)
      const keyInput = React.useRef(null)
      const options = data.preferences
      async function update(action, values = {}) {
        if (lock.current) return
        lock.current = true
        setBusy(true)
        setMessage('')
        try {
          const result = await post({ action, ...values })
          if (action === 'preferences') {
            onRefresh()
            setMessage('Preferenze salvate.')
            return
          }
          setWallet(result)
          if (result.error) setMessage(result.error)
          else if (action === 'connect') setMessage('Connessione verificata e chiave salvata.')
          else if (action === 'remove') setMessage('Chiave rimossa da Harness.')
        } catch {
          setWallet(old => ({ ...old, error: true }))
          setMessage('Operazione non riuscita. Controlla la connessione a Harness.')
        } finally {
          setConfirm(false)
          lock.current = false
          setBusy(false)
        }
      }
      useEffect(() => { void update(options.minutes ? 'refresh' : 'status') }, [])
      useEffect(() => {
        if (!options.minutes || !wallet.connected) return
        const timer = setInterval(() => {
          if (!document.hidden) void update('refresh')
        }, options.minutes * 60000)
        return () => clearInterval(timer)
      }, [options.minutes, wallet.connected])
      const b = wallet.balance
      const budget = wallet.budget?.at > (data.budget?.at ?? '') ? wallet.budget : data.budget ?? wallet.budget
      const low = b && b.remaining <= options.threshold
      const color = !b || wallet.error ? '#c1d2db' : b.remaining <= 0 ? '#ff8985' : low ? '#ffca76' : '#70e0bf'
      const fraction = b?.credits > 0 ? Math.max(0, Math.min(100, 100 * b.remaining / b.credits)) : 0
      const average = data.totals.charged / data.daily.observedDays
      const forecast = data.daily.observedDays > 1 && b && !wallet.error && average > 0 && data.daily.span > 1 &&
        !data.totals.unknownCostCalls && !data.totals.estimatedCalls && !data.daily.undated && !data.storageError &&
        data.diagnostics.attached && !data.diagnostics.missed
      const days = forecast ? Math.max(0, Math.floor(b.remaining / average)) : null
      return h('div', { className: 'ort-wallet' },
        h('div', { className: 'ort-balance', style: { '--balance': color } },
          h('div', { className: 'ort-lineup' },
            h('div', null, h('span', { className: 'ort-muted' }, 'Saldo account OpenRouter'),
              h('strong', null, b ? usd(b.remaining) : '—')),
            h('button', { disabled: busy || !wallet.connected, onClick: () => update('refresh') },
              busy ? 'Verifica…' : 'Aggiorna saldo')),
          b && h('div', { className: 'ort-credit' }, h('div', { style: { width: fraction + '%' } })),
          b && h('div', { className: 'ort-lineup' },
            h('span', null, 'Acquistati  ' + usd(b.credits)), h('span', null, 'Consumati  ' + usd(b.used))),
          h('div', { className: 'ort-lineup ort-muted' },
            h('span', null, b ? (wallet.error ? 'Ultimo saldo noto · ' : 'Aggiornato · ') + date(b.at)
              : wallet.connected ? 'Premi Aggiorna saldo' : 'Configura la Management Key per vedere il credito.'),
            b && h('span', null, days === null ? 'Autonomia non calcolabile' : 'Autonomia stimata · ' + days + ' giorni al ritmo di Harness')),
          low && h('b', { role: 'alert', style: { color } }, b.remaining <= 0 ? 'Credito esaurito' : 'Saldo basso · soglia ' + usd(options.threshold))),
        h('details', { className: 'ort-config' },
          h('summary', null, 'Connessione OpenRouter e avvisi', h('span', { className: 'ort-muted' },
            wallet.connected ? ' · Chiave salvata' : ' · Configura')),
          h('div', { className: 'ort-stack' },
            h('p', { className: 'ort-muted' }, 'Usa una Management Key di organizzazione in sola lettura. La verifica salva la chiave nel servizio credenziali di Harness.'),
            h('form', { className: 'ort-actions', onSubmit: event => {
              event.preventDefault()
              const key = keyInput.current.value.trim()
              keyInput.current.value = ''
              void update('connect', { key })
            } },
              h('input', { ref: keyInput, type: 'password', autoComplete: 'new-password', required: true,
                disabled: busy, placeholder: 'Management API Key', 'aria-label': 'Management API Key' }),
              h('button', { disabled: busy }, wallet.connected ? 'Verifica e sostituisci' : 'Verifica connessione e salva'),
              wallet.connected && h('button', { type: 'button', disabled: busy, onClick: () => setConfirm(true) }, 'Rimuovi chiave')),
            confirm && h('div', { className: 'ort-actions' }, 'Rimuovere la chiave da Harness?',
              h('button', { onClick: () => setConfirm(false) }, 'Annulla'),
              h('button', { disabled: busy, onClick: () => update('remove') }, 'Conferma rimozione')),
            h('form', { className: 'ort-actions', onSubmit: event => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              void update('preferences', { threshold: Number(form.get('threshold')), minutes: Number(form.get('minutes')) })
            } },
              h('label', null, 'Soglia USD ', h('input', { type: 'number', name: 'threshold', min: 0, step: 0.01,
                required: true, defaultValue: options.threshold, style: { width: '88px' } })),
              h('label', null, 'Aggiorna saldo ', h('select', { name: 'minutes', defaultValue: options.minutes },
                [0,1,5,15,30,60].map(n => h('option', { key: n, value: n }, n ? 'Ogni ' + n + (n === 1 ? ' minuto' : ' minuti') : 'Manualmente')))),
              h('button', { disabled: busy }, 'Salva preferenze')),
            h('p', { className: 'ort-muted' }, 'Gli avvisi e gli aggiornamenti automatici sono attivi nel pannello visibile. L’autonomia usa solo gli addebiti confermati di Harness dalla prima chiamata nel periodo, inclusi i giorni senza attività.')),
        ),
        message && h('p', { role: wallet.error ? 'alert' : 'status', className: 'ort-feedback' }, message),
        h('p', { className: 'ort-muted' }, 'Budget ultima chiave di inferenza · ',
          !budget ? 'In attesa della prossima chiamata OpenRouter' : budget.pending ? 'Lettura…' : budget.unavailable ? 'Non disponibile'
            : (budget.unlimited ? 'Nessun limite sulla chiave' : usd(budget.remaining) + ' residui') + ' · ' + date(budget.at)))
    }

    function Chart({ data }) {
      const { days, span, undated } = data.daily
      const [selected, setSelected] = useState(null)
      const peak = Math.max(...days.map(d => d.charged + d.estimated), 0.00000001)
      const label = d => d.date.split('-').reverse().join('/')
      const description = d => label(d) + ' · ' + usd(d.charged) + ' confermati · ' + usd(d.estimated) + ' stimati' +
        (d.missing ? ' · ' + d.missing + ' senza prezzo' : '')
      const focus = days.find(d => d.date === selected) ?? days.at(-1)
      if (!focus || !data.totals.calls) return null
      return h('section', { className: 'ort-panel ort-stack ort-chart' },
        h('div', { className: 'ort-lineup' },
          h('h3', null, span > 90 ? 'Spesa giornaliera · ultimi 90 giorni' : 'Spesa giornaliera'),
          h('span', { className: 'ort-muted' }, 'Media dalla prima chiamata · ',
            data.totals.chargedCalls && !undated ? usd(data.totals.charged / data.daily.observedDays) + ' / giorno' : '—')),
        h('div', { className: 'ort-bars' }, days.map(d => h('button', {
          key: d.date, title: description(d), 'aria-label': description(d), 'aria-pressed': d === focus,
          onMouseEnter: () => setSelected(d.date), onFocus: () => setSelected(d.date), onClick: () => setSelected(d.date),
        }, h('span', { style: { height: d.estimated / peak * 100 + '%', background: '#df9b44' } }),
        h('span', { style: { height: d.charged / peak * 100 + '%', background: '#339987' } })))),
        h('div', { className: 'ort-lineup ort-muted' }, label(days[0]), h('span', null, h('span', {style: {color:'#339987'}}, '● '), 'Confermati · ', h('span', {style: {color:'#df9b44'}}, '● '), 'Stimati'), label(days.at(-1))),
        h('div', { className: 'ort-muted' }, description(focus)),
        !!undated && h('small', null, undated + ' chiamate con data non valida escluse dal grafico.'))
    }

    function Diagnostics({ data }) {
      const d = data.diagnostics
      const warning = !d.attached || d.missed || d.unidentified || data.totals.unknownCostCalls || data.totals.unknownTokenCalls
      return h('details', { className: 'ort-config' },
        h('summary', null, 'Diagnostica · ', warning ? 'Controlla la copertura' : d.lastSeen ? 'Chiamate rilevate' : 'In attesa di chiamate'),
        h('div', { className: 'ort-stack ort-muted' },
          h('span', null, 'Dall’avvio · ' + d.streams + ' flussi Harness · ' + d.direct + ' risposte dirette OpenRouter · ' + d.missed + ' flussi senza dati diretti'),
          h('span', null, 'Ultima chiamata registrata · ' + date(d.lastSeen)),
          h('span', null, 'Nel periodo · ' + d.unidentified + ' chiamate senza progetto · ' + data.totals.estimatedCalls + ' con costo stimato'),
          !d.attached && h('span', { role: 'alert' }, 'Il collegamento alle risposte dirette è cambiato. Il conteggio potrebbe essere parziale.'),
          h('span', null, 'Il tracker osserva le chiamate dirette a openrouter.ai effettuate da Harness. Il saldo comprende anche altri utilizzi dell’account.')))
    }

    function Metric({ title, value, note, primary }) {
      return h('div', { className: 'ort-card' + (primary ? ' ort-primary' : '') },
        h('span', { className: 'ort-muted' }, title), h('strong', null, value),
        note && h('span', { className: 'ort-muted' }, note),
      )
    }

    function Summary({ totals }) {
      return h(React.Fragment, null,
        h('div', { className: 'ort-metrics' },
          h(Metric, { title: 'Addebiti confermati', value: totals.chargedCalls ? usd(totals.charged) : '—',
            note: totals.estimatedCalls ? usd(totals.estimated) + ' stimati' : null, primary: true }),
          h(Metric, { title: 'Token di input', value: integer(totals.inputTokens) }),
          h(Metric, { title: 'Token di output', value: integer(totals.outputTokens) }),
          h(Metric, { title: 'Chiamate', value: integer(totals.calls), note: totals.freeCalls ? integer(totals.freeCalls) + ' Free' : null }),
        ),
        (totals.unknownCostCalls > 0 || totals.unknownTokenCalls > 0 || totals.harnessTokenCalls > 0)
          && h('p', { className: 'ort-muted' },
            [
              totals.unknownCostCalls > 0 ? integer(totals.unknownCostCalls) + ' con addebito non disponibile' : '',
              totals.unknownTokenCalls > 0 ? integer(totals.unknownTokenCalls) + ' con token mancanti' : '',
              totals.harnessTokenCalls > 0 ? integer(totals.harnessTokenCalls) + ' con token riportati da Harness' : '',
            ].filter(Boolean).join(' · '),
          ),
      )
    }

    function Table({ label, columns, children }) {
      return h('div', { className: 'ort-panel ort-table-shell', tabIndex: 0, 'aria-label': label },
        h('table', { 'aria-label': label },
          h('thead', null, h('tr', null, columns.map(column => h('th', { key: column, scope: 'col' }, column)))),
          h('tbody', null, children),
        ),
      )
    }

    function ProjectTable({ folders, total, selected, onSelect, paths, toggle }) {
      return h(Table, { label: 'Consumi per progetto',
        columns: ['Progetto', 'Confermato', 'Stimato', 'Input', 'Output', 'Chiamate'],
      }, folders.map(folder => {
        const share = total > 0 ? 100 * folder.charged / total : 0
        const included = paths.includes(folder.path)
        return h('tr', { key: folder.path, className: included ? 'ort-picked' : undefined },
          h('td', null, h('div', { className: 'ort-filter' },
            h('input', { type: 'checkbox', checked: included, onChange: () => toggle(folder.path),
              'aria-label': 'Filtra per ' + (folder.path || folderName(folder.path)) }),
            h('div', null,
              h('button', { type: 'button', className: 'ort-project', 'aria-expanded': selected === folder.path,
                onClick: () => onSelect(folder.path) }, (selected === folder.path ? '▾ ' : '▸ ') + folderName(folder.path)),
              folder.path && h('span', { className: 'ort-muted ort-path', title: folder.path }, folder.path)))),

          h('td', null, folder.chargedCalls ? usd(folder.charged) : '—',
            share > 0 && h('span', { className: 'ort-meter', title: intFormat.format(Math.round(share)) + '% degli addebiti confermati' },
              h('span', { style: { width: Math.min(100, share) + '%' } })),
          ),
          h('td', null, folder.estimatedCalls ? usd(folder.estimated) : '—'),
          h('td', null, integer(folder.inputTokens)), h('td', null, integer(folder.outputTokens)),
          h('td', null, integer(folder.calls)),
        )
      }))
    }

    function Models({ models }) {
      return h(Table, { label: 'Consumi per modello',
        columns: ['Modello', 'Confermato', 'Stimato', 'Input', 'Output', 'Chiamate'],
      }, models.map(model => h('tr', { key: model.model },
        h('td', null, model.model),
        h('td', null, model.chargedCalls ? usd(model.charged) : '—'),
        h('td', null, model.estimatedCalls ? usd(model.estimated) : '—'),
        h('td', null, integer(model.inputTokens)), h('td', null, integer(model.outputTokens)),
        h('td', null, integer(model.calls)),
      )))
    }

    function CostCell({ call }) {
      if (call.charged === 0) return h('span', { className: 'ort-free' }, 'Free')
      if (call.charged != null) return h(React.Fragment, null,
        usd(call.charged), h('div', { className: 'ort-muted' }, 'Confermato'))
      if (call.estimated != null) return h(React.Fragment, null,
        usd(call.estimated), h('div', { className: 'ort-muted' }, 'Stimato'))
      return h('span', { className: 'ort-muted' }, 'Non disponibile')
    }

    function Calls({ path, period, revision }) {
      const [page, setPage] = useState(1)
      const [result, setResult] = useState(null)
      const [error, setError] = useState('')
      useEffect(() => {
        const controller = new AbortController()
        const params = parametersFor(period)
        params.set('view', 'calls')
        params.set('folder', path)
        params.set('page', page)
        request(params, { signal: controller.signal }).then(data => {
          if (!controller.signal.aborted) {
            if (page > data.pages) setPage(data.pages)
            else { setResult(data); setError('') }
          }
        }).catch(error => {
          if (!controller.signal.aborted) setError(error.message)
        })
        return () => controller.abort()
      }, [path, period, page, revision])

      if (error) return h('p', { className: 'ort-feedback', role: 'alert' }, error)
      if (!result || page !== result.page) return h('p', { className: 'ort-muted', role: 'status' }, 'Caricamento chiamate…')
      return h(React.Fragment, null,
        h(Table, { label: 'Chiamate OpenRouter', columns: ['Data e ID', 'Modello', 'Input', 'Output', 'Addebito'] },
          result.calls.map(call => h('tr', { key: call.id },
            h('td', null, date(call.ts), call.generationId && h('span', { className: 'ort-muted ort-id', title: call.generationId }, call.generationId)),
            h('td', null, call.model),
            h('td', null, integer(call.inputTokens)),
            h('td', null, integer(call.outputTokens)),
            h('td', null, h(CostCell, { call })),
          )),
        ),
        result.pages > 1 && h('div', { className: 'ort-actions' },
          h('button', { type: 'button', disabled: page <= 1, onClick: () => setPage(page - 1) }, 'Indietro'),
          h('span', { className: 'ort-muted' }, 'Pagina ' + page + ' di ' + result.pages),
          h('button', { type: 'button', disabled: page >= result.pages, onClick: () => setPage(page + 1) }, 'Avanti'),
        ),
      )
    }

    function FolderDetails({ folder, period, revision, deleting, onDelete }) {
      const [tab, setTab] = useState('models')
      const [confirm, setConfirm] = useState(false)
      return h('section', { className: 'ort-details ort-panel', 'aria-label': 'Dettagli ' + folderName(folder.path) },
        h('div', { className: 'ort-lineup' },
          h('div', null, h('h3', null, folderName(folder.path)),
            h('p', { className: 'ort-muted' }, 'Ultima attività nel periodo · ' + date(folder.lastActivity))),
          h('div', { className: 'ort-actions' },
            h(Csv, { path: folder.path, period }),
            !confirm && h('button', { type: 'button', onClick: () => setConfirm(true), disabled: deleting }, 'Elimina storico'),
          ),
        ),
        confirm && h('div', { className: 'ort-confirm' },
          h('strong', null, 'Eliminare lo storico di questa cartella?'),
          h('p', { className: 'ort-muted' }, 'Saranno eliminate tutte le chiamate OpenRouter della cartella, anche fuori dal periodo mostrato.'),
          h('div', { className: 'ort-actions' },
            h('button', { type: 'button', disabled: deleting, autoFocus: true, onClick: () => setConfirm(false) }, 'Annulla'),
            h('button', { type: 'button', className: 'ort-destructive', disabled: deleting,
              onClick: () => onDelete(folder.path) }, deleting ? 'Eliminazione…' : 'Conferma eliminazione'),
          ),
        ),
        h('div', { className: 'ort-actions' },
          h('div', { className: 'ort-periods', role: 'group', 'aria-label': 'Dettaglio progetto' },
            h('button', { type: 'button', 'aria-pressed': tab === 'models', onClick: () => setTab('models') }, 'Modelli'),
            h('button', { type: 'button', 'aria-pressed': tab === 'calls', onClick: () => setTab('calls') }, 'Singole chiamate'),
          ),
          h('span', { className: 'ort-muted' }, [
            folder.cacheReadTokens > 0 ? 'Cache letta ' + integer(folder.cacheReadTokens) : '',
            folder.cacheWriteTokens > 0 ? 'Cache scritta ' + integer(folder.cacheWriteTokens) : '',
            folder.reasoningTokens > 0 ? 'Ragionamento ' + integer(folder.reasoningTokens) : '',
            folder.unknownCostCalls > 0 ? integer(folder.unknownCostCalls) + ' senza addebito' : '',
          ].filter(Boolean).join(' · ')),
        ),
        tab === 'models' ? h(Models, { models: folder.models }) : h(Calls, { path: folder.path, period, revision }),
      )
    }

    function Report() {
      const [period, setPeriod] = useState('30')
      const [status, setStatus] = useState(null)
      const [revision, setRevision] = useState(0)
      const [paths, setPaths] = useState([])
      function toggle(path) {
        setPaths(old => old.includes(path) ? old.filter(item => item !== path) : [...old, path])
      }
      const [search, setSearch] = useState('')
      const [sort, setSort] = useState('cost')
      const [selected, setSelected] = useState(null)
      const [deleting, setDeleting] = useState(false)
      const [removeError, setRemoveError] = useState('')
      const [notice, setNotice] = useState('')
      useEffect(() => {
        const controller = new AbortController()
        request(parametersFor(period), { ...filterOptions(paths), signal: controller.signal }).then(data => {
          if (!controller.signal.aborted) setStatus({ period, revision, paths, data })
        }).catch(error => {
          if (!controller.signal.aborted) setStatus(previous => ({
            period, revision, paths, data: previous?.period === period ? previous.data : null, error: error.message,
          }))
        })
        return () => controller.abort()
      }, [period, revision, paths])

      useEffect(() => {
        const timer = setInterval(() => {
          if (!document.hidden && !deleting) setRevision(v => v + 1)
        }, 60000)
        return () => clearInterval(timer)
      }, [deleting])

      async function remove(path) {
        setDeleting(true)
        setRemoveError('')
        try {
          await request(null, { method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-dsh-openrouter-history': '1' },
            body: JSON.stringify({ folder: path }),
          })
          setSelected(null)
          setPaths(old => old.filter(item => item !== path))
          setStatus(null)
          setRevision(current => current + 1)
          setNotice('Storico eliminato per ' + folderName(path) + '.')
        } catch (error) {
          setRemoveError(error.message)
        } finally {
          setDeleting(false)
        }
      }

      const data = status?.period === period ? status.data : null
      const error = status?.period === period && status.error
      const busy = status?.period !== period || status?.revision !== revision
      const summary = !error && status?.paths === paths ? (data?.selection ?? data) : null
      const term = search.trim().toLowerCase()
      const folders = (data?.folders ?? []).filter(folder => !term || folder.path.toLowerCase().includes(term)).sort(sorters[sort])
      const active = folders.find(folder => folder.path === selected)
      return h('section', { className: 'ort', 'aria-label': 'Costi OpenRouter' },
        h('style', null, styles),
        h('div', { className: 'ort-lineup ort-head' },
          h('div', null, h('h2', null, 'Costi OpenRouter'),
            h('p', { className: 'ort-muted' }, 'Addebiti e token delle chiamate OpenRouter per progetto.')),
          h('button', { type: 'button', disabled: busy || deleting,
            onClick: () => setRevision(value => value + 1) }, busy ? 'Aggiornamento…' : 'Aggiorna'),
        ),
        status?.data && h(Wallet, { data: status.data, onRefresh: () => setRevision(v => v + 1) }),
        h('div', { className: 'ort-lineup' },
          h('h3', null, 'Spese Harness'),
          h('div', { className: 'ort-periods', role: 'group', 'aria-label': 'Periodo' },
            layouts.map(([value, name]) => h('button', {
              key: value, type: 'button', 'aria-pressed': period === value, disabled: deleting,
              onClick: () => { setPeriod(value); setNotice(''); setRemoveError('') },
            }, name))),
          summary?.totals.calls > 0 && h(Csv, { period, paths }),
        ),
        h('div', { className: 'ort-actions ort-chips', 'aria-live': 'polite' },
          h('span', { className: 'ort-muted' }, paths.length ? 'Progetti selezionati · ' + paths.length : 'Tutti i progetti'),
          paths.map(path => h('button', { key: path, title: path, onClick: () => toggle(path),
            'aria-label': 'Rimuovi filtro ' + (path || folderName(path)) },
            (paths.some(other => other !== path && folderName(other) === folderName(path)) ? path : folderName(path)) + ' ×')),
          paths.length > 0 && h('button', { onClick: () => setPaths([]) }, 'Mostra tutti')),

        (error || removeError) && h('p', { className: 'ort-feedback', role: 'alert' }, removeError || error),
        notice && h('p', { className: 'ort-feedback', role: 'status' }, notice),
        data?.storageError && h('p', { className: 'ort-feedback', role: 'alert' }, 'Impossibile leggere o salvare lo storico locale.'),
        data?.catalogError && h('p', { className: 'ort-muted', role: 'status' }, 'Impossibile aggiornare il listino delle stime.'),
        !data && busy && h('p', { className: 'ort-empty', role: 'status' }, 'Caricamento dei dati OpenRouter…'),
        summary && h(Summary, { totals: summary.totals }),
        summary && h(Chart, { data: summary }),
        summary && paths.length > 0 && !summary.totals.calls && h('p', { className: 'ort-empty' },
          'Nessuna chiamata per i progetti selezionati in questo periodo.'),
        data && (!data.diagnostics.attached || data.diagnostics.missed > 0) &&
          h('p', { className: 'ort-feedback', role: 'alert' }, 'Rilevamento parziale delle risposte OpenRouter. Apri Diagnostica per i dettagli.'),
        summary && h(Diagnostics, { data: { ...data, totals: summary.totals,
          diagnostics: { ...data.diagnostics, unidentified: paths.length && !paths.includes('') ? 0 : data.diagnostics.unidentified } } }),
        data?.catalogUpdatedAt && h('span', { className: 'ort-muted' }, 'Listino per le stime · ' + date(data.catalogUpdatedAt)),
        data?.folders.length > 0 && h('div', { className: 'ort-lineup' },
          h('div', null, h('h3', null, 'Progetti'),
            h('p', { className: 'ort-muted' }, 'Spunta le cartelle per filtrare. Apri il nome per i dettagli.')),
          h('div', { className: 'ort-actions' },
            h('input', { type: 'search', 'aria-label': 'Cerca una cartella', placeholder: 'Cerca una cartella',
              value: search, onChange: event => setSearch(event.target.value) }),
            h('select', { 'aria-label': 'Ordina progetti', value: sort, onChange: event => setSort(event.target.value) },
              h('option', { value: 'cost' }, 'Per addebiti'), h('option', { value: 'input' }, 'Per input'),
              h('option', { value: 'output' }, 'Per output'), h('option', { value: 'activity' }, 'Per attività')),
          ),
        ),
        data && !folders.length && h('p', { className: 'ort-empty' }, data.folders.length
          ? 'Nessuna cartella corrisponde alla ricerca.'
          : 'Nessuna chiamata OpenRouter registrata per questo periodo.'),
        folders.length > 0 && h(ProjectTable, { folders, total: data.totals.charged, selected, paths, toggle,
          onSelect: path => { setRemoveError(''); setSelected(old => path === old ? null : path) } }),
        active && h(FolderDetails, { key: active.path + ':' + period, folder: active, period, revision, deleting, onDelete: remove }),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'openrouter-cost', order: 50, label: 'OpenRouter cost',
        }, Report))
      },
    }
  },
})
