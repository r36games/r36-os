// Checked-against: lang/index.mjs, kit/shell/strings.mjs. 27 Dec 2026.
import {test} from 'node:test'; import assert from 'node:assert/strict';
import * as L from './index.mjs';
test('a game that speaks only English does not turn the console\'s own words English; the game keeps its own; a new choice in Settings reaches both', async () => {
  const game = await import('../kit/shell/strings.mjs?in-the-game');   // (the game's own copy of the file)
  assert.equal(L.setLanguage('es-419'), true); assert.equal(L.t('ai.yes'), 'Sí'); assert.equal(game.t('play'), 'Jugar');
  game.setLanguage('en'); assert.equal(game.t('play'), 'Play'); assert.equal(L.t('ai.yes'), 'Sí'); assert.equal(L.language(), 'es-419'); assert.equal(game.t('play'), 'Play', 'asking for a word leaves the game as it was');
  assert.equal(L.setLanguage('es-419'), true, 'the shared one follows again'); assert.equal(L.setLanguage('es-419'), false); assert.equal(L.setLanguage('en'), true); assert.equal(L.t('ai.yes'), 'Yes'); assert.equal(game.t('play'), 'Play'); assert.equal(L.setLanguage('xx'), false); assert.equal(L.language(), 'en'); });
