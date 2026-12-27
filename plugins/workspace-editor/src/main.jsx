import {
  PanelLeft,
  FilePlus2,
  FolderPlus,
  Folder,
  FolderOpen,
  FileCode2,
  ChevronRight,
  ChevronDown,
  Search,
  Save,
  SaveAll,
  Trash2,
  History,
  RefreshCw,
  WrapText,
  Ellipsis,
  X,
  Check,
  Columns2,
  Eye,
  ArrowLeft,
  Minus,
  Plus,
  Files,
} from 'lucide'
import { openSearchPanel, gotoLine } from '@codemirror/search'
import { mount, language } from './code.js'
import {
  basename,
  parent,
  under,
  moved,
  dirty,
  documentFor,
  serialize,
  fileEntry,
  newSession,
  request,
} from './model.js'
import css from './ui.css'
const id = '@local/workspace-editor'
window.__ModuleLoader__.load({
  id,
  factory(require) {
    const {
      createElement: h,
      Fragment,
      useState,
      useRef,
      useEffect,
      useLayoutEffect,
    } = require('react')
    // Keep drafts scoped to the current Harness session across sidebar remounts.
    const sessions = new Map()
    function Icon({ glyph, size = 16 }) {
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {glyph.map(([tag, props], key) => h(tag, { ...props, key }))}
        </svg>
      )
    }
    function Tool({ label, glyph, click, disabled, active, children }) {
      return (
        <button
          type="button"
          className={active ? 'on' : ''}
          aria-label={label}
          title={label}
          onClick={click}
          disabled={disabled}
        >
          <Icon glyph={glyph} />
          {children}
        </button>
      )
    }
    function Editor({ sessionId, useTabInfo }) {
      const { tab } = useTabInfo()
      return <Panel key={sessionId} sessionId={sessionId} tab={tab} />
    }
    function Panel({ sessionId, tab }) {
      if (!sessions.has(sessionId)) sessions.set(sessionId, newSession())
      const state = sessions.get(sessionId)
      const shell = useRef(),
        host = useRef(),
        cm = useRef(),
        dialog = useRef()
      const [, redraw] = useState(0),
        render = () => redraw((x) => x + 1)
      const [compact, setCompact] = useState(false),
        [side, setSide] = useState(true),
        [width, setWidth] = useState(205)
      const [wrap, setWrap] = useState(true),
        [font, setFont] = useState(14),
        [position, setPosition] = useState('')
      const [modal, show] = useState(null),
        [error, fail] = useState(''),
        [notice, notify] = useState('')
      const [query, search] = useState(''),
        [results, setResults] = useState({ entries: [] }),
        [cursor, select] = useState(0)
      const file = state.files.find((f) => f.path === state.active)
      const write = state.writable,
        locked = state.busy
      const treeVisible = side || !file,
        editorVisible = file && (!compact || !side)
      const selected = state.selected,
        dir =
          selected?.type === 'folder'
            ? selected.path
            : parent(selected?.path || '')
      const api = (action, params) => request(sessionId, state, action, params)
      // Serialize filesystem commands. The user can keep typing during a save.
      async function run(task) {
        if (state.busy) return
        state.busy = true
        render()
        fail('')
        notify('')
        try {
          await task()
        } catch (e) {
          fail(e.message)
        } finally {
          state.busy = false
          render()
        }
      }
      async function list(path) {
        const data = await api('list', { path })
        state.root = data.root
        state.writable = data.writable
        state.tree.set(path, data.entries)
      }
      async function refresh() {
        for (const path of new Set(['', ...state.tree.keys()])) {
          try {
            await list(path)
          } catch (e) {
            if (!path || e.status !== 404) throw e
            state.tree.delete(path)
          }
        }
      }
      useEffect(() => {
        run(refresh)
        const observer = new ResizeObserver(([entry]) => {
          const small = entry.contentRect.width < 565
          setCompact(small)
        })
        observer.observe(shell.current)
        return () => observer.disconnect()
      }, [])
      useLayoutEffect(() => {
        setSide(!compact || !state.active)
      }, [compact])
      useLayoutEffect(() => {
        if (!editorVisible || file.preview) return
        const view = mount(host.current, file, write, wrap, (s) => {
          const range = s.selection.main,
            line = s.doc.lineAt(range.head)
          setPosition(
            'Ln ' +
              line.number +
              ' · Col ' +
              (range.head - line.from + 1) +
              (range.empty ? '' : ' · ' + (range.to - range.from)),
          )
          render()
        })
        cm.current = view
        shell.current
          .querySelector('.we-tabs .current')
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        return () => {
          file.state = view.state
          file.scroll = view.scrollDOM.scrollTop
          view.destroy()
          cm.current = null
        }
      }, [file, file?.path, editorVisible, write, wrap])
      useLayoutEffect(() => {
        if (modal) {
          dialog.current.showModal()
          dialog.current.querySelector('input')?.select()
        }
      }, [modal])
      useEffect(() => {
        if (modal?.kind !== 'find') return
        let canceled = false
        select(0)
        setResults({ entries: [] })
        if (!query.trim()) return
        const timer = setTimeout(
          () =>
            api('search', { query })
              .then((data) => {
                if (!canceled)
                  setResults({
                    ...data,
                    entries: data.entries.filter(
                      (r) => r.type !== 'unsupported',
                    ),
                  })
              })
              .catch((e) => {
                if (!canceled) fail(e.message)
              }),
          130,
        )
        return () => {
          canceled = true
          clearTimeout(timer)
        }
      }, [query, modal])
      function activate(row) {
        state.active = row.path
        state.selected = fileEntry(row.path)
        if (compact) setSide(false)
        render()
      }
      async function reveal(path) {
        let folder = ''
        for (const part of parent(path).split('/').filter(Boolean)) {
          folder = folder ? folder + '/' + part : part
          if (!state.tree.has(folder)) await list(folder)
        }
      }
      async function open(row, reload = false) {
        show(null)
        if (row.type === 'unsupported') return
        state.selected = row
        if (row.type === 'folder') {
          await reveal(row.path)
          if (!state.tree.delete(row.path)) await list(row.path)
          setSide(true)
          return
        }
        const index = state.files.findIndex((f) => f.path === row.path)
        if (index < 0 || reload) {
          const data = await api('read', { path: row.path })
          const next = documentFor(row.path, data)
          if (index < 0) state.files.push(next)
          else state.files[index] = next
        }
        activate(row)
      }
      function close(f) {
        state.files = state.files.filter((other) => other !== f)
        if (state.active === f.path) {
          state.active = state.files.at(-1)?.path || ''
          state.selected = state.active ? fileEntry(state.active) : null
          if (!state.active) setSide(true)
        }
        show(null)
        render()
      }
      async function save(f) {
        if (!dirty(f) || !write) return
        // Only the snapshot sent to the host becomes clean after a successful write.
        const text = f.text
        try {
          const result = await api('save', {
            path: f.path,
            version: f.version,
            text: serialize(f),
          })
          f.version = result.version
          f.original = text
          notify('Salvato · ' + basename(f.path))
        } catch (e) {
          if (e.status === 409) await compare(f)
          throw e
        }
      }
      function saveAll() {
        run(async () => {
          for (const f of state.files) await save(f)
        })
      }
      async function compare(f) {
        const disk = await api('read', { path: f.path })
        if (disk.preview)
          throw Error('La versione sul disco non è leggibile come testo.')
        show({ kind: 'compare', f, disk: documentFor(f.path, disk) })
      }
      async function preview(f) {
        const path = f.path.split('/').map(encodeURIComponent).join('/')
        await tab.actions.openResource(
          'dsh-resource://file/session/' +
            encodeURIComponent(sessionId) +
            '/' +
            path,
        )
      }
      function menu(row) {
        state.selected = row
        show({ kind: 'menu', row })
      }
      function find() {
        search('')
        show({ kind: 'find' })
      }
      function askDelete(row) {
        run(async () => {
          if (state.files.some((f) => f.path === row.path && dirty(f)))
            throw Error('Salva o chiudi la bozza prima di eliminare il file.')
          const info = await api('inspect', { path: row.path })
          const existing = state.files.find((f) => f.path === row.path)
          if (existing && existing.version !== info.version)
            throw Error(
              'Il file è cambiato sul disco. Ricaricalo prima di eliminarlo.',
            )
          show({ kind: 'delete', row, info })
        })
      }
      async function submit(value) {
        const { kind, row, f, info } = modal
        if (kind === 'find') {
          const match = results.entries[cursor]
          if (match) {
            await reveal(match.path)
            await open(match)
          }
          return
        }
        if (kind === 'close') return close(f)
        if (kind === 'reload') return open(fileEntry(f.path), true)
        if (kind === 'delete') {
          if (!info.recoverable && value !== row.name)
            throw Error('Il nome non corrisponde.')
          const { token } = await api('delete', {
            path: row.path,
            version: info.version,
            confirm: row.path,
            permanent: !info.recoverable,
          })
          const existing = state.files.find((f) => f.path === row.path)
          if (existing) close(existing)
          state.selected = null
          show(null)
          notify(
            token
              ? 'File eliminato · Recuperabile dalla cronologia'
              : 'File eliminato definitivamente',
          )
          await refresh()
          return
        }
        if (kind === 'rename') {
          const destination = [parent(row.path), value]
            .filter(Boolean)
            .join('/')
          if (
            destination !== row.path &&
            state.files.some((f) => under(f.path, destination))
          )
            throw Error('Chiudi la scheda di destinazione prima di rinominare.')
          const current = state.files.find((f) => f.path === row.path)
          const result = await api('rename', {
            path: row.path,
            name: value,
            version: current?.version,
          })
          for (const f of state.files)
            f.path = moved(f.path, row.path, result.path)
          if (current && result.version) current.version = result.version
          state.active = moved(state.active, row.path, result.path)
          state.selected = { ...row, name: value, path: result.path }
          state.tree = new Map(
            [...state.tree].map(([key, v]) => [
              moved(key, row.path, result.path),
              v,
            ]),
          )
          show(null)
          await refresh()
          return
        }
        if (
          state.files.some(
            (f) => f.path === [dir, value].filter(Boolean).join('/'),
          )
        )
          throw Error('Chiudi prima la scheda con questo percorso.')
        const { path } = await api('create', {
          path: dir,
          name: value,
          type: kind,
        })
        show(null)
        await list(dir)
        await open({ name: value, path, type: kind })
      }
      function shortcuts(e) {
        if (modal || e.isComposing) return
        const mod = e.metaKey || e.ctrlKey,
          key = e.key.toLowerCase()
        if (mod && key === 's') {
          if (e.shiftKey) saveAll()
          else run(() => save(file))
        } else if (mod && key === 'p') find()
        else if (mod && key === 'b') setSide(!treeVisible)
        else if (mod && key === 'g' && cm.current) gotoLine(cm.current)
        else return
        e.preventDefault()
        e.stopPropagation()
      }
      function tree(folder, depth = 0) {
        return state.tree.get(folder)?.map((row) => {
          const expanded = state.tree.has(row.path),
            isFolder = row.type === 'folder'
          return (
            <Fragment key={row.path}>
              <div
                className={
                  'we-row ' + (row.path === selected?.path ? 'highlight' : '')
                }
                style={{ paddingLeft: 6 + depth * 14 }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  menu(row)
                }}
              >
                <button
                  className="we-item"
                  title={row.path}
                  disabled={row.type === 'unsupported'}
                  onClick={() => run(() => open(row))}
                  onKeyDown={(e) => {
                    if (e.key === 'F2' && write) {
                      e.preventDefault()
                      show({ kind: 'rename', row })
                    }
                    if (
                      write &&
                      !isFolder &&
                      (e.key === 'Delete' ||
                        (e.metaKey && e.key === 'Backspace'))
                    ) {
                      e.preventDefault()
                      askDelete(row)
                    }
                    if (
                      isFolder &&
                      ((e.key === 'ArrowRight' && !expanded) ||
                        (e.key === 'ArrowLeft' && expanded))
                    )
                      run(() => open(row))
                  }}
                >
                  {isFolder ? (
                    <>
                      <Icon
                        glyph={expanded ? ChevronDown : ChevronRight}
                        size={12}
                      />
                      <Icon glyph={expanded ? FolderOpen : Folder} />
                    </>
                  ) : (
                    <Icon glyph={FileCode2} />
                  )}
                  <span>{row.name}</span>
                  {state.files.some((f) => f.path === row.path && dirty(f)) &&
                    '•'}
                </button>
                <Tool
                  label={'Azioni · ' + row.name}
                  glyph={Ellipsis}
                  click={() => menu(row)}
                />
              </div>
              {expanded && tree(row.path, depth + 1)}
            </Fragment>
          )
        })
      }
      function split(e) {
        const handle = e.currentTarget
        handle.setPointerCapture(e.pointerId)
        handle.onpointermove = (event) => {
          const box = shell.current.getBoundingClientRect()
          setWidth(
            Math.min(box.width - 300, Math.max(145, event.clientX - box.left)),
          )
        }
        handle.onlostpointercapture = () => {
          handle.onpointermove = null
        }
      }
      function popup() {
        const { kind, row, f, info, disk } = modal
        const titles = {
          find: 'Trova file',
          file: 'Nuovo file',
          folder: 'Nuova cartella',
          rename: 'Rinomina',
          delete: 'Elimina file',
          close: 'Chiudi senza salvare?',
          reload: 'Ricarica dal disco?',
          compare: 'Confronta versioni',
          menu: row?.name,
          trash: 'Eliminati di recente',
        }
        return (
          <dialog
            ref={dialog}
            onCancel={(e) => {
              e.preventDefault()
              if (!state.busy) show(null)
            }}
            className={kind === 'compare' ? 'compare' : ''}
          >
            <header>
              <strong>{titles[kind]}</strong>
              <Tool
                label="Chiudi finestra"
                disabled={locked}
                glyph={X}
                click={() => {
                  show(null)
                  fail('')
                }}
              />
            </header>
            {error && <p role="alert">{error}</p>}
            {kind === 'menu' ? (
              <>
                <button
                  onClick={() =>
                    run(async () => {
                      await navigator.clipboard.writeText(row.path)
                      notify('Percorso copiato')
                      show(null)
                    })
                  }
                >
                  Copia percorso relativo
                </button>
                <button
                  disabled={!write}
                  onClick={() => show({ kind: 'rename', row })}
                >
                  Rinomina
                </button>
                {row.type === 'file' && (
                  <>
                    <button
                      onClick={() =>
                        run(async () => {
                          await preview(row)
                          show(null)
                        })
                      }
                    >
                      Anteprima Harness
                    </button>
                    <button onClick={() => show({ kind: 'reload', f: row })}>
                      Ricarica dal disco
                    </button>
                    <button
                      className="danger"
                      disabled={!write}
                      onClick={() => askDelete(row)}
                    >
                      Elimina file
                    </button>
                  </>
                )}
              </>
            ) : kind === 'trash' ? (
              <>
                {!modal.items.length && <p>Nessun file recuperabile.</p>}
                {modal.items.map((item) => (
                  <button
                    key={item.token}
                    disabled={!write}
                    onClick={() =>
                      run(async () => {
                        const result = await api('restore', {
                          token: item.token,
                        })
                        show(null)
                        await refresh()
                        await open(fileEntry(result.path))
                      })
                    }
                  >
                    Ripristina · {item.path} ·{' '}
                    {new Date(item.expires).toLocaleTimeString()}
                  </button>
                ))}
              </>
            ) : kind === 'compare' ? (
              <>
                <p>
                  {f.path} ·{' '}
                  {f.version === disk.version
                    ? 'Versione su disco invariata'
                    : 'File modificato sul disco'}
                </p>
                <div className="versions">
                  <section>
                    <strong>Bozza</strong>
                    <pre>{f.text}</pre>
                  </section>
                  <section>
                    <strong>Disco</strong>
                    <pre>{disk.text}</pre>
                  </section>
                </div>
                <footer>
                  <button onClick={() => show({ kind: 'reload', f })}>
                    Ricarica dal disco…
                  </button>
                  <button
                    className="primary"
                    onClick={() => {
                      fail('')
                      show(null)
                    }}
                  >
                    Mantieni bozza
                  </button>
                </footer>
              </>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const value = new FormData(e.currentTarget).get('name')
                  run(() => submit(value))
                }}
              >
                {kind === 'find' ? (
                  <>
                    <input
                      aria-label="Percorso"
                      placeholder="Cerca per nome o percorso"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                      onKeyDown={(e) => {
                        if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
                          e.preventDefault()
                          const n = results.entries.length
                          if (n) {
                            const next =
                              (cursor + (e.key === 'ArrowDown' ? 1 : -1) + n) %
                              n
                            select(next)
                            dialog.current
                              .querySelectorAll('form button')
                              [next]?.scrollIntoView({ block: 'nearest' })
                          }
                        }
                      }}
                    />
                    {results.entries.map((r, i) => (
                      <button
                        type="button"
                        key={r.path}
                        className={i === cursor ? 'on' : ''}
                        onClick={() =>
                          run(async () => {
                            await reveal(r.path)
                            await open(r)
                          })
                        }
                      >
                        {r.path}
                      </button>
                    ))}
                    {results.limited && (
                      <p>Risultati parziali. Affina la ricerca.</p>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      {row?.path ||
                        f?.path ||
                        dir ||
                        basename(state.root || '')}
                    </p>
                    {kind === 'delete' ? (
                      <>
                        <p>
                          {info.recoverable
                            ? 'Recuperabile temporaneamente in questa sessione, per un massimo di 30 minuti.'
                            : 'Eliminazione definitiva. Digita il nome esatto per confermare.'}
                        </p>
                        {!info.recoverable && <input name="name" required />}
                      </>
                    ) : ['close', 'reload'].includes(kind) ? (
                      <p>Le modifiche non salvate andranno perse.</p>
                    ) : (
                      <input
                        name="name"
                        required
                        aria-label="Nome"
                        defaultValue={row?.name || ''}
                      />
                    )}
                    <footer>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => show(null)}
                      >
                        Annulla
                      </button>
                      <button
                        className={kind === 'delete' ? 'danger' : 'primary'}
                        disabled={locked}
                      >
                        {kind === 'delete' ? 'Elimina' : 'Conferma'}
                      </button>
                    </footer>
                  </>
                )}
              </form>
            )}
          </dialog>
        )
      }
      return (
        <div
          ref={shell}
          className="we"
          onKeyDownCapture={shortcuts}
          style={{ '--font': font + 'px' }}
        >
          <style>{css}</style>
          <header>
            <Tool
              label="Esplora progetto"
              active={treeVisible}
              glyph={compact && editorVisible ? ArrowLeft : PanelLeft}
              click={() => setSide(!treeVisible)}
            />
            <button
              className="project"
              onClick={() => {
                state.selected = null
                setSide(true)
                render()
              }}
            >
              <Icon glyph={FolderOpen} />
              {basename(state.root || 'Progetto')}
            </button>
            <span className="grow" />
            <Tool glyph={Search} label="Trova file" click={find}>
              <span>Trova file</span>
            </Tool>
            <Tool
              glyph={History}
              label="Eliminati di recente"
              click={() =>
                run(async () =>
                  show({ kind: 'trash', ...(await api('trash')) }),
                )
              }
            />
            <Tool
              glyph={RefreshCw}
              label="Aggiorna esploratore"
              click={() => run(refresh)}
            />
            <Tool
              glyph={SaveAll}
              label="Salva tutti"
              click={saveAll}
              disabled={!write || locked || !state.files.some(dirty)}
            />
          </header>
          {error && !modal && (
            <div role="alert">
              {error}
              <Tool label="Chiudi avviso" glyph={X} click={() => fail('')} />
            </div>
          )}
          <div className="we-body">
            {treeVisible && (
              <aside
                style={{
                  width:
                    compact || !file ? '100%' : 'min(' + width + 'px, 46%)',
                }}
              >
                <header>
                  <strong>ESPLORA</strong>
                  <span className="grow" />
                  <Tool
                    label="Nuovo file"
                    glyph={FilePlus2}
                    disabled={!write}
                    click={() => show({ kind: 'file' })}
                  />
                  <Tool
                    label="Nuova cartella"
                    glyph={FolderPlus}
                    disabled={!write}
                    click={() => show({ kind: 'folder' })}
                  />
                </header>
                <div className="we-tree">
                  {tree('')}
                  {!state.tree.get('')?.length && !locked && (
                    <p>Cartella vuota</p>
                  )}
                </div>
              </aside>
            )}
            {editorVisible && (
              <>
                {treeVisible && (
                  <div
                    className="split"
                    onPointerDown={split}
                    onDoubleClick={() => setWidth(205)}
                  />
                )}
                <section className="we-main">
                  <div className="we-tabs">
                    {state.files.map((f) => (
                      <div key={f.path} className={f === file ? 'current' : ''}>
                        <button title={f.path} onClick={() => activate(f)}>
                          <Icon glyph={FileCode2} />
                          {basename(f.path)}
                          {dirty(f) && ' •'}
                        </button>
                        <Tool
                          label={'Chiudi ' + basename(f.path)}
                          glyph={X}
                          click={() =>
                            dirty(f) ? show({ kind: 'close', f }) : close(f)
                          }
                        />
                      </div>
                    ))}
                  </div>
                  <div className="we-path">
                    {file.path.split('/').map((part, i, parts) => (
                      <button
                        key={i}
                        onClick={() =>
                          run(async () => {
                            if (i === parts.length - 1)
                              return menu(fileEntry(file.path))
                            const path = parts.slice(0, i + 1).join('/')
                            await reveal(file.path)
                            state.selected = {
                              path,
                              name: part,
                              type: 'folder',
                            }
                            setSide(true)
                          })
                        }
                      >
                        {part}
                        {i < parts.length - 1 && (
                          <Icon glyph={ChevronRight} size={12} />
                        )}
                      </button>
                    ))}
                  </div>
                  <header>
                    {!file.preview && (
                      <>
                        <Tool
                          label="Trova e sostituisci"
                          glyph={Search}
                          click={() => openSearchPanel(cm.current)}
                        />
                        <Tool
                          label="A capo automatico"
                          glyph={WrapText}
                          active={wrap}
                          click={() => setWrap(!wrap)}
                        />
                        <Tool
                          label="Riduci testo"
                          glyph={Minus}
                          disabled={font <= 11}
                          click={() => setFont(font - 1)}
                        />
                        <Tool
                          label="Ingrandisci testo"
                          glyph={Plus}
                          disabled={font >= 24}
                          click={() => setFont(font + 1)}
                        />
                        <Tool
                          label="Confronta con il disco"
                          glyph={Columns2}
                          click={() => run(() => compare(file))}
                        />
                      </>
                    )}
                    <Tool
                      label="Anteprima"
                      glyph={Eye}
                      click={() => run(() => preview(file))}
                    />
                    <Tool
                      label="Altre azioni"
                      glyph={Ellipsis}
                      click={() => menu(fileEntry(file.path))}
                    />
                    <span className="grow" />
                    <Tool
                      label="Salva"
                      glyph={Save}
                      disabled={!write || !dirty(file) || locked}
                      click={() => run(() => save(file))}
                    >
                      <span>Salva</span>
                    </Tool>
                  </header>
                  {file.preview ? (
                    <p>
                      {file.reason}
                      <button onClick={() => run(() => preview(file))}>
                        Apri anteprima
                      </button>
                    </p>
                  ) : (
                    <div className="we-code" ref={host} />
                  )}
                </section>
              </>
            )}
          </div>
          <footer>
            <Icon glyph={dirty(file) ? Files : Check} size={13} />
            <span>
              {locked
                ? 'Attendi…'
                : dirty(file)
                  ? 'Bozza'
                  : notice ||
                    (!write ? 'Sola lettura' : file ? 'Salvato' : 'Pronto')}
            </span>
            <span className="grow" />
            {editorVisible && !file.preview && (
              <>
                <button onClick={() => gotoLine(cm.current)}>{position}</button>
                <span className="format">
                  UTF-8 · {file.eol === '\r\n' ? 'CRLF' : 'LF'}
                </span>
                <b>{language(file.path)[1]}</b>
              </>
            )}
          </footer>
          {modal && <Fragment key={modal.kind}>{popup()}</Fragment>}
        </div>
      )
    }
    function guard(event) {
      if ([...sessions.values()].some((s) => s.files.some(dirty))) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    return {
      inject: ['slots', 'sidebarRightTabs'],
      apply(ctx) {
        ctx.effect(
          () =>
            ctx.sidebarRightTabs.register({
              id,
              kind: 'workspace-editor',
              title: () => 'Editor',
              keepMounted: true,
              guide: [
                {
                  id: 'editor',
                  order: 11,
                  title: () => 'Editor',
                  description: () =>
                    'Esplora, modifica e confronta i file del progetto.',
                  icon: () => <Icon glyph={FileCode2} />,
                },
              ],
            }),
          'workspace-editor: guide',
        )
        ctx.slots.inject('sidebar.right.pane.tab', () =>
          ctx.slots.register(
            { name: 'sidebar.right.pane.tab', key: id },
            Editor,
          ),
        )
        ctx.effect(() => {
          window.addEventListener('beforeunload', guard)
          return () => {
            window.removeEventListener('beforeunload', guard)
            sessions.clear()
          }
        }, 'workspace-editor: drafts')
      },
    }
  },
})
