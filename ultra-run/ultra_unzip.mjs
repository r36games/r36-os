// Checked-against: ultra-run.mjs (it gives this to every page as DecompressionStream; ULTRA_WHOLE_UNZIP=0 leaves node's own, to compare), Node 22 and 24 zlib. 24 Dec 2026, from the loading work on a large game.
// A squeezed file a game opens comes in one piece, not in pieces of 16 KB. Node's own DecompressionStream calls the drawing thread for every 16 KB;
// here the work is the same and stays on zlib's own thread, and the drawing thread is called once for a file up to WHOLE and once for each PIECE of a larger one.
// THE PIECE IS 32 KB BECAUSE OF MEMORY (25 Dec, tools/unzip_peak.mjs, the 24 largest files of a large game, two at once, nothing cleaned up by hand): pieces of 256 KB, as first written, cost 49 MB beside what the game keeps, node's own way 15 to 27.
// With 32 KB it is 17 to 18 MB, and the drawing thread is busy 160 to 180 ms where node's own way takes 260 to 320. (The first measurement cleaned up after each pair of files, which no game does, and so did not see the 49.)
import zlib from 'node:zlib';
const WHOLE = 256 << 10, PIECE = 32 << 10, make = {gzip: zlib.createGunzip, deflate: zlib.createInflate, 'deflate-raw': zlib.createInflateRaw, brotli: zlib.createBrotliDecompress};
const bytes = v => ArrayBuffer.isView(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : v instanceof ArrayBuffer ? Buffer.from(v) : null;
const says = l => { let n = 0; for (const b of l) n += b.length; const u = Buffer.concat(l.slice(-1).map(b => b.subarray(-4))); return u.length === 4 && n > 18 ? u.readUInt32LE() : 0; };   // (a gzip file ends with its own size)
export class WholeUnzip {
  constructor(kind) {
    if (!make[kind]) throw new TypeError(`Unsupported compression format: '${kind}'`);
    const held = []; let z = null, out, room, ended, fail;
    const start = chunkSize => { z = make[kind]({chunkSize}); z.on('data', b => { out.enqueue(new Uint8Array(b.buffer, b.byteOffset, b.byteLength)); if (out.desiredSize <= 0) { z.pause(); } }); z.on('end', () => { out.close(); ended(); }); z.on('error', e => { const x = new TypeError(e.message); try { out.error(x); } catch {} fail(x); }); };
    this.readable = new ReadableStream({start(c) { out = c; }, pull() { z && z.isPaused() && z.resume(); room && room(); }, cancel() { z && z.destroy(); }}, {highWaterMark: 1});
    let n = 0; const over = new Promise((y, x) => { ended = y; fail = x; }); over.catch(() => {});
    const put = b => z.write(b) ? null : Promise.race([new Promise(y => z.once('drain', y)), over]);
    this.writable = new WritableStream({
      write(v) { const b = bytes(v); if (!b) throw new TypeError('not bytes'); if (z) return put(b); held.push(b); if ((n += b.length) > WHOLE * 2) { start(PIECE); const l = held.splice(0), e = l.pop(); for (const q of l) z.write(q); return put(e); } },
      close() { if (!z) { const s = kind === 'gzip' ? says(held) : 0; start(s && s <= WHOLE ? Math.max(64, s) : PIECE); for (const b of held.splice(0)) z.write(b); } z.end(); return over; },
      abort(e) { z && z.destroy(); try { out.error(e); } catch {} },
    });
  }
}
