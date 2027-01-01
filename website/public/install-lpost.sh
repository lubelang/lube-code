#!/bin/sh
# Official Lube Post (lpost) Installer (https://github.com/lubelang/lube-post)
# Usage: curl -fsSL https://lubecode.org/install-lpost.sh | sh
set -eu

VERSION="${LPOST_VERSION:-v0.1.2}"
VER_NUM="${VERSION#v}"
LUBE_INSTALLER="https://lubelang.org/install.sh"
REPO="${LPOST_REPO:-https://github.com/lubelang/lube-post}"
PREFIX="${LPOST_INSTALL_DIR:-$HOME/.lpost-app}"

printf "\033[1;36m==> Installing Lube Post (lpost %s)\033[0m\n" "$VERSION"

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
  TARBALL_URL="$REPO/releases/download/$VERSION/lpost-$VER_NUM-$PLAT.tar.gz"
  printf "  -> Downloading prebuilt %s release (%s) ...\n" "$PLAT" "$TARBALL_URL"
  if curl -fsSL "$TARBALL_URL" -o "$TMP/lpost.tar.gz" 2>/dev/null; then
    rm -rf "$PREFIX/app"
    mkdir -p "$PREFIX/app"
    tar -xzf "$TMP/lpost.tar.gz" -C "$PREFIX/app" --strip-components=1
    cat > "$PREFIX/bin/lpost" <<EOF
#!/bin/sh
export LPOST_HOME_APP="$PREFIX/app"
export LUBE_PLUGINS="$PREFIX/app/plugins"
SYNC=0
for arg in "\$@"; do
  case "\$arg" in
    run|mock|import|export|curl|-v|--version|-h|--help|-s|--status|--dev|--hot|--web)
      SYNC=1 ;;
  esac
done
if [ "\$SYNC" = "1" ]; then
  exec "$PREFIX/app/lpost" "\$@"
fi
nohup "$PREFIX/app/lpost" "\$@" </dev/null >/dev/null 2>&1 &
exit 0
EOF
    chmod +x "$PREFIX/bin/lpost" "$PREFIX/app/lpost"
    printf "\033[1;32m==> Installed Lube Post %s -> %s/bin/lpost\033[0m\n" "$VERSION" "$PREFIX"
    case ":$PATH:" in
      *":$PREFIX/bin:"*) ;;
      *)
        printf "\nAdd lpost to your PATH:\n"
        printf "  \033[1mexport PATH=\"%s/bin:\$PATH\"\033[0m\n\n" "$PREFIX"
        ;;
    esac
    printf "Launch Lube Post or run headless test suites:\n  lpost\n  lpost run collection.json -e environment.json\n"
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

printf "  -> Cloning Lube Post source (%s) ...\n" "$REPO"
git clone --depth 1 "$REPO.git" "$TMP/lube-post"
make -C "$TMP/lube-post" LUBE_DIR="$LUBE_ROOT"
rm -rf "$PREFIX/app"
mkdir -p "$PREFIX/app"
cp -R "$TMP/lube-post/lpost" "$TMP/lube-post/plugins" "$TMP/lube-post/ui" "$TMP/lube-post/resources" "$PREFIX/app/"
cat > "$PREFIX/bin/lpost" <<EOF
#!/bin/sh
export LPOST_HOME_APP="$PREFIX/app"
export LUBE_PLUGINS="$PREFIX/app/plugins"
exec "$PREFIX/app/lpost" "\$@"
EOF
chmod +x "$PREFIX/bin/lpost"
printf "\033[1;32m==> Installed Lube Post %s -> %s/bin/lpost\033[0m\n" "$VERSION" "$PREFIX"
