// Checked-against: ultra_settings.mjs (Settings > System > Updates > What's new: one row a line, 21 px text on a 720 px
// screen, so a line stays under 52 characters), tools/release-build.sh (ultra_*.mjs ships whole in every release, so this
// list is signed with the release it describes). 14 Dec 2026.
// WHAT'S NEW, newest first. One entry per release that changes something a player can see or should know. Plain words,
// short lines. Add the entry in the same commit as the change; the version is filled in by the release it ships in.
import {t} from './lang/index.mjs';
// (each entry's words by id, read when shown so a language change shows at once: sys.log.<n>.title and sys.log.<n>.<line>)
const entry = (date, n, count) => ({date, get title() { return t('sys.log.' + n + '.title'); }, get lines() { return Array.from({length: count}, (_, i) => t('sys.log.' + n + '.' + (i + 1))); }});
export const CHANGELOG = [entry('14 Dec 2026', 3, 8), entry('14 Dec 2026', 2, 2), entry('13 Dec 2026', 1, 3)];
