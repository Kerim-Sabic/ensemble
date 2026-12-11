// The editor's look, in Ensemble's tokens only (CSS variables), so light and dark both follow the app.
import { EditorView } from '@codemirror/view'

const SANS = "var(--font-sans, 'Inter Variable', 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif)"
const MONO = "var(--font-mono, 'JetBrains Mono Variable', 'Cascadia Code', Consolas, ui-monospace, monospace)"
const ACCENT = 'var(--accent, var(--a2, var(--link)))'
const ACCENT_SOFT = 'var(--accent-soft, var(--a-soft, color-mix(in oklab, var(--link) 9%, transparent)))'

export const cortexTheme = EditorView.theme({
  '&': {
    color: 'var(--ink)',
    backgroundColor: 'transparent',
    fontSize: '14.5px',
  },
  '&.cm-focused': { outline: 'none' },
  // Find in the note: every match, and the one the cursor is on. The search panel itself is never shown.
  '.cm-panels': { display: 'none' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in oklab, var(--warn) 34%, transparent)', borderRadius: '2px' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--warn)', color: '#17140d' },
  '.cm-scroller': {
    fontFamily: SANS,
    lineHeight: '1.62',
  },
  '.cm-content': {
    padding: '0 0 28px',
    caretColor: 'var(--ink) !important',
    userSelect: 'text',
    WebkitUserSelect: 'text',
    overflowWrap: 'anywhere',
  },
  '.cm-line': { padding: '0' },
  // CodeMirror puts an <img> "widget buffer" on both sides of every hidden mark. An image is a line-break
  // opportunity, so "*word*," could wrap before its comma. Hidden marks only exist on lines without the cursor,
  // where the buffers have no job, so those are taken out of the flow.
  '.cm-widgetBuffer:has(+ span[contenteditable="false"]:empty), span[contenteditable="false"]:empty + .cm-widgetBuffer': { display: 'none' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--ink)', borderLeftWidth: '1.5px' },
  '.cm-content ::selection, .cm-line::selection': { backgroundColor: 'color-mix(in oklab, var(--link) 26%, transparent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'color-mix(in oklab, var(--link) 26%, transparent) !important' },

  // Syntax shown on the cursor's line.
  '.cm-md-mark': { color: 'var(--ink-4)' },

  // Headings.
  '.cm-h': { fontWeight: '620', letterSpacing: '-0.015em', lineHeight: '1.3' },
  '.cm-h1': { fontSize: '1.4em', paddingTop: '0.6em', paddingBottom: '0.18em' },
  '.cm-h2': { fontSize: '1.22em', paddingTop: '0.55em', paddingBottom: '0.15em' },
  '.cm-h3': { fontSize: '1.08em', paddingTop: '0.45em', paddingBottom: '0.1em' },
  '.cm-h4': { fontSize: '1em', paddingTop: '0.35em', paddingBottom: '0.05em' },
  '.cm-setext-under': { fontSize: '0.75em', lineHeight: '1' },

  // Inline.
  '.cm-strong': { fontWeight: '620' },
  '.cm-em': { fontStyle: 'italic' },
  '.cm-strike': { textDecoration: 'line-through', textDecorationColor: 'var(--ink-3)' },
  '.cm-hl': { backgroundColor: 'color-mix(in oklab, var(--warn) 24%, transparent)', borderRadius: '3px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' },
  '.cm-code': {
    fontFamily: MONO,
    fontSize: '0.875em',
    padding: '0.14em 0.38em',
    borderRadius: '5px',
    backgroundColor: 'var(--surface-3)',
    fontFeatureSettings: "'calt' 0",
    boxDecorationBreak: 'clone',
    WebkitBoxDecorationBreak: 'clone',
  },
  '.cm-link': { color: 'var(--link)', textDecoration: 'none' },
  '.cm-link[data-href], .cm-link[data-wikilink]': { cursor: 'pointer' },
  '.cm-link[data-href]:hover, .cm-link[data-wikilink]:hover': { textDecoration: 'underline', textUnderlineOffset: '3px' },
  '.cm-wikilink-sep': { color: 'var(--ink-3)' },
  '.cm-tag': {
    color: 'var(--link)',
    backgroundColor: 'color-mix(in oklab, var(--link) 9%, transparent)',
    borderRadius: '999px',
    padding: '0.06em 0.45em',
    fontSize: '0.92em',
  },

  // Lists and tasks.
  '.cm-bullet': { display: 'inline-block', minWidth: '0.62em', color: 'var(--ink-3)', textAlign: 'center', fontSize: '1.15em', lineHeight: '1' },
  '.cm-list-num': { color: 'var(--ink-3)' },
  '.cm-indent': { fontFamily: MONO, fontSize: '0.875em' },
  '.cm-task-box': {
    position: 'relative',
    top: '2px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '15px',
    height: '15px',
    marginRight: '0.5em',
    borderRadius: '4px',
    verticalAlign: 'baseline',
    boxShadow: 'inset 0 0 0 1.25px var(--ink-4)',
    cursor: 'pointer',
    transition: 'background-color 0.15s, box-shadow 0.15s',
  },
  '.cm-task-box:hover': { boxShadow: 'inset 0 0 0 1.25px var(--ink-3)' },
  '.cm-task-on, .cm-task-on:hover': { backgroundColor: 'var(--ok)', boxShadow: 'none', color: '#fff' },
  '.cm-task-check': { width: '11px', height: '11px', strokeWidth: '3' },
  '.cm-task-done': { color: 'var(--ink-3)', textDecoration: 'line-through', textDecorationColor: 'var(--ink-4)' },

  // Blocks.
  '.cm-quote': { boxShadow: 'inset 2px 0 0 var(--line-2)', paddingLeft: '0.95em', color: 'var(--ink-2)' },
  '.cm-callout': { padding: '0 14px' },
  '.cm-callout-first': { paddingTop: '9px', borderTopLeftRadius: '10px', borderTopRightRadius: '10px' },
  '.cm-callout-last': { paddingBottom: '9px', borderBottomLeftRadius: '10px', borderBottomRightRadius: '10px' },
  '.cm-callout-note': { backgroundColor: ACCENT_SOFT, boxShadow: `inset 2px 0 0 ${ACCENT}` },
  '.cm-callout-warn': { backgroundColor: 'var(--warn-soft)', boxShadow: 'inset 2px 0 0 var(--warn)' },
  '.cm-callout-bad': { backgroundColor: 'var(--bad-soft)', boxShadow: 'inset 2px 0 0 var(--bad)' },
  '.cm-callout-ok': { backgroundColor: 'var(--ok-soft)', boxShadow: 'inset 2px 0 0 var(--ok)' },
  '.cm-callout-title': { fontWeight: '620' },
  '.cm-callout-note .cm-callout-title': { color: ACCENT },
  '.cm-callout-warn .cm-callout-title': { color: 'var(--warn)' },
  '.cm-callout-bad .cm-callout-title': { color: 'var(--bad)' },
  '.cm-callout-ok .cm-callout-title': { color: 'var(--ok)' },
  '.cm-callout .cm-quote': { boxShadow: 'none', paddingLeft: '0' },

  '.cm-codeblock': {
    fontFamily: MONO,
    fontSize: '12.5px',
    lineHeight: '1.6',
    backgroundColor: 'var(--surface-3)',
    padding: '0 14px',
    fontFeatureSettings: "'calt' 0",
    tabSize: '2',
  },
  '.cm-codeblock-first': { paddingTop: '6px', borderTopLeftRadius: '10px', borderTopRightRadius: '10px' },
  '.cm-codeblock-last': { paddingBottom: '6px', borderBottomLeftRadius: '10px', borderBottomRightRadius: '10px' },
  '.cm-codeblock-fence': { fontSize: '11px', lineHeight: '1.5', color: 'var(--ink-3)' },
  '.cm-code-info': { color: 'var(--ink-3)' },

  '.cm-hr': {
    backgroundImage: 'linear-gradient(var(--line), var(--line))',
    backgroundSize: '100% 1px',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
  },

  '.cm-table': { fontFamily: MONO, fontSize: '12.5px', lineHeight: '1.75', fontFeatureSettings: "'calt' 0" },
  '.cm-table-head': { fontWeight: '600' },
  '.cm-table-delim, .cm-table-pipe, .cm-table-pad-dash': { color: 'var(--ink-4)' },
  '.cm-table-pad': { whiteSpace: 'pre' },


  // Frontmatter.
  '.cm-fm-raw': {
    fontFamily: MONO,
    fontSize: '12.5px',
    lineHeight: '1.7',
    color: 'var(--ink-2)',
    backgroundColor: 'var(--surface-2)',
    padding: '0 12px',
    fontFeatureSettings: "'calt' 0",
  },
  '.cm-fm-edge': { color: 'var(--ink-4)' },
  '.cm-fm-first': { paddingTop: '6px', borderTopLeftRadius: '10px', borderTopRightRadius: '10px' },
  '.cm-fm-last': { paddingBottom: '6px', borderBottomLeftRadius: '10px', borderBottomRightRadius: '10px', marginBottom: '0' },
  '.cm-props': {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '6px',
    padding: '2px 0 12px',
    fontFamily: SANS,
    lineHeight: 'normal',
    cursor: 'text',
  },
  '.cm-prop': {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    height: '24px',
    maxWidth: '100%',
    padding: '0 10px',
    borderRadius: '999px',
    backgroundColor: 'var(--surface-2)',
    boxShadow: 'inset 0 0 0 1px var(--line)',
    fontSize: '11.5px',
    transition: 'background-color 0.15s',
  },
  '.cm-props:hover .cm-prop': { backgroundColor: 'var(--surface-3)' },
  '.cm-prop-key': { color: 'var(--ink-3)', whiteSpace: 'nowrap' },
  '.cm-prop-value': { color: 'var(--ink-2)', minWidth: '0', maxWidth: '40ch', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  '.cm-prop-empty': { color: 'var(--ink-3)' },

  // Embeds.
  '.cm-embed': { display: 'block', margin: '6px 0', lineHeight: '0' },
  '.cm-embed-img': { display: 'block', maxWidth: '100%', maxHeight: '360px', borderRadius: '10px', objectFit: 'contain' },
  '.cm-embed-loading': {
    width: 'min(100%, 320px)',
    height: '120px',
    borderRadius: '10px',
    backgroundColor: 'var(--surface-2)',
    boxShadow: 'inset 0 0 0 1px var(--line)',
  },
  '.cm-embed-loading .cm-embed-img': { display: 'none' },
  '.cm-embed-missing': { display: 'inline', margin: '0', lineHeight: 'inherit' },
  '.cm-embed-chip': {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    height: '24px',
    maxWidth: '100%',
    padding: '0 10px',
    borderRadius: '8px',
    backgroundColor: 'var(--surface-2)',
    boxShadow: 'inset 0 0 0 1px var(--line)',
    color: 'var(--ink-3)',
    fontFamily: SANS,
    fontSize: '12.5px',
    fontWeight: '400',
    lineHeight: 'normal',
    verticalAlign: 'middle',
  },
  '.cm-embed-note': { cursor: 'pointer', transition: 'color 0.15s' },
  '.cm-embed-note:hover': { color: 'var(--ink-2)' },
  '.cm-embed-icon': { width: '13px', height: '13px', flexShrink: '0' },
  '.cm-embed-label': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})
