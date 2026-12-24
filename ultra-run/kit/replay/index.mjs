// Replay tape: a fixed-capacity ring of flat state samples for a fixed-step game. No renderer dependency.
// Ground events, props and actors must have flat, explicitly selected fields.
function fieldList(fields) {
  if (!Array.isArray(fields) || fields.some(k => typeof k !== 'string' ||
      !/^[A-Za-z_][A-Za-z_0-9]*$/.test(k) || ['__proto__','constructor','prototype'].includes(k)) ||
      new Set(fields).size !== fields.length) throw Error('bad field list')
  return [...fields]
}
function scalar(v,k) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)) return v
  throw Error('missing, nested or nonfinite field ' + k)
}
function copy(dst,src,keys) {
  for (const k of keys) dst[k] = scalar(src[k],k)
}
export class PoseTape {
  constructor({capacity, fields, groups={}, linear=[], angles=[]}) {
    if (!Number.isInteger(capacity) || capacity<2) throw RangeError('capacity')
    fieldList([...fields,...Object.keys(groups)])
    this.fields=fieldList(fields)
    this.groups=Object.entries(groups).map(([key,keys])=>[key,fieldList(keys)])
    this.linear=fieldList(linear)
    this.angles=fieldList(angles)
    for (const k of fieldList([...linear,...angles])) if (!fields.includes(k)) throw Error('unknown '+k)
    // One spare frame keeps the visible ring intact if a record fails validation.
    this.frames=Array.from({length:capacity+1},()=>{
      const f={}
      for (const [key] of this.groups) f[key]=[]
      return f
    })
    this.clear()
  }
  clear(){this.len=0; this.next=0}
  record(s) {
    const f=this.frames[this.next]
    copy(f,s,this.fields)
    for (const k of this.linear) if (!Number.isFinite(f[k])) throw Error(k)
    for (const k of this.angles) if (!Number.isFinite(f[k])) throw Error(k)
    for(const [key,fields] of this.groups) {
      const a=s[key], b=f[key]
      if(!Array.isArray(a)) throw Error('expected array '+key)
      for(let i=0;i<a.length;i++) copy(b[i]||(b[i]={}),a[i],fields)
      b.length=a.length
    }
    this.next=(this.next+1)%this.frames.length
    this.len=Math.min(this.len+1,this.frames.length-1)
  }
  // Read-only borrowed frame. Keep the live clock frozen while browsing it.
  at(i) {
    if (!this.len) return null
    if (!Number.isFinite(i)) throw RangeError('position')
    const n=Math.max(0,Math.min(this.len-1,Math.round(i)))
    return this.frames[(this.frames.length+this.next-this.len+n)%this.frames.length]
  }
  // Sample to a caller-owned scratch object. Groups step at the recorded tick.
  sample(pos,out={}) {
    if (!this.len) return null
    const t=Math.max(0,Math.min(this.len-1,pos)), i=Math.floor(t), u=t-i
    const a=this.at(i), b=this.at(i+1)
    Object.assign(out,a)
    for(const k of this.linear) out[k]=a[k]+(b[k]-a[k])*u
    for(const k of this.angles) {
      const d=b[k]-a[k]
      out[k]=a[k]+Math.atan2(Math.sin(d),Math.cos(d))*u
    }
    return out
  }
}

// Compact text form for sending a tape (a ghost) over the network: base64 of JSON {c, f, g, l, a, s} where s holds the
// samples oldest first as flat value lists. Over `max` characters (default 192 KB, the site's ghost cap) it keeps every
// other sample until it fits; a tape that cannot fit in two samples gives null.
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function b64(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0)
    s += B64[n >> 18 & 63] + B64[n >> 12 & 63] + (i + 1 < bytes.length ? B64[n >> 6 & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=')
  }
  return s
}
function unb64(s) {
  s = String(s).replace(/[^A-Za-z0-9+/]/g, '')
  const out = new Uint8Array(Math.floor(s.length * 3 / 4)); let o = 0
  for (let i = 0; i < s.length; i += 4) {
    const n = (B64.indexOf(s[i]) << 18) | (B64.indexOf(s[i + 1]) << 12) | ((B64.indexOf(s[i + 2]) & 63) << 6) | (B64.indexOf(s[i + 3]) & 63)
    out[o++] = n >> 16 & 255; if (i + 2 < s.length) out[o++] = n >> 8 & 255; if (i + 3 < s.length) out[o++] = n & 255
  }
  return out.subarray(0, o)
}
export const GHOST_MAX = 192 * 1024
export function serialiseTape(tape, max = GHOST_MAX) {
  const rows = []
  for (let i = 0; i < tape.len; i++) {
    const f = tape.at(i)
    rows.push([...tape.fields.map(k => f[k]), ...tape.groups.map(([key, ks]) => f[key].map(e => ks.map(k => e[k])))])
  }
  const head = {c: tape.frames.length - 1, f: tape.fields, g: Object.fromEntries(tape.groups), l: tape.linear, a: tape.angles}
  for (let s = rows; s.length >= 2 || (s === rows && s.length); s = s.filter((_, i) => i % 2 === 0)) {
    const out = b64(new TextEncoder().encode(JSON.stringify({...head, s})))
    if (out.length <= max) return out
    if (s.length < 2) break
  }
  return null
}
export function parseTape(text) {
  const j = JSON.parse(new TextDecoder().decode(unb64(text)))
  const t = new PoseTape({capacity: Math.max(2, j.c, j.s.length), fields: j.f, groups: j.g || {}, linear: j.l || [], angles: j.a || []})
  for (const r of j.s) {
    const o = {}; j.f.forEach((k, i) => { o[k] = r[i] })
    t.groups.forEach(([key, ks], gi) => { o[key] = (r[j.f.length + gi] || []).map(e => Object.fromEntries(ks.map((k, i) => [k, e[i]]))) })
    t.record(o)
  }
  return t
}
