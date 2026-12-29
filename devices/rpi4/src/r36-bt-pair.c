/* Checked-against: BlueZ 5.88 doc/org.bluez.Agent.rst and org.bluez.AgentManager.rst (Agent1: AuthorizeService(o device, s uuid) and the
 * others; AgentManager1: RegisterAgent(o, s), RequestDefaultAgent(o)), plugins/sixaxis.c (a PlayStation pad on the cable asks the default
 * agent to authorize the HID service before bluetoothd stores it; with no agent: "Authentication attempt without agent", seen on the Pi
 * 27 Dec 2026), systemd sd-bus(3). 28 Dec 2026.
 *
 * THE PAIRING APPROVER for a pad that pairs by its cable. It says yes to one thing only: bluetoothd asking to store a PlayStation pad
 * WHILE such a pad is on the USB cable of this console. Then it marks that pad trusted, so it connects by itself without the cable.
 * Everything else that an agent can be asked (a PIN, a passkey, a confirmation, a pairing from the air) is refused, so nothing nearby
 * can pair with the console through this program. The rule: never all the time, only while the pad is on the cable.
 *   gcc -O2 -Wall -o r36-bt-pair r36-bt-pair.c -lsystemd
 */
#include <systemd/sd-bus.h>
#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

#define AGENT "/org/r36/btpair"
#define HID "00001124-0000-1000-8000-00805f9b34fb"
/* pads BlueZ pairs by cable (plugins/sixaxis.c): DualShock 3, its Navigation controller, DualShock 4 (two), DualSense */
static const char *PADS[] = {"054c:0268", "054c:042f", "054c:05c4", "054c:09cc", "054c:0ce6", NULL};

static int rd(const char *dir, const char *name, char *out, size_t n) { char p[512]; snprintf(p, sizeof p, "/sys/bus/usb/devices/%s/%s", dir, name);
  FILE *f = fopen(p, "r"); if (!f) return 0; int ok = fgets(out, n, f) != NULL; fclose(f); if (ok) out[strcspn(out, "\r\n")] = 0; return ok; }
static int pad_on_cable(void) { DIR *d = opendir("/sys/bus/usb/devices"); if (!d) return 0; struct dirent *e; int found = 0;
  while (!found && (e = readdir(d))) { char v[16], p[16], id[40]; if (e->d_name[0] == '.' || !rd(e->d_name, "idVendor", v, sizeof v) || !rd(e->d_name, "idProduct", p, sizeof p)) continue;
    snprintf(id, sizeof id, "%s:%s", v, p); for (int i = 0; PADS[i]; i++) if (!strcasecmp(id, PADS[i])) found = 1; }
  closedir(d); return found; }

static int no(sd_bus_message *m, void *u, sd_bus_error *e) { (void)u; (void)e; return sd_bus_reply_method_errorf(m, "org.bluez.Error.Rejected", "this console pairs a pad by its cable only"); }
static int ok(sd_bus_message *m, void *u, sd_bus_error *e) { (void)u; (void)e; return sd_bus_reply_method_return(m, ""); }
static int authorize_service(sd_bus_message *m, void *u, sd_bus_error *e) { (void)u; (void)e; const char *dev = NULL, *uuid = NULL;
  if (sd_bus_message_read(m, "os", &dev, &uuid) < 0 || !dev || !uuid) return no(m, u, e);
  if (strcasecmp(uuid, HID) || !pad_on_cable()) { fprintf(stderr, "r36-bt-pair: refused %s (%s): no pad on the cable, or not a pad\n", dev, uuid); return no(m, u, e); }
  sd_bus_error err = SD_BUS_ERROR_NULL; int r = sd_bus_set_property(sd_bus_message_get_bus(m), "org.bluez", dev, "org.bluez.Device1", "Trusted", &err, "b", 1);
  fprintf(stderr, "r36-bt-pair: a pad on the cable is stored: %s%s%s\n", dev, r < 0 ? ", but not marked trusted: " : "", r < 0 ? (err.message ? err.message : "?") : ""); sd_bus_error_free(&err);
  return sd_bus_reply_method_return(m, ""); }

static const sd_bus_vtable VT[] = { SD_BUS_VTABLE_START(0),
  SD_BUS_METHOD("Release", "", "", ok, SD_BUS_VTABLE_UNPRIVILEGED), SD_BUS_METHOD("Cancel", "", "", ok, SD_BUS_VTABLE_UNPRIVILEGED),
  SD_BUS_METHOD("AuthorizeService", "os", "", authorize_service, SD_BUS_VTABLE_UNPRIVILEGED),
  SD_BUS_METHOD("RequestPinCode", "o", "s", no, SD_BUS_VTABLE_UNPRIVILEGED), SD_BUS_METHOD("DisplayPinCode", "os", "", no, SD_BUS_VTABLE_UNPRIVILEGED),
  SD_BUS_METHOD("RequestPasskey", "o", "u", no, SD_BUS_VTABLE_UNPRIVILEGED), SD_BUS_METHOD("DisplayPasskey", "ouq", "", no, SD_BUS_VTABLE_UNPRIVILEGED),
  SD_BUS_METHOD("RequestConfirmation", "ou", "", no, SD_BUS_VTABLE_UNPRIVILEGED), SD_BUS_METHOD("RequestAuthorization", "o", "", no, SD_BUS_VTABLE_UNPRIVILEGED),
  SD_BUS_VTABLE_END };

/* bluetoothd went away or came back: end, and systemd starts this again, so the approver is registered with the new one */
static int bluez_changed(sd_bus_message *m, void *u, sd_bus_error *e) { (void)m; (void)u; (void)e; fprintf(stderr, "r36-bt-pair: bluetoothd changed, starting again\n"); exit(1); }

int main(void) { sd_bus *bus = NULL; sd_bus_error err = SD_BUS_ERROR_NULL; int r;
  if ((r = sd_bus_open_system(&bus)) < 0) { fprintf(stderr, "r36-bt-pair: no system bus: %s\n", strerror(-r)); return 1; }
  if ((r = sd_bus_add_object_vtable(bus, NULL, AGENT, "org.bluez.Agent1", VT, NULL)) < 0) { fprintf(stderr, "r36-bt-pair: %s\n", strerror(-r)); return 1; }
  if ((r = sd_bus_call_method(bus, "org.bluez", "/org/bluez", "org.bluez.AgentManager1", "RegisterAgent", &err, NULL, "os", AGENT, "NoInputNoOutput")) < 0) { fprintf(stderr, "r36-bt-pair: bluetoothd did not take the approver: %s\n", err.message ? err.message : strerror(-r)); return 1; }
  if ((r = sd_bus_call_method(bus, "org.bluez", "/org/bluez", "org.bluez.AgentManager1", "RequestDefaultAgent", &err, NULL, "o", AGENT)) < 0) { fprintf(stderr, "r36-bt-pair: not the default approver: %s\n", err.message ? err.message : strerror(-r)); return 1; }
  sd_bus_add_match(bus, NULL, "type='signal',sender='org.freedesktop.DBus',interface='org.freedesktop.DBus',member='NameOwnerChanged',arg0='org.bluez'", bluez_changed, NULL);
  fprintf(stderr, "r36-bt-pair: ready (a pad is stored only while it is on the cable)\n");
  for (;;) { r = sd_bus_process(bus, NULL); if (r < 0) { fprintf(stderr, "r36-bt-pair: bus: %s\n", strerror(-r)); return 1; } if (r > 0) continue; if ((r = sd_bus_wait(bus, (uint64_t)-1)) < 0) return 1; } }
