// Checked-against: ultra-run.mjs paceOld (judge: 60 frames at a time), ultra_framegov.mjs (its own ceiling on the render scale, for a
// late frame on the console; the lower of the two is drawn). 19 Dec 2026.
// THE SHARPNESS OF A GAME AT A LOCKED RATE. The rate never moves; until now the picture did not either: it started at 0.7 (504 of 720
// lines) and nothing ever raised it. Here it climbs while the game is on time with room to spare, and gives back when frames are late:
//  - judged only in play, after the first 8 s of it: a menu or a load says nothing about a drive;
//  - up one step after a window with under 3 % late and the turns done a whole refresh early, 6 s apart, never while warm;
//  - down one step when over 5 % are late and the game code is not what fills the frame (fewer pixels cannot help code);
//  - the window after a step down is not judged: it still shows the pictures that were queued before it (two steps went where one was enough);
//  - a step that failed is not tried again for a minute, then twice as long each time (10 min at most), so it never sways;
//  - the sharpness that held is the next start (STATE/sharpness.json), so a game is sharp from its first picture, not after 20 s.

export const S = Object.freeze({start: .7, floor: .7, step: .15, settleMs: 8000, upMs: 6000, calmMs: 3000, lateDown: .05, lateUp: .03, codeShare: .7, restMs: 60000, restMax: 600000});
const r2 = x => Math.round(x * 100) / 100;
export const startFrom = v => typeof v === "number" && v >= S.floor && v <= 1 ? r2(v) : S.start;

export function lockedSharpness(start = S.start) {
  let res = startFrom(start), playT = 0, hold = 0, cap = 1, capUntil = 0, rest = 0, held = res, calm = 0;
  return {res: () => res, held: () => held,
    /** w: {playing, late: share of the window, js: ms of game code a frame, frame: ms a frame may take, early: done a refresh early, cool, hot}; -> res */
    judge(t, w) {
      if (!w.playing) { playT = 0; return res; }
      if (!playT) playT = t; if (t - playT < S.settleMs || t < calm) return res;
      const low = () => { res = r2(Math.max(S.floor, res - S.step)); hold = t + S.upMs; held = Math.min(held, res); };
      if (w.late > S.lateDown && res > S.floor && w.js < w.frame * S.codeShare) { rest = Math.min(S.restMax, rest ? rest * 2 : S.restMs); low(); cap = res; capUntil = t + rest; calm = t + S.calmMs; }
      else if (w.hot && res > S.floor && t > hold) low();
      else if (w.late < S.lateUp) { if (t > hold) held = res;   /* (it has held for a step or longer) */
        if (res < 1 && w.early && w.cool && t > hold && (res < cap || t > capUntil)) { res = r2(Math.min(1, res + S.step)); if (t > capUntil) cap = 1; hold = t + S.upMs; } }
      return res; }};
}
