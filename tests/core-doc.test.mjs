// Spec: docs/specs/editable-project-waterfall.md  §3.4-3.6 text helpers, validation, model helpers; §6 edge cases 10-24, 37
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, readDoc, readHtml, plain } from './load-core.mjs';

const C = loadCore();

const base = (over = {}) => ({
  format: 'zendico', version: 1, id: 'd1', title: 'T', subtitle: '', start: '2026-01-05',
  phases: [], milestones: [], ...over,
});
const ph = (over = {}) => ({ id: 'p1', name: 'A', start: '2026-01-05', end: '2026-01-09', ...over });
const warnFor = (r, path) => r.warnings.filter((w) => w.path === path);
const hasPath = (list, path) => list.some((i) => i.path === path);

function ownKeysDeep(o, acc = []) {
  if (o && typeof o === 'object') {
    for (const k of Reflect.ownKeys(o)) { acc.push(k); ownKeysDeep(o[k], acc); }
  }
  return acc;
}

// ---- validation edge cases -------------------------------------------------

test('edge case 10: the sample in the file validates clean and is a fixed point', () => {
  const sample = readDoc();
  const r = C.validateDoc(sample);
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.errors), []);
  assert.deepEqual(plain(r.warnings), []);
  assert.deepStrictEqual(plain(r.doc), sample);
  assert.equal(JSON.stringify(r.doc), JSON.stringify(sample), 'key order is the normalized order');
});

test('edge case 11: non-object inputs and non-JSON text', () => {
  for (const bad of [null, [], 'x', 5, true, undefined]) {
    const r = C.validateDoc(bad);
    assert.equal(r.ok, false, String(bad));
    assert.equal(r.doc, null);
    assert.ok(r.errors.length >= 1);
    assert.ok(hasPath(r.errors, '(root)'), 'root error for ' + String(bad));
  }
  const p = C.parseDoc('this is not json');
  assert.equal(p.ok, false);
  assert.match(p.errors[0].message, /^Invalid JSON: /);
  const n = C.parseDoc(42);
  assert.equal(n.ok, false);
  assert.equal(n.errors[0].path, '(root)');
  assert.equal(n.errors[0].message, 'Expected text');
});

test('edge case 12: format and version errors', () => {
  assert.equal(C.validateDoc(base({ format: 'bento' })).ok, false);
  assert.match(C.validateDoc(base({ format: 'bento' })).errors[0].message, /Not a Zendico project/);
  const v2 = C.validateDoc(base({ version: 2 }));
  assert.equal(v2.ok, false);
  assert.match(v2.errors.map((e) => e.message).join('|'), /newer Zendico \(version 2\)/);
  assert.equal(C.validateDoc(base({ version: '1' })).ok, false);
  assert.equal(C.validateDoc(base({ version: 0 })).ok, false);
  assert.match(C.validateDoc(base({ version: 1.5 })).errors[0].message, /Unsupported version/);
  assert.equal(C.validateDoc(base({ version: 1 })).ok, true);
});

test('edge case 13: prototype pollution is inert (checked inside the vm realm)', () => {
  const text = '{"format":"zendico","version":1,"start":"2026-01-05","__proto__":{"polluted":1},'
    + '"phases":[{"__proto__":{"x":1},"id":"__proto__","name":"A","start":"2026-01-05","end":"2026-01-09"}]}';
  const r = C.parseDoc(text);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  // outer realm
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
  // vm realm: the output object's own Object constructor/prototype
  const VmObject = r.doc.constructor;
  assert.equal(VmObject.name, 'Object');
  assert.equal(new VmObject().polluted, undefined);
  assert.equal(VmObject.prototype.polluted, undefined);
  assert.equal(Object.getPrototypeOf(r.doc), VmObject.prototype);
  assert.equal(Object.getPrototypeOf(r.doc.phases[0]), VmObject.prototype);
  assert.equal(r.doc.phases[0].x, undefined);
  // no own __proto__ anywhere in output
  assert.ok(!ownKeysDeep(r.doc).includes('__proto__'));
  assert.equal(r.doc.phases[0].id, 'p1');
  const unknown = r.warnings.filter((w) => /Unknown field ignored/.test(w.message) && /__proto__$/.test(w.path));
  assert.ok(unknown.length >= 2, 'warnings for root and phase __proto__: ' + JSON.stringify(r.warnings));
  assert.ok(r.warnings.some((w) => /phases\[0\]\.id$/.test(w.path)), 'id regeneration warns');
});

test('edge case 13b: constructor / prototype keys are dropped, not applied', () => {
  const text = '{"format":"zendico","version":1,"start":"2026-01-05","constructor":{"prototype":{"polluted":2}},'
    + '"phases":[{"id":"p1","name":"A","start":"2026-01-05","end":"2026-01-09","constructor":{"prototype":{"polluted":3}},"prototype":1}]}';
  const r = C.parseDoc(text);
  assert.equal(r.ok, true);
  assert.equal(r.doc.constructor.name, 'Object');
  assert.equal(new r.doc.constructor().polluted, undefined);
  assert.equal(({}).polluted, undefined);
  assert.ok(r.warnings.some((w) => /constructor$/.test(w.path) && /Unknown field ignored/.test(w.message)));
});

test('edge case 14: duplicate ids (first wins) and reserved ids are regenerated', () => {
  const r = C.validateDoc(base({ phases: [ph({ id: 'p1', tasks: [{ id: 'p1', name: 'T', start: '2026-01-05', end: '2026-01-06' }] })] }));
  assert.equal(r.ok, true);
  assert.equal(r.doc.phases[0].id, 'p1');
  const tid = r.doc.phases[0].tasks[0].id;
  assert.notEqual(tid, 'p1');
  assert.match(tid, /^t\d+$/);
  assert.ok(hasPath(r.warnings, 'phases[0].tasks[0].id'));
  const r2 = C.validateDoc(base({ phases: [ph({ id: 'constructor' })] }));
  assert.match(r2.doc.phases[0].id, /^p\d+$/);
  assert.ok(hasPath(r2.warnings, 'phases[0].id'));
  for (const reserved of C.RESERVED_IDS) {
    const rr = C.validateDoc(base({ phases: [ph({ id: reserved })] }));
    assert.notEqual(rr.doc.phases[0].id, reserved);
  }
  // duplicate across phases and milestones
  const r3 = C.validateDoc(base({
    phases: [ph({ id: 'x1' })],
    milestones: [{ id: 'x1', name: 'M', date: '2026-01-07' }],
  }));
  assert.equal(r3.doc.phases[0].id, 'x1');
  assert.match(r3.doc.milestones[0].id, /^m\d+$/);
  // invalid id (regex)
  const r4 = C.validateDoc(base({ phases: [ph({ id: 'has space' })] }));
  assert.match(r4.doc.phases[0].id, /^p\d+$/);
});

test('edge case 15: end < start is swapped; a task missing end is an error', () => {
  const r = C.validateDoc(base({ phases: [ph({ start: '2026-01-09', end: '2026-01-05' })] }));
  assert.equal(r.ok, true);
  assert.equal(r.doc.phases[0].start, '2026-01-05');
  assert.equal(r.doc.phases[0].end, '2026-01-09');
  assert.ok(r.warnings.length >= 1);
  const t = C.validateDoc(base({ phases: [ph({ tasks: [
    { id: 't1', name: 'a', start: '2026-01-05', end: '2026-01-06' },
    { id: 't2', name: 'b', start: '2026-01-06' },
  ] })] }));
  assert.equal(t.ok, false);
  assert.equal(t.doc, null);
  assert.ok(hasPath(t.errors, 'phases[0].tasks[1].end'), JSON.stringify(t.errors));
  // task end < start swapped too
  const s = C.validateDoc(base({ phases: [ph({ tasks: [{ id: 't1', name: 'a', start: '2026-01-08', end: '2026-01-06' }] })] }));
  assert.equal(s.doc.phases[0].tasks[0].start, '2026-01-06');
  assert.equal(s.doc.phases[0].tasks[0].end, '2026-01-08');
});

test('edge case 16: progress rounding, clamping and warnings', () => {
  const r = C.validateDoc(base({ phases: [
    ph({ id: 'a', progress: 150 }), ph({ id: 'b', progress: -3 }), ph({ id: 'c', progress: 42.6 }),
    ph({ id: 'd', progress: '50' }), ph({ id: 'e' }),
  ] }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.doc.phases.map((p) => p.progress), [100, 0, 43, 0, 0]);
  assert.equal(warnFor(r, 'phases[3].progress').length, 1, 'string progress warns');
  assert.equal(warnFor(r, 'phases[4].progress').length, 0, 'missing progress is silent');
});

test('edge case 17: invalid colour falls back to PALETTE[index % 9]; missing is silent', () => {
  const r = C.validateDoc(base({ phases: [
    ph({ id: 'a', color: 'teal' }), ph({ id: 'b', color: 'rose' }),
    ph({ id: 'c', color: 'red' }), ph({ id: 'd' }),
  ] }));
  assert.equal(r.doc.phases[0].color, 'teal');
  assert.equal(r.doc.phases[2].color, C.PALETTE[2]);
  assert.equal(r.doc.phases[3].color, C.PALETTE[3]);
  assert.equal(warnFor(r, 'phases[2].color').length, 1);
  assert.equal(warnFor(r, 'phases[3].color').length, 0);
});

test('edge case 18: string cleaning, truncation by code point, note keeps newlines', () => {
  const r = C.validateDoc(base({ phases: [
    ph({ id: 'a', name: 'A\nB‮C\u0000D' }),
    ph({ id: 'b', name: 'x'.repeat(500) }),
    ph({ id: 'c', name: 'a'.repeat(79) + '\u{1F600}' + 'b' }),
    ph({ id: 'd', note: 'line1\r\nline2\nline3' }),
  ] }));
  assert.equal(r.ok, true);
  assert.equal(r.doc.phases[0].name, 'A BCD');
  assert.equal(Array.from(r.doc.phases[1].name).length, 80);
  assert.ok(warnFor(r, 'phases[1].name').length >= 1, 'truncation warns');
  const emoji = Array.from(r.doc.phases[2].name);
  assert.equal(emoji.length, 80);
  assert.equal(emoji[79], '\u{1F600}');
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(r.doc.phases[2].name), 'no lone high surrogate');
  assert.equal(r.doc.phases[3].note, 'line1\nline2\nline3');
});

test('edge case 19: limits are enforced exactly', () => {
  const phases = (n, tasksEach = 0) => Array.from({ length: n }, (_, i) => ph({
    id: 'p' + (i + 1),
    tasks: Array.from({ length: tasksEach }, (_, j) => ({ id: 't' + (i * 1000 + j + 1), name: 'x', start: '2026-01-05', end: '2026-01-06' })),
  }));
  assert.equal(C.validateDoc(base({ phases: phases(100) })).ok, true);
  assert.equal(C.validateDoc(base({ phases: phases(101) })).ok, false);
  // tasks per phase
  assert.equal(C.validateDoc(base({ phases: phases(1, 100) })).ok, true);
  assert.equal(C.validateDoc(base({ phases: phases(1, 101) })).ok, false);
  // total tasks: 20 x 100 = 2000 ok, plus one more is too many
  assert.equal(C.validateDoc(base({ phases: phases(20, 100) })).ok, true);
  const over = phases(21, 100);
  over[20].tasks = [{ id: 'tx', name: 'x', start: '2026-01-05', end: '2026-01-06' }];
  const r = C.validateDoc(base({ phases: over.slice(0, 20).concat(over[20]) }));
  assert.equal(r.ok, false);
  // milestones
  const ms = (n) => Array.from({ length: n }, (_, i) => ({ id: 'm' + (i + 1), name: 'M', date: '2026-01-05' }));
  assert.equal(C.validateDoc(base({ milestones: ms(100) })).ok, true);
  assert.equal(C.validateDoc(base({ milestones: ms(101) })).ok, false);
});

test('edge case 20: oversized text reports "too large" before JSON.parse', () => {
  const big = 'x'.repeat(2000001);
  const r = C.parseDoc(big);
  assert.equal(r.ok, false);
  assert.match(r.errors[0].message, /too large/i);
  assert.ok(!r.errors.some((e) => /Invalid JSON/.test(e.message)));
  // exactly at the limit is parsed (and fails as invalid JSON, not too large)
  const r2 = C.parseDoc('x'.repeat(2000000));
  assert.ok(!r2.errors.some((e) => /too large/i.test(e.message)));
});

test('edge case 21: unknown root keys are warned; warnings are capped at 100', () => {
  const r = C.validateDoc(base({ settings: { a: 1 }, foo: 2 }));
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => /settings$/.test(w.path) && /Unknown field ignored/.test(w.message)));
  assert.ok(r.warnings.some((w) => /foo$/.test(w.path)));
  assert.ok(!('settings' in r.doc) && !('foo' in r.doc));
  const many = base();
  for (let i = 0; i < 150; i++) many['k' + i] = i;
  const m = C.validateDoc(many);
  assert.equal(m.ok, true);
  assert.equal(m.warnings.length, C.LIMITS.maxWarnings);
  const last = m.warnings[m.warnings.length - 1];
  assert.match(last.message, /and \d+ more/);
  assert.equal(last.path, '(root)');
});

test('edge case 22: a missing doc id is derived deterministically from title and start', () => {
  const raw = { format: 'zendico', version: 1, title: 'T', start: '2026-01-05' };
  const a = C.validateDoc(raw);
  const b = C.validateDoc({ ...raw });
  assert.equal(a.ok, true);
  assert.equal(a.doc.id, 'zd_' + C.hash32('T|2026-01-05'));
  assert.equal(a.doc.id, b.doc.id);
  assert.ok(hasPath(a.warnings, 'id'));
  assert.notEqual(C.validateDoc({ ...raw, title: 'Other' }).doc.id, a.doc.id);
});

test('edge case 23: missing doc start uses the earliest phase start, or errors without phases', () => {
  const r = C.validateDoc({ format: 'zendico', version: 1, id: 'd', title: 'T',
    phases: [ph({ id: 'a', start: '2026-03-02', end: '2026-03-06' }), ph({ id: 'b', start: '2026-02-02', end: '2026-02-06' })] });
  assert.equal(r.ok, true);
  assert.equal(r.doc.start, '2026-02-02');
  assert.ok(hasPath(r.warnings, 'start'));
  const e = C.validateDoc({ format: 'zendico', version: 1, id: 'd', title: 'T' });
  assert.equal(e.ok, false);
  assert.ok(hasPath(e.errors, 'start'));
  const bad = C.validateDoc(base({ start: 'nope' }));
  assert.equal(bad.ok, false);
});

test('edge case 24: parseDoc accepts a whole zendico.html source', () => {
  const html = readHtml();
  const r = C.parseDoc(html);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepStrictEqual(plain(r.doc), readDoc());
  const none = C.parseDoc('<html><body><p>hello</p></body></html>');
  assert.equal(none.ok, false);
  assert.match(none.errors[0].message, /No Zendico project found in this HTML/);
  // leading whitespace before '<'
  assert.equal(C.parseDoc('\n  ' + html).ok, true);
});

test('edge case 37: nextId picks the smallest unused number', () => {
  const doc = C.validateDoc(base({ phases: [ph({ id: 'p1' }), ph({ id: 'p2' }), ph({ id: 'p4' })] })).doc;
  assert.equal(C.nextId(doc, 'p'), 'p3');
  assert.equal(C.nextId(doc, 't'), 't1');
  const sample = readDoc();
  assert.equal(C.nextId(sample, 'p'), 'p6');
  assert.equal(C.nextId(sample, 't'), 't16');
  assert.equal(C.nextId(sample, 'm'), 'm3');
});

// ---- other validation behaviour (spec 3.5) ----------------------------------

test('validation: fatal structural errors', () => {
  assert.equal(C.validateDoc(base({ phases: 'x' })).ok, false);
  assert.equal(C.validateDoc(base({ milestones: {} })).ok, false);
  assert.equal(C.validateDoc(base({ phases: [ph({ tasks: 'x' })] })).ok, false);
  assert.equal(C.validateDoc(base({ phases: [5] })).ok, false);
  assert.equal(C.validateDoc(base({ phases: [null] })).ok, false);
  assert.equal(C.validateDoc(base({ milestones: ['x'] })).ok, false);
  assert.equal(C.validateDoc(base({ phases: [ph({ tasks: [[]] })] })).ok, false);
  assert.equal(C.validateDoc(base({ phases: [ph({ start: '2026-02-30' })] })).ok, false);
  assert.equal(C.validateDoc(base({ phases: [ph({ end: undefined })] })).ok, false);
  assert.equal(C.validateDoc(base({ milestones: [{ id: 'm1', name: 'x', date: '5 Nov' }] })).ok, false);
  const r = C.validateDoc(base({ phases: [ph({ start: 'bad' })] }));
  assert.ok(hasPath(r.errors, 'phases[0].start'));
  assert.equal(r.ok, r.errors.length === 0);
});

test('validation: defaults for names, owners, flags and doc fields', () => {
  const r = C.validateDoc({ format: 'zendico', version: 1, id: 'd', title: 5, start: '2026-01-05',
    phases: [{ id: 'p1', name: '', start: '2026-01-05', end: '2026-01-06', collapsed: 'yes',
      tasks: [{ id: 't1', start: '2026-01-05', end: '2026-01-05', done: 1 }] }],
    milestones: [{ id: 'm1', date: '2026-01-07' }] });
  assert.equal(r.ok, true);
  assert.equal(r.doc.title, 'Untitled project');
  assert.equal(r.doc.subtitle, '');
  assert.equal(r.doc.phases[0].name, 'Untitled phase');
  assert.equal(r.doc.phases[0].owner, '');
  assert.equal(r.doc.phases[0].note, '');
  assert.equal(r.doc.phases[0].collapsed, false);
  assert.ok(hasPath(r.warnings, 'phases[0].collapsed'));
  assert.equal(r.doc.phases[0].tasks[0].name, 'Untitled task');
  assert.equal(r.doc.phases[0].tasks[0].done, false);
  assert.ok(hasPath(r.warnings, 'phases[0].tasks[0].done'));
  assert.equal(r.doc.milestones[0].name, 'Milestone');
  const t = C.validateDoc(base({ phases: [ph({ collapsed: true, tasks: [{ id: 't1', name: 'x', start: '2026-01-05', end: '2026-01-05', done: true }] })] }));
  assert.equal(t.doc.phases[0].collapsed, true);
  assert.equal(t.doc.phases[0].tasks[0].done, true);
  // empty title allowed
  assert.equal(C.validateDoc(base({ title: '' })).doc.title, '');
});

test('validation: never mutates its input and normalized key order is fixed', () => {
  const input = JSON.parse(JSON.stringify(readDoc()));
  input.phases[0].extra = 1;
  input.phases[1].progress = 120;
  const frozen = JSON.stringify(input);
  const r = C.validateDoc(input);
  assert.equal(JSON.stringify(input), frozen);
  assert.notEqual(r.doc, input);
  assert.notEqual(r.doc.phases[0], input.phases[0]);
  assert.deepEqual(Object.keys(r.doc), ['format', 'version', 'id', 'title', 'subtitle', 'start', 'phases', 'milestones']);
  assert.deepEqual(Object.keys(r.doc.phases[0]), ['id', 'name', 'owner', 'start', 'end', 'progress', 'color', 'note', 'collapsed', 'tasks']);
  assert.deepEqual(Object.keys(r.doc.phases[0].tasks[0]), ['id', 'name', 'owner', 'start', 'end', 'done']);
  assert.deepEqual(Object.keys(r.doc.milestones[0]), ['id', 'name', 'date']);
});

test('validation: overlaps, gaps and out-of-phase tasks are legal', () => {
  const r = C.validateDoc(base({
    phases: [ph({ id: 'a', start: '2026-01-05', end: '2026-01-20' }), ph({ id: 'b', start: '2026-01-10', end: '2026-01-12',
      tasks: [{ id: 't1', name: 'x', start: '2026-03-01', end: '2026-03-02' }] })],
    milestones: [{ id: 'm1', name: 'M', date: '2030-01-01' }],
  }));
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
});

test('parseDoc: valid JSON text round trips through serializeDoc', () => {
  const d = readDoc();
  const r = C.parseDoc(JSON.stringify(d));
  assert.equal(r.ok, true);
  assert.deepStrictEqual(plain(r.doc), d);
});

test('createEmptyDoc returns a valid empty doc', () => {
  const d = C.createEmptyDoc({ id: 'zd_abc', title: '', start: '2026-11-02' });
  const r = C.validateDoc(d);
  assert.equal(r.ok, true);
  assert.deepEqual(plain(d.phases), []);
  assert.deepEqual(plain(d.milestones), []);
  assert.equal(d.start, '2026-11-02');
  assert.equal(d.format, 'zendico');
  assert.equal(d.version, 1);
  assert.equal(C.createEmptyDoc({ id: 'zd_abc', start: '2026-11-02' }).title, 'Untitled project');
});

// ---- model helpers -----------------------------------------------------------

test('findItem and allIds', () => {
  const s = readDoc();
  const p = C.findItem(s, 'p2');
  assert.equal(p.kind, 'phase');
  assert.equal(p.item.name, 'Design');
  assert.equal(p.index, 1);
  const t = C.findItem(s, 't5');
  assert.equal(t.kind, 'task');
  assert.equal(t.phaseIndex, 1);
  assert.equal(t.index, 1);
  const m = C.findItem(s, 'm2');
  assert.equal(m.kind, 'milestone');
  assert.equal(m.item.name, 'Go live');
  assert.equal(C.findItem(s, 'nope'), null);
  assert.equal(C.findItem(s, '__proto__'), null);
  assert.equal(C.findItem(s, 'constructor'), null);
  const ids = plain(C.allIds(s));
  assert.equal(ids.length, 5 + 15 + 2);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('p1') && ids.includes('t15') && ids.includes('m2'));
});

test('projectStats on the sample', () => {
  const s = readDoc();
  const st = plain(C.projectStats(s));
  assert.equal(st.start, '2026-10-05');
  assert.equal(st.end, '2027-03-26');
  assert.equal(st.days, C.diffDays('2026-10-05', '2027-03-26') + 1);
  assert.equal(st.phaseCount, 5);
  assert.equal(st.taskCount, 15);
  assert.equal(st.doneTasks, 5);
  let num = 0; let den = 0;
  for (const p of s.phases) { const d = C.diffDays(p.start, p.end) + 1; num += p.progress * d; den += d; }
  assert.equal(st.progress, Math.round(num / den));
  assert.equal(typeof st.weeksLabel, 'string');
});

test('projectStats on an empty doc', () => {
  const d = C.createEmptyDoc({ id: 'zd_e', title: 'E', start: '2026-11-02' });
  const st = plain(C.projectStats(d));
  assert.equal(st.start, '2026-11-02');
  assert.equal(st.end, '2026-11-02');
  assert.equal(st.days, 0);
  assert.equal(st.progress, 0);
  assert.equal(st.phaseCount, 0);
  assert.equal(st.taskCount, 0);
});

test('describeDoc texts follow section 5.9', () => {
  const s = readDoc();
  const items = plain(C.describeDoc(s));
  const texts = items.map((i) => i.text);
  const design = items.find((i) => i.text.startsWith('Design.'));
  assert.equal(design.level, 1);
  assert.equal(design.text, 'Design. Owner Maya Chen. 2 Nov – 4 Dec 2026 (5 weeks). 80% done. 2 of 3 tasks done.');
  const task = items.find((i) => i.text.startsWith('Information architecture'));
  assert.equal(task.level, 2);
  assert.equal(task.text, 'Information architecture, 2 Nov – 13 Nov 2026, owner Maya Chen, done.');
  const open = items.find((i) => i.text.startsWith('Page templates'));
  assert.equal(open.text, 'Page templates, 23 Nov – 4 Dec 2026, owner Maya Chen.');
  assert.ok(texts.includes('Milestone Design sign-off, Fri 4 Dec 2026.'));
  assert.ok(texts.includes('Milestone Go live, Wed 24 Mar 2027.'));
  // owner omitted and task part omitted when empty
  const d = C.validateDoc(base({ phases: [ph({ id: 'a', name: 'Solo' })] })).doc;
  const solo = plain(C.describeDoc(d)).find((i) => i.text.startsWith('Solo'));
  assert.equal(solo.text, 'Solo. 5 Jan – 9 Jan 2026 (5 days). 0% done.');
  // overlap with predecessor
  const o = C.validateDoc(base({ phases: [ph({ id: 'a', name: 'First', start: '2026-01-05', end: '2026-01-20' }),
    ph({ id: 'b', name: 'Second', start: '2026-01-10', end: '2026-01-30' })] })).doc;
  const second = plain(C.describeDoc(o)).find((i) => i.text.startsWith('Second'));
  assert.ok(second.text.endsWith(' Starts before First ends.'), second.text);
});

// ---- text helpers --------------------------------------------------------------

test('cleanLine: whitespace, controls, bidi, truncation, non-strings', () => {
  assert.equal(C.cleanLine('a\nb', 50), 'a b');
  assert.equal(C.cleanLine('a\tb', 50), 'a b');
  assert.equal(C.cleanLine('a b c', 50), 'a b c');
  assert.equal(C.cleanLine('a\u0000b\u0007c\u0085d', 50), 'abcd');
  assert.equal(C.cleanLine('a‮b⁦c⁩d', 50), 'abcd');
  assert.equal(C.cleanLine('  hi  ', 50), 'hi');
  assert.equal(C.cleanLine('abcdef', 3), 'abc');
  assert.equal(C.cleanLine('\u{1F600}\u{1F600}\u{1F600}', 2), '\u{1F600}\u{1F600}');
  for (const n of [5, null, undefined, {}, []]) assert.equal(C.cleanLine(n, 10), '');
});

test('cleanText: keeps newlines, normalises CRLF, trims the end only', () => {
  assert.equal(C.cleanText('a\r\nb\rc', 50), 'a\nb\nc');
  assert.equal(C.cleanText('  a \n\n', 50), '  a');
  assert.equal(C.cleanText('a\u0000b‮c', 50), 'abc');
  assert.equal(C.cleanText('a\tb', 50), 'a b');
  assert.equal(C.cleanText('abcdef', 3), 'abc');
  assert.equal(C.cleanText(7, 3), '');
});

test('slugify', () => {
  assert.equal(C.slugify('Website relaunch'), 'website-relaunch');
  assert.equal(C.slugify('Crème Brûlée!!'), 'creme-brulee');
  assert.equal(C.slugify(''), 'project');
  assert.equal(C.slugify('***'), 'project');
  assert.equal(C.slugify('  A  B  '), 'a-b');
  assert.ok(C.slugify('word '.repeat(40)).length <= 60);
  assert.ok(!C.slugify('word '.repeat(40)).endsWith('-'));
});

test('escapeHtml', () => {
  assert.equal(C.escapeHtml('a & <b> "c"'), 'a &amp; &lt;b&gt; &quot;c&quot;');
  assert.equal(C.escapeHtml('plain'), 'plain');
  assert.equal(C.escapeHtml('&amp;'), '&amp;amp;');
});

test('estimateTextWidth is deterministic with per-class factors', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' vs ' + b);
  near(C.estimateTextWidth('ii', 10), 6);
  near(C.estimateTextWidth('M', 10), 8.5);
  near(C.estimateTextWidth('A', 10), 6.6);
  near(C.estimateTextWidth('0', 10), 5.6);
  near(C.estimateTextWidth('x', 10), 5.2);
  near(C.estimateTextWidth('', 10), 0);
  assert.equal(C.estimateTextWidth('Design', 13), C.estimateTextWidth('Design', 13));
});

test('hash32 is FNV-1a 32-bit as 8 lowercase hex chars', () => {
  assert.equal(C.hash32(''), '811c9dc5');
  assert.equal(C.hash32('a'), 'e40c292c');
  assert.equal(C.hash32('foobar'), 'bf9cf968');
  assert.match(C.hash32('anything at all'), /^[0-9a-f]{8}$/);
});
