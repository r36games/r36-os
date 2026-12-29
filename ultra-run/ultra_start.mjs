// Checked-against: games/_home/paint.mjs (job "start" writes /run/ultra-start.rgba: 64 bytes "R36S", width, height, game id, then RGBA
// rows from the top), ultra-run.mjs (native.open has just made the screen; native.gl is the raw GLES door: 14 Dec, the calls went to native itself, which has none of them, so no game ever opened on its picture), games/_home/home.mjs (the way back). 14 Dec 2026.
// THE STARTING PICTURE: a game started from the home menu opens on the same picture its cover just grew into, so there is no black
// between the menu and the game. It is the first thing put on the new screen and stays until the game draws. Only for the game it
// was made for, and only just made (30 s); without the file nothing happens.
import {openSync, readSync, closeSync, fstatSync, existsSync, readFileSync, statSync} from 'node:fs';
// (14 Dec: never for the home menu. Coming back must not look like starting: ultra_leave.mjs and games/_home/home.mjs do the way back.)
// The load screen (kit/shell/ultra-load.mjs) goes on from the same picture: startPixels() gives it.
// (held, in startPixels: the picture that stood when the version before this one was left, ultra_ai.mjs. The link says that it belongs to this start, so it may be older: a version that failed can have stood in between)
export function showStart(native, W, H, game, log = () => {}) {
  const f = process.env.ULTRA_START_FILE || '/run/ultra-start.rgba'; if (!existsSync(f)) return false; let fd;
  try { fd = openSync(f, 'r'); const st = fstatSync(fd), head = Buffer.alloc(64); readSync(fd, head, 0, 64, 0); const w = head.readUInt16LE(4), h = head.readUInt16LE(6);
    if (head.toString('latin1', 0, 4) !== 'R36S' || head.toString('utf8', 8, 64).split('\0')[0] !== game || Date.now() - st.mtimeMs > 30000 || st.size !== 64 + w * h * 4 || w !== W || h !== H) return false;
    const src = Buffer.alloc(w * h * 4), px = new Uint8Array(w * h * 4); readSync(fd, src, 0, src.length, 64); for (let y = 0; y < h; y++) px.set(src.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);   // (the chip's rows run from the bottom)
    const g = native.gl, T2 = 0x0DE1, t = g.createTexture(), b = g.createFramebuffer(); g.bindTexture(T2, t); g.texParameteri(T2, 0x2801, 0x2600); g.texParameteri(T2, 0x2800, 0x2600); g.texImage2D(T2, 0, 0x1908, w, h, 0, 0x1908, 0x1401, px, 0);
    g.bindFramebuffer(0x8CA8, b); g.framebufferTexture2D(0x8CA8, 0x8CE0, T2, t, 0); g.bindFramebuffer(0x8CA9, 0); g.blitFramebuffer(0, 0, w, h, 0, 0, W, H, 0x4000, 0x2600); native.swap();
    g.bindFramebuffer(0x8CA8, 0); g.bindTexture(T2, 0); g.deleteFramebuffer(b); g.deleteTexture(t); log('on screen: starting picture'); return true; } catch (e) { log('starting picture:', e.message); return false; } finally { if (fd !== undefined) closeSync(fd); } }
/** the starting picture's pixels for the load screen, {w, h, data}, or null when it is not this game's and fresh */
export function startPixels(game, W, H, held = '') { const f = held || process.env.ULTRA_START_FILE || '/run/ultra-start.rgba'; let fd; try { fd = openSync(f, 'r'); const st = fstatSync(fd), b = Buffer.alloc(st.size); readSync(fd, b, 0, b.length, 0); const w = b.readUInt16LE(4), h = b.readUInt16LE(6);
  if (b.toString('latin1', 0, 4) !== 'R36S' || b.toString('utf8', 8, 64).split('\0')[0] !== game || (!held && Date.now() - st.mtimeMs > 30000) || st.size !== 64 + w * h * 4 || w !== W || h !== H) return null; return {w, h, data: new Uint8ClampedArray(b.buffer, b.byteOffset + 64, w * h * 4)}; } catch { return null; } finally { if (fd !== undefined) closeSync(fd); } }
/** the words the menu put on that card (paint.mjs, beside it), so that the game's program goes on with the same ones; null when they are not this game's and fresh */
export function startWords(game) { const f = (process.env.ULTRA_START_FILE || '/run/ultra-start.rgba') + '.json'; try { const w = JSON.parse(readFileSync(f, 'utf8')); return w.id === game && Date.now() - statSync(f).mtimeMs < 30000 && typeof w.title === 'string' ? w : null; } catch { return null; } }
