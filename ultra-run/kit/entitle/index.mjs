// Checked-against: PLATFORM.md sec. 2 (family owns things; kid lock: no in-game store, no outbound links), standard.json
// demo item (the browser demo's "Get the full game" end card, limit level-1 | 10min), kit/player rules, 13 Dec 2026.
//
// THE ENTITLEMENT KIT: one hook for premium games and the online pass (standard item entitlement). The game never sells,
// never shows a price and never links out; it asks this kit whether a part is open and, when it is not, shows the one
// standard card. The console's store answers ownership (window.ultraStore.owns(sku)); until it does, the last answer
// is cached on the device so a paid game keeps working offline.
//
// ultra-game.json:  "premium": {"sku": "redline-full", "free": "level-1"|"10min"}   (absent: the whole game is free)
//                   "onlinePass": "ultra-pass"                                        (absent: online play is free)
//   const ent = createEntitlement({manifest, player});
//   ent.full                 the whole game is open
//   ent.online               online rooms are open (always true for LAN and local play: the pass only gates online)
//   ent.freeLimit            'level-1' | '10min' | null: what the free part is when !ent.full
//   ent.card()               {title, lines}: the standard locked card ("Get the full game" / "Online needs the pass");
//                            in kid mode it says to ask a grown-up and never names a price or a place to buy
//   await ent.refresh()      ask the console again (after the store screen closes)
// QA: ?qa&owned=0|1 forces the answer.

const KEY = 'ultra-ent-';

export function createEntitlement({manifest = {}, player = null, G = globalThis} = {}) {
  const prem = manifest.premium || null, pass = manifest.onlinePass || null;
  let q = null; try { q = new URLSearchParams(G.location?.search || ''); } catch (e) { q = new URLSearchParams(''); }
  const forced = q.has('qa') && q.has('owned') ? q.get('owned') === '1' : null;
  const cached = sku => { try { return localStorage.getItem(KEY + sku) === '1'; } catch (e) { return false; } };
  const remember = (sku, v) => { try { localStorage.setItem(KEY + sku, v ? '1' : '0'); } catch (e) {} };
  const owns = sku => {
    if (!sku) return true;
    if (forced !== null) return forced;
    try { const s = G.ultraStore; if (s && typeof s.owns === 'function') { const v = s.owns(sku); if (typeof v === 'boolean') { remember(sku, v); return v; } } } catch (e) {}
    return cached(sku);
  };
  const E = {};
  const read = () => { E.full = owns(prem && prem.sku); E.online = owns(pass); E.freeLimit = E.full ? null : (prem && prem.free) || 'level-1'; return E; };
  E.refresh = async () => { try { const s = G.ultraStore; if (s && typeof s.check === 'function') await s.check([prem && prem.sku, pass].filter(Boolean)); } catch (e) {} return read(); };
  const tr = (id, v) => G.ultraT ? G.ultraT(id, v) : globalThis.ultraT ? globalThis.ultraT(id, v) : id;   // (lang/<language>.mjs through kit/shell/strings.mjs)
  E.card = (what = 'full') => {
    const kid = !!(player && player.kid);
    if (what === 'online') return {title: tr('ui.ent.online'), lines: kid ? [tr('ui.ent.onlineOff'), tr('ui.ent.askGrownUp')] : [tr('ui.ent.needPass'), tr('ui.ent.openStore')]};
    return {title: tr('ui.ent.full'), lines: kid ? [tr('ui.ent.freeEnd'), tr('ui.ent.askFull')] : [tr('ui.ent.freeEnd'), tr('ui.ent.getFull')]};
  };
  return read();
}
