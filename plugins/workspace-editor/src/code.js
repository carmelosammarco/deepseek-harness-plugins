import { EditorView, basicSetup } from 'codemirror'
import { EditorState, Compartment } from '@codemirror/state'
import { StreamLanguage } from '@codemirror/language'
import { keymap } from '@codemirror/view'
import { indentWithTab } from '@codemirror/commands'
import { javascript } from '@codemirror/lang-javascript'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { sql } from '@codemirror/lang-sql'
import { yaml } from '@codemirror/lang-yaml'
import { swift } from '@codemirror/legacy-modes/mode/swift'
import { rust } from '@codemirror/legacy-modes/mode/rust'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { c, cpp, csharp, java } from '@codemirror/legacy-modes/mode/clike'
const languages = [
  ['js mjs cjs jsx', 'JavaScript', () => javascript({ jsx: true })],
  ['ts mts cts', 'TypeScript', () => javascript({ typescript: true })],
  ['tsx', 'TSX', () => javascript({ typescript: true, jsx: true })],
  ['css', 'CSS', css],
  ['html htm', 'HTML', html],
  ['json', 'JSON', json],
  ['md markdown', 'Markdown', markdown],
  ['py', 'Python', python],
  ['sql', 'SQL', sql],
  ['yml yaml', 'YAML', yaml],
  ...[
    ['swift', 'Swift', swift],
    ['rs', 'Rust', rust],
    ['sh zsh bash', 'Shell', shell],
    ['c h', 'C', c],
    ['cpp cc cxx hpp', 'C++', cpp],
    ['cs', 'C#', csharp],
    ['java', 'Java', java],
  ].map(([ext, name, parser]) => [
    ext,
    name,
    () => StreamLanguage.define(parser),
  ]),
]
export const language = (path) =>
  languages.find(([ext]) =>
    ext.split(' ').includes(path.split('.').pop().toLowerCase()),
  ) || ['', 'Testo', () => []]
const settings = new Compartment()
const phrases = {
  Find: 'Trova',
  Replace: 'Sostituisci',
  next: 'Avanti',
  previous: 'Indietro',
  all: 'Tutti',
  'match case': 'Maiuscole',
  'by word': 'Parola intera',
  regexp: 'Regex',
  replace: 'Sostituisci',
  'replace all': 'Sostituisci tutto',
  'Go to line': 'Vai alla riga',
  go: 'Vai',
  close: 'Chiudi',
  'No results': 'Nessun risultato',
}
// Reconfigure the view on tab switches without discarding history or selections.
export function mount(parent, file, write, wrap, update) {
  const extensions = [
    language(file.path)[2](),
    EditorState.readOnly.of(!write),
    EditorView.editable.of(write),
    wrap ? EditorView.lineWrapping : [],
    EditorView.updateListener.of((change) => {
      if (change.docChanged) file.text = change.state.doc.toString()
      if (change.docChanged || change.selectionSet) update(change.state)
    }),
  ]
  const state = file.state
    ? file.state.update({ effects: settings.reconfigure(extensions) }).state
    : EditorState.create({
        doc: file.text,
        extensions: [
          basicSetup,
          color,
          EditorState.phrases.of(phrases),
          keymap.of([indentWithTab]),
          settings.of(extensions),
        ],
      })
  const view = new EditorView({ parent, state })
  if (file.scroll) view.scrollDOM.scrollTop = file.scroll
  update(view.state)
  return view
}
import { tags } from '@lezer/highlight'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
const color = syntaxHighlighting(
  HighlightStyle.define([
    {
      tag: [tags.keyword, tags.modifier],
      color: 'light-dark(#7540ad,#d1a6ff)',
      fontWeight: '600',
    },
    { tag: [tags.string, tags.regexp], color: 'light-dark(#06725c,#74dfbb)' },
    {
      tag: [tags.number, tags.bool, tags.null],
      color: 'light-dark(#ae4700,#ffb778)',
    },
    {
      tag: [tags.propertyName, tags.function(tags.variableName), tags.link],
      color: 'var(--blue)',
    },
    {
      tag: [tags.className, tags.tagName, tags.typeName, tags.attributeName],
      color: 'light-dark(#ad2856,#ff9cb8)',
    },
    { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  ]),
)
