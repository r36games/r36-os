// Checked-against: launcher.mjs (its doors on 127.0.0.1 answer any program), r36-keys.py (the buttons' own volume and brightness), the runtime's ultra_settings.mjs and ultra_system.mjs (they wrote to /sys and called amixer in the game's program). 24 Dec 2026.
// WHAT A FENCED GAME MAY ORDER OF THE LAUNCHER (step 3 of the fence, off unless asked): volume, brightness, the screen off and on, sleep. Each is a NAME and a whole NUMBER in a fixed range, on a socket only that game can see.
// Nothing a game says reaches a shell, a path or a program: the name picks a line below, the number is made again from itself. Brightness never goes to black. The screen comes back on when the game ends, whatever it ordered.
import net from 'node:net'; import {readFileSync, writeFileSync, readdirSync, unlinkSync} from 'node:fs'; import {execFile} from 'node:child_process';
export const RANGE = {volume: [0, 100], brightness: [5, 100], screen: [0, 1], sleep: [1, 1]}, SECOND = 20;
/** one line, as it came -> {name, n} or null */
export function readOrder(l) { const m = /^([a-z]{1,12}) (\d{1,3})$/.exec(l); if (!m || !Object.hasOwn(RANGE, m[1])) return null; const n = parseInt(m[2], 10), [a, b] = RANGE[m[1]]; return n >= a && n <= b ? {name: m[1], n} : null; }
/** what each order does on this console. All three places can be put elsewhere, for tests */
export function hands({light = process.env.R36_ORDER_LIGHT || '/sys/class/backlight', mixer = process.env.R36_ORDER_MIXER || 'amixer', power = process.env.R36_ORDER_POWER || '/sys/power/state', rest = () => {}, wake = () => {}, log = () => {}} = {}) {   // (rest, wake: after a long sleep who plays is asked again, in the real files)
  let dir = null; try { const d = readdirSync(light)[0]; dir = d ? light + '/' + d : null; } catch {} const num = f => { try { return +readFileSync(dir + '/' + f, 'utf8') || 0; } catch { return 0; } }, put = v => { writeFileSync(dir + '/brightness', String(v)); };
  let kept = 0; const on = () => { if (!kept) return; const v = kept; kept = 0; put(v); };
  return {volume: n => new Promise((yes, no) => execFile(mixer, ['-q', 'cset', 'name=Master Playback Volume', n + '%'], {timeout: 3000}, e => e ? no(e) : yes())),
    brightness: n => { if (!dir) throw new Error('no light here'); kept = 0; put(Math.max(1, Math.round((num('max_brightness') || 255) * n / 100))); },
    screen: n => { if (!dir) throw new Error('no light here'); if (n) { if (kept) { on(); wake(); } } else if (!kept) { rest(); kept = num('brightness') || Math.round((num('max_brightness') || 255) / 2); put(0); } },
    sleep: () => { on(); rest(); writeFileSync(power, 'mem'); wake(); },   // (comes back when the console wakes: only then is it answered)
    end: () => { try { on(); } catch (e) { log('orders:', e.message); } }}; }
/** takeOrders(socket path) -> {close()} */
export function takeOrders(at, {log = () => {}, H = hands({log}), now = () => performance.now(), most = SECOND} = {}) { const lines = new Set(); let count = 0, since = 0;
  const srv = net.createServer(c => { if (lines.size >= 2) return c.destroy(); lines.add(c); let buf = '', busy = Promise.resolve(); c.setEncoding('latin1'); c.on('error', () => {}); c.on('close', () => lines.delete(c)); const say = w => { if (!c.destroyed) c.write(w + '\n'); };
    c.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i), t = now(); buf = buf.slice(i + 1); if (t - since > 1000) { since = t; count = 0; } const o = ++count > most ? null : readOrder(l);
      busy = busy.then(async () => { if (!o) return say('no'); try { await H[o.name](o.n); say('ok'); } catch (e) { log('orders:', o.name, e.message); say('no'); } }); } if (buf.length > 64) c.destroy(); }); });
  srv.on('error', e => log('orders:', e.message)); try { unlinkSync(at); } catch {} srv.listen(at); return {close() { srv.close(); for (const c of lines) c.destroy(); H.end(); }}; }
