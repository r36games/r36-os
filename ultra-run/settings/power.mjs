// Checked-against: ultra_settings.mjs (the sections registry, DEFAULTS.power), ultra-run.mjs (CFGDIR, playing(), menuActive()),
// kit/governor powerPlan (origin/pass-power-profile: the factory console visit writes <game>/factory/power.json with battPerMin,
// cpuMHz, gpuMHz, tempMax), the image setup.sh (heat pass: CPU steps 408/600/816 MHz, the boot clock ceiling from device.json
// clock_max_khz, GPU simple_ondemand, memory dmc_ondemand). 15 Dec 2026.
// PER-GAME POWER. Each game runs on one of three plans: Saver, Balanced, Full. The plan sets a ceiling (the governors still
// choose the clock under it) on the processor (cpufreq scaling_max_freq), the graphics (devfreq *gpu* max_freq) and the memory
// (devfreq dmc max_freq). Full is the ceiling the console booted with; Balanced one CPU step and one GPU step below; Saver the
// 600 MHz step, the middle GPU step and one memory step down. In the home menu, a paused game, Settings or a loader the
// console runs on Saver whatever the game's plan.
// Auto (the default) picks from what the game needs, first match wins: ultra-game.json "power": "saver" | "balanced" | "full";
// factory/power.json from the factory's console visit (needed 950 MHz or more, or ran at 70 C or more: Full; needed 650 MHz or
// less and drained 0.4 % a minute or less: Saver); otherwise Balanced. The player changes it in the game's pause Settings >
// Power > This game; it is kept per game (settings.json power.games). ULTRA_SYS is the /sys root (a sim's fake tree).
import {performance, setTimeout, clearTimeout} from '../ultra_realtime.mjs';
import {readFileSync, writeFileSync, readdirSync, existsSync} from 'node:fs';
import path from 'node:path';
import {t} from '../lang/index.mjs'; import {everyOf} from '../ultra_report.mjs';
// (NAMES are getters, read at draw time, so a language change shows at once)
export const PLANS = ['auto', 'saver', 'balanced', 'full'], NAMES = {get saver() { return t('power.saver'); }, get balanced() { return t('power.balanced'); }, get full() { return t('power.full'); }};
const SYS = process.env.ULTRA_SYS || '/sys';
const rd = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const nums = f => rd(f).split(/\s+/).map(Number).filter(n => n > 0).sort((a, b) => a - b);
const wr = (f, v) => { try { writeFileSync(f, String(v)); return true; } catch { return false; } };

// What the game needs, from its own hint or the factory's measured visit.
export function autoPlan(cfgDir, cfg = {}) {
  if (NAMES[cfg.power]) return cfg.power;
  let p = null; try { p = JSON.parse(readFileSync(path.join(cfgDir || '.', 'factory', 'power.json'), 'utf8')); } catch {}
  if (!p) return 'full';   /* (16 Dec: a game lowers its ceiling only when it asks for Saver or Balanced, or its visit measured it) */
  if ((p.cpuMHz || 0) >= 950 || (p.tempMax || 0) >= 70) return 'full';
  if (p.cpuMHz && p.cpuMHz <= 650 && (p.battPerMin == null || p.battPerMin <= 0.4)) return 'saver';
  return 'balanced';
}

// the boot cap from the device folder (setup.sh writes the same at boot); 0 when there is none
const device = () => { try { return JSON.parse(readFileSync(process.env.ULTRA_DEVICE_JSON || '/etc/r36/device.json', 'utf8')); } catch { return {}; } };
export function bootCap(sys = SYS) { return +device().clock_max_khz || 0; }
// the graphics ceiling the same way: device.json gpu_max_mhz (the Ultra: 480), 0 when there is none (setup.sh writes it at boot)
export function gpuCap() { return (+device().gpu_max_mhz || 0) * 1e6; }
// The console's steps, read once: every plan's ceilings for processor, graphics and memory.
export function steps(sys = SYS) {
  const cpuDir = sys + '/devices/system/cpu/cpufreq', pols = (() => { try { return readdirSync(cpuDir).filter(d => d.startsWith('policy')).map(d => cpuDir + '/' + d); } catch { return []; } })();
  const dfDir = sys + '/class/devfreq', dfs = (() => { try { return readdirSync(dfDir); } catch { return []; } })();
  const gpu = dfs.find(d => /gpu/.test(d)), dmc = dfs.find(d => /dmc/.test(d));
  const pick = (list, i) => list.length ? list[Math.max(0, Math.min(list.length - 1, i))] : null;
  const cpuAll = pols.length ? nums(pols[0] + '/scaling_available_frequencies') : [];
  const hw = +rd(pols[0] + '/cpuinfo_max_freq') || cpuAll[cpuAll.length - 1] || 0, cap = bootCap(sys);
  const top = (cap ? cpuAll.filter(f => f <= Math.min(cap, hw || cap)).pop() : 0) || hw || cpuAll[cpuAll.length - 1] || 0;   /* (the BOOT ceiling: hardware max under device.json clock_max_khz; never the current scaling_max_freq, which a menu or a plan may have lowered) */
  const cpu = cpuAll.filter(f => f <= top), below = f => cpu.filter(x => x < f);
  const saverCpu = cpu.filter(f => f <= 600000).pop() || cpu[0];
  const gAll = gpu ? nums(dfDir + '/' + gpu + '/available_frequencies') : [], gc = gpuCap(), g = gc ? gAll.filter(f => f <= gc) : gAll, m = dmc ? nums(dfDir + '/' + dmc + '/available_frequencies') : [];
  return {pols, cpuLow: cpu[0] || cpuAll[0] || 0, gpu: gpu && dfDir + '/' + gpu, dmc: dmc && dfDir + '/' + dmc,
    full: {cpu: top, gpu: pick(g, g.length - 1), dmc: pick(m, m.length - 1)},
    balanced: {cpu: below(top).pop() || top, gpu: pick(g, g.length - 2), dmc: pick(m, m.length - 1)},
    saver: {cpu: saverCpu || top, gpu: pick(g, Math.floor((g.length - 1) / 2)), dmc: pick(m, m.length - 2)},
    idle: {cpu: top, gpu: pick(g, g.length - 1), dmc: pick(m, m.length - 2)}};   /* (16 Dec: the menu took the middle GPU step, 400 MHz on the Ultra, and kept it after every boot; the GPU governor, simple_ondemand in menus, already keeps the clock low, so the ceiling stays at the top) */
}

// Every CPU writer, including input boost and the drift check, must see the same
// ceiling. A hot console uses the fastest step at or below 70% of each policy's
// top. Saver or a lower board limit still wins.
function heatCaps(S) {
  const caps = new Map();
  for (const p of S.pols) {
    const f = nums(p + '/scaling_available_frequencies');
    if (f.length) caps.set(p, f.filter(v => v <= f[f.length - 1] * .7).pop() || f[0]);
  }
  return caps;
}
const cpuTarget = (S, p, cpu) => Math.min(cpu, S.thermal?.get(p) || cpu);
// A lower externally imposed maximum is not plan drift. Never raise it during
// cooling, including on input, on a governor rewrite or on program exit.
function hotTarget(S, p, cpu) {
  const target = cpuTarget(S, p, cpu);
  if (!S.thermal) return target;
  const actual = +rd(p + '/scaling_max_freq');
  return actual > 0 && actual !== S.written?.get(p) ? Math.min(target, actual) : target;
}
function writeCpu(S, p, cpu, log) {
  const target = hotTarget(S, p, cpu);
  if (!target) return;
  // A held stick can have raised the minimum to Full just before the sample.
  if (+rd(p + '/scaling_min_freq') > target) wr(p + '/scaling_min_freq', S.cpuLow || target);
  if (target < cpuTarget(S, p, cpu)) return;
  if (!wr(p + '/scaling_max_freq', target)) log('power', 'CPU ceiling write failed', path.basename(p), target);
  else (S.written ??= new Map()).set(p, target);
}

// A PLAN THE GAME RUNS ON IS A FIXED STEP OF THE GRAPHICS CHIP (28 Dec 2026): Full its top, Balanced one step below, Saver the middle one, and it stays there. Balanced and Saver were a ceiling with simple_ondemand under it, and
// a clock that goes up and down while a game plays is what the owner saw flicker on 17 Dec. Only the menu, a pause and Settings (idle) let it fall. A game without a note is on Full, as before
// HOW OFTEN THE PROCESSOR'S CLOCK MAY CHANGE: every 10 ms at most, as the image's setup.sh asks at start. The kernel keeps that number with its governor and forgets it when another one takes over, so after the first game it was the kernel's own 160 us for the
// rest of the day (read on an R36 Ultra dark at its menu, 29 Dec 2026: 69 changes a second; with the 10 ms back 28, and the console used 60 % of a processor instead of 69). So it is written again wherever schedutil comes back: here, and nowhere else
export const RATE_US = 10000; const rateFiles = S => [...new Set(S.pols.map(p => path.join(path.dirname(p), 'schedutil/rate_limit_us')))].concat(S.pols.map(p => p + '/schedutil/rate_limit_us')).filter(f => rd(f));
function governor(S, want) { for (const p of S.pols) if (rd(p + '/scaling_governor') !== want) wr(p + '/scaling_governor', want); if (want === 'schedutil') for (const f of rateFiles(S)) if (+rd(f) !== RATE_US) wr(f, RATE_US); }
const gpuGov = (plan, settle) => plan !== 'idle' || settle ? 'performance' : 'simple_ondemand';
export function apply(S, plan, log = () => {}, settle = false) {
  const c = S[plan]; if (!c) return false;
  for (const p of S.pols) writeCpu(S, p, c.cpu, log);
  for (const [dir, v] of [[S.gpu, c.gpu]]) if (dir && v) { if (+rd(dir + '/min_freq') > v) wr(dir + '/min_freq', v); wr(dir + '/max_freq', v); }
  // the memory clock never changes while the screen is lit (17 Dec, on a real console, 0.3.4: the menu clips, the tiles and BLACKLINE
  // flickered). Each DDR rate change on the PX30/RK3326 stalls the display scan-out for a moment, a flash or a gray line. the 0.3.4 heat
  // pass put the memory on dmc_ondemand (image setup.sh, 4c7ae07) and the plans wrote a lower memory ceiling in menus, so the rate hopped
  // with every load burst and every plan change. It is held at its top on performance, as the kernel left it up to 0.3.3.
  if (S.dmc) { const top = Math.max(0, ...rd(S.dmc + '/available_frequencies').split(/\s+/).map(Number).filter(Boolean));
    if (top && +rd(S.dmc + '/max_freq') !== top) wr(S.dmc + '/max_freq', top); if (rd(S.dmc + '/governor') !== 'performance') wr(S.dmc + '/governor', 'performance'); }
  // the graphics governor (16 Dec, measured on the R36 Ultra with BLACKLINE: GPU-bound; performance = 11.3 fps, the GPU at 200 MHz = 3.7):
  // a game on Full keeps the GPU at its top; menus and pauses go back to simple_ondemand. The memory is held at its top (below).
  // (17 Dec, on a real console: the faint flicker showed at the switch from a game to the menu and in a game's first seconds, then
  // settled) while settling after a start or a plan switch the GPU stays on performance, so its clock does not ramp mid-frame
  if (S.gpu) { const want = gpuGov(plan, settle); if (rd(S.gpu + '/governor') !== want) wr(S.gpu + '/governor', want); }
  // the processor governor the same way (measured): a game on Full runs performance at its ceiling (1008 MHz on the Ultra); menus and
  // lower plans go back to schedutil
  governor(S, plan === 'full' ? 'performance' : 'schedutil');
  log('power', plan, cpuTarget(S, S.pols[0], c.cpu) / 1000 + ' MHz', c.gpu ? Math.round(c.gpu / 1e6) + ' MHz gpu' : '', c.dmc ? Math.round(c.dmc / 1e6) + ' MHz memory' : '');
  return true;
}

// The runtime side: once a second, the plan that should hold now, written only when it changes. Only on a console (sysfs is
// writable as root there); an off-screen run with no ULTRA_SYS changes nothing.
// true when the CPU ceiling or a governor is not what the plan wrote (another writer, r36-setup at boot)
export function drifted(S, plan, settle = false) { const c = S[plan]; if (!c || !S.pols.length) return false; const g = plan === 'full' ? 'performance' : 'schedutil';
  for (const p of S.pols) {
    if (c.cpu) {
      const actual = +rd(p + '/scaling_max_freq'), target = cpuTarget(S, p, c.cpu);
      if (S.thermal ? actual > target : actual !== target) return true;
    }
    if (rd(p + '/scaling_governor') !== g) return true;
  }
  if (g === 'schedutil' && rateFiles(S).some(f => +rd(f) !== RATE_US)) return true;
  if (S.dmc && rd(S.dmc + '/governor') !== 'performance') return true;   /* (the memory is held at its top: image setup.sh writes dmc_ondemand at boot) */
  return !!S.gpu && rd(S.gpu + '/governor') !== gpuGov(plan, settle); }

export const SETTLE_MS = 8000;   // how long the GPU holds performance after a program starts or the plan switches
export function mountPower(host) {
  const {cfg, game, ARG, log} = host; if (!process.env.ULTRA_SYS && (ARG.offscreen || !existsSync(SYS + '/class/backlight'))) return null;
  const S = steps(); if (!S.pols.length) return null;
  // A game can replace the menu (or vice versa) between five-second samples.
  // Carry a hot CPU through that hand-off until the cool threshold is reached.
  const caps = heatCaps(S), X = host.system?.experience, deg = host.system?.temperature?.();
  const inherited = S.pols.some(p => {
    const max = +rd(p + '/scaling_max_freq');
    return max > 0 && max <= caps.get(p) && max < S.full.cpu;
  });
  if (X?.hot && (deg >= X.hot || (inherited && (deg == null || deg > X.cool)))) S.thermal = caps;
  const auto = autoPlan(host.CFGDIR, cfg), home = !!cfg.home || game === '_home';
  const chosen = () => { const v = host.settings && host.settings.get('power.games.' + game); return NAMES[v] ? v : auto; };
  let now = '', fixes = 0, settling = true, settleUntil = Date.now() + SETTLE_MS;   // (the first seconds of every program, the menu included)   // (at most 10 rewrites after drift, so a sysfs that refuses a value is not written every second)
  const tick = () => { const idle = home || (host.menuActive && host.menuActive()) || (host.settings && host.settings.isOpen()) || (host.system && host.system.paused());
    /* (16 Dec: a game loading or on its own title is a game, not idle: with !playing() here BLACKLINE loaded on Saver clocks, 29 s to its title; only home, Settings, pause and the runtime menu are idle) */
    const p = idle ? 'idle' : chosen(), settle = Date.now() < settleUntil;
    if (p !== now) { if (now) settleUntil = Date.now() + SETTLE_MS; settling = Date.now() < settleUntil; if (apply(S, p, log, settling)) now = p; }
    else if (settle !== settling) { settling = settle; apply(S, now, log, settle); }
    /* (16 Dec, fast boot: the menu no longer waits for r36-setup, which writes schedutil, the boot ceiling and the GPU governor once; if
       anything changed the clocks under the plan that holds, it is written again: the governors and the CPU ceiling are checked each second) */
    else if (now && fixes < 10 && drifted(S, now, settle)) { fixes++; log('power', 'clocks changed under the plan, written again'); apply(S, now, log, settle); }
    // Ordinary drift repair is bounded. Thermal protection is independent.
    // Only repair an observed overshoot, without reapplying unrelated clocks.
    else if (now && fixes >= 10 && S.thermal) for (const policy of S.pols) {
      const target = cpuTarget(S, policy, S[now].cpu);
      if (target && +rd(policy + '/scaling_max_freq') > target) writeCpu(S, policy, target, log);
    }
  };
  function setHot(on) {
    if (on === !!S.thermal) return;
    S.thermal = on ? caps : null;
    // Do not restore a saved clock. The user may have changed plan while hot.
    apply(S, now, log, Date.now() < settleUntil);
    // Say what the console reads back, not what was asked for: a refused write must never look like a cap in the log.
    if (on) for (const p of S.pols) { const want = cpuTarget(S, p, S[now].cpu), reads = +rd(p + '/scaling_max_freq');
      if (reads > 0 && reads <= want) log('heat: cap', path.basename(p), reads); else log('heat: cap refused', path.basename(p), 'want', want, 'reads', reads || 'nothing'); }
    else log('heat: cap off');
  }
  tick(); everyOf(host)('power', tick, 1000);
  // INPUT BOOST: a button or a stick move lifts the processor's floor (scaling_min_freq) to the plan's top step for 300 ms, then
  // back to the lowest step, so a menu answers at once on Saver and the clock drops straight after (heat pass, 15 Dec 2026)
  const low = S.cpuLow; let upTo = 0, boostT = null;
  const boost = () => { const top = (S[now] || S.full).cpu; if (!top || !low) return; if (!upTo) for (const p of S.pols) wr(p + '/scaling_min_freq', hotTarget(S, p, top));
    upTo = performance.now() + 300; clearTimeout(boostT); boostT = setTimeout(() => { upTo = 0; for (const p of S.pols) wr(p + '/scaling_min_freq', low); }, 300); boostT.unref && boostT.unref(); };
  if (host.pad && host.pad.on) host.pad.on((type, code, v) => { if (type === 1 && v) boost(); else if (type === 3 && code < 6 && Math.abs(host.pad.norm(v)) > .5) boost(); });
  const restore = () => { for (const p of S.pols) { wr(p + '/scaling_min_freq', low); writeCpu(S, p, S.full.cpu, log); } if (S.gpu) { wr(S.gpu + '/governor', 'simple_ondemand'); if (S.full.gpu) wr(S.gpu + '/max_freq', S.full.gpu); } governor(S, 'schedutil'); };
  process.on('exit', restore); for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { restore(); process.exit(0); });
  return {plan: () => now, auto, chosen, boost, top: S.full.cpu, setHot, isHot: () => !!S.thermal};
}

// Settings > Power > This game (only in a game, not the home menu).
export function section(k) {
  return {id: 'gamepower', under: 'power',
    row: () => { if (k.isApp()) return null; const g = k.game, A = autoPlan(k.CFGDIR, k.cfg);
      if (!k.S.power.games) k.S.power.games = {};
      return k.choice(t('pw.perf'), () => k.S.power.games[g] || 'auto', v => { k.S.power.games = {...k.S.power.games}; if (v === 'auto') delete k.S.power.games[g]; else k.S.power.games[g] = v; }, PLANS,
        v => v === 'auto' ? t('power.auto', {plan: NAMES[A]}) : NAMES[v]); }};
}
