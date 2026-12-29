// Checked-against: ultra_settings.mjs (the sections registry: section(k) gives {id, under, page, row}; row() may be null),
// BlueZ 5.82 bluetoothctl (Debian 13: "devices Paired", "--agent NoInputNoOutput", "info" prints Name/Icon/Paired/Trusted/
// Connected/Battery Percentage), docs/hardware-status.md (neither the Ultra's RK915 nor the R36S has Bluetooth: both need a USB
// adapter), a couch test (a PS3 pad pairs only over its cable; not offered here). 15 Dec 2026.
// Settings > Bluetooth. Shown only while an adapter is there (/sys/class/bluetooth/hci*). On/off, Find pads (a 20 s look; pads
// listed by name; A pairs, trusts and connects), the paired pads with battery and Forget. A connected pad becomes player 2, 3 ...
// in every game through ultra_pad.mjs mountExtraPads. Trusted pads come back by themselves when switched on.
import {faceKeys} from '../kit/controls/hand.mjs';
import {setInterval, clearInterval} from '../ultra_realtime.mjs';
import {execFile} from 'node:child_process';
import {readdirSync, readFileSync} from 'node:fs';
import {t} from '../lang/index.mjs';
import {THEME as T} from '../kit/ui/index.mjs';   /* (the console's colours, one place) */

const SYS = process.env.ULTRA_SYS_ROOT || '/sys';
export const present = () => { try { return readdirSync(SYS + '/class/bluetooth').some(d => /^hci\d+$/.test(d)); } catch { return false; } };

/** "Device AA:BB:.. Name" lines -> [{mac, name}] */   // i18n-ok
export const parseDevices = t => String(t).split('\n').map(l => /^Device ([0-9A-F:]{17}) (.*)$/i.exec(l.trim())).filter(Boolean).map(m => ({mac: m[1].toUpperCase(), name: m[2]}));
/** bluetoothctl info -> {name, icon, cls, paired, trusted, connected, battery} */
export function parseInfo(t) { const g = k => { const m = new RegExp('^\\s*' + k + ':\\s*(.*)$', 'm').exec(t); return m ? m[1].trim() : ''; }, b = /\((\d+)\)/.exec(g('Battery Percentage'));
  return {name: g('Alias') || g('Name'), icon: g('Icon'), cls: g('Class'), paired: g('Paired') === 'yes', trusted: g('Trusted') === 'yes', connected: g('Connected') === 'yes', battery: b ? +b[1] : null}; }   // i18n-ok
/** a game pad: Icon input-gaming, or a Class of Device peripheral (major 5) with the joystick or gamepad minor */
export const isPad = i => { if (i.icon === 'input-gaming') return true; const c = parseInt(i.cls, 16); return !!c && (c >> 8 & 0x1f) === 5 && [1, 2].includes(c >> 2 & 0xf); };
// (a pad whose battery reaches the kernel, not BlueZ: Sony and Nintendo pads give a power_supply named after the address)
function kernelBattery(mac) { const m = mac.toLowerCase(); try { for (const d of readdirSync(SYS + '/class/power_supply')) if (d.toLowerCase().includes(m)) return +readFileSync(SYS + '/class/power_supply/' + d + '/capacity', 'utf8'); } catch {} return null; }

export function section(k) {
  const ctl = (args, ms = 15000) => new Promise(ok => execFile('bluetoothctl', args, {timeout: ms}, (e, out) => ok({ok: !e, out: String(out || '')})));
  const S = {on: null, busy: '', found: new Map(), paired: [], seen: new Set(), scan: null, poll: null};
  const show = async () => { const r = await ctl(['show']); S.on = /Powered: yes/.test(r.out); };
  const info = async mac => ({mac, ...parseInfo((await ctl(['info', mac])).out)});
  const refreshPaired = async () => { const out = [];
    for (const d of parseDevices((await ctl(['devices', 'Paired'])).out)) { const i = await info(d.mac); if (i.battery == null) i.battery = kernelBattery(d.mac); out.push(i); }   // i18n-ok
    S.paired = out; k.draw(); };
  const look = async () => { for (const d of parseDevices((await ctl(['devices'])).out)) { if (S.seen.has(d.mac)) continue; const i = await info(d.mac); if (!i.name) continue;   /* (no name yet: asked again next round) */
      S.seen.add(d.mac); if (isPad(i) && !i.paired) S.found.set(d.mac, i); } k.draw(); };
  const stopScan = () => { if (S.poll) clearInterval(S.poll); S.poll = null; if (S.scan) try { S.scan.kill(); } catch {} S.scan = null; };
  const find = () => { if (S.scan || !S.on) return; S.found.clear(); S.seen.clear();
    S.scan = execFile('bluetoothctl', ['--timeout', '20', 'scan', 'on'], () => { stopScan(); look(); });
    S.poll = setInterval(look, 2000); k.draw(); };
  const power = async v => { if (v) await new Promise(ok => execFile('rfkill', ['unblock', 'bluetooth'], () => ok())); else stopScan();
    await ctl(['power', v ? 'on' : 'off']); await show(); k.toast(t(S.on ? 'bt.toast.on' : 'bt.toast.off'), T.lav); if (S.on) refreshPaired(); k.draw(); };
  const pair = async d => { if (S.busy) return; stopScan(); S.busy = t('bt.pairing', {name: d.name}); k.draw();
    const p = await ctl(['--agent', 'NoInputNoOutput', 'pair', d.mac], 30000), ok = p.ok || /AlreadyExists|Pairing successful/.test(p.out);
    if (ok) { await ctl(['trust', d.mac]); await ctl(['connect', d.mac], 20000); }
    k.log('bluetooth pair', d.mac, ok ? 'ok' : p.out.trim().split('\n').pop()); S.busy = ''; S.found.delete(d.mac);
    k.toast(t(ok ? 'bt.ready' : 'bt.nopair', {name: d.name}), ok ? T.lav : T.gold); refreshPaired(); };
  const forget = async d => { await ctl(['remove', d.mac]); k.toast(t('bt.forgot', {name: d.name}), T.lav); refreshPaired(); };
  const bat = d => d.battery == null ? '' : '  ·  ' + d.battery + '%';
  const padPage = d => () => ({title: d.name.toUpperCase(), rows: () => { const n = S.paired.find(x => x.mac === d.mac) || d;
    return [k.info(t('bt.now'), n.connected ? t('bt.connected') : t('bt.presshome')), ...(n.battery != null ? [k.info(t('bt.battery'), n.battery + '%')] : []),
      ...(n.connected ? [] : [k.action(t('bt.connect'), async () => { await ctl(['connect', d.mac], 20000); refreshPaired(); })]),
      k.action(t('bt.forget'), () => forget(d), 'bt:' + d.mac)]; }});
  const page = () => { show().then(() => { if (S.on) refreshPaired(); k.draw(); });
    return {title: t('bt.title'), rows: () => {
      if (S.on === null) return [k.info(t('bt.name'), t('bt.looking'))];
      const head = [k.row(t('bt.name'), {val: () => S.on ? t('bt.on') : t('bt.off'), step: () => power(!S.on), act: () => power(!S.on)})];
      if (!S.on) return [...head, k.info(t('bt.turnon'), t('bt.turnon.why'))];
      const found = [...S.found.values()].map(d => ({...k.action(d.name, () => pair(d)), val: () => faceKeys(t('bt.apair')), icon: 'pad'}));
      const mine = S.paired.filter(isPad).map(d => ({...k.sub(d.name, padPage(d), () => (d.connected ? t('bt.connected') : t('bt.padoff')) + bat(d)), icon: 'pad'}));
      return [...head, ...(S.busy ? [k.info(S.busy, '')] : []),
        k.action(S.scan ? t('bt.lookingpads') : t('bt.find'), find), ...found,
        ...(S.scan && !found.length ? [k.info(t('bt.putpairing'), t('bt.seebelow'))] : []),
        ...(mine.length ? [k.info(t('bt.mine'), mine.length + ''), ...mine] : []),
        k.info(t('bt.mode'), t('bt.xbox')), k.info('', t('bt.ps')),
        k.info('', t('bt.switch')), k.info('', t('bt.8bitdo'))]; },
      leave() { stopScan(); }}; };
  const connected = () => S.paired.filter(d => d.connected && isPad(d)).length;
  return {id: 'bluetooth', under: 'main', page, row: () => present() ? k.sub(t('bt.name'), page, () => connected() ? (connected() === 1 ? t('bt.nconnected1') : t('bt.nconnected', {n: connected()})) : '') : null}; }
