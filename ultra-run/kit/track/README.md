# Track and world

Import `createTrack`, `seededRandom` and `checkWorld` from `./kit/track/index.mjs`. Build once per course, outside the frame loop.

```js
const track = createTrack({length:1080, seed:42, ramps:[230,545,837],
  lanes:[0,-1,0,1], pads:[[52,-3]]})
const world = track.buildWorld({
  emit: quad, indexCount: () => indices.length,
  bands: [{from:-6,to:6,color:0x606070},
          {from:6,to:6.5,mirror:true,color:i=>i%2?0xffffff:0xff3333}],
  decorate({i,z,x,y,u,rng}) { if(i%8===0) tree(x+10*u,y,z,rng()) }
})
checkWorld(world,126)
```

The game supplies `quad(a,b,c,d,color)` and any prop builders. Append all triangle indices in order to the same mesh. Points are XYZ triples in metres. A band can set vertical offset `dy` and section interval `every`. Use `strip(quad,z,left,right,endZ,color,dy,endY)` for sloped details.

`road` and `rise` evaluate the centreline. Configure `bends` and `hills` as arrays of [amplitude, radians per metre, phase]. `slope` and `grade` give derivatives. `heading` is yaw, `wide` corrects lateral distance, `height` follows ramps, and `trail` interpolates lane targets and pad attraction. Generation uses 2 m sections by default, with 12 m before and 172 m after the course.

## Budget

One draw, up to 36,000 triangles for the road and all decorations in a 126 m visible window. `checkWorld` scans every alignment, including partial sections. Pass the actual maximum length if changing the camera range. The index table is limited to 65,536 sections plus a sentinel. The game owns vertex and index storage. Use the LOD module's `trackRange` for the visible slice.

Run `node --test kit/track/track.test.mjs`.
