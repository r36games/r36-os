// Checked-against: ultra_pictures_worker.mjs and ultra_watchdog.mjs (threads of the runtime's own, with one fixed job), ultra_check.mjs ("Web Workers: not there yet"). 20 Dec 2026.
// new Worker() FOR GAMES: a game's own code on another core, the same code as in a browser. Off unless the game's ultra-game.json says "workers": true (or ULTRA_WORKERS=1): a game that finds no Worker may go another way today.
//   const w = new Worker(new URL(YOUR_FILE, import.meta.url), {type: 'module'}); w.postMessage(data, [buffer]); w.onmessage = e => e.data; w.terminate();
// SharedArrayBuffer and Atomics work, and a typed array over shared memory can go straight to a graphics call. In a browser shared memory needs two headers (Cross-Origin-Opener-Policy: same-origin and
// Cross-Origin-Embedder-Policy: require-corp); without them crossOriginIsolated is false and data is copied or handed over. Never Atomics.wait on the game's own thread: a browser refuses it.
// The worker has no page, no canvas and no graphics calls. It reads the game's own files and nothing else (ultra_worker_boot.mjs). Each costs about 7 to 8 MB and 50 to 80 ms to start (an arm64 computer).
import {Worker as Thread} from 'node:worker_threads';
const BOOT = new URL('./ultra_worker_boot.mjs', import.meta.url);
/** fileOf(address) -> a path on this computer; textOf(blob: address) -> its text; root: the game's own folder; base: the page's address */
export function makeWorker({fileOf, textOf, root, base, shut = () => false, plain = false, log = () => {}, fault = () => {}, most = 3}) {
  const live = new Set();
  class Worker extends EventTarget {
    #t = null; #wait = []; #over = false; #on = {message: null, error: null, messageerror: null};
    constructor(address, {type = 'classic', name = ''} = {}) { super(); const u = String(address); live.add(this);
      if (live.size > most) log('workers:', live.size, 'at once; this console has four cores, and the game, the graphics and the sound need theirs');
      const go = (file, code) => { if (this.#over) return; let t; try { t = this.#t = new Thread(BOOT, {workerData: {file, code, type, name: String(name), root, base, shut: !!shut(), plain}, execArgv: [], resourceLimits: {maxYoungGenerationSizeMb: 4, maxOldGenerationSizeMb: 64}}); } catch (e) { return this.#fail(e); }
        t.on('message', m => this.#tell('message', {data: m})); t.on('messageerror', e => this.#tell('messageerror', {data: e})); t.on('error', e => this.#fail(e)); t.on('exit', () => { this.#t = null; this.#over = true; live.delete(this); }); t.unref();   /* (after the listeners: adding one takes a hold on the program again) */
        for (const [m, l] of this.#wait.splice(0)) t.postMessage(m, l); };
      if (/^(blob|data):/.test(u)) Promise.resolve(textOf(u)).then(code => go(null, code)).catch(e => this.#fail(e)); else { let f = null; try { f = fileOf(u); } catch (e) { queueMicrotask(() => this.#fail(e)); return; } go(f, null); } }
    #tell(type, more) { const e = new Event(type, {cancelable: true}); for (const k in more) Object.defineProperty(e, k, {value: more[k], enumerable: true}); try { this.dispatchEvent(e); } catch (x) { fault(x); } return e; }
    #fail(x) { const message = String(x && x.message || x), heard = this.#on.error || this.#errors > 0; const e = this.#tell('error', {message, error: x, filename: '', lineno: 0}); if (!heard && !e.defaultPrevented) fault(x instanceof Error ? x : new Error('worker: ' + message)); if (!this.#t) { this.#over = true; live.delete(this); } }
    #errors = 0; addEventListener(type, f, o) { if (type === 'error' && f) this.#errors++; super.addEventListener(type, f, o); }
    #set(type, f) { if (this.#on[type]) super.removeEventListener(type, this.#on[type]); this.#on[type] = typeof f === 'function' ? f : null; if (this.#on[type]) super.addEventListener(type, this.#on[type]); }
    get onmessage() { return this.#on.message; } set onmessage(f) { this.#set('message', f); } get onerror() { return this.#on.error; } set onerror(f) { this.#set('error', f); } get onmessageerror() { return this.#on.messageerror; } set onmessageerror(f) { this.#set('messageerror', f); }
    // (before its thread has begun a message is copied now, as a browser would, so a change the game makes next is not seen in it)
    postMessage(m, o) { if (this.#over) return; const list = Array.isArray(o) ? o : o && o.transfer || []; if (this.#t) this.#t.postMessage(m, list); else this.#wait.push([structuredClone(m, {transfer: list}), []]); }
    terminate() { this.#over = true; live.delete(this); this.#wait.length = 0; const t = this.#t; this.#t = null; if (t) t.terminate(); }
  }
  return {Worker, live: () => live.size, endAll: () => { for (const w of [...live]) w.terminate(); }};
}
