// Checked-against: ultra_net_server.mjs CODE_CHARS (room codes are 4 of these 24 letters) and the accounts server's invite
// codes (same 24 letters). Nothing drew codes as pictures before. 12 Dec 2026.
// THE 24 CODE PICTURES. A room or friend code is 4 pictures, each with one short spoken word, so a kid can say it on a call
// ("dog, star, car, apple") or send a screenshot over Messenger Kids. Fallback: the same code as a 6-digit number.
// Shapes differ by outline, not colour, so the code reads for colour-blind players and in black and white.
export const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const NAMES = ['dog', 'star', 'car', 'apple', 'cat', 'fish', 'sun', 'moon', 'tree', 'house', 'ball', 'boat',
  'bird', 'cake', 'hat', 'key', 'bell', 'heart', 'frog', 'kite', 'leaf', 'bus', 'egg', 'duck'];
const COLORS = ['#c98a4b', '#ffce41', '#e5533d', '#d7263d', '#9aa0a6', '#3fa7d6', '#ffb000', '#e8e1c4', '#3f9b4f', '#b5651d', '#ff7a00', '#5b8def',
  '#56c271', '#f48fb1', '#7e57c2', '#f0c35a', '#e2b33c', '#e84a5f', '#6ab04c', '#ff6f91', '#7cb342', '#f9a825', '#fff3e0', '#ffca28'];

export const codeToWords = c => [...String(c).toUpperCase()].map(ch => NAMES[LETTERS.indexOf(ch)] || '?');
export const wordsToCode = ws => ws.map(w => LETTERS[NAMES.indexOf(String(w).toLowerCase())] || '').join('');
export const codeToNumber = c => String([...String(c).toUpperCase()].reduce((n, ch) => n * 24 + LETTERS.indexOf(ch), 0)).padStart(6, '0');
export const numberToCode = s => { let n = +s, c = ''; for (let i = 0; i < 4; i++) { c = LETTERS[n % 24] + c; n = Math.floor(n / 24); } return c; };
export const say = c => codeToWords(c).join(', ');   // "dog, star, car, apple"

/** draw picture i (0..23) centred at x,y in a box of size s on a 2D context */
export function drawPicture(g, i, x, y, s) {
  const k = s / 100, C = COLORS[i];
  g.save(); g.translate(x - s / 2, y - s / 2); g.scale(k, k); g.lineWidth = 6; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#101116'; g.fillStyle = C;
  const P = (pts, close = true) => { g.beginPath(); pts.forEach(([a, b], j) => j ? g.lineTo(a, b) : g.moveTo(a, b)); if (close) g.closePath(); g.fill(); g.stroke(); };
  const O = (cx, cy, r, f = C) => { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = f; g.fill(); g.stroke(); g.fillStyle = C; };
  const E = (cx, cy, rx, ry, f = C) => { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fillStyle = f; g.fill(); g.stroke(); g.fillStyle = C; };
  const dot = (cx, cy, r = 4) => { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = '#101116'; g.fill(); g.fillStyle = C; };
  switch (NAMES[i]) {
    case 'dog': E(50, 58, 30, 26); P([[24, 40], [14, 72], [32, 60]]); P([[76, 40], [86, 72], [68, 60]]); dot(40, 54); dot(60, 54); E(50, 68, 7, 5, '#101116'); break;
    case 'star': P([...Array(10)].map((_, j) => { const a = -Math.PI / 2 + j * Math.PI / 5, r = j % 2 ? 18 : 42; return [50 + r * Math.cos(a), 54 + r * Math.sin(a)]; })); break;
    case 'car': P([[10, 66], [14, 48], [32, 46], [42, 30], [70, 30], [80, 46], [90, 50], [90, 66]]); O(30, 68, 10, '#2b2b2b'); O(72, 68, 10, '#2b2b2b'); break;
    case 'apple': O(50, 58, 30); g.beginPath(); g.moveTo(50, 30); g.lineTo(54, 14); g.stroke(); E(64, 20, 10, 5, '#3f9b4f'); break;
    case 'cat': O(50, 58, 28); P([[26, 44], [28, 18], [44, 34]]); P([[74, 44], [72, 18], [56, 34]]); dot(40, 56); dot(60, 56); g.beginPath(); g.moveTo(20, 64); g.lineTo(36, 64); g.moveTo(64, 64); g.lineTo(80, 64); g.stroke(); break;
    case 'fish': E(44, 50, 30, 18); P([[70, 50], [92, 32], [92, 68]]); dot(30, 46); break;
    case 'sun': for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4; g.beginPath(); g.moveTo(50 + 30 * Math.cos(a), 50 + 30 * Math.sin(a)); g.lineTo(50 + 44 * Math.cos(a), 50 + 44 * Math.sin(a)); g.stroke(); } O(50, 50, 22); break;
    case 'moon': g.beginPath(); g.arc(50, 50, 36, Math.PI * 0.35, Math.PI * 1.65); g.arc(66, 50, 28, Math.PI * 1.5, Math.PI * 0.5, true); g.closePath(); g.fill(); g.stroke(); break;
    case 'tree': g.fillStyle = '#8d5524'; P([[44, 92], [44, 60], [56, 60], [56, 92]]); g.fillStyle = C; O(50, 42, 30); break;
    case 'house': P([[20, 90], [20, 50], [50, 18], [80, 50], [80, 90]]); g.fillStyle = '#5d4037'; P([[42, 90], [42, 64], [58, 64], [58, 90]]); break;
    case 'ball': O(50, 50, 38); g.beginPath(); g.arc(50, 50, 38, Math.PI * 0.15, Math.PI * 0.85); g.moveTo(12, 50); g.lineTo(88, 50); g.stroke(); break;
    case 'boat': P([[10, 60], [90, 60], [76, 84], [24, 84]]); g.fillStyle = '#fff'; P([[50, 56], [50, 14], [80, 56]]); break;
    case 'bird': E(46, 56, 30, 22); P([[74, 48], [94, 54], [74, 60]]); P([[30, 50], [50, 30], [56, 54]]); dot(64, 48); break;
    case 'cake': P([[18, 88], [18, 54], [82, 54], [82, 88]]); g.fillStyle = '#fff'; P([[18, 54], [82, 54], [82, 64], [18, 64]]); g.fillStyle = '#ffce41'; P([[46, 54], [46, 30], [54, 30], [54, 54]]); break;
    case 'hat': P([[10, 76], [90, 76], [90, 84], [10, 84]]); P([[28, 76], [32, 26], [68, 26], [72, 76]]); break;
    case 'key': O(30, 50, 18); P([[46, 44], [90, 44], [90, 56], [80, 56], [80, 66], [70, 66], [70, 56], [46, 56]]); dot(30, 50, 6); break;
    case 'bell': P([[22, 74], [30, 30], [50, 16], [70, 30], [78, 74]]); O(50, 82, 8); break;
    case 'heart': g.beginPath(); g.moveTo(50, 88); g.bezierCurveTo(6, 56, 14, 14, 50, 34); g.bezierCurveTo(86, 14, 94, 56, 50, 88); g.fill(); g.stroke(); break;
    case 'frog': E(50, 62, 36, 24); O(32, 36, 12); O(68, 36, 12); dot(32, 36); dot(68, 36); g.beginPath(); g.arc(50, 62, 16, 0.2, Math.PI - 0.2); g.stroke(); break;
    case 'kite': P([[50, 8], [80, 44], [50, 76], [20, 44]]); g.beginPath(); g.moveTo(50, 76); g.quadraticCurveTo(40, 86, 54, 96); g.stroke(); break;
    case 'leaf': g.beginPath(); g.moveTo(14, 86); g.quadraticCurveTo(10, 14, 86, 14); g.quadraticCurveTo(86, 86, 14, 86); g.fill(); g.stroke(); g.beginPath(); g.moveTo(14, 86); g.lineTo(70, 30); g.stroke(); break;
    case 'bus': P([[10, 24], [90, 24], [90, 76], [10, 76]]); g.fillStyle = '#cfe8ff'; P([[18, 32], [42, 32], [42, 50], [18, 50]]); P([[50, 32], [82, 32], [82, 50], [50, 50]]); O(28, 78, 9, '#2b2b2b'); O(72, 78, 9, '#2b2b2b'); break;
    case 'egg': E(50, 54, 28, 38); break;
    case 'duck': E(46, 66, 34, 20); O(66, 34, 16); g.fillStyle = '#ff7a00'; P([[80, 32], [96, 38], [80, 42]]); dot(68, 30); break;
  }
  g.restore();
}

/** draw a 4-picture code in a row with each word underneath; returns nothing. fontPx: the word size */
export function drawCode(g, code, x, y, w, fontPx = 24, font = '"DejaVu Sans", Verdana, sans-serif', ink = '#f3f1ec') {
  const n = code.length, cell = w / n, s = Math.min(cell * 0.82, 200);
  [...code.toUpperCase()].forEach((ch, j) => {
    const i = LETTERS.indexOf(ch), cx = x + cell * (j + 0.5);
    g.fillStyle = 'rgba(255,255,255,0.92)'; g.beginPath(); g.roundRect ? g.roundRect(cx - s / 2, y, s, s, s * 0.14) : g.rect(cx - s / 2, y, s, s); g.fill();
    if (i >= 0) drawPicture(g, i, cx, y + s / 2, s * 0.86);
    g.fillStyle = ink; g.font = '700 ' + fontPx + 'px ' + font; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText(NAMES[i] || '?', cx, y + s + fontPx * 0.3);
  });
}
