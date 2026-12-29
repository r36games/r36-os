// Checked-against: ultra_netcards.mjs, node:os networkInterfaces() on this computer, the files /proc/net/route and /proc/net/fib_trie as an R36 Ultra on Wi-Fi writes them. 25 Dec 2026.
// The console's network cards without the kernel's network lock: the right answer from the plain files, the same as node's on this computer, and nobody in the runtime asks node any more.
import './own_tmp.mjs'; import {test} from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import {spawnSync} from 'node:child_process'; import {fileURLToPath} from 'node:url';
import {networkInterfaces} from './ultra_netcards.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), T = fs.mkdtempSync(path.join(os.tmpdir(), 'netcards-')), put = (f, s) => { fs.mkdirSync(path.dirname(path.join(T, f)), {recursive: true}); fs.writeFileSync(path.join(T, f), s); };
const TRIE = `Main:
  +-- 0.0.0.0/0 3 0 5
     |-- 0.0.0.0
        /0 universe UNICAST
     +-- 10.55.0.0/30 2 0 2
        |-- 10.55.0.0
           /30 link UNICAST
        |-- 10.55.0.2
           /32 host LOCAL
        |-- 10.55.0.3
           /32 link BROADCAST
     +-- 127.0.0.0/8 2 0 2
        |-- 127.0.0.1
           /32 host LOCAL
     +-- 192.168.50.0/24 2 0 2
        |-- 192.168.50.0
           /24 link UNICAST
        |-- 192.168.50.37
           /32 host LOCAL
        |-- 192.168.50.255
           /32 link BROADCAST
`, HEAD = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n',
  ROUTE = HEAD + 'wlan0\t00000000\t0132A8C0\t0003\t0\t0\t3003\t00000000\t0\t0\t0\nusb0\t0000370A\t00000000\t0001\t0\t0\t0\tFCFFFFFF\t0\t0\t0\nwlan0\t0032A8C0\t00000000\t0001\t0\t0\t3003\t00FFFFFF\t0\t0\t0\n';
put('p/fib_trie', TRIE); put('p/route', ROUTE); put('n/wlan0/operstate', 'up\n'); put('n/usb0/operstate', 'unknown\n'); const at = {proc: T + '/p', net: T + '/n', platform: 'linux'}, one = (address, netmask, internal = false) => [{address, netmask, family: 'IPv4', internal}];
test('Wi-Fi and the cable, each with its own address', () => assert.deepEqual(networkInterfaces(at), {usb0: one('10.55.0.2', '255.255.255.252'), lo: one('127.0.0.1', '255.0.0.0', true), wlan0: one('192.168.50.37', '255.255.255.0')}));
test('a card that is down is not in it, as in node\'s own', () => { for (const s of ['down', 'lowerlayerdown', 'dormant']) { put('n/usb0/operstate', s + '\n'); assert.deepEqual(Object.keys(networkInterfaces(at)).sort(), ['lo', 'wlan0'], s); } });
test('no network, or no such files: an empty answer, never a throw', () => { put('p/route', HEAD); assert.deepEqual(Object.keys(networkInterfaces(at)), ['lo']); assert.deepEqual(networkInterfaces({...at, proc: T + '/none'}), {}); });
test('the same IPv4 addresses as node says, on this computer', () => { const flat = o => Object.entries(o).flatMap(([n, l]) => l.filter(a => a.family === 'IPv4' && !a.netmask.endsWith('.255')).map(a => `${n} ${a.address} ${a.netmask} ${a.internal}`)).sort(); assert.deepEqual(flat(networkInterfaces()), flat(os.networkInterfaces())); });
test('it answers while node\'s own is held for ever', {skip: process.platform !== 'linux' && 'the plain files are Linux\'s'}, () => { const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import os from 'node:os'; import {syncBuiltinESMExports} from 'node:module'; os.networkInterfaces = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); syncBuiltinESMExports(); const m = await import(${JSON.stringify('file://' + HERE + '/ultra_netcards.mjs')}); console.log(typeof m.networkInterfaces());`], {encoding: 'utf8', timeout: 10000}); assert.equal(r.stdout.trim(), 'object', r.stderr); });
test('nobody in the runtime asks node itself (the room server is shared with the relay, which is no console)', () => { const bad = []; for (const d of ['', 'settings', 'games/_home', 'games/ultra-settings']) for (const f of fs.existsSync(path.join(HERE, d)) ? fs.readdirSync(path.join(HERE, d)) : []) if (f.endsWith('.mjs') && !f.endsWith('.test.mjs') && !['ultra_netcards.mjs', 'ultra_net_server.mjs'].includes(f)) {
  const s = fs.readFileSync(path.join(HERE, d, f), 'utf8'); if (/\bos'?\)?\.networkInterfaces\(|\{[^}]*\bnetworkInterfaces\b[^}]*\} from 'node:os'/.test(s)) bad.push(d + '/' + f); } assert.deepEqual(bad, []); });
