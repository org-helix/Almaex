#!/usr/bin/env bash
# Builds dist/almaex-linux.deb (Debian, Ubuntu, Mint…) and dist/almaex-linux.rpm (Fedora,
# openSUSE, RHEL…) from the files of the AppImage: run build-appimage.sh first, from the
# repository root. Needs dpkg-deb and dpkg-shlibdeps (dpkg-dev), and rpmbuild (rpm).
#
# Both install /usr/bin/helix-study, its menu entry and its icon; the package is "almaex".
# The app loads its window libraries at run time (Wayland or X11, EGL, xkbcommon), which the
# package tools can't see in the binary: they are listed here by hand.
set -euo pipefail

version=$(sed -n 's/^version = "\(.*\)"$/\1/p' Cargo.toml | head -n 1)
usr=dist/AppDir/usr
[ -x "$usr/bin/helix-study" ] || { echo "Run packaging/linux/build-appimage.sh first" >&2; exit 1; }
summary="Notes, planning and study systems, on your own server"

# ── .deb ──────────────────────────────────────────────────────────────────
deb=dist/deb
rm -rf "$deb" dist/almaex-linux.deb
mkdir -p "$deb/DEBIAN"
cp -r "$usr" "$deb/usr"
chmod -R u=rwX,go=rX "$deb"
mkdir -p "$deb/usr/share/doc/almaex"
cp ../../LICENSE "$deb/usr/share/doc/almaex/copyright"
# What the binary links against (libc, libgcc), as Debian package names.
mkdir -p dist/shlibs/debian && touch dist/shlibs/debian/control
linked=$(cd dist/shlibs && dpkg-shlibdeps -O "../../$deb/usr/bin/helix-study" 2>/dev/null \
  | sed 's/^shlibs:Depends=//')
loaded="libdbus-1-3, libegl1, libfontconfig1, libxkbcommon0, libxkbcommon-x11-0, libwayland-client0, libwayland-egl1, libx11-6, libx11-xcb1, libxcursor1, libxi6"
cat > "$deb/DEBIAN/control" <<EOF
Package: almaex
Version: $version
Architecture: amd64
Maintainer: Helix contributors <https://github.com/org-helix/Almaex/issues>
Installed-Size: $(du -sk "$deb/usr" | cut -f1)
Depends: $linked, $loaded
Section: education
Priority: optional
Homepage: https://github.com/org-helix/Almaex
Description: $summary
 Almaex keeps your notes (Markdown, drawings), your planning (blocks,
 tasks, goals, calendars) and your study systems on a server of your own.
EOF
dpkg-deb --root-owner-group --build "$deb" dist/almaex-linux.deb

# ── .rpm ──────────────────────────────────────────────────────────────────
rpm=$PWD/dist/rpm
rm -rf "$rpm" dist/almaex-linux.rpm
mkdir -p "$rpm"/{SPECS,BUILD,RPMS}
cat > "$rpm/SPECS/almaex.spec" <<EOF
Name: almaex
Version: $version
Release: 1
Summary: $summary
License: GPL-3.0-only
URL: https://github.com/org-helix/Almaex
# By shared library name, so the same package installs on Fedora and openSUSE alike.
Requires: libdbus-1.so.3()(64bit), libEGL.so.1()(64bit), libfontconfig.so.1()(64bit)
Requires: libxkbcommon.so.0()(64bit), libxkbcommon-x11.so.0()(64bit)
Requires: libwayland-client.so.0()(64bit), libwayland-egl.so.1()(64bit)
Requires: libX11.so.6()(64bit), libX11-xcb.so.1()(64bit), libXcursor.so.1()(64bit), libXi.so.6()(64bit)

%description
Almaex keeps your notes (Markdown, drawings), your planning (blocks, tasks, goals,
calendars) and your study systems on a server of your own.

%install
mkdir -p %{buildroot}
cp -r $PWD/$usr %{buildroot}/usr

%files
/usr/bin/helix-study
/usr/share/applications/helix-study.desktop
/usr/share/icons/hicolor/256x256/apps/helix-study.png
/usr/share/licenses/helix-study
EOF
rpmbuild -bb --target x86_64 --define "_topdir $rpm" --define "debug_package %{nil}" \
  "$rpm/SPECS/almaex.spec"
cp "$rpm"/RPMS/x86_64/almaex-*.rpm dist/almaex-linux.rpm

echo "dist/almaex-linux.deb"
echo "dist/almaex-linux.rpm"
