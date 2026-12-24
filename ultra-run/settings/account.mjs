// Checked-against: ultra_settings.mjs (the sections registry: {id, under, row, page}; k.info, k.action with a confirm press, k.toast,
// k.draw), library_sync.mjs (status(), signedIn(), syncNowDetached(), removeConfirmed()), ultra_account.mjs (the pairing it reads).
// 16 Dec 2026.
// SETTINGS > ACCOUNT: the account this console is signed in to, how its library is doing, and Sync now. A game the account removed
// stays on the console until the player says yes here (pressed twice).
import {t} from '../lang/index.mjs';
import * as LIB from '../library_sync.mjs';
import path from 'node:path';
import {makePeople} from '../ultra_people.mjs';
import {isKid} from './profiles.mjs';

const ago = ms => { const m = Math.round((Date.now() - ms) / 6e4); return m < 2 ? t('acct.ago.now') : m < 60 ? t('acct.ago.min', {n: m}) : t('acct.ago.h', {n: Math.round(m / 60)}); };
const hostOf = u => { try { return new URL(u).host; } catch { return u || ''; } };

// SETTINGS > PEOPLE (system-design Settings, 5.10, 9.4): the people this console has played with, Remove on each; nothing is
// added here (people are made by playing). On a kid profile the child is told a parent can see the list.
function peopleSection(k) {
  const st = path.join(k.HERE, 'state'), P = () => makePeople({state: st, device: () => ''});
  const page = () => ({title: t('people.title'), rows: () => { const L = P().played();
    return [...(isKid(st) ? [k.info(t('people.parent'), '')] : []),
      ...(L.length ? L.map(p => k.action(t('people.remove', {name: p.name}), () => { P().forget(p.device); k.toast(t('people.removed')); k.draw(); })) : [k.info(t('people.none'), '')])]; }});
  return {id: 'people', under: 'main', page, row: () => k.sub(t('people.title'), page, () => String(P().played().length))}; }

export function sections(k) { return [section(k), peopleSection(k)]; }
export function section(k) {
  let tick = null;
  const now = () => { const s = LIB.status(), g = Object.values(s.games || {}).filter(Boolean);
    const dl = g.find(x => x.phase === 'downloading'); if (dl) return t('acct.getting', {name: dl.name || '', pct: dl.pct ?? 0});
    if (s.errorKind) return t('acct.err.' + s.errorKind);
    return s.last ? t('acct.synced', {when: ago(s.last), n: s.count || 0}) : t('acct.never'); };
  const page = () => { if (!tick) { tick = setInterval(() => k.draw(), 1000); tick.unref && tick.unref(); }
    return {title: t('acct.title'),
      rows: () => { const who = LIB.signedIn(); if (!who) return [k.info(t('acct.account'), t('acct.none')), k.info(t('acct.how'), t('acct.howv'))];
        const gone = Object.entries(LIB.status().games || {}).filter(([, x]) => x && x.phase === 'removed');
        return [k.info(t('acct.account'), who.name || hostOf(who.base)), k.info(t('acct.library'), now()),
          k.action(t('acct.syncnow'), () => { LIB.syncNowDetached(); k.toast(t('acct.checking')); k.draw(); }),
          ...gone.map(([id, x]) => k.action(t('acct.remove', {name: x.name || id}), () => { k.toast(LIB.removeConfirmed(id) ? t('acct.removed') : t('acct.notremoved')); k.draw(); }, 1, t('acct.removewhy')))]; },
      leave() { if (tick) clearInterval(tick); tick = null; } }; };
  return {id: 'account', under: 'main', page, row: () => process.env.ULTRA_NOWIFI === '1' ? null : k.sub(t('acct.title'), page, () => { const w = LIB.signedIn(); return w ? (w.name || hostOf(w.base)) : t('acct.none'); })};
}
