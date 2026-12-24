// Checked-against: ultra-run.mjs (host.pad.feed is where a real press enters, after the device's own code swap), ultra_pad.mjs,
// kit/controls/index.mjs (window.ultraControls and probe()), feel-bible.md section 6 (a response within 2 frames at 30), 14 Dec 2026.
// THE CONTROLS PILOT: ultra-run <game> --offscreen --pilot=kit/controls/pilot.mjs --pilotout=FILE. Run by tools/controls-check.
// It plays the raw pad (button codes, stick steps as the device sends them) and reads only the game's probe(); it never
// moves the player. Every press is timed in game frames from the first frame that could see it to the first that shows it.
import {writeFileSync} from 'node:fs';
const CODE = {A: 0x131, B: 0x130, X: 0x133, Y: 0x134, L1: 0x136, R1: 0x137, L2: 0x138, R2: 0x139, SELECT: 0x13a, START: 0x13b, DUP: 0x220, DDOWN: 0x221, DLEFT: 0x222, DRIGHT: 0x223};

export function mount(host) {
  const {G, ARG} = host, out = {type: null, roles: {}, notes: []}, steps = ARG.size === '640x480' ? 9 : 1800;
  const feed = (c, v) => host.pad.feed(c >= 0x100 ? 1 : 3, c, v), REACH = .78;   // (this unit's sticks stop at 66 to 99 % of the range)
  const tilt = (s, x, y) => { const q = v => Math.round(Math.round(v * REACH * steps) * 1800 / steps); feed(s === 'L' ? 0 : 3, q(x)); feed(s === 'L' ? 1 : 4, q(y)); };
  const btn = (b, v) => feed(CODE[b], v ? 1 : 0);
  let C = null, n = 0, p = {}, waiters = []; const num = v => typeof v === 'number' && isFinite(v) ? v : 0;
  // the state is read as each frame begins: it shows what the frame before did
  const hook = () => { C = G.ultraControls; out.type = C.type; const f = C.frame; C.frame = (dt, ...a) => { n++; try { p = C.probe ? C.probe() || {} : {}; } catch (e) { out.notes.push('probe: ' + e.message); } p.dt = dt; const w = waiters; waiters = []; for (const g of w) g(); return f(dt, ...a); }; };
  const next = () => new Promise(r => waiters.push(r)), frames = async k => { for (let i = 0; i < k; i++) await next(); }, secs = async s => { let t = 0; while (t < s) { await next(); t += p.dt || 0; } };
  const rest = async () => { for (const b in CODE) btn(b, 0); tilt('L', 0, 0); tilt('R', 0, 0); await secs(.7); };
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  async function role(r) { const res = {}; for (const b of C.buttons(r)) { if (!CODE[b]) continue; await rest(); const was = num((p.roles || {})[r]), hold = (C.holds && C.holds[r]) || .15; let got = 0, changed = false;
      btn(b, 1); const at = n; let t = 0; while (t < Math.max(1.2, hold + .8)) { await next(); t += p.dt; if (num((p.roles || {})[r]) !== was) { got = n - at - 1; changed = true; break; } if (t > hold) btn(b, 0); } btn(b, 0); res[b] = changed ? got : null; } return res; }
  async function run() {
    const t0 = Date.now(); while (!(G.ultraControls && (host.playing() || (G.ultraControls.intro && G.ultraControls.intro.shown)))) { if (Date.now() - t0 > 90000) throw new Error('never reached play with kit/controls on'); await new Promise(r => setTimeout(r, 200)); }
    // the opening picture: up by itself when play starts, on screen about 4 s, and the game still under it
    { const I = G.ultraControls.intro, a = Date.now(); while (I && !I.shown && Date.now() - a < 5000) await new Promise(r => setTimeout(r, 50)); const p0 = G.ultraControls.probe ? JSON.stringify(G.ultraControls.probe().roles) : ''; out.card = {shown: !!(I && I.shown), rows: I && I.rows ? I.rows.map(r => [r.b.join('+'), r.text]) : null}; if (I && I.up) { await new Promise(r => setTimeout(r, 900)); if (ARG.cardshot && host.savePng) try { host.savePng(ARG.cardshot); out.card.picture = ARG.cardshot; } catch (e) { out.notes.push('card picture: ' + e.message); } if (ARG.cardpress) { btn(ARG.cardpress, 1); await new Promise(r => setTimeout(r, 120)); btn(ARG.cardpress, 0); out.card.pressed = ARG.cardpress; } else await new Promise(r => setTimeout(r, 1600)); } out.card.still = !G.ultraControls.probe || JSON.stringify(G.ultraControls.probe().roles) === p0; while (I && I.up && Date.now() - a < 12000) await new Promise(r => setTimeout(r, 50)); out.card.seconds = I ? I.seconds : 0; }
    while (!host.playing()) { if (Date.now() - t0 > 120000) throw new Error('play never started after the controls picture'); await new Promise(r => setTimeout(r, 50)); }
    hook();
    // the press that skipped the picture must not also do its usual job: START has not paused, play runs on
    if (ARG.cardpress) { const a = n, t1 = Date.now(); while (Date.now() - t1 < 1500 && n - a < 20) await new Promise(r => setTimeout(r, 50)); out.card.playsOn = n - a >= 20; out.card.closedBy = G.ultraControls.intro.closedBy; if (!out.card.playsOn) throw new Error(ARG.cardpress + ' pressed to skip the controls picture stopped play (it opened Pause?)'); }
    await secs(1); out.hasProbe = !!C.probe; if (!C.probe) throw new Error('the game gives no probe(): nothing can be measured');
    // learn the reach the way a hand does: one full circle on each stick
    for (const s of ['L', 'R']) for (let a = 0; a <= 16; a++) { tilt(s, Math.cos(a * Math.PI / 8), Math.sin(a * Math.PI / 8)); await frames(4); } await rest();
    // 1. at rest, off centre by 5 % as a worn stick sits: nothing may move
    if (p.yaw !== undefined) { const BRK = C.roles && C.roles.brake && C.roles.brake[0]; if (BRK && CODE[BRK] !== undefined && num(p.speed) > .3) { btn(BRK, 1); let w = 0; while (num(p.speed) > .3 && w < 4) { await next(); w += p.dt || 0; } btn(BRK, 0); await secs(.3); }   /* a vehicle still rolling from the reach circle is parked first: the test is the sticks, not the hill */
      tilt('L', .05, .05); tilt('R', .05, -.05); await secs(.3); const v0 = num(p.speed); let y = p.yaw, rs = num(p.resets), drift = 0, t = 0; while (t < 3) { await next(); t += p.dt || 1 / 60; const r2 = num(p.resets); if (r2 === rs) drift += Math.abs(wrap(p.yaw - y)); else out.restResets = (out.restResets || 0) + 1; rs = r2; y = p.yaw; }   /* 18 Dec: a reset the game declares (r36state resets) is a placement, not drift */
      out.restDrift = +drift.toFixed(4); out.restSpeed = [+v0.toFixed(2), +num(p.speed).toFixed(2)]; await rest(); }
    // 2. the smallest tilt that does something, and full tilt on both sticks
    const small = async (s, read) => { for (let k = 4; k <= 60; k += 2) { tilt(s, 0, 0); tilt(s, k / 100, 0); await frames(3); if (Math.abs(read()) > 1e-4) return k; } return null; };
    out.smallestTilt = {L: await small('L', () => C.move.x), R: await small('R', () => C.view.x)}; await rest();
    tilt('L', 0, -1); await frames(4); out.fullMove = +C.move.mag.toFixed(3); if (p.top) { let top = 0; for (let t = 0; t < (C.type === 'drive' || C.type === 'flight' ? 0 : 2.5); t += p.dt) { await next(); top = Math.max(top, num(p.speed)); } if (top) out.topSpeed = +(top / p.top).toFixed(3); } await rest();
    // 3. every role, on every button it has
    for (const r of Object.keys(C.roles)) if (!C.roles[r].includes('LS')) out.roles[r] = await role(r);
    if (C.cardRows().some(r => r.b[0] === 'DPAD')) { out.roles.dpad = {}; let any = null; for (const b of ['DRIGHT', 'DLEFT', 'DUP', 'DDOWN']) { await rest(); const was = num((p.roles || {}).dpad); btn(b, 1); const at = n; let t = 0; while (t < 1) { await next(); t += p.dt; if (num((p.roles || {}).dpad) !== was) { any = Math.min(any || 99, n - at - 1); break; } if (t > .15) btn(b, 0); } btn(b, 0); } out.roles.dpad['D-PAD'] = any; }
    await rest();
    // 4. turning: rates at three tilts, and the delay from tilt to the view moving
    if (p.yaw !== undefined && C.type !== 'drive' && C.type !== 'pinball') { out.turn = {}; for (const k of [.3, .6, 1]) { tilt('R', k, 0); const a = n, y0 = p.yaw; let first = 0, sum = 0, last = y0, t = 0; while (t < 1) { await next(); t += p.dt; sum += Math.abs(wrap(p.yaw - last)); last = p.yaw; if (!first && Math.abs(wrap(p.yaw - y0)) > 1e-5) first = n - a - 1; } out.turn[k] = {degPerSec: +(sum * 57.2958 / t).toFixed(0), frames: first || null}; tilt('R', 0, 0); await secs(.4); } }
    // 5. the core task, played like a person: it sees things 0.18 s late and its thumb is not steady
    if (p.target) { const LA = p.aimWith === 'L', S = LA ? 'L' : 'R', up = LA ? 1 : -1;   // (a flying game aims with the left stick: pulling back lifts the nose)
      const hits0 = num(p.hits), seen = []; let t = 0, sx = 0, sy = 0, hit = null; while (t < 14) { await next(); t += p.dt; seen.push([t, p.target]); while (seen.length > 1 && seen[1][0] <= t - .18) seen.shift(); const g = seen[0][1];
        if (!g) { tilt(S, .5, 0); btn('R1', 0); } else { const want = a => Math.sign(a) * Math.min(1, Math.max(.2, Math.pow(Math.abs(a) * 3.2, .62))), jit = () => (Math.random() - .5) * .06, near = Math.hypot(g.yaw, g.pitch); btn('L1', !p.noAim && near < .35);   /* (noAim: true in probe(): a game whose L1 is another weapon is tested with R1 alone) */
           sx += ((Math.abs(g.yaw) < .012 ? 0 : want(wrap(g.yaw))) - sx) * .35; sy += ((Math.abs(g.pitch) < .012 ? 0   : up * want(g.pitch)) - sy) * .35; tilt(S, sx + jit(), sy + jit()); btn('R1', near < .05 && Math.floor(t * 6) % 2); }
        if (num(p.hits) > hits0) { hit = +t.toFixed(2); break; } } out.task = {what: 'turn to the nearest target and hit it', seconds: hit, ok: hit !== null}; await rest(); }
    // the task starts on the road: the probes before it (stick circle, full tilts, turn rates) may leave the vehicle off it, so up to 8 s
    // of driving back is not counted (the 30 s clock and every share start on the road).
    if (p.lane) { const GAS = ((C.roles && C.roles.gas) || ['R1'])[0]; /* the layout's own gas (drive: A; R1 there is the handbrake) */ const seen = []; let t = 0, sx = 0, inside = 0, worst = 0, v = 0; btn(GAS, 1); let back = 0, clk = 0; while (t < 30) { await next(); t += p.dt; clk += p.dt; seen.push([clk, p.lane]); while (seen.length > 1 && seen[1][0] <= clk - .18) seen.shift(); const g = seen[0][1], aim = -(g.off / Math.max(1, g.half)) * .9 - g.heading * 1.8; sx += (Math.max(-1, Math.min(1, aim + (g.curve || 0))) - sx) * .3; tilt('L', sx + (Math.random() - .5) * .05, 0); btn(GAS, !(g.slow)); const o = Math.abs(p.lane.off) / p.lane.half; worst = Math.max(worst, o); if (o < 1) inside += p.dt; v += num(p.speed) * p.dt; if (back < 1 && o >= 1 && (back -= p.dt) > -8) { t = 0; inside = 0; worst = 0; v = 0; } else back = 1; }
      out.task = {what: 'drive and stay on the road for 30 s', onRoad: +(inside / t).toFixed(3), worst: +worst.toFixed(2), meanSpeed: +(v / t).toFixed(1), moved: v / t > 1, ok: inside / t > .9 && v / t > 1}; await rest(); }
  }
  const done = e => { if (e) out.error = String(e.message || e); writeFileSync(ARG.pilotout || 'controls-pilot.json', JSON.stringify(out, null, 1)); host.log('pilot done', JSON.stringify(out)); host.quit(0); };
  run().then(() => done(), done);
  setTimeout(() => done(new Error('ran out of time')), +(ARG.pilotcap || 240) * 1000).unref();
}
