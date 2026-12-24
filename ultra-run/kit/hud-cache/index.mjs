// Screen-space HUD layers. One cache per game. A resize invalidates every bitmap.
export function createHudCache({createLayer,createCanvas=()=>document.createElement('canvas'),
    maxLayers=6,maxBytes=16*1024*1024}={}) {
  if(!Number.isInteger(maxLayers)||maxLayers<1||maxLayers>6||typeof createLayer!=='function'||!Number.isFinite(maxBytes)||maxBytes<4)
    throw new TypeError('Supply a layer factory and a positive byte budget')
  const bitmaps=new WeakMap()
  const layers=[],sprites=new Map(), invalid=Symbol('invalid')
  let scale=1,bytes=0
  function dimensions(w,h) {
    if(![w,h].every(v=>Number.isFinite(v)&&v>0))throw new RangeError('Invalid HUD dimensions')
    return [Math.ceil(w*scale),Math.ceil(h*scale)]
  }
  function resize(c,w,h,previous=0) {
    const [width,height]=dimensions(w,h),cost=width*height*4
    if(bytes-previous+cost>maxBytes)throw new RangeError('HUD bitmap budget exceeded')
    c.width=width;c.height=height
    c.getContext('2d').scale(scale,scale)
    bytes+=cost-previous
    return cost
  }
  function layer(id) {
    if(layers.length>=maxLayers)throw new RangeError('HUD layer budget exceeded')
    const c=createLayer(id)
    let used=0,key=invalid
    const l={c,get g(){return c.getContext('2d')},
      size(x,y,w,h){
        used=resize(c,w,h,used)
        c.style.left=Math.round(x*scale)+'px';c.style.top=Math.round(y*scale)+'px'
        c.style.width=c.width+'px';c.style.height=c.height+'px'
        key=invalid
      },
      start(next){
        if(!used)throw new Error('Size the HUD layer before painting')
        if(c.hidden)c.hidden=false
        if(key===next)return false
        l.g.clearRect(0,0,c.width/scale,c.height/scale)
        key=next;return true
      },
      invalidate(){key=invalid},
      release(){c.hidden=true;c.width=c.height=1;bytes-=used;used=0;key=invalid}
    }
    layers.push(l);return l
  }
  function sprite(id,w,h,paint) {
    const old=sprites.get(id)
    if(old){
      if(old.w!==w||old.h!==h)throw new Error('Sprite key reused at a different size')
      return old.c
    }
    const c=createCanvas(),cost=resize(c,w,h)
    try{paint(c.getContext('2d'))}catch(error){bytes-=cost;throw error}
    // Cache native-resolution pixels once. This avoids resampling on every score or meter change.
    const g=c.getContext('2d')
    if(g.getImageData&&bytes+cost<=maxBytes){
      bitmaps.set(c,g.getImageData(0,0,c.width,c.height));bytes+=cost
    }
    sprites.set(id,{c,w,h});return c
  }
  function stamp(ctx,c,x=0,y=0,replace=false){
    const pixels=bitmaps.get(c)
    if(replace&&pixels&&ctx.putImageData){ctx.putImageData(pixels,Math.round(x*scale),Math.round(y*scale));return}
    ctx.drawImage(c,Math.round(x*scale)/scale,Math.round(y*scale)/scale,c.width/scale,c.height/scale)
  }
  function reset(nextScale=scale) {
    if(!(nextScale>0&&Number.isFinite(nextScale)))throw new RangeError('Invalid HUD scale')
    for(const l of layers)l.release()
    for(const {c} of sprites.values()){bitmaps.delete(c);c.width=c.height=1}
    sprites.clear();scale=nextScale;bytes=0
  }
  function hide(){for(const l of layers)l.c.hidden=true}
  return {get visibleLayers(){let n=0;for(const l of layers)if(!l.c.hidden)n++;return n},layer,sprite,stamp,reset,hide,get bytes(){return bytes}}
}
