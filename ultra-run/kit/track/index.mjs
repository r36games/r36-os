// World coordinates: +Z down the road, X lateral, Y up. A wave is [metres, radians/metre, phase].
const {sin,cos,atan,sqrt,abs,min,max,floor}=Math
const smooth=t=>t*t*(3-2*t)
const clamp=x=>min(1,max(0,x))
const mix=(a,b,t)=>a+(b-a)*t
export function seededRandom(seed) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}
function profile(waves) {
  if (!waves.every(w=>w.length===3&&w.every(Number.isFinite))) throw new TypeError('Invalid track wave')
  const data=waves.map(([a,b,c])=>[a,b,c,a*b])
  return [z=>{
    let v=0
    for(let i=0;i<data.length;i++){const w=data[i];v+=w[0]*sin(z*w[1]+w[2])}
    return v
  },z=>{
    let v=0
    for(let i=0;i<data.length;i++){const w=data[i];v+=w[3]*cos(z*w[1]+w[2])}
    return v
  }]
}
export function createTrack({
  length=1080, seed=4721, step=2, before=12, after=172,
  bends=[[14,.023,-.3],[6,.042,.6],[4,.015,-1]],
  hills=[[1.14,.051,0],[1.46,.023,0],[.32,.088,0]],
  ramps=[],runup=7,launchGrade=.165,flight=26,lift=6.2,
  lanes=[0,0],spacing=50,laneWidth=3.25,pads=[],attraction=35
}={}) {
  if (![length,step,spacing,flight,runup,attraction].every(n=>Number.isFinite(n)&&n>0)
    || ![before,after,laneWidth,lift,launchGrade].every(n=>Number.isFinite(n)&&n>=0)
    || !Number.isInteger(seed)||lanes.length<2||!lanes.every(Number.isFinite)
    || !ramps.every(Number.isFinite)||!pads.every(p=>p.length===2&&p.every(Number.isFinite)))
    throw new RangeError('Invalid road dimensions or waypoints')
  const [road,slope]=profile(bends),[rise,grade]=profile(hills)
  const heading=z=>atan(slope(z)),wide=z=>sqrt(1+slope(z)**2)
  const first=-Math.ceil(before/step),last=Math.ceil((length+after)/step)
  if (last-first>65536) throw new RangeError('Split long courses into sections')
  function height(z) {
    for(let i=0;i<ramps.length;i++) {
      const a=z-ramps[i]
      if(a>=-runup&&a<=0)return launchGrade*(a+runup)
      if(a>0&&a<flight){const t=a/flight;return (1-t)*(runup*launchGrade+lift*t)}
    }
    return 0
  }
  function trail(z) {
    const q=min(max(0,z/spacing),lanes.length-1),i=min(lanes.length-2,floor(q))
    let x=mix(lanes[i],lanes[i+1],smooth(clamp((q-i-.12)/.82)))*laneWidth
    for(let j=0;j<pads.length;j++) {
      const dist=abs(pads[j][0]-z)
      if(dist<attraction)x=mix(x,pads[j][1],smooth(1-dist/attraction))
    }
    return x
  }
  function strip(emit,z,a,b,z2,color,dy=0,endY=dy) {
    const x=road(z),y=rise(z)+dy,u=wide(z),X=road(z2),Y=rise(z2)+endY,U=wide(z2)
    emit([x+u*a,y,z],[x+u*b,y,z],[X+U*b,Y,z2],[X+U*a,Y,z2],color)
  }
  // Bake one contiguous range per section. Decoration callbacks only run during generation.
  function buildWorld({emit,bands=[],decorate,indexCount}) {
    const rng=seededRandom(seed), mark=new Uint32Array(last-first+1)
    for(let i=first;i<last;i++) {
      const z=step*i
      mark[i-first]=indexCount()
      for(const band of bands) {
        if(band.every && i%band.every)continue
        const c=typeof band.color==='function'?band.color(i):band.color
        strip(emit,z,band.from,band.to,z+step,c,band.dy)
        if(band.mirror)strip(emit,z,-band.from,-band.to,z+step,c,band.dy)
      }
      decorate?.({i,z,x:road(z),y:rise(z),u:wide(z),rng})
    }
    mark[last-first]=indexCount()
    return {mark,origin:first*step,step}
  }
  return {length,road,rise,slope,grade,heading,wide,height,trail,strip,buildWorld}
}

// Check all possible alignments of a sliding view, including partial sections at each end.
export function checkWorld({mark,step},view=126) {
  if(!Number.isFinite(view)||view<=0||!Number.isFinite(step)||step<=0||mark.length<2)
    throw new RangeError('Invalid world span')
  const sections=Math.ceil(view/step)+1
  let peak=0
  for(let i=1;i<mark.length;i++){
    const n=mark[i]-mark[i-1]
    if(!Number.isSafeInteger(n)||n<0||n%3)throw new RangeError('Invalid section offsets')
    peak=Math.max(peak,(mark[i]-mark[Math.max(0,i-sections)])/3)
  }
  if(peak>36000)throw new RangeError('World exceeds visible triangle budget')
  return {draws:peak?1:0,triangles:peak}
}
