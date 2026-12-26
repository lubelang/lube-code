# Architecture & Live Hot Reload

Most modern VS Code forks inherit **1.4 GB of Chromium + Electron** or spend tens of megabytes re-implementing a custom GPU widget toolkit from scratch. **Lube Code (`lcode`)** follows the classic **Unix / Emacs / Neovim philosophy**: a tiny, zero-dependency **2,056-line C99 native core** paired with a **live-reloadable Lube control plane** and the operating system's built-in **WebKit compositor (`WKWebView`)**.

---

## Codebase Breakdown (`~16,400` Lines Total)

Every single line of `lcode` is clean-room source with zero npm runtime dependencies:

| Layer | Files | Lines | Responsibility |
| :--- | :--- | :--- | :--- |
| **Lube Control Plane** | `src/*.lube` (13 modules) | `~4,350` | CLI parser, HTTP/JSON-RPC server, extension scanner, VS Marketplace client, Git SCM, theme merger, Copilot streaming service, debugger & TCP Extension Host bridge |
| **Pure C99 OS Plugin** | `src/c/lcode_os.c` | `2,056` | Native macOS `NSWindow` + `WKWebView`, `NSMenu` bar, `NSOpenPanel`/`NSSavePanel`, POSIX `forkpty` pseudo-terminals (`TIOCSWINSZ`), fast C99 JSON/JSONC parser, RFC-6455 WebSockets |
| **Pure-SVG WebKit UI** | `ui/workbench.js`, `editor.js`, `terminal.js`, `icons.js`, `workbench.css` | `7,807` | Pixel-accurate VS Code workbench, virtualized multi-cursor editor, Retina HiDPI `<canvas>` minimap, VT100 TrueColor terminal renderer, universal `6px` draggable sashes, 100% `<svg>` icons |
| **`vscode.*` Extension Host** | `ext_host/host.js` | `2,182` | Isolated Node sidecar executing unmodified `.vsix` CommonJS/ESM extensions (`registerCommand`, `TreeDataProvider`, `WebviewViewProvider`, `LanguageFeatures`) over newline-framed TCP |

---

## Why Lube + C99 + OS WebKit Works So Well

```lube
// src/main.lube — Deferred non-blocking boot keeps time-to-edit under 350 ms
fn boot_workbench(app: Object) {
  // 1. Open native Cocoa NSWindow + WKWebView immediately (~152 ms)
  lcode_os.window_open(app.title, 1440, 900, "http://127.0.0.1:{app.port}/")

  // 2. Pre-hydrate target CLI buffers so the user can edit immediately (~332 ms)
  hydrate_initial_buffers(&app)

  // 3. Defer 57-extension mtime-cached discovery & Node sidecar after first paint
  discover_installed_extensions(&app)
  ensure_ext_host_started(&app)
}
```

1. **OS WebKit Is Already in Shared Memory:** Instead of shipping a private 350 MB Chromium binary per app, `lcode_os.c` instantiates Apple's native `WKWebView` backed by Safari's Metal & CoreText compositor—cutting disk size by **431×** (`3.32 MB` vs `1,433.7 MB`).
2. **Retina Physical-Pixel Canvas Minimap:** `ui/editor.js` sizes the minimap `<canvas>` backing store dynamically to `cssWidth * devicePixelRatio × cssHeight * devicePixelRatio` via `ResizeObserver` with `imageSmoothingEnabled = false`, painting crisp integer-aligned token glyphs at `6` physical pixels per row on 2x Retina displays.
3. **Universal Draggable Sashes:** Primary Side Bar, Secondary AI Side Bar, Bottom Panel, Split Editor Groups, Side-by-Side Diff Panes, Split Terminals, Terminal Session Tabs, and Stacked Sidebar Accordion Sections all share a unified `6px` hit-zone resizer with `2px` `#0078d4` active guides and double-click reset.
4. **100% Pure Vector `<svg>` Icon Policy:** Zero icon fonts (`codicon.ttf`), zero emoji glyphs, and zero blurry raster sprites in the workbench chrome—every file-type icon, activity bar icon, and status badge is crisp inline `<svg>`.

---

## Stateful Live Hot Reload (`lube --hot`)

In C, C++, or Rust editors (`Zed`, `RSCode`, `Lapce`), tweaking backend services or UI layout requires an incremental compile-and-link cycle and a full window restart—killing active terminals and extension daemons.

Under `lube --hot src/main.lube --dev`:
- The top-level `while APP.running` event loop holds the live `APP` state struct, native `NSWindow` handle, open POSIX PTY file descriptors, and Extension Host TCP socket in memory.
- Every frame calls `step_server(&APP)`, `poll_ext_host(&APP)`, and `poll_hot_reload(&APP)`.
- Whenever any `.lube` module changes on disk, the Lube VM atomically recompiles and swaps the updated functions on the next tick—while `ui/workbench.js` hot-reloads CSS and JS state in place.
