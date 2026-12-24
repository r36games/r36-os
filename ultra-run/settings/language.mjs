// Checked-against: ultra_settings.mjs (the sections registry, access.lang in DEFAULTS), lang/index.mjs (LANGUAGES, the card file)
// and settings/lights.mjs (a section of one page). 15 Dec 2026 (s6-i18n).
// Settings > Language: every language the console has, each in its own words (English, Español). Choosing one changes every
// screen at once: Settings redraws now, the home menu and the overlay on their next frame.
import {LANGUAGES, langId, t} from '../lang/index.mjs';
export function section(k) {
  const now = () => langId(k.S.access.lang) || 'en', name = id => (LANGUAGES.find(l => l.id === id) || LANGUAGES[0]).name;
  const page = () => ({title: t('set.language.title'), rows: () => LANGUAGES.map(l => k.row(l.name, {val: () => now() === l.id ? '✓' : '',
    act: () => { if (now() === l.id) return; k.S.access.lang = l.id; k.changed(); k.toast && k.toast(t('set.language.done', {name: l.name})); }}))});
  return {id: 'language', under: 'main', page, row: () => k.sub(t('set.language'), page, () => name(now()))};
}
