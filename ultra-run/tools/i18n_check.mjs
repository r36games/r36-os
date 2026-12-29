// Checked-against: lang/en.mjs and lang/es.mjs (the word tables) and kit/shell/strings.mjs (t()).
// The language check: fails when a {name} placeholder differs between languages, when a word id is used that en.mjs does
// not have, or when a file the OS shows words from holds a user-visible English literal that does not go through t().
// (28 Dec 2026) English comes first: a word a language does not have yet is shown in English (strings.mjs t()), so it is
// named here for whoever translates, and is no fault.
// A literal that is not a word for people (a key, a path, a CSS value) stays as is; a line that must keep one ends in
// "// i18n-ok". Usage: node tools/i18n_check.mjs [--list file...]   (exit 1 on any failure)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OS_FILES = [
  'games/_home/home.mjs', 'ultra_menu.mjs', 'ultra_system.mjs', 'ultra_settings.mjs',
  'settings/bluetooth.mjs', 'settings/demo.mjs', 'settings/lights.mjs', 'settings/power.mjs', 'settings/profiles.mjs',
  'settings/transfer.mjs', 'settings/language.mjs', 'settings/account.mjs', 'games/store/store-app.mjs', 
  'games/together/together.mjs', 'games/demo/demo-hud.mjs', 'games/demo/demo-game.mjs', 'games/ultra-settings/settings-app.mjs', 'kit/shell/ultra-shell.mjs',
  'ultra_store_client.mjs', 'ultra_library.mjs', 'ultra_update.mjs', 'ultra_play.mjs', 'ultra_newgames.mjs', 'ultra_account.mjs',
  'ultra_net.mjs', 'ultra-run.mjs', 'ultra_net_server.mjs', 'ultra_loader.mjs', 'kit/ui/index.mjs', 'kit/shell/online.mjs', 'kit/controls/index.mjs', 'kit/keyboard/index.mjs',
  'kit/controls/card.mjs', 'kit/entitle/index.mjs', 'settings/language.mjs',
];
const WORDY = /^[A-Z][a-z]{2,}|[A-Za-z]{2,}[ ,.!?'][ A-Za-z]*[A-Za-z]{2,}/;
const NOT_WORDS = /^([\w.\/-]+\.(mjs|js|json|png|jpg|svg|html|css|sh|py|txt|wav|ogg|mp4|mkv)|#|rgba?\(|https?:|\/|[\d.]+(px|em|%)|bold |normal |\w+ \d)/;
// KeyboardEvent key names, error names and protocol words are not words for people
const KEYS = /^(Arrow(Up|Down|Left|Right)|Page(Up|Down)|Enter|Escape|Backspace|Space|Tab|AbortError|TimeoutError|Bearer)$|^wss?:/;
// true when the literal at i sits inside the arguments of a call that ends in re
function inCall(code, i, re) {
  for (let d = 0, j = i - 1; j >= 0; j--) { const c = code[j];
    if (c === ')') d++; else if (c === '(') { if (d) d--; else if (re.test(code.slice(0, j))) return true; } }
  return false;
}
const LOG = /(\b(log|logLine|warn|V|fault|console\.\w+)|\bnew Error)\s*$/, SAY = /\btr?\s*$/;   // (a log call or new Error(...); t(...) and tr(...))
export function literals(file) {
  const out = []; const src = fs.readFileSync(file, 'utf8').split('\n');
  let inBlock = false;
  src.forEach((line, i) => {
    if (inBlock) { if (line.includes('*/')) inBlock = false; return; }
    if (/^\s*\/\*/.test(line) && !line.includes('*/')) { inBlock = true; return; }
    if (/^\s*(\/\/|\*|import |export \{)/.test(line) || /\/\/ i18n-ok\b/.test(line)) return;
    const code = line.replace(/\/\*.*?\*\//g, ' ').replace(/\s\/\/ .*$/, '');
    const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g; let m;
    while ((m = re.exec(code))) {
      if (inCall(code, m.index, LOG)) continue;   // a log line for the person fixing the console, not a word on its screen
      if (/[=!]==?\s*$/.test(code.slice(0, m.index))) continue;   // compared with, not shown
      const s = (m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, ' ').replace(/<[^>]*>/g, ' ').trim();
      if (/^[a-z]\w*(\.\w+)+\.?$/.test(s)) continue;   // a word id or settings key ('sys.card.quit', 'sound.master'), not a word
      if (!s || NOT_WORDS.test(s) || KEYS.test(s) || /^[\w-]+$/.test(s) && !/^[A-Z][a-z]{2,}/.test(s)) continue;
      if (/^(console|document|window|Content-Type|Cache-Control|GET|POST|OK)\b/.test(s)) continue;
      if (/[=;{}()]|\bfunction\b|=>/.test(s) || /^[a-z-]+(:| )[a-z0-9 #.,%-]+$/i.test(s) && !/^[A-Z][a-z]+ [a-z]/.test(s)) continue;
      if (WORDY.test(s)) out.push({ line: i + 1, s: s.slice(0, 100), raw: m[1] ?? m[2] ?? m[3], said: inCall(code, m.index, SAY) });
    }
  });
  return out;
}
// Two kinds of key, both real (kit/shell/strings.mjs t(): table[lang][key] ?? en[key] ?? key): a word id ('home.tile.store',
// 'playFriends') that en.mjs names, and the English words themselves (tr('Wi-Fi'), 16 Dec s8), whose English is the key.
export const isId = k => /^[a-z][A-Za-z0-9_]*([.-][\w-]+)*$/.test(k);
const unesc = s => s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (m, c) => c.length > 1 ? String.fromCharCode(parseInt(c.slice(1), 16)) : ({ n: '\n', t: '\t' })[c] ?? c);
async function main() {
  let fail = 0, left = 0; const late = (f, w) => { console.log(`IN ENGLISH ${f}: ${w}`); left++; };
  const { default: en } = await import(path.join(root, 'lang/en.mjs'));
  const langs = fs.readdirSync(path.join(root, 'lang')).filter(f => /^[a-z]{2}(-\d{3}|-[A-Z]{2})?\.mjs$/.test(f) && f !== 'en.mjs' && f !== 'index.mjs');
  const vars = s => (String(s).match(/\{\w+\}/g) || []).sort().join();
  const tabs = [];
  for (const f of langs) {
    const { default: tab } = await import(path.join(root, 'lang', f)); tabs.push([f, tab]);
    for (const id of Object.keys(en)) {
      if (!(id in tab)) late(f, id);
      else if (typeof en[id] === 'string' && typeof tab[id] === 'string' && vars(en[id]) !== vars(tab[id])) { console.log(`PLACEHOLDERS ${f}: ${id} en=${vars(en[id])} ${f}=${vars(tab[id])}`); fail++; }
    }
    for (const [id, v] of Object.entries(tab)) {
      if (isId(id) && !(id in en)) { console.log(`EXTRA ${f}: ${id} (not in en.mjs)`); fail++; }
      else if (v === '' || v == null) { console.log(`EMPTY ${f}: ${id}`); fail++; }
      else if (!isId(id) && typeof v === 'string' && vars(id) !== vars(v)) { console.log(`PLACEHOLDERS ${f}: ${id} ${f}=${vars(v)}`); fail++; }
    }
  }
  // English words are translated when every language has them as a key
  const everywhere = k => tabs.every(([, tab]) => k in tab);
  const files = process.argv[2] === '--list' ? process.argv.slice(3) : OS_FILES;
  for (const rel of files) {
    const p = path.join(root, rel); if (!fs.existsSync(p)) continue;
    for (const { line, s, raw, said } of literals(p)) { const r = unesc(raw);
      if (said || everywhere(r) || everywhere(r.trim()) || everywhere(s)) continue;
      console.log(`LITERAL ${rel}:${line}: ${s}`); fail++; }
  }
  // every t('key') / tr('key') used in the OS files: a word id in en.mjs, or the English words themselves
  for (const rel of OS_FILES) {
    const p = path.join(root, rel); if (!fs.existsSync(p)) continue;
    for (const m of fs.readFileSync(p, 'utf8').matchAll(/\btr?\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*[,)]/g)) {
      const k = unesc(m[1] ?? m[2]); if (!k.trim() || k in en || !isId(k) && everywhere(k)) continue; if (!isId(k)) { late(rel, k); continue; }
      console.log(`UNKNOWN ID ${rel}: ${k}`); fail++;
    }
  }
  console.log((fail ? `i18n check: ${fail} problem(s)` : `i18n check: ok (${Object.keys(en).length} ids, ${langs.length + 1} languages, ${files.length} files)`) + (left ? `, ${left} words still in English` : ''));
  process.exit(fail ? 1 : 0);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
