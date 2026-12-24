// One camera and one fixed submission budget per view. +Z forward, column-major matrices.
import {governed} from '../governor/index.mjs'
const {sin,cos,atan,min,max,floor,ceil}=Math
export const ULTRA_LIMITS=Object.freeze({triangles:69000,draws:30,bytes:1000000000})

export function createBudget({draws=30,triangles=69000}={}) {
  if(!Number.isInteger(draws)||!Number.isInteger(triangles)||draws<1||triangles<1||
     draws>ULTRA_LIMITS.draws||triangles>ULTRA_LIMITS.triangles)throw new RangeError('Invalid frame budget')
  return {
    draws:0,triangles:0,
    reset(){this.draws=this.triangles=0},
    fits(n,reserve=0){return this.draws+1+reserve<=draws&&this.triangles+n<=triangles},
    take(n){
      if(!Number.isInteger(n)||n<1||!this.fits(n))return false
      this.draws++;this.triangles+=n;return true
    }
  }
}
export function createCamera() {
  const matrix=new Float32Array(16)
  const eye={x:0,y:0,z:0,yaw:0,pitch:0,focal:0,horizon:0}
  function follow(track,car,width,height,portrait=width/height<.86) {
    const z=car.z,a=track.heading(z),d=portrait?8.51:7.85
    eye.x=track.road(z)+car.x*track.wide(z)*.594-sin(a)*d
    eye.y=track.rise(z)+3.48-d*track.grade(z)*cos(a)+.32*car.jump
    eye.z=z-d*cos(a)
    eye.yaw=track.heading(z+4.5)*.42+a*.58
    eye.pitch=atan(track.grade(z+3)*cos(a))*.8
    eye.focal=min(height*.906,width*1.07)*(1-.066*car.kick)
    eye.horizon=portrait?.397:.35
    return eye
  }
  function project(x,y,z,yaw,pitch,focal,horizon,width,height) {
    const m=matrix,ex=2*focal/width,ey=2*focal/height,r=cos(yaw),q=sin(yaw),a=cos(pitch),b=sin(pitch)
    for(let i=0;i<3;i++){
      const u=i===0?r:i===2?-q:0,v=i===0?q:i===2?r:0,t=i===1?1:0,k=4*i
      m[k]=u*ex;m[k+3]=v*a+t*b;m[k+1]=(t*a-v*b)*ey+(1-2*horizon)*m[k+3];m[k+2]=m[k+3]*1.0015
    }
    for(let i=0;i<4;i++)m[12+i]=-x*m[i]-y*m[i+4]-z*m[i+8]
    m[14]-=.275
    return m
  }
  function visible(x,y,z,radius=0){
    const m=matrix,w=m[3]*x+m[7]*y+m[11]*z+m[15]
    if(w+radius<=0)return false
    for(let i=0;i<2;i++){
      const p=m[i]*x+m[i+4]*y+m[i+8]*z+m[i+12]
      const extent=radius*(1+Math.abs(m[i])+Math.abs(m[i+4])+Math.abs(m[i+8]))
      if(Math.abs(p)>w+extent)return false
    }
    return true
  }
  return {matrix,follow,project,visible}
}

// Return a half-open span into a sorted set of angular groups or road chunks.
export function span(origin,step,count,lo,hi) {
  if(step<=0||!Number.isFinite(step)||!Number.isInteger(count)||count<0||hi<lo)throw new RangeError('Invalid span')
  return [min(count,max(0,floor((lo-origin)/step))),min(count,max(0,ceil((hi-origin)/step)))]
}
export function trackRange(world,z,behind=16,ahead=110) {
  const {mark,origin,step}=world
  const [start,end]=span(origin,step,mark.length-1,z-behind,z+ahead)
  return {offset:mark[start],count:mark[end]-mark[start]}
}
export function detail(distance,near=29,far=79) {
  /* (the runtime frame governor: each LOD bias step brings the near line in by a fifth, drawDistance scales the far line) */
  const g=governed; if(g.lodBias||g.drawDistance!==1){near*=Math.max(.2,1-g.lodBias*.2);far*=g.drawDistance}
  return distance < -6 || distance>=far ? 'culled' : distance<near?'near':'far'
}
