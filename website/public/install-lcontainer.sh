#!/bin/sh
# Official Lube Container (lcontainer) Installer (https://github.com/lubelang/lube-container)
# Usage: curl -fsSL https://lubecode.org/install-lcontainer.sh | sh
set -eu

VERSION="${LCONTAINER_VERSION:-v0.1.0}"
VER_NUM="${VERSION#v}"
LUBE_INSTALLER="https://lubelang.org/install.sh"
REPO="${LCONTAINER_REPO:-https://github.com/lubelang/lube-container}"
PREFIX="${LCONTAINER_INSTALL_DIR:-$HOME/.lcontainer-app}"

printf "\033[1;36m==> Installing Lube Container (lcontainer %s)\033[0m\n" "$VERSION"

OS="$(uname -s 2>/dev/null || echo unknown)"
ARCH="$(uname -m 2>/dev/null || echo unknown)"

mkdir -p "$PREFIX/bin"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT INT TERM

PLAT=""
if [ "$OS" = "Darwin" ] && [ "$ARCH" = "arm64" ]; then PLAT="macos-arm64"; fi
if [ "$OS" = "Darwin" ] && [ "$ARCH" = "x86_64" ]; then PLAT="macos-x86_64"; fi
if [ "$OS" = "Linux" ] && { [ "$ARCH" = "x86_64" ] || [ "$ARCH" = "amd64" ]; }; then PLAT="linux-x86_64"; fi
if [ "$OS" = "Linux" ] && { [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; }; then PLAT="linux-arm64"; fi

if [ -n "$PLAT" ]; then
  TARBALL_URL="$REPO/releases/download/$VERSION/lcontainer-$VER_NUM-$PLAT.tar.gz"
  printf "  -> Downloading prebuilt %s release (%s) ...\n" "$PLAT" "$TARBALL_URL"
  if curl -fsSL "$TARBALL_URL" -o "$TMP/lcontainer.tar.gz" 2>/dev/null; then
    rm -rf "$PREFIX/app"
    mkdir -p "$PREFIX/app"
    tar -xzf "$TMP/lcontainer.tar.gz" -C "$PREFIX/app" --strip-components=1
    chmod +x "$PREFIX/app/lcontainer"
    if [ "$OS" = "Darwin" ] && [ -f "$PREFIX/app/resources/entitlements.plist" ] && command -v codesign >/dev/null 2>&1; then
      codesign --force --sign - "$PREFIX/app/plugins/"*.dylib 2>/dev/null || true
      codesign --force --sign - --entitlements "$PREFIX/app/resources/entitlements.plist" "$PREFIX/app/lcontainer" 2>/dev/null || true
    fi
    cat > "$PREFIX/bin/lcontainer" <<EOF
#!/bin/sh
export LCONTAINER_BUNDLE_APP="$PREFIX/app"
export LUBE_PLUGINS="$PREFIX/app/plugins"
exec "$PREFIX/app/lcontainer" "\$@"
EOF
    chmod +x "$PREFIX/bin/lcontainer"
    printf "\033[1;32m==> Installed Lube Container %s -> %s/bin/lcontainer\033[0m\n" "$VERSION" "$PREFIX"
    case ":$PATH:" in
      *":$PREFIX/bin:"*) ;;
      *)
        printf "\nAdd lcontainer to your PATH:\n"
        printf "  \033[1mexport PATH=\"%s/bin:\$PATH\"\033[0m\n\n" "$PREFIX"
        ;;
    esac
    printf "Launch desktop GUI or inspect hypervisor & disks:\n  lcontainer\n  lcontainer status\n  lcontainer run --name win11 --iso ~/Downloads/Win11_Arm64.iso\n"
    exit 0
  fi
fi

# Source build fallback
if ! command -v lube >/dev/null 2>&1 && [ ! -x "$HOME/.lube/bin/lube" ]; then
  printf "  -> Lube runtime not found; installing Lube from %s ...\n" "$LUBE_INSTALLER"
  curl -fsSL "$LUBE_INSTALLER" | sh
fi

LUBE_BIN="$(command -v lube 2>/dev/null || echo "$HOME/.lube/bin/lube")"
LUBE_ROOT="$(dirname "$(dirname "$LUBE_BIN")")"

printf "  -> Cloning Lube Container source (%s) ...\n" "$REPO"
git clone --depth 1 "$REPO.git" "$TMP/lube-container"
make -C "$TMP/lube-container" LUBE_DIR="$LUBE_ROOT" all
rm -rf "$PREFIX/app"
mkdir -p "$PREFIX/app"
cp -R "$TMP/lube-container/lcontainer" "$TMP/lube-container/plugins" "$TMP/lube-container/ui" "$TMP/lube-container/resources" "$PREFIX/app/"
cat > "$PREFIX/bin/lcontainer" <<EOF
#!/bin/sh
export LCONTAINER_BUNDLE_APP="$PREFIX/app"
export LUBE_PLUGINS="$PREFIX/app/plugins"
exec "$PREFIX/app/lcontainer" "\$@"
EOF
chmod +x "$PREFIX/bin/lcontainer"
printf "\033[1;32m==> Installed Lube Container %s -> %s/bin/lcontainer\033[0m\n" "$VERSION" "$PREFIX"
