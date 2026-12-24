#!/bin/bash
# ultra-mesa for the R36 Games OS cards (Debian 13 trixie arm64, RK3326 Mali-G31: R36 Ultra and R36S): Mesa 26.0.4 with gallium
# panfrost only (kmsro, which drives the rockchip display through Panfrost, is built in with it), our patch set, installed under
# /usr/lib/ultra-mesa so Debian's own Mesa stays untouched; home.sh / ultra-gl.env select it at run time. glvnd on, as Debian:
# the card's libglvnd loads our libEGL_mesa through share/glvnd/egl_vendor.d/50_mesa.json. No window-system platform (the
# menu and games run SDL kmsdrm: gbm + EGL on the DRM device), so nothing links libwayland or X.
# Built in a clean debian:trixie container, cross-compiled against Debian 13's own arm64 packages only: on 16 Dec a build on the
# Pi (Raspberry Pi backports: wayland 1.24, libdrm 2.4.134) needed wl_fixes_interface, which the card's wayland 1.23 lacks, and
# libEGL_mesa failed to load on the Ultra. The link check at the end refuses any library with a symbol trixie cannot resolve.
# Two passes, as the Arch-era ultra_mesa_build.sh: the shader tools (mesa_clc, vtn_bindgen2, panfrost_compile, need LLVM) for the
# build machine, then the driver for arm64 without LLVM, so the card never needs libLLVM.
# Public cards: the tree is built at /usr/src/mesa inside the container, asserts off, every library stripped, strings-checked.
# Usage: [VARIANT=zenith021] build/ultra-mesa-deb13.sh <workdir> <patch>...  ->  <workdir>/ultra-mesa-26.0.4-<VARIANT>-deb13-arm64.tar.zst (+ .sha256)
# Then: ULTRA_MESA=<that tarball> build/patch-image.sh ...  (lays it into /usr/lib/ultra-mesa)
set -euo pipefail
V=26.0.4
SHA=6d91541e086f29bb003602d2c81070f2be4c0693a90b181ca91e46fa3953fe78   # docs.mesa3d.org/relnotes/26.0.4.html
PREFIX=/usr/lib/ultra-mesa
say(){ echo "== $(date +%H:%M:%S) $*"; }

if [ "${ULTRA_MESA_IN:-}" != 1 ]; then
  W=$(realpath -m "$1"); shift; mkdir -p "$W/patches" "$W/src"
  i=0; for p in "$@"; do i=$((i+1)); cp "$p" "$W/patches/$(printf %02d $i)-$(basename "$p")"; done
  [ -f "$W/mesa-$V.tar.xz" ] || curl -fsSL -o "$W/mesa-$V.tar.xz" https://archive.mesa3d.org/mesa-$V.tar.xz
  exec docker run --rm -e ULTRA_MESA_IN=1 -e VARIANT="${VARIANT:-}" -e HUID=$(id -u) -e HGID=$(id -g) \
    -v "$W":/w -v "$W/src":/usr/src/mesa -v "$(realpath "$0")":/build.sh:ro debian:trixie bash /build.sh
fi

say "packages (Debian 13 only)"
dpkg --add-architecture arm64
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
  build-essential crossbuild-essential-arm64 meson ninja-build pkg-config python3-mako python3-yaml python3-packaging python3-ply \
  bison flex glslang-tools llvm-19-dev libclang-19-dev libclang-cpp19-dev clang-19 libclc-19-dev libclc-19 libllvmspirvlib-19-dev \
  spirv-tools libdrm-dev libexpat1-dev zlib1g-dev libzstd-dev libelf-dev \
  libdrm-dev:arm64 libexpat1-dev:arm64 zlib1g-dev:arm64 libzstd-dev:arm64 libglvnd-dev:arm64 \
  zstd xz-utils patch file binutils-aarch64-linux-gnu >/dev/null
grep -rqs raspberrypi /etc/apt && { echo "not a pure Debian 13 package set"; exit 1; }

cd /usr/src/mesa
echo "$SHA  /w/mesa-$V.tar.xz" | sha256sum -c -
if [ ! -f .patched ]; then
  tar xf /w/mesa-$V.tar.xz --strip-components=1
  for p in /w/patches/*.patch; do [ -e "$p" ] || continue; say "patch $(basename "$p")"; patch -p1 --no-backup-if-mismatch < "$p"; done
  touch .patched
fi

say "shader tools (build machine)"
[ -f build-host/build.ninja ] || meson setup build-host . -Dbuildtype=release \
  -Dgallium-drivers=panfrost -Dvulkan-drivers= -Dplatforms= -Dglx=disabled -Degl=disabled -Dgbm=disabled \
  -Dgles1=disabled -Dgles2=disabled -Dllvm=enabled -Dshared-llvm=enabled -Dbuild-tests=false \
  -Dmesa-clc=enabled -Dinstall-mesa-clc=true -Dprecomp-compiler=enabled -Dinstall-precomp-compiler=true
ninja -C build-host src/compiler/clc/mesa_clc src/compiler/spirv/vtn_bindgen2 src/panfrost/clc/panfrost_compile
mkdir -p tools; cp build-host/src/compiler/clc/mesa_clc build-host/src/compiler/spirv/vtn_bindgen2 build-host/src/panfrost/clc/panfrost_compile tools/
export PATH="/usr/src/mesa/tools:$PATH"

say "driver (arm64)"
# pkg-config that answers for Debian's arm64 packages only
printf '#!/bin/sh\nexport PKG_CONFIG_LIBDIR=/usr/lib/aarch64-linux-gnu/pkgconfig:/usr/share/pkgconfig\nexec pkg-config "$@"\n' > /usr/local/bin/arm64-pkg-config
chmod +x /usr/local/bin/arm64-pkg-config
cat > cross.ini <<X
[binaries]
c = 'aarch64-linux-gnu-gcc'
cpp = 'aarch64-linux-gnu-g++'
ar = 'aarch64-linux-gnu-ar'
strip = 'aarch64-linux-gnu-strip'
pkg-config = '/usr/local/bin/arm64-pkg-config'
[host_machine]
system = 'linux'
cpu_family = 'aarch64'
cpu = 'cortex-a35'
endian = 'little'
[built-in options]
c_args = ['-mcpu=cortex-a35']
cpp_args = ['-mcpu=cortex-a35']
X
[ -f build-target/build.ninja ] || meson setup build-target . --cross-file cross.ini --prefix=$PREFIX --libdir=lib \
  -Dbuildtype=release -Db_ndebug=true -Db_lto=false \
  -Dgallium-drivers=panfrost -Dvulkan-drivers= -Dplatforms= -Dglx=disabled -Dglvnd=enabled \
  -Degl=enabled -Dgbm=enabled -Dgles1=disabled -Dgles2=enabled -Dopengl=true -Dllvm=disabled \
  -Dgallium-va=disabled -Dgallium-extra-hud=false -Dshader-cache=enabled -Dlmsensors=disabled -Dlibunwind=disabled \
  -Dvalgrind=disabled -Dbuild-tests=false -Dmesa-clc=system -Dprecomp-compiler=system
ninja -C build-target

say "pack"
D=/w/dest; [ ! -e "$D" ] || mv "$D" "$D.old.$(date +%s)"
DESTDIR=$D ninja -C build-target install > /w/install.log
find "$D" -type f -name '*.so*' -exec aarch64-linux-gnu-strip --strip-unneeded {} +

say "link check against Debian 13 arm64 (every symbol of every library must resolve)"
L=$D$PREFIX/lib
printf 'int main(void){return 0;}\n' > /tmp/m.c
for f in $L/libEGL_mesa.so.0 $L/libgbm.so.1 $L/gbm/dri_gbm.so $L/libgallium-$V.so; do
  aarch64-linux-gnu-gcc /tmp/m.c -o /tmp/m -L$L -Wl,-rpath-link,$L -Wl,--no-as-needed "$f" -lGLdispatch -Wl,--no-allow-shlib-undefined \
    || { echo "LINK CHECK FAILED: $f"; exit 1; }
  echo "ok $(basename $f): $(aarch64-linux-gnu-readelf -d $f | sed -n 's/.*NEEDED.*\[\(.*\)\]/\1/p' | tr '\n' ' ')"
done
aarch64-linux-gnu-readelf -d $L/*.so* $L/gbm/*.so | grep -E "NEEDED.*(wayland|X11|xcb|LLVM)" && { echo "unwanted library linked"; exit 1; } || true

LEAK=$(find "$D" -type f -exec strings -a {} + | grep -E "/home/|/Users/" | sort -u || true)
[ -z "$LEAK" ] || { echo "public-card check FAILED:"; echo "$LEAK" | head -20; exit 1; }
echo "public-card check: strings -a over every file, no home folder"
cd /w; OUT=ultra-mesa-$V${VARIANT:+-$VARIANT}-deb13-arm64.tar.zst
tar -C "$D" --owner=0 --group=0 --numeric-owner --sort=name -cf - "${PREFIX#/}" | zstd -19 -T0 -q -f -o "$OUT"
sha256sum "$OUT" > "$OUT.sha256"
chown -R "$HUID:$HGID" /w /usr/src/mesa
ls -la "$OUT"; cat "$OUT.sha256"; tar --zstd -tvf "$OUT" | grep -E '\.so|json'
say DONE
