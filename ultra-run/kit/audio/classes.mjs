// The vehicle sound classes as a module a game can import without node APIs. classes.json is the source; the test
// (classes.test.mjs) fails if this list and the JSON differ. Used by kit/modules/engine-rig, surface-rig and the audio-match pass.
export const CLASSES = Object.freeze(['car-v8', 'car-i6', 'car-i4', 'rotary', 'bike', 'jetski', 'boat', 'jet', 'prop-plane', 'helicopter', 'truck', 'train', 'kart', 'rc'])
/** throws RangeError unless setClass is a known class equal to vehicleClass */
export function checkClass(setClass, vehicleClass, what = 'sound set') {
  if (!CLASSES.includes(vehicleClass)) throw new RangeError(`unknown vehicle class ${vehicleClass}; classes: ${CLASSES.join(', ')}`)
  if (!CLASSES.includes(setClass)) throw new RangeError(`${what} has unknown class ${setClass}`)
  if (setClass !== vehicleClass) throw new RangeError(`${what} is class ${setClass}, the vehicle is ${vehicleClass}: refused`)
  return true
}
