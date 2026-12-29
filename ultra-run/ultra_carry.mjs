// Checked-against: ultra_update.mjs network(), ultra_store_client.mjs (every question to the website is a fetch), and the OS's carry-link.mjs, which makes the door this goes through. 28 Dec 2026.
// THE COMPUTER ON THE CABLE CARRIES THE INTERNET for a console that has none of its own (an R36S has no Wi-Fi). The R36 Games app there opens the connections, only to our website's addresses, and passes the bytes on. They are locked (TLS) between
// this console and the website, so neither the computer nor the cable can read them: the console's key is made for it and seen by nobody else. The sign-in, My games, saves and updates then go their usual way, with no road of their own.
//   /run/r36-link/carry.json {port}   while a computer does it: the door on this console. No file: nothing here changes anything.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import path from 'node:path';
const FLAG = () => path.join(process.env.R36_LINK_RUN || '/run/r36-link', 'carry.json'), D = Symbol.for('undici.globalDispatcher.1'), HERE = /^(127\.|localhost$|\[?::1\]?$)/;
/** the door's port, or 0 */
export function carried() { try { const p = +JSON.parse(fs.readFileSync(FLAG(), 'utf8')).port; return p > 0 && p < 65536 ? p : 0; } catch { return 0; } }
function through(port) { return (o, cb) => { let said = false; const done = (e, s) => { if (said) { if (s) s.destroy(); return; } said = true; if (e) cb(e, null); else cb(null, s); };
  const host = String(o.hostname || o.host).replace(/:\d+$/, ''), to = +o.port || (o.protocol === 'https:' ? 443 : 80), safe = o.protocol === 'https:';
  if (HERE.test(host) || !safe) { const s = safe ? tls.connect({host, port: to, servername: o.servername || host}) : net.connect({host, port: to}); s.once(safe ? 'secureConnect' : 'connect', () => done(null, s)); s.once('error', done); return; }   // (this console's own programs)
  const q = http.request({host: '127.0.0.1', port, method: 'CONNECT', path: host + ':' + to, agent: false, timeout: 20e3});
  q.once('connect', (r, s) => { if (r.statusCode !== 200) { s.destroy(); return done(new Error('the computer could not reach ' + host)); }   // i18n-ok
    const t = tls.connect({socket: s, servername: o.servername || host, ALPNProtocols: ['http/1.1']}); t.once('secureConnect', () => done(null, t)); t.once('error', done); });
  q.once('timeout', () => q.destroy(new Error('no answer over the cable'))); q.once('error', done); q.end(); }; }   // i18n-ok
let was = 0, own = null, mine = null;
/** from here on fetch goes through the computer, or by itself again. Asked again and again: it does something only when that has changed. -> the door's port or 0 */
export function follow() { const p = carried(); if (p === was) return p;
  if (!globalThis[D]) fetch('data:,').catch(() => {});   // (Node makes its own way out at the first fetch)
  if (!globalThis[D]) return 0; if (mine) mine.close().catch(() => {}); own = own || globalThis[D]; was = p;
  mine = p ? new own.constructor({connect: through(p)}) : null; globalThis[D] = mine || own; return p; }
