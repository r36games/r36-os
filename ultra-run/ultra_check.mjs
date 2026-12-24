// Checked-against: ultra-run.mjs, ultra_webgl2.mjs, ultra_audio.mjs and ultra_store.mjs, which are what a game gets
// from the runtime; nothing else tells a game's author ahead of a console run what their game uses that is missing.
// ultra-run check <game folder>: reads the game's page and script files (it runs nothing) and lists, by what the
// runtime has today, what the game uses that is provided, provided in part, and not provided. It finds uses by their
// names in the text, so a name inside a library the game never calls is listed too; each line says in which files.
// When the runtime gains a feature, move its line here in the same change.
import {readFileSync, readdirSync, statSync, existsSync} from 'node:fs';
import path from 'node:path';

// [what, pattern, verdict, note]   verdict: ok = provided, part = provided in part, no = not provided
// 15 Dec: a feature the console lacks is fine when the code only uses it behind its own feature test (typeof X === 'undefined' ... falls back),
// as three.js GLTFLoader does with createImageBitmap: every name the rule matches must appear in a typeof test in the same file
const guarded = (t, re) => { const names = [...new Set([...t.matchAll(new RegExp(re.source, 'g' + (re.flags.includes('i') ? 'i' : '')))].map(m => m[0]))]; return names.length > 0 && names.every(n => /^[A-Za-z_$][\w$]*$/.test(n) && new RegExp('typeof\\s+' + n + '\\b').test(t)); };
const RULES = [
  ['WebGL2 (canvas.getContext("webgl2"))', /getContext\(\s*['"]webgl2['"]|WebGL2RenderingContext|WebGLRenderer\b/, 'ok', 'straight to the chip (GLES 3)'],
  ['WebGL 1 only (getContext("webgl"))', /getContext\(\s*['"](webgl|experimental-webgl)['"]/, 'part', 'the calls and GLSL 1 shaders run on the same GLES 3 chip; ask for webgl2 where you can'],
  ['WebGPU', /navigator\.gpu\b|WebGPURenderer/, 'no', 'the console chip has no WebGPU'],
  ['2D canvas', /getContext\(\s*['"]2d['"]/, 'ok', 'for textures and for layers (HUD and menus)'],
  ['requestAnimationFrame', /requestAnimationFrame/, 'ok', 'at the panel rate, paced to whole refreshes'],
  ['Keyboard events', /['"]keydown['"]|['"]keyup['"]|onkeydown/, 'ok', 'the pad buttons arrive as keys'],
  ['Gamepad API', /getGamepads/, 'ok', 'the sticks: axes[0] steer, buttons[7] and [6] the pedals (the pad service decides which stick is which)'],
  ['Touch, mouse and pointer events', /['"](pointerdown|pointermove|pointerup|touchstart|touchmove|touchend|mousedown|mousemove|mouseup|wheel)['"]/, 'part', 'listeners are accepted but nothing fires them: the console has no touch screen or mouse; every action needs a key or the pad'],
  ['Pointer lock', /requestPointerLock/, 'part', 'refused, as a browser without a mouse would: fine for mouse look on a desktop, if the pad does the same job'],
  ['Web Audio: context, buffer sources, gain, compressor', /AudioContext|createBufferSource|createGain|createDynamicsCompressor/, 'ok', 'mixed natively; playbackRate, loop, scheduled gain ramps'],
  ['Web Audio: decodeAudioData', /decodeAudioData/, 'part', 'WAV files only (see the sound files line)'],
  ['Web Audio: oscillators', /createOscillator|OscillatorNode|createPeriodicWave|createConstantSource/, 'no', 'SILENT: not in the mixer; the game runs on without them, so use recorded WAV files'],
  ['Web Audio: filters', /createBiquadFilter|BiquadFilterNode/, 'part', 'low-pass and high-pass only, one filter per sound (the first on its way out), fixed Q; shelf, peaking, notch and the rest pass the sound through unchanged'],
  ['Web Audio: panning', /createStereoPanner|createPanner|StereoPannerNode|PannerNode/, 'part', 'left and right are heard in headphones only (the consoles have one speaker); a PannerNode gives direction, not distance'],
  ['Web Audio: shaper, analyser, IIR filter, channel splitter and merger', /createWaveShaper|createAnalyser|createIIRFilter|createChannelSplitter|createChannelMerger/, 'part', 'the sound passes through unchanged; an analyser reads silence'],
  ['Web Audio: delay and reverb', /createDelay|createConvolver/, 'ok', 'mixed (0.3.7): mono, a convolver 64 frames late, a response past 2048 frames gets a fitted tail'],
  ['Web Audio: worklets, element and stream sources', /audioWorklet|AudioWorkletNode|createScriptProcessor|createMediaElementSource|createMediaStreamSource/, 'no', 'SILENT: not in the mixer; the game runs on without them'],
  ['Web Audio: rendering ahead and nodes made with new', /OfflineAudioContext|new (Gain|AudioBufferSource|BiquadFilter|Oscillator)Node\(/, 'part', 'NOT there except new DelayNode, ConvolverNode, StereoPannerNode and PannerNode; otherwise only the create calls of an AudioContext are: code that uses these must first look whether they exist'],
  ['<audio> elements / new Audio()', /new Audio\(|<audio\b|HTMLAudioElement/, 'no', 'play sound through Web Audio buffers instead'],
  ['Video', /<video\b|createElement\(\s*['"]video['"]|VideoTexture/, 'no', ''],
  ['localStorage', /localStorage/, 'ok', 'kept in a file per game'],
  ['sessionStorage', /sessionStorage/, 'ok', 'for the run only'],
  ['IndexedDB', /indexedDB/, 'part', 'open, object stores, get, put, getAllKeys, clear; no delete, indexes or cursors'],
  ['Cache storage and service workers', /navigator\.serviceWorker|\bcaches\.(open|match|keys|delete)/, 'part', 'absent, so the game must work without them (files are already local)'],
  ['fetch of the game\'s own files', /\bfetch\(/, 'ok', 'read from the game folder; /status and /beacon go to the console\'s own server'],
  ['Files from other servers (http/https addresses in code)', /['"`]https?:\/\/(?!127\.0\.0\.1|localhost|www\.w3\.org)[^'"`\s]+/, 'part', 'fetch reaches them when the console is online; script imports from other servers are not loaded'],
  ['XMLHttpRequest', /XMLHttpRequest/, 'no', 'use fetch'],
  ['WebSocket (live play between devices)', /new WebSocket\(|WebSocket\b/, 'ok', 'the engine\'s own'],
  ['EventSource', /new EventSource\(/, 'no', ''],
  ['Web Workers', /new Worker\(/, 'part', 'only with "workers": true in ultra-game.json; without it there is no Worker, so check typeof Worker first'],
  ['Shared workers', /new SharedWorker\(/, 'no', 'use Worker'],
  ['OffscreenCanvas / createImageBitmap', /OffscreenCanvas|createImageBitmap/, 'no', 'use a canvas element and Image'],
  ['Images (png, jpg, webp) through Image or three.js loaders', /new Image\(|TextureLoader|ImageLoader/, 'ok', ''],
  ['Blob addresses (URL.createObjectURL)', /createObjectURL/, 'ok', 'Image and fetch read blob: addresses (the runtime resolves them, 13 Dec)'],
  ['WebAssembly', /WebAssembly\./, 'ok', 'the engine has it (untested by a game so far)'],
  ['alert / confirm / prompt', /\b(alert|confirm|prompt)\(\s*['"`]/, 'no', ''],
  ['Page reload (location.reload)', /location\.reload\(/, 'ok', 'the game starts again in place; sessionStorage and the unplayed test keys carry over'],
  ['Fullscreen, wake lock, vibrate', /requestFullscreen|wakeLock|navigator\.vibrate/, 'ok', 'accepted; the game is always full screen, vibrate does nothing'],
  ['CSS read back (getComputedStyle, matchMedia)', /getComputedStyle|matchMedia/, 'part', 'answers are fixed: no style sheet is applied'],
  ['Element sizes (getBoundingClientRect, clientWidth)', /getBoundingClientRect|clientWidth|clientHeight|offsetWidth/, 'part', 'every element reports the screen\'s size'],
  ['Speech, camera, microphone, sensors', /speechSynthesis|getUserMedia|devicemotion|deviceorientation|geolocation/, 'no', ''],
];
const walk = (dir, out = []) => { for (const n of readdirSync(dir)) { if (n === 'node_modules' || n.startsWith('.')) continue; const p = path.join(dir, n); let s; try { s = statSync(p); } catch { continue; } /* (a link to the factory's cold disk, not there inside the jail) */ if (s.isDirectory()) walk(p, out); else out.push([p, s.size]); } return out; };

// Comments are not code: "<audio>" in a note failed Rallybreak's PC test (14 Dec 2026). Each comment becomes one space; text in
// strings, templates (their ${...} parts are code again) and regular expressions is kept, so the // of an address is no comment.
export function noComments(t) {
  let out = '', from = 0, i = 0, last = ''; const n = t.length, nest = [];   // last: the last piece of code, which tells a division from a regular expression; nest: open braces, true where one opened a template's ${
  const template = () => { for (; i < n; i++) { if (t[i] === '\\') i++; else if (t[i] === '`') { i++; last = ')'; return; } else if (t[i] === '$' && t[i + 1] === '{') { i += 2; nest.push(true); last = '{'; return; } } };
  const word = /[\w$]+/y, regex = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/y;
  while (i < n) { const c = t[i];
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t') { i++; continue; }
    if (c === '"' || c === "'") { for (i++; i < n && t[i] !== c && t[i] !== '\n'; i++) if (t[i] === '\\') i++; i++; last = ')'; continue; }
    if (c === '`') { i++; template(); continue; }
    if (c === '/' && (t[i + 1] === '/' || t[i + 1] === '*')) { const line = t[i + 1] === '/', e = line ? t.indexOf('\n', i) : t.indexOf('*/', i + 2), end = e < 0 ? n : line ? e : e + 2; out += t.slice(from, i) + ' '; i = from = end; continue; }
    if (c === '/') { regex.lastIndex = i; const m = regex.exec(t), value = /[\w$)\]}]$/.test(last) && !/^(return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield|instanceof)$/.test(last);
      if (m && (!value || (/[)}]$/.test(last) && /^\s*\.(test|exec)\(/.test(t.slice(regex.lastIndex, regex.lastIndex + 12))))) { i = regex.lastIndex; last = ')'; } else { i++; last = '/'; } continue; }
    word.lastIndex = i; const w = word.exec(t); if (w) { i = word.lastIndex; last = w[0]; continue; }
    if (c === '{') nest.push(false); else if (c === '}' && nest.pop()) { i++; template(); continue; }
    i++; last = c; }
  return out + t.slice(from); }
const pageNoComments = h => h.replace(/<!--[\s\S]*?-->|(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>)/gi, (a, open, text, close) => open === undefined ? ' ' : open + (/\btype=["']?(application\/(json|octet)|importmap)/i.test(open) ? text : noComments(text)) + close);

export function check(dir, here) {
  if (!dir || !existsSync(dir)) { console.error('ultra-run check: no such game folder: ' + dir); return false; }
  dir = path.resolve(dir); const name = path.basename(dir), all = walk(dir);
  const cfgAt = [dir, path.join(here, 'games', name)].map(d => path.join(d, 'ultra-game.json')).find(existsSync), cfg = cfgAt ? JSON.parse(readFileSync(cfgAt, 'utf8')) : {};
  const pageFile = path.join(dir, cfg.page || 'index.html'); if (!existsSync(pageFile)) { console.error('ultra-run check: no ' + (cfg.page || 'index.html') + ' in ' + dir); return false; }
  const page = pageNoComments(readFileSync(pageFile, 'utf8')), code = all.filter(([p, s]) => /\.(m?js)$/.test(p) && s < 8e6).map(([p]) => [path.relative(dir, p).replace(/\\/g, '/'), noComments(readFileSync(p, 'utf8'))]);
  const texts = [[path.basename(pageFile), page], ...code], lib = f => /(^|\/)(vendor|lib|libs|third_party|shell|kit)\//.test(f) || /\.min\.js$|(^|\/)three(\.\w+)*\.m?js$/.test(f);   // shell/ and kit/: the platform's own shared parts, checked once in ultra-run (13 Dec)
  // (a game built into one file carries three.js inside it, which names these two whether the game uses them or not)
  const bundled = new Set(texts.filter(([f, t]) => !lib(f) && t.includes('THREE.WebGLRenderer:')).map(([f]) => f)), THREES = /^(Video|OffscreenCanvas)/;
  const found = {ok: [], part: [], no: [], lib: []};
  for (const [what, re, verdict, note] of RULES) { const own = [], libs = []; for (const [f, t] of texts) if (re.test(t) && !(verdict === 'no' && guarded(t, re))) (lib(f) || (bundled.has(f) && THREES.test(what)) ? libs : own).push(f);
    if (!own.length && !libs.length) continue;
    /* (a name found only inside a library file is a weaker sign: libraries carry code a game never calls) */
    /* (so it is listed apart and never fails the check: the starter template's three.js alone names four such things) */
    found[!own.length && verdict !== 'ok' ? 'lib' : verdict].push('  ' + what + (note ? ': ' + note : '') + '\n      in ' + (own.length ? own.slice(0, 6).join(', ') + (own.length > 6 ? ' and ' + (own.length - 6) + ' more' : '') : 'library files only (' + libs.slice(0, 3).join(', ') + ')')); }
  // the page itself
  const scripts = [...page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].map(m => ({attrs: m[1], text: m[2].trim(), src: (/\bsrc=["']?([^"'\s>]+)/.exec(m[1]) || [])[1] || '', type: (/\btype=["']?([\w/+.-]+)/.exec(m[1]) || [])[1] || ''}));
  const isMod = s => s.type === 'module', mods = scripts.filter(s => isMod(s) && s.src), others = scripts.filter(s => (isMod(s) && !s.src && s.text) || (/^$|javascript|ecmascript/i.test(s.type) && (s.src || s.text))), pageNotes = [];
  const shim = scripts.some(s => /(^|\/)ultra-shim\.js/.test(s.src)), runAll = cfg.pageScripts ?? !(cfg.entries || shim), named = s => s.src || 'inline, ' + s.text.length + ' characters';   // (the same rule as ultra-run.mjs)
  if (!mods.length && !cfg.entries && !(runAll && others.length)) pageNotes.push('  NOT PROVIDED  the page ' + (others.length ? 'has scripts but no module script file, and this game\'s settings run module files only' : 'loads no script') + ': nothing would start (<script type="module" src=...>, or "entries" in ultra-game.json)');
  if (others.length && !runAll) pageNotes.push('  IN PART       ' + others.length + ' of the page\'s scripts are not run (' + others.map(named).join('; ') + '): ' + (cfg.entries ? '"entries" names what is run' : shim ? 'the page loads the browser kiosk\'s ultra-shim.js, so only its module files are run' : '"pageScripts" is false') + '; "pageScripts": true in ultra-game.json runs them all');
  const far = scripts.filter(s => /^(https?:)?\/\//i.test(s.src)); if (far.length) pageNotes.push('  NOT PROVIDED  ' + far.length + ' script(s) from another server are not loaded: ' + far.map(s => s.src).join(', '));
  const body = page.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ''), buttons = (body.match(/<button\b/g) || []).length, inputs = (body.match(/<(input|select|textarea)\b/g) || []).length, layers = (page.match(/data-ultra-layer/g) || []).length + code.reduce((n, [, t]) => n + (t.match(/data-ultra-layer|ultraLayer/g) || []).length, 0);
  const css = (page.match(/<style\b/g) || []).length + (page.match(/rel=["']?stylesheet/g) || []).length;
  if (buttons || inputs) pageNotes.push('  IN PART       the page has ' + buttons + ' HTML button(s) and ' + inputs + ' input(s), and ' + css + ' style sheet(s). The runtime keeps the page\'s elements (the game can read and press them) but draws no HTML: ' +
    ((cfg.menus || []).length ? 'ultra-game.json lists ' + cfg.menus.length + ' screen(s) drawn as plain button lists (' + cfg.menus.reduce((n, m) => n + m.items.length, 0) + ' buttons); sliders, pickers and everything else on the page are not shown' : 'nothing of it is shown until its screens are listed under "menus" in ultra-game.json or drawn on a layer canvas'));
  if (!layers) pageNotes.push('  NOT PROVIDED  no layer canvas (a 2D canvas marked data-ultra-layer) found: readouts written into HTML elements are not shown' + (cfg.adapter ? ' unless ' + cfg.adapter + ' draws them (it is the game\'s own module for this runtime)' : ''));
  // (18 Dec: factory/ holds the factory's records and the restored originals problem book P7 keeps, never shipped: not the game's sound)
  const snd = all.filter(([p]) => !/(^|[\\/])factory[\\/]/.test(path.relative(dir, p))).map(([p]) => path.extname(p).toLowerCase()).filter(e => ['.mp3', '.ogg', '.m4a', '.aac', '.opus', '.flac', '.wav'].includes(e)), bad = snd.filter(e => e !== '.wav');
  if (bad.length) pageNotes.push('  NOT PROVIDED  ' + bad.length + ' sound file(s) are not WAV (' + [...new Set(bad)].join(', ') + '): the runtime decodes WAV only');
  const big = all.filter(([p]) => /\.(ktx2|basis|drc|mp4|webm)$/i.test(p)); if (big.length) pageNotes.push('  UNTESTED      ' + big.length + ' compressed texture, mesh or video file(s) (' + [...new Set(big.map(([p]) => path.extname(p)))].join(', ') + ')');
  // a game that can only be played with a mouse: its own files listen to one and nothing but libraries reads keys or the pad.
  // (the words only: that the pad really plays the game is measured by tools/controls-check, which fails a game without a "layout")
  const ownText = code.filter(([f]) => !/(^|\/)(qa|tools|tests?|factory)\//.test(f)).concat([[path.basename(pageFile), page]]), MOUSE = /requestPointerLock|['"](mousemove|mousedown|pointermove|pointerdown|click)['"]|\bon(mousemove|mousedown|pointermove|pointerdown|click)\b/, PAD = /\bkeydown\b|\bonkeydown\b|getGamepads|ultraControls|createInput/;
  if (!cfg.layout && !(cfg.menus || []).length && ownText.some(([f, t]) => !lib(f) && MOUSE.test(t)) && !ownText.some(([f, t]) => PAD.test(t) && (!lib(f) || /(^|\/)(shell|kit)\//.test(f)))) pageNotes.push('  NOT PROVIDED  only the mouse plays this game: it listens to the mouse or touch, and no file of it reads keys or the pad');
  console.log('ultra-run check: ' + name + '   (' + dir + ')');
  console.log('settings file: ' + (cfgAt || 'NONE: add ultra-game.json beside the game (name, query, playing, menus)') + (cfgAt && !cfg.playing ? '   (no "playing": the runtime cannot tell a menu from play)' : ''));
  console.log('files read: ' + texts.length + ' (' + Math.round(texts.reduce((n, [, t]) => n + t.length, 0) / 1024) + ' KB of page and script), ' + snd.length + ' sound file(s)\n');
  console.log('NOT PROVIDED YET (' + (found.no.length + pageNotes.filter(l => l.includes('NOT PROVIDED')).length) + ')'); for (const l of found.no) console.log(l); for (const l of pageNotes) if (l.includes('NOT PROVIDED')) console.log(l.replace('  NOT PROVIDED  ', '  '));
  console.log('\nPROVIDED IN PART (' + (found.part.length + pageNotes.filter(l => !l.includes('NOT PROVIDED')).length) + ')'); for (const l of found.part) console.log(l); for (const l of pageNotes) if (!l.includes('NOT PROVIDED')) console.log(l.replace(/  (IN PART|UNTESTED)\s+/, '  '));
  console.log('\nPROVIDED (' + found.ok.length + ')'); for (const l of found.ok) console.log(l);
  if (found.lib.length) { console.log('\nNAMED ONLY INSIDE LIBRARY FILES (' + found.lib.length + '): not counted as a failure; they matter only if the game makes the library use them'); for (const l of found.lib) console.log(l); }
  console.log('\nNot checked: which WebGL2 calls and which three.js features the game uses (found by running it), and speed.');
  return found.no.length === 0 && !pageNotes.some(l => l.includes('NOT PROVIDED'));
}

// `node ultra-run.mjs prof <file.cpuprofile> [rows]`: where a run's time went, from a profile written by
// `node --cpu-prof ultra-run.mjs ...` (the bench's PROF=1). Self time by function and by file, as a share of busy time.
export function profTop(file, rows = 30) {
  const p = JSON.parse(readFileSync(file, 'utf8')), byId = new Map(p.nodes.map(n => [n.id, n])), self = new Map();
  for (let i = 0; i < p.samples.length; i++) self.set(p.samples[i], (self.get(p.samples[i]) || 0) + (p.timeDeltas[i] || 0));
  const fn = new Map(), fl = new Map(); let busy = 0, all = 0;
  for (const [id, us] of self) { const c = byId.get(id).callFrame; all += us; if (c.functionName === '(idle)') continue; busy += us;
    const f = (c.url || '').split('/').slice(-2).join('/') || '(engine)', k = (c.functionName || '(anon)') + '  ' + f + ':' + (c.lineNumber + 1);
    fn.set(k, (fn.get(k) || 0) + us); fl.set(f, (fl.get(f) || 0) + us); }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, us]) => (us / busy * 100).toFixed(1).padStart(5) + ' %  ' + (us / 1000).toFixed(0).padStart(7) + ' ms  ' + k.slice(0, 110)).join('\n');
  console.log('busy ' + (busy / 1000).toFixed(0) + ' ms of ' + (all / 1000).toFixed(0) + ' ms\n\nBY FILE\n' + top(fl, 16) + '\n\nBY FUNCTION\n' + top(fn, +rows));
}
