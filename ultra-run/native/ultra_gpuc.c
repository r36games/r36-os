/* ultra_gpuc.c: the Mali GPU's own performance counters through the Panfrost kernel driver (R36 Games OS 0.3.8).
 * Checked-against: Linux 6.12 drivers/gpu/drm/panfrost/panfrost_perfcnt.c (one block of 64 32-bit counters per unit, laid out
 * Job Manager, Tiler, each L2 slice, each shader core up to fls64(shader_present); DUMP samples the hardware, which starts
 * counting again from zero, so every dump is the work since the previous one), include/uapi/drm/panfrost_drm.h, and Mesa
 * 26.0.4 src/panfrost/perf/G31.xml for the counter offsets. The ioctls answer only while the panfrost module parameter
 * unstable_ioctls is on (root only, /sys/module/panfrost/parameters/unstable_ioctls; the OS turns it on for a measured
 * run only, r36-gpu-counters), and only one open file at a time may hold the counters.
 *
 * gpucOpen()      -> [0, cores, l2 slices, gpu id] or [-errno]   (-38 ENOSYS: the parameter is off; -16 EBUSY: someone else holds them)
 * gpucDump(u32)   -> ns the dump took; fills u32[0..GPUC_N-1] with the counters below, shader-core and L2 blocks summed
 * gpucClose()
 * Not built into anything but Linux; elsewhere gpucOpen answers [-38]. */
#include <node_api.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include <time.h>
#ifdef __linux__
#include <fcntl.h>
#include <unistd.h>
#include <sys/ioctl.h>
#endif

#define GPUC_N 16
struct pf_get_param { uint32_t param, pad; uint64_t value; };
struct pf_perfcnt_enable { uint32_t enable, counterset; };
struct pf_perfcnt_dump { uint64_t buf_ptr; };
#define PF_BASE 0x40
/* DRM_IOCTL_VERSION: the panfrost ioctl numbers are driver-private, so on another GPU (the Pi 5's v3d answers GET_PARAM at the same
 * number, and 0x46 there submits a TFU job) they must never be sent: the driver's name is checked first */
struct drm_ver { int major, minor, patch; size_t name_len; char *name; size_t date_len; char *date; size_t desc_len; char *desc; };
#define DRM_VERSION_IOC _IOWR('d', 0x00, struct drm_ver)
#define PF_GET_PARAM _IOWR('d', PF_BASE + 0x04, struct pf_get_param)
#define PF_PERFCNT_ENABLE _IOW('d', PF_BASE + 0x06, struct pf_perfcnt_enable)
#define PF_PERFCNT_DUMP _IOW('d', PF_BASE + 0x07, struct pf_perfcnt_dump)
enum { P_GPU_PROD_ID = 0, P_SHADER_PRESENT = 2, P_MEM_FEATURES = 11 };
enum { B_JM, B_TILER, B_L2, B_SC };
/* the counters read, in the order gpucDump gives them (block, offset in the block) */
static const uint8_t SEL[GPUC_N][2] = {
  {B_JM, 6} /* GPU_ACTIVE */, {B_JM, 10} /* JS0_ACTIVE: fragment jobs */, {B_JM, 18} /* JS1_ACTIVE: vertex, tiler, compute jobs */,
  {B_TILER, 4} /* TILER_ACTIVE */, {B_SC, 4} /* FRAG_ACTIVE */, {B_SC, 26} /* EXEC_CORE_ACTIVE */, {B_SC, 22} /* COMPUTE_ACTIVE (vertex shading on Bifrost) */,
  {B_L2, 32} /* L2_EXT_READ_BEATS */, {B_L2, 47} /* L2_EXT_WRITE_BEATS */, {B_L2, 33} /* L2_EXT_AR_STALL */, {B_L2, 48} /* L2_EXT_W_STALL */,
  {B_TILER, 6} /* TRIANGLES */, {B_TILER, 11} /* PRIM_VISIBLE */, {B_SC, 11} /* FRAG_QUADS_RAST */, {B_TILER, 21} /* IDVS_POS_SHAD_REQ */, {B_SC, 28} /* EXEC_INSTR_COUNT */ };

static int gfd = -1, nCores = 0, nL2 = 0; static uint32_t *gbuf = NULL; static size_t gwords = 0; static uint32_t gbufStore[64 * 16];

static napi_value arr(napi_env env, const double *v, int n) { napi_value r, x; napi_create_array_with_length(env, n, &r); for (int i = 0; i < n; i++) { napi_create_double(env, v[i], &x); napi_set_element(env, r, i, x); } return r; }
static double nowNs(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e9 + t.tv_nsec; }

static napi_value gpucOpen(napi_env env, napi_callback_info info) {
  (void)info;
#ifdef __linux__
  if (gfd >= 0) { double v[4] = {0, nCores, nL2, 0}; return arr(env, v, 4); }
  const char *path = getenv("ULTRA_GPUC_NODE"); int fd = open(path && *path ? path : "/dev/dri/renderD128", O_RDWR | O_CLOEXEC);
  if (fd < 0) { double v[1] = {-errno}; return arr(env, v, 1); }
  char drv[32] = {0}; struct drm_ver dv; memset(&dv, 0, sizeof dv); dv.name_len = sizeof drv - 1; dv.name = drv;
  if (ioctl(fd, DRM_VERSION_IOC, &dv) || strcmp(drv, "panfrost")) { double v[1] = {-ENODEV}; close(fd); return arr(env, v, 1); }   /* (not a Mali on panfrost) */
  struct pf_get_param p = {P_GPU_PROD_ID, 0, 0}; uint64_t id, sp, mf;
  if (ioctl(fd, PF_GET_PARAM, &p)) { double v[1] = {-errno}; close(fd); return arr(env, v, 1); } id = p.value;   /* (not panfrost: the ioctl is not there) */
  p.param = P_SHADER_PRESENT; p.value = 0; ioctl(fd, PF_GET_PARAM, &p); sp = p.value;
  p.param = P_MEM_FEATURES; p.value = 0; ioctl(fd, PF_GET_PARAM, &p); mf = p.value;
  int cores = sp ? 64 - __builtin_clzll(sp) : 1, l2 = (int)((mf >> 8) & 0xF) + 1;   /* (the kernel's own sizes: fls64(shader_present), mem_features bits 8-11 + 1) */
  size_t words = (size_t)(2 + l2 + cores) * 64; if (words > sizeof gbufStore / 4) { double v[1] = {-E2BIG}; close(fd); return arr(env, v, 1); }
  struct pf_perfcnt_enable en = {1, 0};
  if (ioctl(fd, PF_PERFCNT_ENABLE, &en)) { double v[1] = {-errno}; close(fd); return arr(env, v, 1); }
  gfd = fd; nCores = cores; nL2 = l2; gbuf = gbufStore; gwords = words;
  struct pf_perfcnt_dump d = {(uint64_t)(uintptr_t)gbuf}; ioctl(gfd, PF_PERFCNT_DUMP, &d);   /* (the first dump starts the count from now) */
  double v[4] = {0, cores, l2, (double)id}; return arr(env, v, 4);
#else
  double v[1] = {-38}; return arr(env, v, 1);
#endif
}
static napi_value gpucDump(napi_env env, napi_callback_info info) {
  size_t argc = 1; napi_value a[1]; napi_get_cb_info(env, info, &argc, a, NULL, NULL); napi_value r;
  void *data = NULL; size_t len = 0; napi_typedarray_type tt; napi_value ab; size_t off;
  if (gfd < 0 || argc < 1 || napi_get_typedarray_info(env, a[0], &tt, &len, &data, &ab, &off) != napi_ok || tt != napi_uint32_array || len < GPUC_N) { napi_create_double(env, -1, &r); return r; }
  double t0 = nowNs();
#ifdef __linux__
  struct pf_perfcnt_dump d = {(uint64_t)(uintptr_t)gbuf};
  if (ioctl(gfd, PF_PERFCNT_DUMP, &d)) { napi_create_double(env, -errno, &r); return r; }
#endif
  uint32_t *out = data; int base[4] = {0, 64, 128, 128 + 64 * nL2}, count[4] = {1, 1, nL2, nCores};
  for (int i = 0; i < GPUC_N; i++) { int b = SEL[i][0]; uint64_t s = 0; for (int k = 0; k < count[b]; k++) s += gbuf[base[b] + 64 * k + SEL[i][1]]; out[i] = (uint32_t)(s > 0xffffffffu ? 0xffffffffu : s); }
  napi_create_double(env, nowNs() - t0, &r); return r; }
static napi_value gpucClose(napi_env env, napi_callback_info info) {
  (void)info;
#ifdef __linux__
  if (gfd >= 0) { struct pf_perfcnt_enable en = {0, 0}; ioctl(gfd, PF_PERFCNT_ENABLE, &en); close(gfd); }
#endif
  gfd = -1; return NULL; }

void ultra_gpuc_init(napi_env env, napi_value exports) {
  napi_value f;
  napi_create_function(env, "gpucOpen", NAPI_AUTO_LENGTH, gpucOpen, NULL, &f); napi_set_named_property(env, exports, "gpucOpen", f);
  napi_create_function(env, "gpucDump", NAPI_AUTO_LENGTH, gpucDump, NULL, &f); napi_set_named_property(env, exports, "gpucDump", f);
  napi_create_function(env, "gpucClose", NAPI_AUTO_LENGTH, gpucClose, NULL, &f); napi_set_named_property(env, exports, "gpucClose", f);
}
