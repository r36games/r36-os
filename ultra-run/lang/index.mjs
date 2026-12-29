// Checked-against: kit/shell/strings.mjs (t, setLanguage, useLanguages), ultra_settings.mjs (access.lang in state/settings.json)
// and docs/language.md (the card file the desktop app writes). 15 Dec 2026 (s6-i18n).
// THE LANGUAGES: one file per language in this folder, each a flat table id -> words ({name} where a value goes in). To add a
// language: copy es.mjs to <code>.mjs, translate every line (node tools/i18n_check.mjs says what is missing), add one line below.
import {readFileSync, statSync} from 'node:fs';
import {useLanguages, setLanguage as setShared, onLanguage, t as sharedT} from '../kit/shell/strings.mjs';
import en from './en.mjs';
import es from './es.mjs';
export const LANGUAGES = [
  {id: 'en', name: 'English', table: en},
  {id: 'es-419', name: 'Español', table: es},   // Latin American Spanish
];
useLanguages(Object.fromEntries(LANGUAGES.map(l => [l.id, l.table])));
// THE CONSOLE'S OWN WORDS (27 Dec 2026): a game that speaks only English sets the shared language to English for its own menus, and
// the console's words over that game turned English for somebody who had chosen Spanish. What is said through this file follows the
// console's choice alone; the game's own copy of strings.mjs goes on with the shared one.
let mine = 'en'; const shared = () => globalThis.__ultraLang;
const setLanguage = l => { const other = mine !== l && !!(shared() && shared().tables[l]); if (other) mine = l; return setShared(l) || other; }, language = () => mine;
const t = (id, ...a) => { const g = shared(), was = g && g.lang; if (!g || was === mine) return sharedT(id, ...a); g.lang = mine; try { return sharedT(id, ...a); } finally { g.lang = was; } };
/** 'es', 'es-MX', 'es_419', 'ES-419' -> 'es-419'; anything unknown -> null */
export function langId(v) { if (!v) return null; const s = String(v).trim().replace('_', '-').toLowerCase();
  const hit = LANGUAGES.find(l => l.id.toLowerCase() === s) || LANGUAGES.find(l => l.id.slice(0, 2) === s.slice(0, 2)); return hit ? hit.id : null; }
// The card: the BOOT partition's r36-settings.json ({"language": "es-419"}), written by the R36 desktop app before the card goes in.
export const BOOT_FILE = process.env.ULTRA_BOOT_SETTINGS || '/boot/firmware/r36-settings.json';
/** Read at every start: the card's language wins when the file is newer than the last one taken (access.langBoot holds its time),
 *  so a choice made later in Settings stays until the desktop app writes the card again. Returns true when access changed. */
export function fromCard(access, file = BOOT_FILE) {
  let st, j; try { st = statSync(file); j = JSON.parse(readFileSync(file, 'utf8')); } catch { return false; }
  const id = langId(j && j.language), at = Math.floor(st.mtimeMs);
  if (!id || at <= (+access.langBoot || 0)) return false;
  access.lang = id; access.langBoot = at; return true;
}
/** A service in its own process (the store client) follows the player's choice: reads access.lang from state/settings.json
 *  (one small file) and switches when it differs. Call it at each request. Returns the language in use. */
export function langFromSettings(file) { let j = null; try { j = JSON.parse(readFileSync(file, 'utf8')); } catch {}
  const id = langId(j && j.access && j.access.lang) || 'en'; if (language() !== id) setLanguage(id); return language(); }
export {setLanguage, language, onLanguage, t};
