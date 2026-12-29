// Checked-against: kit/easy/index.mjs, kit/player/player.test.mjs (how a console's settings and model are stood in for), our notes 4.3. 25 Dec 2026.
// node --test kit/easy/easy.test.mjs   The easy way: on for a new save, off for an old one, kept; the pilot mixed with the stick by one number; a tap as a hold; one flag;
// and never a word from the Kids switch or the console's model.
import test from 'node:test'; import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs';
import {createEasy, hasSave, pilotOf} from './index.mjs';
const page = (kept = {}, extra = {}) => { const box = {...kept}; return {localStorage: {getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = String(v); }}, location: {search: ''}, box, ...extra}; };

test('a new save: on. An old save: off. Both are written down at the first start', () => {
  const a = page(), e = createEasy({id: 'g', G: a}); assert.equal(e.on, true); assert.equal(a.box['g-easy'], 'on');
  const b = page({'g-save': '{"v":1}'}), f = createEasy({id: 'g', G: b}); assert.equal(f.on, false); assert.equal(f.help, 0); assert.equal(b.box['g-easy'], 'off');
  const c = page({'my.own.v1': '{}'}); assert.equal(createEasy({id: 'g', saves: ['my.own.v1'], G: c}).on, false, 'the game names its own keys');
  assert.equal(createEasy({id: 'g', saves: ['g-save'], G: page({'g-save-bak': '{}'})}).on, false, 'the kept copy of a save counts');
  assert.equal(createEasy({id: 'g', fresh: () => false, G: page()}).on, false); assert.equal(createEasy({id: 'g', fresh: true, G: page({'g-save': '{}'})}).on, true, 'the game may say it itself');
  assert.equal(hasSave(['x'], {get localStorage() { throw new Error('no'); }}), false); assert.equal(createEasy({id: 'g', G: {get localStorage() { throw new Error('no'); }}}).on, true, 'a page that keeps nothing still plays, the easy way');
});
test('the save the game writes after the first start does not turn it off at the next one', () => {
  const g = page(); assert.equal(createEasy({id: 'g', G: g}).on, true); g.localStorage.setItem('g-save', '{"v":1,"data":{"stars":3}}'); assert.equal(createEasy({id: 'g', G: g}).on, true);
  const old = page({'g-save': '{}'}); createEasy({id: 'g', G: old}); delete old.box['g-save']; assert.equal(createEasy({id: 'g', G: old}).on, false, 'and an old player stays as they were');
});
test('the player turns it off and on: kept, told once, and the game\'s own save is never touched', () => {
  const g = page({'g-save': 'SAVE'}), e = createEasy({id: 'g', G: g}), heard = []; e.onChange(on => heard.push(on));
  assert.equal(e.toggle(), true); assert.equal(e.on, true); e.set(true); assert.equal(e.set(false), false); assert.deepEqual(heard, [true, false]);
  assert.equal(createEasy({id: 'g', G: g}).on, false); assert.deepEqual(g.box, {'g-save': 'SAVE', 'g-easy': 'set-off'});
});
test('NEVER from the Kids switch or the console\'s model: the same answer whatever they say, and the code names neither', () => {
  const kinds = [{}, {ultraSettings: {get: () => ({kid: 'on'}), on() {}}}, {ultraSettings: {get: () => ({kid: 'off'}), on() {}}}, {ultraDevice: {id: 'r36s', screen: {w: 640, h: 480}}}, {ultraDevice: {id: 'r36ultra'}}, {ULTRA_ACCOUNT: {kid: true}}, {ULTRA: {}}];
  for (const k of kinds) { assert.equal(createEasy({id: 'g', G: page({}, k)}).on, true, JSON.stringify(Object.keys(k))); assert.equal(createEasy({id: 'g', G: page({'g-save': '{}'}, k)}).on, false, JSON.stringify(Object.keys(k))); }
  const code = readFileSync(new URL('./index.mjs', import.meta.url), 'utf8').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
  for (const w of [/ultraSettings/, /ultraDevice/, /ULTRA_ACCOUNT/, /\bkid\b/i, /r36s/i, /\.player\b/, /access/]) assert.ok(!w.test(code), 'the easy way reads ' + w);
});
test('tests may force it: ?qa&easy=0, and only under ?qa', () => {
  assert.equal(createEasy({id: 'g', G: page({}, {location: {search: '?qa&easy=0'}})}).on, false); assert.equal(createEasy({id: 'g', G: page({'g-save': '{}'}, {location: {search: '?qa=1&easy=1'}})}).on, true);
  assert.equal(createEasy({id: 'g', G: page({}, {location: {search: '?easy=0'}})}).on, true);
});

// a small game to mix in: a car on a road, the goal 60 m on at x = 0; the pilot steers to the middle. It stays on the road while |x| < 4
const drive = (easy, hand, secs = 20) => { const car = {x: 2.5, z: 0, worst: 0}, pilot = () => ({steer: Math.max(-1, Math.min(1, -car.x * 0.8)), gas: 1}); let asked = 0;
  for (let t = 0; t < secs; t += 1 / 30) { const c = easy.steer(hand(t, car), () => { asked++; return pilot(); }, 1 / 30); car.x += (c.steer || 0) * 3 / 30; car.z += (c.gas || 0) * 6 / 30; car.worst = Math.max(car.worst, Math.abs(car.x)); } return {...car, asked}; };
test('hands off, Easy plays exactly as the game\'s own pilot does', () => { const e = createEasy({id: 'g', G: page()}), a = drive(e, () => ({steer: 0, gas: 0})), p = {x: 2.5, z: 0}; for (let t = 0; t < 20; t += 1 / 30) { p.x += Math.max(-1, Math.min(1, -p.x * 0.8)) * 3 / 30; p.z += 6 / 30; }
  assert.equal(a.x, p.x); assert.equal(a.z, p.z); assert.ok(Math.abs(a.x) < 0.01 && a.z > 100, 'and reaches the goal'); });
test('the stick bends it, and can never take it off the road: the pilot is the stronger for every help above 0', () => { for (const help of [0.1, 0.5, 0.9]) { const e = createEasy({id: 'g', help, G: page()}), away = drive(e, () => ({steer: 1, gas: 0})), rest = drive(createEasy({id: 'g', help, G: page()}), () => ({steer: 0, gas: 0}));
  assert.ok(away.x > rest.x + 0.1, help + ': a full push moved it, ' + away.x); assert.ok(away.worst < 4, help + ': still on the road, ' + away.worst); assert.equal(e.help, help); }
  const all = drive(createEasy({id: 'g', help: 1, G: page()}), () => ({steer: 1, gas: 0})); assert.ok(Math.abs(all.x) < 0.01, 'help 1: the pilot alone'); });
test('off: his own input comes back untouched and the pilot is never asked', () => { const e = createEasy({id: 'g', G: page({'g-save': '{}'})}), mine = {steer: 1, gas: 0}; assert.equal(e.steer(mine, () => { throw new Error('asked'); }), mine);
  const r = drive(e, () => ({steer: 1, gas: 1}), 3); assert.equal(r.asked, 0); assert.ok(r.worst > 4, 'he can leave the road: the game as it was'); });
test('a button the pilot keeps asking for is pressed for him after patience x (1 - help) seconds; his own press counts at once; a pilot that stops asking starts the wait again', () => {
  const e = createEasy({id: 'g', help: 0.5, patience: 6, G: page()}), at = (mine, pilot, secs) => { let got = null; for (let t = 0; t < secs; t += 0.1) { const c = e.steer(mine, pilot, 0.1); if (c.A && got === null) got = +t.toFixed(1); } return got; };
  assert.equal(at({A: false}, {A: true}, 2.5), null); assert.ok(Math.abs(at({A: false}, {A: true}, 1) - 0.4) < 0.11, 'at three seconds in all'); assert.equal(e.steer({A: true}, {A: false}).A, true); assert.equal(e.steer({A: false}, {A: false}).A, false);
  assert.equal(at({A: false}, {A: true}, 2.5), null, 'the wait began again'); assert.equal(createEasy({id: 'g', help: 1, G: page()}).steer({}, {A: true}).A, true, 'help 1: at once');
  const c = e.steer({steer: 0.2, horn: true, view: 'far'}, {steer: 0}); assert.deepEqual({...c}, {steer: 0.1, horn: true, view: 'far'}, 'what the pilot says nothing about is his own'); assert.equal(e.steer({a: 1}, null).a, 1); });
test('a pilot that leaves a button out when it does not want it: the wait begins again all the same', () => { const e = createEasy({id: 'g', help: 0.5, patience: 6, G: page()}); for (let t = 0; t < 2.5; t += 0.1) e.steer({}, {A: true}, 0.1); e.steer({}, {}, 0.1); let got = null; for (let t = 0; t < 2.9 && got === null; t += 0.1) if (e.steer({}, {A: true}, 0.1).A) got = t; assert.equal(got, null, 'it did not go on counting from before'); });
test('the kit\'s own test player (tools/rules.mjs: player(look, hand, seconds)) is the pilot, as it stands', () => { const player = (see, hand, t) => { hand.stick(see.goalX > see.x ? 1 : -1, 0); if (see.x > 5) hand.hold('jump'); if (t > 1) hand.tap('gas'); }, pilot = pilotOf(player);
  assert.deepEqual({...pilot({x: 0, goalX: 9}, 0)}, {x: 1, y: 0, rx: 0, ry: 0}); assert.deepEqual({...pilot({x: 6, goalX: 9}, 2)}, {x: 1, y: 0, rx: 0, ry: 0, jump: true, gas: true}); assert.deepEqual({...pilot({x: 6, goalX: 0}, 0)}, {x: -1, y: 0, rx: 0, ry: 0, jump: true, gas: false}, 'what it let go is false, not left over');
  const e = createEasy({id: 'g', help: 1, G: page()}), c = e.steer({x: 0, y: 0, gas: false}, () => pilot({x: 6, goalX: 9}, 2)); assert.deepEqual({...c}, {x: 1, y: 0, gas: true, rx: 0, ry: 0, jump: true}); assert.equal(pilotOf((s, h) => h.stick(3, 4))({}).y, 0.8, 'a stick never past full'); });
test('a tap counts as a hold: for the seconds the game names, or until the game lets it go; a real hold lasts as long as it is held; off, a tap is a tap', () => {
  const e = createEasy({id: 'g', G: page()}), run = (downs, secs, f) => { const out = []; for (let i = 0; i < downs.length; i++) { out.push(e.hold('A', !!downs[i], 0.125, secs)); if (f) f(i); } return out.map(v => v ? 1 : 0).join(''); };
  assert.equal(run([1, 0, 0, 0, 0, 0, 0, 0], 0.5), '11111000', 'a tap, then held half a second more'); assert.equal(run([0, 1, 0, 0, 0, 0], undefined, i => { if (i === 3) e.let('A'); }), '011100', 'with no seconds: until the game lets it go');
  assert.equal(run([1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0], 0.25), '11111111100', 'held by hand as long as it is held, then its seconds');
  const f = createEasy({id: 'g', cap: 1, G: page()}); let n = 0; f.hold('A', true, 0.1); while (f.hold('A', false, 0.1) && n < 99) n++; assert.ok(n >= 8 && n <= 10, 'a hold nobody ends lets go by itself: ' + n);
  const off = createEasy({id: 'g', G: page({'g-save': '{}'})}); assert.equal(off.hold('A', true, 0.1, 5), true); assert.equal(off.hold('A', false, 0.1, 5), false);
  e.hold('A', true, 0.1); e.set(false); assert.equal(e.hold('A', false, 0.1), false, 'turned off in the middle of a hold: the hold is gone'); });
test('the one row for a title a game draws itself: Easy, On or Off, in its language, and a press turns it', () => { const e = createEasy({id: 'g', G: page()}); let r = e.row(); assert.deepEqual([r.label, r.right, r.choices, r.easy], ['Easy', 'On', true, true]); r.turn(); assert.equal(e.row().right, 'Off'); e.row().act(); assert.equal(e.on, true);
  assert.deepEqual([e.row('es').label, e.row('es').right], ['Fácil', 'Sí']); assert.deepEqual([e.row(k => ({easy: 'Leicht', on: 'An'})[k] || k).label, e.row(k => ({easy: 'Leicht', on: 'An'})[k] || k).right], ['Leicht', 'An']); assert.equal(e.row(k => k).label, 'Easy', 'a words function that does not know it'); });
test('help is one number from 0 to 1', () => { for (const help of [-0.1, 1.1, NaN, 'a']) assert.throws(() => createEasy({id: 'g', help, G: page()}), RangeError); });
test('press: one step for one press, for a game that acts on a new press. Off: his own, nothing else', () => { const run = (e, down, wants, n, o) => { let k = 0; for (let i = 0; i < n; i++) if (e.press('A', down(i), wants, .1, o)) k++; return k; };
  const off = createEasy({id: 'g', G: page({'g-save': '{}'})}); assert.equal(run(off, i => i % 10 < 5, true, 40), 4); assert.equal(run(off, () => false, true, 200), 0, 'nothing is pressed for him');
  const e = createEasy({id: 'g', G: page()}); assert.equal(run(e, i => i % 10 < 5, false, 40), 4, 'his own count at once'); assert.equal(run(e, () => false, true, 95), 3, 'one press each time the wait of 3 s is over, not thirty a second'); assert.equal(run(e, () => false, false, 200), 0, 'what the pilot does not want is not pressed');
  const h = createEasy({id: 'h', G: page()}); assert.equal(run(h, () => true, true, 95), 4, 'a button that is kept down: his press, and a new one after every wait'); });
test('press with a moment of its own: his early press waits for it and is no miss; pressing nothing, he is played for at the next one; off, his press is his', () => { const beat = i => i % 20 === 19, run = (e, at, n) => { const got = []; for (let i = 0; i < n; i++) if (e.press('leap', at.includes(i), () => beat(i), .1, {timed: true})) got.push(i); return got; };
  const e = createEasy({id: 'g', G: page()}); assert.deepEqual(run(e, [3], 20), [19], 'pressed at 3, done at its moment'); assert.deepEqual(run(e, [], 100), [39, 79], 'nothing pressed: at the first moment after 3 s each time');
  const off = createEasy({id: 'g', G: page({'g-save': '{}'})}); assert.deepEqual(run(off, [3, 19], 100), [3, 19]);
  const t = createEasy({id: 'g', G: page()}); t.press('leap', true, false, .1, {timed: true}); t.set(false); t.set(true); assert.equal(t.press('leap', false, true, .1, {timed: true}), false, 'a press from before Easy was turned is forgotten'); });
