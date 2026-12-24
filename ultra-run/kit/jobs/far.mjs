// Checked-against: index.mjs beside it (the game's side). 20 Dec 2026. The worker's side of kit/jobs: sleeps until there is work, does a share at a time, and takes what this picture needs before what may be late.
import {LAYOUT, viewsOf, takeOne} from './index.mjs';
onmessage = async e => { try { const {ctl, mem, shape, module} = e.data, V = viewsOf(ctl, mem, shape), {C} = V, fns = Object.values((await import(module)).jobs), {SLOTS, HEAD, SLOT} = LAYOUT; postMessage('ready');
  for (;;) { const seen = Atomics.load(C, 0); let did = false;
    for (let late = 0; late < 2 && !did; late++) for (let s = 0; s < SLOTS && !did; s++) if (C[HEAD + s * SLOT + 5] === late) try { did = takeOne(V, fns, s); } catch { did = true; }   // (a job that failed is marked in its slot: the game hears it from finish or done)
    if (!did) Atomics.wait(C, 0, seen); } } catch (x) { postMessage({error: String(x && x.stack || x)}); } };
