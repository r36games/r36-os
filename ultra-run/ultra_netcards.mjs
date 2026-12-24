// Checked-against: node:os networkInterfaces() (libuv uv_interface_addresses: cards that are up and running, with their addresses), and Linux 6.12 net/ipv4/fib_trie.c, net/core/net-sysfs.c. 25 Dec 2026.
// THE CONSOLE'S NETWORK CARDS, ASKED WITHOUT WAITING. Node's networkInterfaces() needs the kernel's network lock. When something holds that lock for ever (25 Dec: udev's worker crashed in the kernel with it in
// its hand) the call never comes back, and the menu or the game that asked stands still; a time limit cannot free a thread that sleeps in the kernel. So on Linux the same answer is made from three files that
// take no lock: /proc/net/fib_trie (our own addresses), /proc/net/route (which card has which network) and operstate. (carrier, speed and duplex do take it: never read them on a path a person waits for.)
// Same form as node's, IPv4 only, no mac: {wlan0: [{address, netmask, family: 'IPv4', internal: false}]}. Running is "up" or "unknown", as in libuv and the kernel's netif_oper_up. A card with an address and no network of its own (/32) is not in it. The system's link has the same file (link-netcards.mjs): change both. Elsewhere than Linux: node's own.
import {readFileSync} from 'node:fs';
import os from 'node:os';
const text = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const num = a => a.split('.').reduce((n, x) => n * 256 + +x, 0), dots = n => [24, 16, 8, 0].map(s => n >>> s & 255).join('.');
const hex = h => { const n = parseInt(h, 16); return ((n & 255) << 24 | (n >> 8 & 255) << 16 | (n >> 16 & 255) << 8 | n >>> 24) >>> 0; };   // (the kernel writes the four bytes back to front)
export function networkInterfaces({proc = '/proc/net', net = '/sys/class/net', platform = process.platform} = {}) {
  if (platform !== 'linux') return os.networkInterfaces();
  const own = new Set(), out = {}; let at = '';
  for (const l of text(proc + '/fib_trie').split('\n')) { const a = /^\s*\|--\s+([\d.]+)/.exec(l); if (a) at = a[1]; else if (at && /\/32 host LOCAL/.test(l)) own.add(at); }
  const nets = text(proc + '/route').split('\n').slice(1).map(l => l.trim().split(/\s+/)).filter(f => f.length > 7 && hex(f[2]) === 0 && hex(f[7]) !== 0 && /^(up|unknown|)$/.test(text(net + '/' + f[0] + '/operstate').trim()))
    .map(f => ({card: f[0], to: hex(f[1]), mask: hex(f[7])})).sort((a, b) => b.mask - a.mask);
  for (const a of own) {
    if (a.startsWith('127.')) { (out.lo ||= []).push({address: a, netmask: '255.0.0.0', family: 'IPv4', internal: true}); continue; }
    const w = nets.find(x => (num(a) & x.mask) >>> 0 === x.to); if (w) (out[w.card] ||= []).push({address: a, netmask: dots(w.mask), family: 'IPv4', internal: false}); }
  return out; }
