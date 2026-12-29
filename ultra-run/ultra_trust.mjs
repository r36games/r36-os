// Checked-against: r36os-build overlay/usr/local/lib/r36/link.mjs (the app link: it writes /run/r36-link/ask.json {id, app_name, code,
// until} while a computer's R36 Games app asks to pair, and waits for /run/r36-link/answer.json {id, yes}), ultra_ai.mjs askCard
// (the card itself, keyFilters, Enter is A) and ultra-run.mjs (host). 16 Dec 2026.
// TRUST THIS COMPUTER? The phone model: the first time a computer's app asks over the USB cable, every program the console runs (the
// menu, a game, Settings) shows one card: "Sync with this computer?", the computer's name and a code the app shows too. A = Yes, B = No,
// nothing to move to, and nobody's age is asked (27 Dec 2026, the owner on 0.3.13.4: A was refused because a child's player was chosen; on
// the first 0.3.14 A meant No until one pressed left). It comes up by itself, so its first second takes no answer, nor do hands that are
// still hitting buttons in a game: the two buttons are faint until then. The card is ultra_ai.mjs askCard, the one for every question that comes up by itself. After a yes the console never asks that computer again.
// NOBODY ANSWERED (60 s) IS NOT A NO: answer.json why: 'none', and a line says it and what to do. The line takes no button.
// ONE CARD PER COMPUTER (0.3.6): when several programs on one computer ask together, link.mjs puts them on one card (ask.json count,
// codes): the card names the computer once, says how many apps, shows every code; one A trusts them all, B refuses them all.
// A CARD NOBODY CAN SEE IS NEVER UP (26 Dec 2026): while a film has the screen, in the menu or in a game, the computer is told at once that the console is busy (answer.json why: 'busy') and asks again later. It lay unseen
// under the film and took every button; a child's Down and A trusted the computer. Behind a game (parked) this program shows nothing either: the game's own shows the card.
import {setInterval, clearInterval, setTimeout, clearTimeout} from './ultra_realtime.mjs';
import {readFileSync, writeFileSync, renameSync} from 'node:fs';
import path from 'node:path';
import {t} from './lang/index.mjs'; import {askCard} from './ultra_ai.mjs';

// SIGN IN AS SAM? (29 Dec 2026; ask.json signin: true, account: the name of the app's account, or app_name: the computer when the app says none). A paired computer may sign this console in, and the console asks first, here:
// it counts down from ten and goes ahead; A is now, any other button Not now. Only in the console's own programs, never over a game, and only where somebody can see it: a dark screen, a film, an open page, a keyboard: the computer is told busy and asks again later.
export const LINK_RUN = process.env.R36_LINK_RUN || '/run/r36-link';
const rj = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
export function answer(run, id, yes, why) { const f = path.join(run, 'answer.json'); writeFileSync(f + '.new', JSON.stringify({id, yes: !!yes, why})); renameSync(f + '.new', f); }

export function mountTrust(host, opt = {}) {
  const run = opt.run || LINK_RUN, {keyFilters} = host; let cur = null, card = null, line = '', lineT = null; const done = new Set();
  // LET YOUR AI BUILD ON THIS R36? (flow 24; ask.json build: true): the same card for more than syncing, so it is a question of its own, and with Kids on a Yes asks the PIN. Why it was no goes back: no, none (nobody answered) or pin
  const PIN = () => { const S = (host.G || globalThis).ultraSettings; if (!S || S.get('access.kid') !== 'on') return null; return new Promise(ok => { S.parent(() => {}).then(ok, () => ok(false)); }); };
  const tell = (id, yes, why) => { try { answer(run, id, yes, why); } catch (e) { host.log('trust: answer not written', e.message); } };
  // (one line of the console's own when it is over, connected or nobody answered: it goes by itself and takes no button)
  const say = (key, name) => { clearTimeout(lineT); line = key; const at = host.settings && host.settings.toast ? host.settings : host.system; if (at && at.toast) at.toast(t(key, {name})); lineT = setTimeout(() => { line = ''; }, 6000); if (lineT.unref) lineT.unref(); };
  const over = r => { const a = cur; if (!a) return; cur = null; done.add(a.id); tell(a.id, r === 'yes', r === 'yes' ? undefined : r); host.log(a.signin ? 'trust: sign in: ' + r : a.build ? 'trust: build here: ' + r : 'trust: this computer ' + (r === 'yes' ? 'trusted' : r === 'none' ? 'was not answered' : 'not trusted'));   // i18n-ok
    if (a.signin) return; if (a.build) { if (r === 'yes' && host.ai && host.ai.began) host.ai.began(); } else if (r === 'yes') say('trust.done', a.app_name); else if (r === 'none') say('trust.none', a.app_name); };
  const away = () => { cur = null; if (card) card.close(); };   // (nobody is told anything)
  const words = a => (a.count > 1 ? t('trust.apps', {name: a.app_name, n: a.count}) : a.app_name) + '  \u00b7  ' + (a.codes.length > 1 ? t('trust.codes', {codes: a.codes.join('  ')}) : t('trust.code', {code: a.code})) + (a.build ? '' : '\n' + t('trust.hint'));
  const view = a => ({id: String(a.id), app_name: String(a.app_name || '').slice(0, 40), code: String(a.code || ''), until: a.until, build: a.build === true, signin: a.signin === true, account: String(a.account || '').slice(0, 40),
    codes: (Array.isArray(a.codes) && a.codes.length ? a.codes : [a.code]).slice(0, 6).map(x => String(x || '')), count: Math.max(1, +a.count || 1)});
  const open = a => { cur = view(a); clearTimeout(lineT); line = ''; card = card || askCard(host, {id: 'sys-trust', quiet: opt.quiet}); host.log('trust: asked by', JSON.stringify(cur.app_name), cur.signin ? 'to sign in' : cur.build ? 'to build here' : '');   // i18n-ok
    if (cur.signin) return card.ask({title: cur.account ? t('sign.ask', {name: cur.account}) : t('sign.with', {name: cur.app_name}), count: n => t('sign.in', {n}), yes: t('sign.now'), no: t('sign.no'), done: over});
    card.ask({title: t(cur.build ? 'ai.let' : 'trust.ask'), text: words(cur), pin: cur.build ? opt.pin || PIN : null, done: over}); };
  // a page of the console that is open is finished before the AI's question comes; a computer's comes at once, for its person stands there and waits
  const busy = () => { const s = host.system, S = (host.G || globalThis).ultraSettings; return !!((s && s.isOpen && s.isOpen()) || (S && S.isOpen && S.isOpen()) || (host.keyboardOpen && host.keyboardOpen()) || (host.offWarning && host.offWarning()) || (host.starting && host.starting()) || (host.ai && host.ai.isOpen && host.ai.isOpen())); };
  const covered = opt.covered || (() => { const G = globalThis; return host.parked ? 'parked' : (G.ultraMedia && G.ultraMedia.movieOn && G.ultraMedia.movieOn()) || (G.ultraVideo && G.ultraVideo.playing && G.ultraVideo.playing()) ? 'film' : ''; });
  const own = () => { const c = host.cfg || {}; return !!(c.home || c.settingsApp || c.storeApp); }, dark = opt.dark || (() => { const S = (host.G || globalThis).ultraSettings; return !!(S && S.isDark && S.isDark()); });
  const tick = () => { let a = rj(path.join(run, 'ask.json')); if (a && a.signin && !own()) a = null; const now = Date.now(), under = a && a.id ? covered() : '';
    if (a && a.id && a.signin && !under && !cur && !done.has(a.id) && now < (a.until || 0) && (dark() || busy())) { done.add(a.id); tell(a.id, false, 'busy'); host.log('trust: nobody could see the sign-in question, the computer asks again later'); return; }   // i18n-ok
    if (under) { if (cur) away(); if (under === 'film' && !done.has(a.id) && now < (a.until || 0)) { done.add(a.id); tell(a.id, false, 'busy'); host.log('trust: a film is on, the computer is told to ask again later'); } return; }   // i18n-ok
    if (cur && cur.signin && dark()) return card.end('none');   /* (the screen went dark in the middle of the count: it never confirms itself where nobody can see it; the computer asks again later) */
    if (cur && !card.asking()) { if (now >= cur.until - 1000 && (!a || a.id !== cur.id || now > cur.until)) card.end('none');   // (its time is over; the link may have put the question away a moment before)
      else if (!a || a.id !== cur.id) away();   // (taken back)
      else if ((+a.count || 1) !== cur.count) { cur = view(a); card.words(words(cur)); host.log('trust: one card,', cur.count, 'apps of', JSON.stringify(cur.app_name)); } }   // i18n-ok (another app on the same computer joined)
    else if (cur && (!a || a.id !== cur.id)) away();
    if (!cur && a && a.id && !done.has(a.id) && now < (a.until || 0) - (a.build ? 2000 : 0) && !(a.build && busy())) open(a); };
  host.trustUp = () => !!cur; if (host.holds) host.holds.push(() => !!card && card.holds());
  host.log('trust: watching', path.join(run, 'ask.json'));   // i18n-ok
  const iv = setInterval(tick, opt.every || 400); if (iv.unref) iv.unref(); tick();
  const stop = () => { clearInterval(iv); clearTimeout(lineT); }; if (host.onFinish) host.onFinish.push(stop);
  return {isOpen: () => !!cur, away: () => { if (cur) card.end('no'); }, press: k => !!card && card.press(k), tick, says: () => line, stop};
}
