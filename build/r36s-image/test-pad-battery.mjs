// Test of every place that reads a battery: a pad's own one (scope Device: a pad on its cable or by Bluetooth) is never the console's.   node test-pad-battery.mjs   (R36_RT: the runtime, its two readers too)
// A stand-in for /sys/class/power_supply: the console's battery at 80 % on no charger, and a pad's at 3 %, "charging", with a name that sorts before it. 28 Dec 2026
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync} from 'node:fs'; import {execFileSync} from 'node:child_process'; import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';
const ROOT = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'padbat-')), PS = path.join(ROOT, 'sys/class/power_supply'), LIB = path.join(import.meta.dirname, 'overlay/usr/local/lib/r36'), src = f => readFileSync(path.join(LIB, f), 'utf8');
const put = (n, o) => { mkdirSync(path.join(PS, n), {recursive: true}); for (const [k, v] of Object.entries(o)) writeFileSync(path.join(PS, n, k), v + '\n'); };
put('battery', {type: 'Battery', capacity: 80, status: 'Discharging', voltage_avg: 3900000, current_avg: -210000, current_now: -210000, charge_now: 2400000}); put('ac', {type: 'Mains', online: 0});
put('a-ps-controller-battery-aa', {type: 'Battery', scope: 'Device', capacity: 3, status: 'Charging', online: 1, voltage_now: 3500000, current_now: 500000, charge_now: 5});
const rd = f => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } }, fn = (f, re, names) => { const m = re.exec(src(f)); assert.ok(m, f + ': the function is found'); return new Function(...Object.keys(names), m[0] + '\nreturn battery();')(...Object.values(names)); };
// the link's /v1/info, the update over the link, the developer link
assert.deepEqual(fn('link.mjs', /function battery\(\) \{[^]*?return \{percent, charging, charger_in\}; \}/, {POWER: PS, path, readdirSync, rd}), {percent: 80, charging: false, charger_in: false});
assert.deepEqual(fn('ota-link.mjs', /function battery\(\) \{[^]*?pct > 30\}; \}/, {PS, path, readdirSync, rd}), {pct: 80, chg: false, ok: true});
{ const m = /for \(const d of readdirSync\(POWER\)\) \{.*/.exec(src('devkit-link.mjs')); assert.ok(m && m[0].indexOf("'scope')) === 'Device') continue;") > 0 && m[0].indexOf("'scope'") < m[0].indexOf("'capacity'"), 'devkit-link.mjs'); }
// the charger's own program, the report, the rumble measure
const py = code => execFileSync('python3', ['-B', '-c', code], {env: {...process.env, R36_CHARGE_ROOT: ROOT, R36_SYS: ROOT, PYTHONPATH: LIB}}).toString().trim();
assert.equal(py('import pmic; print(pmic.battery(), pmic.plugged(), pmic.current(), pmic.charge())'), "(3900, 80, 'Discharging') False -210000 2400000");
for (const f of ['devreport.py', 'rumble.py', 'r36-keys.py']) assert.match(src(f), /scope/, f);
// the start's own battery check (slot.sh) and the shader warm's: their lines as they stand, on the stand-in folder
const sh = s => execFileSync('bash', ['-c', s]).toString().trim(), slot = /PCT=; CHG=0; for p in .*?; done/.exec(src('slot.sh')), warm = /[\w]+\(\) \{[^\n]*\n?[^\n]*for d in "\$PS"[^]*?return 1; \}/.exec(src('shader-warm.sh'));
assert.equal(sh(slot[0].replaceAll('/sys/class/power_supply', PS) + '; echo $PCT $CHG'), '80 0'); if (warm) assert.equal(sh(`PS=${PS}; for d in "$PS"/*; do [ "$(cat "$d/type" 2>/dev/null)" = Battery ] && [ "$(cat "$d/scope" 2>/dev/null)" != Device ] && cat "$d/capacity"; done`), '80');
// nobody new reads the folder without asking whose battery it is
for (const f of readdirSync(LIB).filter(x => /\.(mjs|py|sh)$/.test(x))) if (/type['"/)\s].*Battery/.test(src(f)) && /power_supply/.test(src(f)) && !['usb-role.sh'].includes(f)) assert.match(src(f), /scope/, f + ' reads a battery and does not ask for its scope');
if (process.env.R36_RT && existsSync(process.env.R36_RT)) { process.env.ULTRA_POWER_DIR = PS; const {power} = await import(path.join(process.env.R36_RT, 'ultra_update.mjs')), {findSupplies} = await import(path.join(process.env.R36_RT, 'ultra_battery.mjs')); assert.deepEqual(power(), {ok: true, pct: 80, charging: false}); const s = await findSupplies(PS); assert.equal(path.basename(s.battery), 'battery'); assert.deepEqual(s.chargers.map(x => path.basename(x)), ['ac']); console.log('the runtime: pass'); }
console.log('a pad\'s battery is never the console\'s: PASS');
