#!/bin/sh
# Official Lube Code (lcode) Installer (https://lubecode.org/install.sh)
# Usage: curl -fsSL https://lubecode.org/install.sh | sh
set -eu

VERSION="${LCODE_VERSION:-v0.1.0}"
LUBE_INSTALLER="https://lubelang.org/install.sh"
REPO="${LCODE_REPO:-https://github.com/lubelang/lube-code}"
PREFIX="${LCODE_INSTALL_DIR:-$HOME/.lcode}"

printf "\033[1;36m==> Installing Lube Code (lcode %s)\033[0m\n" "$VERSION"

if ! command -v lube >/dev/null 2>&1 && [ ! -x "$HOME/.lube/bin/lube" ]; then
  printf "  -> Lube runtime not found; installing Lube from %s ...\n" "$LUBE_INSTALLER"
  curl -fsSL "$LUBE_INSTALLER" | sh
fi

LUBE_BIN="$(command -v lube 2>/dev/null || echo "$HOME/.lube/bin/lube")"
LUBE_ROOT="$(dirname "$(dirname "$LUBE_BIN")")"

mkdir -p "$PREFIX/bin"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT INT TERM

printf "  -> Cloning Lube Code source (%s) ...\n" "$REPO"
if git clone --depth 1 "$REPO.git" "$TMP/lube-code" 2>/dev/null; then
  make -C "$TMP/lube-code" LUBE_DIR="$LUBE_ROOT"
  rm -rf "$PREFIX/app"
  mkdir -p "$PREFIX/app"
  cp -R "$TMP/lube-code/lcode" "$TMP/lube-code/plugins" "$TMP/lube-code/ui" "$TMP/lube-code/ext_host" "$TMP/lube-code/src" "$PREFIX/app/"
  cat > "$PREFIX/bin/lcode" <<EOF
#!/bin/sh
export LCODE_HOME_APP="$PREFIX/app"
export LUBE_PLUGINS="$PREFIX/app/plugins"
exec "$PREFIX/app/lcode" "\$@"
EOF
  chmod +x "$PREFIX/bin/lcode"
  printf "\033[1;32m==> lcode installed to %s/bin/lcode (3.32 MB full runtime)\033[0m\n" "$PREFIX"
else
  printf "  -> Public Git mirror syncing soon. Build locally from your lube-code checkout with:\n"
  printf "     make && ./lcode .\n"
  exit 0
fi

case ":$PATH:" in
  *":$PREFIX/bin:"*) ;;
  *)
    printf "\nAdd lcode to your PATH:\n"
    printf "  \033[1mexport PATH=\"%s/bin:\$PATH\"\033[0m\n\n" "$PREFIX"
    ;;
esac
printf "Launch Lube Code:\n  lcode .\n  lcode --hot   # live zero-rebuild hot reload\n"
