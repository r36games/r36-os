// Checked-against: Linux 6.18 drm_auth.c (drm_master_open: who opens a card nobody rules becomes its master; dropping that leaves the card open), drm_file.c and drm_client_event.c (the text console takes the screen
// back only when the LAST one closes the card), drm_modes.c (drm_mode_equal counts the shape mark, 16:9), drm_crtc.c (drm_mode_setcrtc), SDL 2.32 SDL_kmsdrmvideo.c (it reads the mode that is on, without the shape mark, and sets it again)
// THE SIGNAL TO THE TELEVISION NEVER STOPS BETWEEN TWO OF OUR PROGRAMS (29 Dec 2026, a projector on a Raspberry Pi 4B: it showed its own "720p" line at every change between menu and game).
// Read from the kernel: the signal was switched off and on twice at each change, 44 ms each. First when the old program closed the card: nobody else had it open, so the text console took the screen back in its own mode, which carries the
// shape mark 16:9. Then when the new program set the mode it had read, the same but without that mark: for the kernel another mode. A television needs a second or more to find its picture again, and says so on the glass.
// So this small program opens the card before the start film, sets the mode once the way our programs do (over the console's own picture, into which the film is drawn), gives up its rule over the card and keeps it open for as long as the
// device runs. The console never comes back, and every mode set after it is the one that is on. It draws nothing, decides nothing and costs one open file. If it fails or ends, everything is as it was before it.
// Counted on that Pi, breaks of the signal, before and with it: menu to game 2 and 0, game to menu 2 and 0, start film to menu 1 and 0. Ended hard while a program showed: nothing on the screen, and the changes after it as before.
// Built on a Raspberry Pi: gcc -O2 -Wall -Wextra -DBUILT_FROM="\"$(sha256sum < screen-hold.c | cut -c1-64)\"" -o screen-hold screen-hold.c && strip screen-hold   (test-screen-hold.sh asks the program for that sum)
#include <drm/drm.h>
#include <drm/drm_mode.h>
#include <errno.h>
#include <fcntl.h>
#include <glob.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

static const char made[] __attribute__((used)) = "screen-hold made from " BUILT_FROM;
static double up(void) { double t = 0; FILE *f = fopen("/proc/uptime", "r"); if (f) { if (fscanf(f, "%lf", &t) != 1) t = 0; fclose(f); } return t; }
static int ask(int fd, unsigned long what, void *a) { int r; do r = ioctl(fd, what, a); while (r < 0 && (errno == EINTR || errno == EAGAIN)); return r; }
static int has(const char *path, const char *word) { char b[80] = ""; FILE *f = fopen(path, "r"); if (!f) return 0; char *s = fgets(b, sizeof b, f); fclose(f); return s && strstr(s, word) != NULL; }

// the screen's own driver is there and the text console has it (screen-first.sh waits for the same): a card opened before that would be in the driver's way
static int there(void) { if (!has("/sys/class/graphics/fb0/name", "drmfb")) return 0;
  glob_t g; int ok = 0; if (glob("/sys/class/vtconsole/vtcon*", 0, NULL, &g) == 0) { for (size_t i = 0; i < g.gl_pathc && !ok; i++) { char p[300]; snprintf(p, sizeof p, "%s/name", g.gl_pathv[i]); if (!has(p, "frame buffer")) continue;
      snprintf(p, sizeof p, "%s/bind", g.gl_pathv[i]); ok = has(p, "1"); } globfree(&g); } return ok; }

// the number of screens that are on, -1 where this is no card with screens; set: each one's mode is set again as it is read, without the shape mark
static int screens(int fd, int set) {
  uint32_t con[16], crt[16], enc[16]; struct drm_mode_card_res r; memset(&r, 0, sizeof r); int on = 0;
  if (ask(fd, DRM_IOCTL_MODE_GETRESOURCES, &r) < 0 || !r.count_crtcs) return -1;
  if (r.count_connectors > 16 || r.count_crtcs > 16 || r.count_encoders > 16) return -1;
  r.count_fbs = 0; r.connector_id_ptr = (uintptr_t)con; r.crtc_id_ptr = (uintptr_t)crt; r.encoder_id_ptr = (uintptr_t)enc; if (ask(fd, DRM_IOCTL_MODE_GETRESOURCES, &r) < 0) return -1;
  for (uint32_t i = 0; i < r.count_connectors; i++) {
    // (one mode asked for, so that the kernel answers with what it knows and does not question the television again)
    struct drm_mode_get_connector c; struct drm_mode_modeinfo one; memset(&c, 0, sizeof c); c.connector_id = con[i]; c.count_modes = 1; c.modes_ptr = (uintptr_t)&one; if (ask(fd, DRM_IOCTL_MODE_GETCONNECTOR, &c) < 0 || !c.encoder_id) continue;
    struct drm_mode_get_encoder e; memset(&e, 0, sizeof e); e.encoder_id = c.encoder_id; if (ask(fd, DRM_IOCTL_MODE_GETENCODER, &e) < 0 || !e.crtc_id) continue;
    struct drm_mode_crtc m; memset(&m, 0, sizeof m); m.crtc_id = e.crtc_id; if (ask(fd, DRM_IOCTL_MODE_GETCRTC, &m) < 0 || !m.mode_valid || !m.fb_id) continue;
    on++; if (!set) continue;
    uint32_t who = con[i]; m.set_connectors_ptr = (uintptr_t)&who; m.count_connectors = 1; double t = up(); int bad = ask(fd, DRM_IOCTL_MODE_SETCRTC, &m) < 0;
    printf("screen: %ux%u %s at %.2f s since power-on%s%s\n", m.mode.hdisplay, m.mode.vdisplay, bad ? "could not be set" : "set the way our programs do", t, bad ? ": " : "", bad ? strerror(errno) : ""); }
  return on; }

int main(int argc, char **argv) {
  setvbuf(stdout, NULL, _IOLBF, 0); int wait = argc > 1 ? atoi(argv[1]) : 1200;   // (how long it waits for the screen's driver, in steps of 50 ms: a minute)
  for (int i = 0; i <= wait; i++) {
    if (there()) for (int n = 0; n < 4; n++) { char p[32]; snprintf(p, sizeof p, "/dev/dri/card%d", n); int fd = open(p, O_RDWR | O_CLOEXEC); if (fd < 0) continue;
      // (a program of ours is on the screen already: then its mode is the right one, and this only holds)
      int mine = ask(fd, DRM_IOCTL_SET_MASTER, NULL) == 0;
      if (screens(fd, mine) > 0) { if (mine && ask(fd, DRM_IOCTL_DROP_MASTER, NULL) < 0) { printf("screen: cannot give the card free again (%s), so it is not held\n", strerror(errno)); return 1; }
        printf("screen: %s is held open%s, %.2f s since power-on\n", p, mine ? "" : " beside the program that shows", up()); for (;;) pause(); }
      close(fd); }
    usleep(50000); }
  printf("screen: no screen to hold\n"); return 0; }
