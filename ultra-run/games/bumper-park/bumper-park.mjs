// Checked-against: kit/template/starter-game.mjs (a solo three.js starter with its own pause and no shell) and
// games/dustline (online through the console-only window.ultraNet). BUMPER PARK is the platform's proof game: every menu
// comes from the shared shell (UX-STANDARD.md), online play from the shell's friends flow over Ultra Net (bumper-net.mjs: the
// host-snapshot reference game, 13 Dec 2026).
import * as THREE from 'three';
import {createShell} from './shell/ultra-shell.mjs';

import {AW, AH, R, newCar, stepCar, bump, botInput, stepBots} from './bumper-rules.mjs';
const ULTRA = !!window.ULTRA, COLORS = [0xffb347, 0x6fd3ff, 0x8dd5a0, 0xf48fb1];

// ---- picture ----
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({canvas, antialias: false}); if (ULTRA) window.__r = renderer; else renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0d1b12);
const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 200); camera.position.set(0, 34, 22); camera.lookAt(0, 0, 1);
scene.add(new THREE.HemisphereLight(0xffffff, 0x203020, 1.4)); const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(5, 10, 4); scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(AW, AH), new THREE.MeshLambertMaterial({color: 0x2c6e3f})); floor.rotation.x = -Math.PI / 2; scene.add(floor);
for (const [w, d, x, z] of [[AW + 1, 1, 0, -AH / 2 - 0.5], [AW + 1, 1, 0, AH / 2 + 0.5], [1, AH + 2, -AW / 2 - 0.5, 0], [1, AH + 2, AW / 2 + 0.5, 0]]) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1, d), new THREE.MeshLambertMaterial({color: 0xe8e1c4})); m.position.set(x, 0.5, z); scene.add(m); }
const carMesh = c => { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.8, 20), new THREE.MeshLambertMaterial({color: c})); b.position.y = 0.4;
  const n = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.9), new THREE.MeshLambertMaterial({color: 0x101418})); n.position.set(0, 0.9, -0.5); g.add(b, n); scene.add(g); return g; };
const meshes = COLORS.map(carMesh);

// ---- readout ----
const hud = document.createElement('canvas'), hx = hud.getContext('2d'); hud.id = 'hud'; hud.setAttribute('data-ultra-layer', 'hud'); document.body.appendChild(hud); hud.hidden = true;
let hudSig = '';
function drawHud() { const top = Math.max(best(), bumps), sig = bumps + '|' + top + '|' + (online ? Math.round(online.net.ping) + '|' + (online.net.players.length - 1) : 'solo'); if (sig === hudSig) return; hudSig = sig;
  hx.clearRect(0, 0, hud.width, hud.height); hx.fillStyle = 'rgba(8,12,20,.6)'; hx.fillRect(0, 0, hud.width, hud.height);
  hx.fillStyle = '#f4f1e8'; hx.textBaseline = 'middle'; hx.font = '700 ' + Math.round(hud.height * 0.42) + 'px "DejaVu Sans", Verdana, sans-serif';
  hx.fillText('BUMPS ' + bumps + '   BEST ' + top + (online ? '   ' + ((online.net.players.length - 1) + 1) + ' PLAYING   ' + Math.round(online.net.ping) + ' MS' : ''), hud.height * 0.3, hud.height / 2); }
let shell = null;
// the most bumps in one game, kept in the save: written when a game pauses, ends or the console closes it, and every 10 s of play while it is a new best
const best = () => shell && shell.save ? +shell.save.data.best || 0 : 0;
let keptAt = 0; function keepBest() { keptAt = performance.now(); if (!shell || !shell.save || bumps <= best()) return; shell.save.data.best = bumps; shell.save.write(); }
function resize() { const w = innerWidth, h = innerHeight, u = Math.min(w, h) / 720; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  hud.width = Math.round(520 * u); hud.height = Math.round(50 * u); hud.setAttribute('style', `position:fixed;left:${Math.round(12 * u)}px;top:${Math.round(12 * u)}px;width:${hud.width}px;height:${hud.height}px;`); hudSig = ''; if (shell) shell.resize(); }

// ---- rules: bumper-rules.mjs (fixed 60 Hz step on every device; fair: tiers only change drawing) ----
let me = newCar(0), bots = [], bumps = 0, online = null, acc = 0, last = performance.now();

// ---- online (13 Dec): the Ultra Net host-snapshot pattern in bumper-net.mjs, loaded only when a room starts ----
async function startOnline({net}) {
  const {createBumperNet} = await import('./bumper-net.mjs');
  online = {net, seat: net.seat, game: createBumperNet(net, {newCar, stepCar, bump, botInput}), t0: performance.now()};
  me = online.game.cars()[net.seat]; bots = []; bumps = 0;
  net.on('close', () => { keepBest(); online = null; shell.title(); }); }
function others() { if (!online) return bots; return online.game.cars().filter(c => c.seat !== online.seat); }

// ---- shell: every menu, pause, settings, saves and the online flow ----
shell = createShell({id: 'bumper-park', title: 'BUMPER PARK', version: '1.0.8', credits: ['BUMPER PARK', 'Made with the Ultra kit'],
  controls: [['Steer', 'Left stick or D-pad'], ['Go', 'Up or right trigger'], ['Brake', 'Down or left trigger'], ['Pause', 'START']],
  save: {defaults: () => ({best: 0})}, onPause: keepBest,
  onNew: () => { keepBest(); online = null; me = newCar(0); bots = [1, 2, 3].map(newCar); bumps = 0; hud.hidden = false; },
  online: {game: 'bumper-park', ver: '1', maxPlayers: 4, title: 'BUMPER PARK', onStart: o => { startOnline(o); hud.hidden = false; }},
  onQuit: () => { keepBest(); if (online) online.net.close(); online = null; }, onTitle: () => { keepBest(); hud.hidden = true; }});
window.addEventListener('resize', resize); resize(); window.addEventListener('pagehide', keepBest);
shell.loading(1);
// PLAY TOGETHER (console lobby) started this game in a room: straight into that room (Ultra Net, 13 Dec)
if (window.ultraNet && window.ultraNet.session) import('./shell/net.mjs').then(({openSession}) => openSession({game: 'bumper-park'}))
  .then(net => { startOnline({net}); shell.play ? shell.play(() => { hud.hidden = false; }) : (hud.hidden = false); }, () => shell.title());
else setTimeout(() => shell.title(), 300);

// test door: tools read the state of the game (kit/FOR-AI-BUILDERS.md)
window.bumperQA = {read: () => ({screen: shell.screen, menu: shell.menu ? (shell.menu.title || shell.menu.kind || 'menu') : null, items: shell.menu && (shell.menu.items || []).map(i => i.label),
  me, bumps, best: best(), fps: window.bumperFps, code: shell.online.state.code, msg: shell.online.state.msg,
  online: online && {seat: online.seat, host: online.net.isHost, ping: online.net.ping, sent: online.game.sent, received: online.game.received}, others: others()})};

let frames = 0, fpsT = performance.now(); window.bumperFps = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now; frames++; if (now - fpsT > 1000) { window.bumperFps = frames * 1000 / (now - fpsT); frames = 0; fpsT = now; }
  if (!shell.frame(dt)) {
    acc += dt; const st = shell.input.stick();
    while (acc >= 1 / 60) { acc -= 1 / 60;
      if (online) { online.game.step(1 / 60, {steer: st.x, throttle: st.y}); me = online.game.cars()[online.seat]; bumps = online.game.bumps; continue; }
      stepCar(me, st.x, st.y, 1 / 60); stepBots(me, bots, 1 / 60);
      for (const o of others()) if (bump(me, o, !online) && now - (window.__lastBump || 0) > 500) { window.__lastBump = now; bumps++; if (window.ultraLights) window.ultraLights('bump', 300); } }
    if (now - keptAt > 10000) keepBest(); drawHud(); }
  else if (online) { acc += dt; while (acc >= 1 / 60) { acc -= 1 / 60; online.game.step(1 / 60, {steer: 0, throttle: 0}); } }   // (under a menu the room keeps running)
  const list = [Object.assign({seat: online ? online.seat : 0}, me), ...others().map((o, i) => Object.assign({seat: o.seat ?? i + 1}, o))];
  meshes.forEach(m => m.visible = false);
  list.forEach((c, i) => { const m = meshes[(online ? c.seat : i) % 4]; m.visible = true; m.position.set(c.x, 0, c.z); m.rotation.y = c.yaw; });
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
