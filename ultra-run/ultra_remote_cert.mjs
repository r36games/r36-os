// For the TV Remote app. 24 Dec 2026
// the code below the imports is unchanged. It is here so the console's own key and certificate are made and kept by the system
// (ultra_remote.mjs holds them in its own file, mode 600) and never by an app.
// Checked-against: the runtime at 83e56b5b (ultra-run and tools searched for X509, generateKeyPair, certificate: the runtime checks
// signatures of updates, it makes no certificate) and node:crypto (it reads certificates, it has no call that makes one). 24 Dec 2026.
// The console's own identity for a Google TV: an RSA key and a certificate it signs itself. The TV remembers the certificate
// once the code on its screen has been typed in, so this is made once and kept. Written out by hand (DER).
import {generateKeyPair, createSign, X509Certificate, randomBytes} from 'node:crypto';

const len = n => n < 0x80 ? Buffer.from([n]) : n < 0x100 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]);
const tlv = (tag, ...body) => { const b = Buffer.concat(body); return Buffer.concat([Buffer.from([tag]), len(b.length), b]); };
const seq = (...b) => tlv(0x30, ...b), set = (...b) => tlv(0x31, ...b);
const oid = s => { const p = s.split('.').map(Number), out = [p[0] * 40 + p[1]]; for (const v of p.slice(2)) { const q = [v & 0x7f]; let r = Math.floor(v / 128); while (r) { q.unshift((r & 0x7f) | 0x80); r = Math.floor(r / 128); } out.push(...q); } return tlv(0x06, Buffer.from(out)); };
const int = buf => { let b = Buffer.from(buf); while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.subarray(1); if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]); return tlv(0x02, b); };
const utc = s => tlv(0x17, Buffer.from(s, 'ascii')), nul = Buffer.from([5, 0]);
const SHA256_RSA = seq(oid('1.2.840.113549.1.1.11'), nul);
const name = cn => seq(set(seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(cn, 'utf8')))));
const pem = (label, der) => `-----BEGIN ${label}-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;

/** {key, cert} as PEM text. Takes a few seconds on the console's processor, so it is done once, behind the loading pills */
export function makeIdentity(cn = 'R36 TV Remote') {
  return new Promise((resolve, reject) => generateKeyPair('rsa', {modulusLength: 2048, publicExponent: 65537}, (err, publicKey, privateKey) => {
    if (err) return reject(err);
    try {
      const spki = publicKey.export({type: 'spki', format: 'der'});
      const ext = tlv(0xa3, seq(
        seq(oid('2.5.29.19'), tlv(0x04, seq(tlv(0x01, Buffer.from([0xff])), int([0])))),                 // basic constraints: CA, path length 0
        seq(oid('2.5.29.17'), tlv(0x04, seq(tlv(0x82, Buffer.from(cn.replace(/[^a-z0-9]+/gi, '-').toLowerCase(), 'ascii')))))));   // alt name
      // (fixed dates: a console whose clock is wrong must not make a certificate that "starts tomorrow")
      const tbs = seq(tlv(0xa0, int([2])), int(Buffer.concat([Buffer.from([1]), randomBytes(7)])), SHA256_RSA, name(cn), seq(utc('200101000000Z'), utc('491231235959Z')), name(cn), spki, ext);
      const sig = createSign('sha256').update(tbs).sign(privateKey);
      const der = seq(tbs, SHA256_RSA, tlv(0x03, Buffer.from([0]), sig));
      resolve({key: privateKey.export({type: 'pkcs8', format: 'pem'}), cert: pem('CERTIFICATE', der)});
    } catch (e) { reject(e); }
  }));
}

const b64u = s => Buffer.from(s, 'base64url');
/** the two numbers of an RSA public key, as the shortest big-endian bytes (what the pairing sum is made from) */
export function rsaNumbers(certPemOrDer) { const c = new X509Certificate(certPemOrDer), j = c.publicKey.export({format: 'jwk'}); if (j.kty !== 'RSA') throw new Error('not an RSA key'); const trim = b => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; return b.subarray(i); }; return {n: trim(b64u(j.n)), e: trim(b64u(j.e))}; }
