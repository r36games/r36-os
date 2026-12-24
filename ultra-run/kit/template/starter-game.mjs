// Checked-against: games/demo (a whole game in raw WebGL2, about 600 lines) and the two older games' settings files.
// None is a small starting point for a three.js game, which is what most makers will write. This is the starter:
// the smallest complete game that follows every rule in kit/FOR-AI-BUILDERS.md. Copy the folder, rename it, and
// replace the parts marked REPLACE. It runs unchanged in a desktop browser and in ultra-run.
// What is here: a three.js scene, keys and sticks, a fixed-step rule loop, one readout on a layer canvas, one sound
// made in code, saved best score, stick lights, pause, and the test hooks the kit's tools read.
import * as THREE from 'three';
import {uqa} from './uqa.mjs';

const Q = new URLSearchParams(location.search), ULTRA = !!window.ULTRA;      /* ultra-run sets window.ULTRA */
const lights = (name, ms) => { if (window.ultraLights) window.ultraLights(name, ms); };

// ---- the picture ----
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({canvas, antialias: false, powerPreference: 'high-performance'});
if (ULTRA) window.__r = renderer;       /* the runtime's pacer calls __r.setPixelRatio(share) to soften the picture when frames run late */
else renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x101826);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100); camera.position.set(0, 0, 12);
scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x202030, 1.2));
const sun = new THREE.DirectionalLight(0xfff0d0, 1.6); sun.position.set(3, 5, 4); scene.add(sun);
// REPLACE: your world. Make every mesh and material here, before play starts, never during it.
const ship = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 5), new THREE.MeshLambertMaterial({color: 0xffc24a, flatShading: true}));
const gem = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 0), new THREE.MeshLambertMaterial({color: 0x6fe3ff, flatShading: true}));
scene.add(ship, gem);

// ---- the readout: a 2D canvas marked data-ultra-layer, placed by its inline style ----
const hud = document.createElement('canvas'), hx = hud.getContext('2d');
hud.setAttribute('data-ultra-layer', 'hud'); hud.id = 'hud'; document.body.appendChild(hud);
let hudSig = '';
function drawHud() {
  const sig = score + '|' + best + '|' + paused;
  if (sig === hudSig) return;                 /* draw only when the words change: each draw sends the layer to the chip again */
  hudSig = sig; hx.clearRect(0, 0, hud.width, hud.height);
  hx.fillStyle = 'rgba(8,12,20,.6)'; hx.fillRect(0, 0, hud.width, hud.height);
  hx.fillStyle = '#f4f1e8'; hx.textBaseline = 'middle'; hx.font = '700 ' + Math.round(hud.height * 0.5) + 'px "DejaVu Sans", Verdana, sans-serif';
  hx.fillText(paused ? 'PAUSED' : 'GEMS ' + score + '   BEST ' + best, hud.height * 0.3, hud.height / 2);
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight, u = Math.min(w, h) / 720;      /* sizes are written for a 720-high screen */
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  hud.width = Math.round(330 * u); hud.height = Math.round(44 * u); hudSig = '';
  hud.setAttribute('style', `position:fixed;left:${Math.round(14 * u)}px;top:${Math.round(14 * u)}px;width:${hud.width}px`);
}
window.addEventListener('resize', resize);

// ---- sound: no sound files and no oscillator nodes; a tone is written into a buffer once and played ----
let audio = null, ping = null;
function startSound() {
  if (audio) return;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  audio = new AC(); ping = audio.createBuffer(1, 8000, 22050);
  const d = ping.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.sin(i * 0.25) * Math.exp(-i / 1800) * 0.4;
}
function play(buffer, rate = 1) { if (!audio) return; const s = audio.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate; s.connect(audio.destination); s.start(); }

// ---- saved data ----
let best = +(localStorage.getItem('starter-best') || 0), score = 0, paused = false;

// ---- input: pad buttons arrive as keys; the sticks through the Gamepad API when the console offers them ----
const held = Object.create(null);
window.addEventListener('keydown', e => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k.startsWith('Arrow') || k === ' ' || k.startsWith('Page')) e.preventDefault();
  if (e.repeat) return;
  held[k] = true; startSound();
  if (k === 'Escape') { paused = !paused; lights(paused ? 'menu' : 'play'); }      /* START on the console */
});
window.addEventListener('keyup', e => { held[e.key.length === 1 ? e.key.toLowerCase() : e.key] = false; });
function steer(out) {
  let x = (held.ArrowRight || held.d ? 1 : 0) - (held.ArrowLeft || held.a ? 1 : 0), y = (held.w || held.ArrowUp || held.PageUp ? 1 : 0) - (held.s || held.ArrowDown || held.PageDown ? 1 : 0);
  const pads = navigator.getGamepads ? navigator.getGamepads() : null, pad = pads && (pads[0] || pads[1]);
  if (pad) { const sx = pad.axes[0] || 0, sy = (pad.buttons[7] ? pad.buttons[7].value : 0) - (pad.buttons[6] ? pad.buttons[6].value : 0) - (pad.axes[1] || 0); if (Math.abs(sx) > 0.1) x = sx; if (Math.abs(sy) > 0.1) y = Math.max(-1, Math.min(1, sy)); }
  out.x = x; out.y = y;
}

// ---- the rules: a fixed step, the same at any frame rate ----  REPLACE with your game
const STEP = 1 / 60, pos = {x: 0, y: 0}, dir = {x: 0, y: 0};
let seed = 7; const rand = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
function moveGem() { gem.position.set((rand() - 0.5) * 9, (rand() - 0.5) * 9, 0); }
function step() {
  pos.x = Math.max(-5, Math.min(5, pos.x + dir.x * 7 * STEP)); pos.y = Math.max(-5, Math.min(5, pos.y + dir.y * 7 * STEP));
  if (Math.hypot(pos.x - gem.position.x, pos.y - gem.position.y) < 0.9) {
    score++; if (score > best) { best = score; localStorage.setItem('starter-best', String(best)); }
    moveGem(); play(ping, 1 + (score % 8) * 0.12); lights('got', 250);
  }
}

// ---- the loop ----
let last = 0, acc = 0, frames = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (t - last) / 1000); last = t; frames++;
  drawHud();
  if (paused) return;                                  /* paused: no rules, no drawing, so the console cools */
  steer(dir);
  acc = Math.min(acc + dt, 0.04);                      /* after a stall, catch up at most 0.04 s (METHODS M3) */
  while (acc >= STEP) { step(); acc -= STEP; }
  ship.position.set(pos.x, pos.y, 0); ship.rotation.z = -dir.x * 0.5; gem.rotation.y += dt * 2;
  renderer.render(scene, camera);
}

// ---- test hooks: ?qa shows the state; ?ultrastats prints the frame's load every 5 s for kit/ultra_pc_test.mjs ----
if (Q.has('qa')) window.starterQA = {read: () => ({score, best, paused, frames, x: +pos.x.toFixed(2), y: +pos.y.toFixed(2)})};
// KEEP, with your own player and modes: the behaviour-QA recorder (only runs with ?uqa=1). Every value must come from the game itself.
uqa.attach({player: () => ({p: [pos.x, pos.y, 0]}), camera, state: () => paused ? 'pause' : 'play', progress: () => score, stick: true});
if (Q.has('ultrastats')) setInterval(() => console.log('[ultra-stats] ' + JSON.stringify({calls: renderer.info.render.calls, tris: renderer.info.render.triangles})), 5000);

resize(); moveGem(); lights('play');
/* standard v5: the shared loader (shell/ultra-load.mjs, this page's entry) shows the splash and the bar; prewarm builds
   every shader and uploads every texture behind it, then play starts and raises #ultra-playing. A game with the shell
   calls shell.title() / shell.play() instead, which do the last two lines itself. */
const LD = window.ultraLoader;
if (LD) await LD.prewarm(renderer, scene, camera); else renderer.compile(scene, camera);
if (LD) { LD.done(); LD.playing(true); }
requestAnimationFrame(t => { last = t; frame(t); });
