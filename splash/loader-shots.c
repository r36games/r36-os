/* Pictures of the boot loader without a console: the splash's last picture (BGRA file) as the screen, the stages written
   on a timeline, a screen copy saved every half second.  cc -O2 -c -Dmain=splash_main ultra-splash.c && cc -O2 ultra-splash.o loader-shots.c -lm -lpthread; then: loader-shots PIC.bgra OUTDIR [WxH] */
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <unistd.h>
void loaderShotsRun(uint8_t *scr, int stride, const uint8_t *pic, int w, int h);
static uint8_t *scr, *pic; static int W = 640, H = 480;
static void *run(void *a) { (void)a; loaderShotsRun(scr, W * 4, pic, W, H); return NULL; }   /* (argv[3]: WxH, 640x480 when left out) */
static void put(const char *n, const char *v) { char p[200]; snprintf(p, sizeof p, "%s/%s", getenv("R36_RUN"), n); FILE *f = fopen(p, "w"); fputs(v, f); fclose(f); }
int main(int c, char **v) { if (c > 3) sscanf(v[3], "%dx%d", &W, &H); FILE *f = fopen(v[1], "rb"); pic = malloc(W * H * 4); scr = malloc(W * H * 4); if (fread(pic, 1, W * H * 4, f) != (size_t)W * H * 4) return 1; memcpy(scr, pic, W * H * 4);
  pthread_t t; pthread_create(&t, NULL, run, NULL);
  const char *plan[] = {"1", "1", "2", "3", "3", "4", "4", "4", "up", "up", "up"}; for (int i = 0; i < 11; i++) {
    if (!strcmp(plan[i], "up")) put("r36-menu-up", "1"); else put("r36-stage", plan[i]);
    usleep(500000); char p[200]; snprintf(p, sizeof p, "%s/shot-%02d.bgra", v[2], i); FILE *o = fopen(p, "wb"); fwrite(scr, 1, W * H * 4, o); fclose(o); }
  pthread_join(t, NULL); return 0; }
