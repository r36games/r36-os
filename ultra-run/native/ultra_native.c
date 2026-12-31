/* Checked-against: ultra-browser.sh (the WPE kiosk launcher) and the three browsers on the console: each puts a web page,
 * a compositor and a second process between BLACKLINE's WebGL calls and the graphics chip, and none can be told to stop
 * taking a canvas-sized block per frame. Existing node WebGL bindings (headless-gl: WebGL1 only; node-gles: unmaintained,
 * x64 ANGLE only; webgl-raub: desktop GL through GLEW) do not give WebGL2 on GLES3 for aarch64.
 * This is the native half of ultra-run: an SDL2 window with a GLES3 context, WebGL2 calls passed to GLES3 (at once, or
 * through a ring to a graphics thread), key events, and (ultra_audio.c) the sound mixer. Loaded by ultra-run.mjs as
 * ultra_native.node. */
#define NAPI_VERSION 8
#define _GNU_SOURCE
#include <node_api.h>
#include <SDL2/SDL.h>
#include <GLES3/gl3.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <pthread.h>
#include <stdatomic.h>

napi_value ultra_audio_init(napi_env env, napi_value exports);
void ultra_rumble_init(napi_env env, napi_value exports);   /* (ultra_rumble.c: the vibration motor's thread) */
void ultra_gpuc_init(napi_env env, napi_value exports);   /* (ultra_gpuc.c: the GPU counters, 0.3.8) */

static SDL_Window *win; static SDL_GLContext ctx; static int scrW, scrH;
static GLuint backFbo, backTex, backDepth, backRead; static int backW, backH, backWant, backN;
#include <stdio.h>
static int prof, synclog; static uint64_t profNs, profCalls;

/* ---- one GL call: its arguments read once on the game's thread, its body run there or on the graphics thread ----
 * Every call is a table row: name, body, argument kinds, what it answers. The game's thread reads the JS arguments into
 * a Cmd. With the graphics thread off the body runs at once. With it on (open(..., true)) the Cmd goes into a ring that
 * a second thread empties: that thread owns the GL context, so the driver's work and the swap no longer hold up the
 * game. Calls that answer (queries, create*, readPixels) wait for the thread; all others return at once with their data
 * copied (64 bytes or less inside the Cmd, more in a block the thread frees). */
#define MAXA 12
typedef struct { double n; uint8_t *p; size_t len; } Slot;
struct Fn;
typedef struct Cmd { const struct Fn *fn; uint32_t argc, own; Slot a[MAXA]; uint8_t esz[MAXA]; int64_t r[4]; float rf[4]; char *rs; GLint rn; uint8_t in[64]; } Cmd;
typedef struct Fn { const char *name; void (*body)(Cmd *); const char *sig; char ret; void (*prep)(Cmd *); } Fn;
#define I(k) ((int32_t)(int64_t)c->a[k].n)
#define U(k) ((uint32_t)(int64_t)c->a[k].n)
#define F(k) ((GLfloat)c->a[k].n)
#define D(k) (c->a[k].n)
#define B(k) ((GLboolean)(c->a[k].n != 0))
#define P(k) (c->a[k].p)
#define LEN(k) (c->a[k].len)
#define ESZ(k) (c->esz[k])
#define AC (c->argc)
#define S(k) ((const char *)c->a[k].p)
static napi_value mki(napi_env env, int32_t v) { napi_value r; napi_create_int32(env, v, &r); return r; }
static napi_value mku(napi_env env, uint32_t v) { napi_value r; napi_create_uint32(env, v, &r); return r; }
static napi_value mkd(napi_env env, double v) { napi_value r; napi_create_double(env, v, &r); return r; }
static napi_value mks(napi_env env, const char *s) { napi_value r; napi_create_string_utf8(env, s ? s : "", NAPI_AUTO_LENGTH, &r); return r; }
#define FN(n) static napi_value n(napi_env env, napi_callback_info info)
#define ARGS(N) napi_value a[N]; size_t argc = N; napi_get_cb_info(env, info, &argc, a, NULL, NULL)

/* the bytes behind a typed array, DataView or ArrayBuffer; 0 for anything else (null) */
static int bytes(napi_env env, napi_value v, uint8_t **p, size_t *len, size_t *esz) {
  bool is = false; *p = NULL; *len = 0; *esz = 1;
  if (napi_is_typedarray(env, v, &is) == napi_ok && is) {
    static const int sz[] = {1, 1, 1, 2, 2, 4, 4, 4, 8, 8, 8}; napi_typedarray_type t; size_t n; void *d;
    napi_get_typedarray_info(env, v, &t, &n, &d, NULL, NULL); *esz = sz[t]; *p = d; *len = n * sz[t]; return 1; }
  if (napi_is_dataview(env, v, &is) == napi_ok && is) { void *d; size_t n; napi_get_dataview_info(env, v, &n, &d, NULL, NULL); *p = d; *len = n; return 1; }
  if (napi_is_arraybuffer(env, v, &is) == napi_ok && is) { void *d; size_t n; napi_get_arraybuffer_info(env, v, &d, &n); *p = d; *len = n; return 1; }
  return 0;
}

static atomic_ullong stDraws, stTris;   /* draw calls and triangles since the last ask */
static inline void tally(GLenum mode, int64_t count, int64_t inst) { atomic_fetch_add_explicit(&stDraws, 1, memory_order_relaxed);
  atomic_fetch_add_explicit(&stTris, (uint64_t)((mode == 4 ? count / 3 : mode == 5 || mode == 6 ? (count > 2 ? count - 2 : 0) : 0) * inst), memory_order_relaxed); }

#define VN(n, ...) static void b_##n(Cmd *c) { __VA_ARGS__; }
#define RV(n, ...) static void b_##n(Cmd *c) { c->r[0] = (int64_t)(__VA_ARGS__); }

VN(activeTexture, glActiveTexture(U(0)))
VN(attachShader, glAttachShader(U(0), U(1)))
VN(bindBuffer, glBindBuffer(U(0), U(1)))
VN(bindBufferBase, glBindBufferBase(U(0), U(1), U(2)))
VN(bindFramebuffer, glBindFramebuffer(U(0), U(1)))
VN(bindRenderbuffer, glBindRenderbuffer(U(0), U(1)))
VN(bindTexture, glBindTexture(U(0), U(1)))
VN(bindVertexArray, glBindVertexArray(U(0)))
VN(blendColor, glBlendColor(F(0), F(1), F(2), F(3)))
VN(blendEquation, glBlendEquation(U(0)))
VN(blendEquationSeparate, glBlendEquationSeparate(U(0), U(1)))
VN(blendFunc, glBlendFunc(U(0), U(1)))
VN(blendFuncSeparate, glBlendFuncSeparate(U(0), U(1), U(2), U(3)))
VN(blitFramebuffer, glBlitFramebuffer(I(0), I(1), I(2), I(3), I(4), I(5), I(6), I(7), U(8), U(9)))
RV(checkFramebufferStatus, glCheckFramebufferStatus(U(0)))
VN(clear, glClear(U(0)))
VN(clearColor, glClearColor(F(0), F(1), F(2), F(3)))
VN(clearDepth, glClearDepthf(F(0)))
VN(clearStencil, glClearStencil(I(0)))
VN(colorMask, glColorMask(B(0), B(1), B(2), B(3)))
VN(compileShader, glCompileShader(U(0)))
VN(copyTexSubImage2D, glCopyTexSubImage2D(U(0), I(1), I(2), I(3), I(4), I(5), I(6), I(7)))
RV(createProgram, glCreateProgram())
RV(createShader, glCreateShader(U(0)))
VN(cullFace, glCullFace(U(0)))
VN(deleteProgram, glDeleteProgram(U(0)))
VN(deleteShader, glDeleteShader(U(0)))
VN(depthFunc, glDepthFunc(U(0)))
VN(depthMask, glDepthMask(B(0)))
VN(depthRange, glDepthRangef(F(0), F(1)))
VN(detachShader, glDetachShader(U(0), U(1)))
VN(disable, glDisable(U(0)))
VN(disableVertexAttribArray, glDisableVertexAttribArray(U(0)))
VN(drawArrays, tally(U(0), I(2), 1); glDrawArrays(U(0), I(1), I(2)))
VN(drawArraysInstanced, tally(U(0), I(2), I(3)); glDrawArraysInstanced(U(0), I(1), I(2), I(3)))
VN(drawElements, tally(U(0), I(1), 1); glDrawElements(U(0), I(1), U(2), (void *)(uintptr_t)U(3)))
VN(drawElementsInstanced, tally(U(0), I(1), I(4)); glDrawElementsInstanced(U(0), I(1), U(2), (void *)(uintptr_t)U(3), I(4)))
/* many still things in one call (23 Dec 2026): 22 words each: vertex array, indices, index type, byte offset, copies (0: not instanced), 0, then the 4x4 place as floats.
   The list is copied into the ring like any other array, so the game may write the next one at once. No more is read than was handed over; a line that makes no sense is left out.
   The wrapper (gl.ultraList) writes the list and leaves out dead vertex arrays; a uniform of another program is a GL error and the old place is used. Left behind: the vertex array named in the last argument, and the last drawn place in the uniform; program, textures and state are not touched. */
VN(drawList, { const uint32_t *w = (const uint32_t *)P(1); GLint at = I(0); size_t n = w ? LEN(1) / 88 : 0; if (I(2) < 0) n = 0; else if ((size_t)I(2) < n) n = (size_t)I(2);
  for (size_t i = 0; i < n; i++, w += 22) { GLenum t = w[2]; uint32_t e = t == GL_UNSIGNED_INT ? 4 : t == GL_UNSIGNED_SHORT ? 2 : t == GL_UNSIGNED_BYTE ? 1 : 0;
    if (!e || !w[0] || !w[1] || w[1] > 0x7fffffffu || w[3] % e || w[4] > 0x7fffffffu) continue;
    if (at >= 0) glUniformMatrix4fv(at, 1, GL_FALSE, (const GLfloat *)(w + 6));
    glBindVertexArray(w[0]); tally(GL_TRIANGLES, (GLsizei)w[1], w[4] ? (GLsizei)w[4] : 1);
    if (w[4]) glDrawElementsInstanced(GL_TRIANGLES, (GLsizei)w[1], t, (void *)(uintptr_t)w[3], (GLsizei)w[4]); else glDrawElements(GL_TRIANGLES, (GLsizei)w[1], t, (void *)(uintptr_t)w[3]); }
  glBindVertexArray(U(3)); })
VN(drawRangeElements, tally(U(0), I(3), 1); glDrawRangeElements(U(0), U(1), U(2), I(3), U(4), (void *)(uintptr_t)U(5)))
VN(enable, glEnable(U(0)))
VN(enableVertexAttribArray, glEnableVertexAttribArray(U(0)))
VN(finish, glFinish())
VN(flush, glFlush())
VN(framebufferRenderbuffer, glFramebufferRenderbuffer(U(0), U(1), U(2), U(3)))
VN(framebufferTexture2D, glFramebufferTexture2D(U(0), U(1), U(2), U(3), I(4)))
VN(framebufferTextureLayer, glFramebufferTextureLayer(U(0), U(1), U(2), I(3), I(4)))
VN(frontFace, glFrontFace(U(0)))
VN(generateMipmap, glGenerateMipmap(U(0)))
RV(getError, glGetError())
VN(hint, glHint(U(0), U(1)))
VN(lineWidth, glLineWidth(F(0)))
VN(linkProgram, glLinkProgram(U(0)))
VN(pixelStorei, glPixelStorei(U(0), I(1)))
VN(polygonOffset, glPolygonOffset(F(0), F(1)))
VN(readBuffer, glReadBuffer(U(0)))
VN(renderbufferStorage, glRenderbufferStorage(U(0), U(1), I(2), I(3)))
VN(renderbufferStorageMultisample, glRenderbufferStorageMultisample(U(0), I(1), U(2), I(3), I(4)))
/* (23 Dec 2026) smooth edges joined inside the chip: EXT_multisampled_render_to_texture. The samples live only in the chip's tile memory and one joined picture
 * is written out, where renderbufferStorageMultisample and a blit write every sample to memory and read them all back. The two functions are asked for when the
 * window opens; rttLoad() says no unless the driver names the extension too (Mesa hands out a function for any name it knows, working or not). */
typedef void (*RbMsExt)(GLenum, GLsizei, GLenum, GLsizei, GLsizei); typedef void (*FbTexMsExt)(GLenum, GLenum, GLenum, GLuint, GLint, GLsizei);
static RbMsExt rbMsExt; static FbTexMsExt fbTexMsExt; static GLuint tileTop;   /* the highest framebuffer name that has had a picture joined in the chip */
/* (26 Dec 2026) NVIDIA's driver 580.178.04 falls over in the close (SDL_GL_DeleteContext) when a framebuffer joined this way is still there: a small program of nothing else shows it. So they are let go first, in w_close */
static void tileNote(GLenum t) { GLint f = 0; glGetIntegerv(t == GL_READ_FRAMEBUFFER ? GL_READ_FRAMEBUFFER_BINDING : GL_DRAW_FRAMEBUFFER_BINDING, &f); if ((GLuint)f > tileTop) tileTop = (GLuint)f; }
static void tileGone(void) { if (!tileTop) return; glBindFramebuffer(GL_FRAMEBUFFER, 0); for (GLuint i = 1; i <= tileTop; i++) glDeleteFramebuffers(1, &i); tileTop = 0; }
static GLint rttN[8]; static int rttNs;
/* the sample count this chip really has for the count asked. Mesa rounds a depth buffer's 2 up to the Mali-G31's 4 but leaves the colour picture's at 2, and the two together are then
 * refused (FRAMEBUFFER_INCOMPLETE_MULTISAMPLE, nothing drawn): found 23 Dec 2026 on the console's own Mesa 26.0.4. So both are rounded here, to the same count. More than the most: left for the driver to refuse. */
static GLsizei rttCount(GLsizei s) { int best = 0; if (s <= 0) return s; for (int i = 0; i < rttNs; i++) if (rttN[i] >= s && rttN[i] > 1 && (!best || rttN[i] < best)) best = rttN[i]; return best ? best : s; }
static void rttLoad(void) { backFbo = backTex = backDepth = backRead = 0; backWant = backN = 0;   /* (a new window: the old one's pictures went with it) */ rbMsExt = NULL; fbTexMsExt = NULL; rttNs = 0; if (!SDL_GL_ExtensionSupported("GL_EXT_multisampled_render_to_texture")) return;
  RbMsExt r = (RbMsExt)SDL_GL_GetProcAddress("glRenderbufferStorageMultisampleEXT"); FbTexMsExt t = (FbTexMsExt)SDL_GL_GetProcAddress("glFramebufferTexture2DMultisampleEXT");
  GLint n = 0; glGetInternalformativ(GL_RENDERBUFFER, GL_RGBA8, GL_NUM_SAMPLE_COUNTS, 1, &n); rttNs = n < 0 ? 0 : n > 8 ? 8 : n; if (rttNs) glGetInternalformativ(GL_RENDERBUFFER, GL_RGBA8, GL_SAMPLES, rttNs, rttN);
  if (r && t) { rbMsExt = r; fbTexMsExt = t; } }
VN(renderbufferStorageMultisampleEXT, { if (rbMsExt) rbMsExt(U(0), rttCount(I(1)), U(2), I(3), I(4)); })
VN(framebufferTexture2DMultisampleEXT, { if (fbTexMsExt) { fbTexMsExt(U(0), U(1), U(2), U(3), I(4), rttCount(I(5))); tileNote(U(0)); } })
VN(sampleCoverage, glSampleCoverage(F(0), B(1)))
VN(scissor, glScissor(I(0), I(1), I(2), I(3)))
VN(stencilFunc, glStencilFunc(U(0), I(1), U(2)))
VN(stencilFuncSeparate, glStencilFuncSeparate(U(0), U(1), I(2), U(3)))
VN(stencilMask, glStencilMask(U(0)))
VN(stencilMaskSeparate, glStencilMaskSeparate(U(0), U(1)))
VN(stencilOp, glStencilOp(U(0), U(1), U(2)))
VN(stencilOpSeparate, glStencilOpSeparate(U(0), U(1), U(2), U(3)))
VN(texParameterf, glTexParameterf(U(0), U(1), F(2)))
VN(texParameteri, glTexParameteri(U(0), U(1), I(2)))
VN(texStorage2D, glTexStorage2D(U(0), I(1), U(2), I(3), I(4)))
VN(texStorage3D, glTexStorage3D(U(0), I(1), U(2), I(3), I(4), I(5)))
VN(uniform1f, glUniform1f(I(0), F(1)))
VN(uniform2f, glUniform2f(I(0), F(1), F(2)))
VN(uniform3f, glUniform3f(I(0), F(1), F(2), F(3)))
VN(uniform4f, glUniform4f(I(0), F(1), F(2), F(3), F(4)))
VN(uniform1i, glUniform1i(I(0), I(1)))
VN(uniform2i, glUniform2i(I(0), I(1), I(2)))
VN(uniform3i, glUniform3i(I(0), I(1), I(2), I(3)))
VN(uniform4i, glUniform4i(I(0), I(1), I(2), I(3), I(4)))
VN(uniform1ui, glUniform1ui(I(0), U(1)))
VN(uniform2ui, glUniform2ui(I(0), U(1), U(2)))
VN(uniform3ui, glUniform3ui(I(0), U(1), U(2), U(3)))
VN(uniform4ui, glUniform4ui(I(0), U(1), U(2), U(3), U(4)))
VN(uniformBlockBinding, glUniformBlockBinding(U(0), U(1), U(2)))
VN(useProgram, glUseProgram(U(0)))
VN(validateProgram, glValidateProgram(U(0)))
VN(vertexAttribDivisor, glVertexAttribDivisor(U(0), U(1)))
VN(vertexAttribPointer, glVertexAttribPointer(U(0), I(1), U(2), B(3), I(4), (void *)(uintptr_t)U(5)))
VN(vertexAttribIPointer, glVertexAttribIPointer(U(0), I(1), U(2), I(3), (void *)(uintptr_t)U(4)))
VN(vertexAttrib1f, glVertexAttrib1f(U(0), F(1)))
VN(vertexAttrib2f, glVertexAttrib2f(U(0), F(1), F(2)))
VN(vertexAttrib3f, glVertexAttrib3f(U(0), F(1), F(2), F(3)))
VN(vertexAttrib4f, glVertexAttrib4f(U(0), F(1), F(2), F(3), F(4)))
VN(viewport, glViewport(I(0), I(1), I(2), I(3)))
RV(getAttribLocation, glGetAttribLocation(U(0), S(1)))
RV(getUniformLocation, glGetUniformLocation(U(0), S(1)))
RV(getUniformBlockIndex, glGetUniformBlockIndex(U(0), S(1)))
VN(bindAttribLocation, glBindAttribLocation(U(0), U(1), S(2)))
VN(shaderSource, { const char *s = S(1); glShaderSource(U(0), 1, &s, NULL); })

#define GEN(n, glgen) static void b_##n(Cmd *c) { GLuint id = 0; glgen(1, &id); c->r[0] = id; }
#define DEL(n, gldel) static void b_##n(Cmd *c) { GLuint id = U(0); gldel(1, &id); }
GEN(createBuffer, glGenBuffers) DEL(deleteBuffer, glDeleteBuffers)
GEN(createFramebuffer, glGenFramebuffers) DEL(deleteFramebuffer, glDeleteFramebuffers)
GEN(createRenderbuffer, glGenRenderbuffers) DEL(deleteRenderbuffer, glDeleteRenderbuffers)
GEN(createTexture, glGenTextures) DEL(deleteTexture, glDeleteTextures)
GEN(createVertexArray, glGenVertexArrays) DEL(deleteVertexArray, glDeleteVertexArrays)

/* prep: run on the game's thread after the arguments are read: narrows a data argument to the bytes the call uses, so
 * only those are copied for the graphics thread. k = the data argument; its element offset and count follow it. */
static void narrow(Cmd *c, int k, int o) { if (!P(k)) return; size_t e = ESZ(k), off = AC > (uint32_t)o ? U(o) * e : 0; if (off > LEN(k)) off = LEN(k);
  size_t n = AC > (uint32_t)o + 1 && U(o + 1) ? U(o + 1) * e : LEN(k) - off; if (n > LEN(k) - off) n = LEN(k) - off; c->a[k].p += off; c->a[k].len = n; }
static void prep1(Cmd *c) { narrow(c, 1, 2); } static void prep2(Cmd *c) { narrow(c, 2, 3); } static void prepBD(Cmd *c) { narrow(c, 1, 3); }
static void prepOff(Cmd *c, int k, size_t unit) { if (P(k) && AC > (uint32_t)k + 1) { size_t off = U(k + 1) * unit; if (off > LEN(k)) off = LEN(k); c->a[k].p += off; c->a[k].len -= off; } }
static void prep8(Cmd *c) { prepOff(c, 8, 1); } static void prep9(Cmd *c) { prepOff(c, 9, 1); } static void prep10(Cmd *c) { prepOff(c, 10, 1); }
static void prepRead(Cmd *c) { prepOff(c, 6, ESZ(6)); }

/* bufferData(target, size | data, usage, srcOffset(elements), length(elements)) */
VN(bufferData, { if (P(1)) glBufferData(U(0), LEN(1), P(1), U(2)); else glBufferData(U(0), (GLsizeiptr)D(1), NULL, U(2)); })
VN(bufferSubData, { if (P(2)) glBufferSubData(U(0), (GLintptr)D(1), LEN(2), P(2)); })
VN(copyBufferSubData, glCopyBufferSubData(U(0), U(1), (GLintptr)D(2), (GLintptr)D(3), (GLsizeiptr)D(4)))
VN(getBufferSubData, { if (P(2)) { void *m = glMapBufferRange(U(0), (GLintptr)D(1), LEN(2), GL_MAP_READ_BIT); if (m) { memcpy(P(2), m, LEN(2)); glUnmapBuffer(U(0)); } } })
#define UV(n, comps, T, glfn) VN(n, { if (P(1)) glfn(I(0), (GLsizei)(LEN(1) / sizeof(T) / comps), (const T *)P(1)); })
UV(uniform1fv, 1, GLfloat, glUniform1fv) UV(uniform2fv, 2, GLfloat, glUniform2fv) UV(uniform3fv, 3, GLfloat, glUniform3fv) UV(uniform4fv, 4, GLfloat, glUniform4fv)
UV(uniform1iv, 1, GLint, glUniform1iv) UV(uniform2iv, 2, GLint, glUniform2iv) UV(uniform3iv, 3, GLint, glUniform3iv) UV(uniform4iv, 4, GLint, glUniform4iv)
UV(uniform1uiv, 1, GLuint, glUniform1uiv) UV(uniform2uiv, 2, GLuint, glUniform2uiv) UV(uniform3uiv, 3, GLuint, glUniform3uiv) UV(uniform4uiv, 4, GLuint, glUniform4uiv)
#define UM(n, comps, glfn) VN(n, { if (P(2)) glfn(I(0), (GLsizei)(LEN(2) / 4 / comps), B(1), (const GLfloat *)P(2)); })
UM(uniformMatrix2fv, 4, glUniformMatrix2fv) UM(uniformMatrix3fv, 9, glUniformMatrix3fv) UM(uniformMatrix4fv, 16, glUniformMatrix4fv)
#define VA(n, glfn) VN(n, { if (P(1)) glfn(U(0), (const GLfloat *)P(1)); })
VA(vertexAttrib1fv, glVertexAttrib1fv) VA(vertexAttrib2fv, glVertexAttrib2fv) VA(vertexAttrib3fv, glVertexAttrib3fv) VA(vertexAttrib4fv, glVertexAttrib4fv)

/* texImage2D(target, level, internalformat, w, h, border, format, type, bytes|null, byteOffset) */
VN(texImage2D, glTexImage2D(U(0), I(1), I(2), I(3), I(4), I(5), U(6), U(7), P(8)))
VN(texSubImage2D, glTexSubImage2D(U(0), I(1), I(2), I(3), I(4), I(5), U(6), U(7), P(8)))
VN(texImage3D, glTexImage3D(U(0), I(1), I(2), I(3), I(4), I(5), I(6), U(7), U(8), P(9)))
VN(texSubImage3D, glTexSubImage3D(U(0), I(1), I(2), I(3), I(4), I(5), I(6), I(7), U(8), U(9), P(10)))
VN(compressedTexImage2D, glCompressedTexImage2D(U(0), I(1), U(2), I(3), I(4), I(5), (GLsizei)LEN(6), P(6)))
VN(compressedTexSubImage2D, glCompressedTexSubImage2D(U(0), I(1), I(2), I(3), I(4), I(5), U(6), (GLsizei)LEN(7), P(7)))
/* readPixels(x, y, w, h, format, type, bytes | pbo offset, byteOffset) */
VN(readPixels, glReadPixels(I(0), I(1), I(2), I(3), U(4), U(5), P(6) ? (void *)P(6) : (void *)(uintptr_t)U(6)))
VN(drawBuffers, { size_t n = LEN(0) / 4; if (n > 16) n = 16; glDrawBuffers((GLsizei)n, (const GLenum *)P(0)); })
VN(invalidateFramebuffer, { size_t n = LEN(1) / 4; if (n > 16) n = 16; glInvalidateFramebuffer(U(0), (GLsizei)n, (const GLenum *)P(1)); })
VN(clearBufferfv, { if (P(2)) glClearBufferfv(U(0), I(1), (const GLfloat *)P(2)); })
VN(clearBufferiv, { if (P(2)) glClearBufferiv(U(0), I(1), (const GLint *)P(2)); })
VN(clearBufferuiv, { if (P(2)) glClearBufferuiv(U(0), I(1), (const GLuint *)P(2)); })
VN(clearBufferfi, glClearBufferfi(U(0), I(1), F(2), I(3)))

/* queries */
/* ANSWERS OF ANY LENGTH (27 Dec 2026). There was room for four numbers, and the driver writes one for every compressed format it knows: a page that asked for COMPRESSED_TEXTURE_FORMATS ended with SIGSEGV on a real Ultra. So the
 * driver is asked how many first, and the room is made for that many. These three are the only such lists in GLES 3.x; every other state is at most 16 numbers (a matrix), and has room for 64.
 * An answer 'L': r[0] numbers, in rs when it is a list, in r when it is one of the ordinary four */
static GLint listLen(GLenum p) { GLenum k = p == 0x86A3 ? 0x86A2 : p == 0x87FF ? 0x87FE : p == 0x8DF8 ? 0x8DF9 : 0; GLint n = 0;   /* COMPRESSED_TEXTURE_, PROGRAM_BINARY_ and SHADER_BINARY_FORMATS */
  if (!k) return -1; glGetIntegerv(k, &n); return n < 0 ? 0 : n; }
VN(getInts, { GLint n = listLen(U(0)); c->rn = n; if (n < 0) { GLint v[64] = {0}; glGetIntegerv(U(0), v); for (int i = 0; i < 4; i++) c->r[i] = v[i]; }
  else { GLint *v = calloc((size_t)n + 1, sizeof *v); if (n) glGetIntegerv(U(0), v); c->rs = (char *)v; } })
VN(getFloats, { GLfloat v[64] = {0}; if (listLen(U(0)) < 0) glGetFloatv(U(0), v); for (int i = 0; i < 4; i++) c->rf[i] = v[i]; })
VN(getString, { const char *s = (const char *)glGetString(U(0)); c->rs = strdup(s ? s : ""); })
RV(getProgramParameter, ({ GLint v[4] = {0}; glGetProgramiv(U(0), U(1), v); v[0]; }))   /* (a compute program's group size is three numbers) */
RV(getShaderParameter, ({ GLint v = 0; glGetShaderiv(U(0), U(1), &v); v; }))
VN(getProgramInfoLog, { GLint n = 0; glGetProgramiv(U(0), GL_INFO_LOG_LENGTH, &n); c->rs = calloc(n + 1, 1); glGetProgramInfoLog(U(0), n, NULL, c->rs); })
VN(getShaderInfoLog, { GLint n = 0; glGetShaderiv(U(0), GL_INFO_LOG_LENGTH, &n); c->rs = calloc(n + 1, 1); glGetShaderInfoLog(U(0), n, NULL, c->rs); })
static void active(Cmd *c, int uniform) { char *name = calloc(256, 1); GLsizei l = 0; GLint size = 0; GLenum type = 0;
  if (uniform) glGetActiveUniform(U(0), U(1), 256, &l, &size, &type, name); else glGetActiveAttrib(U(0), U(1), 256, &l, &size, &type, name);
  c->rs = name; c->r[0] = size; c->r[1] = type; }
VN(getActiveUniform, active(c, 1))
VN(getActiveAttrib, active(c, 0))
VN(getShaderPrecisionFormat, { GLint range[2] = {0, 0}; GLint prec = 0; glGetShaderPrecisionFormat(U(0), U(1), range, &prec); c->r[0] = range[0]; c->r[1] = range[1]; c->r[2] = prec; })
/* (the uniforms IN a block are a list as well: getActiveUniformBlockIndices, as many as the block says it has) */
RV(getActiveUniformBlockParameter, ({ GLint v = 0; if (U(2) != 0x8A43) glGetActiveUniformBlockiv(U(0), U(1), U(2), &v); v; }))
VN(getActiveUniformBlockIndices, { GLint n = 0; glGetActiveUniformBlockiv(U(0), U(1), 0x8A42, &n); if (n < 0) n = 0; GLint *v = calloc((size_t)n + 1, sizeof *v); if (n) glGetActiveUniformBlockiv(U(0), U(1), 0x8A43, v); c->rn = n; c->rs = (char *)v; })

/* ---- the canvas's own picture and the swap (bodies: they run wherever the GL context is) ---- */
/* backbuffer(w, h, depth): the canvas's own picture. The screen itself (0) when it is screen-sized and wants no depth,
 * otherwise a buffer of that size that present() stretches onto the screen. Leaves texture and renderbuffer bindings as found. */
/* backsamples(n) before it (23 Dec 2026): n smooth edge samples for that picture, joined inside the chip's tiles (rttLoad above). Only the joined picture is ever in memory. 0, or a driver without it: one sample, as before. */
static void b_backsamples(Cmd *c) { backWant = I(0) > 1 && rbMsExt && fbTexMsExt ? rttCount(I(0)) : 0; }
/* backspent(drawFb): the picture is finished, so its depth is not worth writing to memory. Said before anything else is bound or drawn. */
static void b_backspent(Cmd *c) { if (!backW) return; static const GLenum d[2] = {GL_DEPTH_ATTACHMENT, GL_STENCIL_ATTACHMENT};
  glBindFramebuffer(GL_DRAW_FRAMEBUFFER, backFbo); glInvalidateFramebuffer(GL_DRAW_FRAMEBUFFER, 2, d); glBindFramebuffer(GL_DRAW_FRAMEBUFFER, U(0)); }
static void b_backbuffer(Cmd *c) { int w = I(0), h = I(1), depth = B(2);
  if (w == scrW && h == scrH && !depth && !backWant) { backW = backH = 0; c->r[0] = 0; return; }
  GLint tex = 0, rb = 0, fb = 0; glGetIntegerv(GL_TEXTURE_BINDING_2D, &tex); glGetIntegerv(GL_RENDERBUFFER_BINDING, &rb); glGetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING, &fb);
  if (!backFbo) { glGenFramebuffers(1, &backFbo); glGenTextures(1, &backTex); }
  glBindTexture(GL_TEXTURE_2D, backTex); glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, NULL);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR); glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE); glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_SWIZZLE_A, GL_ONE);   /* (drawn on the screen it covers all that is behind it, showIt below) */
  glBindFramebuffer(GL_DRAW_FRAMEBUFFER, backFbo); backN = backWant;
 again:
  if (backN) { fbTexMsExt(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, backTex, 0, backN); tileNote(GL_DRAW_FRAMEBUFFER); } else glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, backTex, 0);
  if (depth) { if (!backDepth) glGenRenderbuffers(1, &backDepth); glBindRenderbuffer(GL_RENDERBUFFER, backDepth); if (backN) rbMsExt(GL_RENDERBUFFER, backN, GL_DEPTH24_STENCIL8, w, h); else glRenderbufferStorage(GL_RENDERBUFFER, GL_DEPTH24_STENCIL8, w, h);
    glFramebufferRenderbuffer(GL_DRAW_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_RENDERBUFFER, backDepth); }
  else glFramebufferRenderbuffer(GL_DRAW_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_RENDERBUFFER, 0);
  if (backN && glCheckFramebufferStatus(GL_DRAW_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) { backN = 0; goto again; }   /* (refused: the plain picture, never none) */
  if (backN) { if (!backRead) glGenFramebuffers(1, &backRead); glBindFramebuffer(GL_DRAW_FRAMEBUFFER, backRead); glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, backTex, 0); }   /* (the joined picture to copy from: a copy out of a target with samples may not stretch) */
  glBindTexture(GL_TEXTURE_2D, tex); glBindRenderbuffer(GL_RENDERBUFFER, rb); glBindFramebuffer(GL_DRAW_FRAMEBUFFER, fb); backW = w; backH = h;
  c->r[0] = backFbo; }
/* THE FINISHED PICTURE COVERS EVERYTHING BEHIND IT (28 Dec 2026). With no desktop SDL's kmsdrm always makes a screen with an alpha channel, whatever was asked for, and what is drawn with see-through parts leaves less than 1 in it. A chip that
 * counts it (the Raspberry Pi's) then lets the black behind show: the left 720 dots of the menu stood darker on a 1280 wide screen. So alpha is 1 at every dot before each swap; a screen without the channel needs nothing. Off on a Mali, the R36 Ultra's and the R36S's chip, whose screens never needed it; on the Raspberry Pi's (V3D) always, whole or not: there the menu was seen darker though its alpha read 1. ULTRA_OPAQUE=0 or 1: off or on, to measure.
 * whole: the caller knows that it is 1 everywhere already (ultra_webgl2.mjs). A clear of alpha alone is no clear to a Mali: it draws the whole screen once more, 129,600 blocks of 2 x 2 at 720 x 720, in every picture (28 Dec 2026, counted on an Ultra) */
static int opaque = -1;
static void showIt(int whole) { GLint fb = 0; if (opaque == 1 && whole) { SDL_GL_SwapWindow(win); return; } if (opaque) { glGetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING, &fb); if (fb) glBindFramebuffer(GL_DRAW_FRAMEBUFFER, 0); }
  if (opaque < 0) { const char *e = getenv("ULTRA_OPAQUE"); GLint bits = 0; glGetFramebufferAttachmentParameteriv(GL_DRAW_FRAMEBUFFER, GL_BACK, GL_FRAMEBUFFER_ATTACHMENT_ALPHA_SIZE, &bits); const char *r = (const char *)glGetString(GL_RENDERER);
    opaque = bits > 0 && (e && *e ? *e != '0' : !(r && strstr(r, "Mali"))); if (opaque && r && strstr(r, "V3D")) opaque = 2; }
  if (opaque == 2 || (opaque && !whole)) { GLfloat cc[4]; GLboolean cm[4], sc = glIsEnabled(GL_SCISSOR_TEST), rd = glIsEnabled(GL_RASTERIZER_DISCARD); glGetFloatv(GL_COLOR_CLEAR_VALUE, cc); glGetBooleanv(GL_COLOR_WRITEMASK, cm);
    if (sc) glDisable(GL_SCISSOR_TEST); if (rd) glDisable(GL_RASTERIZER_DISCARD); glColorMask(0, 0, 0, 1); glClearColor(0, 0, 0, 1); glClear(GL_COLOR_BUFFER_BIT);
    glClearColor(cc[0], cc[1], cc[2], cc[3]); glColorMask(cm[0], cm[1], cm[2], cm[3]); if (sc) glEnable(GL_SCISSOR_TEST); if (rd) glEnable(GL_RASTERIZER_DISCARD); }
  if (fb) glBindFramebuffer(GL_DRAW_FRAMEBUFFER, (GLuint)fb); SDL_GL_SwapWindow(win); }
/* present(drawFb, readFb, scissorOn, swap): the canvas's picture to the screen. The caller says what was bound so it is put back.
 * swap 0: the picture is only copied (layers are drawn over it next, then swap()). */
static void b_present(Cmd *c) {
  if (backW) { if (B(2)) glDisable(GL_SCISSOR_TEST);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, backN ? backRead : backFbo); glBindFramebuffer(GL_DRAW_FRAMEBUFFER, 0);
    glBlitFramebuffer(0, 0, backW, backH, 0, 0, scrW, scrH, GL_COLOR_BUFFER_BIT, backW == scrW && backH == scrH ? GL_NEAREST : GL_LINEAR);
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, U(0)); glBindFramebuffer(GL_READ_FRAMEBUFFER, U(1)); if (B(2)) glEnable(GL_SCISSOR_TEST); }
  if (AC < 4 || B(3)) showIt(0); }
/* swap(whole) */
static void b_swap(Cmd *c) { showIt(AC > 0 && B(0)); }
/* backtex(): the texture holding the canvas's own picture (0 when the canvas is the screen itself), so the layer pass can
 * draw it as its first quad instead of a copy followed by a second pass over the screen. */
static void b_backtex(Cmd *c) { c->r[0] = backW ? backTex : 0; }
/* grab(bytes): the screen's picture as it stands (before present), RGBA, bottom row first */
static void b_grab(Cmd *c) { if (!P(0) || LEN(0) < (size_t)scrW * scrH * 4) return;
  GLint rf = 0; glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING, &rf); glBindFramebuffer(GL_READ_FRAMEBUFFER, 0); glPixelStorei(GL_PACK_ALIGNMENT, 1);
  glReadPixels(0, 0, scrW, scrH, GL_RGBA, GL_UNSIGNED_BYTE, P(0)); glBindFramebuffer(GL_READ_FRAMEBUFFER, rf); }
/* ---- the screen watch (ultra_watch.mjs): the screen shrunk on the chip and read back without the game ever waiting ----
 * capture(w, h, drawFb, readFb, scissorOn) runs where the GL context is, just before the swap: the picture of the last
 * capture (long finished on the chip) is mapped from its pack buffer and copied aside, then this picture is shrunk into a
 * small buffer and read into the other pack buffer. captured(bytes) copies the newest picture to bytes (RGBA, bottom row
 * first) and returns its number (0: nothing new), on the game's thread without waiting for the graphics thread.
 * (Measured 12 Dec 2026: the same done with answering calls from the game's thread cost 28 ms a capture on the console.) */
static GLuint capFbo[2], capRb[2], capPbo[2]; static int capW, capH, capK, capHas[2];
static uint8_t *capOut; static size_t capLen; static uint32_t capSeq, capTaken; static pthread_mutex_t capMu = PTHREAD_MUTEX_INITIALIZER;
static void b_capture(Cmd *c) { int w = I(0), h = I(1); if (w <= 0 || h <= 0 || w > scrW || h > scrH) return;
  GLint rb = 0, pk = 0, al = 4; glGetIntegerv(GL_RENDERBUFFER_BINDING, &rb); glGetIntegerv(GL_PIXEL_PACK_BUFFER_BINDING, &pk); glGetIntegerv(GL_PACK_ALIGNMENT, &al);
  if (w != capW || h != capH) { if (capFbo[0]) { glDeleteFramebuffers(2, capFbo); glDeleteRenderbuffers(2, capRb); glDeleteBuffers(2, capPbo); }
    glGenFramebuffers(2, capFbo); glGenRenderbuffers(2, capRb); glGenBuffers(2, capPbo);
    for (int i = 0; i < 2; i++) { glBindRenderbuffer(GL_RENDERBUFFER, capRb[i]); glRenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, w, h);
      glBindFramebuffer(GL_DRAW_FRAMEBUFFER, capFbo[i]); glFramebufferRenderbuffer(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, capRb[i]);
      glBindBuffer(GL_PIXEL_PACK_BUFFER, capPbo[i]); glBufferData(GL_PIXEL_PACK_BUFFER, (GLsizeiptr)w * h * 4, NULL, GL_STREAM_READ); capHas[i] = 0; }
    capW = w; capH = h; capK = 0; }
  int prev = capK ^ 1; size_t n = (size_t)w * h * 4;
  if (capHas[prev]) { glBindBuffer(GL_PIXEL_PACK_BUFFER, capPbo[prev]); void *m = glMapBufferRange(GL_PIXEL_PACK_BUFFER, 0, (GLsizeiptr)n, GL_MAP_READ_BIT);
    if (m) { pthread_mutex_lock(&capMu); if (capLen != n) { free(capOut); capOut = malloc(n); capLen = n; } memcpy(capOut, m, n); capSeq++; pthread_mutex_unlock(&capMu); glUnmapBuffer(GL_PIXEL_PACK_BUFFER); }
    capHas[prev] = 0; }
  if (B(4)) glDisable(GL_SCISSOR_TEST);
  glBindFramebuffer(GL_READ_FRAMEBUFFER, 0); glBindFramebuffer(GL_DRAW_FRAMEBUFFER, capFbo[capK]);
  glBlitFramebuffer(0, 0, scrW, scrH, 0, 0, w, h, GL_COLOR_BUFFER_BIT, GL_LINEAR);
  glBindFramebuffer(GL_READ_FRAMEBUFFER, capFbo[capK]); glBindBuffer(GL_PIXEL_PACK_BUFFER, capPbo[capK]); glPixelStorei(GL_PACK_ALIGNMENT, 4);
  glReadPixels(0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, 0); capHas[capK] = 1; capK ^= 1;
  glPixelStorei(GL_PACK_ALIGNMENT, al); glBindBuffer(GL_PIXEL_PACK_BUFFER, pk); glBindRenderbuffer(GL_RENDERBUFFER, rb);
  glBindFramebuffer(GL_DRAW_FRAMEBUFFER, U(2)); glBindFramebuffer(GL_READ_FRAMEBUFFER, U(3)); if (B(4)) glEnable(GL_SCISSOR_TEST); }
static void b_takectx(Cmd *c) { (void)c; SDL_GL_MakeCurrent(win, ctx); SDL_GL_SetSwapInterval(0); }
static void b_dropctx(Cmd *c) { (void)c; SDL_GL_MakeCurrent(win, NULL); }

/* ---- the graphics thread ---- */
#define RN 8192            /* Cmds in the ring */
#define BATCH 48           /* calls handed over together (a wake-up for every call would cost more than the call) */
static Cmd *ring, direct; static int threaded; static pthread_t gthread;
static uint64_t whead;                           /* the game's thread only: the next free place */
static atomic_ullong head, tail;                 /* handed over up to head; run up to tail */
static atomic_int sleeping, waiters, swapsOut, quitThread;
static pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER; static pthread_cond_t cvWork = PTHREAD_COND_INITIALIZER, cvDone = PTHREAD_COND_INITIALIZER;
static uint64_t stSync, stWaitNs, stSwapWaitNs, stCmds; static atomic_ullong stBusyNs;
static const Fn FN_SWAP = {"swap", b_swap, "b", 0, NULL}, FN_PRESENT = {"present", b_present, "nnbb", 0, NULL};
static inline uint64_t nowNs(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (uint64_t)t.tv_sec * 1000000000ull + t.tv_nsec; }
static void freeOwned(Cmd *c) { for (uint32_t o = c->own, k = 0; o; o >>= 1, k++) if (o & 1) free(c->a[k].p); c->own = 0; }
static void *gmain(void *arg) { (void)arg; uint64_t t = atomic_load(&tail), busyFrom = nowNs();
  for (;;) {
    if (t == atomic_load(&head)) { int spun = 0; while (spun < 3000 && t == atomic_load(&head)) spun++;
      if (t == atomic_load(&head)) { atomic_fetch_add(&stBusyNs, nowNs() - busyFrom); pthread_mutex_lock(&mu); atomic_store(&sleeping, 1);
        while (t == atomic_load(&head) && !atomic_load(&quitThread)) pthread_cond_wait(&cvWork, &mu);
        atomic_store(&sleeping, 0); pthread_mutex_unlock(&mu); busyFrom = nowNs(); if (atomic_load(&quitThread) && t == atomic_load(&head)) return NULL; }
      continue; }
    Cmd *c = &ring[t % RN]; c->fn->body(c);
    int swapped = c->fn == &FN_SWAP || (c->fn == &FN_PRESENT && (AC < 4 || B(3)));
    if (c->fn->ret == 0) freeOwned(c);
    if (swapped) atomic_fetch_sub(&swapsOut, 1);
    atomic_store(&tail, ++t);
    if (atomic_load(&waiters)) { pthread_mutex_lock(&mu); pthread_cond_broadcast(&cvDone); pthread_mutex_unlock(&mu); } }
}
static void kick(void) { if (atomic_load(&head) == whead) return; atomic_store(&head, whead);
  if (atomic_load(&sleeping)) { pthread_mutex_lock(&mu); pthread_cond_signal(&cvWork); pthread_mutex_unlock(&mu); } }
/* wait on the game's thread until the graphics thread has run everything up to seq (seq 0: until no swap is outstanding) */
static void waitFor(uint64_t seq, uint64_t *acc) { kick();
  for (int i = 0; i < 2000; i++) if (seq ? atomic_load(&tail) >= seq : atomic_load(&swapsOut) < 1) return;
  uint64_t t0 = nowNs(); atomic_fetch_add(&waiters, 1); pthread_mutex_lock(&mu);
  while (seq ? atomic_load(&tail) < seq : atomic_load(&swapsOut) >= 1) pthread_cond_wait(&cvDone, &mu);
  pthread_mutex_unlock(&mu); atomic_fetch_sub(&waiters, 1); *acc += nowNs() - t0; }
static Cmd *place(void) { while (whead - atomic_load(&tail) >= RN - 1) waitFor(atomic_load(&tail) + 1, &stWaitNs); return &ring[whead % RN]; }

static napi_value answer(napi_env env, Cmd *c) { napi_value r = NULL;
  switch (c->fn->ret) {
    case 'i': return mki(env, (int32_t)c->r[0]); case 'u': return mku(env, (uint32_t)c->r[0]);
    case 'L': { const GLint *v = (const GLint *)c->rs; int n = v ? c->rn : 4; napi_create_array_with_length(env, (size_t)n, &r); for (int i = 0; i < n; i++) napi_set_element(env, r, i, mki(env, v ? v[i] : (int32_t)c->r[i])); free(c->rs); c->rs = NULL; return r; }
    case 'f': napi_create_array_with_length(env, 4, &r); for (int i = 0; i < 4; i++) napi_set_element(env, r, i, mkd(env, c->rf[i])); return r;
    case '3': napi_create_array_with_length(env, 3, &r); for (int i = 0; i < 3; i++) napi_set_element(env, r, i, mki(env, (int32_t)c->r[i])); return r;
    case 's': r = mks(env, c->rs); free(c->rs); c->rs = NULL; return r;
    case 'A': napi_create_array_with_length(env, 3, &r); napi_set_element(env, r, 0, mks(env, c->rs)); napi_set_element(env, r, 1, mki(env, (int32_t)c->r[0]));
      napi_set_element(env, r, 2, mku(env, (uint32_t)c->r[1])); free(c->rs); c->rs = NULL; return r;
    default: return NULL; } }
/* every GL call comes through here */
static napi_value call(napi_env env, napi_callback_info info) { napi_value a[MAXA]; size_t argc = MAXA; void *d = NULL; napi_get_cb_info(env, info, &argc, a, NULL, &d);
  const Fn *fn = d; uint64_t p0 = prof ? nowNs() : 0; Cmd *c = threaded ? place() : &direct;
  c->fn = fn; c->argc = (uint32_t)argc; c->own = 0; c->rs = NULL; c->r[0] = 0; const char *sig = fn->sig; int k = 0;
  for (; sig[k]; k++) { Slot *s = &c->a[k]; s->p = NULL; s->len = 0; s->n = 0; if ((size_t)k >= argc) continue;
    switch (sig[k]) {
      case 'n': if (napi_get_value_double(env, a[k], &s->n) != napi_ok) { bool b = false; s->n = napi_get_value_bool(env, a[k], &b) == napi_ok && b; } break;
      case 'b': { bool b = false; if (napi_get_value_bool(env, a[k], &b) == napi_ok) s->n = b; else if (napi_get_value_double(env, a[k], &s->n) != napi_ok) s->n = 0; } break;
      case 's': { size_t n = 0; napi_get_value_string_utf8(env, a[k], NULL, 0, &n); char *t = malloc(n + 1); t[0] = 0; napi_get_value_string_utf8(env, a[k], t, n + 1, &n);
        s->p = (uint8_t *)t; s->len = n; c->own |= 1u << k; } break;
      case 'p': { size_t e = 1; if (!bytes(env, a[k], &s->p, &s->len, &e)) { if (napi_get_value_double(env, a[k], &s->n) != napi_ok) s->n = 0; } c->esz[k] = (uint8_t)e; } break;
      case 'a': { uint32_t n = 0; napi_get_array_length(env, a[k], &n); if (n > 64) n = 64; uint32_t *t = malloc(4 * (n + 1));
        for (uint32_t i = 0; i < n; i++) { napi_value v; double x = 0; napi_get_element(env, a[k], i, &v); napi_get_value_double(env, v, &x); t[i] = (uint32_t)(int64_t)x; }
        s->p = (uint8_t *)t; s->len = 4 * (size_t)n; c->own |= 1u << k; } break; } }
  if (fn->prep) fn->prep(c);
  napi_value r = NULL;
  if (!threaded) { fn->body(c); r = answer(env, c); freeOwned(c); }
  else if (fn->ret) { uint64_t seq = ++whead; stSync++; if (synclog) fprintf(stderr, "[gfx-sync] %s\n", fn->name); stCmds++; waitFor(seq, &stWaitNs); r = answer(env, c); freeOwned(c); }   /* a call that answers: hand over everything and wait */
  else {   /* its data must outlive this call: copied */
    int inl = 0; for (k = 0; sig[k]; k++) { Slot *s = &c->a[k]; if (!s->p || (c->own >> k & 1)) continue;
      if (!inl && s->len <= sizeof c->in) { memcpy(c->in, s->p, s->len); s->p = c->in; inl = 1; } else { uint8_t *t = malloc(s->len ? s->len : 1); memcpy(t, s->p, s->len); s->p = t; c->own |= 1u << k; } }
    int swaps = fn == &FN_SWAP || (fn == &FN_PRESENT && (AC < 4 || B(3)));
    if (swaps) { waitFor(0, &stSwapWaitNs); atomic_fetch_add(&swapsOut, 1); }   /* at most one picture waiting to be shown: the game never runs further ahead */
    whead++; stCmds++; if (swaps || whead - atomic_load(&head) >= BATCH) kick(); }
  if (prof) { profNs += nowNs() - p0; profCalls++; }
  return r; }

/* ---- the window, keys ---- */
/* open(w, h, fullscreen, thread): the window and its GLES3 context. Returns [w, h, renderer, version, extensions, refresh].
 * thread true: the context is handed to the graphics thread and every GL call from then on goes through the ring. */
FN(w_open) { ARGS(4); bool full = false, thr = false; napi_get_value_bool(env, a[2], &full); if (argc > 3) napi_get_value_bool(env, a[3], &thr);
  int32_t ow = 0, oh = 0; napi_get_value_int32(env, a[0], &ow); napi_get_value_int32(env, a[1], &oh);
  if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_EVENTS) != 0) { napi_throw_error(env, NULL, SDL_GetError()); return NULL; }
  /* (23 Dec 2026, the mark in the top left corner of the loading picture) the mouse arrow is put away BEFORE the window: with no desktop (SDL's kmsdrm), making the window puts SDL's own white arrow on the screen
   * at 0,0, over the picture that is there, until it is told not to. It was told after the graphics context was made, so every start (menu, game, store) showed it. After SDL_Init, which switches it on again */
  SDL_ShowCursor(SDL_DISABLE);
  SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_ES); SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3); SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 0);
  SDL_GL_SetAttribute(SDL_GL_RED_SIZE, 8); SDL_GL_SetAttribute(SDL_GL_GREEN_SIZE, 8); SDL_GL_SetAttribute(SDL_GL_BLUE_SIZE, 8); SDL_GL_SetAttribute(SDL_GL_ALPHA_SIZE, 0);
  SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE, 0); SDL_GL_SetAttribute(SDL_GL_STENCIL_SIZE, 0); SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER, 1);
  /* (30 Dec 2026, a gray screen on an R36 Ultra) THE FIRST PICTURE A PROGRAM DRAWS IS THE FIRST ONE ON THE GLASS. Asked for a full screen, SDL's kmsdrm (2.32.4: SetWindowFullscreen, DirtySurfaces) marks the new window's surface as old and makes
   * it anew inside the first swap: what was drawn is thrown away, and an empty picture stands there, with the light on, until the second swap (read on the console: 2.2 to 2.8 s at the start of a game, 0.6 to 1.1 s at the menu's). With no
   * desktop a window fills the screen whether it is asked to or not, so there it is not asked: and it is made larger than any mode, which leaves the screen in the mode that it has, the one a full desktop screen gets too */
  int ww = ow, wh = oh; const char *drv = SDL_GetCurrentVideoDriver(); if (full && drv && !SDL_strcasecmp(drv, "KMSDRM")) { full = false; ww = wh = 16384; }
  win = SDL_CreateWindow("ultra-run", SDL_WINDOWPOS_UNDEFINED, SDL_WINDOWPOS_UNDEFINED, ww, wh, SDL_WINDOW_OPENGL | (full ? SDL_WINDOW_FULLSCREEN_DESKTOP : 0));
  if (!win) { napi_throw_error(env, NULL, SDL_GetError()); return NULL; }
  ctx = SDL_GL_CreateContext(win); if (!ctx) { napi_throw_error(env, NULL, SDL_GetError()); return NULL; }
  SDL_GL_MakeCurrent(win, ctx); SDL_GL_SetSwapInterval(0); rttLoad();
  SDL_GL_GetDrawableSize(win, &scrW, &scrH); if (scrW <= 0 || scrH <= 0) { scrW = ow; scrH = oh; }
  SDL_DisplayMode dm; int hz = 0; if (SDL_GetWindowDisplayMode(win, &dm) == 0) hz = dm.refresh_rate;
  GLint n = 0; glGetIntegerv(GL_NUM_EXTENSIONS, &n); size_t cap = 16384, at = 0; char *ext = malloc(cap); ext[0] = 0;
  for (GLint i = 0; i < n; i++) { const char *e = (const char *)glGetStringi(GL_EXTENSIONS, i); size_t l = strlen(e); if (at + l + 2 < cap) { memcpy(ext + at, e, l); at += l; ext[at++] = ' '; ext[at] = 0; } }
  napi_value r; napi_create_array_with_length(env, 6, &r);
  napi_set_element(env, r, 0, mki(env, scrW)); napi_set_element(env, r, 1, mki(env, scrH)); napi_set_element(env, r, 2, mks(env, (const char *)glGetString(GL_RENDERER)));
  napi_set_element(env, r, 3, mks(env, (const char *)glGetString(GL_VERSION))); napi_set_element(env, r, 4, mks(env, ext)); napi_set_element(env, r, 5, mki(env, hz)); free(ext);
  if (thr) { static const Fn take = {"takectx", b_takectx, "", 0, NULL}; ring = calloc(RN, sizeof(Cmd));
    if (ring && SDL_GL_MakeCurrent(win, NULL) == 0) { ring[0].fn = &take; whead = 1; atomic_store(&head, 1);
      if (pthread_create(&gthread, NULL, gmain, NULL) == 0) { threaded = 1; pthread_setname_np(gthread, "ultra-gfx"); uint64_t w = 0; waitFor(1, &w); }
      else { SDL_GL_MakeCurrent(win, ctx); whead = 0; atomic_store(&head, 0); } } }
  return r; }
/* poll(): waiting window events as a flat list: 'k', down(1/0), key name, repeat(1/0) ... or 'q' */
FN(w_poll) { napi_value r; napi_create_array(env, &r); uint32_t n = 0; SDL_Event e; if (threaded) kick();
  while (SDL_PollEvent(&e)) {
    if (e.type == SDL_QUIT) napi_set_element(env, r, n++, mks(env, "q"));
    else if (e.type == SDL_KEYDOWN || e.type == SDL_KEYUP) { napi_set_element(env, r, n++, mks(env, "k")); napi_set_element(env, r, n++, mki(env, e.type == SDL_KEYDOWN));
      napi_set_element(env, r, n++, mks(env, SDL_GetKeyName(e.key.keysym.sym))); napi_set_element(env, r, n++, mki(env, e.key.repeat)); } }
  return r; }
FN(w_close) { if (threaded) { static const Fn drop = {"dropctx", b_dropctx, "", 'i', NULL}; Cmd *c = place(); c->fn = &drop; c->argc = 0; c->own = 0; uint64_t seq = ++whead; waitFor(seq, &stWaitNs);
    pthread_mutex_lock(&mu); atomic_store(&quitThread, 1); pthread_cond_signal(&cvWork); pthread_mutex_unlock(&mu); pthread_join(gthread, NULL); threaded = 0; SDL_GL_MakeCurrent(win, ctx); }
  if (ctx) { tileGone(); SDL_GL_DeleteContext(ctx); } if (win) SDL_DestroyWindow(win); ctx = NULL; win = NULL; rbMsExt = NULL; fbTexMsExt = NULL; SDL_Quit(); return NULL; }
/* tilesamples(): true when the open window's driver can join the samples in the chip */
FN(w_tilesamples) { (void)info; napi_value r; napi_get_boolean(env, rbMsExt && fbTexMsExt, &r); return r; }
/* glprof(): [ns inside GL calls on the game's thread, calls] since the last ask (only counted when ULTRA_GLPROF=1) */
FN(w_glprof) { napi_value r; napi_create_array_with_length(env, 2, &r); napi_set_element(env, r, 0, mkd(env, (double)profNs)); napi_set_element(env, r, 1, mkd(env, (double)profCalls)); profNs = profCalls = 0; return r; }
/* gstat(): since the last ask: [draw calls, triangles, graphics thread on (1/0), calls that waited for an answer, ms the
 * game's thread waited for answers, ms it waited for the last picture to be shown, ms the graphics thread worked, calls] */
FN(w_gstat) { napi_value r; napi_create_array_with_length(env, 8, &r);
  double v[8] = {(double)atomic_exchange(&stDraws, 0), (double)atomic_exchange(&stTris, 0), threaded, (double)stSync, stWaitNs / 1e6, stSwapWaitNs / 1e6, atomic_exchange(&stBusyNs, 0) / 1e6, (double)stCmds};
  for (int i = 0; i < 8; i++) napi_set_element(env, r, i, mkd(env, v[i])); stSync = stWaitNs = stSwapWaitNs = stCmds = 0; return r; }

#define E(n, sig, ret, prep) {#n, b_##n, sig, ret, prep}
static const Fn GLFN[] = {
  E(activeTexture, "n", 0, 0), E(attachShader, "nn", 0, 0), E(bindBuffer, "nn", 0, 0), E(bindBufferBase, "nnn", 0, 0), E(bindFramebuffer, "nn", 0, 0), E(bindRenderbuffer, "nn", 0, 0),
  E(bindTexture, "nn", 0, 0), E(bindVertexArray, "n", 0, 0), E(blendColor, "nnnn", 0, 0), E(blendEquation, "n", 0, 0), E(blendEquationSeparate, "nn", 0, 0), E(blendFunc, "nn", 0, 0),
  E(blendFuncSeparate, "nnnn", 0, 0), E(blitFramebuffer, "nnnnnnnnnn", 0, 0), E(checkFramebufferStatus, "n", 'u', 0), E(clear, "n", 0, 0), E(clearColor, "nnnn", 0, 0), E(clearDepth, "n", 0, 0),
  E(clearStencil, "n", 0, 0), E(colorMask, "bbbb", 0, 0), E(compileShader, "n", 0, 0), E(copyTexSubImage2D, "nnnnnnnn", 0, 0), E(createProgram, "", 'u', 0), E(createShader, "n", 'u', 0),
  E(cullFace, "n", 0, 0), E(deleteProgram, "n", 0, 0), E(deleteShader, "n", 0, 0), E(depthFunc, "n", 0, 0), E(depthMask, "b", 0, 0), E(depthRange, "nn", 0, 0), E(detachShader, "nn", 0, 0),
  E(disable, "n", 0, 0), E(disableVertexAttribArray, "n", 0, 0), E(drawArrays, "nnn", 0, 0), E(drawArraysInstanced, "nnnn", 0, 0), E(drawElements, "nnnn", 0, 0), E(drawElementsInstanced, "nnnnn", 0, 0),
  E(drawList, "npnn", 0, 0), E(drawRangeElements, "nnnnnn", 0, 0), E(enable, "n", 0, 0), E(enableVertexAttribArray, "n", 0, 0), E(finish, "", 'i', 0), E(flush, "", 0, 0), E(framebufferRenderbuffer, "nnnn", 0, 0),
  E(framebufferTexture2D, "nnnnn", 0, 0), E(framebufferTextureLayer, "nnnnn", 0, 0), E(frontFace, "n", 0, 0), E(generateMipmap, "n", 0, 0), E(getError, "", 'u', 0), E(hint, "nn", 0, 0),
  E(lineWidth, "n", 0, 0), E(linkProgram, "n", 0, 0), E(pixelStorei, "nn", 0, 0), E(polygonOffset, "nn", 0, 0), E(readBuffer, "n", 0, 0), E(renderbufferStorage, "nnnn", 0, 0),
  E(renderbufferStorageMultisample, "nnnnn", 0, 0), E(renderbufferStorageMultisampleEXT, "nnnnn", 0, 0), E(framebufferTexture2DMultisampleEXT, "nnnnnn", 0, 0), E(sampleCoverage, "nb", 0, 0), E(scissor, "nnnn", 0, 0), E(stencilFunc, "nnn", 0, 0), E(stencilFuncSeparate, "nnnn", 0, 0),
  E(stencilMask, "n", 0, 0), E(stencilMaskSeparate, "nn", 0, 0), E(stencilOp, "nnn", 0, 0), E(stencilOpSeparate, "nnnn", 0, 0), E(texParameterf, "nnn", 0, 0), E(texParameteri, "nnn", 0, 0),
  E(texStorage2D, "nnnnn", 0, 0), E(texStorage3D, "nnnnnn", 0, 0), E(uniform1f, "nn", 0, 0), E(uniform2f, "nnn", 0, 0), E(uniform3f, "nnnn", 0, 0), E(uniform4f, "nnnnn", 0, 0),
  E(uniform1i, "nn", 0, 0), E(uniform2i, "nnn", 0, 0), E(uniform3i, "nnnn", 0, 0), E(uniform4i, "nnnnn", 0, 0), E(uniform1ui, "nn", 0, 0), E(uniform2ui, "nnn", 0, 0), E(uniform3ui, "nnnn", 0, 0),
  E(uniform4ui, "nnnnn", 0, 0), E(uniformBlockBinding, "nnn", 0, 0), E(useProgram, "n", 0, 0), E(validateProgram, "n", 0, 0), E(vertexAttribDivisor, "nn", 0, 0),
  E(vertexAttribPointer, "nnnbnn", 0, 0), E(vertexAttribIPointer, "nnnnn", 0, 0), E(vertexAttrib1f, "nn", 0, 0), E(vertexAttrib2f, "nnn", 0, 0), E(vertexAttrib3f, "nnnn", 0, 0),
  E(vertexAttrib4f, "nnnnn", 0, 0), E(viewport, "nnnn", 0, 0), E(getAttribLocation, "ns", 'i', 0), E(getUniformLocation, "ns", 'i', 0), E(getUniformBlockIndex, "ns", 'u', 0),
  E(bindAttribLocation, "nns", 0, 0), E(shaderSource, "ns", 0, 0), E(createBuffer, "", 'u', 0), E(deleteBuffer, "n", 0, 0), E(createFramebuffer, "", 'u', 0), E(deleteFramebuffer, "n", 0, 0),
  E(createRenderbuffer, "", 'u', 0), E(deleteRenderbuffer, "n", 0, 0), E(createTexture, "", 'u', 0), E(deleteTexture, "n", 0, 0), E(createVertexArray, "", 'u', 0), E(deleteVertexArray, "n", 0, 0),
  E(bufferData, "npnnn", 0, prepBD), E(bufferSubData, "nnpnn", 0, prep2), E(getBufferSubData, "nnp", 'i', 0), E(copyBufferSubData, "nnnnn", 0, 0),
  E(uniform1fv, "npnn", 0, prep1), E(uniform2fv, "npnn", 0, prep1), E(uniform3fv, "npnn", 0, prep1), E(uniform4fv, "npnn", 0, prep1), E(uniform1iv, "npnn", 0, prep1), E(uniform2iv, "npnn", 0, prep1),
  E(uniform3iv, "npnn", 0, prep1), E(uniform4iv, "npnn", 0, prep1), E(uniform1uiv, "npnn", 0, prep1), E(uniform2uiv, "npnn", 0, prep1), E(uniform3uiv, "npnn", 0, prep1), E(uniform4uiv, "npnn", 0, prep1),
  E(uniformMatrix2fv, "nbpnn", 0, prep2), E(uniformMatrix3fv, "nbpnn", 0, prep2), E(uniformMatrix4fv, "nbpnn", 0, prep2),
  E(vertexAttrib1fv, "np", 0, 0), E(vertexAttrib2fv, "np", 0, 0), E(vertexAttrib3fv, "np", 0, 0), E(vertexAttrib4fv, "np", 0, 0),
  E(texImage2D, "nnnnnnnnpn", 0, prep8), E(texSubImage2D, "nnnnnnnnpn", 0, prep8), E(texImage3D, "nnnnnnnnnpn", 0, prep9), E(texSubImage3D, "nnnnnnnnnnpn", 0, prep10),
  E(compressedTexImage2D, "nnnnnnp", 0, 0), E(compressedTexSubImage2D, "nnnnnnnp", 0, 0), E(readPixels, "nnnnnnpn", 'i', prepRead), E(drawBuffers, "a", 0, 0), E(invalidateFramebuffer, "na", 0, 0),
  E(clearBufferfv, "nnp", 0, 0), E(clearBufferiv, "nnp", 0, 0), E(clearBufferuiv, "nnp", 0, 0), E(clearBufferfi, "nnnn", 0, 0),
  E(getInts, "n", 'L', 0), E(getFloats, "n", 'f', 0), E(getString, "n", 's', 0), E(getProgramParameter, "nn", 'i', 0), E(getShaderParameter, "nn", 'i', 0), E(getProgramInfoLog, "n", 's', 0),
  E(getShaderInfoLog, "n", 's', 0), E(getActiveUniform, "nn", 'A', 0), E(getActiveAttrib, "nn", 'A', 0), E(getShaderPrecisionFormat, "nn", '3', 0), E(getActiveUniformBlockParameter, "nnn", 'i', 0), E(getActiveUniformBlockIndices, "nn", 'L', 0) },
  CTXFN[] = { E(backbuffer, "nnb", 'u', 0), E(backsamples, "n", 0, 0), E(backspent, "n", 0, 0), E(backtex, "", 'u', 0), E(grab, "p", 'i', 0), E(capture, "nnnnb", 0, 0) };
FN(w_captured) { ARGS(1); uint8_t *p = NULL; size_t len = 0, e = 1; uint32_t r = 0;
  if (argc > 0 && bytes(env, a[0], &p, &len, &e)) { pthread_mutex_lock(&capMu); if (capSeq != capTaken && capOut && len >= capLen) { memcpy(p, capOut, capLen); r = capTaken = capSeq; } pthread_mutex_unlock(&capMu); }
  return mku(env, r); }
static const struct { const char *name; napi_callback fn; } SYSFN[] = { {"open", w_open}, {"poll", w_poll}, {"close", w_close}, {"glprof", w_glprof}, {"gstat", w_gstat}, {"captured", w_captured}, {"tilesamples", w_tilesamples} };

NAPI_MODULE_INIT() {
  const char *p = getenv("ULTRA_GLPROF"); prof = p && p[0] == '1'; p = getenv("ULTRA_GFX_SYNCLOG"); synclog = p && p[0] == '1';   /* (names each call that waits for the graphics thread) */
  napi_value gl, f; napi_create_object(env, &gl);
  for (size_t i = 0; i < sizeof GLFN / sizeof GLFN[0]; i++) { napi_create_function(env, GLFN[i].name, NAPI_AUTO_LENGTH, call, (void *)&GLFN[i], &f); napi_set_named_property(env, gl, GLFN[i].name, f); }
  napi_set_named_property(env, exports, "gl", gl);
  for (size_t i = 0; i < sizeof CTXFN / sizeof CTXFN[0]; i++) { napi_create_function(env, CTXFN[i].name, NAPI_AUTO_LENGTH, call, (void *)&CTXFN[i], &f); napi_set_named_property(env, exports, CTXFN[i].name, f); }
  napi_create_function(env, "swap", NAPI_AUTO_LENGTH, call, (void *)&FN_SWAP, &f); napi_set_named_property(env, exports, "swap", f);
  napi_create_function(env, "present", NAPI_AUTO_LENGTH, call, (void *)&FN_PRESENT, &f); napi_set_named_property(env, exports, "present", f);
  for (size_t i = 0; i < sizeof SYSFN / sizeof SYSFN[0]; i++) { napi_create_function(env, SYSFN[i].name, NAPI_AUTO_LENGTH, SYSFN[i].fn, NULL, &f); napi_set_named_property(env, exports, SYSFN[i].name, f); }
  ultra_audio_init(env, exports); ultra_gpuc_init(env, exports); ultra_rumble_init(env, exports);
  return exports;
}
