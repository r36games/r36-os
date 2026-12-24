// Checked-against: r36os-build overlay/usr/local/lib/r36/link.mjs (the app link: it writes /run/r36-link/ask.json {id, app_name, code,
// until} while a computer's R36 Games app asks to pair, and waits for /run/r36-link/answer.json {id, yes}), ultra_play.mjs mountRating
// (the card on top, keyFilters, Enter is A) and ultra-run.mjs (host). 16 Dec 2026.
// TRUST THIS COMPUTER? The phone model: the first time a computer's app asks over the USB cable, every program the console runs (the
// menu, a game, Settings) shows one card: "Trust this computer?", the computer's name and a code the app shows too. A = Yes, B = No.
// No answer before the link's time runs out (60 s): no. After a yes the console never asks that computer again.
// ONE CARD PER COMPUTER (0.3.6): when several programs on one computer ask together, link.mjs puts them on one card (ask.json count,
// codes): the card names the computer once, says how many apps, shows every code; one A trusts them all, B refuses them all.
import {readFileSync, writeFileSync, renameSync} from 'node:fs';
import path from 'node:path';
import {t} from './lang/index.mjs';
import {mayChange} from './settings/profiles.mjs';   // (a computer that is trusted may add and remove games: a grown-up's yes)

export const LINK_RUN = process.env.R36_LINK_RUN || '/run/r36-link';
const rj = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
export function answer(run, id, yes, why) { const f = path.join(run, 'answer.json'); writeFileSync(f + '.new', JSON.stringify({id, yes: !!yes, why})); renameSync(f + '.new', f); }

export function mountTrust(host, opt = {}) {
  const run = opt.run || LINK_RUN, {document, screen: SC, keyFilters} = host, u = Math.min(SC.w, SC.h) / 720, FONT = 'DejaVu Sans, sans-serif', W = 620, H = 270;
  const c = document.createElement('canvas'); c.width = Math.round(W * u); c.height = Math.round(H * u);
  c.setAttribute('data-ultra-layer', 'trust'); c.setAttribute('data-ultra-top', '2');
  c.setAttribute('style', 'left:' + Math.round((SC.w - c.width) / 2) + 'px;top:' + Math.round((SC.h - c.height) / 2) + 'px;width:' + c.width + 'px'); c.hidden = true; document.body.appendChild(c);
  const x = c.getContext('2d'); x.scale(u, u);
  let cur = null, pick = 0, done = new Set(), note = '', noteT = 0;
  // the answer was no because a child is playing: the card itself says who to ask, in words large enough to read, for seven seconds; the keys go on to what is behind
  const sayNote = () => { x.clearRect(0, 0, W, H); x.fillStyle = 'rgba(16,18,24,.97)'; rr(0, 0, W, H, 20); x.fill(); x.textAlign = 'center'; x.fillStyle = '#f4f1ea'; x.font = '600 24px ' + FONT; const ls = ['']; for (const w of note.split(' ')) { const l = ls[ls.length - 1], n = l ? l + ' ' + w : w; if (l && (x.measureText(n) || {}).width > W - 70) ls.push(w); else ls[ls.length - 1] = n; }
    ls.forEach((l, i) => x.fillText(l, W / 2, H / 2 + 8 + (i - (ls.length - 1) / 2) * 34, W - 40)); c.hidden = false; shown(); clearTimeout(noteT); noteT = setTimeout(() => { note = ''; if (!cur) { c.hidden = true; shown(); } }, 7000); if (noteT.unref) noteT.unref(); };
  const rr = (X, Y, w, h, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
  const draw = () => { if (!cur) return; x.clearRect(0, 0, W, H); x.fillStyle = 'rgba(16,18,24,.97)'; rr(0, 0, W, H, 20); x.fill(); x.strokeStyle = 'rgba(255,255,255,.14)'; x.lineWidth = 1.5; rr(.75, .75, W - 1.5, H - 1.5, 20); x.stroke();
    x.textAlign = 'center'; x.fillStyle = '#f4f1ea'; x.font = '700 26px ' + FONT; x.fillText(t('trust.ask'), W / 2, 50, W - 30);
    x.fillStyle = '#c9cdd6'; x.font = '18px ' + FONT; x.fillText(cur.count > 1 ? t('trust.apps', {name: cur.app_name, n: cur.count}) : cur.app_name, W / 2, 84, W - 30);
    x.fillStyle = '#9aa0ad'; x.font = '15px ' + FONT; x.fillText(cur.codes.length > 1 ? t('trust.codes', {codes: cur.codes.join('  ')}) : t('trust.code', {code: cur.code}), W / 2, 110, W - 30);
    [t('trust.yes'), t('trust.no')].forEach((l, i) => { const bx = i ? W - 260 : 60, on = i === pick; x.fillStyle = on ? '#2f6fed' : '#262a33'; rr(bx, 134, 200, 70, 12); x.fill();
      x.fillStyle = on ? '#fff' : '#c9cdd6'; x.font = '700 22px ' + FONT; x.fillText(l, bx + 100, 177, 190); });
    x.fillStyle = '#6e7480'; x.font = '13px ' + FONT; x.fillText(t('trust.hint'), W / 2, H - 14, W - 20); shown(); };
  // a program that draws only on change (the home menu, the STORE) is asked for a frame by the same two hooks the system layer uses
  // (ultra_system.mjs redraw): the menu's own ultraSystemRedraw, and ultraNewGames.redraw, which is there only while notices run
  const shown = () => { c.__dirty = true; for (const f of [globalThis.ultraSystemRedraw, globalThis.ultraNewGames && globalThis.ultraNewGames.redraw]) if (typeof f === 'function') try { f(); } catch {} };
  const grownup = () => { if (opt.may) return opt.may(); const st = path.join(host.HERE || '.', 'state'); let kid = null; try { kid = (rj(process.env.ULTRA_SETTINGS || path.join(st, 'settings.json')) || {}).access.kid; } catch {} return mayChange(st, kid); };
  const close = yes => { if (!cur) return; let why; if (yes && !grownup()) { why = 'ask_grown_up'; host.log('trust: a child is playing, not trusted'); note = t('trust.kid'); yes = false; }   // i18n-ok
    try { answer(run, cur.id, yes, why); } catch (e) { host.log('trust: answer not written', e.message); }
    host.log('trust: this computer', yes ? 'trusted' : 'not trusted'); done.add(cur.id); cur = null; if (note) sayNote(); else { c.hidden = true; shown(); }   // i18n-ok
    const i = keyFilters.indexOf(filter); if (i >= 0) keyFilters.splice(i, 1); };
  const filter = e => { if (!cur) return false; if (e.type !== 'keydown' || e.repeat) return true; const k = e.key;
    if (/^Arrow(Left|Right)$/.test(k) || k === 'PageUp' || k === 'PageDown') { pick = 1 - pick; draw(); }   // i18n-ok
    else if (k === 'Enter') close(pick === 0);   // i18n-ok
    else if (k === 'Escape' || k === 'Backspace' || k === ' ') close(false);   // i18n-ok
    return true; };
  const tick = () => { const a = rj(path.join(run, 'ask.json')), now = Date.now();
    if (cur && (!a || a.id !== cur.id || now > cur.until)) { cur = null; c.hidden = true; shown(); const i = keyFilters.indexOf(filter); if (i >= 0) keyFilters.splice(i, 1); }   // (answered elsewhere or timed out)
    const view = a => ({id: String(a.id), app_name: String(a.app_name || '').slice(0, 40), code: String(a.code || ''), until: a.until,
      codes: (Array.isArray(a.codes) && a.codes.length ? a.codes : [a.code]).slice(0, 6).map(x => String(x || '')), count: Math.max(1, +a.count || 1)});
    if (cur && a && a.id === cur.id && (+a.count || 1) !== cur.count) { cur = view(a); draw(); host.log('trust: one card,', cur.count, 'apps of', JSON.stringify(cur.app_name)); }   // i18n-ok (another app on the same computer joined)
    if (!cur && a && a.id && !done.has(a.id) && now < (a.until || 0)) { cur = view(a); pick = 0; note = ''; clearTimeout(noteT);
      keyFilters.unshift(filter); c.hidden = false; draw(); host.log('trust: asked by', JSON.stringify(cur.app_name)); } };   // i18n-ok
  host.log('trust: watching', path.join(run, 'ask.json'));   // i18n-ok
  const iv = setInterval(tick, opt.every || 400); if (iv.unref) iv.unref(); tick();
  if (host.onFinish) host.onFinish.push(() => clearInterval(iv));
  return {isOpen: () => !!cur, note: () => note, press: k => filter({type: 'keydown', key: k}), tick, stop: () => clearInterval(iv)};
}
