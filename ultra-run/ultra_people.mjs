// Checked-against: system-design-final.md ("Play with" lists nearby and remembered people; whoever presses asks to be the host; online
// invites through the account and the live line), ultra_net_server.mjs (LAN_BEACON_PORT 47801 rooms; this uses 47802 for people),
// ultra_devkit.mjs (--devnet: ultraNet.host / ultraNet.join, the same calls ultra-run.mjs makes from state/_netstart.json). 18 Dec 2026.
// PLAY WITH: who is nearby (a small UDP hello every 3 s on the home network and the cable link while the console is on: {u: 'r36-here',
// device, name}) and who you have played with (state/_people.json, plus the account's list). Pressing a person asks to host: the game
// starts with state/_netstart.json {role: 'host'}; once its room is up the game writes state/_hosted.json {code}, and the invite goes to
// that person: nearby straight to their console ({u: 'r36-invite', game, name, code, from}), online through the account
// (POST /api/account/invite {to, game, code}). An invite that arrives is kept in state/_invites.json for the home menu (Y: Join).
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import {networkInterfaces} from './ultra_netcards.mjs';
import path from 'node:path';

// the shown name of a console nobody named: its model and the four letters link.mjs put in its network name (r36games-3f9a). 24 Dec 2026
export const shownName = (model, host = os.hostname()) => { const m = /^r36games-([0-9a-f]{4})$/.exec(host); return (model || 'R36 console') + (m ? ' ' + m[1].toUpperCase() : ''); };
export const PEOPLE_PORT = 47802;
const rj = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const wj = (p, v) => { fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(p + '.tmp', p); };
const ID = /^[a-z0-9][a-z0-9._-]{0,80}$/i, DEV = /^[\w-]{1,64}$/;
const broadcasts = () => Object.values(networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal && a.netmask).map(a => {
  const ip = a.address.split('.').map(Number), m = a.netmask.split('.').map(Number); return ip.map((x, i) => (x & m[i]) | (~m[i] & 255)).join('.'); });

/** d: {state, device: () => id, name: () => text, site?, log?, port?, every?, addrs?: () => [broadcast addresses]} */
export function makePeople(d) {
  const PF = path.join(d.state, '_people.json'), IF = path.join(d.state, '_invites.json'), HF = path.join(d.state, '_hosted.json'), NF = path.join(d.state, '_netstart.json');
  const port = d.port || PEOPLE_PORT, to = d.peerPort || port, near = new Map(), log = d.log || (() => {});
  let sock = null, timer = null, sentFor = 0;
  const remembered = () => ((rj(PF, {}) || {}).people || []).filter(p => p && DEV.test(String(p.device || '')));
  const remember = p => { const L = remembered().filter(x => x.device !== p.device); L.unshift({device: p.device, name: String(p.name || 'A console').slice(0, 40), at: Date.now()}); wj(PF, {people: L.slice(0, 50)}); };
  /** nearby first (seen in the last 10 s), then the remembered people who are not nearby; at: when you last played (brief 3) */
  function list(now = Date.now()) { const n = [...near.values()].filter(p => now - p.at < 10e3 && p.device !== d.device());
    const R = remembered(); return n.map(p => ({device: p.device, name: p.name, nearby: true, at: (R.find(r => r.device === p.device) || {}).at})).concat(R.filter(r => !n.some(p => p.device === r.device) && r.device !== d.device()).map(r => ({device: r.device, name: r.name, nearby: false, at: r.at}))); }
  function onMsg(b, from) { let m; try { m = JSON.parse(String(b)); } catch { return; } if (!m || !DEV.test(String(m.device || m.from || ''))) return;
    if (m.u === 'r36-here' && m.device !== d.device()) near.set(m.device, {device: m.device, name: String(m.name || 'A console').slice(0, 40), addr: from.address, at: Date.now()});
    if (m.u === 'r36-share' && ID.test(String(m.game || '')) && /^10\.77\.0\.\d{1,3}$|^127\.0\.0\.\d{1,3}$/.test(String(m.addr || ''))) { const L = ((rj(IF, {}) || {}).invites || []).filter(x => Date.now() - x.at < 120e3);
      L.unshift({kind: 'share', game: m.game, from: m.from, name: String(m.name || 'A console').slice(0, 40), addr: m.addr, at: Date.now()}); wj(IF, {invites: L.slice(0, 10)}); log('share: offered', m.game, 'by', m.name); }
    if (m.u === 'r36-invite' && ID.test(String(m.game || '')) && /^[\w-]{1,32}$/.test(String(m.code || ''))) { const L = ((rj(IF, {}) || {}).invites || []).filter(x => Date.now() - x.at < 120e3);
      L.unshift({game: m.game, code: m.code, from: m.from, name: String(m.name || 'A console').slice(0, 40), addr: from.address, at: Date.now()}); wj(IF, {invites: L.slice(0, 10)}); log('play with: invite from', m.name, 'for', m.game); } }
  const hello = () => { if (!sock) return; const b = Buffer.from(JSON.stringify({u: 'r36-here', device: d.device(), name: d.name()}));
    for (const a of (d.addrs ? d.addrs() : broadcasts())) sock.send(b, to, a, () => {}); };
  /** the hosted room is up: the invite goes out once */
  async function sendHosted() { const h = rj(HF, null); if (!h || !h.code || !(h.at > sentFor) || Date.now() - h.at > 60e3) return; sentFor = h.at;
    const p = list().find(x => x.device === h.to) || remembered().find(x => x.device === h.to) || {device: h.to, name: h.toName};
    const m = {u: 'r36-invite', game: h.game, code: h.code, from: d.device(), name: d.name()};
    const nb = near.get(h.to); if (nb && Date.now() - nb.at < 10e3 && sock) { sock.send(Buffer.from(JSON.stringify(m)), to, nb.addr, () => {}); log('play with: invite sent nearby to', nb.name); }
    else if (d.site && !kidRule()) { try { const r = await d.site('/api/account/invite', {method: 'POST', body: JSON.stringify({to: h.to, game: h.game, code: h.code})}); log('play with: invite through the account', r && r.status); } catch (e) { log('play with: invite', e.message); } }
    remember(p); }
  /** Play with: this console asks to host; the game starts and opens the room (ultra-run reads _netstart.json) */
  // on the cable play link (/run/r36-cable), the direct room on the cable wins: the presser hosts at 10.77.0.x, no relay
  const cable = () => { try { return fs.readFileSync(d.cableFlag || process.env.R36_CABLE_FLAG || '/run/r36-cable', 'utf8').trim(); } catch { return ''; } };
  // KID PROFILE (5.10, 9.5): d.nearbyOnly() true -> Play with lists and asks only people nearby (or over the cable); no online invite
  const kidRule = () => { try { return !!(d.nearbyOnly && d.nearbyOnly()); } catch { return false; } };
  const playable = () => kidRule() ? list().filter(p => p.nearby) : list();
  /** the people played with (Settings > People, a kid's Share): Remove forgets one; nothing is added here */
  const played = () => remembered().map(r => ({device: r.device, name: r.name, at: r.at}));
  const forget = device => { const L = remembered(), n = L.filter(x => x.device !== device); wj(PF, {people: n}); return n.length < L.length; };
  function playWith(game, to) { if (!ID.test(game) || !DEV.test(String(to || ''))) return {ok: false, error: 'bad request'}; const p = list().find(x => x.device === to), c = cable();
    if (kidRule() && !c && !(p && p.nearby)) return {ok: false, error: 'nearby only'};
    const where = c ? 'lan' : p && p.nearby ? 'lan' : 'online';
    wj(NF, {role: 'host', game, to, toName: p ? p.name : '', where, direct: !!c, at: Date.now()}); return {ok: true, host: true, where, direct: !!c}; }
  /** Share over the cable: the presser hands on the signed package; the console at the other end is told where to get it */
  function share(game) { if (!ID.test(game)) return {ok: false, error: 'bad request'}; const c = cable(); if (!c) return {ok: false, error: 'no cable'};
    const [me, peer] = d.cableAddrs ? d.cableAddrs(c) : c === 'host' ? ['10.77.0.1', '10.77.0.2'] : ['10.77.0.2', '10.77.0.1'];
    if (sock) sock.send(Buffer.from(JSON.stringify({u: 'r36-share', game, from: d.device(), name: d.name(), addr: me})), to, peer, () => {}); return {ok: true, to: peer}; }
  function join(game, code) { if (!ID.test(game) || !/^[\w-]{1,32}$/.test(String(code || ''))) return {ok: false, error: 'bad request'}; wj(NF, {role: 'join', game, code, at: Date.now()});
    const L = ((rj(IF, {}) || {}).invites || []).filter(x => x.code !== code); wj(IF, {invites: L}); return {ok: true}; }
  const invites = () => ((rj(IF, {}) || {}).invites || []).filter(x => Date.now() - x.at < 120e3);
  function start() { try { sock = dgram.createSocket({type: 'udp4', reuseAddr: true}); sock.on('message', onMsg); sock.on('error', e => log('play with:', e.message));
      sock.bind(port, () => { try { sock.setBroadcast(true); } catch {} }); } catch (e) { log('play with: no hello', e.message); sock = null; }
    timer = setInterval(() => { hello(); sendHosted().catch(() => {}); }, d.every || 3000); timer.unref(); hello(); return api; }
  const api = {playable, played, forget, share, cable, start, stop: () => { clearInterval(timer); try { sock && sock.close(); } catch {} sock = null; }, list, playWith, join, invites, remember, onMsg, sendHosted};
  return api; }
