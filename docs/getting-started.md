# Getting Started & CLI Reference

**Lube Code (`lcode`)** is a clean-room, 1:1 Visual Studio Code clone built from scratch in [Lube](https://lubelang.org) (`src/*.lube`) and a zero-dependency C99 operating-system plugin (`src/c/lcode_os.c`). It eliminates Electron, Chromium, and npm runtime bloat while preserving real VS Code themes, keybindings, POSIX terminals, and unmodified VS Code extensions.

> [!TIP] Run `lcode` Either as a `767 KB` Compiled Binary or Directly as a `.lube` Script
> Because `lcode`'s entire control plane is written in Lube, you can ship it as a tiny standalone native executable (`./lcode`) **or** run it directly as a live self-modifying script (`lube --hot src/main.lube`) that hot-patches its own IDE backend and UI on save without closing open editors or terminal sessions.

---

## Quick Install

Install `lcode` (and the `lube` toolchain if not already present) into `~/.lcode/bin`:

```sh
curl -fsSL https://lubecode.org/install.sh | sh
```

Or build directly from source in under 3 seconds with any C99 compiler (`clang` or `gcc`) and `lube`:

```sh
git clone https://github.com/lubelang/lube.git
make -C lube -j4

git clone https://github.com/lubelang/lube-code.git
cd lube-code
make LUBE_DIR=../lube          # builds plugins/lcode_os.dylib + standalone ./lcode
./lcode .                      # open current workspace in a native desktop window
```

---

## Running in Live Self-Hosting Hot-Reload Mode

Open `lube-code` inside `lcode` itself with live function-level hot reload enabled:

```sh
make hot
# equivalent to:
lube --hot src/main.lube --dev
```

When you edit any file in `src/*.lube` or `ui/*.js` / `ui/*.css` and press `Cmd+S`, the running `lcode` instance swaps updated functions and stylesheet rules in **under 50 ms** while keeping your native `NSWindow`, open tabs, undo history, and active POSIX `forkpty` shells untouched.

---

## Complete `lcode` CLI Reference (1:1 with `code`)

`lcode` implements the full command-line interface of `code` (`src/cli.lube`) with a **13.5 ms** cold startup time:

| Command / Flag | Description |
| :--- | :--- |
| `lcode` | Launch Lube Code restoring the most recent workspace |
| `lcode .` / `lcode [paths...]` | Open one or more files or workspace directories |
| `lcode -n`, `--new-window` | Force opening in a fresh native desktop window |
| `lcode -r`, `--reuse-window` | Reuse an already-running `lcode` instance via `~/.lcode/server.json` |
| `lcode -a <dir>`, `--add <dir>` | Add a folder to the active multi-root workspace |
| `lcode -g <file:line[:col]>` | Open `file` and jump directly to `line` and `column` |
| `lcode -d <left> <right>` | Open the built-in side-by-side LCS Diff Editor comparing two files |
| `cat log.txt \| lcode -` | Read standard input into a fresh untitled buffer |
| `lcode --list-extensions` | List all installed VS Code extensions across `~/.vscode`, `~/.antigravity`, & `~/.lcode` (`13.1 ms`) |
| `lcode --show-versions` | Include `@version` alongside `--list-extensions` |
| `lcode --install-extension <id \| .vsix>` | Download and install from the VS Marketplace / Open VSX or unpack a local `.vsix` |
| `lcode --uninstall-extension <id>` | Remove an installed extension from `~/.lcode/extensions` |
| `lcode --status` | Print live server PID, active PTY count, loaded extensions, and hot-reload generation |
| `lcode --web [--port N]` | Serve the full workbench over HTTP/WebSocket for any desktop or mobile browser |
| `lcode --hot` | Enable sub-50 ms live Lube VM & UI hot reload |
| `lcode -v`, `--version` | Print `lcode` version, build commit, and target architecture (`13.5 ms`) |

---

## Essential Keyboard Shortcuts

| Shortcut (macOS / Linux) | Command |
| :--- | :--- |
| `Cmd+Shift+P` / `F1` | Show All Commands (Command Palette) |
| `Cmd+P` | Quick Open, Go to File (`:line` or `@symbol`) |
| `Cmd+D` | Add Selection to Next Find Match (Multi-Cursor) |
| `Cmd+Shift+L` | Select All Occurrences of Find Match |
| `Opt+Click` / `Opt+Cmd+Up/Down` | Insert Additional Cursor Above / Below |
| `Cmd+B` / `Cmd+Alt+B` | Toggle Primary / Secondary Side Bar |
| `Cmd+J` / `` Ctrl+` `` | Toggle Bottom Panel / Integrated POSIX Terminal |
| `Cmd+\` | Split Editor Right (with draggable group sash) |
| `Cmd+K Cmd+T` | Select Color Theme (10 built-in + installed extension themes) |
| `F5` / `F9` / `F10` / `F11` | Start `lube --debug` Session / Toggle Breakpoint / Step Over / Step Into |
