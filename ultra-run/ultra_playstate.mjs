// Checked-against: kit/controls card.mjs (the opening controls picture is the layer #controls-card, shown from the first frame of play),
// ultra-run.mjs (playing(): the settings' "playing" element; --keys start when it is true; keyFilters), ultra_pad.mjs (button 16 is
// free), 14 Dec 2026: the picture took a test script's first press, so a speed run measured the Pause menu; and in a game that
// listens for START itself the press that skipped the picture would also have opened Pause.
// PLAY STATE: 'menu', 'picture' (the opening controls picture is up) or 'play'.
// - While the picture is up no key reaches the game. A button closes it through the pad; a key on its own (a test, a keyboard) closes it too.
//   The release of a key that was pressed before the picture still goes through, so nothing is left held.
// - THE SMALL PICTURE FOR SMALL HANDS TAKES NOTHING (26 Dec 2026): in a kids game, and in any game while Easy is on, it lies in a corner and the game runs on under it (card.mjs start({small})). Every key was taken there
//   too, so START did not pause for those seconds. Now keys go through, and host.pictureUp, "a picture that takes the presses", is false for it: the pause menu that START opens has the stick. Small is what the kit calls
//   small AND what covers no more than a third of the screen: a whole-screen picture holds the game whatever it is called. "picture" in the log and "playing" stay as they were, for both.
//   And when the game's menu opens (START), the small picture goes for good: it says nothing there and lay over it. Only a menu that opens AFTER the picture: at the first frames of play the title may still be going.
// - "playing" is true only in play, so a run's --keys, its frame timing and "in play" pictures all start once the picture has gone.
// - Tests read it three ways: the log line "play-state <state>" at each change, window.ultraPlayState(), and "playStates" in the report.
import {performance, setInterval} from './ultra_realtime.mjs';
/** Pure: which key events are taken while the picture is up. f(type, key, up) -> true when the game must not see it. */
export function pictureKeys() { const took = new Set(); return (type, key, up) => { if (type === 'keydown') { if (!up) { took.delete(key); return false; } took.add(key); return true; } if (type === 'keyup' && took.has(key)) { took.delete(key); return true; } return false; }; }

export function mountPlayState(host, rawPlaying) {
  const {document, keyFilters, log, G} = host, keys = pictureKeys(), t0 = performance.now(), seen = []; let card = null, state = '', since = 0;
  const picture = () => { if (!card || !card.isConnected) card = document.getElementById('controls-card'); return !!card && !card.hidden; };
  const small = () => { const I = G && G.ultraControls && G.ultraControls.intro; return !!(I && I.small === true && card && card.width * card.height * 3 <= host.screen.w * host.screen.h); }, holds = () => picture() && !small();
  const system = () => !!(host.settings && host.settings.isOpen()) || !!(host.system && host.system.isOpen()) || !!(host.keyboardOpen && host.keyboardOpen());
  // only for games on the shared controls: a game with its own buttons (ownCard) closes its picture from its own keys
  if (host.fullPad) keyFilters.push(e => { const up = holds() && !system(), took = keys(e.type, e.key, up); if (took && e.type === 'keydown' && !e.repeat) host.padNudge = performance.now() + 120; return took; });
  // (play must have lasted 0.3 s before it counts: the picture goes up a frame or two after the game says it is playing)
  const playing = () => { const on = rawPlaying() && !picture(), t = performance.now(); if (!on) { since = 0; return false; } if (!since) since = t; return !host.cfg.layout || t - since > 300; };
  const now = () => picture() ? 'picture' : rawPlaying() ? 'play' : 'menu';
  let clear = false; const leave = () => { if (!picture() || !small()) { clear = false; return; } const menu = !!host.screenUp && host.screenUp() === 'menu'; if (!menu) clear = true; else if (clear) card.hidden = true; };
  const tell = () => { leave(); const s = now(); if (s === state) return; state = s; seen.push([+((performance.now() - t0) / 1000).toFixed(2), s]); log('play-state', s); };
  setInterval(tell, 50).unref(); G.ultraPlayState = now; host.playState = now; host.pictureUp = holds;
  return {playing, states: () => seen};
}
