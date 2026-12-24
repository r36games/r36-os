import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {CLASSES, checkClass} from './classes.mjs'
test('classes.mjs is the same list as classes.json', () => {
  const j = JSON.parse(readFileSync(new URL('./classes.json', import.meta.url), 'utf8'))
  assert.deepEqual([...CLASSES], j.classes.map(c => c.id))
})
test('checkClass refuses a mismatch and unknown classes', () => {
  assert.equal(checkClass('jetski', 'jetski'), true)
  assert.throws(() => checkClass('car-v8', 'jetski'), /refused/)
  assert.throws(() => checkClass('car-v8', 'hovercraft'), /unknown vehicle class/)
  assert.throws(() => checkClass('v12', 'car-v8'), /unknown class/)
})
