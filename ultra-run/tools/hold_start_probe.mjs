// Checked-against: ultra-run.mjs holdStart (START held back, a tap on release, a hold of one second goes home) and ultra_pad.mjs
// (button 9 on the full pad). 17 Dec 2026. A --pilot module for ultra_hold_start.test.mjs: it logs what the GAME sees of START,
// the Escape key at the page and the pad's button 9, and whether the home card and the kit shell's menu layer are up, as "probe ..." lines with a time.
export function mount(host) {
  const {document, G, log} = host, t0 = performance.now(), at = () => Math.round(performance.now() - t0);
  for (const type of ["keydown", "keyup"]) document.addEventListener(type, e => { if (e.key === "Escape") log("probe key", type, at()); }, true);   // i18n-ok
  let b9 = false, card = false, menu = false;   /* (menu: the kit shell's menu layer, its pause among them) */
  setInterval(() => { try { const p = G.navigator && G.navigator.getGamepads && G.navigator.getGamepads()[0], on = !!(p && p.buttons[9] && p.buttons[9].pressed); if (on !== b9) { b9 = on; log("probe button9", on ? "down" : "up", at()); } } catch {}
    const c = !!(host.system && host.system.isOpen && host.system.isOpen()); if (c !== card) { card = c; log("probe card", c ? "open" : "closed", at()); }
    const m = document.getElementById && document.getElementById("shell-menu"), sm = !!(m && !m.hidden); if (sm !== menu) { menu = sm; log("probe shellmenu", sm ? "shown" : "hidden", at()); } }, 10).unref();
}
