// Checked-against: ultra-run.mjs (keyFilters, layers placed by inline style, fire, PointerEvent/MouseEvent = UEvent, no TouchEvent),
// import-games.mjs (games an AI made for a phone or a desktop browser, listening only for touch or the mouse), 15 Dec 2026.
// THE PAD AS A FINGER, for a game whose ultra-game.json says "pointer": true (import-games.mjs sets it on a game that listens
// for touch, mouse or pointer events and never for keys). A small arrow is drawn over the picture; the D-pad and the left
// stick move it, A is the finger: pointerdown/mousedown/touchstart where the arrow is, moves while held, and on release
// pointerup/mouseup/touchend and a click. The arrow and every event are in the page's own px, as a browser gives them.
import {ownLayer} from './ultra_over.mjs';
import {performance, setInterval} from './ultra_realtime.mjs';
export function makePointer(host) {
  const {document, fire, screen} = host, UE = host.G.PointerEvent; let x = screen.w / 2, y = screen.h / 2, down = false, lastAt = performance.now(), moved = true;
  const dir = {ArrowLeft: 0, ArrowRight: 0, ArrowUp: 0, ArrowDown: 0}, SPEED = Math.max(screen.w, screen.h) * .9;   /* (px a second at full push: across the screen in about a second) */
  const arrow = ownLayer(document.createElement('canvas')); arrow.width = arrow.height = 24; arrow.setAttribute('data-ultra-layer', 'pointer'); arrow.setAttribute('data-ultra-top', '4');
  { const c = arrow.getContext('2d'); c.beginPath(); c.moveTo(2, 2); c.lineTo(2, 20); c.lineTo(7, 15); c.lineTo(11, 22); c.lineTo(14, 21); c.lineTo(10, 14); c.lineTo(17, 14); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#000'; c.stroke(); }
  document.body.appendChild(arrow);
  const place = () => arrow.setAttribute('style', 'position:absolute;left:' + Math.round(x - 2) + 'px;top:' + Math.round(y - 2) + 'px;width:24px');
  // the element under the arrow: the largest canvas, or the page itself (AI-made games almost always listen on the canvas, window or document)
  const target = () => { let best = null; for (const c of document.querySelectorAll('canvas')) if (c !== arrow && c.id !== 'r36-back' && (!best || c.width * c.height > best.width * best.height)) best = c; return best || document.body; };
  const send = (types, extra = {}) => { const t = target(), r = t.getBoundingClientRect ? t.getBoundingClientRect() : {left: 0, top: 0};
    const touch = {identifier: 1, clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y, target: t, radiusX: 8, radiusY: 8, force: 1};
    for (const type of types) { const isT = type.startsWith('touch'), list = isT && type !== 'touchend' ? [touch] : [];
      const e = new UE(type, {bubbles: true, cancelable: true, target: t, clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y, offsetX: x - r.left, offsetY: y - r.top, x, y,
        button: 0, buttons: down ? 1 : 0, pointerId: 1, pointerType: 'touch', isPrimary: true, pressure: down ? .5 : 0, touches: list, targetTouches: list, changedTouches: [touch], ...extra});
      try { t.dispatchEvent(e); } catch (err) { host.fault(err); } if (!e._stop && t !== document.body) try { document.dispatchEvent && document.dispatchEvent(e); } catch (err) { host.fault(err); }
      if (!e._stop) fire(e); } };
  host.keyFilters.unshift(e => { if (e.key in dir) { dir[e.key] = e.type === 'keydown' ? 1 : 0; return true; }
    if (e.key === 'Enter' && !e.repeat) { if (e.type === 'keydown' && !down) { down = true; send(['pointerdown', 'mousedown', 'touchstart']); } else if (e.type === 'keyup' && down) { down = false; send(['pointerup', 'mouseup', 'touchend', 'click']); } return true; }
    return e.key === 'Enter'; });
  const step = () => { const t = performance.now(), dt = Math.min(.05, (t - lastAt) / 1000); lastAt = t; const a = host.pad && host.pad.axes ? host.pad.axes : [0, 0], dz = v => Math.abs(v) < .15 ? 0 : v;
    const vx = dir.ArrowRight - dir.ArrowLeft + dz(+a[0] || 0), vy = dir.ArrowDown - dir.ArrowUp + dz(+a[1] || 0);
    if (vx || vy) { x = Math.max(0, Math.min(screen.w - 1, x + vx * SPEED * dt)); y = Math.max(0, Math.min(screen.h - 1, y + vy * SPEED * dt)); moved = true; }
    if (moved) { moved = false; place(); send(down ? ['pointermove', 'mousemove', 'touchmove'] : ['pointermove', 'mousemove']); } };
  const timer = setInterval(step, 16); if (timer.unref) timer.unref();
  return {get x() { return x; }, get y() { return y; }, get down() { return down; }};
}
