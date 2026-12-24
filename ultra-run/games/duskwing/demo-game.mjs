// Neither is a whole game
// written for ultra-run from the start. DUSKWING is that worked example: glide a paper wing down a canyon at dusk,
// thread the rings, stay off the rock, 90 seconds a run. This file is the loop, the input, the rules, the screens and
// the saved data; the drawing kit is demo-gl.mjs, the world demo-world.mjs, sound demo-sound.mjs, readouts demo-hud.mjs.
// It runs unchanged in a desktop browser (open index.html from any web server) and in ultra-run.
//
// What it shows of the runtime, and where:
//   3D drawing      raw WebGL2, 6 draw calls and about 20,000 triangles a frame (see render)
//   sound           made as numbers into buffers, played through Web Audio (demo-sound.mjs)
//   the controls    kit/controls: the flight layout every flying game shares; the game asks for jobs, never for buttons (see input)
//   stick lights    window.ultraLights?.(name, ms); the names are in ultra-game.json (lights)
//   saved data      localStorage (load, store)
//   readouts, menus 2D canvases marked data-ultra-layer (demo-hud.mjs)
//   back to the console menu: location.href = '/' ends the game in ultra-run (quit)
import {program, mesh, draw, drawInstanced, stats, mat4, perspective, lookAt, multiply, place} from './demo-gl.mjs';
import * as W from './demo-world.mjs';
import {makeSound} from './demo-sound.mjs';
import {makeHud} from './demo-hud.mjs';
import {createControls} from './kit/controls/index.mjs';
import {uqa} from './uqa.mjs';

const Q = new URLSearchParams(location.search), ULTRA = !!window.ULTRA;   /* window.ULTRA is set by ultra-run only */
const canvas = document.getElementById('view');
const gl = canvas.getContext('webgl2', {antialias: false, alpha: false, depth: true, powerPreference: 'high-performance'});
if (!gl) throw new Error('DUSKWING needs WebGL2');
const hud = makeHud(), sound = makeSound();
const lights = (name, ms) => { if (window.ultraLights) window.ultraLights(name, ms); };

// ---- saved data: one small JSON string in localStorage (ultra-run keeps it in a file per game on the card) ----
const SAVE = 'duskwing-save';
const saved = (() => { try { return Object.assign({best: 0, sound: true, runs: 0}, JSON.parse(localStorage.getItem(SAVE) || '{}')); } catch { return {best: 0, sound: true, runs: 0}; } })();
const store = () => { try { localStorage.setItem(SAVE, JSON.stringify(saved)); } catch {} };

// ---- programs ----
const WRAP = `float wrapZ(float z){return mod(z-uCam.z+${(W.L / 2).toFixed(1)},${W.L.toFixed(1)})-${(W.L / 2).toFixed(1)};}
float haze(float dz){float f=clamp((-dz-70.0)/250.0,0.0,1.0);return f*(2.0-f);}`;
const PLAIN = 'in vec4 vCol;out vec4 o;void main(){o=vCol;}';
const land = program(gl, `uniform mat4 uVP;uniform vec3 uCam,uFog;in vec3 aPos;in vec4 aCol;out vec4 vCol;${WRAP}
void main(){float dz=wrapZ(aPos.z);vCol=vec4(mix(aCol.rgb,uFog,haze(dz)),1.0);gl_Position=uVP*vec4(aPos.xy,uCam.z+dz,1.0);}`, PLAIN, ['aPos', 'aCol'], ['uVP', 'uCam', 'uFog']);
const ring = program(gl, `uniform mat4 uVP;uniform vec3 uCam,uFog;uniform float uTime,uNextZ;in vec3 aPos,aNrm;in vec4 iRing;out vec4 vCol;${WRAP}
void main(){float st=iRing.w,age=uTime-st,taken=step(0.0,st),sc=${W.RING_R.toFixed(1)}*(1.0+taken*age*1.6);
float a=taken>0.5?max(0.0,0.8-age*3.2):(st<-1.5?0.22:1.0);float dz=wrapZ(iRing.z);
vec3 p=vec3(iRing.xy+aPos.xy*sc,uCam.z+dz+aPos.z*sc);
vec3 c=(abs(iRing.z-uNextZ)<0.5&&taken<0.5)?mix(vec3(1.0,0.8,0.4),vec3(1.0,1.0,0.92),0.5+0.5*sin(uTime*9.0)):vec3(1.0,0.6,0.2);
c=mix(c,vec3(1.0),taken*0.7)*(0.72+0.28*abs(aNrm.z));vCol=vec4(mix(c,uFog,haze(dz)*0.85),a);gl_Position=a>0.0?uVP*vec4(p,1.0):vec4(2.0,2.0,2.0,1.0);}`, PLAIN, ['aPos', 'aNrm', 'iRing'], ['uVP', 'uCam', 'uFog', 'uTime', 'uNextZ']);
const spire = program(gl, `uniform mat4 uVP;uniform vec3 uCam,uFog,uSun;in vec3 aPos,aNrm;in vec4 iSp;out vec4 vCol;${WRAP}
void main(){float dz=wrapZ(iSp.z),r=iSp.w*0.14;vec3 p=vec3(iSp.x+aPos.x*r,iSp.y+aPos.y*iSp.w,uCam.z+dz+aPos.z*r);
vec3 n=normalize(vec3(aNrm.x,aNrm.y*0.14,aNrm.z));
vec3 c=vec3(0.42,0.24,0.27)*(vec3(0.42,0.30,0.62)+vec3(1.6,0.85,0.4)*max(dot(n,uSun),0.0)+vec3(0.25,0.2,0.45)*max(n.y,0.0));
vCol=vec4(mix(c,uFog,haze(dz)),1.0);gl_Position=uVP*vec4(p,1.0);}`, PLAIN, ['aPos', 'aNrm', 'iSp'], ['uVP', 'uCam', 'uFog', 'uSun']);
const craftP = program(gl, `uniform mat4 uVP,uModel;uniform float uGlow;in vec3 aPos,aNrm,aCol;out vec4 vCol;
void main(){vec3 n=mat3(uModel)*aNrm;float l=0.42+0.68*abs(dot(n,vec3(0.2,0.88,0.43)));
vCol=vec4(aCol*l+vec3(0.3,0.9,1.0)*uGlow,1.0);gl_Position=uVP*uModel*vec4(aPos,1.0);}`, PLAIN, ['aPos', 'aNrm', 'aCol'], ['uVP', 'uModel', 'uGlow']);
const trailP = program(gl, `uniform mat4 uVP;uniform vec3 uTint;in vec4 aPos;out vec4 vCol;
void main(){vCol=vec4(uTint*aPos.w,1.0);gl_Position=uVP*vec4(aPos.xyz,1.0);}`, PLAIN, ['aPos'], ['uVP', 'uTint']);
const sky = program(gl, `uniform vec3 uR,uU,uF;uniform vec2 uTan;out vec3 vDir;
void main(){vec2 c=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2))*2.0-1.0;vDir=uF+uR*c.x*uTan.x+uU*c.y*uTan.y;gl_Position=vec4(c,1.0,1.0);}`,
  `precision highp float;uniform vec3 uSun,uFog;in vec3 vDir;out vec4 o;
void main(){vec3 d=normalize(vDir);float t=d.y;vec3 c=mix(uFog,vec3(0.66,0.25,0.42),smoothstep(0.0,0.2,t));c=mix(c,vec3(0.11,0.07,0.25),smoothstep(0.14,0.62,t));
float s=max(dot(d,uSun),0.0),s4=s*s*s*s,s16=s4*s4*s4*s4;c+=vec3(1.0,0.62,0.28)*(s16*s16*s16*0.45+s16*0.12)+vec3(1.0,0.96,0.85)*smoothstep(0.9988,0.9993,s);o=vec4(c,1.0);}`, [], ['uR', 'uU', 'uF', 'uTan', 'uSun', 'uFog']);

// ---- the world, made once ----
const F = gl.FLOAT;
const course = W.buildCourse();
const landM = mesh(gl, [{data: W.buildLand(), stride: 16, layout: [[0, 3, F, false, 0], [1, 4, gl.UNSIGNED_BYTE, true, 12]]}]);
const ringVerts = W.buildRing(), spireVerts = W.buildSpire(), craftVerts = W.buildCraft();
const ringM = mesh(gl, [{data: ringVerts, stride: 24, layout: [[0, 3, F, false, 0], [1, 3, F, false, 12]]}, {data: course.rings, dynamic: true, stride: 16, layout: [[2, 4, F, false, 0, 1]]}]);
const spireM = mesh(gl, [{data: spireVerts, stride: 24, layout: [[0, 3, F, false, 0], [1, 3, F, false, 12]]}, {data: course.spireData, stride: 16, layout: [[2, 4, F, false, 0, 1]]}]);
const craftM = mesh(gl, [{data: craftVerts, stride: 36, layout: [[0, 3, F, false, 0], [1, 3, F, false, 12], [2, 3, F, false, 24]]}]);
const TRAIL = 10, trailData = new Float32Array(2 * TRAIL * 6 * 4), tips = new Float32Array(2 * (TRAIL + 1) * 3);
const trailM = mesh(gl, [{data: trailData, dynamic: true, stride: 16, layout: [[0, 4, F, false, 0]]}]);
const skyM = {vao: gl.createVertexArray()};

// ---- screen size and sharpness ----
// In a browser the picture follows the window. In ultra-run the runtime may ask for a softer picture when frames run
// late: it calls window.__r.setPixelRatio(share). (That name comes from the runtime's pacer as built on 11 Dec 2026.)
let res = ULTRA ? 1 : Math.min(window.devicePixelRatio || 1, 2), VW = 720, VH = 720, fov = 1.08;
const proj = mat4(), view = mat4(), vp = mat4(), model = mat4(), camR = new Float32Array(3), camU = new Float32Array(3), camF = new Float32Array(3);
function resize() {
  VW = window.innerWidth; VH = window.innerHeight;
  canvas.width = Math.max(1, Math.round(VW * res)); canvas.height = Math.max(1, Math.round(VH * res));
  hud.layout(VW, VH);
}
if (ULTRA) window.__r = {setPixelRatio: r => { if (r !== res) { res = r; canvas.width = Math.max(1, Math.round(VW * res)); canvas.height = Math.max(1, Math.round(VH * res)); } }};
window.addEventListener('resize', resize);

// ---- the game's state ----
const RUN_SECONDS = 90, STEP = 1 / 120;
let mode = 'title', pick = 0, camClose = false;
let S = 0, x = 0, y = 12, vx = 0, vy = 0, speed = 40, bank = 0, nose = 0, combo = 0, score = 0, boost = 0, boostT = 0, hurtT = 0, shake = 0, timeLeft = RUN_SECONDS;
let ringN = 0, ringsDirty = false, clock = 0, toastT = 0, newBest = false, acc = 0, last = 0, skip = 0, frames = 0;
let braking = 0, boosts = 0, threaded = 0, glance = 0, peek = 0;

function reset(playing) {
  S = 0; x = W.centre(0); y = W.height(x, 0) + 10; vx = vy = 0; speed = 40; combo = 0; score = 0; boost = 0; boostT = 0; hurtT = 0; shake = 0; timeLeft = RUN_SECONDS; ringN = 0; newBest = false; glance = peek = 0;
  for (let i = 0; i < W.RINGS; i++) course.rings[i * 4 + 3] = -1;
  ringsDirty = true;
  for (let i = 0; i <= TRAIL; i++) pushTips();
  if (playing) { mode = 'fly'; hud.hideMenu(); hud.toast('GO'); toastT = 1; lights('fly'); } else hud.hideFlying();
}
function say(words, colour, seconds = 0.9) { hud.toast(words, colour); toastT = seconds; }

function scrape(push) {
  hurtT = 1; shake = 0.5; speed *= 0.6; vy = 9; if (push) vx = push;
  if (mode !== 'fly') return;
  if (combo > 2) say('COMBO LOST', '#ff7a5c'); combo = 0;
  sound.play('thump'); lights('scrape', 500);
}

// One step of the rules, 120 times a second whatever the frame rate. ax, ay: steer and climb, each -1 to 1.
function step(ax, ay) {
  const dt = STEP, flying = mode === 'fly';
  clock += dt;
  if (boostT > 0) boostT -= dt; if (hurtT > 0) hurtT -= dt;
  const was = speed, brake = flying && C.down('slow');
  speed += ((40 + Math.min(24, combo * 1.4) + (boostT > 0 ? 28 : 0)) * (brake ? 0.6 : 1) - speed) * dt * 2.2;
  braking = brake && speed < was ? 1 : 0;
  if (CHECK) boost = 1;
  S += speed * dt;
  vx += (ax * 30 - vx) * dt * 7; vy += (ay * 20 - vy) * dt * 7;
  x += vx * dt; y += vy * dt;
  pushTips();                                   /* a trail point every step, so the trails are the same length at any frame rate */
  const z = -S, mid = W.centre(z);
  if (x > mid + 30) { x = mid + 30; vx = Math.min(vx, 0); } else if (x < mid - 30) { x = mid - 30; vx = Math.max(vx, 0); }
  if (y > 34) { y = 34; vy = Math.min(vy, 0); }
  const ground = W.height(x, z) + 1.1;
  if (y < ground) { y = ground; if (hurtT <= 0) scrape(0); else vy = Math.max(vy, 4); }
  // the nearest rock spire
  const j = Math.round(S / W.RING_GAP), sp = course.spires[j % W.RINGS];
  if (sp && hurtT <= 0) {
    const along = S - j * W.RING_GAP, up = (y - sp.base) / sp.h;
    if (up < 1 && Math.abs(along) < sp.r + 0.6 && Math.abs(x - sp.x) < sp.r * (1 - up) + 0.8) scrape(x < sp.x ? -16 : 16);
  }
  // the next ring
  if (S >= ringN * W.RING_GAP + W.RING_GAP / 2) {
    const i = ringN % W.RINGS, d = Math.hypot(x - course.rings[i * 4], y - course.rings[i * 4 + 1]);
    if (d < W.RING_R) {
      course.rings[i * 4 + 3] = clock;
      if (flying) {
        threaded++; combo++; boost = Math.min(1, boost + 0.25);
        const mult = 1 + Math.min(7, Math.floor(combo / 3)), perfect = d < 1.5, pts = 100 * mult * (perfect ? 2 : 1) * (boostT > 0 ? 2 : 1);
        score += pts; say((perfect ? 'PERFECT +' : '+') + pts, perfect ? '#fff4e6' : '#ffc24a');
        sound.play('chime', (combo - 1) % 10, perfect ? 1 : 0.8); lights('ring', 220);
      }
    } else {
      course.rings[i * 4 + 3] = -2;
      if (flying) { if (combo > 2) say('COMBO LOST', '#ff7a5c'); combo = 0; sound.play('miss'); }
    }
    ringN++; course.rings[((ringN + 20) % W.RINGS) * 4 + 3] = -1; ringsDirty = true;
  }
  if (flying) { timeLeft -= dt; if (timeLeft <= 0) finish(); }
}

// The test player: it flies the title screen, and plays a whole run when the address has ?bot (used by the kit's tests).
function bot(out) {
  const i = ringN % W.RINGS, j = Math.round((S + 8) / W.RING_GAP), sp = course.spires[j % W.RINGS];
  let ax = (course.rings[i * 4] - x) / 7, ay = (course.rings[i * 4 + 1] - y) / 4;
  if (sp && Math.abs(S + 8 - j * W.RING_GAP) < 14 && y < sp.base + sp.h && Math.abs(x - sp.x) < sp.r + 2.5) ax = x < sp.x ? -1 : 1;
  out[0] = Math.max(-1, Math.min(1, ax)); out[1] = Math.max(-1, Math.min(1, ay));
}

function finish() {
  mode = 'result'; pick = 0; glance = peek = 0; saved.runs++; newBest = score > saved.best; if (newBest) saved.best = score; store();
  hud.hideFlying(); lights(newBest ? 'best' : 'end', newBest ? 5000 : 1500); if (newBest) sound.play('chime', 9);
}
function quit() { location.href = '/'; }      /* in ultra-run, leaving the page ends the game and the console's menu returns */

// ---- input ----
// Playing: ask the shared controls for jobs ("main", "slow"), never for a button or a key. words are what each job is called in this
// game; a job with no use here (a second weapon, a roll) is left out. The controls picture and the buttons all come from this.
const CHECK = Q.has('check');                    /* the controls check only: the bar stays full and a boost is short, so every button can be tried */
const C = createControls({type: 'flight', title: 'DUSKWING', words: {main: 'Boost', slow: 'Air brake'}, sticks: {look: 'Look around', select: 'Near or far view'}, probe});
// What the game really did, for that check: never the buttons themselves. target is the next ring, as an angle from where the wing is heading.
function probe() {
  const i = (ringN % W.RINGS) * 4, ahead = Math.max(4, ringN * W.RING_GAP - S);
  return {yaw: glance, speed, hits: threaded, aimWith: 'L', noAim: true, roles: {main: boosts, slow: braking, info: camClose ? 1 : 0},
    target: {yaw: Math.atan2(course.rings[i] - x, ahead) - Math.atan2(vx, speed), pitch: Math.atan2(course.rings[i + 1] - y, ahead) - Math.atan2(vy, speed)}};
}
const input = new Float32Array(2);
function readInput(out, dt) {
  C.frame(dt);
  out[0] = C.move.x; out[1] = C.climb;           /* climb: pulling the stick back is up, unless the player flipped it */
  const ease = Math.min(1, dt * 10); glance += (C.view.x - glance) * ease; peek += (C.view.y - peek) * ease;   /* looking around, and back */
  if (C.took('info')) camClose = !camClose;
  if (boost >= 1 && boostT <= 0 && C.took('main', C.feel.buffer)) { boosts++; boost = 0; boostT = CHECK ? 0.3 : 2.2; sound.play('rush'); lights('boost', 2200); say('BOOST', '#7ff3ff', 0.7); }
}

// Menus: the D-pad and both sticks arrive as arrow or page keys, A as Enter, B as a space, START as Escape.
const flipped = () => !!(window.ultraSettings ? window.ultraSettings.get('controls') : JSON.parse(localStorage.getItem('ultra-controls') || '{}')).invertY;
function flipClimb() { const v = !flipped(); if (window.ultraSettings) window.ultraSettings.setControl('invertY', v); else localStorage.setItem('ultra-controls', JSON.stringify({invertY: v})); }
function menuItems() {
  if (mode === 'title') return ['FLY', 'SOUND: ' + (saved.sound ? 'ON' : 'OFF')].concat(ULTRA ? ['CONSOLE MENU'] : []);
  if (mode === 'pause') return ['RESUME', 'RESTART', 'CONTROLS', 'CLIMB: ' + (flipped() ? 'PUSH UP' : 'PULL BACK'), 'END RUN'];
  return ['FLY AGAIN', 'TITLE'];
}
function choose(item) {
  if (item === 'FLY' || item === 'FLY AGAIN' || item === 'RESTART') reset(true);
  else if (item.startsWith('SOUND')) { saved.sound = !saved.sound; store(); sound.start(saved.sound); }
  else if (item.startsWith('CLIMB')) flipClimb();
  else if (item === 'CONTROLS') mode = 'controls';
  else if (item === 'CONSOLE MENU') quit();
  else if (item === 'RESUME') { mode = 'fly'; hud.hideMenu(); lights('fly'); }
  else if (item === 'END RUN' || item === 'TITLE') { mode = 'title'; pick = 0; reset(false); lights('menu'); }
}
const BACK = {pause: 'RESUME', result: 'TITLE'};
window.addEventListener('keydown', e => {
  const k = e.key;
  if (k.startsWith('Arrow') || k === ' ' || k === 'Tab' || k.startsWith('Page')) e.preventDefault();
  if (e.repeat) return;
  sound.start(saved.sound);                      /* the first key press is what lets a browser start sound */
  if (mode === 'fly') { if (k === 'Escape' && !C.intro.up) { mode = 'pause'; pick = 0; hud.hideFlying(); lights('menu'); } return; }
  if (mode === 'controls') { mode = 'pause'; return; }
  const n = menuItems().length;
  if (k === 'ArrowUp' || k === 'PageUp') pick = (pick + n - 1) % n;
  else if (k === 'ArrowDown' || k === 'PageDown') pick = (pick + 1) % n;
  else if (k === 'Enter') choose(menuItems()[pick]);
  else if ((k === ' ' || k === 'Escape') && BACK[mode]) choose(BACK[mode]);
});

// ---- drawing ----
function pushTips() {      /* the two wing tips, newest first, for the trails */
  tips.copyWithin(6, 0, tips.length - 6);
  const c = Math.cos(bank), s = Math.sin(bank);
  tips[0] = x - 1.75 * c; tips[1] = y - 1.75 * s + 0.2; tips[2] = -S + 1.05; tips[3] = x + 1.75 * c; tips[4] = y + 1.75 * s + 0.2; tips[5] = -S + 1.05;
}
function buildTrail() {
  let o = 0;
  for (let side = 0; side < 2; side++) for (let i = 0; i < TRAIL; i++) {
    const a = (i * 2 + side) * 3, b = a + 6, fa = 1 - i / TRAIL, fb = 1 - (i + 1) / TRAIL, h = 0.07;
    const ax = tips[a], ay = tips[a + 1], az = tips[a + 2], bx = tips[b], by = tips[b + 1], bz = tips[b + 2];
    trailData[o++] = ax; trailData[o++] = ay - h; trailData[o++] = az; trailData[o++] = fa;
    trailData[o++] = bx; trailData[o++] = by - h; trailData[o++] = bz; trailData[o++] = fb;
    trailData[o++] = bx; trailData[o++] = by + h; trailData[o++] = bz; trailData[o++] = fb;
    trailData[o++] = ax; trailData[o++] = ay - h; trailData[o++] = az; trailData[o++] = fa;
    trailData[o++] = bx; trailData[o++] = by + h; trailData[o++] = bz; trailData[o++] = fb;
    trailData[o++] = ax; trailData[o++] = ay + h; trailData[o++] = az; trailData[o++] = fa;
  }
}
let shakeSeed = 1; const jitter = () => { shakeSeed = shakeSeed * 16807 % 2147483647; return shakeSeed / 1073741823.5 - 1; };

function render() {
  const z = -S, boosting = boostT > 0;
  // the camera sits behind and above the wing and never goes under the land
  // glance and peek: the right stick swings it round the wing; it springs back when the stick is let go
  const back = camClose ? 6 : 9.5, side = -vx * 0.05, gc = Math.cos(glance), gs = Math.sin(glance);
  const cx = x + side * gc - back * gs + jitter() * shake, cz = z + back * gc + side * gs;
  const cy = Math.max(y + (camClose ? 1.6 : 3) - peek * 3 + jitter() * shake, W.height(cx, cz) + 1.5);
  fov += ((boosting ? 1.25 : 1.08) - fov) * 0.08;
  perspective(proj, fov, canvas.width / canvas.height, 0.5, 600);
  lookAt(view, cx, cy, cz, x + 16 * gs, y + 0.8 + peek * 4, z - 16 * gc, -bank * 0.22, camR, camU, camF);
  multiply(vp, proj, view);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE);

  // 1. the land: one buffer, only the rows near the wing (two calls where the loop wraps round)
  gl.useProgram(land.p); gl.uniformMatrix4fv(land.u.uVP, false, vp); gl.uniform3f(land.u.uCam, cx, cy, cz); gl.uniform3fv(land.u.uFog, W.FOG);
  const ROWS_SHOWN = 112, first = ((Math.floor(S / W.CELL) - 6) % W.ROWS + W.ROWS) % W.ROWS, n1 = Math.min(ROWS_SHOWN, W.ROWS - first);
  draw(gl, landM, first * W.VERTS_PER_ROW, n1 * W.VERTS_PER_ROW);
  if (n1 < ROWS_SHOWN) draw(gl, landM, 0, (ROWS_SHOWN - n1) * W.VERTS_PER_ROW);

  // 2. every rock spire in one call
  gl.useProgram(spire.p); gl.uniformMatrix4fv(spire.u.uVP, false, vp); gl.uniform3f(spire.u.uCam, cx, cy, cz); gl.uniform3fv(spire.u.uFog, W.FOG); gl.uniform3fv(spire.u.uSun, W.SUN);
  drawInstanced(gl, spireM, spireVerts.length / 6, course.spireData.length / 4);

  // 3. the wing
  gl.disable(gl.CULL_FACE);
  gl.useProgram(craftP.p); gl.uniformMatrix4fv(craftP.u.uVP, false, vp); gl.uniformMatrix4fv(craftP.u.uModel, false, place(model, x, y, z, 0, nose, bank)); gl.uniform1f(craftP.u.uGlow, boosting ? 0.35 : hurtT > 0 ? -0.25 : 0);
  draw(gl, craftM, 0, craftVerts.length / 9);

  // 4. the sky last, only where nothing else was drawn (it is the most costly pixel on the screen)
  gl.depthMask(false);
  gl.useProgram(sky.p); gl.uniform3fv(sky.u.uR, camR); gl.uniform3fv(sky.u.uU, camU); gl.uniform3fv(sky.u.uF, camF);
  const th = Math.tan(fov / 2); gl.uniform2f(sky.u.uTan, th * canvas.width / canvas.height, th); gl.uniform3fv(sky.u.uSun, W.SUN); gl.uniform3fv(sky.u.uFog, W.FOG);
  gl.bindVertexArray(skyM.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); stats.calls++; stats.tris++;

  // 5. every ring in one call; the ring data is sent again only when a ring changed
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(ring.p); gl.uniformMatrix4fv(ring.u.uVP, false, vp); gl.uniform3f(ring.u.uCam, cx, cy, cz); gl.uniform3fv(ring.u.uFog, W.FOG); gl.uniform1f(ring.u.uTime, clock); gl.uniform1f(ring.u.uNextZ, course.rings[(ringN % W.RINGS) * 4 + 2]);
  if (ringsDirty) { ringsDirty = false; gl.bindBuffer(gl.ARRAY_BUFFER, ringM.buffers[1]); gl.bufferData(gl.ARRAY_BUFFER, course.rings, gl.DYNAMIC_DRAW); }
  drawInstanced(gl, ringM, ringVerts.length / 6, W.RINGS);

  // 6. the wing-tip trails: a small buffer rewritten whole each frame (a whole rewrite does not stall the driver)
  buildTrail();
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.useProgram(trailP.p); gl.uniformMatrix4fv(trailP.u.uVP, false, vp);
  if (boosting) gl.uniform3f(trailP.u.uTint, 0.3, 0.85, 1.0); else gl.uniform3f(trailP.u.uTint, 0.9, 0.5, 0.25);
  gl.bindBuffer(gl.ARRAY_BUFFER, trailM.buffers[0]); gl.bufferData(gl.ARRAY_BUFFER, trailData, gl.DYNAMIC_DRAW);
  draw(gl, trailM, 0, 2 * TRAIL * 6);
  gl.depthMask(true); gl.disable(gl.BLEND);
  stats.frames++;
}

function drawMenu() {
  if (mode === 'controls') { hud.picture('CONTROLS', C); return; }
  const items = menuItems(), keys = C.source === 'keys' ? 'ENTER: CHOOSE    SPACE: BACK' : 'A: CHOOSE    B: BACK';
  if (mode === 'title') hud.menu('DUSKWING', ['BEST ' + saved.best, 'Thread the rings. Stay off the rock.', 'Three in a row lifts the multiplier. Four rings fill a boost.'], items, pick, keys);
  else if (mode === 'pause') hud.menu('PAUSED', ['SCORE ' + score, Math.ceil(timeLeft) + ' seconds left'], items, pick, keys);
  else hud.menu(newBest ? 'NEW BEST' : 'RUN OVER', ['SCORE ' + score, 'BEST ' + saved.best, 'RUNS FLOWN ' + saved.runs], items, pick, keys);
}

// ---- the loop ----
const BOT = Q.has('bot');
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (t - last) / 1000); last = t; frames++;
  if (mode === 'pause' || mode === 'controls') { drawMenu(); return; }   /* paused: nothing moves, nothing is drawn */
  if (mode === 'fly') {                                               /* the controls picture on the first flight: the run waits under it */
    C.intro.start();
    if (C.intro.frame(dt)) { if (frames % 4 === 1) render(); return; }
  }
  // Menus fly the wing by itself, at a third of the frame rate: an idle screen should not heat the console.
  if (mode !== 'fly' && ++skip % 3) { acc += dt; drawMenu(); return; }
  acc = Math.min(acc + dt, 0.1);                                      /* after a stall, at most 0.1 s is caught up */
  if (mode === 'fly' && !BOT) readInput(input, dt); else bot(input);
  while (acc >= STEP) { step(input[0], input[1]); acc -= STEP; if (mode === 'result') break; }
  bank += (-vx / 30 * 0.6 - bank) * 0.2; nose += (vy / 20 * 0.4 - nose) * 0.2; shake *= 0.9;
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) hud.toast(''); }
  render();
  if (mode === 'fly') { hud.flying(score, 1 + Math.min(7, Math.floor(combo / 3)), combo, timeLeft, boost, boostT > 0, C.source === 'keys' ? 'ENTER' : C.label('main')); sound.wind((speed - 30) / 65, true); }
  else { drawMenu(); sound.wind(0, false); }
}

// ---- for tests: ?qa shows the state, ?ultrastats prints the frame's load every five seconds (the kit's PC test reads it) ----
if (Q.has('qa')) window.demoQA = {read: () => ({mode, score, combo, best: saved.best, runs: saved.runs, S: +S.toFixed(1), x: +x.toFixed(2), y: +y.toFixed(2), timeLeft: +timeLeft.toFixed(1), frames, calls: stats.frames ? stats.calls / stats.frames : 0, tris: stats.frames ? stats.tris / stats.frames : 0})};
if (Q.has('ultrastats')) setInterval(() => { if (stats.frames) console.log('[ultra-stats] ' + JSON.stringify({calls: +(stats.calls / stats.frames).toFixed(1), tris: Math.round(stats.tris / stats.frames)})); stats.calls = stats.tris = stats.frames = 0; }, 5000);

resize(); reset(false); lights('menu');
requestAnimationFrame(t => { last = t; frame(t); });
// the behaviour-QA recorder (only runs with ?uqa=1; attached after the loop so it samples each frame after the update): the wing's real position (x across, y up, S down the canyon) and speeds
uqa.attach({player: () => ({p: [x, y, S], v: [vx, vy, speed]}), state: () => mode === 'fly' ? 'fly' : mode + ':' + pick, playing: ['fly'],
  paused: ['pause', 'controls'], progress: () => score, minY: -50});
