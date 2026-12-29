// Checked-against: ultra-shell.mjs (text-only rows before 12 Dec), pictures.mjs (code pictures, not menu icons) and
// roll-cruise/scripts/icons.mjs (writes PNG app icons for a PWA; draws nothing at run time). 12 Dec 2026.
// THE MENU ICONS: one drawing per standard action, the same on every game and device. Each reads by shape alone
// (colour-blind safe); the tile colour is a second hint only. drawIcon(g, name, cx, cy, size, ink).
// (white words sit on these: join, again and open were #e67700, 3.0:1 against white; now 4.7:1 by the soak formula, 14 Dec 2026)
// (14 Dec: green #2f9e44 under white text was 3.4:1, soak readability medium; #237a36 is 5.4:1, proven in ember-rogue)
export const ICON_COLOR = {play: '#237a36', friends: '#1c7ed6', join: '#b95700', start: '#7048e8', settings: '#5c636a', quit: '#c92a2a',
  resume: '#237a36', back: '#5c636a', share: '#1c7ed6', add: '#237a36', again: '#b95700', controls: '#5c636a', credits: '#5c636a', go: '#237a36',
  open: '#b95700', lock: '#1c7ed6', home: '#1c7ed6', hub: '#1c7ed6', core: '#7048e8', tick: '#237a36'};

const rr = (g, x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); };

export function drawIcon(g, name, cx, cy, s, ink = '#ffffff') {
  const k = s / 100; g.save(); g.translate(cx - s / 2, cy - s / 2); g.scale(k, k);
  g.lineWidth = 9; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = ink; g.fillStyle = ink;
  const head = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  const body = (x, y, w) => { g.beginPath(); g.arc(x, y + w * 0.9, w, Math.PI, 0); g.fill(); };
  switch (name) {
    case 'play': case 'resume': case 'go': g.beginPath(); g.moveTo(30, 18); g.lineTo(84, 50); g.lineTo(30, 82); g.closePath(); g.fill(); break;
    case 'friends': head(36, 34, 13); body(36, 52, 22); head(68, 38, 11); body(68, 56, 18); break;
    case 'join': g.strokeRect(54, 16, 30, 68); g.beginPath(); g.moveTo(12, 50); g.lineTo(46, 50); g.moveTo(34, 36); g.lineTo(48, 50); g.lineTo(34, 64); g.stroke(); break;
    case 'start': g.beginPath(); g.moveTo(26, 88); g.lineTo(26, 14); g.stroke(); g.beginPath(); g.moveTo(30, 16); g.lineTo(80, 30); g.lineTo(30, 46); g.closePath(); g.fill(); break;
    case 'settings': g.beginPath(); for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4; g.moveTo(50 + 26 * Math.cos(a), 50 + 26 * Math.sin(a)); g.lineTo(50 + 40 * Math.cos(a), 50 + 40 * Math.sin(a)); } g.stroke(); g.lineWidth = 12; g.beginPath(); g.arc(50, 50, 20, 0, Math.PI * 2); g.stroke(); break;
    case 'quit': g.strokeRect(16, 16, 34, 68); g.beginPath(); g.moveTo(42, 50); g.lineTo(88, 50); g.moveTo(74, 36); g.lineTo(88, 50); g.lineTo(74, 64); g.stroke(); break;
    case 'back': g.beginPath(); g.moveTo(84, 50); g.lineTo(18, 50); g.moveTo(40, 28); g.lineTo(18, 50); g.lineTo(40, 72); g.stroke(); break;
    case 'share': g.strokeRect(18, 40, 64, 46); g.beginPath(); g.moveTo(50, 62); g.lineTo(50, 10); g.moveTo(34, 26); g.lineTo(50, 10); g.lineTo(66, 26); g.stroke(); break;
    case 'add': head(40, 34, 14); body(40, 54, 24); g.beginPath(); g.moveTo(80, 30); g.lineTo(80, 62); g.moveTo(64, 46); g.lineTo(96, 46); g.stroke(); break;
    case 'again': g.beginPath(); g.arc(50, 52, 30, -Math.PI * 0.3, Math.PI * 1.5); g.stroke(); g.beginPath(); g.moveTo(52, 6); g.lineTo(70, 22); g.lineTo(48, 32); g.closePath(); g.fill(); break;
    case 'controls': g.beginPath(); g.ellipse(50, 54, 42, 26, 0, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(24, 54); g.lineTo(40, 54); g.moveTo(32, 46); g.lineTo(32, 62); g.stroke(); head(66, 48, 5); head(76, 58, 5); break;
    case 'credits': head(50, 30, 16); body(50, 50, 28); break;
    case 'open': g.beginPath(); g.arc(50, 50, 34, 0, Math.PI * 2); g.moveTo(16, 50); g.lineTo(84, 50); g.moveTo(50, 16); g.bezierCurveTo(30, 30, 30, 70, 50, 84); g.moveTo(50, 16); g.bezierCurveTo(70, 30, 70, 70, 50, 84); g.stroke(); break;
    case 'lock': g.fillRect(24, 46, 52, 40); g.beginPath(); g.arc(50, 46, 18, Math.PI, 0); g.stroke(); break;
    case 'home': g.beginPath(); g.moveTo(14, 50); g.lineTo(50, 16); g.lineTo(86, 50); g.stroke(); g.fillRect(26, 48, 48, 38); g.fillStyle = '#101116'; g.fillRect(44, 62, 12, 24); break;
    case 'tick': g.beginPath(); g.moveTo(18, 52); g.lineTo(40, 74); g.lineTo(84, 26); g.stroke(); break;
    default: head(50, 50, 20);
  }
  g.restore();
}

// a face for a friend: their colour, their first letter, never a photo
export function drawFace(g, name, color, cx, cy, r, font = 'sans-serif') {
  g.fillStyle = color || '#1c7ed6'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  g.lineWidth = Math.max(2, r * 0.08); g.strokeStyle = '#ffffff'; g.stroke();
  g.fillStyle = '#101116'; g.font = '700 ' + Math.round(r * 1.1) + 'px ' + font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(name || '?')[0], cx, cy + r * 0.05);
}

// the button badge for on-screen prompts: the player's own pad's label (Cross on PlayStation, A on Xbox, Enter on keys)
export function drawBadge(g, label, cx, cy, r, family, font = 'sans-serif') {
  g.fillStyle = '#f3f1ec'; const wide = label.length > 2, w = r * (0.9 + label.length * 0.42);
  if (wide) rr(g, cx - w / 2, cy - r, w, r * 2, r * 0.6); else { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); } g.fill();
  g.fillStyle = '#101116'; g.strokeStyle = '#101116'; g.lineWidth = Math.max(2, r * 0.18);
  label = {'\u2715': 'Cross', '\u25CB': 'Circle', '\u25A1': 'Square', '\u25B3': 'Triangle'}[label] || label;
  if (/^(Cross|Circle|Square|Triangle)$/.test(label)) { const q = r * 0.5; g.beginPath();
    if (label === 'Cross') { g.moveTo(cx - q, cy - q); g.lineTo(cx + q, cy + q); g.moveTo(cx + q, cy - q); g.lineTo(cx - q, cy + q); }
    else if (label === 'Circle') g.arc(cx, cy, q, 0, Math.PI * 2); else if (label === 'Square') g.rect(cx - q, cy - q, 2 * q, 2 * q);
    else { g.moveTo(cx, cy - q); g.lineTo(cx + q, cy + q * 0.8); g.lineTo(cx - q, cy + q * 0.8); g.closePath(); } g.stroke(); return wide ? w : 2 * r; }
  g.font = '700 ' + Math.round(r * (wide ? 0.8 : 1.1)) + 'px ' + font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, cx, cy + 1);
  return wide ? w : 2 * r;
}

// the teaching hand: a pointing hand that bobs toward (x, y), drawn the first times a menu is shown
export function drawHand(g, x, y, s, phase) {
  const b = Math.sin(phase * Math.PI * 2) * s * 0.12; g.save(); g.translate(x + s * 0.25 + b, y + s * 0.25 + b); g.rotate(-Math.PI / 4);
  g.fillStyle = '#ffffff'; g.strokeStyle = '#101116'; g.lineWidth = Math.max(2, s * 0.05);
  rr(g, -s * 0.1, -s * 0.55, s * 0.2, s * 0.6, s * 0.1); g.fill(); g.stroke();
  rr(g, -s * 0.22, -s * 0.05, s * 0.48, s * 0.42, s * 0.12); g.fill(); g.stroke();
  g.restore();
}
export {rr};
