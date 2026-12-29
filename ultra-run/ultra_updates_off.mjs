// Checked-against: build/patch-image.sh (UPDATES=off writes the file and nothing else does), build/image-gate.sh, ultra_update.mjs autoUpdateOn, ultra_settings.mjs firstSettings. 25 Dec 2026.
// A card can be built with automatic updates off (make image UPDATES=off), for a system somebody changed: ours would replace it. The card then has a small file, /etc/r36/updates-off.
// It is only what the switch starts as. The switch in Settings, System, Updates wins as soon as somebody uses it. "Start again like new" and a card made for a friend go back to what the card was built with.
import {existsSync} from 'node:fs';
import path from 'node:path';
export const updatesOff = (root = process.env.R36_OS_ROOT || '/') => existsSync(path.join(root, 'etc/r36/updates-off'));
