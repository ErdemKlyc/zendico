// Spec: docs/specs/editable-project-waterfall.md  §3.9 history; §6 edge cases 48-51
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, plain } from './load-core.mjs';

const C = loadCore();

const d0 = C.createEmptyDoc({ id: 'zd_h', title: 'T0', start: '2026-01-05' });
const withTitle = (t) => C.updateProject(d0, { title: t });
const title = (H) => C.historyDoc(H).title;

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

test('edge case 48: push 3, undo twice, redo once; a push after undo clears the future', () => {
  let H = C.historyCreate(d0);
  H = C.historyPush(H, withTitle('T1'), { label: 'One' });
  H = C.historyPush(H, withTitle('T2'), { label: 'Two' });
  H = C.historyPush(H, withTitle('T3'), { label: 'Three' });
  assert.equal(title(H), 'T3');
  H = C.historyUndo(H); assert.equal(title(H), 'T2');
  H = C.historyUndo(H); assert.equal(title(H), 'T1');
  assert.equal(C.historyCanRedo(H), true);
  H = C.historyRedo(H); assert.equal(title(H), 'T2');
  assert.equal(C.historyCanRedo(H), true);
  H = C.historyPush(H, withTitle('T4'), { label: 'Four' });
  assert.equal(title(H), 'T4');
  assert.equal(C.historyCanRedo(H), false);
  assert.equal(H.future.length, 0);
  // walk all the way back
  H = C.historyUndo(H); assert.equal(title(H), 'T2');
  H = C.historyUndo(H); assert.equal(title(H), 'T1');
  H = C.historyUndo(H); assert.equal(title(H), 'T0');
  assert.equal(C.historyCanUndo(H), false);
});

test('edge case 49: identical doc is a no-op; same key coalesces; other keys do not', () => {
  const H0 = C.historyCreate(d0);
  assert.equal(C.historyPush(H0, d0, { label: 'x' }), H0, 'identical doc returns the same H');
  assert.equal(C.historyPush(H0, JSON.parse(JSON.stringify(d0)), { label: 'x', key: 'k' }), H0);

  let H = C.historyPush(H0, withTitle('A'), { label: 'Nudge', key: 'nudge:p1:1' });
  H = C.historyPush(H, withTitle('AB'), { label: 'Nudge', key: 'nudge:p1:1' });
  H = C.historyPush(H, withTitle('ABC'), { label: 'Nudge', key: 'nudge:p1:1' });
  assert.equal(H.past.length, 1, 'three same-key pushes made one entry');
  assert.equal(title(H), 'ABC');
  H = C.historyUndo(H);
  assert.equal(title(H), 'T0', 'one undo returns to before the burst');

  // different key: no coalescing
  let G = C.historyPush(H0, withTitle('A'), { label: 'a', key: 'k1' });
  G = C.historyPush(G, withTitle('B'), { label: 'b', key: 'k2' });
  assert.equal(G.past.length, 2);
  // null / missing key never coalesces
  let N = C.historyPush(H0, withTitle('A'), { label: 'a', key: null });
  N = C.historyPush(N, withTitle('B'), { label: 'b', key: null });
  N = C.historyPush(N, withTitle('C'), { label: 'c' });
  N = C.historyPush(N, withTitle('D'), { label: 'd' });
  assert.equal(N.past.length, 4);

  // after an undo the restored entry's key is reset
  let U = C.historyPush(H0, withTitle('A'), { label: 'a', key: 'k' });
  U = C.historyPush(U, withTitle('B'), { label: 'b', key: 'x' });
  U = C.historyUndo(U);
  assert.equal(title(U), 'A');
  const before = U.past.length;
  U = C.historyPush(U, withTitle('C'), { label: 'c', key: 'k' });
  assert.equal(U.past.length, before + 1, 'did not coalesce into the restored entry');
  assert.equal(title(C.historyUndo(U)), 'A');
  // same for redo
  let R = C.historyPush(H0, withTitle('A'), { label: 'a', key: 'k' });
  R = C.historyUndo(R);
  R = C.historyRedo(R);
  const rb = R.past.length;
  R = C.historyPush(R, withTitle('Z'), { label: 'z', key: 'k' });
  assert.equal(R.past.length, rb + 1, 'redo resets the key too');
});

test('edge case 50: the entry cap drops the oldest entries', () => {
  let H = C.historyCreate(d0);
  for (let i = 1; i <= 250; i++) H = C.historyPush(H, withTitle('t' + i), { label: 'L' + i });
  assert.equal(H.past.length, 200);
  assert.equal(title(H), 't250');
  let steps = 0;
  while (C.historyCanUndo(H)) { H = C.historyUndo(H); steps++; }
  assert.equal(steps, 200);
  assert.equal(title(H), 't50', 'oldest 50 entries (including Open) were dropped');
  // a custom cap
  let S = C.historyCreate(d0, { cap: 3 });
  for (let i = 1; i <= 10; i++) S = C.historyPush(S, withTitle('c' + i), { label: 'x' });
  assert.equal(S.past.length, 3);
  assert.equal(S.cap, 3);
});

test('edge case 50b: maxChars trims the oldest entries', () => {
  const size = (doc) => JSON.stringify(doc).length;
  const maxChars = size(withTitle('t00')) * 4;
  let H = C.historyCreate(d0, { maxChars });
  for (let i = 1; i <= 12; i++) H = C.historyPush(H, withTitle('t' + String(i).padStart(2, '0')), { label: 'x' });
  const total = H.past.reduce((n, e) => n + e.json.length, 0) + H.present.json.length;
  assert.ok(total <= maxChars, `total ${total} <= ${maxChars}`);
  assert.ok(H.past.length < 12, 'older entries dropped, kept ' + H.past.length);
  assert.ok(H.past.length >= 1);
  assert.equal(title(H), 't12', 'present is never dropped');
  let steps = 0;
  while (C.historyCanUndo(H)) { H = C.historyUndo(H); steps++; }
  assert.ok(steps < 12);
  assert.notEqual(title(H), 'T0', 'the original entry was trimmed away');
});

test('edge case 51: undo/redo at the ends return the same H; inputs are never mutated', () => {
  const H0 = C.historyCreate(d0);
  assert.equal(C.historyUndo(H0), H0);
  assert.equal(C.historyRedo(H0), H0);
  assert.equal(C.historyCanUndo(H0), false);
  assert.equal(C.historyCanRedo(H0), false);

  let H = C.historyPush(H0, withTitle('A'), { label: 'a' });
  H = C.historyPush(H, withTitle('B'), { label: 'b', key: 'k' });
  deepFreeze(H);
  const snap = JSON.stringify(H);
  const p = C.historyPush(H, withTitle('C'), { label: 'c' });
  const p2 = C.historyPush(H, withTitle('B2'), { label: 'c', key: 'k' });
  const u = C.historyUndo(H);
  const hu = C.historyUndo(H); // twice on the same frozen input
  assert.notEqual(p, H);
  assert.notEqual(p2, H);
  assert.notEqual(u, H);
  assert.deepStrictEqual(plain(u), plain(hu));
  const r = C.historyRedo(u);
  assert.notEqual(r, u);
  assert.equal(JSON.stringify(H), snap, 'argument not mutated');
  assert.equal(title(p), 'C');
  assert.equal(title(u), 'A');
  assert.equal(title(r), 'B');
});

test('history: create, labels, historyDoc returns an independent copy', () => {
  let H = C.historyCreate(d0);
  assert.equal(H.present.label, 'Open');
  assert.equal(H.present.key, null);
  assert.deepEqual(plain(H.past), []);
  assert.deepEqual(plain(H.future), []);
  assert.equal(H.cap, C.LIMITS.historyCap);
  assert.equal(H.maxChars, C.LIMITS.historyMaxChars);
  assert.equal(C.historyUndoLabel(H), null);
  assert.equal(C.historyRedoLabel(H), null);
  H = C.historyPush(H, withTitle('A'), { label: 'Rename T0' });
  H = C.historyPush(H, withTitle('B'), { label: 'Rename A' });
  assert.equal(C.historyUndoLabel(H), 'Rename A', 'label of the entry that would be undone');
  assert.equal(C.historyRedoLabel(H), null);
  H = C.historyUndo(H);
  assert.equal(C.historyUndoLabel(H), 'Rename T0');
  assert.equal(C.historyRedoLabel(H), 'Rename A');
  H = C.historyUndo(H);
  assert.equal(C.historyUndoLabel(H), null, 'nothing left to undo');
  assert.equal(H.present.label, 'Open');
  assert.equal(C.historyRedoLabel(H), 'Rename T0');
  const doc = C.historyDoc(H);
  doc.title = 'mutated';
  assert.equal(C.historyDoc(H).title, 'T0');
  assert.notEqual(C.historyDoc(H), C.historyDoc(H));
  assert.deepStrictEqual(plain(C.historyDoc(H)), plain(d0));
});

test('history: entries hold JSON strings and undo moves present to the future', () => {
  let H = C.historyCreate(d0);
  H = C.historyPush(H, withTitle('A'), { label: 'a' });
  assert.equal(typeof H.present.json, 'string');
  assert.equal(H.past.length, 1);
  assert.equal(JSON.parse(H.past[0].json).title, 'T0');
  H = C.historyUndo(H);
  assert.equal(H.future.length, 1);
  assert.equal(JSON.parse(H.future[0].json).title, 'A');
  assert.equal(H.past.length, 0);
  assert.equal(C.historyCanRedo(H), true);
  assert.equal(C.historyCanUndo(H), false);
});
