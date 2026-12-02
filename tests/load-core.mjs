import { readFileSync } from 'node:fs';
import vm from 'node:vm';
export const HTML_PATH = new URL('../zendico.html', import.meta.url);
export function readHtml() { return readFileSync(HTML_PATH, 'utf8'); }
export function extractScript(html, id) {
  const m = html.match(new RegExp(`<script\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</script>`));
  if (!m) throw new Error(`script #${id} not found`);
  return m[1];
}
export function readDoc() { return JSON.parse(extractScript(readHtml(), 'zendico-doc')); }
export function loadCore() {
  const ctx = vm.createContext({});          // no window/document: proves core is DOM-free
  vm.runInContext(extractScript(readHtml(), 'zendico-core'), ctx, { filename: 'zendico-core.js' });
  if (!ctx.ZendicoCore) throw new Error('ZendicoCore not defined');
  return ctx.ZendicoCore;
}
// vm-realm objects fail deepStrictEqual; always compare via plain(...)
export const plain = (x) => JSON.parse(JSON.stringify(x));
