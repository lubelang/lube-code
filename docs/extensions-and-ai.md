# VS Code Extensions, Themes & AI Agents

A faster editor only matters in daily work if you don't have to abandon your themes, keybindings, language tools, and AI coding agents. **Lube Code (`lcode`)** runs real installed VS Code extensions directly from your machine and installs new ones from the **Official Microsoft Visual Studio Marketplace** (with automatic **Open VSX** fallback).

---

## Automatic Multi-Root Extension Discovery

On startup (after first-paint `ready_to_edit`), `src/extensions.lube` scans:
- `~/.vscode/extensions` (your existing VS Code extensions—works automatically with zero re-install)
- `~/.antigravity/extensions`
- `/Applications/Visual Studio Code.app/Contents/Resources/app/extensions/copilot`
- `~/.lcode/extensions` (extensions installed via `lcode --install-extension` or the Extensions sidebar)

> [!IMPORTANT] `mtime_ms`-Validated C99 Manifest Cache
> Parsing 50–100 extension `package.json` and `package.nls.json` manifests synchronously is one of the biggest startup bottlenecks in stock VS Code (`460 ms` just for `code --list-extensions`). `lcode` caches normalized metadata keyed by directory `mtime_ms`, completing `lcode --list-extensions` across **57 extensions in 13.13 ms** (**26.3× faster**).

---

## Declarative Extensions Run with Zero Node.js

Roughly 70% of VS Code customizations are declarative JSON/JSONC contributions. `lcode` executes these natively inside Lube + C99 (`src/themes.lube`, `src/extensions.lube`) with **zero Node.js overhead**:

- **Color Themes (`contributes.themes`)**: Full JSONC parsing (comments & trailing commas supported in C99), `include` inheritance chains, workbench `colors` token mapping to CSS custom properties, and `tokenColors` syntax scopes—plus **10 built-in themes** (*Dark Modern*, *Light Modern*, *Dark+*, *Light+*, *Monokai*, *Solarized Dark*, *Solarized Light*, *Abyss*, *Quiet Light*, *High Contrast Dark*).
- **Activity Bar & View Containers (`contributes.viewsContainers`)**: Harvests extension `.svg` icons and normalizes fill/stroke attributes to monochrome `currentColor` pure `<svg>` icons on the Activity Bar (with right-click visibility toggles).
- **Commands, Menus & Keybindings**: Merged directly into the `Cmd+Shift+P` Command Palette and context menus.

---

## Imperative `vscode.*` Node Extension Host & `WebviewViewProvider`

For extensions with active JavaScript entrypoints (`main` / `browser` in `package.json`), `src/ext_host_bridge.lube` spawns `ext_host/host.js` over a local non-blocking TCP JSON-RPC channel (`~44 MB RSS`):

```js
// Supported vscode.* namespaces in ext_host/host.js
vscode.commands.registerCommand / executeCommand
vscode.window.registerWebviewViewProvider / createWebviewPanel
vscode.window.registerTreeDataProvider / createTreeView
vscode.window.createOutputChannel / showInformationMessage / createStatusBarItem
vscode.workspace.getConfiguration / openTextDocument / createFileSystemWatcher
vscode.languages.registerCompletionItemProvider / registerHoverProvider
```

### Authentic Built-in AI Coding Agents

Instead of forcing every AI extension into a generic chat box, `lcode` supports both **live `WebviewViewProvider` iframes** (`/api/webview-doc` & `/api/ext-webview-file` with persistent `#lcode-persistent-webviews` DOM preservation) and **1:1 extension-authentic panels**:

- **Google Antigravity (`google.google-antigravity`)**: Monochrome vector `A` Activity Bar icon, workspace/branch selector, model picker, and live `agy --hub` webview integration.
- **GitHub Copilot Chat (`GitHub.copilot-chat`)**: Top Command Center Copilot toggle, real VS Code Copilot session history reader + live streaming Agent/Ask/Edit responses (`src/copilot_service.lube`).
- **Claude Code (`anthropic.claude-code`)**: Authentic `clawd` vector art, `#D97757` terracotta composer, model/effort selector, and built-in webview telemetry/RPC handshake.
- **Moonshot Kimi Code & Ollama Coding Agent**: ESM/CommonJS activation and dedicated sidebar views.
