// Checked-against: replay-screen.mjs (watches, keeps nothing) and the site's own clip button (a page's screen, with its bars). 25 Dec 2026.
// A FILM OF A REPLAY, on a computer or a phone: the game's own picture and its own sound are recorded while the replay plays, and the file is handed over (the phone's share sheet, else a download).
// The browser makes it (MediaRecorder), in the time the replay takes. A console makes its films with the system (window.ultraFilm), because it can take longer than the replay lasts and must not lose a picture.
//   const F = createFilm({canvas: () => renderer.domElement, sound: () => ({ctx, node})});   F.can   F.start() -> true or false   await F.stop(name) -> {file, how: 'shared' | 'saved'} or null   F.drop()
const KINDS = ['video/mp4;codecs="avc1.640028,mp4a.40.2"', 'video/mp4;codecs="avc1.4d0028,mp4a.40.2"', 'video/mp4', 'video/webm;codecs="vp9,opus"', 'video/webm;codecs="vp8,opus"', 'video/webm'];
export const fileName = s => (String(s || 'Replay').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Replay').slice(0, 80);
export function createFilm({canvas, sound = () => null, win = globalThis.window, fps = 60, bits = 0} = {}) {
  const R = win && win.MediaRecorder, kind = () => R ? KINDS.find(k => { try { return R.isTypeSupported(k); } catch (e) { return false; } }) : '';
  let rec = null, parts = [], tap = null, stream = null; const loose = () => { try { tap && tap.node.disconnect(tap.to); } catch (e) {} tap = null; try { stream && stream.getTracks().forEach(t => t.stop()); } catch (e) {} stream = null; rec = null; };
  const F = {
    /** can this device make one? never in the app that shows our pages in a window of its own without a way to keep a file (window.r36keep says it has one) */
    get can() { const c = canvas && canvas(); return !!(win && !win.ULTRA && kind() && c && c.captureStream && (!/R36Games\//.test(win.navigator.userAgent) || win.r36keep)); }, get on() { return !!rec; },
    start() { if (rec || !F.can) return false; parts = [];
      try { stream = canvas().captureStream(fps); const s = sound(); if (s && s.ctx && s.node && s.ctx.createMediaStreamDestination) { const to = s.ctx.createMediaStreamDestination(); s.node.connect(to); tap = {node: s.node, to}; for (const t of to.stream.getAudioTracks()) stream.addTrack(t); }
        rec = new R(stream, {mimeType: kind(), videoBitsPerSecond: bits || (win.matchMedia?.("(pointer: coarse)").matches ? 5e6 : 8e6),   // (a phone: a minute is 40 MB)
           audioBitsPerSecond: 192e3}); rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); }; rec.start(1000); return true; } catch (e) { F.why = String(e && e.message || e); loose(); return false; } },
    /** the film so far, as a file */
    async end(name) { const r = rec; if (!r) return null; await new Promise(ok => { r.onstop = ok; r.onerror = ok; try { r.state === 'inactive' ? ok() : r.stop(); } catch (e) { ok(); } setTimeout(ok, 4000); }); const type = (r.mimeType || kind()).split(';')[0]; loose(); const b = new Blob(parts, {type}); parts = []; return b.size ? new win.File([b], fileName(name) + (type.includes('mp4') ? '.mp4' : '.webm'), {type}) : null; },
    /** into the player's hands. A share sheet needs a press of its own on some phones: then it is a download */
    async give(file) { if (!file) return ''; const n = win.navigator, touch = win.matchMedia && win.matchMedia('(pointer: coarse)').matches; if (win.r36keep) { await win.r36keep(file); return 'saved'; }
      if (touch && n.canShare && n.canShare({files: [file]})) try { await n.share({files: [file], title: file.name.replace(/\.\w+$/, '')}); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'shared'; }
      const a = win.document.createElement('a'), u = win.URL.createObjectURL(file); a.href = u; a.download = file.name; win.document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => win.URL.revokeObjectURL(u), 60000); return 'saved'; },
    drop() { if (!rec) return; try { rec.stop(); } catch (e) {} parts = []; loose(); }, why: ''};
  return F;
}
