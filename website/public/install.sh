#!/bin/sh
# Official Lube Code (lcode) Installer (https://github.com/lubelang/lube-code)
# Usage: curl -fsSL https://raw.githubusercontent.com/lubelang/lube-code/main/website/public/install.sh | sh
set -eu

VERSION="${LCODE_VERSION:-v0.1.2}"
VER_NUM="${VERSION#v}"
LUBE_INSTALLER="https://lubelang.org/install.sh"
REPO="${LCODE_REPO:-https://github.com/lubelang/lube-code}"
PREFIX="${LCODE_INSTALL_DIR:-$HOME/.lcode}"

printf "\033[1;36m==> Installing Lube Code (lcode %s)\033[0m\n" "$VERSION"

OS="$(uname -s 2>/dev/null || echo unknown)"
ARCH="$(uname -m 2>/dev/null || echo unknown)"

mkdir -p "$PREFIX/bin"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT INT TERM

# Fast path: prebuilt macOS (arm64 / x86_64) & Linux (x86_64 / arm64) release tarball
PLAT=""
if [ "$OS" = "Darwin" ] && [ "$ARCH" = "arm64" ]; then PLAT="macos-arm64"; fi
if [ "$OS" = "Darwin" ] && [ "$ARCH" = "x86_64" ]; then PLAT="macos-x86_64"; fi
if [ "$OS" = "Linux" ] && { [ "$ARCH" = "x86_64" ] || [ "$ARCH" = "amd64" ]; }; then PLAT="linux-x86_64"; fi
if [ "$OS" = "Linux" ] && { [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; }; then PLAT="linux-arm64"; fi

if [ -n "$PLAT" ]; then
  TARBALL_URL="$REPO/releases/download/$VERSION/lcode-$VER_NUM-$PLAT.tar.gz"
  printf "  -> Downloading prebuilt %s release (%s) ...\n" "$PLAT" "$TARBALL_URL"
  if curl -fsSL "$TARBALL_URL" -o "$TMP/lcode.tar.gz" 2>/dev/null; then
    rm -rf "$PREFIX/app"
    mkdir -p "$PREFIX/app"
    tar -xzf "$TMP/lcode.tar.gz" -C "$PREFIX/app" --strip-components=1
    cat > "$PREFIX/bin/lcode" <<EOF
#!/bin/sh
export LCODE_HOME_APP="$PREFIX/app"
export LUBE_PLUGINS="$PREFIX/app/plugins"
SYNC=0
for arg in "\$@"; do
  case "\$arg" in
    -v|--version|-h|--help|-s|--status|--list-extensions|--show-versions|--install-extension|--uninstall-extension|-w|--wait|-|--dev|--hot|--web)
      SYNC=1 ;;
  esac
done
if [ "\$SYNC" = "1" ]; then
  exec "$PREFIX/app/lcode" "\$@"
fi
nohup "$PREFIX/app/lcode" "\$@" </dev/null >/dev/null 2>&1 &
exit 0
EOF
    chmod +x "$PREFIX/bin/lcode" "$PREFIX/app/lcode"
    printf "\033[1;32m==> Installed Lube Code %s -> %s/bin/lcode\033[0m\n" "$VERSION" "$PREFIX"
    case ":$PATH:" in
      *":$PREFIX/bin:"*) ;;
      *)
        printf "\nAdd lcode to your PATH:\n"
        printf "  \033[1mexport PATH=\"%s/bin:\$PATH\"\033[0m\n\n" "$PREFIX"
        ;;
    esac
    printf "Launch Lube Code:\n  lcode .\n"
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

printf "  -> Cloning Lube Code source (%s) ...\n" "$REPO"
git clone --depth 1 "$REPO.git" "$TMP/lube-code"
make -C "$TMP/lube-code" LUBE_DIR="$LUBE_ROOT"
rm -rf "$PREFIX/app"
mkdir -p "$PREFIX/app"
cp -R "$TMP/lube-code/lcode" "$TMP/lube-code/plugins" "$TMP/lube-code/ui" "$TMP/lube-code/ext_host" "$TMP/lube-code/resources" "$TMP/lube-code/src" "$PREFIX/app/"
cat > "$PREFIX/bin/lcode" <<EOF
#!/bin/sh
export LCODE_HOME_APP="$PREFIX/app"
export LUBE_PLUGINS="$PREFIX/app/plugins"
exec "$PREFIX/app/lcode" "\$@"
EOF
chmod +x "$PREFIX/bin/lcode"
printf "\033[1;32m==> Installed Lube Code %s -> %s/bin/lcode\033[0m\n" "$VERSION" "$PREFIX"
