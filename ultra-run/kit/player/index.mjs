// Checked-against: ultra-run/ultra_settings.mjs (DEFAULTS.access {text, colour, motion, subtitles, kid, lang}, the
// ACCESSIBILITY page, window.ultraSettings.get/on), games/_home/home.mjs (kid = ?kid=1, else the R36S), ultra-run.mjs
// (window.ULTRA_ACCOUNT {profile, kid?} for games with an account), PLATFORM.md sec. 2 and 9 (kid lock: no in-game store,
// no ads, no outbound links, no free text, friends only), kit/shell/ultra-shell.mjs (shell.font, Motion row). 13 Dec 2026.
//
// THE PLAYER KIT: one read of who is playing and how they need the game to behave. Every game reads kid mode, language,
// text size, colour vision, motion and subtitles from here; nothing of this is kept in a game's own settings.
//
//   import {createPlayer} from './kit/player/index.mjs';
//   const player = createPlayer({langs: ['en']});      // the languages this game has strings for
//   player.kid            true on a kid profile, or Settings > Accessibility > Kid mode On
//   player.rules          {store, links, chat, freeText, openRooms, ads}: all false in kid mode (PLATFORM.md)
//   player.lang           one of langs (the console's choice, else the first)
//   player.text           1, 1.25 or 1.5: multiply every HUD size by it (shell.font already clamps the floor)
//   player.motion         false: no camera shake, no screen flashes over 3 a second, no hit-pause zoom
//   player.subtitles      true: show the caption line for every voiced or story sound
//   player.colour         'off' | 'red-green' | 'blue-yellow' | 'mono'
//   player.pick(role)     a colour for a game role (good, bad, team1..team4, warn, info, neutral) safe for that vision
//   player.shake(v)       v, or 0 when motion is off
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
  const motion = qa && q.has('motion') ? q.get('motion') !== '0' : a.motion !== false;
  const subtitles = !!a.subtitles || (qa && q.get('subs') === '1');
  return {kid, rules: kid ? {...KID_RULES} : {...OFF_RULES}, lang, text, colour, motion, subtitles, profile: acct.profile || '', device: dev};
}

export function createPlayer(o = {}) {
  const fns = [];
  const P = Object.assign({}, readPlayer(o));
  P.pick = (role, own) => (SAFE[P.colour] && SAFE[P.colour][role]) || own || '#ffffff';
  P.shake = v => P.motion ? v : 0;
  P.on = f => { fns.push(f); };
  P.refresh = () => { Object.assign(P, readPlayer(o)); for (const f of fns) try { f(P); } catch (e) {} return P; };
  try { (o.G || globalThis).ultraSettings?.on?.(() => P.refresh()); } catch (e) {}
  return P;
}
