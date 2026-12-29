// Checked-against: our notes section 4.3 (28 plans, each with an easy way of its own: Free Flight, Sunday drive, Shoot around, ...), the plans of
// clover-quay, sunny-rally, last-fare, duskwing, lantern-league and transbrake (what each asks of it), kit/shell/ultra-shell.mjs (createSave: save.from says
// whether a save was there; the title's rows), our notes "Kids mode is one switch. It only hides" (so nothing here asks about it). 25 Dec 2026.
//
// THE EASY WAY, one for every game. The game's own test pilot (the coach or bot its tests already play it with) steers to the goal, the player's stick bends it,
// a tap counts where the game wants a hold, and ONE flag tells the game to leave out losing, the clock and dead ends.
//
//   import {createEasy} from './shell/easy.mjs';
//   const easy = createEasy({id: 'my-game', saves: ['my-game-save']});     // with the shared shell: createShell({easy: {...}}) makes it, as shell.easy, with its row on the title
//   easy.on                      THE flag. True: nobody loses, no clock runs out, no dead end. The game reads it wherever it would end a run or lock a way
//   easy.help                    0 to 1, the one number: 1, the pilot alone; 0.5, a full push of his stick is half as strong as the pilot; 0, as strong as the pilot
//   easy.steer(mine, pilot, dt)  what the game should obey this step. mine and pilot: {name: number (a stick or pedal) or true/false (a button)}. pilot may be a
//                                function: it is only asked while Easy is on. Hands off, the answer is the pilot's own, so the game plays as its tests prove it does
//   easy.hold(name, down, dt, secs)   true while the game should take the button as held. Off: just `down`. On: a tap holds it for secs; with no secs until easy.let(name)
//   easy.let(name)               the hold has done its job (the light went green, the shot left the hand)
//   easy.press(name, down, wants, dt, {timed})   true on ONE step for each press, for a game that acts on a new press (a menu, a dress, a goal square, a leap). Off: his own new presses, nothing else.
//                                On: his too, also while the button stays down from before; and when the pilot wants the button and he has not pressed for the wait, one press is made for him, then the wait begins
//                                again. wants: does the pilot want it now (true/false, or a function). timed: true, for a thing with its own moment (a leap over a gap, a ring, a beat): his press waits for that moment
//                                instead of being a miss, and a child who presses nothing is played for at the next one. Use steer() for a button that is held, press() for one that is struck
//   easy.set(on), easy.toggle(), easy.onChange(f), easy.refresh() (the player's own default may have changed)
//   easy.row(t)                  the one row for a title the game draws itself: {label: 'Easy', right: 'On' | 'Off', turn, act}
//   pilotOf(player)              a game on the kit's base has its test player already, in tools/rules.mjs: player(look, hand, seconds). pilotOf turns it into a pilot for steer():
//                                const pilot = pilotOf(player); easy.steer(mine, () => pilot(spec.look(g), g.time), dt) -> {x, y, rx, ry, <role>: true ...} (x right, y up, as its hand has them)
//
// On for a new save, off for an old one: an old player keeps the game they know. That is settled at the first start and kept; after it only the player changes it.
// It is kept under a key of its own (<id>-easy), never inside the game's save: the save, its versions and its copies are not touched.
// It asks nothing about who plays or on what. It is a choice on the title, the same on every screen.

const clamp = v => v < -1 ? -1 : v > 1 ? 1 : v;
const WORD = {en: {easy: 'Easy', on: 'On', off: 'Off'}, es: {easy: 'Fácil', on: 'Sí', off: 'No'}};   // i18n-ok (the shell has them in strings.mjs; these are for a title a game draws itself)

/** is there a save already? Any of the game's own keys counts, and the copy the shell keeps beside each */
export function hasSave(keys, G = globalThis) { try { const L = G.localStorage; return (keys || []).some(k => k && (L.getItem(k) != null || L.getItem(k + '-bak') != null)); } catch (e) { return false; } }

/** the kit's own test player (kit/rules/nodraw.mjs: player(look, hand, seconds); hand has stick, right, hold, tap) as a pilot. One object, used again at every call */
export function pilotOf(player) { const p = {x: 0, y: 0, rx: 0, ry: 0}, hand = {stick(x, y = 0) { const l = Math.max(1, Math.hypot(x, y)); p.x = x / l; p.y = y / l; }, right(x, y = 0) { p.rx = x; p.ry = y; }, hold(r) { p[r] = true; }, tap(r) { p[r] = true; }};
  return (look, seconds = 0) => { for (const k in p) if (p[k] === true) p[k] = false; p.x = p.y = p.rx = p.ry = 0; player(look, hand, seconds); return p; }; }

// WHO DECIDES, in this order (25 Dec 2026): the row of this game once it has been turned; else what the player chose once for every game (who: 'on' or 'off', from the player's page in Settings);
// else each game by itself: on for a new save, off for an old one (and on in a game made for small children: the shell says so through fresh).
// Kept as 'on' or 'off' when the first start settled it, as 'set-on' or 'set-off' when the row was turned.
export function createEasy({id = 'game', who = null, help = 0.5, patience = 6, cap = 12, saves = null, fresh = null, store = null, G = globalThis} = {}) {
  if (!(help >= 0 && help <= 1)) throw new RangeError('easy: help is one number from 0 to 1');
  const key = id + '-easy', fns = [], holds = Object.create(null), want = Object.create(null), hits = Object.create(null), out = {};
  const S = store || {get() { try { return G.localStorage.getItem(key); } catch (e) { return null; } }, set(v) { try { G.localStorage.setItem(key, v); } catch (e) {} }};
  let forced = null, now = S.get();
  // the first start settles it, and it is written down at once: the save the game writes a minute later must not turn Easy off at the next start
  if (!/^(set-)?(on|off)$/.test(now || '')) { now = (typeof fresh === 'function' ? fresh() : fresh != null ? fresh : !hasSave(saves || [id + '-save'], G)) ? 'on' : 'off'; S.set(now); }
  try { const q = new URLSearchParams((G.location && G.location.search) || ''); if (q.has('qa') && q.has('easy')) forced = q.get('easy') !== '0'; } catch (e) {}   // (tests: ?qa&easy=0)
  const player = () => { try { const w = typeof who === 'function' ? who() : who; return w === 'on' || w === 'off' ? w : ''; } catch (e) { return ''; } };
  const read = () => forced !== null ? forced : now.startsWith('set-') ? now === 'set-on' : (player() || now) === 'on';
  const tell = on => { for (const k in holds) delete holds[k]; for (const k in want) delete want[k]; for (const k in hits) hits[k].kept = false, hits[k].idle = 0; for (const f of fns) try { f(on, E); } catch (e) {} };
  const E = {
    id,
    get on() { return read(); },
    get help() { return read() ? help : 0; },
    /** the player's own choice, kept */
    set(on) { const was = read(); forced = null; now = on ? 'set-on' : 'set-off'; S.set(now); last = !!on; if (was !== last) tell(last); return last; },
    /** the player's own default may have changed (the shell calls it): a game whose row was turned keeps its own */
    refresh() { const on = read(); if (on !== last) { last = on; tell(on); } return on; },
    toggle() { return E.set(!read()); },
    onChange(f) { fns.push(f); return E; },
    /** THE MIX. Off: his own input, untouched, and the pilot is not asked. On: the pilot's, bent by his. A stick adds (1 - help) of itself, never past full.
        A button the pilot goes on asking for is pressed for him after patience x (1 - help) seconds, whether or not he pressed, so the game never waits on him for good:
        the pilot must keep asking until the thing is done. The answer is one object, used again at every call: read it, do not keep it. */
    steer(mine, pilot, dt = 1 / 30) {
      if (!read()) return mine;
      const p = (typeof pilot === 'function' ? pilot() : pilot) || {}, bend = 1 - help, wait = patience * bend;
      for (const k in out) delete out[k];
      for (const k in mine) out[k] = mine[k];
      for (const k in want) if (p[k] !== true) want[k] = 0;   // (a pilot that stopped asking, or that leaves a button out when it does not want it: the wait begins again)
      for (const k in p) { const a = p[k], b = mine ? mine[k] : undefined;
        if (typeof a === 'number') out[k] = clamp(a + bend * (typeof b === 'number' ? b : 0));
        else if (typeof a === 'boolean') { if (a) want[k] = (want[k] || 0) + dt; out[k] = !!b || (a && want[k] >= wait); }
        else if (b === undefined) out[k] = a; }
      return out;
    },
    /** A TAP COUNTS AS A HOLD. Call it every step for a button the game wants held. */
    hold(name, down, dt = 1 / 30, secs) {
      if (!read()) return !!down;
      const h = holds[name] || (holds[name] = {on: false, left: 0, age: 0, was: false});
      if (down && !h.was) { h.on = true; h.left = secs > 0 ? secs : Infinity; h.age = 0; }
      h.was = !!down;
      if (h.on) { h.age += dt; if (!down) { h.left -= dt; if (h.left < -1e-9 || h.age >= cap) h.on = false; } }   // (cap: a hold nobody ends is let go by itself, so a tap can never jam a button down)
      return h.on || !!down;
    },
    /** ONE STEP FOR ONE PRESS. Call it every step for a button that is struck, not held. */
    press(name, down, wants = false, dt = 1 / 30, {timed = false} = {}) {
      const h = hits[name] || (hits[name] = {was: false, kept: false, idle: 0}), fresh = !!down && !h.was; h.was = !!down;
      if (!read()) { h.kept = false; h.idle = 0; return fresh; }
      const w = !!(typeof wants === 'function' ? wants() : wants);
      h.idle = timed || w ? h.idle + dt : 0;   // (struck at any time: the wait is how long the pilot has asked. With a moment of its own the pilot asks for a blink, so the wait is how long nothing was pressed)
      if (fresh) { h.idle = 0; if (timed) h.kept = true; }
      if (timed ? !(w && (h.kept || h.idle >= patience * (1 - help))) : !(fresh || w && h.idle >= patience * (1 - help))) return false;
      h.kept = false; h.idle = 0; return true;
    },
    let(name) { const h = holds[name]; if (h) h.on = false; return E; },
    /** for a title the game draws itself. t: the game's own words function, or a language ('es') */
    row(t) { const own = WORD[typeof t === 'string' ? t.slice(0, 2) : 'en'] || WORD.en, say = k => { let v = null; if (typeof t === 'function') try { v = t(k); } catch (e) {} return v && v !== k ? v : own[k]; };
      return {easy: true, label: say('easy'), right: say(read() ? 'on' : 'off'), choices: true, turn: () => E.toggle(), act: () => E.toggle()}; },
  };
  let last = read();
  return E;
}
