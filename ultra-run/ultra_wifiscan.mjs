// Checked-against: ultra_settings.mjs (Settings > Wi-Fi and the first start's Wi-Fi step call wifiScan), ultra_children.mjs (run()).
// ONE WI-FI SCAN AT A TIME (17 Dec 2026, on the R36 Ultra, 0.3.4: Settings > Wi-Fi > Look again, the console got hot and froze).
// Before: every redraw of Settings with no networks listed started a new radio scan (wifiShort -> wifiScan), the scan's answer redrew,
// so the RK915 scanned back to back for as long as Settings was open; a scan that hung was killed only as its shell (15 s), its
// wpa_cli kept running, and the next redraw started another one on top. Now:
//  - one scan at a time; a press while one runs gets the same answer (the button says Searching...)
//  - 10 s for the whole scan, then its process group is killed and the page says Couldn't search, try again
//  - a scan the program asks for itself (a redraw, a page opening) only reads what the radio already found, never more than every
//    2 s; the radio itself scans when the player presses Look again, or when its last scan is over 30 s old
//  - after a failed scan nothing scans by itself; after two failures in a row, or while a killed scan is still stuck in the
//    driver, nothing scans for 60 s, so a wedged radio is never asked again and again
import {run, groupAlive} from './ultra_children.mjs';

// wpa_supplicant (the R36 Ultra): $2 = 1 asks the radio for a new scan; the first line says what wpa_cli answered (#scan:OK, FAIL...)
export const WPA_LIST = "I=$1; if [ -n \"$2\" ]; then r=$(wpa_cli -i $I scan 2>&1); echo \"#scan:$r\"; case \"$r\" in OK*|FAIL-BUSY*) sleep 3;; esac; fi; st=$(wpa_cli -i $I status 2>/dev/null); cur=$(echo \"$st\" | sed -n \"s/^ssid=//p\"); echo \"$st\" | grep -q \"^wpa_state=COMPLETED\" || cur=; T=$(printf \"\\t\"); wpa_cli -i $I scan_results 2>/dev/null | tail -n +2 | while IFS=\"$T\" read -r b f s fl ssid; do [ -n \"$ssid\" ] || continue; q=$(( (s + 100) * 2 )); [ $q -gt 100 ] && q=100; [ $q -lt 1 ] && q=1; m=; [ \"$ssid\" = \"$cur\" ] && m=\"*\"; sec=; case \"$fl\" in *WPA*|*WEP*|*SAE*) sec=WPA;; esac; echo \"$m:$q:$sec:$ssid\"; done";

const NET = /^(\*?):(\d+):([^:]*):(.+)$/;
// what a finished helper means: {ok, out, why: '' | 'timeout' | 'driver'}
export function verdict(r) {
  if (r.timedOut) return {ok: false, out: '', why: 'timeout'};
  const out = String(r.out || ''), nets = out.split('\n').some(l => NET.test(l.trim())), sc = /^#scan:(.*)$/m.exec(out);
  if (nets) return {ok: true, out, why: ''};
  if (sc && !/^(OK|FAIL-BUSY)/.test(sc[1].trim())) return {ok: false, out, why: 'driver'};   /* (FAIL, or no answer from wpa_supplicant) */
  if (r.code !== 0 && r.code != null) return {ok: false, out, why: 'driver'};
  return {ok: true, out, why: ''};   /* (a scan that worked and found nothing) */
}

// job({hw, timeoutMs}) -> Promise<{ok, out, why, pid?}>; scan({force}) -> the pending promise, a new one, or null (nothing to do)
export function makeScanner({job, timeoutMs = 10000, autoEveryMs = 2000, hwEveryMs = 30000, holdMs = 60000, now = Date.now} = {}) {
  let pending = null, fails = 0, holdUntil = 0, lastAt = -Infinity, lastHw = -Infinity, stuck = [];
  const stillStuck = () => (stuck = stuck.filter(groupAlive)).length > 0;
  return {
    get pending() { return !!pending; }, get fails() { return fails; }, get held() { return now() < holdUntil || stillStuck(); },
    scan({force = false} = {}) {
      if (pending) return pending;
      const t = now();
      if (!force && (fails || t - lastAt < autoEveryMs)) return null;
      if (t < holdUntil || stillStuck()) return force ? Promise.resolve({ok: false, out: '', why: 'hold'}) : null;
      const hw = force || t - lastHw > hwEveryMs; if (hw) lastHw = t; lastAt = t;
      pending = Promise.resolve().then(() => job({hw, timeoutMs})).catch(e => ({ok: false, out: String(e && e.message || e), why: 'driver'})).then(r => {
        pending = null; lastAt = now();
        if (r.ok) fails = 0; else { fails++; if (r.why === 'timeout' && groupAlive(r.pid)) stuck.push(r.pid); if (fails >= 2) holdUntil = now() + holdMs; }
        return r; });
      return pending; } };
}

// the scan helpers themselves, for the wpa_cli and the nmcli consoles
export const wpaJob = iface => ({hw, timeoutMs}) => run('sh', ['-c', WPA_LIST, 'sh', iface(), hw ? '1' : ''], {timeoutMs}).then(r => ({...verdict(r), pid: r.pid}));
export const nmJob = () => ({hw, timeoutMs}) => run('nmcli', ['-t', '-f', 'IN-USE,SIGNAL,SECURITY,SSID', 'dev', 'wifi', 'list', '--rescan', hw ? 'yes' : 'auto'], {timeoutMs}).then(r => ({...verdict(r), pid: r.pid}));   // i18n-ok
