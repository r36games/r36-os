// Checked-against: compat/ULTRA-UNLOCKS.md and ULTRA-HARDWARE.md (12 Dec 2026: what the board switches on, read over ssh; neither read the chip's own grade, its memory
// priorities, nor where the engine's code sits in memory), ultra_engine.mjs (WHEN fast code is made, not how), ultra_rumble.mjs (the python3 helper pattern). 23 Dec 2026.
// THE CHIP'S OWN FACTS AND THREE TRIALS, for a measured run only: ?chip=read,order,pages. With no ?chip nothing here is ever loaded.
//   read   one line in the log: the maker's grade of this very chip (below), the voltages in use, and who comes first at the memory
//   order  the engine puts its fast code in an order that suits a processor that cannot reorder (V8's --turbo-instruction-scheduling, off by default). Must be set before a game's code is made fast
//   pages  the engine's busiest code is moved into 2 MB pages, so the processor looks up where its code is far less often (MADV_COLLAPSE, Linux 6.1; our kernel has READ_ONLY_THP_FOR_FS)
// THE GRADE. No two chips are the same: a good one runs at a speed on less voltage than a poor one, and heat goes with the square of the voltage. Rockchip's own system times a ring of gates on the chip
// (PVTM) at 1.0 V, corrects it to 40 C, and picks one of four voltage tables. Mainline Linux has no driver for it, so ours gives every chip the poorest one's voltage. The method and the numbers are the
// public ones: rockchip_pvtm.c (px30: control at 0x80, answer at 0x88), rockchip_opp_select.c, and the maker's board file in our backup of the stock system.
// It never sets a voltage. The clock is lowered for under a second to see the ring at two voltages the board already uses, and always put back.
import {spawn} from 'node:child_process'; import v8 from 'node:v8';

export const GRADES = [[50000, 0], [54000, 1], [60000, 2], [Infinity, 3]];
// the maker's millivolts for each grade, 0 (poorest) to 3 (best), by MHz
export const VOLTS = {cpu: {816: [1050, 1000, 1000, 950], 1008: [1175, 1125, 1125, 1050], 1200: [1300, 1275, 1250, 1200], 1248: [1350, 1300, 1275, 1225], 1296: [1350, 1350, 1300, 1250]},
  gpu: {400: [1050, 1025, 975, 950], 480: [1125, 1100, 1050, 1000], 520: [1175, 1150, 1100, 1050]}};
// points: [{mv, ring, c}] with the ring as the chip counted it. The two voltages nearest 1.0 V give a straight line; then the maker's correction, 56 a degree from 40 C
export function grade(points) {
  const P = points.filter(p => p.ring > 0 && p.mv > 0).map(p => ({mv: p.mv, v: p.ring - (p.c - 40) * 56})).sort((a, b) => a.mv - b.mv);
  const lo = P.filter(p => p.mv <= 1000).at(-1), hi = P.find(p => p.mv >= 1000); if (!lo || !hi) return null;
  const ring = Math.round(lo.mv === hi.mv ? lo.v : lo.v + (hi.v - lo.v) * (1000 - lo.mv) / (hi.mv - lo.mv)), g = GRADES.find(([top]) => ring <= top)[1];
  const near = Math.min(...GRADES.slice(0, 3).map(([t]) => Math.abs(ring - t)));
  return {ring, grade: g, sure: near > 1000, powerAt1008: +((VOLTS.cpu[1008][g] / VOLTS.cpu[1008][0]) ** 2).toFixed(3)};
}
export const HELPER = String.raw`
import ctypes,glob,json,mmap,os,struct,sys,time
pid=int(sys.argv[1]);want=sys.argv[2].split(',');o={}
def rd(p,d=None):
  try:
    with open(p) as f:return f.read().strip()
  except OSError:return d
def wr(p,v):
  with open(p,'w') as f:f.write(str(v))
class Regs:   # whole 32 bit reads and writes only: the chip's registers take nothing smaller
  def __init__(s,base):
    s.f=os.open('/dev/mem',os.O_RDWR|os.O_SYNC);s.m=mmap.mmap(s.f,4096,mmap.MAP_SHARED,mmap.PROT_READ|mmap.PROT_WRITE,offset=base);s.w=(ctypes.c_uint32*1024).from_buffer(s.m)
  def __getitem__(s,o):return s.w[o>>2]
  def __setitem__(s,o,v):s.w[o>>2]=v
CP='/sys/devices/system/cpu/cpufreq/policy0/'
def temp():return int(rd('/sys/class/thermal/thermal_zone0/temp','0'))/1000
def mv(name):
  for d in glob.glob('/sys/class/regulator/*'):
    if rd(d+'/name')==name:return int(rd(d+'/microvolts','0'))//1000
  return 0
def ring(grf,cru):   # rockchip_pvtm_get_value: 1,000 us of the 24 MHz clock, ten times, the middle of them
  a=[]
  gate=cru[0x244]>>4&1
  if gate:cru[0x244]=1<<20
  try:
    for i in range(10):
      grf[0x80]=1<<16;grf[0x80]=1<<17|1<<1;grf[0x80]=3<<18;grf[0x84]=24000;grf[0x80]=1<<16|1;t=time.time()
      while not grf[0x88]&1 and time.time()-t<.05:time.sleep(.0002)
      if grf[0x88]&1:a.append(grf[0x8c])
  finally:
    grf[0x80]=1<<16;grf[0x80]=1<<17
    if gate:cru[0x244]=1<<20|1<<4
  a.sort();return (a[len(a)//2],a[-1]-a[0]) if a else (0,0)
def read():
  model=rd('/proc/device-tree/compatible','');o['volts']={n:mv(n) for n in ('vdd_arm','vdd_logic')};o['cpu']=rd(CP+'scaling_cur_freq');o['c']=temp()
  if 'rk3326' not in model and 'px30' not in model:o['why']='not this chip';return
  for f in glob.glob('/sys/bus/nvmem/devices/rockchip-otp*/nvmem'):
    with open(f,'rb') as h:b=h.read(0x40)
    o['fuse']={'leakage':b[0x17],'performance':b[0x1e]>>4&7}   # never the bytes before them: they are this chip's serial number
  grf=Regs(0xff148000);cru=Regs(0xff2b0000);top=rd(CP+'scaling_max_freq');low=rd(CP+'scaling_min_freq');o['points']=[]
  try:
    wr(CP+'scaling_min_freq',408000)
    for k in (408000,816000):
      wr(CP+'scaling_max_freq',k);time.sleep(.06);v=mv('vdd_arm');r,s=ring(grf,cru);o['points'].append({'khz':int(rd(CP+'scaling_cur_freq','0')),'mv':v,'ring':r,'spread':s,'c':temp()})
  finally:wr(CP+'scaling_max_freq',top);wr(CP+'scaling_min_freq',low)
  o['after']={'max':rd(CP+'scaling_max_freq')==top,'min':rd(CP+'scaling_min_freq')==low}
  G='/sys/bus/platform/devices/ff400000.gpu/power/';was=rd(G+'control')   # a sleeping part of the chip must not be read: held awake, looked at, let go
  try:
    wr(G+'control','on');time.sleep(.02);q=Regs(0xff550000);o['first']={'screen':[hex(q[0x100+i]) for i in (8,12,16,20)],'screen2':[hex(q[0x180+i]) for i in (8,12,16,20)]}
    if rd(G+'runtime_status')=='active':g=Regs(0xff520000);o['first']['graphics']=[hex(g[i]) for i in (8,12,16,20)]
  finally:wr(G+'control',was)
def pages():
  libc=ctypes.CDLL(None,use_errno=True);B=1<<21;exe=os.path.realpath('/proc/%d/exe'%pid);S=os.sysconf('SC_PAGE_SIZE');todo=[]
  def sm():
    r=dict((l.split(':')[0],int(l.split()[1])) for l in rd('/proc/%d/smaps_rollup'%pid).split('\n')[1:]);return {k:r.get(k,0) for k in ('Rss','AnonHugePages','FilePmdMapped')}
  pm=open('/proc/%d/pagemap'%pid,'rb',0);o['before']=sm()
  for l in rd('/proc/%d/maps'%pid).split('\n'):
    p=l.split(None,5);a,b=(int(x,16) for x in p[0].split('-'));name=p[5] if len(p)>5 else ''
    if 'x' not in p[1] or name not in (exe,''):continue
    for s in range((a+B-1)&-B,(b&-B),B):
      pm.seek(s//S*8);d=pm.read(B//S*8);n=sum(x>>63 for x in struct.unpack('<%dQ'%(len(d)//8),d))
      if n*2>=B//S:todo.append((n,s,name!=''))
  todo.sort(reverse=True);todo=todo[:int(sys.argv[3])];fd=libc.syscall(434,pid,0);done=0;why={};t=time.time()
  class V(ctypes.Structure):_fields_=[('b',ctypes.c_void_p),('n',ctypes.c_size_t)]
  for n,s,_ in todo:
    v=V(s,B);r=libc.syscall(440,fd,ctypes.byref(v),ctypes.c_size_t(1),25,0)
    if r==B:done+=1
    else:e=os.strerror(ctypes.get_errno());why[e]=why.get(e,0)+1
  o['pages']={'found':len(todo),'moved':done,'engine':sum(x[2] for x in todo),'ms':round((time.time()-t)*1000),'why':why};o['later']=sm()
for k,f in (('read',read),('pages',pages)):
  if k in want:
    try:f()
    except Exception as e:o[k+'_failed']=repr(e)[:200]
print(json.dumps(o))
`;
export function startChip(want, {log, pid = process.pid, most = 16, run = spawn} = {}) {
  const W = String(want).split(',').filter(k => ['read', 'order', 'pages'].includes(k));
  if (W.includes('order')) { v8.setFlagsFromString('--turbo-instruction-scheduling'); log('chip order: on'); }
  const ask = W.filter(k => k !== 'order'); if (!ask.length) return () => {};
  // called once play has begun, when the engine's busy code is in memory and the graphics chip is awake
  return () => new Promise(done => { const p = run('python3', ['-c', HELPER, String(pid), ask.join(','), String(most)], {stdio: ['ignore', 'pipe', 'pipe']}); let s = '', e = ''; p.stdout.on('data', d => { s += d; }); p.stderr.on('data', d => { e += d; });
    p.on('error', x => { log('chip', 'no helper', x.message); done(null); });
    p.on('close', () => { let j = null; try { j = JSON.parse(s); if (j.points) j.grade = grade(j.points); log('chip', JSON.stringify(j)); } catch { log('chip', 'no answer', e.slice(-300)); } done(j); }); });
}
