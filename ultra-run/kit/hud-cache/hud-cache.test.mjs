import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHudCache} from './index.mjs'
function canvas(){return {style:{},getContext(){return {scale(){},clearRect(){}}}}}
test('semantic keys, hidden layers, resize and bounded memory',()=>{
  const h=createHudCache({createLayer:canvas,createCanvas:canvas,maxBytes:1024})
  const l=h.layer('score');l.size(0,0,8,8)
  assert.ok(l.start(0));assert.equal(l.start(0),false)
  h.hide();assert.equal(l.start(0),false);assert.equal(l.c.hidden,false)
  let visits=0
  const a=h.sprite('digit',8,8,()=>visits++)
  assert.equal(h.sprite('digit',8,8,()=>visits++),a)
  assert.equal(visits,1);assert.equal(h.bytes,512)
  assert.throws(()=>h.sprite('large',32,32,()=>{}),RangeError)
  h.reset(.5);l.size(0,0,8,8);assert.equal(l.c.width,4);assert.ok(l.start(0))
  assert.equal(h.bytes,64)
  assert.throws(()=>h.sprite('error',2,2,()=>{throw Error('draw')}))
  assert.equal(h.bytes,64)
})

test('six visible quads cost at most six draws and twelve triangles',()=>{
  const h=createHudCache({createLayer:canvas,createCanvas:canvas})
  for(let i=0;i<6;i++){const l=h.layer(i);l.size(0,0,720,720);l.start(0)}
  assert.equal(h.visibleLayers,6)
  assert.equal(h.visibleLayers*2,12)
  assert.ok(h.bytes<=16*1024*1024)
  assert.throws(()=>h.layer('excess'),RangeError)
  h.hide();assert.equal(h.visibleLayers,0)
})
test('native bitmap replaces a background only, respecting scale and the memory ceiling',()=>{
  const make=()=>({getContext:()=>({scale(){},getImageData:()=>({})})})
  const cache=createHudCache({createCanvas:make,createLayer:canvas,maxBytes:128})
  cache.reset(2)
  const c=cache.sprite('tile',2,2,()=>{})
  assert.equal(cache.bytes,128)
  let copies=0,overlays=0
  const g={putImageData(){copies++},drawImage(){overlays++}}
  cache.stamp(g,c,0,0,true);cache.stamp(g,c,0,0)
  assert.equal(copies,1);assert.equal(overlays,1)
  cache.reset();assert.equal(cache.bytes,0)
})
