// Checked-against: ultra_pictures_worker.mjs (one fixed job), ultra-run.mjs (the page's side of a game). 20 Dec 2026.
// What a game's worker finds around it: self, postMessage, onmessage, close, location, fetch and importScripts, as in a browser. Files are the game's own and nothing else: no network, so what the game's thread may reach is not got round here.
import {parentPort, workerData as D} from 'node:worker_threads'; import {readFileSync, realpathSync} from 'node:fs'; import {readFile} from 'node:fs/promises'; import {fileURLToPath, pathToFileURL} from 'node:url'; import path from 'node:path'; import vm from 'node:vm';
const G = globalThis, def = (k, v) => Object.defineProperty(G, k, {value: v, writable: true, configurable: true, enumerable: true}), root = realpathSync(D.root), site = path.dirname(D.root), file = D.file ? pathToFileURL(D.file).href : null,
  here = D.file ? new URL(path.relative(site, D.file).split(path.sep).map(encodeURIComponent).join('/'), new URL('/', D.base)).href : D.base;   // (its address as the page would say it, so /game/x and ./x both find the game's file)
const ownFile = u => { const a = new URL(String(u), here); let f; if (a.protocol === 'file:') f = fileURLToPath(a); else if (a.origin === new URL(D.base).origin) f = path.join(site, decodeURIComponent(a.pathname)); else throw new TypeError('a worker reads only the game\'s own files: ' + a.href); // i18n-ok
  const real = realpathSync(f); if (real !== root && !real.startsWith(root + path.sep)) throw new TypeError('a worker reads only the game\'s own files: ' + a.href); return real; };   // i18n-ok
const heard = new EventTarget(), on = {message: null, error: null, messageerror: null}, tell = (type, more) => { const e = new Event(type, {cancelable: true}); for (const k in more) Object.defineProperty(e, k, {value: more[k], enumerable: true}); heard.dispatchEvent(e); };
if (D.shut) def('WebSocket', undefined);   // (a child is playing: no line to other players from here either)
def('self', G); def('name', D.name); def('crossOriginIsolated', true); def('location', new URL(here)); def('close', () => setImmediate(() => process.exit(0)));
def('postMessage', (m, o) => parentPort.postMessage(m, Array.isArray(o) ? o : o && o.transfer || [])); for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) def(k, heard[k].bind(heard));
for (const k in on) Object.defineProperty(G, 'on' + k, {configurable: true, enumerable: true, get: () => on[k], set: f => { if (on[k]) heard.removeEventListener(k, on[k]); on[k] = typeof f === 'function' ? f : null; if (on[k]) heard.addEventListener(k, on[k]); }});
const TYPES = {json: 'application/json', mjs: 'text/javascript', js: 'text/javascript', wasm: 'application/wasm', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', txt: 'text/plain'};
def('fetch', async u => { if (/^data:/.test(String(u))) { const s = String(u), i = s.indexOf(','); return new Response(/;base64/.test(s.slice(0, i)) ? Buffer.from(s.slice(i + 1), 'base64') : decodeURIComponent(s.slice(i + 1))); }
  let f; try { f = ownFile(u && u.url || u); } catch (e) { if (e.code === 'ENOENT') return new Response('', {status: 404}); throw e; } return new Response(await readFile(f), {headers: {'content-type': TYPES[path.extname(f).slice(1)] || 'application/octet-stream'}}); });
const run = (code, name) => vm.runInThisContext(code, {filename: name, importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER});
if (D.type !== 'module') def('importScripts', (...l) => { for (const u of l) { const f = ownFile(u); run(readFileSync(f, 'utf8'), f); } });
if (D.file) ownFile(file);
if (D.plain) (await import('./ultra_plain.mjs')).shutNode({here: path.dirname(fileURLToPath(import.meta.url)), dir: root});   // (as on the game's own thread: Node's parts are not for a game's code)
if (D.type === 'module') await import(D.file ? file : 'data:text/javascript;base64,' + Buffer.from(D.code).toString('base64')); else run(D.file ? readFileSync(D.file, 'utf8') : D.code, D.file || 'worker');
// (heard only once its code has run, as in a browser: until then messages wait in the order they were sent)
parentPort.on('message', m => tell('message', {data: m})); parentPort.on('messageerror', e => tell('messageerror', {data: e}));
