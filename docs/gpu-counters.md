# GPU counters (0.3.8)

ultra-run can split every frame into the game's own code, the GPU's vertex/tiler work, its fragment work, memory traffic and
the hand-off to the screen (the runtime `ultra-run/ultra_gpucounters.mjs`). It reads the Mali-G31's counters through the
Panfrost driver's `PERFCNT_ENABLE` / `PERFCNT_DUMP` ioctls, and those answer only while the driver's `unstable_ioctls` parameter is on.

## How it is switched

- It is off at every boot. No kernel command line (`panfrost.unstable_ioctls=1`) and no `modprobe.d` option is shipped.
- `/usr/local/sbin/r36-gpu-counters on|off|status` (root only, mode 0700) writes `/sys/module/panfrost/parameters/unstable_ioctls`.
  The kernel makes that file root-only too (0600).
- ultra-run runs as root. It calls `on` only for a test run (`--counters`) or `?ultrastats`, opens the counters itself, and calls
  `off` when the run ends. A run that is killed leaves the switch on until the next measured run ends or the console restarts.
  Each switch is logged to the journal with the caller.

## What is exposed while it is on

- Any process that can open `/dev/dri/renderD128` can use the two counter ioctls. They give **whole-GPU** counts (cycles busy,
  triangles, memory beats), not only the caller's own work. That is a timing side channel on whatever else is drawing at the time.
  On the console the only GPU user during a game is the game itself, run by the runtime, so nothing else is exposed.
- Only one open file at a time holds the counters. The runtime takes them first, so another program gets `EBUSY` and can't read
  or reset them. If another program took them first, the runtime reports "another program holds the counters" and measures
  without the GPU columns.
- Holding the counters keeps the GPU powered (no runtime suspend) for the run. That is acceptable for a measured run, and is why
  the switch is never on for normal play.
- The kernel marks itself tainted (`TAINT_USER`) when the parameter is changed. That shows in crash reports from that boot and has no
  other effect.
- No other ioctl in kernel 6.12 checks this parameter, so turning it on opens nothing beyond the counters.

## Prior art

Mesa ships the same reader: `src/panfrost/perf` (`panfrost_quick` prints every counter) and the Perfetto producer
`src/panfrost/ds` (pps), which tells users to `modprobe panfrost unstable_ioctls=1`. We switch it per run instead of per boot.

## Kernel check, 18 Dec 2026 (gpu-counters.md section 7 actions, read from our build sources; no kernel changed)

Our card kernel is Linux 6.12.79 (`vermagic 6.12.79-r36s`), built by `build/r36s-image/build-boot.sh` from kernel.org plus the
AveyondFly/distribution_rocknix RK3326 series at the pinned `c371e7c` and our own `kernel-patches/linux` (0001 GPU energy model,
0002 panel start retry). Compared with ROCKNIX `projects/ROCKNIX/devices/RK3326/patches/linux` at 0ecdf31 (15 Dec 2026):

| What | ROCKNIX | Ours | Result |
|---|---|---|---|
| PX30/RK3326 DMC devfreq (DDR clock moves with load) | `036-px30-dmc-devfreq`, `037` | `026-px30-dmc-devfreq` + `027` (another port of the same driver); `000-rk3326-dts` adds `dfi@ff610000` and the `dmc` node with OPPs 194 to 528 MHz and up; config `ARM_RK3399_DMC_DEVFREQ=y`, `DEVFREQ_EVENT_ROCKCHIP_DFI=y`, `DEVFREQ_GOV_SIMPLE_ONDEMAND=y` | **present.** The DDR rate is not fixed, so the runtime now reads `/sys/class/devfreq/dmc/cur_freq` at each dump (the runtime `ddrPeakGBs`); 4.2 GB/s is only the fallback. |
| GPU clock governor | `PM_DEVFREQ` + simple_ondemand | the same | the GPU clock moves inside 250 ms, so `cur_freq` is now read at every dump (`gpuMHz`). |
| PX30S `pd_gpu` always on (rockchip-linux 41f9bdf3 + 480163a8: "keep pd_gpu always on for px30s") | `024-px30s-gpu-power-domain-workaround`, which needs `026-px30s-cpuinfo-soc-detection` (`soc_is_px30s()`) | **absent**: no `px30s` or `soc_is_px30s` anywhere in the AVF series or our patches | **missing.** A PX30S board (newer R36S revisions) can fault when the GPU domain powers down. Counter runs hide it (holding the counters keeps the GPU powered). |

What the PX30S fix would take: port ROCKNIX 026 (the SoC detection helper) and the always-on part of 024 into
`build/r36s-image/kernel-patches/linux` with credit in `kernel-patches/CREDITS`, published with our GPL sources. ROCKNIX's 024 is
rebased for 7.1.2 and its clock-ownership parts are written against mali_kbase; we run panfrost, so only the "never power off pd_gpu
on PX30S" part carries over as is, and it must be proven on a PX30S unit (suspend and resume, a game start and stop) before it ships.
Not done in 0.3.8: a kernel change goes through a kernel build and the published sources, not a runtime release.

## Kernel check, 18 Dec 2026 (gpu-counters.md section 7 actions, read from our build sources; no kernel changed)

Our card kernel is Linux 6.12.79 (`vermagic 6.12.79-r36s`), built by `build/r36s-image/build-boot.sh` from kernel.org plus the
AveyondFly/distribution_rocknix RK3326 series at the pinned `c371e7c` and our own `kernel-patches/linux` (0001 GPU energy model,
0002 panel start retry). Compared with ROCKNIX `projects/ROCKNIX/devices/RK3326/patches/linux` at 0ecdf31 (15 Dec 2026):

| What | ROCKNIX | Ours | Result |
|---|---|---|---|
| PX30/RK3326 DMC devfreq (DDR clock moves with load) | `036-px30-dmc-devfreq`, `037` | `026-px30-dmc-devfreq` + `027` (another port of the same driver); `000-rk3326-dts` adds `dfi@ff610000` and the `dmc` node with OPPs 194 to 528 MHz and up; config `ARM_RK3399_DMC_DEVFREQ=y`, `DEVFREQ_EVENT_ROCKCHIP_DFI=y`, `DEVFREQ_GOV_SIMPLE_ONDEMAND=y` | **present.** The DDR rate is not fixed, so the runtime now reads `/sys/class/devfreq/dmc/cur_freq` at each dump (the runtime `ddrPeakGBs`); 4.2 GB/s is only the fallback. |
| GPU clock governor | `PM_DEVFREQ` + simple_ondemand | the same | the GPU clock moves inside 250 ms, so `cur_freq` is now read at every dump (`gpuMHz`). |
| PX30S `pd_gpu` always on (rockchip-linux 41f9bdf3 + 480163a8: "keep pd_gpu always on for px30s") | `024-px30s-gpu-power-domain-workaround`, which needs `026-px30s-cpuinfo-soc-detection` (`soc_is_px30s()`) | **absent**: no `px30s` or `soc_is_px30s` anywhere in the AVF series or our patches | **missing.** A PX30S board (newer R36S revisions) can fault when the GPU domain powers down. Counter runs hide it (holding the counters keeps the GPU powered). |

What the PX30S fix would take: port ROCKNIX 026 (the SoC detection helper) and the always-on part of 024 into
`build/r36s-image/kernel-patches/linux` with credit in `kernel-patches/CREDITS`, published with our GPL sources. ROCKNIX's 024 is
rebased for 7.1.2 and its clock-ownership parts are written against mali_kbase; we run panfrost, so only the "never power off pd_gpu
on PX30S" part carries over as is, and it must be proven on a PX30S unit (suspend and resume, a game start and stop) before it ships.
Not done in 0.3.8: a kernel change goes through a kernel build and the published sources, not a runtime release.
