// Spec: docs/specs/editable-project-waterfall.md  §3.10 serialization; §6 edge cases 52-57
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, readDoc, readHtml, plain } from './load-core.mjs';

const C = loadCore();

const BLOCK_RE = /(<script\b[^>]*\bid="zendico-doc"[^>]*>)([\s\S]*?)(<\/script>)/gi;
const TITLE_RE = /<title>[\s\S]*?<\/title>/i;
const nasty = '</script><script>alert(1)</script> <!-- &amp;     $& $1 $$ \'"';
const nastyDoc = () => {
  const d = readDoc();
  d.title = nasty;
  d.subtitle = 'sub ' + nasty;
  d.phases[0].name = nasty;
  d.phases[0].note = 'line1\n' + nasty;
  d.milestones[0].name = '<img src=x onerror=alert(1)>';
  return d;
};
const countBlocks = (s) => (s.match(BLOCK_RE) || []).length;

test('edge case 52: serializeDoc escapes < > & U+2028 U+2029 and round-trips exactly', () => {
  const d = nastyDoc();
  const out = C.serializeDoc(d);
  assert.ok(!out.includes('<'), 'no "<" in output');
  assert.ok(!out.includes('>'), 'no ">" in output');
  assert.ok(!out.includes('&'), 'no "&" in output');
  assert.ok(!out.includes(' ') && !out.includes(' '));
  assert.ok(out.includes('\\u003c') && out.includes('\\u003e') && out.includes('\\u0026'));
  assert.ok(out.includes('\\u2028') && out.includes('\\u2029'));
  assert.ok(!/<\/script/i.test(out) && !out.includes('<!--'));
  assert.deepStrictEqual(JSON.parse(out), d);
});

test('edge case 52b: serializeFile with nasty text keeps exactly one doc block that extracts back', () => {
  const html = readHtml();
  const d = nastyDoc();
  const out = C.serializeFile(html, d);
  assert.equal(countBlocks(out), 1);
  assert.equal((out.match(/<script\b/gi) || []).length, (html.match(/<script\b/gi) || []).length, 'no extra script tags');
  const json = C.extractDocJson(out);
  assert.deepStrictEqual(JSON.parse(json), d);
  assert.ok(out.includes('$\\u0026'), '"$&" survives (replacer function, not replacement string)');
  assert.ok(json.includes('$\\u0026 $1 $$'), '$1 and $$ survive verbatim');
  assert.ok(!out.includes('<img src=x'));
  assert.ok(!out.includes('<script>alert(1)'));
  // title with user text goes through escapeHtml
  assert.ok(!/<title>[^<]*<script/i.test(out));
});

test('edge case 53: every byte outside the doc block and <title> is preserved', () => {
  const html = readHtml();
  const d = readDoc();
  d.title = 'Another project';
  d.phases[1].name = 'Changed';
  const out = C.serializeFile(html, d);
  const strip = (s) => s.replace(TITLE_RE, '<title></title>');
  const a = strip(html); const b = strip(out);
  const reA = new RegExp(BLOCK_RE.source, 'i');
  const ma = reA.exec(a); const mb = reA.exec(b);
  assert.ok(ma && mb);
  assert.equal(b.slice(0, mb.index + mb[1].length), a.slice(0, ma.index + ma[1].length), 'prefix identical (through the opening tag)');
  assert.equal(b.slice(mb.index + mb[1].length + mb[2].length), a.slice(ma.index + ma[1].length + ma[2].length), 'suffix identical (from the closing tag)');
  assert.notEqual(mb[2], ma[2]);
  assert.equal(mb[2], '\n' + C.serializeDoc(d) + '\n');
});

test('edge case 54: serializeFile is idempotent', () => {
  const s = readHtml();
  const a = readDoc(); a.title = 'First'; a.phases[0].name = 'One';
  const b = nastyDoc(); b.title = 'Second';
  assert.equal(C.serializeFile(C.serializeFile(s, a), b), C.serializeFile(s, b));
  assert.equal(C.serializeFile(C.serializeFile(s, b), b), C.serializeFile(s, b));
  assert.equal(C.serializeFile(C.serializeFile(s, a), a), C.serializeFile(s, a));
});

test('edge case 55: wrong number of doc blocks throws; a non-string snapshot is a TypeError', () => {
  const html = readHtml();
  const d = readDoc();
  const none = html.replace(new RegExp(BLOCK_RE.source, 'i'), '');
  assert.equal(countBlocks(none), 0);
  assert.throws(() => C.serializeFile(none, d), (e) => /expected exactly one zendico-doc block, found 0/.test(e.message));
  const block = new RegExp(BLOCK_RE.source, 'i').exec(html)[0];
  const two = html.replace(block, block + '\n' + block);
  assert.equal(countBlocks(two), 2);
  assert.throws(() => C.serializeFile(two, d), (e) => /expected exactly one zendico-doc block, found 2/.test(e.message));
  for (const bad of [null, undefined, 5, {}, ['x']]) {
    assert.throws(() => C.serializeFile(bad, d), (e) => e.name === 'TypeError' && /snapshot must be a string/.test(e.message));
  }
});

test('edge case 56: <title> is rewritten with escaped text only when it precedes the block', () => {
  const html = readHtml();
  const d = readDoc();
  d.title = 'A & <B>';
  assert.ok(C.serializeFile(html, d).includes('<title>A &amp; &lt;B&gt; · Zendico</title>'));
  d.title = '';
  const e = C.serializeFile(html, d);
  assert.ok(e.includes('<title>Zendico</title>'));
  assert.ok(!e.includes('Website relaunch · Zendico'));
  d.title = '  Spaced title  ';
  assert.ok(C.serializeFile(html, d).includes('<title>Spaced title · Zendico</title>'));

  const mini = (before, after) => `<!doctype html><html><head>${before}<script type="application/json" id="zendico-doc">\n{}\n</script>${after}</head><body></body></html>`;
  const dd = readDoc(); dd.title = 'New';
  const lateTitle = C.serializeFile(mini('', '<title>Old</title>'), dd);
  assert.ok(lateTitle.includes('<title>Old</title>'), 'a title after the block is untouched');
  const earlyTitle = C.serializeFile(mini('<title>Old</title>', ''), dd);
  assert.ok(earlyTitle.includes('<title>New · Zendico</title>'));
  // only the first title is rewritten
  const two = C.serializeFile(mini('<title>One</title><TITLE>Two</TITLE>', ''), dd);
  assert.ok(two.includes('<title>New · Zendico</title>') && two.includes('<TITLE>Two</TITLE>'));
  // no title: nothing is added
  assert.ok(!/<title/i.test(C.serializeFile(mini('', ''), dd)));
  // very long titles are cut at 120 code points
  dd.title = 'x'.repeat(300);
  const long = C.serializeFile(mini('<title>o</title>', ''), dd);
  assert.ok(long.includes('<title>' + 'x'.repeat(120) + ' · Zendico</title>'));
});

test('edge case 57: the doc block regex tolerates attribute order and extra attributes', () => {
  const d = readDoc(); d.title = 'Regex';
  const variants = [
    '<script type="application/json" id="zendico-doc" data-x="">',
    '<script id="zendico-doc" type="application/json">',
    '<script data-a="1" id="zendico-doc">',
    '<SCRIPT TYPE="application/json" id="zendico-doc">',
    '<script  type="application/json"  id="zendico-doc"  data-y="" data-z="1" >',
  ];
  for (const open of variants) {
    const src = `<!doctype html><html><head><title>x</title>${open}\n{"old":1}\n</${open.includes('SCRIPT') ? 'SCRIPT' : 'script'}></head><body></body></html>`;
    assert.equal(C.extractDocJson(src).trim(), '{"old":1}', open);
    const out = C.serializeFile(src, d);
    assert.deepStrictEqual(JSON.parse(C.extractDocJson(out)), d, open);
    assert.ok(out.includes(open), 'opening tag kept verbatim: ' + open);
  }
});

test('extractDocJson returns null unless exactly one block matches', () => {
  assert.equal(C.extractDocJson('<html><body>none</body></html>'), null);
  const one = '<script type="application/json" id="zendico-doc">{"a":1}</script>';
  assert.equal(C.extractDocJson(one), '{"a":1}');
  assert.equal(C.extractDocJson(one + one), null);
  assert.equal(C.extractDocJson(''), null);
  // a script whose id merely contains the text is not matched
  assert.equal(C.extractDocJson('<script id="zendico-doc-other">{}</script>'), null);
});

test('the file in the repo round-trips byte-for-byte through serializeFile', () => {
  const html = readHtml();
  const doc = readDoc();
  assert.equal(C.serializeFile(html, doc), html, 'sample block is exactly "\\n" + serializeDoc(sample) + "\\n" and title matches');
  const block = new RegExp(BLOCK_RE.source, 'i').exec(html);
  assert.equal(block[2], '\n' + C.serializeDoc(doc) + '\n');
  assert.equal(C.extractDocJson(html), '\n' + C.serializeDoc(doc) + '\n');
});

test('serializeDoc: pretty printed with 2-space indent, fixed point of JSON.parse', () => {
  const d = readDoc();
  const out = C.serializeDoc(d);
  assert.equal(out, JSON.stringify(d, null, 2), 'sample contains none of < > & so it equals plain JSON');
  assert.ok(out.startsWith('{\n  "format": "zendico",'));
  assert.deepStrictEqual(JSON.parse(out), d);
  const t = { a: '<>&  ', b: [1, 2] };
  assert.equal(C.serializeDoc(t), '{\n  "a": "\\u003c\\u003e\\u0026\\u2028\\u2029",\n  "b": [\n    1,\n    2\n  ]\n}');
});

test('serializeFile does not mutate the doc argument', () => {
  const d = nastyDoc();
  const before = JSON.stringify(d);
  C.serializeFile(readHtml(), d);
  assert.equal(JSON.stringify(d), before);
});
