// Spec: docs/specs/editable-project-waterfall.md  §3.7 edit operations; §6 edge cases 25-37
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, readDoc, plain } from './load-core.mjs';

const C = loadCore();

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}
// A deep-frozen sample: any mutation inside an op throws (modules/vm code is strict).
const S = deepFreeze(readDoc());
const orig = () => readDoc();
const P = (doc, id) => doc.phases.find((p) => p.id === id);
const shiftPhase = (p, n) => ({
  ...p, start: C.addDays(p.start, n), end: C.addDays(p.end, n),
  tasks: p.tasks.map((t) => ({ ...t, start: C.addDays(t.start, n), end: C.addDays(t.end, n) })),
});
const LAYOUT_OPTS = { zoom: 'month', viewportWidth: 1200, today: null, editable: true };
const rawDoc = (phases, over = {}) => C.validateDoc({
  format: 'zendico', version: 1, id: 'd1', title: 'T', subtitle: '', start: '2026-01-05', phases, milestones: [], ...over,
}).doc;
const rp = (id, start, end, over = {}) => ({ id, name: id, start, end, ...over });

// ---- cascade edge cases --------------------------------------------------------

test('edge case 25: movePhase with cascade shifts the phase and all followers by the delta', () => {
  const r = C.movePhase(S, 'p2', 7, { cascade: true });
  const o = orig();
  assert.deepStrictEqual(plain(r.phases[0]), o.phases[0], 'p1 untouched');
  for (const id of ['p2', 'p3', 'p4', 'p5']) {
    assert.deepStrictEqual(plain(P(r, id)), shiftPhase(P(o, id), 7), id);
  }
  assert.deepStrictEqual(plain(r.milestones), o.milestones, 'milestones untouched');
  assert.equal(r.title, o.title);
  assert.deepStrictEqual(plain(S), o, 'input unchanged');
});

test('edge case 25b: cascade defaults to true when opts are omitted', () => {
  const a = C.movePhase(S, 'p2', 7);
  assert.deepStrictEqual(plain(a), plain(C.movePhase(S, 'p2', 7, { cascade: true })));
  assert.deepStrictEqual(plain(a), plain(C.movePhase(S, 'p2', 7, {})));
});

test('edge case 26: cascade off moves only the target, and the arrow becomes a conflict', () => {
  const r = C.movePhase(S, 'p2', 7, { cascade: false });
  const o = orig();
  assert.deepStrictEqual(plain(P(r, 'p2')), shiftPhase(P(o, 'p2'), 7));
  for (const id of ['p1', 'p3', 'p4', 'p5']) assert.deepStrictEqual(plain(P(r, id)), P(o, id), id);
  const L = C.layout(r, LAYOUT_OPTS);
  const arrow = L.arrows.find((a) => a.fromId === 'p2' && a.toId === 'p3');
  assert.equal(arrow.conflict, true);
});

test('edge case 27: moving a phase earlier pulls followers earlier by the same amount', () => {
  const r = C.movePhase(S, 'p3', -10, { cascade: true });
  const o = orig();
  assert.deepStrictEqual(plain(P(r, 'p1')), P(o, 'p1'));
  assert.deepStrictEqual(plain(P(r, 'p2')), P(o, 'p2'));
  for (const id of ['p3', 'p4', 'p5']) assert.deepStrictEqual(plain(P(r, id)), shiftPhase(P(o, id), -10), id);
  const L = C.layout(r, LAYOUT_OPTS);
  assert.equal(L.arrows.find((a) => a.toId === 'p3').conflict, true, 'p2->p3 conflict');
  assert.equal(L.arrows.find((a) => a.toId === 'p4').conflict, false);
});

test('edge case 28: resize end cascades, resize start never does, resize clamps to 1 day', () => {
  const o = orig();
  const e = C.resizePhase(S, 'p2', 'end', C.addDays(P(o, 'p2').end, 5), { cascade: true });
  assert.equal(P(e, 'p2').end, C.addDays(P(o, 'p2').end, 5));
  assert.equal(P(e, 'p2').start, P(o, 'p2').start);
  assert.deepStrictEqual(plain(P(e, 'p2').tasks), P(o, 'p2').tasks, 'own tasks unchanged');
  for (const id of ['p3', 'p4', 'p5']) assert.deepStrictEqual(plain(P(e, id)), shiftPhase(P(o, id), 5), id);
  assert.deepStrictEqual(plain(P(e, 'p1')), P(o, 'p1'));

  const eNo = C.resizePhase(S, 'p2', 'end', C.addDays(P(o, 'p2').end, 5), { cascade: false });
  assert.deepStrictEqual(plain(P(eNo, 'p3')), P(o, 'p3'));

  const s = C.resizePhase(S, 'p2', 'start', '2026-11-09', { cascade: true });
  assert.equal(P(s, 'p2').start, '2026-11-09');
  assert.equal(P(s, 'p2').end, P(o, 'p2').end);
  assert.deepStrictEqual(plain(P(s, 'p2').tasks), P(o, 'p2').tasks, 'tasks unchanged by start resize');
  for (const id of ['p1', 'p3', 'p4', 'p5']) assert.deepStrictEqual(plain(P(s, id)), P(o, id), id);

  // past the other edge: 1-day phase
  const pastEnd = C.resizePhase(S, 'p2', 'end', '2026-10-01', { cascade: false });
  assert.equal(P(pastEnd, 'p2').end, P(o, 'p2').start);
  assert.equal(P(pastEnd, 'p2').start, P(o, 'p2').start);
  const pastStart = C.resizePhase(S, 'p2', 'start', '2027-01-01', { cascade: false });
  assert.equal(P(pastStart, 'p2').start, P(o, 'p2').end);
  assert.equal(P(pastStart, 'p2').end, P(o, 'p2').end);
});

test('edge case 29: delta clamping keeps every affected date inside MAX_DATE', () => {
  const doc = rawDoc([
    rp('p1', '2026-01-05', '2026-01-09', { tasks: [{ id: 't1', name: 'x', start: '2026-01-05', end: '2026-01-06' }] }),
    rp('p2', '2199-12-20', '2199-12-28'),
  ]);
  const r = C.movePhase(deepFreeze(doc), 'p1', 10, { cascade: true });
  assert.equal(r.phases[0].start, '2026-01-08', 'first phase shifted by the clamped +3');
  assert.equal(r.phases[0].end, '2026-01-12');
  assert.equal(r.phases[0].tasks[0].start, '2026-01-08');
  assert.equal(r.phases[1].start, '2199-12-23');
  assert.equal(r.phases[1].end, C.MAX_DATE);
  for (const p of r.phases) { assert.ok(p.end <= C.MAX_DATE); for (const t of p.tasks) assert.ok(t.end <= C.MAX_DATE); }
  // negative clamp at MIN_DATE
  const low = rawDoc([rp('p1', '1970-01-03', '1970-01-05'), rp('p2', '1970-01-08', '1970-01-09')]);
  const r2 = C.movePhase(deepFreeze(low), 'p2', -50, { cascade: true });
  assert.ok(r2.phases[1].start >= C.MIN_DATE);
  assert.equal(r2.phases[1].start, C.MIN_DATE, 'p2 start is clamped to the minimum date');
});

test('edge case 30: addPhase after p2 starts on the next Monday and pushes followers', () => {
  const r = C.addPhase(S, { afterId: 'p2', cascade: true });
  const o = orig();
  const doc = plain(r.doc);
  assert.equal(doc.phases.length, 6);
  const np = doc.phases[2];
  assert.equal(np.id, r.id);
  assert.equal(r.id, 'p6');
  assert.equal(np.start, '2026-12-07');
  assert.equal(np.end, '2026-12-20');
  assert.equal(np.name, 'New phase');
  assert.equal(np.owner, '');
  assert.equal(np.progress, 0);
  assert.equal(np.note, '');
  assert.equal(np.collapsed, false);
  assert.deepEqual(np.tasks, []);
  assert.equal(np.color, 'sky');
  assert.equal(doc.phases[3].start, '2026-12-21');
  const push = C.diffDays('2026-12-07', '2026-12-21');
  assert.equal(push, 14);
  for (const id of ['p3', 'p4', 'p5']) {
    assert.deepStrictEqual(doc.phases.find((p) => p.id === id), shiftPhase(P(o, id), push), id);
  }
  assert.deepStrictEqual(doc.phases[0], o.phases[0]);
  assert.deepStrictEqual(doc.phases[1], o.phases[1]);
  // cascade off: nothing else moves
  const r2 = C.addPhase(S, { afterId: 'p2', cascade: false });
  const d2 = plain(r2.doc);
  for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) assert.deepStrictEqual(d2.phases.find((p) => p.id === id), P(o, id), id);
  assert.equal(d2.phases[2].id, r2.id);
});

test('edge case 30b: addPhase pushes nothing when there is no overlap, and adds at the end by default', () => {
  const r = C.addPhase(S, {});
  const d = plain(r.doc);
  assert.equal(d.phases.length, 6);
  assert.equal(d.phases[5].id, r.id);
  assert.equal(d.phases[5].start, '2027-03-29', 'p5 ends Fri 26 Mar, +1 is Saturday, so Monday 29 Mar');
  assert.equal(d.phases[5].end, '2027-04-11');
  const o = orig();
  for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) assert.deepStrictEqual(d.phases.find((p) => p.id === id), P(o, id));
  // unknown afterId appends
  const r2 = C.addPhase(S, { afterId: 'nope' });
  assert.equal(plain(r2.doc).phases[5].id, r2.id);
});

test('edge case 31: addPhase on an empty doc starts at doc.start (Monday-adjusted) with a distinct colour', () => {
  const sat = C.createEmptyDoc({ id: 'zd_e', title: 'E', start: '2026-11-07' });
  const a = C.addPhase(deepFreeze(sat), {});
  assert.equal(a.id, 'p1');
  assert.equal(plain(a.doc).phases[0].start, '2026-11-09');
  assert.equal(plain(a.doc).phases[0].end, '2026-11-22');
  const mon = C.createEmptyDoc({ id: 'zd_e', title: 'E', start: '2026-11-02' });
  const b = C.addPhase(deepFreeze(mon), {});
  assert.equal(plain(b.doc).phases[0].start, '2026-11-02');
  assert.equal(plain(b.doc).phases[0].end, '2026-11-15');
  // consecutive phases have different colours
  let d = b.doc;
  for (let i = 0; i < 12; i++) d = C.addPhase(d, {}).doc;
  const colors = plain(d).phases.map((p) => p.color);
  for (let i = 1; i < colors.length; i++) assert.notEqual(colors[i], colors[i - 1], 'phase ' + i);
  for (const c of colors) assert.ok(C.PALETTE.includes(c));
});

test('edge case 32: duplicatePhase copies tasks with new ids, same duration, "(copy)" name', () => {
  const r = C.duplicatePhase(S, 'p2', { cascade: true });
  const d = plain(r.doc);
  const o = orig();
  const copy = d.phases[2];
  assert.equal(copy.id, r.id);
  assert.notEqual(copy.id, 'p2');
  assert.equal(copy.name, 'Design (copy)');
  assert.equal(copy.start, C.addDays(P(o, 'p2').end, 1));
  assert.equal(C.diffDays(copy.start, copy.end), C.diffDays(P(o, 'p2').start, P(o, 'p2').end));
  assert.equal(copy.tasks.length, 3);
  const offset = C.diffDays(P(o, 'p2').start, copy.start);
  copy.tasks.forEach((t, i) => {
    const src = P(o, 'p2').tasks[i];
    assert.notEqual(t.id, src.id);
    assert.equal(t.name, src.name);
    assert.equal(t.start, C.addDays(src.start, offset));
    assert.equal(t.end, C.addDays(src.end, offset));
  });
  const ids = plain(C.allIds(r.doc));
  assert.equal(new Set(ids).size, ids.length, 'all ids unique');
  // the push rule moved p3 after the copy
  assert.equal(d.phases[3].id, 'p3');
  assert.ok(d.phases[3].start > copy.end);
  // long names are truncated to 80 code points
  const long = C.updatePhase(S, 'p2', { name: 'x'.repeat(80) });
  const dl = plain(C.duplicatePhase(long, 'p2', { cascade: true }).doc);
  assert.equal(Array.from(dl.phases[2].name).length, 80);
});

test('edge case 33: reorderPhase swaps position only and returns the same ref at the ends', () => {
  assert.equal(C.reorderPhase(S, 'p1', -1), S);
  assert.equal(C.reorderPhase(S, 'p5', 1), S);
  const r = C.reorderPhase(S, 'p1', 1);
  assert.deepEqual(plain(r.phases.map((p) => p.id)), ['p2', 'p1', 'p3', 'p4', 'p5']);
  const o = orig();
  assert.deepStrictEqual(plain(P(r, 'p1')), P(o, 'p1'), 'dates unchanged');
  assert.deepStrictEqual(plain(P(r, 'p2')), P(o, 'p2'));
  const back = C.reorderPhase(r, 'p1', -1);
  assert.deepEqual(plain(back.phases.map((p) => p.id)), ['p1', 'p2', 'p3', 'p4', 'p5']);
});

test('edge case 34: addTask expands a collapsed phase; a full phase gets a 1-day task on its end', () => {
  const o = orig();
  assert.equal(P(o, 'p1').collapsed, true);
  const r = C.addTask(S, 'p1');
  const p1 = plain(P(r.doc, 'p1'));
  assert.equal(p1.collapsed, false);
  assert.equal(p1.tasks.length, 4);
  const nt = p1.tasks[3];
  assert.equal(nt.id, r.id);
  assert.equal(nt.id, 't16');
  assert.equal(nt.start, P(o, 'p1').end);
  assert.equal(nt.end, P(o, 'p1').end);
  assert.equal(nt.name, 'New task');
  assert.equal(nt.owner, '');
  assert.equal(nt.done, false);
});

test('edge case 34b: addTask on an empty phase spans 5 days; after a task it continues', () => {
  const doc = rawDoc([rp('p1', '2026-01-05', '2026-01-30')]);
  const r = C.addTask(deepFreeze(doc), 'p1');
  const t1 = plain(r.doc).phases[0].tasks[0];
  assert.equal(t1.start, '2026-01-05');
  assert.equal(t1.end, '2026-01-09');
  const r2 = C.addTask(r.doc, 'p1');
  const t2 = plain(r2.doc).phases[0].tasks[1];
  assert.equal(t2.start, '2026-01-10');
  assert.equal(t2.end, '2026-01-14');
  // near the phase end: clamps to the phase end
  const tight = rawDoc([rp('p1', '2026-01-05', '2026-01-07')]);
  const t = plain(C.addTask(deepFreeze(tight), 'p1').doc).phases[0].tasks[0];
  assert.equal(t.start, '2026-01-05');
  assert.equal(t.end, '2026-01-07');
});

test('edge case 35: ops with unknown ids return the identical reference; no-op updates too', () => {
  assert.equal(C.updatePhase(S, 'nope', { name: 'x' }), S);
  assert.equal(C.movePhase(S, 'nope', 3, { cascade: true }), S);
  assert.equal(C.resizePhase(S, 'nope', 'end', '2030-01-01', { cascade: true }), S);
  assert.equal(C.deletePhase(S, 'nope'), S);
  assert.equal(C.reorderPhase(S, 'nope', 1), S);
  assert.equal(C.updateTask(S, 'nope', { name: 'x' }), S);
  assert.equal(C.moveTask(S, 'nope', 2), S);
  assert.equal(C.resizeTask(S, 'nope', 'end', '2030-01-01'), S);
  assert.equal(C.deleteTask(S, 'nope'), S);
  assert.equal(C.reorderTask(S, 'nope', 1), S);
  assert.equal(C.updateMilestone(S, 'nope', { name: 'x' }), S);
  assert.equal(C.moveMilestone(S, 'nope', 2), S);
  assert.equal(C.deleteMilestone(S, 'nope'), S);
  assert.equal(C.addTask(S, 'nope').doc, S);
  assert.equal(C.duplicatePhase(S, 'nope', {}).doc, S);
  assert.equal(C.duplicateTask(S, 'nope').doc, S);
  assert.equal(C.duplicateMilestone(S, 'nope').doc, S);
  assert.equal(C.updatePhase(S, '__proto__', { name: 'x' }), S);
  assert.equal(C.updatePhase(S, 'constructor', { name: 'x' }), S);
  // identical values
  assert.equal(C.updatePhase(S, 'p2', { name: 'Design' }), S);
  assert.equal(C.updatePhase(S, 'p2', { progress: 80, color: 'violet' }), S);
  assert.equal(C.updateProject(S, { title: S.title }), S);
  assert.equal(C.updateTask(S, 't1', { done: true }), S);
  assert.equal(C.movePhase(S, 'p2', 0, { cascade: true }), S);
  assert.equal(C.moveMilestone(S, 'm1', 0), S);
  assert.equal(C.updateMilestone(S, 'm1', { name: 'Design sign-off', date: '2026-12-04' }), S);
});

test('edge case 36: updatePhase ignores blank names, bad colours, NaN progress and unknown keys', () => {
  assert.equal(C.updatePhase(S, 'p2', { name: '   ' }), S, 'blank name keeps the old one');
  assert.equal(C.updatePhase(S, 'p2', { name: '' }), S);
  assert.equal(C.updatePhase(S, 'p2', { color: 'red' }), S);
  assert.equal(C.updatePhase(S, 'p2', { progress: NaN }), S);
  assert.equal(C.updatePhase(S, 'p2', { progress: Infinity }), S);
  assert.equal(C.updatePhase(S, 'p2', { progress: 'abc' }), S);
  const r = C.updatePhase(S, 'p2', { id: 'zzz', start: '2030-01-01', end: '2030-02-01', tasks: [], foo: 1 });
  assert.deepStrictEqual(plain(r), orig());
  // prototype pollution attempt through patch (own __proto__ key)
  const patch = JSON.parse('{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":2}},"name":"Renamed"}');
  const r2 = C.updatePhase(S, 'p2', patch);
  assert.equal(P(r2, 'p2').name, 'Renamed');
  assert.equal(({}).polluted, undefined);
  assert.equal(new r2.constructor().polluted, undefined);
  assert.equal(new (P(r2, 'p2').constructor)().polluted, undefined);
  assert.equal(P(r2, 'p2').polluted, undefined);
  // valid changes mixed with invalid ones still apply the valid ones
  const r3 = C.updatePhase(S, 'p2', { name: '   ', progress: 55, color: 'red' });
  assert.equal(P(r3, 'p2').name, 'Design');
  assert.equal(P(r3, 'p2').progress, 55);
  assert.equal(P(r3, 'p2').color, 'violet');
});

// ---- happy paths: remaining operations --------------------------------------

test('updateProject changes title, subtitle and start; invalid start is ignored', () => {
  const r = C.updateProject(S, { title: 'New\ntitle', subtitle: 'Sub', start: '2026-10-12' });
  assert.equal(r.title, 'New title');
  assert.equal(r.subtitle, 'Sub');
  assert.equal(r.start, '2026-10-12');
  assert.deepStrictEqual(plain(r.phases), orig().phases);
  assert.equal(C.updateProject(S, { start: 'garbage' }), S);
  assert.equal(C.updateProject(S, { start: '2026-02-30' }), S);
  const t = C.updateProject(S, { title: 'y'.repeat(300) });
  assert.equal(Array.from(t.title).length, C.LIMITS.maxTitle);
  assert.equal(C.updateProject(S, { title: '' }).title, '', 'empty title allowed');
});

test('updatePhase applies name, owner, progress, color, note, collapsed', () => {
  const r = C.updatePhase(S, 'p3', { name: ' Build v2 ', owner: 'Ann', progress: 42.6, color: 'rose', note: 'a\r\nb', collapsed: true });
  const p = plain(P(r, 'p3'));
  assert.equal(p.name, 'Build v2');
  assert.equal(p.owner, 'Ann');
  assert.equal(p.progress, 43);
  assert.equal(p.color, 'rose');
  assert.equal(p.note, 'a\nb');
  assert.equal(p.collapsed, true);
  assert.equal(P(C.updatePhase(S, 'p3', { progress: 150 }), 'p3').progress, 100);
  assert.equal(P(C.updatePhase(S, 'p3', { progress: -5 }), 'p3').progress, 0);
  assert.equal(P(C.updatePhase(S, 'p3', { owner: '' }), 'p3').owner, '');
  // input is untouched
  assert.deepStrictEqual(plain(S), orig());
});

test('movePhase on the last phase and with delta 0 or negative', () => {
  const r = C.movePhase(S, 'p5', 3, { cascade: true });
  assert.deepStrictEqual(plain(P(r, 'p5')), shiftPhase(P(orig(), 'p5'), 3));
  for (const id of ['p1', 'p2', 'p3', 'p4']) assert.deepStrictEqual(plain(P(r, id)), P(orig(), id));
});

test('deletePhase removes the phase without shifting others', () => {
  const r = C.deletePhase(S, 'p2');
  assert.equal(r.phases.length, 4);
  assert.equal(P(r, 'p2'), undefined);
  const o = orig();
  for (const id of ['p1', 'p3', 'p4', 'p5']) assert.deepStrictEqual(plain(P(r, id)), P(o, id));
  assert.deepStrictEqual(plain(r.milestones), o.milestones);
});

test('task ops: update, move, resize, duplicate, delete, reorder', () => {
  const o = orig();
  const u = C.updateTask(S, 't6', { name: 'Templates', owner: 'Zed', done: true });
  const t6 = plain(C.findItem(u, 't6').item);
  assert.equal(t6.name, 'Templates');
  assert.equal(t6.owner, 'Zed');
  assert.equal(t6.done, true);
  assert.equal(C.updateTask(S, 't6', { name: '   ' }), S);

  const m = C.moveTask(S, 't6', 2);
  assert.equal(C.findItem(m, 't6').item.start, '2026-11-25');
  assert.equal(C.findItem(m, 't6').item.end, '2026-12-06');
  assert.deepStrictEqual(plain(P(m, 'p2').start), P(o, 'p2').start, 'moveTask never touches the phase');
  assert.deepStrictEqual(plain(P(m, 'p3')), P(o, 'p3'), 'moveTask never cascades');
  const clamped = C.moveTask(S, 't1', 5000000);
  assert.equal(C.findItem(clamped, 't1').item.end, C.MAX_DATE);
  assert.equal(C.findItem(clamped, 't1').item.start, C.addDays(C.MAX_DATE, -4));

  const re = C.resizeTask(S, 't6', 'end', '2026-12-11');
  assert.equal(C.findItem(re, 't6').item.end, '2026-12-11');
  assert.equal(C.findItem(re, 't6').item.start, '2026-11-23');
  assert.deepStrictEqual(plain(P(re, 'p3')), P(o, 'p3'));
  assert.equal(C.findItem(C.resizeTask(S, 't6', 'start', '2026-11-30'), 't6').item.start, '2026-11-30');
  const past = C.resizeTask(S, 't6', 'end', '2026-01-01');
  assert.equal(C.findItem(past, 't6').item.end, '2026-11-23');
  assert.equal(C.findItem(past, 't6').item.start, '2026-11-23');
  const pastS = C.resizeTask(S, 't6', 'start', '2030-01-01');
  assert.equal(C.findItem(pastS, 't6').item.start, '2026-12-04');

  const d = C.duplicateTask(S, 't4');
  const p2 = plain(P(d.doc, 'p2'));
  assert.equal(p2.tasks.length, 4);
  assert.equal(p2.tasks[1].id, d.id);
  assert.equal(p2.tasks[1].name, 'Information architecture (copy)');
  assert.equal(p2.tasks[1].start, o.phases[1].tasks[0].start);
  assert.equal(p2.tasks[1].end, o.phases[1].tasks[0].end);
  assert.ok(!['t4', 't5', 't6'].includes(d.id));

  const del = C.deleteTask(S, 't5');
  assert.deepEqual(plain(P(del, 'p2').tasks.map((t) => t.id)), ['t4', 't6']);

  const ro = C.reorderTask(S, 't4', 1);
  assert.deepEqual(plain(P(ro, 'p2').tasks.map((t) => t.id)), ['t5', 't4', 't6']);
  assert.equal(C.reorderTask(S, 't4', -1), S, 'first task up is a no-op');
  assert.equal(C.reorderTask(S, 't6', 1), S, 'last task down is a no-op');
});

test('milestone ops: add, update, move, duplicate, delete', () => {
  const o = orig();
  const a = C.addMilestone(S, {});
  const ms = plain(a.doc).milestones;
  assert.equal(ms.length, 3);
  const added = ms.find((m) => m.id === a.id);
  assert.equal(a.id, 'm3');
  assert.equal(added.name, 'Milestone');
  assert.equal(added.date, '2027-03-26', 'default = last phase end');
  const b = C.addMilestone(S, { date: '2026-12-25' });
  assert.equal(plain(b.doc).milestones.find((m) => m.id === b.id).date, '2026-12-25');
  const c = C.addMilestone(S, { date: 'garbage' });
  assert.equal(plain(c.doc).milestones.find((m) => m.id === c.id).date, '2027-03-26');
  const empty = C.createEmptyDoc({ id: 'zd_e', title: 'E', start: '2026-11-02' });
  const e = C.addMilestone(deepFreeze(empty), {});
  assert.equal(plain(e.doc).milestones[0].date, '2026-11-02', 'no phases: doc.start');

  const u = C.updateMilestone(S, 'm1', { name: 'Sign-off', date: '2026-12-11' });
  assert.equal(plain(u).milestones[0].name, 'Sign-off');
  assert.equal(plain(u).milestones[0].date, '2026-12-11');
  assert.equal(C.updateMilestone(S, 'm1', { date: 'nope' }), S);
  assert.equal(C.updateMilestone(S, 'm1', { name: '  ' }), S);

  const mv = C.moveMilestone(S, 'm2', -3);
  assert.equal(plain(mv).milestones[1].date, '2027-03-21');
  assert.deepStrictEqual(plain(mv.phases), o.phases, 'moveMilestone never touches phases');

  const dup = C.duplicateMilestone(S, 'm1');
  const dm = plain(dup.doc).milestones.find((m) => m.id === dup.id);
  assert.equal(dm.date, '2026-12-11');
  assert.equal(dm.name, 'Design sign-off (copy)');
  assert.equal(plain(dup.doc).milestones.length, 3);

  const del = C.deleteMilestone(S, 'm1');
  assert.deepEqual(plain(del.milestones.map((m) => m.id)), ['m2']);
});

test('ops never mutate a deep-frozen input and always return fresh docs on change', () => {
  const before = JSON.stringify(S);
  const results = [
    C.updateProject(S, { title: 'x' }),
    C.movePhase(S, 'p1', 3, { cascade: true }),
    C.resizePhase(S, 'p4', 'end', '2027-03-19', { cascade: true }),
    C.addPhase(S, { afterId: 'p1' }).doc,
    C.duplicatePhase(S, 'p3', {}).doc,
    C.deletePhase(S, 'p5'),
    C.reorderPhase(S, 'p3', -1),
    C.addTask(S, 'p4').doc,
    C.deleteTask(S, 't1'),
    C.addMilestone(S, {}).doc,
  ];
  for (const r of results) assert.notEqual(r, S);
  assert.equal(JSON.stringify(S), before);
});

test('ops keep all ids unique', () => {
  let d = S;
  for (let i = 0; i < 5; i++) {
    d = C.addPhase(d, { afterId: 'p2' }).doc;
    d = C.addTask(d, 'p2').doc;
    d = C.addMilestone(d, {}).doc;
    d = C.duplicatePhase(d, 'p3', {}).doc;
  }
  const ids = plain(C.allIds(d));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(C.validateDoc(d).ok, true);
});
