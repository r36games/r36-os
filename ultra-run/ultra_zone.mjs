// Checked-against: the OS's timeset.py (the one that sets the zone: /etc/localtime, /etc/timezone), tzdata's zone.tab, ultra_settings.mjs PAGES.clock, games/_home/home.mjs first-run steps. 20 Dec 2026, 0.3.10.
// THE TIME ZONE THE CONSOLE REALLY USES, and choosing one. A card made without the desktop app stayed on UTC, and Settings said a made-up place whatever the clock did. Read from the system every time, never guessed.
// Nothing here asks the network: where somebody is stays with them, they pick a city from the list on the card.
import {readlinkSync, readFileSync, existsSync, statSync} from 'node:fs'; import {execFile} from 'node:child_process';
const root = () => process.env.R36_ROOT || '', rd = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
/** the zone the system is on ('Australia/Sydney', 'Etc/UTC'), or '' when there is nothing to read (not a console) */
export function zoneNow() { let l = ''; try { l = readlinkSync(root() + '/etc/localtime'); } catch {} const m = /zoneinfo\/(.+)$/.exec(l); return m ? m[1] : rd(root() + '/etc/timezone').trim(); }
const UTC = /^(Etc\/)?(UTC|UCT|GMT|Zulu|Universal)$/;
/** nobody has chosen one yet: the card's own UTC, or a console with no zone at all (28 Dec 2026: the Raspberry Pi's system has no /etc/localtime; it was taken for "not a console", never asked, and stood on UTC) */
export const zoneUnset = () => { const z = zoneNow(); return z ? UTC.test(z) : canSet(); };
export const zoneName = z => { if (!z) return ''; if (UTC.test(z)) return 'UTC'; const p = z.split('/').map(s => s.replace(/_/g, ' ')); return p.length > 2 ? p[p.length - 1] + ', ' + p.slice(1, -1).join(', ') : p[p.length - 1]; };   // i18n-ok (a place's name)
/** how far from UTC this program's clock is now: 'UTC+10:30' */
export const zoneOffset = (d = new Date()) => { const m = -d.getTimezoneOffset(), a = Math.abs(m); return 'UTC' + (m < 0 ? '-' : '+') + Math.floor(a / 60) + (a % 60 ? ':' + String(a % 60).padStart(2, '0') : ''); };
let all = null; const ORDER = ['Australia', 'Pacific', 'America', 'Europe', 'Asia', 'Africa', 'Atlantic', 'Indian', 'Antarctica', 'Arctic'];
/** [[region, [zone, ...]], ...], every zone with a place, from the card's own list */
export function zones() { if (all) return all; const by = {}; for (const l of rd((process.env.R36_ROOT || '') + '/usr/share/zoneinfo/zone.tab').split('\n')) { if (!l || l[0] === '#') continue; const z = (l.split('\t')[2] || '').trim(); if (/^[A-Za-z_]+\/[A-Za-z0-9_+\-/]+$/.test(z)) (by[z.split('/')[0]] || (by[z.split('/')[0]] = [])).push(z); }
  const r = Object.keys(by).sort((a, b) => (ORDER.indexOf(a) + 99) % 99 - (ORDER.indexOf(b) + 99) % 99).map(k => [k, by[k].sort((a, b) => zoneName(a) < zoneName(b) ? -1 : 1)]); if (r.length) all = r; return r; }
/** this program's clock follows the system's zone (Node keeps the one it started with until told). True when it changed */
let told = null; export function follow() { const z = zoneNow(); if (!z || z === told) return false; const was = told; told = z; if (was === null && !process.env.TZ && new Date().getTimezoneOffset() === offsetOf(z)) return false; process.env.TZ = z; return true; }
const offsetOf = z => { const was = process.env.TZ; process.env.TZ = z; const o = new Date().getTimezoneOffset(); if (was === undefined) delete process.env.TZ; else process.env.TZ = was; return o; };
/** choose one: the system first, then this program's clock at once. Resolves to the zone in use, or '' when it could not be set */
export const canSet = () => existsSync(process.env.ULTRA_TIMESET || '/usr/local/lib/r36/timeset.py') && zones().length > 0;
export const setZone = z => new Promise(done => { execFile('python3', ['-B', process.env.ULTRA_TIMESET || '/usr/local/lib/r36/timeset.py', '--timezone', z], {timeout: 15000}, e => { if (e || zoneNow() !== z) return done(''); told = null; process.env.TZ = z; told = z; done(z); }); });
