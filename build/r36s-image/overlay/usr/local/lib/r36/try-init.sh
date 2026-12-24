#!/bin/sh
# Checked-against: slot.sh (write and card open a trial with DEFAULT try; good.conf names the side known to start), assemble.sh (a clone's own bootloader reads extlinux.conf by itself and runs no script of ours),
# patch-image.sh (no initrd: the kernel starts this as the first program, root already mounted rw, panic=10). 24 Dec 2026.
# THE FIRST THING A NEW SYSTEM DOES ON ITS TRIAL START, before systemd: BOOT's DEFAULT goes back to the side known to start. Whatever happens after this, the next power-on is the old system, on any bootloader.
# (Before, setup.sh did it a few seconds into the start; a system that died earlier than that was started again and again on a console that ignores our boot script.) slot.sh good makes the new side the DEFAULT.
# --check: run by the side that writes it, to know the shell and the tools here do run.
PATH=/usr/sbin:/usr/bin:/sbin:/bin; export PATH; B=/boot/firmware
if [ "${1:-}" = --check ]; then for x in mount umount cp mv sync sed; do command -v $x > /dev/null || exit 1; done; [ -x /sbin/init ] && echo ok; exit; fi
back() {
  [ -d /proc/self ] || mount -t proc proc /proc
  [ -d /sys/class/block ] || mount -t sysfs sysfs /sys
  [ -e /dev/null ] || mount -t devtmpfs devtmpfs /dev
  id=$(sed -n 's/.*root=PARTUUID=\([0-9a-fA-F]*\)-0[24].*/\1/p' /proc/cmdline); n=0
  while [ $n -lt 20 ]; do mount -t vfat PARTUUID=${id:-52365301}-01 $B && break; n=$((n + 1)); sleep 0.25; done
  [ -s $B/extlinux/good.conf ] || return
  cp $B/extlinux/good.conf $B/extlinux/extlinux.conf.new && sync && mv -f $B/extlinux/extlinux.conf.new $B/extlinux/extlinux.conf && sync
  echo "r36 slot: trial start: the next start is $(sed -n 's/^DEFAULT //p' $B/extlinux/extlinux.conf) unless the menu draws"; umount $B; }
back > /run/r36-try-init.txt 2>&1; [ -c /dev/kmsg ] && cat /run/r36-try-init.txt > /dev/kmsg
exec /sbin/init "$@"
