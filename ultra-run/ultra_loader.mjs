// Checked-against: a game's page may use an import map (BLACKLINE: "three" -> ./vendor/three.module.min.js) and loads .js files as
// modules; node has neither for a plain folder. These module hooks (registered by ultra-run.mjs) do both for files
// under the game's folder, so the game's own files are loaded untouched.
// Prefix keys (a trailing slash) are part of the import-map spec. Without them, "three/addons/..." misses
// "three/addons/" and node looks for a package named three.
// A page's inline modules (<script type="module">code</script>) have no file: their text comes with the start, under the
// page's own address with ?inline=N, so what they import is found from the page's folder.
// A module made from a blob (blob: address) lives in the game's thread: it is asked for over the port.
// ONE LOADING SCREEN (14 Dec): a game carries its own copy of the shared load screen, and old copies kept showing the old logo and a blank card.
// The runtime's copy (kit/shell) is used in place of any game's: same address, so what it reads beside it (the game's card) is the game's own.
// (by name, not by folder: on the console a game's folder is a link, and node gives a module its real address)
import {performance} from './ultra_realtime.mjs'; import {CARD, placed as placedOf} from './ultra_oldwords.mjs'; const placed = b => process.env.ULTRA_OLDWORDS === '0' ? b : placedOf(b);   // (the controls picture of a game made before the buttons went by place)
const KIT = new URL('./kit/shell/', import.meta.url), SHARED = /\/shell\/(ultra-load\.mjs|load-card\.mjs|loading-news\.mjs|brand\/(?:logo|splash)\.mjs)$/;
// ONE LOADING CARD, ALSO FOR OLD SHELLS (18 Dec 2026: 0.3.6.2 showed the old gold loader bar): a game's own copy of
// shell/ultra-shell.mjs from before the hand-off to window.ultraLoader draws its own loading screen (drawLoading: the game's
// accent, #ffb347 gold, as a bar). That file is the game's whole shell, so it is not swapped for the kit's; only its loading
// screen is handed to the runtime's card (globalThis.__ultraCard, set by ultra-run.mjs from kit/shell/load-card.mjs drawCard).
export const SHELL = /\/shell\/ultra-shell\.mjs$/, LOADING_AT = '  function drawLoading(x, m) {\n';
export const LOADING_HANDOFF = '    if (globalThis.__ultraCard) { globalThis.__ultraCard(x, L.width, L.height, {title: o.title || \'\', tip: m.tip || \'\', shown: Math.min(1, m.progress || 0), sec: performance.now() / 1000}); return; }   // (the runtime draws the one loading card: ultra_loader.mjs)\n';
/** a game's shell source with its loading screen handed to the runtime (unchanged when it already is, or has none) */
export function ownLoading(src) { const t = String(src); if (t.includes('globalThis.__ultraCard')) return t; const i = t.indexOf(LOADING_AT);
  return i < 0 ? t : t.slice(0, i + LOADING_AT.length) + LOADING_HANDOFF + t.slice(i + LOADING_AT.length); }
// "A SAVE WAS TAKEN" IS SAID ONCE (29 Dec 2026, Star Tiles on two consoles: the title was drawn for ever and the game was ended as hung). Shells packed from 16 to 26 Dec keep the answer to "has the account a newer save?" and give it again at every title; a title that hears
// yes is drawn anew and asks again, without end. It needs an account with a save this console has not. The kit is cured since 8db3d986, the games packed in those days carry the old line: it is put right as it is read, only where it stands there word for word, once.
export const TAKEN_AT = 'return loaded.then(took => {', TAKEN_ONCE = ' if (took) { if (loaded.told) took = false; else loaded.told = true; }';
/** a game's shell source as it runs here: its loading card is ours, and it hears of a taken save once. Any other text in it is as the game brought it */
export function ownShell(src) { const t = ownLoading(src), i = t.indexOf(TAKEN_AT) + TAKEN_AT.length; return i < TAKEN_AT.length || t.indexOf(TAKEN_AT, i) >= 0 || t.startsWith(TAKEN_ONCE, i) ? t : t.slice(0, i) + TAKEN_ONCE + t.slice(i); }
let own = '' /* (a newer menu brings its own shared parts, ultra_live_menu.mjs) */, site = '', real = '' /* (the game's own folder where the site only links to it) */, imports = {}, inline = {}, port = null; const asked = new Map();
export function initialize(data) { site = data.site; own = data.own || ''; real = data.real || ''; imports = data.imports || {}; inline = data.inline || {}; port = data.port || null;
  if (port) port.on('message', ({u, text}) => { const f = asked.get(u); asked.delete(u); if (f) f(text); }); }
export async function resolve(specifier, context, next) {
  if (imports[specifier]) return {url: imports[specifier], shortCircuit: true};
  let key = '', base = '';
  for (const k in imports) {
    if (k.endsWith('/') && specifier.startsWith(k) && k.length > key.length) { key = k; base = imports[k]; }
  }
  if (key) {
    try { return {url: new URL(specifier.slice(key.length), base).href, shortCircuit: true}; }
    catch (e) { /* the prefix value was not a URL: let node try */ }
  }
  if (context.parentURL && /^\.{1,2}\//.test(specifier)) { const u = new URL(specifier, context.parentURL).href; if (SHARED.test(u) && !u.startsWith(KIT.href) && !(own && u.startsWith(own))) return {url: u, shortCircuit: true}; }   // (a shared part the game's copy never had)
  return next(specifier, context);
}
export async function load(url, context, next) {
  if (port && url.startsWith('file:')) port.postMessage({read: 1});   /* (the loading card counts real files: ultra_progress.mjs) */
  if (inline[url] !== undefined) return {format: 'module', source: inline[url], shortCircuit: true};
  if (port && url.startsWith('blob:')) { const text = await new Promise(res => { asked.set(url, res); port.postMessage(url); }); if (text === null) throw new Error('no such blob: ' + url); return {format: 'module', source: text, shortCircuit: true}; }   // i18n-ok
  { const m = url.startsWith('file:') && !url.startsWith(KIT.href) && !(own && url.startsWith(own)) && SHARED.exec(new URL(url).pathname); if (m) try { const {readFile} = await import('node:fs/promises'); return {format: 'module', source: await readFile(new URL(m[1], KIT)), shortCircuit: true}; } catch {} }
  if (url.startsWith(site) || (real && url.startsWith(real))) { const {readFile} = await import('node:fs/promises'); const u = new URL(url); u.search = ''; const b = await readFile(u); return {format: 'module', source: SHELL.test(u.pathname) ? ownShell(b) : CARD.test(u.pathname) ? placed(b) : b, shortCircuit: true}; }
  return next(url, context);
}

// 16 Dec 2026: the same hooks run in the game's own thread, with no round trip (node's module.registerHooks, node 22.15 and later).
// The thread above answered every import of every game and runtime module: 0.5 s of a 600 MHz Pi 4's start went to waiting on it.
// Files are read with readFileSync; a blob module's text is read when the blob's address is made (blobText, filled by ultra-run.mjs).
export function syncHooks(data, blobText, onRead) {
  const {readFileSync} = data.fs, kitHref = KIT.href, siteHref = data.site, map = data.imports || {}, inl = data.inline || {};
  return {
    resolve(specifier, context, next) {
      if (map[specifier]) return {url: map[specifier], shortCircuit: true};
      let key = '', base = '';
      for (const k in map) if (k.endsWith('/') && specifier.startsWith(k) && k.length > key.length) { key = k; base = map[k]; }
      if (key) { try { return {url: new URL(specifier.slice(key.length), base).href, shortCircuit: true}; } catch (e) {} }
      if (context.parentURL && /^\.{1,2}\//.test(specifier)) { const u = new URL(specifier, context.parentURL).href; if (SHARED.test(u) && !u.startsWith(kitHref) && !(data.own && u.startsWith(data.own))) return {url: u, shortCircuit: true}; }
      return next(specifier, context);
    },
    load(url, context, next) {
      if (url.startsWith('file:') && onRead) onRead();
      if (inl[url] !== undefined) return {format: 'module', source: inl[url], shortCircuit: true};
      if (url.startsWith('blob:')) { const t = blobText.get(url); if (t == null) throw new Error('blob module not readable yet: ' + url); return {format: 'module', source: t, shortCircuit: true}; }
      { const m = url.startsWith('file:') && !url.startsWith(kitHref) && !(data.own && url.startsWith(data.own)) && SHARED.exec(new URL(url).pathname); if (m) try { return {format: 'module', source: readFileSync(new URL(m[1], KIT)), shortCircuit: true}; } catch {} }
      if (url.startsWith(siteHref) || (data.real && url.startsWith(data.real))) { const u = new URL(url); u.search = ''; const b = readFileSync(u); return {format: 'module', source: SHELL.test(u.pathname) ? ownShell(b) : CARD.test(u.pathname) ? placed(b) : b, shortCircuit: true}; }
      return next(url, context);
    }};
}
