// Checked-against: draw-list-c.test.mjs (the same way: the native half with stand-in GL calls), tileNote, tileGone and w_close in ultra_native.c. 26 Dec 2026. node tile-close-c.test.mjs (needs gcc or cc):
// a framebuffer that had a picture joined in the chip is let go before the window's graphics are. NVIDIA's driver 580.178.04 falls over in SDL_GL_DeleteContext when one is left (Blackline on the build box, code -11; no console did)
import '../own_tmp.mjs'; import assert from 'node:assert/strict'; import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs'; import {fileURLToPath} from 'node:url'; import {execFileSync} from 'node:child_process'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
const s = readFileSync(process.env.TILE_SRC || fileURLToPath(new URL('./ultra_native.c', import.meta.url)), 'utf8'), cut = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, 'not found: ' + a); return s.slice(i, j); };
// every join is noted, and the close lets them go first
assert.equal((s.match(/\bfbTexMsExt\((?!GLenum)[^;]*;(?= tileNote\()/g) || []).length, (s.match(/\bfbTexMsExt\([^;]*;/g) || []).length, 'a join that is not noted');
const close = cut('FN(w_close)', '/* tilesamples()'); assert.ok(close.indexOf('tileGone()') > close.indexOf('SDL_GL_MakeCurrent(win, ctx)') && close.indexOf('tileGone()') < close.indexOf('SDL_GL_DeleteContext(ctx)'), 'the close lets them go first, with the graphics in hand');
const c = `#include <assert.h>
#include <stdio.h>
typedef unsigned GLenum, GLuint; typedef int GLint;
enum {GL_READ_FRAMEBUFFER = 0x8CA8, GL_DRAW_FRAMEBUFFER = 0x8CA9, GL_FRAMEBUFFER = 0x8D40, GL_READ_FRAMEBUFFER_BINDING = 0x8CAA, GL_DRAW_FRAMEBUFFER_BINDING = 0x8CA6};
static int rd, dr, gone[16], n; static void glGetIntegerv(GLenum w, GLint *v) { *v = w == GL_READ_FRAMEBUFFER_BINDING ? rd : dr; }
static void glBindFramebuffer(GLenum t, GLuint f) { (void)t; rd = dr = (int)f; } static void glDeleteFramebuffers(int k, const GLuint *f) { assert(k == 1 && !rd && !dr); gone[*f]++; n++; }
${cut('static GLuint tileTop;', '\nstatic GLint rttN[')}
int main(void) { dr = 5; tileGone(); assert(!n && dr == 5);   /* nothing joined: nothing is touched */
  dr = 6; rd = 2; tileNote(GL_FRAMEBUFFER); dr = 3; tileNote(GL_DRAW_FRAMEBUFFER); tileNote(GL_READ_FRAMEBUFFER); assert(tileTop == 6);
  tileGone(); assert(n == 6 && gone[6] == 1 && gone[3] == 1 && gone[2] == 1 && !gone[7] && !tileTop); tileGone(); assert(n == 6);
  rd = 9; dr = 0; tileNote(GL_READ_FRAMEBUFFER); assert(tileTop == 9); puts("a joined framebuffer goes before the graphics do: fine"); return 0; }
`;
const d = mkdtempSync(join(tmpdir(), 'tile-close-')), f = join(d, 't.c'), x = join(d, 't.exe'); writeFileSync(f, c); let cc = 'gcc'; try { execFileSync(cc, ['--version'], {stdio: 'ignore'}); } catch { cc = 'cc'; }
execFileSync(cc, ['-O1', '-Wall', '-Wextra', '-Werror', f, '-o', x], {stdio: 'inherit'}); process.stdout.write(execFileSync(x));
