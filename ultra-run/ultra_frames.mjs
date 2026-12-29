// Checked-against: ultra-run.mjs (requestAnimationFrame, standStill, the frame loop), the HTML standard's "run the animation frame callbacks". 28 Dec 2026.
// THE CALLS WAITING FOR THE NEXT PICTURE. cancelAnimationFrame did nothing until 28 Dec 2026, so a game that cancels and asks again had two loops running. Now the number a call was given takes that one call off,
// also while its picture is being drawn (a call that has not had its turn yet does not get it); a number that is spent or unknown does nothing. What is left keeps its order. length: the calls that wait, without the cancelled ones.
const GONE = () => {};
export function frameCalls() { let fns = [], ids = [], spare = null, spareIds = null, now = null, nowIds = null, at = 0, last = 0;
  return {get length() { return fns.length; },
    ask(f) { fns.push(f); ids.push(++last); return last; },
    cancel(id) { id = +id; let i = ids.indexOf(id); if (i >= 0) { fns.splice(i, 1); ids.splice(i, 1); return; } if (now && (i = nowIds.indexOf(id)) >= at) now[i] = GONE; },
    /** every call that waits, in order; what they ask for waits for the next picture. fault: one that throws does not stop the others */
    run(t, fault) { const q = fns, n = ids, was = now, wasIds = nowIds, wasAt = at; fns = spare || []; ids = spareIds || []; spare = spareIds = null; now = q; nowIds = n;
      for (let i = 0; i < q.length; i++) { at = i + 1; try { (0, q[i])(t); } catch (e) { fault(e); } } now = was; nowIds = wasIds; at = wasAt; q.length = n.length = 0; spare = q; spareIds = n; }}; }
