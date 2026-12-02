// Spec: docs/specs/editable-project-waterfall.md  §3.8 layout; §6 edge cases 38-47
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, readDoc, plain } from './load-core.mjs';

const C = loadCore();
const S = readDoc();
const OPTS = { zoom: 'month', viewportWidth: 1200, today: '2026-12-02', editable: true };
const L = (doc, over = {}) => plain(C.layout(doc, { ...OPTS, ...over }));
const near = (a, b, tol = 0.02, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);
const fmt = (n) => String(Math.round(n * 100) / 100);
const ph = (L0, id) => L0.phases.find((p) => p.id === id);
const mk = (phases, milestones = [], over = {}) => C.validateDoc({
  format: 'zendico', version: 1, id: 'd1', title: 'T', subtitle: '', start: '2026-01-05', phases, milestones, ...over,
}).doc;
const rp = (id, start, end, over = {}) => ({ id, name: id, start, end, ...over });

function numbers(o, acc = []) {
  if (typeof o === 'number') acc.push(o);
  else if (o && typeof o === 'object') for (const k of Object.keys(o)) numbers(o[k], acc);
  return acc;
}

test('edge case 38: sample at month zoom forms a staircase with 4 clean arrows', () => {
  const l = L(S);
  assert.equal(l.zoom, 'month');
  assert.equal(l.phases.length, 5);
  for (let i = 1; i < 5; i++) {
    assert.ok(l.phases[i].rowY > l.phases[i - 1].rowY, 'rowY increases at ' + i);
    assert.ok(l.phases[i].x > l.phases[i - 1].x, 'x increases at ' + i);
    assert.equal(l.phases[i].index, i);
  }
  assert.equal(l.arrows.length, 4);
  assert.deepEqual(l.arrows.map((a) => [a.fromId, a.toId]), [['p1', 'p2'], ['p2', 'p3'], ['p3', 'p4'], ['p4', 'p5']]);
  assert.ok(l.arrows.every((a) => a.conflict === false));
  const p2 = ph(l, 'p2');
  assert.ok(l.today.x > p2.x && l.today.x < p2.x + p2.w, 'today inside Design');
  assert.equal(l.today.iso, '2026-12-02');
  assert.equal(l.milestones.length, 2);
  assert.notEqual(l.lane, null);
});

test('edge case 39: block widths, progress width and p1 fully filled', () => {
  const l = L(S);
  for (const p of l.phases) {
    const src = S.phases.find((x) => x.id === p.id);
    const days = C.diffDays(src.start, src.end) + 1;
    assert.equal(p.days, days);
    near(p.w, Math.max(C.LAYOUT.MIN_BLOCK_W, days * l.ppd), 0.02, p.id);
    near(p.progressW, (p.w * src.progress) / 100, 0.02, p.id + ' progressW');
    assert.equal(p.h, C.LAYOUT.BLOCK_H);
  }
  assert.equal(ph(l, 'p1').progressW, ph(l, 'p1').w);
  assert.equal(ph(l, 'p3').progressW, 0);
  assert.equal(ph(l, 'p2').durationLabel, '5 weeks');
});

test('edge case 40: collapsed phases hide tasks but keep counts; expanded rows sit between phase rows', () => {
  const l = L(S);
  const p1 = ph(l, 'p1');
  assert.deepEqual(p1.tasks, []);
  assert.equal(p1.taskCount, 3);
  assert.equal(p1.doneCount, 3);
  assert.equal(p1.collapsed, true);
  const p2 = ph(l, 'p2');
  assert.equal(p2.tasks.length, 3);
  assert.equal(p2.taskCount, 3);
  assert.equal(p2.doneCount, 2);
  const p3 = ph(l, 'p3');
  for (const t of p2.tasks) assert.ok(t.rowY > p2.rowY && t.rowY < p3.rowY, 'task row between phase rows: ' + t.id);
  assert.deepEqual(p2.tasks.map((t) => t.id), ['t4', 't5', 't6']);
  for (let i = 1; i < 3; i++) assert.ok(p2.tasks[i].rowY > p2.tasks[i - 1].rowY);
  assert.equal(p2.tasks[0].h, C.LAYOUT.TASK_BAR_H);
  near(p2.tasks[0].y, p2.tasks[0].rowY + (C.LAYOUT.TASK_ROW_H - C.LAYOUT.TASK_BAR_H) / 2);
  near(p2.tasks[0].labelX, p2.tasks[0].x + p2.tasks[0].w + 8);
  assert.equal(p2.tasks[2].done, false);
  assert.equal(p2.tasks[0].done, true);
});

test('edge case 41: editable false drops ghosts and shrinks the height', () => {
  const ed = L(S, { editable: true });
  const ro = L(S, { editable: false });
  assert.equal(ro.addPhase, null);
  assert.ok(ro.phases.every((p) => p.addTask === null));
  assert.notEqual(ed.addPhase, null);
  assert.notEqual(ph(ed, 'p2').addTask, null, 'expanded phase has an addTask ghost');
  assert.equal(ph(ed, 'p1').addTask, null, 'collapsed phase has none');
  assert.ok(ro.height < ed.height);
  // sample has milestones, so the lane stays
  assert.notEqual(ro.lane, null);
  const noMs = mk([rp('p1', '2026-01-05', '2026-01-09')]);
  assert.equal(L(noMs, { editable: false }).lane, null);
  assert.notEqual(L(noMs, { editable: true }).lane, null);
  assert.ok(L(noMs, { editable: false }).height < L(noMs, { editable: true }).height);
  // editable defaults to true
  const dflt = plain(C.layout(S, { zoom: 'month', viewportWidth: 1200, today: null }));
  assert.notEqual(dflt.addPhase, null);
});

test('edge case 42: fit fills the viewport unless clamped; huge spans respect maxCanvasWidth', () => {
  const fit = L(S, { zoom: 'fit', viewportWidth: 800 });
  assert.ok(fit.width >= 799 && fit.width <= 801, 'fit width ' + fit.width);
  assert.equal(fit.zoom, 'fit');
  const wide = mk([rp('p1', '2026-01-05', '2026-01-09')], [{ id: 'm1', name: 'Far', date: '2086-01-05' }]);
  const f2 = L(wide, { zoom: 'fit', viewportWidth: 800 });
  assert.ok(f2.width > 800, 'FIT_MIN keeps it wider than the viewport: ' + f2.width);
  near(f2.ppd, C.LAYOUT.FIT_MIN, 0.01);
  const wk = L(wide, { zoom: 'week', viewportWidth: 800 });
  assert.ok(wk.width <= C.LIMITS.maxCanvasWidth + 0.01, 'week width ' + wk.width);
  assert.ok(wk.ppd < C.LAYOUT.PX_PER_DAY.week, 'ppd reduced by the cap');
  const mo = L(wide, { zoom: 'month', viewportWidth: 800 });
  assert.ok(mo.width <= C.LIMITS.maxCanvasWidth + 0.01);
});

test('edge case 43: tick rules per zoom level', () => {
  const m = L(S, { zoom: 'month' });
  assert.equal(m.rules, 'month');
  const minorLabels = m.axis.minor.map((t) => t.label);
  assert.ok(minorLabels.includes('Oct') && minorLabels.includes('Nov') && minorLabels.includes('Dec'));
  const novTick = m.axis.minor.find((t) => t.iso === '2026-11-01');
  assert.equal(novTick.label, 'Nov');
  assert.ok(m.axis.minor.every((t) => t.iso.endsWith('-01')), 'minor ticks at month starts');
  assert.ok(m.axis.major.map((t) => t.label).includes('2027'));
  assert.ok(m.axis.major.map((t) => t.label).includes('2026'), 'rangeStart year label');
  assert.deepEqual(m.axis.weekends, []);
  for (const t of m.axis.minor) assert.ok(t.iso >= m.rangeStart && t.iso <= m.rangeEnd);

  const w = L(S, { zoom: 'week' });
  assert.equal(w.rules, 'week');
  assert.ok(w.axis.minor.length > 20);
  for (const t of w.axis.minor) assert.equal(C.dayOfWeek(t.iso), 0, 'Monday ' + t.iso);
  for (let i = 1; i < w.axis.minor.length; i++) assert.equal(C.diffDays(w.axis.minor[i - 1].iso, w.axis.minor[i].iso), 7);
  assert.equal(w.axis.minor.find((t) => t.iso === '2026-11-02').label, '2');
  assert.ok(w.axis.weekends.length > 0);
  near(w.axis.weekends[0].w, 2 * w.ppd);
  assert.ok(w.axis.major.some((t) => t.label === 'November 2026'));
  assert.ok(w.axis.grid.some((g) => g.strong === true) && w.axis.grid.some((g) => g.strong === false));

  const q = L(S, { zoom: 'quarter' });
  assert.equal(q.rules, 'quarter');
  const ql = q.axis.minor.map((t) => t.label);
  assert.ok(ql.includes('Q4') && ql.includes('Q1'));
  assert.ok(q.axis.minor.every((t) => /^Q[1-4]$/.test(t.label)));
  assert.ok(q.axis.major.some((t) => t.label === '2027'));
});

test('edge case 43b: fit picks its tick rules from the pixel density', () => {
  assert.equal(L(S, { zoom: 'fit', viewportWidth: 3200 }).rules, 'week', 'ppd >= 14');
  assert.equal(L(S, { zoom: 'fit', viewportWidth: 800 }).rules, 'month', '3.5 <= ppd < 14');
  const wide = mk([rp('p1', '2026-01-05', '2026-01-09')], [{ id: 'm1', name: 'Far', date: '2036-01-05' }]);
  assert.equal(L(wide, { zoom: 'fit', viewportWidth: 800 }).rules, 'quarter', 'ppd < 3.5');
});

test('edge case 44: bad zoom, bad viewport width and empty docs', () => {
  assert.deepStrictEqual(L(S, { zoom: 'days' }), L(S, { zoom: 'month' }));
  assert.equal(L(S, { zoom: 'days' }).zoom, 'month');
  const at320 = L(S, { viewportWidth: 320, zoom: 'fit' });
  assert.deepStrictEqual(L(S, { viewportWidth: NaN, zoom: 'fit' }), at320);
  assert.deepStrictEqual(L(S, { viewportWidth: 10, zoom: 'fit' }), at320);
  assert.deepStrictEqual(L(S, { viewportWidth: Infinity, zoom: 'fit' }), at320);
  assert.deepStrictEqual(L(S, { viewportWidth: 'wide', zoom: 'fit' }), at320);
  assert.equal(L(S, { today: 'garbage' }).today, null);
  assert.equal(L(S, { today: null }).today, null);
  assert.equal(L(S, { today: '2030-01-01' }).today, null, 'outside the range');

  const empty = C.createEmptyDoc({ id: 'zd_e', title: 'E', start: '2026-11-02' });
  const l = L(empty);
  assert.deepEqual(l.arrows, []);
  assert.deepEqual(l.phases, []);
  assert.deepEqual(l.milestones, []);
  assert.ok(C.diffDays(l.rangeStart, l.rangeEnd) + 1 >= 90);
  assert.ok(l.width > 0 && l.height > 0);
  assert.notEqual(l.addPhase, null);
  assert.ok(numbers(l).every(Number.isFinite));
});

test('edge case 45: arrow routing, 3-segment for a clear gap and 5-segment otherwise', () => {
  // week zoom: p1 -> p2 gap of 3 days = 72px >= 20
  const w = L(S, { zoom: 'week' });
  const p1 = ph(w, 'p1'); const p2 = ph(w, 'p2');
  const sx = p1.x + p1.w; const sy = p1.y + p1.h / 2;
  const ex = p2.x; const ey = p2.y + p2.h / 2;
  assert.ok(ex - sx >= 2 * C.LAYOUT.ARROW_STUB);
  const a = w.arrows.find((x) => x.fromId === 'p1');
  assert.equal(a.path, `M ${fmt(sx)} ${fmt(sy)} H ${fmt(sx + 10)} V ${fmt(ey)} H ${fmt(ex - 2)}`);
  assert.equal(a.conflict, false);
  assert.match(a.path, /^M [\d.]+ [\d.]+ H [\d.]+ V [\d.]+ H [\d.]+$/);

  // month zoom: the same gap is 18px < 20, so the 5-segment route is used without a conflict
  const m = L(S, { zoom: 'month' });
  const q1 = ph(m, 'p1'); const q2 = ph(m, 'p2');
  assert.ok(q2.x - (q1.x + q1.w) < 2 * C.LAYOUT.ARROW_STUB);
  const am = m.arrows.find((x) => x.fromId === 'p1');
  const msx = q1.x + q1.w; const msy = q1.y + q1.h / 2; const mex = q2.x; const mey = q2.y + q2.h / 2;
  assert.equal(am.path, `M ${fmt(msx)} ${fmt(msy)} H ${fmt(msx + 10)} V ${fmt(q2.rowY)} H ${fmt(mex - 12)} V ${fmt(mey)} H ${fmt(mex - 2)}`);
  assert.equal(am.conflict, false);

  // overlapping phases: 5-segment route via q.rowY and conflict true
  const o = C.movePhase(S, 'p2', 7, { cascade: false });
  const lo = L(o, { zoom: 'week' });
  const c = lo.arrows.find((x) => x.fromId === 'p2' && x.toId === 'p3');
  assert.equal(c.conflict, true);
  const a2 = ph(lo, 'p2'); const a3 = ph(lo, 'p3');
  const csx = a2.x + a2.w; const csy = a2.y + a2.h / 2; const cex = a3.x; const cey = a3.y + a3.h / 2;
  assert.equal(c.path, `M ${fmt(csx)} ${fmt(csy)} H ${fmt(csx + 10)} V ${fmt(a3.rowY)} H ${fmt(cex - 12)} V ${fmt(cey)} H ${fmt(cex - 2)}`);
  assert.equal(c.path.split(' V ').length, 3, 'two vertical segments');
});

test('edge case 45b: a phase starting the day after its predecessor ends is not a conflict', () => {
  const adj = mk([rp('p1', '2026-01-05', '2026-01-09'), rp('p2', '2026-01-10', '2026-01-12')]);
  assert.equal(L(adj).arrows[0].conflict, false);
  const same = mk([rp('p1', '2026-01-05', '2026-01-09'), rp('p2', '2026-01-09', '2026-01-12')]);
  assert.equal(L(same).arrows[0].conflict, true, 'starts on the predecessor end day');
});

test('edge case 46: label placement for short phases and overlapping milestone labels', () => {
  const doc = mk([rp('p1', '2026-11-02', '2026-11-02', { name: 'Tiny phase' })]);
  const q = L(doc, { zoom: 'quarter' });
  const p = q.phases[0];
  assert.equal(p.labelMode, 'right');
  near(p.labelX, p.x + p.w + 10);
  // a long block shows inside
  const big = mk([rp('p1', '2026-11-02', '2027-02-26', { name: 'Big' })]);
  const pb = L(big, { zoom: 'month' }).phases[0];
  assert.equal(pb.labelMode, 'inside');
  near(pb.labelX, pb.x + 14);
  near(pb.nameY, pb.y + 18);
  near(pb.metaY, pb.y + 33);
  // task labels
  // milestones one day apart
  const ms = mk([rp('p1', '2026-11-02', '2026-11-20')], [
    { id: 'm1', name: 'Alpha launch milestone', date: '2026-11-04' },
    { id: 'm2', name: 'Beta launch milestone', date: '2026-11-05' },
  ]);
  const lm = L(ms, { zoom: 'month' });
  assert.deepEqual(lm.milestones.map((m) => m.id), ['m1', 'm2']);
  assert.equal(lm.milestones[0].labelVisible, true);
  assert.equal(lm.milestones[1].labelVisible, false);
  near(lm.milestones[0].labelX, lm.milestones[0].x + 12);
  assert.equal(lm.milestones[0].size, 12);
  // far apart labels both show
  const far = mk([rp('p1', '2026-11-02', '2026-11-20')], [
    { id: 'm1', name: 'Alpha', date: '2026-11-04' }, { id: 'm2', name: 'Beta', date: '2027-02-05' }]);
  assert.ok(L(far, { zoom: 'month' }).milestones.every((m) => m.labelVisible));
});

test('edge case 46b: milestones are sorted by date then id', () => {
  const ms = mk([rp('p1', '2026-11-02', '2026-11-20')], [
    { id: 'm2', name: 'B', date: '2026-12-01' }, { id: 'm1', name: 'A', date: '2026-12-01' }, { id: 'm3', name: 'C', date: '2026-11-10' }]);
  assert.deepEqual(L(ms).milestones.map((m) => m.id), ['m3', 'm1', 'm2']);
});

test('edge case 47: layout is deterministic and every number has at most 2 decimals', () => {
  for (const zoom of ['week', 'month', 'quarter', 'fit']) {
    const a = plain(C.layout(S, { zoom, viewportWidth: 1013, today: '2026-12-02', editable: true }));
    const b = plain(C.layout(S, { zoom, viewportWidth: 1013, today: '2026-12-02', editable: true }));
    assert.deepStrictEqual(a, b, zoom);
    for (const n of numbers(a)) {
      assert.ok(Number.isFinite(n));
      assert.ok(Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, `${zoom}: ${n}`);
    }
  }
});

test('layout: vertical metrics and range for the sample (month zoom)', () => {
  const l = L(S, { editable: true });
  assert.equal(l.axis.h, C.LAYOUT.AXIS_H);
  assert.deepEqual(l.lane, { y: C.LAYOUT.AXIS_H, h: C.LAYOUT.LANE_H });
  const p1 = ph(l, 'p1');
  assert.equal(p1.rowY, C.LAYOUT.AXIS_H + C.LAYOUT.LANE_H + C.LAYOUT.TOP_GAP);
  near(p1.y, p1.rowY + (C.LAYOUT.PHASE_ROW_H - C.LAYOUT.BLOCK_H) / 2);
  assert.equal(l.ppd, C.LAYOUT.PX_PER_DAY.month);
  assert.equal(l.rangeStart, '2026-09-01', 'month start of (min - 14 days)');
  assert.equal(l.rangeEnd, '2027-04-09', 'max + 14 days');
  const days = C.diffDays(l.rangeStart, l.rangeEnd) + 1;
  near(l.width, 2 * C.LAYOUT.PAD_X + days * l.ppd);
  near(p1.x, C.LAYOUT.PAD_X + C.diffDays(l.rangeStart, '2026-10-05') * l.ppd);
  // an expanded phase takes its tasks + ghost row + gap
  const p2 = ph(l, 'p2'); const p3 = ph(l, 'p3');
  const ro = L(S, { editable: false });
  const roGap = ph(ro, 'p3').rowY - ph(ro, 'p2').rowY;
  assert.equal(roGap, C.LAYOUT.PHASE_ROW_H + 3 * C.LAYOUT.TASK_ROW_H + C.LAYOUT.AFTER_TASKS_GAP);
  assert.equal(p3.rowY - p2.rowY, roGap + C.LAYOUT.TASK_ROW_H, 'editable adds one ghost row');
  assert.ok(l.height > p3.rowY);
  assert.ok(p2.addTask && p2.addTask.h > 0);
});

test('layout: milestones and today geometry', () => {
  const l = L(S);
  const m1 = l.milestones.find((m) => m.id === 'm1');
  near(m1.x, C.LAYOUT.PAD_X + C.diffDays(l.rangeStart, '2026-12-04') * l.ppd + l.ppd / 2);
  near(m1.y, l.lane.y + C.LAYOUT.LANE_H / 2);
  assert.equal(m1.name, 'Design sign-off');
  assert.equal(m1.date, '2026-12-04');
  near(l.today.x, C.LAYOUT.PAD_X + C.diffDays(l.rangeStart, '2026-12-02') * l.ppd + l.ppd / 2);
  assert.equal(l.addPhase.h, C.LAYOUT.BLOCK_H);
  assert.equal(l.addPhase.w, Math.max(120, 14 * l.ppd));
  const last = ph(l, 'p5');
  assert.ok(l.addPhase.x >= last.x + last.w - 0.01);
  assert.ok(l.addPhase.y > last.y);
});

test('layout: phase meta text, colours and milestone-only docs', () => {
  const l = L(S);
  assert.equal(ph(l, 'p2').meta, 'Maya Chen · 80%');
  assert.equal(ph(l, 'p2').color, 'violet');
  assert.equal(ph(l, 'p2').name, 'Design');
  const noOwner = mk([rp('p1', '2026-01-05', '2026-01-09', { progress: 40 })]);
  assert.equal(L(noOwner).phases[0].meta, '40%');
  const only = mk([], [{ id: 'm1', name: 'Solo', date: '2026-03-01' }]);
  const lo = L(only);
  assert.equal(lo.phases.length, 0);
  assert.equal(lo.milestones.length, 1);
  assert.ok(lo.rangeStart <= '2026-01-05' && lo.rangeEnd >= '2026-03-01');
});

test('layout: short ranges extend to fill the viewport', () => {
  const tiny = mk([rp('p1', '2026-01-05', '2026-01-09')]);
  const l = L(tiny, { zoom: 'quarter', viewportWidth: 1600 });
  assert.ok(l.width >= 1600 - 1, 'width ' + l.width);
  const wk = L(tiny, { zoom: 'week', viewportWidth: 2000 });
  assert.ok(wk.width >= 2000 - 1);
});

test('layout: does not mutate its input', () => {
  const s = JSON.stringify(S);
  C.layout(S, OPTS);
  assert.equal(JSON.stringify(S), s);
});
