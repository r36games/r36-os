# Checked-against: update-vm-in.sh (the card as second drive of a small computer). 26 Dec 2026. Lays the script to be tried on the card copy, and on its games drive what the case needs
export PATH=/usr/sbin:/usr/bin:/sbin:/bin; t=/mnt/t; say() { echo "R36 $*"; }; mount -t devtmpfs d /dev 2>/dev/null; mount -t sysfs s /sys 2>/dev/null; mount -t tmpfs r /run; mkdir /mnt/r /mnt/g /mnt/b; . $t/grow-list.sh
mount /dev/vdb1 /mnt/b; mount /dev/vdb2 /mnt/r; mount -t vfat -o iocharset=utf8 /dev/vdb3 /mnt/g; G=/mnt/g
say "append: $(sed -n '/^LABEL a$/,/APPEND/s/^ *APPEND //p' /mnt/b/extlinux/extlinux.conf | sed -E 's/ (console|loglevel|systemd.show_status)=[^ ]*//g; s/ quiet//g')"
[ "$WHO" = old ] || { cp $t/firstboot.sh /mnt/r/usr/local/lib/r36/firstboot.sh; cp $t/r36-firstboot.service /mnt/r/etc/systemd/system/r36-firstboot.service; }
cat > /mnt/r/usr/local/lib/r36/try-init.sh <<'X'
#!/bin/sh
exec /sbin/init "$@"
X
chmod 755 /mnt/r/usr/local/lib/r36/try-init.sh; say "script: $(sha256sum < /mnt/r/usr/local/lib/r36/firstboot.sh | cut -c1-12)"
# our films and music on the image are big: two small ones stand for them, listed the same way
ls -A $G | tr '\n' ' '; for f in $G/Movies/* $G/Movies/.credits.json $G/Music/* $G/Music/.credits.json; do [ ! -f "$f" ] || rm -f "$f"; done; mkdir -p $G/Movies $G/Music
head -c 30000000 /dev/urandom > "$G/Movies/Our film.mp4"; echo x > $G/Movies/CREDITS.txt; echo '{}' > $G/Movies/.credits.json; head -c 5000000 /dev/urandom > "$G/Music/Our song.m4a"; printf 'Movies/Our film.mp4\nMusic/Our song.m4a\n' > $G/.r36media; : > $G/.r36games
win() { mkdir -p "$G/System Volume Information"; echo w > "$G/System Volume Information/WPSettings.dat"; }
own() { mkdir -p "$G/My Game/data" $G/Saves/main/my-game $G/.r36 "$G/Photos"; echo '<html>' > "$G/My Game/index.html"; head -c 90000000 /dev/urandom > "$G/My Game/data/big.bin"; for i in $(seq 150); do head -c 3000 /dev/urandom > "$G/My Game/data/p$i.bin"; done; echo '{"best":"7"}' > $G/Saves/main/my-game/localStorage.json; echo '{}' > $G/.r36/settings.json; head -c 40000 /dev/urandom > "$G/Photos/año 2026 ñ.jpg"; }
case $KIND in windows|two|cut-films|cut-new|cut-size|cut-back) win;; game|cut-copy|cut-table) win; own;; film) head -c 20000000 /dev/urandom > "$G/Movies/Mine.mp4";; used|trial) win; own; mkdir -p /mnt/r/var/lib/r36; touch /mnt/r/var/lib/r36/resized;; esac
# THE LAYOUT OF A CARD THAT IS IN USE OUT THERE (its own start report of 25 Dec and the first megabyte of its games drive, read on 21 Dec): 122,265,600 sectors, the games drive 107,028,480 of them up to the very end, its
# file system 107,028,432. inuse: that card. inusesmall: the same card and the same things, had its drive stayed at 1 GB
inuse() { mkdir -p $G/Movies $G/Music $G/Photos $G/Screenshots $G/Saves/main/{_home,blackline,duskwing}/ $G/.r36/reports; local n; for n in 'Ace Coast gameplay' 'APEX 1000 gameplay' 'Big Buck Bunny' 'BLACKLINE film' 'Convoy Command gameplay' 'Sintel' 'Tears of Steel' 'Welcome to R36 Games'; do head -c 9000000 /dev/urandom > "$G/Movies/$n.mp4"; done; for n in 'Apple Cider' 'Boss Battle Music' 'Old Fashion Frog Song'; do head -c 2000000 /dev/urandom > "$G/Music/$n.m4a"; done
  printf 'Movies/%s.mp4\n' 'Big Buck Bunny' Sintel > $G/.r36media; : > $G/.r36games; for n in _home blackline duskwing; do head -c 9000 /dev/urandom > $G/Saves/main/$n/localStorage.json; cp $G/Saves/main/$n/localStorage.json $G/Saves/main/$n/localStorage.json.prev; done; for n in 1 2 3; do head -c 60000 /dev/urandom > $G/.r36/reports/$n.txt; done; head -c 30000 /dev/urandom > "$G/Screenshots/2026-12-25 09.38.png"
  mkdir -p /mnt/r/var/lib/r36 /mnt/r/opt/r36/state; touch /mnt/r/var/lib/r36/resized; printf 'network={\n ssid="home"\n psk="a password"\n}\n' > /mnt/r/var/lib/r36/wpa.conf; echo '{"pin":"x"}' > /mnt/r/opt/r36/state/profiles.json; }
case $KIND in inuse) umount $G; echo ',+' | sfdisk -q --no-reread -N 3 /dev/vdb; partx -u /dev/vdb; mkfs.vfat -F 32 -n R36GAMES -i 52365303 /dev/vdb3 > /dev/null; mount -t vfat -o iocharset=utf8 /dev/vdb3 $G; win; inuse;; inusesmall|cj-*) win; inuse;; esac
sync; say "table: $(sfdisk -d /dev/vdb | sha256sum | cut -c1-16) $(sfdisk -d /dev/vdb | grep -oE 'vdb3 .*' | tr -d ' ')"; say "own: $(cat /mnt/r/var/lib/r36/wpa.conf /mnt/r/opt/r36/state/profiles.json 2>/dev/null | sha256sum | cut -c1-16)"; say "kept: $(kept $G)"; umount /mnt/g /mnt/r /mnt/b; sync; echo o > /proc/sysrq-trigger; sleep 5
