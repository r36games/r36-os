// Checked-against: Linux 6.12.79 sound/soc/soc-core.c (pmdown_time: each sound link's own file, 5000 ms), soc-pcm.c (snd_soc_dapm_stream_stop: 0 powers down in the closing itself), soc-dapm.c (dapm_widget: "DAC L: On"), codecs/simple-amplifier.c, native/ultra_sound.h (rest), overlay r36-keys.py (/var/lib/r36/keys.json, audio.json). 25 Dec 2026.
// THE SPEAKER'S AMPLIFIER RESTS WHEN NOTHING SOUNDS (Settings > Sound > "Speaker rest"). A silent program lets the sound card go after 3 s (ultra_sound.h), but Linux keeps the sound chip and the amplifier on for 5 s more, and an
// amplifier with nothing to play makes the board's own noise heard. On a board where that was heard the menu lets the card go REST s after its last sound, and chip and amplifier go off in that very moment (KEEP). Off: the card is kept open and the amplifier stays on, with no switching at all.
// (28 Dec 2026) KEEP was 1.5 s and the menu's rest 1 s. In those 1.5 s the amplifier was on while the sound clock had already stopped (simple-card and the I2S driver stop it when the card is closed), and a sound that came then started on a
// clock loop nobody had started anew. With 0 the amplifier goes off first, then the codec, then the clock, the order of Rockchip's own driver; the next opening starts all of it anew, behind 64 ms of silence (WAKE, ultra_sound.h).
// Whether an amplifier hisses, or ticks when it is switched, only ears can tell: so it is a switch. Other boards: no switch is shown and nothing is changed.
import {readFileSync, writeFileSync, readdirSync} from 'node:fs';
export const BOARDS = ['Clone R36s Type 2 With Amplifier'];   // where it was heard
export const KEEP = 0;   // ms the amplifier stays on after the last program let the card go
export const REST = '2.5';   // s of silence before the menu lets the card go: quick presses do not switch the amplifier
const text = f => { try { return readFileSync(f, 'utf8').replace(/\0/g, '').trim(); } catch { return ''; } };
export function speaker({root = process.env.ULTRA_SPEAKER_ROOT /* tests */, sys = root ? root + '/sys' : '/sys/devices/platform', tree = root ? root + '/tree' : '/proc/device-tree', state = root ? root + '/state' : '/var/lib/r36', boards = BOARDS} = {}) {
  let link = ''; try { for (const a of readdirSync(sys)) { if (!/sound/.test(a)) continue; for (const b of readdirSync(sys + '/' + a)) if (text(sys + '/' + a + '/' + b + '/pmdown_time')) { link = sys + '/' + a + '/' + b; break; } if (link) break; } } catch {}
  return {can: !!link && boards.includes(text(tree + '/model')),
    // A program behind the fence may not write it; the menu has by then
    set(on) { const v = on ? String(KEEP) : '5000', f = link + '/pmdown_time'; if (!link || text(f) === v) return true; try { writeFileSync(f, v); } catch {} return text(f) === v; },
    // is the sound chip (and the speaker's amplifier behind it) switched on now: 1, 0, or undefined when the system does not say
    file: link ? link + '/dapm_widget' : '',
    power(said = link && text(link + '/dapm_widget')) { const m = said && said.match(/^DAC L: (On|Off)/m); return m ? +(m[1] === 'On') : undefined; },
    level() { const o = {}; try { const v = JSON.parse(text(state + '/keys.json')).volume; if (v >= 0) o.vol = v; } catch {} try { const r = JSON.parse(text(state + '/audio.json')).speaker; if (r) o.route = String(r).slice(0, 8); } catch {} return o; }};
}
// what the sound's own thread is told (ULTRA_SOUND_REST, s): 0 never lets the card go; the menu REST; a game keeps the 3 of its own. given: what was set before, by the game's own file or a trial, wins
export const restFor = (on, menu, given) => given !== undefined ? given : !on ? '0' : menu ? REST : undefined;
