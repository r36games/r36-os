// Checked-against: ultra-run.mjs QUERY, the console's launch door (devkit-link.mjs POST /v1/launch). 26 Dec 2026.
// THE WORDS A GAME STARTS WITH. Its own ("query" in ultra-game.json) always count; what a test, the menu or a computer asks for comes on top, and takes the place of the game's own word of the same name. Until 0.3.14 one word asked for
// dropped all of the game's: Paper Wing asks for res=1 and was tested for ten minutes at 468 lines.
const words = q => String(q || '').replace(/^\?/, '').split('&').filter(Boolean), key = w => w.split('=')[0];
export function startWords(own, asked) { const A = words(asked), out = words(own).filter(w => !A.some(a => key(a) === key(w))); return [...out, ...A].join('&'); }
