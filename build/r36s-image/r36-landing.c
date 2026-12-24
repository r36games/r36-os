/* Source of overlay/usr/local/bin/r36-landing (build: build-splash.sh). 20 Dec 2026, 0.3.10.
   Checked-against: ultra-splash.c (starts this with the film, tells it when picture 48 shows), r36-keys.py hp_route() vol() main() (the same
   route, order and level; it takes over from here), /etc/asound.conf (the one mixer every program plays through), boards.json, hardware.py.
   THE LANDING SOUND, ON THE FILM'S OWN CLOCK. Until 0.3.10 a script waited for r36-keys' marker and then played, whenever that was: 2.6 s after
   the landing on the public 0.3.6.2 Ultra, 3 s on an R36S, 13 s at a first start. The sound card is there before the film; only Python was late.
   Now this starts with the film, sets the speaker by itself, and keeps the mixer fed with silence, so the first real sample is neither late nor
   cut. Every sample is placed by the time it will be heard (what the sound device says is still queued), counted from the landing picture.
   A cut in the stream, or a card that came late, goes on at the right place. When what can be heard could no longer start on its beat: no sound.
     r36-landing WAV   with, on its standard input, doubles in CLOCK_MONOTONIC seconds: when the landing picture will show, then when it did
   /run/r36-landing holds the result for the start report: "picture P sound S apart D ms", or "silent: why".  R36_ROOT stands in for / (tests) */
#define _GNU_SOURCE
#include <alsa/asoundlib.h>
#include <dirent.h>
#include <fcntl.h>
#include <linux/input.h>
#include <math.h>
#include <poll.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/resource.h>
#include <syslog.h>
#include <time.h>
#include <unistd.h>
#define RATE 48000
#define LATE .080      /* what people notice between a picture and its sound */
#define GIVE_UP 12.0   /* no card, or no word from the film */
static const char *R = "";
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
static char *slurp(const char *p) { char f[300]; snprintf(f, sizeof f, "%s%s", R, p); FILE *h = fopen(f, "rb"); if (!h) return NULL; size_t cap = 1 << 18; char *b = malloc(cap + 1);
  if (b) { size_t l = fread(b, 1, cap, h); b[l] = 0; } fclose(h); return b; }
static void put(const char *p, const char *s) { char f[300], t[310]; snprintf(f, sizeof f, "%s%s", R, p); snprintf(t, sizeof t, "%s.new", f); FILE *h = fopen(t, "w"); if (!h) return; fputs(s, h); fclose(h); rename(t, f); }
static void say(const char *f, ...) { char b[400]; va_list a; va_start(a, f); vsnprintf(b, sizeof b, f, a); va_end(a); syslog(LOG_INFO, "%s", b); printf("%.3f %s\n", now(), b); fflush(stdout); }
static int silent(const char *why) { char b[200]; snprintf(b, sizeof b, "silent: %s\n", why); put("/run/r36-landing", b); say("silent: %s", why); return 0; }
/* the value of "key" in a JSON text, looked for up to stop; 0 when it is not there */
static int val(const char *j, const char *stop, const char *key, char *out, size_t n) { char k[80]; snprintf(k, sizeof k, "\"%s\"", key); const char *p = j ? strstr(j, k) : NULL; if (!p || (stop && p > stop)) return 0;
  p += strlen(k); p += strspn(p, " \t\n:\""); size_t l = strcspn(p, "\",}\n"); if (l >= n) l = n - 1; memcpy(out, p, l); out[l] = 0; return l > 0; }
/* ---- the mixer: the order r36-keys keeps, never a switch of the path while it is loud */
static int set(snd_ctl_t *c, const char *name, const char *word, long num) { snd_ctl_elem_info_t *i; snd_ctl_elem_value_t *v; snd_ctl_elem_id_t *id; snd_ctl_elem_info_alloca(&i); snd_ctl_elem_value_alloca(&v); snd_ctl_elem_id_alloca(&id);
  snd_ctl_elem_id_set_interface(id, SND_CTL_ELEM_IFACE_MIXER); snd_ctl_elem_id_set_name(id, name); snd_ctl_elem_info_set_id(i, id); if (snd_ctl_elem_info(c, i) < 0) return -1; snd_ctl_elem_info_get_id(i, id); snd_ctl_elem_value_set_id(v, id);
  unsigned n = snd_ctl_elem_info_get_count(i); int t = snd_ctl_elem_info_get_type(i);
  if (t == SND_CTL_ELEM_TYPE_ENUMERATED) { unsigned k = 0, m = snd_ctl_elem_info_get_items(i); for (; k < m; k++) { snd_ctl_elem_info_set_item(i, k); if (snd_ctl_elem_info(c, i) < 0) return -1; if (!strcmp(snd_ctl_elem_info_get_item_name(i), word)) break; }
    if (k == m) return -2; for (unsigned x = 0; x < n; x++) snd_ctl_elem_value_set_enumerated(v, x, k); }
  else if (t == SND_CTL_ELEM_TYPE_BOOLEAN) for (unsigned x = 0; x < n; x++) snd_ctl_elem_value_set_boolean(v, x, num);
  else { long lo = snd_ctl_elem_info_get_min(i), hi = snd_ctl_elem_info_get_max(i), z = num <= 0 ? lo : lo + (long)ceil((hi - lo) * num / 100.); for (unsigned x = 0; x < n; x++) snd_ctl_elem_value_set_integer(v, x, z); }
  return snd_ctl_elem_write(c, v) < 0 ? -3 : 0; }
static int phones_in(void) { char d[300], f[620]; const char *t = getenv("R36_HEADPHONES"); if (t) return atoi(t); snprintf(d, sizeof d, "%s/dev/input", R); DIR *h = opendir(d); struct dirent *e; int in = 0; if (!h) return 0;
  while ((e = readdir(h))) if (!strncmp(e->d_name, "event", 5)) { snprintf(f, sizeof f, "%s/%s", d, e->d_name); int x = open(f, O_RDONLY | O_NONBLOCK); if (x < 0) continue; uint8_t b[8] = {0}, s[8] = {0};
    if (ioctl(x, EVIOCGBIT(EV_SW, 8), b) >= 0 && b[0] & 1 << SW_HEADPHONE_INSERT && ioctl(x, EVIOCGSW(8), s) >= 0 && s[0] & 1 << SW_HEADPHONE_INSERT) in = 1; close(x); }
  closedir(h); return in; }
/* the two routes and the player's level: this start's board file, else what the last start used, else the board list by the device tree's name */
static void board(char *spk, char *hp, int *vol) { char b[40], m[160] = "", k[200], *j, *e; strcpy(spk, "SPK"); strcpy(hp, "HP"); *vol = 50;
  if ((j = slurp("/run/r36-board.json")) || (j = slurp("/var/lib/r36/audio.json"))) { val(j, NULL, "speaker", spk, 16); val(j, NULL, "headphones", hp, 16); if (val(j, NULL, "volume", b, sizeof b)) *vol = atoi(b); free(j); }
  else if ((j = slurp("/etc/r36/boards.json"))) { char *t = slurp("/proc/device-tree/model"); if (t) snprintf(m, sizeof m, "%s", t); free(t); snprintf(k, sizeof k, "\"%s\": {", m); char *p = strstr(j, k); if (!p) p = strstr(j, "\"default\"");
    if (p && (e = strchr(p, '}'))) { val(p, e, "speaker", spk, 16); val(p, e, "headphones", hp, 16); } free(j); }
  if ((j = slurp("/var/lib/r36/keys.json"))) { if (val(j, NULL, "volume", b, sizeof b)) *vol = atoi(b); free(j); } }
int main(int argc, char **argv) {
  if (getenv("R36_ROOT")) R = getenv("R36_ROOT"); openlog("r36-splash-sound", 0, LOG_USER); double t0 = now(); if (argc < 2) return 2; if (setpriority(PRIO_PROCESS, 0, -10)) {} put("/run/r36-landing", "silent: not finished\n");
  const char *S[] = {"/opt/r36/state/settings.json", "/opt/ultra-run/state/settings.json"}; for (int i = 0; i < 2; i++) { char b[16], *j = slurp(S[i]); int m = j && val(j, NULL, "sound.mute", b, sizeof b) && !strncmp(b, "true", 4); free(j); if (m) return silent("muted"); }
  /* the sound itself: 48 kHz, two channels, 16 bits, as the build makes it; first: where it can be heard */
  FILE *h = fopen(argv[1], "rb"); if (!h) return silent("no sound file"); fseek(h, 0, SEEK_END); long fl = ftell(h); rewind(h); uint8_t *w = malloc(fl > 0 ? fl : 1); if (fl < 44 || !w || fread(w, 1, fl, h) != (size_t)fl || memcmp(w, "RIFF", 4)) return silent("the sound file is not whole"); fclose(h);
  if (memcmp(w + 8, "WAVE", 4)) return silent("the sound file is not whole");
  long o = 12, dn = 0; uint8_t *d = NULL; int fmt = 0;
  while (o + 8 <= fl) {
    uint32_t l; memcpy(&l, w + o + 4, 4);
    if ((long)l > fl - o - 8) return silent("the sound file is not whole");
    if (!memcmp(w + o, "fmt ", 4)) {
      if (l < 16) return silent("the sound file is not whole");
      uint16_t codec, ch, bits; uint32_t ra; memcpy(&codec, w + o + 8, 2); memcpy(&ch, w + o + 10, 2); memcpy(&ra, w + o + 12, 4); memcpy(&bits, w + o + 22, 2);
      if (codec != 1 || ch != 2 || ra != RATE || bits != 16) return silent("the sound file is not 48 kHz stereo");
      fmt = 1;
    }
    if (!memcmp(w + o, "data", 4)) { d = w + o + 8; dn = l; break; }
    o += 8L + l + (l & 1);
  }
  if (!fmt || !d || !dn || dn % 4) return silent("the sound file is not whole");
  const int16_t *pcm = (const int16_t *)d; long frames = dn / 4, first = 0; while (first < frames && abs(pcm[first * 2]) < 300 && abs(pcm[first * 2 + 1]) < 300) first++;
  if (first == frames) return silent("no audible samples");
  /* the card, the speaker and the level */
  char dev[300], spk[16], hp[16], buf[300]; snprintf(dev, sizeof dev, "%s/dev/snd/pcmC0D0p", R); while (access(dev, F_OK)) { if (now() - t0 > GIVE_UP) return silent("no sound card"); usleep(20000); } double tc = now();
  int vol, in = phones_in(); board(spk, hp, &vol); if (vol <= 0) return silent("volume 0"); snd_ctl_t *c = NULL; int e; while ((e = snd_ctl_open(&c, "hw:0", 0)) < 0) { if (now() - t0 > GIVE_UP) return silent("the mixer did not open"); usleep(20000); }
  set(c, "Master Playback Volume", NULL, 0); set(c, "Internal Speakers Switch", NULL, 0); e = set(c, "Playback Mux", in ? hp : spk, 0); if (!in) set(c, "Internal Speakers Switch", NULL, 1); int lv = 40 + vol * 6 / 10; set(c, "Master Playback Volume", NULL, lv); snd_ctl_close(c); if (e) return silent("the speaker path was not set");
  struct timespec bt; clock_gettime(CLOCK_BOOTTIME, &bt); snprintf(buf, sizeof buf, "%.2f s since power-on landing route %s headphones %d volume %d\n", bt.tv_sec + bt.tv_nsec / 1e9, in ? hp : spk, in, vol); put("/run/r36-audio-ready", buf);
  say("card after %.0f ms, route %s, headphones %s, level %d %%, set after %.0f ms", (tc - t0) * 1000, in ? hp : spk, in ? "in" : "out", lv, (now() - t0) * 1000);
  snd_pcm_t *p = NULL; while ((e = snd_pcm_open(&p, "default", SND_PCM_STREAM_PLAYBACK, SND_PCM_NONBLOCK)) < 0) { if (now() - t0 > GIVE_UP) return silent("the sound device did not open"); usleep(20000); }
  if ((e = snd_pcm_set_params(p, SND_PCM_FORMAT_S16_LE, SND_PCM_ACCESS_RW_INTERLEAVED, 2, RATE, 1, 85000)) < 0) return silent(snd_strerror(e)); say("the sound device runs after %.0f ms", (now() - t0) * 1000);
  /* feed it: silence, then the sound, each frame by the moment it is heard */
  double land = 0, pic = 0, heard = 0; int cuts = 0, eof = 0, started = 0; static int16_t out[512 * 2]; long at = 0;
  for (;;) { struct pollfd q = {0, POLLIN, 0}; double v; while (!eof && poll(&q, 1, 0) > 0) { ssize_t k = read(0, &v, sizeof v); if (k != sizeof v) { eof = 1; break; } if (!land) land = v; else { pic = v; if (!started) land = v; } }
    if (!land && (eof || now() - t0 > GIVE_UP)) { snd_pcm_close(p); return silent("the film said nothing"); }
    if (land && now() > land + (double)frames / RATE + .5) { snd_pcm_drop(p); snd_pcm_close(p); return silent("the sound device stopped"); }
    snd_pcm_sframes_t room = snd_pcm_avail_update(p), dl = 0; if (room < 0) { cuts++; snd_pcm_prepare(p); usleep(2000); continue; } if (room < 512) { usleep(4000); continue; }
    if (snd_pcm_state(p) != SND_PCM_STATE_RUNNING || snd_pcm_delay(p, &dl) < 0 || dl < 0) dl = 0; double t = now() + (double)dl / RATE;   /* (when the next frame written is heard) */
    long want = land ? lround((t - land) * RATE) : -1; if (land && (!started || labs(want - at) > RATE / 100)) at = want;   /* (in one piece while it runs true; put right after a cut) */
    if (land && !started && (double)(at - first) / RATE > LATE) { snd_pcm_drop(p); snd_pcm_close(p); return silent("the speaker was ready too late for the beat"); }
    if (land && at >= frames) break;
    for (int i = 0; i < 512; i++) { long k = land ? at + i : -1; out[i * 2] = k >= 0 && k < frames ? pcm[k * 2] : 0; out[i * 2 + 1] = k >= 0 && k < frames ? pcm[k * 2 + 1] : 0; }
    snd_pcm_sframes_t n = snd_pcm_writei(p, out, 512); if (n == -EAGAIN || n == 0) { usleep(2000); continue; } if (n < 0) { cuts++; snd_pcm_prepare(p); usleep(2000); continue; }
    /* Only a write that accepted the first audible frame counts. Recheck the beat after a short write or retry. */
    if (land && !started && at + n > first) {
      started = 1; heard = t + (at < first ? (double)(first - at) / RATE : 0) - (double)first / RATE;
    }
    if (land) at += n; }
  for (int i = 0; i < 40; i++) { snd_pcm_sframes_t dl; if (snd_pcm_delay(p, &dl) < 0 || dl <= 0) break; usleep(5000); } snd_pcm_close(p);
  double P = pic ? pic : land, boot; clock_gettime(CLOCK_BOOTTIME, &bt); boot = bt.tv_sec + bt.tv_nsec / 1e9 - now();
  snprintf(buf, sizeof buf, "picture %.3f sound %.3f apart %.0f ms cuts %d\n", P + boot, heard + boot, (heard - P) * 1000, cuts); put("/run/r36-landing", buf); buf[strlen(buf) - 1] = 0; say("%s", buf); return 0; }
