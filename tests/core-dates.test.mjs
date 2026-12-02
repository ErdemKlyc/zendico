// Spec: docs/specs/editable-project-waterfall.md  §3.3 dates, §6 edge cases 1-9
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { loadCore } from './load-core.mjs';

const C = loadCore();

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('edge case 1: parseDate rejects impossible and malformed dates', () => {
  assert.equal(C.parseDate('2026-02-29'), null);
  assert.equal(typeof C.parseDate('2028-02-29'), 'number');
  for (const bad of ['2026-2-3', '2026-02-03T00:00', ' 2026-02-03', '2026-02-03 ', 20260203, null, undefined, {}, [], '2026-13-01', '2026-00-10', '2026-04-31', '']) {
    assert.equal(C.parseDate(bad), null, String(bad));
  }
});

test('edge case 2: parseDate range limits (MIN_DATE..MAX_DATE)', () => {
  assert.equal(C.parseDate('1969-12-31'), null);
  assert.equal(C.parseDate('2200-01-01'), null);
  assert.equal(C.parseDate(C.MIN_DATE), 0);
  assert.equal(typeof C.parseDate(C.MAX_DATE), 'number');
  assert.equal(C.isValidDate(C.MIN_DATE), true);
  assert.equal(C.isValidDate(C.MAX_DATE), true);
  assert.equal(C.isValidDate('2200-01-01'), false);
});

test('edge case 3: addDays across DST changes, in two timezones', () => {
  const loadUrl = new URL('./load-core.mjs', import.meta.url).href;
  const code = `
    import { loadCore } from ${JSON.stringify(loadUrl)};
    const C = loadCore();
    console.log(JSON.stringify([
      C.addDays('2026-03-28', 2), C.addDays('2026-10-31', 2),
      C.diffDays('2026-03-01', '2026-04-01'), C.diffDays('2026-10-01', '2026-11-05'),
      C.formatDate(C.parseDate('2026-03-29')), C.dayOfWeek('2026-11-02'),
      C.addDays('2026-11-01', 1), C.addDays('2026-03-08', 1)
    ]));`;
  const expected = ['2026-03-30', '2026-11-02', 31, 35, '2026-03-29', 0, '2026-11-02', '2026-03-09'];
  for (const tz of ['America/Los_Angeles', 'Pacific/Kiritimati', 'UTC']) {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      env: { ...process.env, TZ: tz }, encoding: 'utf8',
    });
    assert.deepEqual(JSON.parse(out), expected, 'TZ=' + tz);
  }
  // and in the current process
  assert.equal(C.addDays('2026-03-28', 2), '2026-03-30');
  assert.equal(C.addDays('2026-10-31', 2), '2026-11-02');
});

test('edge case 4: diffDays antisymmetry and addDays inverse over 500 pairs', () => {
  const rnd = mulberry32(12345);
  const span = C.parseDate(C.MAX_DATE);
  for (let i = 0; i < 500; i++) {
    const a = C.formatDate(Math.floor(rnd() * span));
    const b = C.formatDate(Math.floor(rnd() * span));
    assert.equal(C.diffDays(a, b), -C.diffDays(b, a), a + ' ' + b);
    assert.equal(C.addDays(a, C.diffDays(a, b)), b, a + ' ' + b);
  }
});

test('edge case 5: addDays clamps at MIN_DATE and MAX_DATE', () => {
  assert.equal(C.addDays(C.MAX_DATE, 5), C.MAX_DATE);
  assert.equal(C.addDays(C.MIN_DATE, -1), C.MIN_DATE);
  assert.equal(C.addDays(C.MIN_DATE, -100000), C.MIN_DATE);
  assert.equal(C.addDays('2199-12-30', 1), C.MAX_DATE);
});

test('edge case 6: addMonths clamps the day to the target month length', () => {
  assert.equal(C.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(C.addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(C.addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(C.addMonths('2026-03-31', -1), '2026-02-28');
  assert.equal(C.addMonths('2026-01-15', 12), '2027-01-15');
});

test('edge case 7: dayOfWeek is Monday-based and startOfWeek maps Sunday back', () => {
  assert.equal(C.dayOfWeek('2026-11-02'), 0);
  assert.equal(C.dayOfWeek('2026-11-08'), 6);
  assert.equal(C.dayOfWeek('2026-11-05'), 3);
  assert.equal(C.startOfWeek('2026-11-08'), '2026-11-02');
  assert.equal(C.startOfWeek('2026-11-02'), '2026-11-02');
  assert.equal(C.startOfWeek('2026-11-04'), '2026-11-02');
});

test('edge case 8: snapDate week/day modes', () => {
  // start and move: nearest Monday
  assert.equal(C.snapDate('2026-11-05', 'week', 'move'), '2026-11-02'); // Thu -> back
  assert.equal(C.snapDate('2026-11-06', 'week', 'move'), '2026-11-09'); // Fri -> forward
  assert.equal(C.snapDate('2026-11-08', 'week', 'move'), '2026-11-09'); // Sun -> forward
  assert.equal(C.snapDate('2026-11-02', 'week', 'move'), '2026-11-02');
  assert.equal(C.snapDate('2026-11-05', 'week', 'start'), '2026-11-02');
  assert.equal(C.snapDate('2026-11-06', 'week', 'start'), '2026-11-09');
  // end: nearest Sunday
  assert.equal(C.snapDate('2026-11-04', 'week', 'end'), '2026-11-01'); // Wed -> previous Sunday
  assert.equal(C.snapDate('2026-11-05', 'week', 'end'), '2026-11-08'); // Thu -> next Sunday
  assert.equal(C.snapDate('2026-11-08', 'week', 'end'), '2026-11-08'); // Sunday stays
  assert.equal(C.snapDate('2026-11-02', 'week', 'end'), '2026-11-01'); // Mon -> previous Sunday
  // day: identity
  for (const mode of ['start', 'move', 'end']) {
    assert.equal(C.snapDate('2026-11-05', 'day', mode), '2026-11-05');
  }
});

test('edge case 9: labelRange and formatDuration match section 3.3 exactly', () => {
  assert.equal(C.labelRange('2026-11-02', '2026-11-02'), '2 Nov 2026');
  assert.equal(C.labelRange('2026-11-02', '2026-12-04'), '2 Nov – 4 Dec 2026');
  assert.equal(C.labelRange('2026-12-07', '2027-02-12'), '7 Dec 2026 – 12 Feb 2027');
  const expected = [[1, '1 day'], [5, '5 days'], [13, '13 days'], [14, '2 weeks'], [33, '5 weeks'], [70, '10 weeks']];
  for (const [n, s] of expected) assert.equal(C.formatDuration(n), s, String(n));
  assert.equal(C.formatDuration(2), '2 days');
});

// ---- happy paths ----------------------------------------------------------

test('dates: formatDate/parseDate round trip and zero padding', () => {
  assert.equal(C.parseDate('1970-01-01'), 0);
  assert.equal(C.parseDate('1970-01-02'), 1);
  assert.equal(C.formatDate(0), '1970-01-01');
  for (const s of ['2026-01-05', '2000-02-29', '2199-12-31', '1999-09-09']) {
    assert.equal(C.formatDate(C.parseDate(s)), s);
  }
});

test('dates: startOfMonth, startOfQuarter, startOfYear', () => {
  assert.equal(C.startOfMonth('2026-11-17'), '2026-11-01');
  assert.equal(C.startOfQuarter('2026-11-17'), '2026-10-01');
  assert.equal(C.startOfQuarter('2026-03-31'), '2026-01-01');
  assert.equal(C.startOfYear('2026-11-17'), '2026-01-01');
});

test('dates: isoFromParts and clampDate', () => {
  assert.equal(C.isoFromParts(2026, 11, 2), '2026-11-02');
  assert.equal(C.isoFromParts(2026, 2, 30), null);
  assert.equal(C.isoFromParts(2026, 13, 1), null);
  assert.equal(C.clampDate('1900-01-01'), C.MIN_DATE);
  assert.equal(C.clampDate('2026-05-05'), '2026-05-05');
});

test('dates: labelDate styles use fixed English names', () => {
  assert.equal(C.labelDate('2026-11-02', 'short'), '2 Nov');
  assert.equal(C.labelDate('2026-11-02', 'medium'), '2 Nov 2026');
  assert.equal(C.labelDate('2026-11-02', 'long'), 'Mon 2 Nov 2026');
  assert.equal(C.labelDate('2026-12-04', 'long'), 'Fri 4 Dec 2026');
  assert.equal(C.labelDate('2027-01-31', 'medium'), '31 Jan 2027');
});

test('constants: deep-frozen and spec values', () => {
  assert.equal(C.FORMAT, 'zendico');
  assert.equal(C.VERSION, 1);
  assert.equal(C.MIN_DATE, '1970-01-01');
  assert.equal(C.MAX_DATE, '2199-12-31');
  assert.deepEqual(JSON.parse(JSON.stringify(C.PALETTE)), ['indigo', 'violet', 'sky', 'teal', 'green', 'amber', 'coral', 'rose', 'slate']);
  assert.deepEqual(JSON.parse(JSON.stringify(C.ZOOMS)), ['week', 'month', 'quarter', 'fit']);
  assert.deepEqual(JSON.parse(JSON.stringify(C.SNAPS)), ['day', 'week']);
  assert.equal(C.LIMITS.maxPhases, 100);
  assert.equal(C.LIMITS.historyCap, 200);
  assert.equal(C.LAYOUT.AXIS_H, 56);
  assert.equal(C.LAYOUT.PX_PER_DAY.month, 6);
  assert.ok(Object.isFrozen(C), 'ZendicoCore frozen');
  assert.ok(Object.isFrozen(C.PALETTE));
  assert.ok(Object.isFrozen(C.LIMITS));
  assert.ok(Object.isFrozen(C.LAYOUT));
  assert.ok(Object.isFrozen(C.LAYOUT.PX_PER_DAY));
  assert.ok(Object.isFrozen(C.RESERVED_IDS));
});
