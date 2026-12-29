// Checked-against: ultra-run/ultra_settings.mjs (DEFAULTS.access {text, colour, motion, subtitles, kid, lang}, the
// ACCESSIBILITY page, window.ultraSettings.get/on), ultra-run.mjs
// (window.ULTRA_ACCOUNT {profile, kid?} for games with an account), PLATFORM.md sec. 2 and 9 (kid lock: no in-game store,
// no ads, no outbound links, no free text, friends only), kit/shell/ultra-shell.mjs (shell.font, Motion row). 13 Dec 2026.
// 25 Dec 2026, our notes "Kids mode is one switch. It only hides": ultra_settings.mjs says in access.kid whether Kids is on NOW ('on' or 'off', asked of the
// console's own switch). That is the whole of the question on a console. The console's model is never asked: an R36S is not a child (0.3.2; the line that took it for one,
// by comparing the model with the R36S, still stands in old copies of this file in games: a game takes this file again to be rid of it. This file must never hold that
// comparison again, in code or in words: games look for it by its text, and player.test.mjs does too). And Kids only hides: of all that this file gives,
// only `kid` and `rules` differ with it, and all that the kit does with them is leave things out (the store, links, playing with people online, a game rated for older players).
// The easy way of a game (kit/easy) is not one of them: it never reads this.
//
// THE PLAYER KIT: one read of who is playing and how they need the game to behave. Every game reads kid mode, language,
// text size, colour vision, motion and subtitles from here; nothing of this is kept in a game's own settings.
//
//   import {createPlayer} from './kit/player/index.mjs';
//   const player = createPlayer({langs: ['en']});      // the languages this game has strings for
//   player.kid            true when Kids is on (the console's Settings > Kids), or on a child's account on the website. Never from which console it is
//   player.rules          {store, links, chat, freeText, openRooms, ads}: all false in kid mode (PLATFORM.md)
//   player.lang           one of langs (the console's choice, else the first)
//   player.text           1, 1.25 or 1.5: multiply every HUD size by it (shell.font already clamps the floor)
//   player.motion         false: no camera shake, no screen flashes over 3 a second, no hit-pause zoom
//   player.subtitles      true: show the caption line for every voiced or story sound
//   player.colour         'off' | 'red-green' | 'blue-yellow' | 'mono'
//   player.pick(role)     a colour for a game role (good, bad, team1..team4, warn, info, neutral) safe for that vision
//   player.shake(v)       v, or 0 when motion is off
//   player.flash(k)       how strong a flash of strength k may be now: ask at the moment it begins. At most three begin in any second, for everybody (the fourth
//                         gets 0: show its sparks, not its light); half as strong when motion is off
//   player.setMotion(b)   only where the page has no console Settings (a browser): the kit's own row in Settings uses it. A console's choice is the console's
//   player.easy           what the player chose once for every game, on their own page in Settings: 'on', 'off', or '' (each game decides: kit/easy). It goes with them as their language does,
//                         and it is neither Kids nor the console's model
//   player.on(f)          f(player) when the player changes a setting mid-game
//   ?kid=1 ?lang=xx ?cv=red-green ?motion=0 ?text=150 override under ?qa (tests)
//
// Colour rule (standard item player-context): colour is never the only cue. Pair it with a shape, icon or label.

const SAFE = {   // roles to colours; 'off' is free (the game's own palette is used: pass it to pick), the rest are fixed
  'red-green': {good: '#56b4e9', bad: '#e69f00', warn: '#f0e442', info: '#0072b2', neutral: '#bbbbbb', team1: '#0072b2', team2: '#e69f00', team3: '#f0e442', team4: '#cc79a7'},
  'blue-yellow': {good: '#009e73', bad: '#d55e00', warn: '#cc79a7', info: '#56b4e9', neutral: '#bbbbbb', team1: '#009e73', team2: '#d55e00', team3: '#cc79a7', team4: '#ffffff'},
  mono: {good: '#ffffff', bad: '#4a4a4a', warn: '#dddddd', info: '#999999', neutral: '#bbbbbb', team1: '#ffffff', team2: '#777777', team3: '#bbbbbb', team4: '#333333'},
};
const OFF_RULES = {store: true, links: true, chat: true, freeText: true, openRooms: true, ads: false};
const KID_RULES = {store: false, links: false, chat: false, freeText: false, openRooms: false, ads: false};

/* first: the language the game was made in. It is used until the player chooses one for themselves (20 Dec 2026: a game made in Spanish had English menus) */
export function readPlayer({langs = ['en'], first = '', G = globalThis, search} = {}) {
  let q = null; try { q = new URLSearchParams(search ?? G.location?.search ?? ''); } catch (e) { q = new URLSearchParams(''); }
  const qa = q.has('qa') || q.has('kid');
  let a = {}; try { a = (G.ultraSettings && G.ultraSettings.get('access')) || {}; } catch (e) {}
  const acct = G.ULTRA_ACCOUNT || {}, dev = (G.ultraDevice && G.ultraDevice.id) || '';
  let kid = acct.kid === true || a.kid === 'on';   /* (0.3.2: off by default on every device, the R36S included; a kid profile stays kid) */
  if (acct.kid === true) kid = true;                     // a kid profile is server-locked: Settings cannot turn it off
  if (qa && q.has('kid')) kid = q.get('kid') === '1';
  // (20 Dec 2026) a console begins with 'en' and says with langChosen: false that nobody has picked a language yet; only then may the game's own language speak. An OS without that word: 'en' is a choice, as before
  const chose = a.langChosen === false && a.lang === 'en' ? '' : a.lang, wantLang = (qa && q.get('lang')) || chose || first || 'en';
  const lang = langs.includes(wantLang) ? wantLang : langs.includes(wantLang.slice(0, 2)) ? wantLang.slice(0, 2) : langs[0];
  const textPct = +((qa && q.get('text')) || a.text || 100);
  const text = textPct >= 150 ? 1.5 : textPct >= 125 ? 1.25 : 1;
  const colour = (qa && q.get('cv')) || (SAFE[a.colour] ? a.colour : 'off');
  const motion = qa && q.has('motion') ? q.get('motion') !== '0' : G.ultraSettings ? a.motion !== false : motionHere(G);
  const subtitles = !!a.subtitles || (qa && q.get('subs') === '1');
  const easy = a.easy === 'on' || a.easy === 'off' ? a.easy : '';
  return {kid, easy, rules: kid ? {...KID_RULES} : {...OFF_RULES}, lang, text, colour, motion, subtitles, profile: acct.profile || '', device: dev};
}

// in a browser there is no console Settings: what the player chose here is kept, and until then the computer's or phone's own "reduce motion" counts
const HERE = 'r36-motion';
const motionHere = G => { try { const v = G.localStorage?.getItem(HERE); if (v === 'on' || v === 'off') return v === 'on'; } catch (e) {} try { return !G.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches; } catch (e) { return true; } };

export function createPlayer(o = {}) {
  const fns = [];
  const P = Object.assign({}, readPlayer(o));
  P.pick = (role, own) => (SAFE[P.colour] && SAFE[P.colour][role]) || own || '#ffffff';
  P.shake = v => P.motion ? v : 0;
  const lit = []; P.flash = (k = 1, at = (o.G || globalThis).performance?.now?.() ?? Date.now()) => { while (lit.length && (at - lit[0] >= 1000 || at < lit[0])) lit.shift(); if (!(k > 0) || lit.length >= 3) return 0; lit.push(at); return P.motion ? k : k / 2; };
  // a game that had a row of its own for this, and a player who had set it to less: that choice holds (carryMotion in ultra-shell.mjs, 25 Dec 2026). In a browser it becomes the
  // choice of the new row, unless one was made there already; on a console it holds for this game until the player touches the console's own switch. done(): the old choice may go
  let held = null, seen = P.motion;
  P.carryCalm = done => { const G = o.G || globalThis; if (G.ultraSettings) { if (P.motion && !held) { held = done; P.motion = false; } else if (!held) done(); return; } let was = null; try { was = G.localStorage?.getItem(HERE); } catch (e) {} if (was !== 'on' && was !== 'off') P.setMotion(false); done(); };
  P.setMotion = on => { const G = o.G || globalThis; if (G.ultraSettings) return false; try { G.localStorage?.setItem(HERE, on ? 'on' : 'off'); } catch (e) {} P.refresh(); return P.motion === !!on; };
  P.on = f => { fns.push(f); };
  // the shell hands over the game's languages: a player made with none (createPlayer()) takes them, one made with its own keeps those
  const own = !!o.langs; P.speaks = (langs, first = '') => { if (own || !langs || !langs.length) return P; o = {...o, langs, first: o.first || first}; return P.refresh(); };
  P.refresh = () => { const now = readPlayer(o), turned = now.motion !== seen; seen = now.motion; Object.assign(P, now); if (held && turned) { const f = held; held = null; try { f(); } catch (e) {} } if (held) P.motion = false; for (const f of fns) try { f(P); } catch (e) {} return P; };
  try { (o.G || globalThis).ultraSettings?.on?.(() => P.refresh()); } catch (e) {}
  return P;
}
