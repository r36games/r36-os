#!/bin/bash
# Checked-against: overlay fat-check.sh, dosfstools 4.2, the kernel's own FAT driver, a tested R36S (25 Dec 2026: fat_free_clusters locked its games drive at every start).
# Real FAT images of the real sizes (BOOT 256 MB, games 51 GB, sparse), the power-cut damage written into them by hand, the kernel mounting them afterwards. Needs Linux, sudo, dosfstools, python3 and room for about 100 MB in /dev/shm.   bash test-fat-check.sh
set -u; export PATH=$PATH:/sbin:/usr/sbin; H=$(cd "$(dirname "$0")" && pwd); S=${FAT_CHECK:-$H/overlay/usr/local/lib/r36/fat-check.sh}; D=$(mktemp -d /dev/shm/fatc.XXXX); M=$D/m; mkdir $M; bad=0; B=$D/boot.img G=$D/games.img; OPT=uid=$(id -u),umask=0022,iocharset=utf8
is() { if eval "$2"; then echo "ok   $1"; else echo "BAD  $1"; bad=1; fi; }
go() { : > $D/say; T=$(date +%s%N); sudo env R36_FC_BOOTP=$B R36_FC_GAMESP=$G R36_FC_SAY=$D/say R36_FC_KEEP=$D/keep R36_FC_LOOK=$D/look R36_FC_LIMIT=${LIM:-60} R36_FC_FSCK="${CHK:-fsck.vfat}" bash $S start > /dev/null; C=$?; T=$((($(date +%s%N) - T) / 1000000)); sed 's/^/     /' $D/say; echo "     took $T ms"; }
up() { sudo mount -o loop,$OPT $1 $M; }; down() { sudo umount $M; }
truncate -s 256M $B; mkfs.vfat -F 32 -n BOOT $B > /dev/null; up $B; mkdir -p $M/extlinux; echo "DEFAULT b" > $M/extlinux/extlinux.conf; echo "DEFAULT a" > $M/extlinux/good.conf; echo "r36good=b" > $M/r36slot.txt; head -c 3000000 /dev/zero > $M/Image; mkdir $M/r36-reports; for i in 1 2 3; do head -c 30803 /dev/zero > $M/r36-reports/$i.txt; done; down
truncate -s 53514240K $G; mkfs.vfat -F 32 -n R36GAMES $G > /dev/null; up $G; mkdir -p $M/Saves/main/kite $M/Movies; echo '{"a":1}' > $M/Saves/main/kite/localStorage.json; for i in $(seq 1 9); do head -c 300000 /dev/urandom > $M/Movies/$i.bin; done; down; sudo mount -o loop,uid=$(id -u),utf8 $G $M; head -c 200000 /dev/urandom > "$M/Movies/Film 🎬.mp4"; down   # (a name as Windows writes it: with the console's own iocharset=utf8 the kernel cannot make it, only read it, as "Film ??.mp4")
cat > $D/hurt.py <<'P'
# hurt.py IMAGE mark | lost | chain NAME-IN-A-FOLDER...   the damage a power cut leaves: the mark, clusters nobody owns, a chain that stops too early
import struct,sys
f=open(sys.argv[1],'r+b'); b=f.read(512); bps,spc,res,nf=struct.unpack('<HBHB',b[11:17]); fsz=struct.unpack('<I',b[36:40])[0]; root=struct.unpack('<I',b[44:48])[0]; data=res+nf*fsz
def fat(c,v=None):
    o=res*bps+c*4
    if v is None: f.seek(o); return struct.unpack('<I',f.read(4))[0]&0xfffffff
    for k in range(nf): f.seek(o+k*fsz*bps); f.write(struct.pack('<I',v))
def ents(c):
    while c<0xffffff8:
        f.seek((data+(c-2)*spc)*bps); d=f.read(spc*bps)
        for i in range(0,len(d),32): yield d[i:i+32]
        c=fat(c)
def first(name,c): return next(struct.unpack('<H',e[20:22])[0]<<16|struct.unpack('<H',e[26:28])[0] for e in ents(c) if e[:11]==name.encode() and e[11]!=15)
w=sys.argv[2]
if w=='lost': c=200000 if fsz*bps//4>300000 else 30000; [fat(c+i,c+i+1 if i<3 else 0xfffffff) for i in range(4)]
if w=='chain':
    c=root
    for n in sys.argv[3:]: c=first(n,c)
    fat(fat(c),0)
f.seek(65); x=f.read(1)[0]; f.seek(65); f.write(bytes([x|1]))
P
hurt() { python3 $D/hurt.py "$@"; }; cp --sparse=always $B $D/b0; cp --sparse=always $G $D/g0; fresh() { cp --sparse=always $D/b0 $B; cp --sparse=always $D/g0 $G; }; three() { up $B; T3=$(cat $M/extlinux/extlinux.conf $M/extlinux/good.conf $M/r36slot.txt | tr '\n' ' '); down; }
same() { [ "$(sha256sum < <(tail -c +1 "$1" | head -c 60000000))" = "$(sha256sum < <(tail -c +1 "$2" | head -c 60000000))" ]; }   # (everything there is lies in the first 60 MB; comparing 51 GB of nothing would take minutes)
# (27 Dec 2026: the machine's own kernel log is read from where it stood, never emptied: it is not this test's)
locks() { N=$(sudo dmesg | wc -l); up $G; rm -f $M/Movies/7.bin; sync; { echo x > $M/Saves/main/kite/new; } 2>/dev/null; W=$?; J=$(cat $M/Saves/main/kite/localStorage.json); F=$(cat "$M/Movies/Film ??.mp4" 2>/dev/null | wc -c); L=$(sudo dmesg | tail -n +$((N + 1)) | grep -cE 'read-only|properly'); down; }
echo "== both closed"; go; is 'costs next to nothing, touches nothing' '[ $C = 0 ] && [ $T -lt 1500 ] && grep -q "were closed" $D/say && same $B $D/b0 && same $G $D/g0'
echo "== only the marks"; fresh; hurt $B mark; hurt $G mark; go; locks; three; is 'both mended, the kernel is content, saves work' '[ $(grep -c mended $D/say) = 2 ] && [ $W = 0 ] && [ $L = 0 ] && [ "$T3" = "DEFAULT b DEFAULT a r36good=b " ]'
echo "== as on one tested card: lost clusters and a chain that stops, no check"; fresh; hurt $G lost; hurt $G chain "MOVIES     " "7       BIN"; cp --sparse=always $G $D/g1; locks; is 'without the check the kernel locks the drive (that fault)' '[ $W != 0 ] && [ $L -ge 2 ]'
echo "== the same, checked"; cp --sparse=always $D/g1 $G; hurt $B lost; go; locks; three; is 'mended, saves work, nothing said by the kernel' '[ $W = 0 ] && [ $L = 0 ] && [ "$J" = "{\"a\":1}" ] && [ $F = 200000 ]'; is 'BOOT mended and its three files the same' 'grep -q "^BOOT.*mended" $D/say && [ "$T3" = "DEFAULT b DEFAULT a r36good=b " ]'; is 'the saves were copied first' 'sudo tar -tf $D/keep/saves.tar | grep -q kite/localStorage.json'
echo "== damage in a file of BOOT"; fresh; hurt $B chain "IMAGE      "; cp --sparse=always $B $D/b1; go; is 'left as it is, and said' 'same $B $D/b1 && grep -q "BOOT: damage in a file, left" $D/say'; three; is 'its three files can be read' '[ "$T3" = "DEFAULT b DEFAULT a r36good=b " ]'
echo "== damage in a start report on BOOT"; fresh; hurt $B chain "R36-RE~1   " "3       TXT"; cp --sparse=always $B $D/b1; rot() { up $B; { rm -f $M/r36-reports/3.txt; sync; echo x > $M/extlinux/extlinux.conf.new && mv $M/extlinux/extlinux.conf.new $M/x; } 2>/dev/null; W=$?; I=$(sha256sum < $M/Image); down; }
rot; is 'without the check BOOT locks itself (the fault)' '[ $W != 0 ]'; cp --sparse=always $D/b1 $B; go; three; rot; is 'mended: BOOT can be written, what starts the console is the same' '[ $W = 0 ] && grep -q "^BOOT.*mended" $D/say && [ "$T3" = "DEFAULT b DEFAULT a r36good=b " ] && [ "$I" = "$(head -c 3000000 /dev/zero | sha256sum)" ]'
echo "== a report and the kernel both"; fresh; hurt $B chain "R36-RE~1   " "3       TXT"; hurt $B chain "IMAGE      "; cp --sparse=always $B $D/b1; go; is 'left as it is, and said' 'same $B $D/b1 && grep -q "BOOT: damage in a file, left" $D/say'
echo "== a check that hangs"; fresh; hurt $B mark; hurt $G mark; cp --sparse=always $B $D/b1; cp --sparse=always $G $D/g1; printf '#!/bin/sh\nexec sleep 99\n' > $D/hang; LIM=16 CHK="sh $D/hang" go; is 'ends by itself inside its limit, nothing written' '[ $C = 0 ] && [ $T -lt 18000 ] && same $B $D/b1 && same $G $D/g1 && [ $(grep -c "used as it is" $D/say) = 2 ]'
echo "== a drive that is no FAT drive"; fresh; head -c 1000000 /dev/urandom | dd of=$G conv=notrunc status=none; go; is 'said, the start goes on' '[ $C = 0 ] && grep -qE "used as it is|closed" $D/say'
sudo rm -f $D/keep/saves.tar; rm -f $D/*.img $D/b0 $D/b1 $D/g0 $D/g1 $D/hurt.py $D/say $D/hang; sudo rmdir $D/keep $D/look 2>/dev/null; rmdir $M $D 2>/dev/null; [ $bad = 0 ] && echo "test-fat-check: PASS" || { echo "test-fat-check: FAIL"; exit 1; }
