// Checked-against: VN(drawList ...) in ultra_native.c, 23 Dec 2026. node draw-list-c.test.mjs : the native half with stand-in GL calls (needs gcc or cc): good lines are drawn, bad ones are not, and nothing past the list is read
import '../own_tmp.mjs'; import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs'; import {fileURLToPath} from 'node:url'; import {execFileSync} from 'node:child_process'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
const s = readFileSync(fileURLToPath(new URL('./ultra_native.c', import.meta.url)), 'utf8'), i = s.indexOf('VN(drawList,'), body = s.slice(i, s.indexOf('VN(drawRangeElements', i));
const c = `#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <assert.h>
typedef unsigned GLenum; typedef int GLint, GLsizei; typedef float GLfloat;
enum {GL_UNSIGNED_BYTE = 0x1401, GL_UNSIGNED_SHORT = 0x1403, GL_UNSIGNED_INT = 0x1405, GL_TRIANGLES = 4, GL_FALSE = 0};
static int draws, inst, sends, tal; static unsigned vao, seen[64], off[64]; static float place[16];
static void glUniformMatrix4fv(int a, int n, int t, const float *m) { (void)a; (void)n; (void)t; memcpy(place, m, 64); sends++; }
static void glBindVertexArray(unsigned v) { vao = v; }
static void tally(int m, long long n, long long k) { (void)m; (void)n; (void)k; tal++; }
static void glDrawElements(int m, int n, GLenum t, void *o) { (void)m; (void)n; (void)t; seen[draws] = vao; off[draws++] = (unsigned)(uintptr_t)o; }
static void glDrawElementsInstanced(int m, int n, GLenum t, void *o, int k) { inst += k; glDrawElements(m, n, t, o); }
static const void *A1; static size_t L1; static double N[4];
#define P(k) A1
#define LEN(k) L1
#define I(k) ((int32_t)(int64_t)N[k])
#define U(k) ((uint32_t)(int64_t)N[k])
#define VN(name, body) static void v_##name(void) { body; }
${body}
static uint32_t w[32 * 22];
static void line(int i, uint32_t v, uint32_t n, uint32_t t, uint32_t o, uint32_t k) { uint32_t *q = w + i * 22; q[0] = v; q[1] = n; q[2] = t; q[3] = o; q[4] = k; float m[16]; for (int j = 0; j < 16; j++) m[j] = i * 100 + j; memcpy(q + 6, m, 64); }
static void go(size_t bytes, double n, double at) { draws = inst = sends = tal = 0; A1 = w; L1 = bytes; N[0] = at; N[2] = n; N[3] = 77; v_drawList(); }
int main(void) { for (int i = 0; i < 32; i++) line(i, i + 1, 3, GL_UNSIGNED_SHORT, 6, 0);
  go(5 * 88, 5, 2); assert(draws == 5 && tal == 5 && sends == 5 && vao == 77 && seen[4] == 5 && off[4] == 6 && place[1] == 401);
  go(5 * 88, 2, 2); assert(draws == 2); go(5 * 88, 1e9, 2); assert(draws == 5); go(5 * 88 - 1, 5, 2); assert(draws == 4); go(0, 5, 2); assert(!draws && vao == 77); go(5 * 88, -1, 2); assert(!draws); go(87, 9, 2); assert(!draws);
  go(3 * 88, 3, -1); assert(draws == 3 && !sends);
  line(0, 0, 3, GL_UNSIGNED_SHORT, 0, 0); line(1, 1, 0, GL_UNSIGNED_SHORT, 0, 0); line(2, 1, 0xfffffffd, GL_UNSIGNED_SHORT, 0, 0); line(3, 1, 3, 0x1406, 0, 0); line(4, 1, 3, GL_UNSIGNED_SHORT, 5, 0); line(5, 1, 3, GL_UNSIGNED_INT, 6, 0); line(6, 1, 3, GL_UNSIGNED_SHORT, 0, 0x80000000u);
  go(7 * 88, 7, 2); assert(!draws && !tal && !sends && vao == 77);
  line(7, 9, 3, GL_UNSIGNED_INT, 8, 4); go(8 * 88, 8, 2); assert(draws == 1 && inst == 4 && seen[0] == 9);
  A1 = 0; L1 = 880; draws = 0; N[2] = 5; v_drawList(); assert(!draws); puts("draw list native ok"); return 0; }
`;
const d = mkdtempSync(join(tmpdir(), 'draw-list-')), f = join(d, 't.c'), x = join(d, 't.exe'); writeFileSync(f, c); let cc = 'gcc'; try { execFileSync(cc, ['--version'], {stdio: 'ignore'}); } catch { cc = 'cc'; }
execFileSync(cc, ['-O1', '-Wall', '-Wextra', '-Werror', '-Wno-implicit-fallthrough', f, '-o', x], {stdio: 'inherit'}); process.stdout.write(execFileSync(x));
