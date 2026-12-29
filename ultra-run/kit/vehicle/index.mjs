// Distances in metres, angles in radians. The controller has no renderer or input dependency.
const {sin,sqrt,abs,min,max,atan,exp}=Math
const clamp=(x,a=0,b=1)=>min(b,max(a,x))

export function createVehicle(track, options={}) {
  const {limit=4.46, wheelRadius=.427, cruise=17.5, startSpeed=5, speedGain=1.68,
    boostGain=6.7, bendBrake=2.42, steerSpeed=5.95, acceleration=27, totalAcceleration=36,
    recenter=.84, coast=.44, edgeWidth=1.18, autoDrive=true, speedBuild=1.65}=options
  if (![limit,wheelRadius,steerSpeed,acceleration,totalAcceleration,edgeWidth,speedBuild].every(v=>Number.isFinite(v)&&v>0))
    throw new RangeError('Vehicle dimensions and acceleration must be positive')
  if (![cruise,startSpeed,speedGain,boostGain,bendBrake,recenter,coast].every(v=>Number.isFinite(v)&&v>=0))
    throw new RangeError('Expected non-negative tuning values')
  const {slope,height}=track
  let lastDt=0,kickGain,speedResponse,steerResponse
  // The road tangent is (slope, 1). Reuse its normalisation across fixed substeps.
  function tangent(s){
    s.tangentZ=s.z
    s.tangentX=slope(s.z)
    s.forward=1/sqrt(1+s.tangentX*s.tangentX)
  }

  function reset(s={}, z=0, x=0) {
    Object.assign(s,{z,x:clamp(x,-limit,limit),speed:startSpeed,vx:0,roll:0,rollV:0,
      pitch:0,spin:0,t:0,jump:height(z),bob:0,boost:0,kick:0,landed:0,input:0,coast:0})
    tangent(s)
    return s
  }

  function step(s,dt,steer=0,throttle=autoDrive?1:0) {
    if (!Number.isFinite(dt)||dt<=0||dt>1/30) throw new RangeError('Use steps in (0, 1/30] seconds')
    if(dt!==lastDt){
      lastDt=dt
      kickGain=1-exp(-5.8*dt)
      speedResponse=1-exp(-speedBuild*dt)   // speedBuild (1/s): how fast speed builds toward the target; 1.65 is the original
      steerResponse=1-exp(-19*dt)
    }
    if(s.tangentZ!==s.z)tangent(s)
    const old=s.z,previousAlong=s.speed*s.forward,previousBend=previousAlong*s.tangentX
    s.input=Number.isFinite(steer)?clamp(steer,-1,1):0
    s.t+=dt
    s.boost=max(0,s.boost-dt)
    s.kick+=((s.boost>0?1:0)-s.kick)*kickGain
    const gas=Number.isFinite(throttle)?clamp(throttle):0
    const target=max(0,gas*(cruise+min(1,s.t/12)*speedGain)+s.kick*boostGain-abs(slope(s.z+8))*bendBrake)
    s.speed+=(target-s.speed)*speedResponse
    s.z+=dt*s.speed*s.forward
    s.spin-=s.speed*dt/wheelRadius
    s.coast=abs(s.input)>.05?coast:max(0,s.coast-dt)
    let desired=abs(s.input)>.05||s.coast?s.input*steerSpeed:-s.x*recenter
    if (s.x*desired>0) {
      const margin=limit-abs(s.x)
      desired*=clamp(margin/edgeWidth)
      desired=Math.sign(desired)*min(abs(desired),sqrt(2*acceleration*max(0,margin-.035)))
    }
    // Reserve acceleration for the bend before applying lateral steering.
    tangent(s)
    const forward=s.speed*s.forward
    const bend=forward*s.tangentX-previousBend
    const along=forward-previousAlong
    const budget=sqrt(max(0,(totalAcceleration*dt)**2-along**2))
    const deltaV=clamp((desired-s.vx)*steerResponse,-acceleration*dt,acceleration*dt)
    s.vx+=clamp(deltaV,-budget-bend,budget-bend)
    s.x=clamp(s.x+s.vx*dt,-limit,limit)
    if (abs(s.x)===limit) s.vx=0
    const goal=s.vx*.015+clamp((slope(s.z+2)-slope(s.z-2))*.48,-.055,.055)
    const omega=14,f=1+2*dt*omega,inv=1/(f+dt*dt*omega*omega)
    s.roll=(f*s.roll+dt*s.rollV+dt*dt*omega*omega*goal)*inv
    s.rollV=(s.rollV+dt*omega*omega*(goal-s.roll))*inv
    const wasUp=s.jump>0
    s.jump=height(s.z)
    s.pitch=atan((height(s.z+1)-height(s.z-1))*.5)
    s.landed=wasUp&&s.jump===0?.23:max(0,s.landed-dt)
    // the body rides the road, not a clock (25 Dec 2026: it bobbed while standing still): one rise and fall every 8.5 m, the beat it had at 17.5 m/s, less of it under 5 m/s, none at a stand
    s.bob=sin(s.z*.743)*.011*min(1,abs(s.speed)/5)-.072*sin(s.landed/.23*Math.PI)
    return old
  }
  return {reset,step}
}

// Validate each model at load time. One index count per submission, including reused parts.
const limits={player:[5,8500],near:[2,1800],far:[1,250],showroom:[4,18500]}
export function checkVehicle(lod,indices) {
  if(!Object.hasOwn(limits,lod)||!indices.length)throw new TypeError('Unknown or empty vehicle')
  const [draws,triangles]=limits[lod]
  let total=0
  for(const n of indices){
    if(!Number.isSafeInteger(n)||n<3||n%3)throw new RangeError('Expected triangle indices')
    total+=n/3
  }
  if(indices.length>draws||total>triangles)throw new RangeError(lod+' vehicle exceeds budget')
  return {draws:indices.length,triangles:total}
}
