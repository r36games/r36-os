// Checked-against: kit/modules/r36state/tests/cloud.test.mjs (createCloudSync alone, always given the right key by the test itself), save.test.mjs, easy-row.test.mjs. 28 Dec 2026.
// node --test kit/shell/cloud-key.test.mjs   A whole shell on two pretend consoles and a pretend account (nothing leaves this machine): a save reaches the account whatever its name, and nobody loses one.
import '../../own_tmp.mjs'; import {test} from 'node:test'; import assert from 'node:assert/strict'; import {mkdtempSync, writeSync} from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const any = () => new Proxy(function () {}, {get: (t, k) => k === 'width' ? 10 : k === Symbol.toPrimitive ? () => 0 : any(), apply: () => any(), set: () => true}), canvas = () => ({width: 1, height: 1, hidden: true, style: {}, setAttribute() {}, getContext: () => any(), addEventListener() {}});
const G = globalThis; let box = {}, where = '/g/index.html';
Object.assign(G, {localStorage: {getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = String(v); }, removeItem: k => { delete box[k]; }}, document: {createElement: canvas, body: {appendChild() {}, lastChild: null}, addEventListener() {}, hidden: false}, requestAnimationFrame: () => 0, addEventListener() {}, innerWidth: 720, innerHeight: 720, ULTRA: {}});
G.window = G; Object.defineProperty(G, 'navigator', {value: {getGamepads: () => []}, configurable: true}); Object.defineProperty(G, 'location', {get: () => ({pathname: where, search: '', href: 'http://x' + where}), configurable: true});
const {createShell} = await import(process.env.SHELL_FILE || './ultra-shell.mjs'), {cloudApi} = await import('../../ultra_account.mjs');
/** the account, as api/account/[action].js keeps it: a save made from another version than the newest puts the newest aside, then wins */
const account = () => { const S = {saves: {}, off: false, sent: 0}; S.fetch = async (url, o = {}) => { if (S.off) throw new Error('offline'); const u = new URL(url), j = v => ({ok: true, status: 200, json: async () => v}); if (u.pathname !== '/api/account/save.json') return j({});
  if ((o.method || 'GET') === 'GET') { const s = S.saves[u.searchParams.get('game')]; return j(s ? {version: s.version, data: s.data} : {version: 0, data: null}); }
  const b = JSON.parse(o.body), s = S.saves[b.game]; if (++S.sent > 200) { writeSync(1, '\nnot ok: the title went round for ever, the game stands still\n'); process.exit(1); } const version = (s ? s.version : 0) + 1, conflict = !!s && (b.base || 0) !== s.version; S.saves[b.game] = {version, data: b.data, kept: [...(conflict ? [s.data] : []), ...(s ? s.kept : [])]}; return j({ok: true, version, conflict}); }; return S; };
const machine = () => ({box: {}, dir: mkdtempSync(path.join(os.tmpdir(), 'ck-'))}), rest = () => new Promise(r => setTimeout(r, 150));   // (29 Dec 2026: 25 ms was less than one write to a slow drive takes, since the account's files are written by the file threads)
/** one start of the game on a console: its title is up and has been to the account */
async function start(m, A, o, {signedIn = true} = {}) { box = m.box; G.ultraCloud = cloudApi({fetch: A.fetch, auth: () => signedIn ? {base: 'https://site.test', token: 'tok'} : null, dir: m.dir, retry: false}); delete G.r36cloud; const sh = createShell({title: 'T', id: 'g', ...o}); sh.title(); await rest(); return sh; }
const play = async (sh, stars) => { sh.play(() => {}); sh.save.data.stars = stars; sh.pause(); await rest(); }, fresh = () => ({stars: 0, name: ''});
const NAMES = {'a name of its own': {save: {key: 'crew-v1', version: 1, defaults: fresh}}, 'a name of its own, flat': {save: {key: 'crew-v1', version: 2, flat: true, defaults: fresh}}, 'the ordinary name': {save: {version: 1, defaults: fresh}}, 'the ordinary name, spelled out': {save: {key: 'g-save', version: 1, defaults: fresh}}};
const stars = raw => { const w = JSON.parse(raw); return (w._r36 ? w : w.data).stars; };
for (const [name, o] of Object.entries(NAMES)) {
  test(name + ': a save goes up at the pause and comes down on a second console, and back again', async () => { const A = account(), one = machine(), two = machine();
    await play(await start(one, A, o), 7); assert.ok(A.saves.g, 'the account has a save'); assert.equal(stars(A.saves.g.data), 7);
    const b = await start(two, A, o); assert.equal(b.save.data.stars, 7, 'the second console has it'); await play(b, 9);
    const a = await start(one, A, o); assert.equal(a.save.data.stars, 9, 'and the first one the newer'); assert.deepEqual(A.saves.g.kept, [], 'one save going round is never two'); });
  test(name + ': progress on two consoles before either was on the account: both are kept, and the picked one comes to both', async () => { const A = account(), one = machine(), two = machine();
    await play(await start(one, A, o, {signedIn: false}), 50); await play(await start(two, A, o, {signedIn: false}), 3); assert.equal(A.sent, 0);
    const a = await start(one, A, o); assert.equal(a.save.data.stars, 50); const b = await start(two, A, o); assert.equal(b.save.data.stars, 3, 'nobody\'s save changes under them');
    const all = [A.saves.g.data, ...A.saves.g.kept].map(stars); assert.ok(all.includes(50) && all.includes(3), 'both on the account: ' + all);
    A.saves.g = {version: A.saves.g.version + 1, data: A.saves.g.kept[0], kept: [A.saves.g.data]};   // (the person picks the other one on the website: saveUse)
    assert.equal((await start(two, A, o)).save.data.stars, 50); assert.equal((await start(one, A, o)).save.data.stars, 50); });
  test(name + ': a console nobody has played on never puts its empty save over the account\'s, not even when its first start was offline', async () => { const A = account(), one = machine(), two = machine();
    await play(await start(one, A, o), 50); A.off = true; const early = await start(two, A, o); early.save.data.settings = {hints: false}; early.save.write(); A.off = false;
    const b = await start(two, A, o); assert.equal(b.save.data.stars, 50); assert.equal(stars(A.saves.g.data), 50); assert.deepEqual(A.saves.g.kept, []); });
}
test('a player who starts again: the empty save goes up like any other', async () => { const A = account(), one = machine(), o = NAMES['a name of its own'], a = await start(one, A, o); await play(a, 5); a.resume(); a.save.data.stars = 0; a.pause(); await rest(); assert.equal(stars(A.saves.g.data), 0); });
test('taking the account\'s save leaves this console\'s beside it, whole', async () => { const A = account(), one = machine(), two = machine(), o = NAMES['the ordinary name']; await play(await start(one, A, o), 1); await play(await start(two, A, o), 2);
  await start(one, A, o); assert.equal(stars(one.box['g-save']), 2); assert.equal(stars(one.box['g-save-bak']), 1); });
test('a game that holds a part of its save by a name of its own sees the save that was taken', async () => { const A = account(), one = machine(), two = machine(), o = {save: {key: 'crew-v1', version: 1, defaults: () => ({stars: 0, opts: {music: 4}, best: [0, 0], car: null})}};
  const a = await start(one, A, o); Object.assign(a.save.data, {opts: {music: 9, sub: true}, best: [5, 6, 7], car: {hue: 3}}); await play(a, 1); G.ultraCloud = null; box = two.box; const early = {}; const b = await start(two, A, {...o, onTitle: () => {}, titleMenu: (m, sh) => { if (!early.opts) Object.assign(early, {opts: sh.save.data.opts, best: sh.save.data.best}); }});
  assert.deepEqual(early, {opts: {music: 9, sub: true}, best: [5, 6, 7]}); assert.equal(b.save.data.opts, early.opts); assert.deepEqual(b.save.data.car, {hue: 3}); });
test('the volumes of the save that was taken are heard at once', async () => { const A = account(), one = machine(), two = machine(), o = NAMES['a name of its own'], a = await start(one, A, o); a.save.data.mix = {music: .2, sfx: .5, amb: 1}; await play(a, 1);
  const vol = {music: .8, sfx: .8, amb: .8}, audio = {vol, setVol(b, v) { vol[b] = v; }, start() {}, make() {}, duck() {}, play() {}, waiting: () => false}; await start(two, A, {...o, audio}); assert.deepEqual(vol, {music: .2, sfx: .5, amb: 1}); });
setTimeout(() => process.exit(process.exitCode || 0), 60e3).unref();
