// No sleep mode (17 Dec 2026): a tap of the power button turns the screen off and never writes /sys/power/state, on every console
// profile and on the card itself. The Ultra card still slept to RAM on 19 Dec; nothing had looked.
import {test} from "node:test"; import assert from "node:assert/strict"; import {readFileSync} from "node:fs";
const s = readFileSync(new URL("./ultra_system.mjs", import.meta.url), "utf8");
test("no console profile names a sleep file", () => { const sl = [...s.matchAll(/\bpower: *\{[^{}]*?\bsleep: *([^,}\s]+)/g)].map(m => m[1]); assert.ok(sl.length >= 1, "the default says it"); assert.deepEqual(sl.filter(v => v !== "null"), []); });
test("with no sleep file a tap turns the screen off", () => assert.match(s, /if \(!f \|\|[^\n]*SET\.sleep\(\); log\(.power button: screen off.\); return;/));
test("nothing writes the kernel sleep state by name", () => assert.doesNotMatch(s.replace(/\/\/[^\n]*|\/\*.*?\*\//g, ""), /\/sys\/power\/state/));
