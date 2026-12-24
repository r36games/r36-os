// Checked-against: ultra_settings.mjs (the sections registry, DEFAULTS.lights), ultra_system.mjs (the player's lights mode: Settings >
// Lights and the middle button) and ../../ultra-lights.py (the one service that owns every light; it reads lights.level from
// settings.json every 2 s and the mode from its own file). 15 Dec 2026; rows for on/off, effect and colour. No brightness: the
// lights driver takes a level as a colour (os 26a8ec0, 23 Dec 2026).
// Settings > Display > Lights, the one lights page:
//   Lights      On, Off (stick lights and status lights all dark)
//   Effect      Follow the game, Solid, Breathe, Rainbow, Battery level
//   Colour      the solid colour: purple red yellow green cyan blue white (choosing one makes the effect Solid)
// It all comes down to the one mode the service and the middle button already share (lights.mode: auto, a colour, heartbeat,
// rainbow, battery, off) plus lights.level (on, off); lights.color keeps the last solid colour.
// The stick lights take one of
// ten fixed modes (the stock firmware's same ten), so Breathe and Rainbow have the lights' own colours. Only on a console with lights.
import {t} from '../lang/index.mjs';
export const LEVELS = ['on', 'off'], COLORS = ['purple', 'red', 'yellow', 'green', 'cyan', 'blue', 'white'], EFFECTS = ['auto', 'solid', 'heartbeat', 'rainbow', 'battery'];
/** on or off from a saved file's lights: what was saved; a file from before the level that holds a light of the owner's own choice is on; else off, as a new console (the same rule as ultra-lights level()) */
export const levelOf = l => l && ['on', 'low', 'off'].includes(l.level) ? l.level : l && l.mode && !['auto', 'off'].includes(l.mode) ? 'on' : 'off';
// (NAMES are getters, read at draw time, so a language change shows at once)
export const NAMES = {get on() { return t('lights.on'); }, get off() { return t('lights.off'); }};
const FX = {auto: 'lights.fx.auto', solid: 'lights.fx.solid', heartbeat: 'lights.fx.breathe', rainbow: 'lights.fx.rainbow', battery: 'lights.fx.battery'};
// the page's four values from the stored pair, and back (pure: tested in lights.test.mjs)
export function partsOf(S) { const l = S.lights || {}, mode = l.mode || 'auto', level = levelOf(l);
  const color = COLORS.includes(mode) ? mode : COLORS.includes(l.color) ? l.color : 'purple';
  return {on: level !== 'off' && mode !== 'off', effect: COLORS.includes(mode) ? 'solid' : EFFECTS.includes(mode) ? mode : 'auto', color}; }
export const modeOf = p => !p.on ? 'off' : p.effect === 'solid' ? p.color : p.effect;
export function section(k) {
  const L = () => k.sys().lights, P = () => partsOf(k.S);
  // (every change goes through the system's one setter: it keeps lights.mode, tells the service and holds a game's own lights off)
  const apply = p => { k.S.lights.color = p.color; delete k.S.lights.bright; k.S.lights.level = p.on ? 'on' : 'off'; L().set(p.on ? modeOf(p) : 'off', true); k.changed(); };   /* (changed: saved, so the service reads the level) */
  const step = (key, opts) => d => { const p = P(), i = Math.max(0, opts.indexOf(p[key])); p[key] = opts[(i + d + opts.length) % opts.length]; if (key === 'color') p.effect = 'solid'; if (key !== 'on') p.on = true; apply(p); };
  const page = () => ({title: t('lights.title'), rows: () => [
    k.row(t('lights.power'), {val: () => P().on ? t('lights.lit') : t('lights.off'), step: step('on', [true, false])}),
    k.row(t('lights.effect'), {val: () => t(FX[P().effect]), step: step('effect', EFFECTS)}),
    k.row(t('lights.color'), {val: () => t('sys.light.' + P().color) + (P().effect === 'solid' ? '' : '  ·  ' + t('lights.solidonly')), step: step('color', COLORS)}),
    k.info(t('lights.fx.auto'), t('lights.followv')), k.info(t('lights.own'), t('lights.ownv')), {text: t('lights.anyv')}]});
  return {id: 'lights', under: 'display', page,
    row: () => k.sys() && k.sys().lights ? k.sub(t('lights.row'), page, () => { const p = P(); return !p.on ? t('lights.off') : p.effect === 'solid' ? t('sys.light.' + p.color) : t(FX[p.effect]); }) : null};
}
