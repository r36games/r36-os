// Checked-against: tile-close-c.test.mjs, draw-list-c.test.mjs (the same way: the native half with stand-in GL calls). 27 Dec 2026. node lists-c.test.mjs (needs gcc or cc):
// THE DRIVER'S LISTS OF ANY LENGTH: how many is asked first, and there is room for that many. A page that asked for COMPRESSED_TEXTURE_FORMATS ended with SIGSEGV on a real Ultra: the room was for four.
// The stand-in driver writes as a real one does, as many as it has, whatever room it was given; the address checker stops the program at the first number beside the room
import '../own_tmp.mjs'; import assert from 'node:assert/strict'; import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs'; import {fileURLToPath} from 'node:url'; import {execFileSync, spawnSync} from 'node:child_process'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
const s = readFileSync(process.env.LISTS_SRC || fileURLToPath(new URL('./ultra_native.c', import.meta.url)), 'utf8'), cut = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, 'not found: ' + a); return s.slice(i, j); };
const c = `#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef unsigned GLenum, GLuint; typedef int GLint; typedef float GLfloat;
typedef struct { double n; } Slot; typedef struct Cmd { Slot a[4]; int64_t r[4]; float rf[4]; char *rs; GLint rn; } Cmd;
#define U(k) ((uint32_t)(int64_t)c->a[k].n)
#define VN(n, ...) static void b_##n(Cmd *c) { __VA_ARGS__; }
#define RV(n, ...) static void b_##n(Cmd *c) { c->r[0] = (int64_t)(__VA_ARGS__); }
static int have = 57, asked;   /* (what the driver has) */
static int size(GLenum p) { switch (p) { case 0x86A2: case 0x87FE: case 0x8DF9: return -1; case 0x86A3: case 0x87FF: case 0x8DF8: asked++; return have; case 0x0BA2: return 4; case 0x0BA6: return 16; case 0x92BE: return 8; default: return 1; } }
static void glGetIntegerv(GLenum p, GLint *v) { int n = size(p); if (n < 0) { *v = have; return; } for (int i = 0; i < n; i++) v[i] = 100 + i; }
static void glGetFloatv(GLenum p, GLfloat *v) { int n = size(p); for (int i = 0; i < n; i++) v[i] = .5f + (float)i; }
static void glGetProgramiv(GLuint g, GLenum k, GLint *v) { (void)g; int n = k == 0x8267 ? 3 : 1; for (int i = 0; i < n; i++) v[i] = 7 + i; }
static void glGetActiveUniformBlockiv(GLuint g, GLuint i, GLenum k, GLint *v) { (void)g; (void)i; if (k == 0x8A43) for (int j = 0; j < have; j++) v[j] = 200 + j; else *v = k == 0x8A42 ? have : 3; }
${cut('static GLint listLen(', 'VN(getString,')}
${cut('RV(getProgramParameter,', '\nRV(getShaderParameter,')}
${cut('RV(getActiveUniformBlockParameter,', '\n\n')}
static void list(void (*f)(Cmd *), GLenum p, int from) { Cmd c; memset(&c, 0, sizeof c); c.a[0].n = p; f(&c); const GLint *v = (const GLint *)c.rs; assert(v && c.rn == have); for (int i = 0; i < have; i++) assert(v[i] == from + i); free(c.rs); }
int main(void) { const int many[] = {57, 1, 0, 4, 300, 5}; for (size_t k = 0; k < sizeof many / sizeof *many; k++) { have = many[k]; asked = 0; list(b_getInts, 0x86A3, 100); list(b_getInts, 0x87FF, 100); list(b_getInts, 0x8DF8, 100); list(b_getActiveUniformBlockIndices, 1, 200); assert(asked == (have ? 3 : 0)); }
  have = 57; Cmd c; memset(&c, 0, sizeof c); c.a[0].n = 0x0BA2; b_getInts(&c); assert(!c.rs && c.r[0] == 100 && c.r[3] == 103); c.a[0].n = 0x0BA6; b_getInts(&c); assert(!c.rs && c.r[3] == 103); c.a[0].n = 0x92BE; b_getInts(&c); assert(!c.rs);
  c.a[0].n = 0x0BA2; b_getFloats(&c); assert(c.rf[3] == 3.5f); c.a[0].n = 0x86A3; b_getFloats(&c); assert(c.rf[0] == 0); c.a[0].n = 0x0BA6; b_getFloats(&c);
  c.a[1].n = 0x8267; b_getProgramParameter(&c); assert(c.r[0] == 7); c.a[2].n = 0x8A43; b_getActiveUniformBlockParameter(&c); assert(c.r[0] == 0); c.a[2].n = 0x8A3F; b_getActiveUniformBlockParameter(&c); assert(c.r[0] == 3);
  puts("every list has the room its driver needs: fine"); return 0; }
`;
const d = mkdtempSync(join(tmpdir(), 'lists-')), f = join(d, 't.c'), x = join(d, 't.exe'); writeFileSync(f, c); let cc = 'gcc'; try { execFileSync(cc, ['--version'], {stdio: 'ignore'}); } catch { cc = 'cc'; }
const checked = spawnSync(cc, ['-O1', '-g', '-Wall', '-Wextra', '-Werror', '-Wno-misleading-indentation', '-fsanitize=address,undefined', f, '-o', x], {stdio: 'ignore'}).status === 0; if (!checked) execFileSync(cc, ['-O1', '-Wall', '-Wextra', '-Werror', '-Wno-misleading-indentation', f, '-o', x], {stdio: 'inherit'});
process.stdout.write(execFileSync(x)); if (!checked) console.log('(without the address checker, which is not on this computer)');
// the page's answer is as long as the list: the row in the table, and the answer that is built from it
assert.match(s, /E\(getInts, "n", 'L', 0\)/); assert.match(s, /E\(getActiveUniformBlockIndices, "nn", 'L', 0\)/); assert.match(cut("case 'L':", "case 'f':"), /int n = v \? c->rn : 4;.*free\(c->rs\); c->rs = NULL;/);
