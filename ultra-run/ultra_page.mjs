// Checked-against: ultra-run.mjs (the kept getElementById, scanLayers), vendor/linkedom.cjs (the page library: every element that joins
// the page goes through insertBefore, every attribute through setAttribute, setAttributeNode or removeAttribute). 19 Dec 2026.
// WHAT IS NOT ON THE PAGE IS NOT LOOKED FOR AGAIN. The runtime asks for elements a game may never make (#shell-menu, #controls-card)
// about 60 times a second, and each miss walked the whole page; the list of HUD layers was found by a walk every 0.4 s. Both hold
// until the page has changed in a way that could matter: an element joined it, or an id or a layer mark was written.

/** version() goes up when an element joins a page or an attribute in `names` is written; text and style changes do not count. */
export function pageVersion(document, names = ["id", "data-ultra-layer", "data-ultra-top"]) {
  let v = 1; const watch = new Set(names), owner = (o, k) => { while (o && !Object.hasOwn(o, k)) o = Object.getPrototypeOf(o); return o; };
  const el = document.createElement("div"), wrap = (from, k, when) => { const p = owner(from, k); if (!p) return; const f = p[k]; p[k] = function (...a) { if (when(a)) v++; return f.apply(this, a); }; };
  wrap(el, "insertBefore", a => !!a[0] && (a[0].nodeType === 1 || a[0].nodeType === 11));
  wrap(el, "setAttribute", a => watch.has(a[0])); wrap(el, "removeAttribute", a => watch.has(a[0])); wrap(el, "setAttributeNode", a => !!a[0] && watch.has(a[0].name));
  return () => v;
}

/** getElementById with its answers kept: a found element while it is still on the page under that id, a miss until the page changes. */
export function idFinder(document, version) {
  const found = new Map(), missing = new Map(), find = document.getElementById.bind(document);
  return id => { id = String(id); let e = found.get(id); if (e && e.isConnected && e.id === id) return e;
    const v = version(); if (missing.get(id) === v) return null;
    e = find(id); if (e) { found.set(id, e); missing.delete(id); } else { found.delete(id); missing.set(id, v); } return e; };
}
