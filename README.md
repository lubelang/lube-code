<p align="center">
  <img src="resources/LubeCode.png" width="96" height="96" alt="Lube Code Logo" />
</p>

<h1 align="center">Lube Code (<code>lcode</code>)</h1>

<p align="center">
  <strong>A fast, native Visual Studio Code clone written from scratch in <a href="https://github.com/lubelang/lube">Lube</a> + pure C99</strong><br/>
  Zero Electron &bull; Sub-150ms Start-Before-Edit &bull; 100% Vector SVG UI &bull; Real VS Code Extension Host
</p>

<p align="center">
  <img src="website/public/shots/hero-antigravity-copilot.png" width="920" alt="Lube Code running real Google Antigravity UI and Lube Editor" />
</p>

---

## Highlights

- **Ultra-Light Native Architecture**: Written in **Lube** (`src/*.lube`) paired with a zero-dependency **pure C99 OS plugin** (`src/c/lcode_os.c`) driving macOS Cocoa (`NSWindow`, `NSMenu`, `NSOpenPanel`, `NSSavePanel`, `NSPasteboard`), `WKWebView`, POSIX `forkpty` pseudo-terminals, and parallel C99 workspace indexing/search.
- **Instant Cold Startup & Low Memory Footprint**:
  - **Cold Window Open**: `~35 ms`
  - **Ready-to-Edit Latency**: `~102 ms` (`0 MB` Node.js RSS during pure editing)
  - **Lazy Memory-Capped Extension Host**: Spawns a single shared Node.js `vscode.*` API host (`--max-old-space-size=256`) only when an extension Webview, TreeView, Custom Editor, StatusBar item, or command is invoked.
- **Real Built-in Extension UIs**: Runs real installed VS Code extensions from `~/.vscode/extensions` and `~/.lcode/extensions` with their authentic built-in Webview UIs — including **Google Antigravity**, **Claude Code**, **Kimi Code**, **Live Server**, and a 1:1 **GitHub Copilot Chat** agent view, plus one-click installs from the **Visual Studio Marketplace** and **Open VSX**.
- **`lcode` CLI (1:1 with `code`)**:
  - Open projects & files: `lcode .`, `lcode /path/to/folder`, `lcode -g file:line:col`, `lcode -d left right`, `lcode -r`, `lcode -n`, `cat log | lcode -`
  - Manage extensions: `lcode --list-extensions --show-versions`, `lcode --install-extension <publisher.name | file.vsix>`, `lcode --uninstall-extension <id>`
  - Runtime & dev modes: `lcode --status`, `lcode --hot` (sub-50ms live Lube VM & UI hot reload), `lcode --web`
- **Complete Workbench & Editor**:
  - Multi-cursor code editing (`⌘D`, `⇧⌘L`, `⌥Click`, `⌥⌘↑/↓`), syntax highlighting, rainbow brackets, crisp HiDPI `<canvas>` minimap, code folding, regex Find/Replace, breadcrumbs, Git gutter diff bars, and side-by-side LCS Diff Editor.
  - Pointer-native drag-and-drop for editor tabs, split drop zones (Left / Right / Center), Explorer files, terminal tabs, activity bar icons, and secondary sidebar views.
  - Multi-tab POSIX `forkpty` `xterm-256color` / TrueColor integrated terminal, `.vscode/tasks.json` runner, and interactive `lube --debug` source-level debugger (`F5`, `F9`, `F10`, `F11`).
  - 10 built-in VS Code color themes + automatic loading of themes from installed VS Code extensions.

## Quick Start

### Prerequisites

- macOS 12+ (Apple Silicon or Intel) with Xcode Command Line Tools (`cc`)
- [Lube](https://github.com/lubelang/lube) compiler/VM (`LUBE_DIR`, defaults to `../lube` or `/Volumes/1tb_External/dev/lube`)
- Node.js 20+ *(optional — used lazily only when running VS Code JavaScript/ESM extensions)*

### Build & Install

```sh
# Build native C99 plugin (plugins/lcode_os.dylib) and standalone ./lcode binary
make LUBE_DIR=/path/to/lube

# Install /Applications/Lube Code.app + `lcode` CLI into PATH (/opt/homebrew/bin/lcode & ~/.local/bin/lcode)
make install LUBE_DIR=/path/to/lube

# Open any project folder
lcode .
```

### Live Hot-Reload Development

```sh
make hot LUBE_DIR=/path/to/lube
```

Edits to `src/*.lube`, `ui/*.css`, and `ui/*.js` hot-reload live in under `50 ms` while preserving your open workspace and terminal sessions.

## Repository Layout

| Path | Description |
| :--- | :--- |
| `src/*.lube` | Lube Code backend: HTTP/RFC-6455 WebSocket server, workspace switcher, Git SCM, PTY terminals, debugger, Copilot streaming agent, extension scanner, and CLI IPC |
| `src/c/lcode_os.c` | Zero-dependency pure C99 macOS Cocoa/WebKit/NSMenu/NSOpenPanel/forkpty/JSONC Lube plugin |
| `ui/` | 100% pure `<svg>` workbench UI, multi-cursor editor, HiDPI minimap, diff viewer, and VT100 terminal renderer |
| `ext_host/host.js` | Lazy memory-tuned CommonJS + ESM (`Module.registerHooks`) `vscode.*` API Extension Host |
| `resources/` | Multi-resolution Retina `LubeCode.icns` and official Lube brand assets |
| `docs/` | Architecture, benchmarks, getting started, and extension/AI guides |
| `bench/` | Automated startup latency and process-tree RSS benchmark harness |
| `website/` | Official Lube Code documentation & showcase web server written in Lube |

## Documentation

- [Getting Started](docs/getting-started.md)
- [Architecture](docs/architecture.md)
- [Extensions & AI Agents](docs/extensions-and-ai.md)
- [Startup & Memory Benchmarks](docs/benchmarks.md)

## License

[MIT License](LICENSE) &copy; 2026 Lube Language Contributors.
