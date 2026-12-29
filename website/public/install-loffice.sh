#!/bin/sh
# Official Lube Office Suite (loffice) Installer (https://github.com/lubelang/lube-office-suite)
# Usage: curl -fsSL https://lubecode.org/install-loffice.sh | sh
set -eu

VERSION="${LOFFICE_VERSION:-v0.1.0}"
VER_NUM="${VERSION#v}"
LUBE_INSTALLER="https://lubelang.org/install.sh"
REPO="${LOFFICE_REPO:-https://github.com/lubelang/lube-office-suite}"
PREFIX="${LOFFICE_INSTALL_DIR:-$HOME/.loffice-app}"

printf "\033[1;36m==> Installing Lube Office Suite (loffice %s)\033[0m\n" "$VERSION"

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
  TARBALL_URL="$REPO/releases/download/$VERSION/loffice-$VER_NUM-$PLAT.tar.gz"
  printf "  -> Downloading prebuilt %s release (%s) ...\n" "$PLAT" "$TARBALL_URL"
  if curl -fsSL "$TARBALL_URL" -o "$TMP/loffice.tar.gz" 2>/dev/null; then
    rm -rf "$PREFIX/app"
    mkdir -p "$PREFIX/app"
    tar -xzf "$TMP/loffice.tar.gz" -C "$PREFIX/app" --strip-components=1
    cat > "$PREFIX/bin/loffice" <<EOF
#!/bin/sh
export LOFFICE_HOME_APP="$PREFIX/app"
export LUBE_PLUGINS="$PREFIX/app/plugins"
SYNC=0
for arg in "\$@"; do
  case "\$arg" in
    convert|eval|inspect|-v|--version|-h|--help|-s|--status|--dev|--hot|--web)
      SYNC=1 ;;
  esac
done
if [ "\$SYNC" = "1" ]; then
  exec "$PREFIX/app/loffice" "\$@"
fi
nohup "$PREFIX/app/loffice" "\$@" </dev/null >/dev/null 2>&1 &
exit 0
EOF
    chmod +x "$PREFIX/bin/loffice" "$PREFIX/app/loffice"
    printf "\033[1;32m==> Installed Lube Office Suite %s -> %s/bin/loffice\033[0m\n" "$VERSION" "$PREFIX"
    case ":$PATH:" in
      *":$PREFIX/bin:"*) ;;
      *)
        printf "\nAdd loffice to your PATH:\n"
        printf "  \033[1mexport PATH=\"%s/bin:\$PATH\"\033[0m\n\n" "$PREFIX"
        ;;
    esac
    printf "Launch Lube Office Suite or run headless OOXML commands:\n  loffice\n  loffice eval workbook.xlsx\n  loffice convert report.docx report.md\n"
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

printf "  -> Cloning Lube Office Suite source (%s) ...\n" "$REPO"
git clone --depth 1 "$REPO.git" "$TMP/lube-office-suite"
make -C "$TMP/lube-office-suite" LUBE_DIR="$LUBE_ROOT"
rm -rf "$PREFIX/app"
mkdir -p "$PREFIX/app"
cp -R "$TMP/lube-office-suite/loffice" "$TMP/lube-office-suite/plugins" "$TMP/lube-office-suite/ui" "$TMP/lube-office-suite/resources" "$PREFIX/app/"
cat > "$PREFIX/bin/loffice" <<EOF
#!/bin/sh
export LOFFICE_HOME_APP="$PREFIX/app"
export LUBE_PLUGINS="$PREFIX/app/plugins"
exec "$PREFIX/app/loffice" "\$@"
EOF
chmod +x "$PREFIX/bin/loffice"
printf "\033[1;32m==> Installed Lube Office Suite %s -> %s/bin/loffice\033[0m\n" "$VERSION" "$PREFIX"
