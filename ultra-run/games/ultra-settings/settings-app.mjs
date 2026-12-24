// Checked-against: games/demo/demo-gl.mjs (a WebGL2 canvas the size of the screen). The console menu's SETTINGS tile: one dark
// picture, drawn once; the runtime's Settings sheet (ultra_settings.mjs) opens over it by itself ("settingsApp" in
// ultra-game.json) and ends the program when it is closed. In a browser there is no runtime, so it says so (in English: no word layer runs in a plain browser).
const c = document.createElement('canvas'); c.width = innerWidth; c.height = innerHeight; document.body.appendChild(c);
const gl = c.getContext('webgl2');
requestAnimationFrame(() => { if (!gl) return; gl.clearColor(.051, .051, .063, 1); gl.clear(gl.COLOR_BUFFER_BIT); });
if (!window.ULTRA) document.body.insertAdjacentHTML('beforeend', '<p style="color:#ccc;font:20px sans-serif;position:fixed;top:40%;width:100%;text-align:center">Settings open in the console\'s own runtime.</p>');   // i18n-ok
