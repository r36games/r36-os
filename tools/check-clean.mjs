// Checked-against: build/image-gate.sh PRIVATE (the same rule for a finished card), build/r36s-image/overlay/usr/local/lib/r36/usb-drive.sh and
// ultra-run/ultra_net.mjs (the product's own addresses), build/r36s-image/test-sound.py ("jack", the socket). 23 Dec 2026.
// Looks for things that must never be in this repo: private addresses, home folders, emails, phone numbers, hardware addresses, keys.
//   node tools/check-clean.mjs [folder]     exit 1 on a finding
//   PRIVATE_WORDS=FILE   your own words to look for (names, machines), one a line. Keep that file outside the repo. A word is matched whole, in any
//   case; a line that starts with = is matched in exactly that case, for a name that is also an everyday word (=Jack finds the person, not the socket)
// Product facts are allowed by exact value below, each with its reason, never by file or by folder.
import {execFileSync} from 'node:child_process';
import {readFileSync, lstatSync, readlinkSync} from 'node:fs';
import path from 'node:path';
const ROOT = process.argv[2] || '.';
const OK_IP = [
  [/^10\.55\.0\.[0-3]$/, 'the USB cable between a console and a computer, the same on every console'],
  [/^10\.77\.0\.\d+$/, 'the cable between two consoles'],
  [/^192\.168\.77\.\d+$/, 'nearby play: the small network one console makes'],
  [/^(192\.0\.2|198\.51\.100|203\.0\.113)\.\d+$/, 'addresses kept for examples (RFC 5737)'],
  [/^10\.0\.0\.[59]$/, 'made-up consoles in the tests'], [/^010\.0\.0\.9$/, 'a badly written one in a test'],
  [/^192\.168\.0?50\.\d{1,3}$|^192\.168\.(2\.(50|200)|4\.1|10\.1)$|^172\.(16\.0\.1|31\.9\.9)$|^169\.254\.3\.3$|^10\.42\.0\.(1|17)$/, 'made-up home networks in the tests'],
  [/^192\.168\.0\.1$|^10\.0\.0\.1$|^10\.77\.1\.2$/, 'a router, and near misses of our own addresses, in the tests'],
  [/^(127|0)\./, 'this computer'], [/^255\./, 'a mask']];
const OK_MAC = /^(02:55:4c:54:52:0[12]|aa:bb:cc:00:(11:22|00:01)$|10:20:30:40:50:60$|de:ad:be:ef:00:01$|aa:aa:aa:00:00:01$|02:00:00:|00:11:22:33:44:55|aa:bb:cc:dd:ee:ff|ff:ff:ff:ff:ff:ff|00:00:00:00:00:00)/i;   // the cable's two fixed addresses, and made-up ones in tests
const R = [
  ['address', /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.]*\d)/g, m => { const o = m.split('.').map(Number); if (o.some(x => x > 255)) return false;
    const priv = o[0] === 10 || (o[0] === 192 && o[1] === 168) || (o[0] === 172 && o[1] > 15 && o[1] < 32) || (o[0] === 100 && o[1] > 63 && o[1] < 128) || (o[0] === 169 && o[1] === 254);
    return priv && !OK_IP.some(([re]) => re.test(m)); }],
  ['hardware address', /(?<![0-9a-f:])[0-9a-f]{2}(?::[0-9a-f]{2}){5}(?![0-9a-f:])/gi, m => !OK_MAC.test(m)],
  ['home folder', /\/home\/(?!\[)[a-z_][\w.-]*|\b[C-F]:[\\/]+Users[\\/]+\w+|\/Users\/[A-Za-z]\w*|\/mnt\/(?:hdd|fast|data)\b/g, m => m !== '/home/r36'],
  ['email', /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|io|au|dev|co|me)\b/gi, m => !/@(?:[\w-]+\.)*(users\.noreply\.github|example)\.(com|org|net)$/i.test(m)],
  ['phone', /(?<![\w.])(?:\+61 ?|0)4\d{2}[ -]?\d{3}[ -]?\d{3}(?![\w.])/g, () => true],
  ['private network name', /\b[\w-]+\.(?:ts\.net|local\.lan|home\.arpa)\b/g, () => true],
  ['key', /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\s*$|(?:\s|\\n)*[A-Za-z0-9+/]{16,})|\b(?:gh[pousr]_|github_pat_|sk-ant-|sk_live_|sk_test_|pk_live_|rk_live_|whsec_|xox[bp]-|AKIA|AIza)[-_A-Za-z0-9]{12,}|\bssh-(?:rsa|ed25519) AAAA[A-Za-z0-9+/]{20,}|\beyJ[A-Za-z0-9_-]{16,}\.eyJ/g, () => true],
  ['Wi-Fi password', /\b(?:psk|passphrase|wifi_?pass\w*)["']?\s*[=:]\s*["']?[^\s"'%$<>(){},;|\\]{8,}/gi, m => !/\.{3}|[=:]\s*.?passphrase|[=:]\s*.?(?:hunter2pass|stand-in-word)$/i.test(m)]];   // (the last two: made-up ones in two tests)
if (process.env.PRIVATE_WORDS) for (const l of readFileSync(process.env.PRIVATE_WORDS, 'utf8').split(/\r?\n/).filter(w => w && !w.startsWith('#'))) {
  const w = l.replace(/^=/, ''); R.push(['private word', new RegExp('(?<![A-Za-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9])', l.startsWith('=') ? 'g' : 'gi'), () => true]); }
// licence texts and other people's libraries keep their authors' addresses; nothing of ours is in these
const THEIRS = /(^|\/)(firmware\/licences\/|LICENSES\/|vendor\/)|(^|\/)(OFL\.txt|rk915-LICENSE\.txt|minimp3[^/]*|CODE_OF_CONDUCT\.md)$/, NAMES_ONLY = new Set(['email']);
let n = 0, files = 0; const say = (f, l, k, m) => { n++; console.log(`${f}${l ? ':' + l : ''}: ${k}: ${m.slice(0, 80)}`); };
const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], {maxBuffer: 1e8}).toString();
for (const f of git('ls-files', '-co', '--exclude-standard', '-z').split('\0').filter(Boolean)) { if (f === 'tools/check-clean.mjs' || f.endsWith('package-lock.json')) continue; files++;
  const p = path.join(ROOT, f); let b; try { b = lstatSync(p).isSymbolicLink() ? Buffer.from(readlinkSync(p)) : readFileSync(p); } catch { continue; }
  const bin = b.subarray(0, 8192).includes(0), text = bin ? (b.toString('latin1').match(/[\x20-\x7e]{8,}/g) || []).join('\n') : b.toString('utf8');   // (a binary: its readable strings, so picture notes and build paths are seen)
  for (const [k, re, bad] of R) { if (THEIRS.test(f) && NAMES_ONLY.has(k)) continue; for (const m of f.matchAll(re)) if (bad(m[0])) say(f, 0, k + ' in the file name', m[0]);
    if (bin && k === 'private word' && !/[a-z]{4}/i.test(re.source)) continue;
    text.split('\n').forEach((l, i) => { for (const m of l.matchAll(re)) if (bad(m[0])) say(f, i + 1, k, m[0]); }); }
  if (/\.(pem|p12|pfx|key)$|(^|\/)(id_(rsa|ed25519)|\.env)$/i.test(f)) say(f, 0, 'a key file', f); }
let log = ''; try { log = git('log', '--format=%an <%ae>%n%cn <%ce>%n%B'); } catch { }   // (the history is public too)
for (const [k, re, bad] of R) for (const m of log.matchAll(re)) if (bad(m[0]) && !(k === 'email' && /@(r36sgames|anthropic)\.com$/.test(m[0]))) say('git history', 0, k, m[0]);
console.log(`check-clean: ${files} files, ${n} finding(s)`); process.exit(n ? 1 : 0);
