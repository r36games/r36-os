// Checked-against: ultra_account.mjs (modelIn, siteStart), os devices/<id>/device.json, the website's api/console/_store.js tierOfModel. node --test ultra_account_model.test.mjs
// WHICH CONSOLE IT SAYS IT IS WHEN IT SIGNS IN: the website chooses the games by it. An R36S and a Raspberry Pi said "R36 Ultra" until 28 Dec 2026.
import './own_tmp.mjs'; import {test} from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import {modelIn} from './ultra_account.mjs';
test('a console says its own model', () => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'model-')), 'device.json');
  for (const [id, model] of [['r36s', 'R36S'], ['r36-ultra', 'R36 Ultra'], ['rpi4', 'Raspberry Pi 4'], ['rpi5', 'Raspberry Pi 5']]) { fs.writeFileSync(f, JSON.stringify({id})); assert.equal(modelIn(f), model); }
  fs.writeFileSync(f, '{'); assert.equal(modelIn(f), 'R36 Ultra'); assert.equal(modelIn(f + '.none'), 'R36 Ultra'); assert.equal(modelIn(f, null), null, 'a card that does not say it: nothing is said, so a right name is never written over'); });
