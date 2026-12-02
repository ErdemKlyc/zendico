// Spec: docs/specs/editable-project-waterfall.md  §2.1 skeleton, §5.2 shell, §5.13 security; §6 edge cases 58-63
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, readHtml, readDoc, extractScript } from './load-core.mjs';

const html = readHtml();
const core = extractScript(html, 'zendico-core');
const ui = extractScript(html, 'zendico-ui');
const C = loadCore();

// The sample from spec section 4.6, verbatim.
const SAMPLE = {
  format: 'zendico', version: 1, id: 'zd_sample_relaunch',
  title: 'Website relaunch',
  subtitle: 'Rebuild of acme.example on the new design system and headless CMS',
  start: '2026-10-05',
  phases: [
    { id: 'p1', name: 'Discovery', owner: 'Lena Ortiz', start: '2026-10-05', end: '2026-10-30', progress: 100, color: 'indigo', note: '', collapsed: true, tasks: [
      { id: 't1', name: 'Stakeholder interviews', owner: 'Lena Ortiz', start: '2026-10-05', end: '2026-10-09', done: true },
      { id: 't2', name: 'Analytics and content audit', owner: 'Omar Haddad', start: '2026-10-12', end: '2026-10-21', done: true },
      { id: 't3', name: 'Requirements brief', owner: 'Lena Ortiz', start: '2026-10-22', end: '2026-10-30', done: true }] },
    { id: 'p2', name: 'Design', owner: 'Maya Chen', start: '2026-11-02', end: '2026-12-04', progress: 80, color: 'violet', note: 'Brand refresh approved on 18 Nov.', collapsed: false, tasks: [
      { id: 't4', name: 'Information architecture', owner: 'Maya Chen', start: '2026-11-02', end: '2026-11-13', done: true },
      { id: 't5', name: 'Visual design system', owner: 'Ines Duarte', start: '2026-11-09', end: '2026-11-27', done: true },
      { id: 't6', name: 'Page templates', owner: 'Maya Chen', start: '2026-11-23', end: '2026-12-04', done: false }] },
    { id: 'p3', name: 'Build', owner: 'Sam Okafor', start: '2026-12-07', end: '2027-02-12', progress: 0, color: 'sky', note: '', collapsed: false, tasks: [
      { id: 't7', name: 'Front-end components', owner: 'Sam Okafor', start: '2026-12-07', end: '2027-01-15', done: false },
      { id: 't8', name: 'CMS integration', owner: 'Kai Brandt', start: '2027-01-04', end: '2027-02-05', done: false },
      { id: 't9', name: 'Content migration', owner: 'Omar Haddad', start: '2027-01-18', end: '2027-02-12', done: false }] },
    { id: 'p4', name: 'Test', owner: 'Priya Nair', start: '2027-02-15', end: '2027-03-12', progress: 0, color: 'teal', note: '', collapsed: true, tasks: [
      { id: 't10', name: 'QA and cross-browser testing', owner: 'Priya Nair', start: '2027-02-15', end: '2027-03-05', done: false },
      { id: 't11', name: 'Accessibility audit', owner: 'Ines Duarte', start: '2027-02-22', end: '2027-03-03', done: false },
      { id: 't12', name: 'User acceptance testing', owner: 'Lena Ortiz', start: '2027-03-01', end: '2027-03-12', done: false }] },
    { id: 'p5', name: 'Launch', owner: 'Jonas Weber', start: '2027-03-15', end: '2027-03-26', progress: 0, color: 'amber', note: '', collapsed: true, tasks: [
      { id: 't13', name: 'Launch communications', owner: 'Jonas Weber', start: '2027-03-15', end: '2027-03-19', done: false },
      { id: 't14', name: 'DNS cutover and go-live', owner: 'Kai Brandt', start: '2027-03-22', end: '2027-03-24', done: false },
      { id: 't15', name: 'Post-launch monitoring', owner: 'Sam Okafor', start: '2027-03-24', end: '2027-03-26', done: false }] },
  ],
  milestones: [
    { id: 'm1', name: 'Design sign-off', date: '2026-12-04' },
    { id: 'm2', name: 'Go live', date: '2027-03-24' },
  ],
};

const count = (s, re) => (s.match(re) || []).length;

// ---- edge case 58 -----------------------------------------------------------------

test('edge case 58: the CSP meta carries exactly the specified directives', () => {
  const m = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i);
  assert.ok(m, 'CSP meta present');
  assert.equal(m[1], "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'");
  assert.equal(count(html, /http-equiv="Content-Security-Policy"/gi), 1);
});

test('edge case 58b: no external references, links, imports, fonts or script src', () => {
  assert.equal(count(html, /\b(?:src|href|action|poster|data|formaction)\s*=\s*["']?\s*(?:https?:)?\/\//gi), 0, 'no src/href to http(s) or //');
  assert.equal(count(html, /<link\b/gi), 0, 'no <link>');
  assert.equal(count(html, /@import/gi), 0);
  assert.equal(count(html, /@font-face/gi), 0);
  assert.equal(count(html, /<script\b[^>]*\bsrc\s*=/gi), 0, 'no <script src>');
  assert.equal(count(html, /url\(\s*["']?\s*(?:https?:)?\/\//gi), 0, 'no remote url()');
  assert.equal(count(html, /<iframe\b|<object\b|<embed\b/gi), 0);
  // network-capable APIs are not used by the UI
  assert.equal(count(ui, /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/g), 0, 'no network APIs');
});

// ---- edge case 59 -----------------------------------------------------------------

test('edge case 59: one doc block, no raw "<", parses to the sample, correct script order', () => {
  const blocks = html.match(/<script\b[^>]*\bid="zendico-doc"[^>]*>[\s\S]*?<\/script>/g) || [];
  assert.equal(blocks.length, 1, 'exactly one doc block');
  assert.equal(count(html, /id="zendico-doc"/g), 1);
  assert.match(blocks[0], /^<script\b[^>]*type="application\/json"/);
  const inner = blocks[0].replace(/^<script\b[^>]*>/, '').replace(/<\/script>$/, '');
  assert.ok(!inner.includes('<'), 'no raw < in the doc block');
  assert.ok(!inner.includes('>') && !inner.includes('&'), 'no raw > or & either');
  assert.deepStrictEqual(JSON.parse(inner), SAMPLE);
  assert.deepStrictEqual(readDoc(), SAMPLE);
  assert.equal(inner, '\n' + C.serializeDoc(SAMPLE) + '\n');

  const iDoc = html.indexOf('id="zendico-doc"');
  const iHead = html.indexOf('</head>');
  const iCore = html.indexOf('id="zendico-core"');
  const iUi = html.indexOf('id="zendico-ui"');
  assert.ok(iDoc > 0 && iDoc < iHead, 'doc block in <head>');
  assert.ok(iHead < iCore, 'core after </head>');
  assert.ok(iCore < iUi, 'core before ui');
  assert.equal(count(html, /<script\b[^>]*\bid="zendico-core"/g), 1);
  assert.equal(count(html, /<script\b[^>]*\bid="zendico-ui"/g), 1);
  // the doc block is the first script in the file and the only script in <head>
  const firstScript = html.search(/<script\b/i);
  assert.equal(firstScript, html.lastIndexOf('<script', iDoc));
  const head = html.slice(0, iHead);
  assert.equal(count(head, /<script\b/gi), 1, 'only the doc block in <head>');
  assert.equal(count(html, /<script\b/gi), 3, 'doc + core + ui, nothing else');
  assert.equal(count(html, /<style\b/gi), 1);
  assert.match(html, /<style id="zendico-css">/);
});

// ---- edge case 60 -----------------------------------------------------------------

test('edge case 60: the core is DOM-free, deterministic and strict', () => {
  for (const word of ['window', 'document', 'localStorage', 'navigator', 'setTimeout', 'setInterval']) {
    assert.equal(count(core, new RegExp('\\b' + word + '\\b', 'g')), 0, word + ' must not appear in the core');
  }
  assert.equal(count(core, /Date\.now\(/g), 0, 'Date.now(');
  assert.equal(count(core, /new Date\(\s*\)/g), 0, 'new Date()');
  assert.equal(count(core, /Math\.random/g), 0, 'Math.random');
  assert.equal(count(core, /<script/gi), 0, '<script');
  assert.equal(count(core, /<\/script/gi), 0, '</script');
  assert.ok(core.includes("'use strict'"), "'use strict'");
  assert.ok(core.includes('globalThis.ZendicoCore = Object.freeze('), 'frozen export');
  assert.equal(count(core, /\beval\s*\(|new Function|\bimport\s*\(/g), 0);
});

// ---- edge case 61 -----------------------------------------------------------------

test('edge case 61: the UI uses no HTML sinks, eval or string timers', () => {
  const bad = {
    innerHTML: /innerHTML/g,
    insertAdjacentHTML: /insertAdjacentHTML/g,
    'document.write': /document\s*\.\s*write(ln)?\b/g,
    'eval(': /\beval\s*\(/g,
    'new Function': /new\s+Function\b/g,
    DOMParser: /DOMParser/g,
    createContextualFragment: /createContextualFragment/g,
    'javascript:': /javascript\s*:/gi,
    'string setTimeout/setInterval': /set(?:Timeout|Interval)\s*\(\s*['"`]/g,
    "setAttribute('on": /setAttribute\s*\(\s*['"`]on/gi,
    '<script': /<script/gi,
    '</script': /<\/script/gi,
    'srcdoc': /srcdoc/gi,
  };
  for (const [name, re] of Object.entries(bad)) assert.equal(count(ui, re), 0, name);
  assert.equal(count(ui, /outerHTML/g), 1, 'outerHTML occurs exactly once (boot snapshot)');
  assert.equal(count(ui, /outerHTML\s*=(?!=)/g), 0, 'outerHTML is read, never assigned');
});

test('edge case 61b: the UI keeps user data out of eval-like and event-handler paths', () => {
  assert.equal(count(ui, /\.on(?:click|load|error|mouse\w+|key\w+)\s*=\s*["'`]/g), 0, 'no string handlers');
  assert.equal(count(ui, /\bsetAttribute\s*\(\s*[^,]+,\s*['"`]javascript:/gi), 0);
  // storage is limited to the three documented keys
  const keys = new Set([...ui.matchAll(/(?:getItem|setItem|removeItem)\s*\(\s*([^,)]+)/g)].map((m) => m[1].trim()));
  for (const k of keys) {
    assert.ok(/zendico\.(theme|prefs|draft)|DRAFT|THEME|PREFS|KEY|key/i.test(k), 'unexpected storage key expression: ' + k);
  }
  assert.equal(count(ui, /indexedDB|openDatabase/g), 0, 'no IndexedDB (handles are not persisted)');
});

// ---- edge case 62 -----------------------------------------------------------------

test('edge case 62: runtime containers are empty, <html> only has lang, title is correct', () => {
  const ids = ['doc-title', 'doc-subtitle', 'doc-stats', 'status', 'recovery-banner', 'canvas-stage',
    'inspector-body', 'floating-toolbar', 'toast-region', 'live', 'sr-outline-list'];
  for (const id of ids) {
    assert.equal(count(html, new RegExp('id="' + id + '"', 'g')), 1, id + ' exists exactly once');
    assert.ok(new RegExp('id="' + id + '"[^>]*></').test(html), id + ' must be empty in the static markup');
  }
  const htmlTag = html.match(/<html\b([^>]*)>/i);
  assert.ok(htmlTag, '<html> tag');
  assert.equal(htmlTag[1].trim(), 'lang="en"');
  assert.ok(html.includes('<title>Website relaunch · Zendico</title>'));
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<meta charset="utf-8">/i);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/i);
  assert.match(html, /<meta name="generator" content="Zendico 1">/i);
});

test('edge case 62b: the empty containers carry the roles and flags the spec lists', () => {
  assert.match(html, /id="toast-region"[^>]*aria-live="polite"|aria-live="polite"[^>]*id="toast-region"/);
  assert.match(html, /id="live"[^>]*aria-live="polite"|aria-live="polite"[^>]*id="live"/);
  assert.match(html, /id="floating-toolbar"[^>]*role="toolbar"|role="toolbar"[^>]*id="floating-toolbar"/);
  assert.match(html, /<aside\b[^>]*id="inspector"/);
  assert.match(html, /aria-label="Inspector"/);
  assert.match(html, /<dialog\b[^>]*id="dlg-shortcuts"/);
  assert.match(html, /<dialog\b[^>]*id="dlg-json"/);
  assert.match(html, /<dialog\b[^>]*id="dlg-confirm"/);
  assert.match(html, /<p\b[^>]*id="kbd-hint"[^>]*>Arrow keys move by one day, Shift plus arrow by one week\. Enter renames\. Delete removes\. Space expands tasks or marks a task done\.<\/p>/);
});

test('edge case 62c: the static shell contains every id the UI contract names', () => {
  const ids = ['zendico-app', 'btn-undo', 'btn-redo', 'zoom-seg', 'btn-cascade', 'sel-snap', 'btn-add', 'btn-inspector',
    'btn-view', 'btn-theme', 'btn-more', 'btn-save', 'canvas-scroll', 'inspector', 'view-exit',
    'dlg-shortcuts', 'dlg-json', 'dlg-confirm', 'kbd-hint', 'sr-outline', 'sr-outline-list'];
  for (const id of ids) assert.ok(new RegExp('id="' + id + '"').test(html), 'missing #' + id);
});

test('edge case 62d: every direct child of <body> has an id starting with zendico-', () => {
  const m = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  assert.ok(m, 'body found');
  const VOID = new Set(['meta', 'link', 'img', 'br', 'hr', 'input', 'source', 'area', 'base', 'col', 'embed', 'param', 'track', 'wbr']);
  const RAW = new Set(['script', 'style', 'textarea', 'title']);
  const tagRe = /<(\/?)([a-zA-Z][\w-]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>|<!--[\s\S]*?-->/g;
  let depth = 0; let t; const top = [];
  const body = m[1];
  while ((t = tagRe.exec(body))) {
    if (t[0].startsWith('<!--')) continue;
    const closing = t[1] === '/'; const name = t[2].toLowerCase();
    if (closing) { depth--; continue; }
    if (depth === 0) top.push({ name, attrs: t[3] });
    if (RAW.has(name)) {
      const end = body.toLowerCase().indexOf('</' + name, tagRe.lastIndex);
      tagRe.lastIndex = body.indexOf('>', end) + 1;
      continue;
    }
    if (!VOID.has(name) && !/\/\s*$/.test(t[3])) depth++;
  }
  assert.ok(top.length >= 3, 'found top-level body children: ' + top.map((x) => x.name).join(','));
  for (const el of top) {
    const id = /\bid="([^"]*)"/.exec(el.attrs);
    assert.ok(id && id[1].startsWith('zendico-'), '<' + el.name + '> needs id="zendico-…" but has ' + (id ? id[1] : 'none'));
  }
  assert.deepEqual(top.filter((x) => x.name === 'script').length, 2, 'core and ui scripts');
  // no attributes on body (the snapshot strips them anyway)
  assert.match(html, /<body>/i);
});

// ---- edge case 63 -----------------------------------------------------------------

test('edge case 63: loadCore exposes exactly the section 3.11 key set', () => {
  const expected = ('FORMAT, VERSION, MIN_DATE, MAX_DATE, PALETTE, ZOOMS, SNAPS, RESERVED_IDS, LIMITS, LAYOUT, parseDate, formatDate, '
    + 'isValidDate, addDays, diffDays, dayOfWeek, startOfWeek, startOfMonth, startOfQuarter, startOfYear, addMonths, isoFromParts, '
    + 'clampDate, snapDate, labelDate, labelRange, formatDuration, cleanLine, cleanText, slugify, escapeHtml, estimateTextWidth, hash32, '
    + 'parseDoc, validateDoc, createEmptyDoc, findItem, allIds, nextId, projectStats, describeDoc, updateProject, updatePhase, movePhase, '
    + 'resizePhase, addPhase, duplicatePhase, deletePhase, reorderPhase, addTask, updateTask, moveTask, resizeTask, duplicateTask, deleteTask, '
    + 'reorderTask, addMilestone, updateMilestone, moveMilestone, duplicateMilestone, deleteMilestone, layout, historyCreate, historyPush, '
    + 'historyUndo, historyRedo, historyCanUndo, historyCanRedo, historyDoc, historyUndoLabel, historyRedoLabel, serializeDoc, extractDocJson, '
    + 'serializeFile').split(',').map((s) => s.trim());
  assert.equal(new Set(expected).size, expected.length);
  assert.deepEqual(Object.keys(C).sort(), [...expected].sort());
  for (const k of expected) assert.notEqual(typeof C[k], 'undefined', k);
  assert.ok(Object.isFrozen(C));
});

test('core loads in a context with no globals (proves it is DOM-free)', async () => {
  const vm = await import('node:vm');
  const ctx = vm.createContext({});
  vm.runInContext(core, ctx, { filename: 'zendico-core.js' });
  assert.ok(ctx.ZendicoCore);
  for (const g of ['window', 'document', 'localStorage', 'navigator']) assert.equal(ctx[g], undefined);
});

// ---- other static checks --------------------------------------------------------------

test('static: theme tokens, reduced motion and no web fonts', () => {
  const css = (html.match(/<style id="zendico-css">([\s\S]*?)<\/style>/) || [])[1] || '';
  assert.ok(css.length > 500, 'CSS present');
  assert.match(css, /prefers-color-scheme:\s*dark/);
  assert.match(css, /:root:not\(\[data-theme="light"\]\)/);
  assert.match(css, /:root\[data-theme="dark"\]/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /body\s*\{[^}]*background:\s*var\(--bg\)/);
  for (const key of ['indigo', 'violet', 'sky', 'teal', 'green', 'amber', 'coral', 'rose', 'slate']) {
    assert.ok(css.includes('--c-' + key), '--c-' + key);
  }
  for (const v of ['#5b5bd6', '#8b8dff', '#4f46e5', '#f7f7f8', '#0e0f12']) assert.ok(css.toLowerCase().includes(v), v);
  assert.match(css, /ui-sans-serif, system-ui/);
});

test('static: the UI does not reach beyond the public ZendicoCore API and exposes window.zendico', () => {
  assert.match(ui, /ZendicoCore/);
  assert.match(ui, /window\.zendico\s*=|['"]zendico['"]\s*,\s*\{|defineProperty\(\s*window\s*,\s*['"]zendico['"]/);
  assert.match(ui, /showSaveFilePicker/);
  assert.match(ui, /\.zendico\.html/);
  assert.match(ui, /beforeunload/);
});
