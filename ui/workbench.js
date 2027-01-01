// workbench.js - Pixel-Accurate 1:1 VS Code Workbench (Zero-jump Explorer, Per-Extension Icons, Marketplace + Installed Views, Official Codicons)
(function () {
  const I = window.LCODE_ICONS;
  let ws = null;
  let reqSeq = 1;
  const pending = new Map();

  const IS_EMPTY_WINDOW_BOOT = (() => {
    try { return new URLSearchParams(location.search).get("empty") === "1"; } catch (_) { return false; }
  })();
  const IS_NATIVE_MAC_WINDOW = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lcode);
  const IS_MAC_OS = IS_NATIVE_MAC_WINDOW || /Mac|iPhone|iPad/i.test((navigator && navigator.platform) || "");

  function formatAccel(accel) {
    const raw = String(accel || "");
    if (!raw || IS_MAC_OS) return raw;
    return raw.split(" ").map(part =>
      part.replace(/⌃/g, "Ctrl+").replace(/⌥/g, "Alt+").replace(/⇧/g, "Shift+").replace(/⌘/g, "Ctrl+").replace(/\+\+/g, "+")
    ).join(" ");
  }

  function focusActiveCodeEditor() {
    const gIdx = Math.max(0, S.activeGroupIdx || 0);
    const cur = activeTab(S.groups[gIdx]);
    if (!cur || cur.kind !== "code") return;
    const ta = document.querySelector(`#editor-mount-${gIdx} .lce-hidden-input`);
    if (ta && typeof ta.focus === "function") ta.focus({ preventScroll: true });
  }

  const S = {
    version: "0.1.0",
    workspace: "",
    workspaceName: (() => {
      if (IS_EMPTY_WINDOW_BOOT) return "";
      try { return localStorage.getItem("lcode_cached_wsname") || ""; } catch (_) { return ""; }
    })(),
    settings: {},
    keybindings: [],
    recent: [],
    theme: null,
    themes: [],
    menus: [],
    commands: [],
    tree: [],
    treeLoading: false,
    expandedDirs: new Set(),
    dirChildren: {},
    selectedTreePath: "",
    compareSelectedPath: "",

    // Explorer section expansion states (matches fresh VS Code out-of-the-box!)
    workspaceTreeExpanded: true,
    showOpenEditors: false,
    outlineExpanded: false,
    timelineExpanded: false,
    sidebarScrollTop: 0,
    extInstalledScrollTop: 0,
    extMarketScrollTop: 0,
    extInstalledOpen: true,
    extMarketOpen: true,
    scmStagedOpen: true,
    scmChangesOpen: true,
    dbgVarsOpen: true,
    dbgStackOpen: true,
    dbgBpsOpen: true,
    extSectionOpen: {},
    paneWeights: {},

    activeActivity: "explorer", // explorer | search | scm | debug | extensions | copilot-chat | extvc:<id>
    activityOverrides: {},
    activityOrder: [],
    auxTabOrder: [],
    panelTabOrder: ["problems", "output", "debug_console", "terminal", "ports"],
    sidebarVisible: true,
    sidebarWidth: 260,
    auxVisible: false,
    auxWidth: 310,
    auxMode: "copilot", // copilot | outline
    panelVisible: false,
    panelMaximized: false,
    panelHeight: 228,
    activePanelTab: "terminal", // problems | output | debug_console | terminal | ports
    termTabsWidth: 150,
    splitTermId: "",
    termSplitRatio: 0.5,
    activityBarVisible: true,
    menuBarVisible: true,
    statusBarVisible: true,
    commandCenterVisible: true,
    navControlsVisible: true,
    layoutControlsVisible: true,
    zenMode: false,
    openMenuIdx: -1,
    openWindows: [],
    agentsWindowMode: (() => { try { return new URLSearchParams(location.search).get("agents") === "1"; } catch (_) { return false; } })(),
    activeAgentProvider: "copilot",
    agentsSplitProvider: "",
    agentsSplitRatio: 0.5,
    agentsRailVisible: true,
    agentsRailWidth: 260,
    agentSessionFilter: "",

    navHistory: [],
    navIdx: -1,
    closedTabsStack: [],

    groups: [
      { id: 0, tabs: [], activeTabId: "" }
    ],
    activeGroupIdx: 0,
    buffers: {},
    savedBufferMeta: {},
    emptyWindow: IS_EMPTY_WINDOW_BOOT,
    restoringSession: true,

    searchQuery: "",
    replaceQuery: "",
    searchCase: false,
    searchWord: false,
    searchResults: [],

    git: { isRepo: false, branch: "main", ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [] },
    gitCommitMsg: "",
    gitLogs: [],

    diagnostics: {},
    outputLogs: ["[Lube Code] Native C99 + Lube VM Workbench initialized."],

    terminals: [],
    activeTermId: "",

    extensions: [],
    activityContainers: [],
    secondaryContainers: [],
    builtinViews: [],
    customEditors: [],
    extTrees: {},
    extStatusItems: {},
    extContextKeys: {},
    activeContainerSubView: {},
    popularExtensions: [],
    marketplaceResults: [],
    extQuery: "",
    extReadmeCache: {},
    chatHistories: {},
    copilot: {
      loaded: false,
      account: "restimguay",
      sessions: [],
      sessionsExpanded: true,
      activeSessionId: "lcode-cop-" + Date.now(),
      turns: [],
      draft: "",
      attachments: [],
       activeFileDetached: false,
      popover: "", // "" | "mode" | "model" | "tools" | "suggest"
      suggestKind: "", // "/" | "@" | "#"
      suggestFilter: "",
      suggestIdx: 0,
      streamingId: "",
      enabledTools: {
        copilot_searchCodebase: true,
        copilot_readFile: true,
        copilot_applyPatch: true,
        copilot_findFiles: true,
        copilot_findTextInFiles: true,
        copilot_listDirectory: true,
        copilot_getErrors: true,
        copilot_readProjectStructure: true,
        copilot_getChangedFiles: true,
        copilot_searchWorkspaceSymbols: true,
        execution_subagent: true,
        search_subagent: true
      }
    },
    aiUi: {
      agyMode: "Planning",
      agyModel: "Gemini 2.5 Pro",
      copMode: "Agent",
      copModel: "Auto",
      claudePerm: "Auto-accept edits",
      claudeModel: "Opus 4.6",
      kimiModel: "K2.5 Thinking",
      ollamaModel: "qwen3:8b",
      ollamaThink: true,
      ollamaWeb: true,
      ollamaAuto: false
    },
    readyToEditReported: false,
    webviewGens: {},
    webviewRequested: {},

    debug: { active: false, paused: false, file: "", line: 0, stack: [], locals: [], breakpoints: {} },

    quickInput: null,
    ctxMenu: null,
    modalDialog: null,
    toasts: [],
    settingsModalOpen: false,
    settingsModalMaximized: false,
    settingsTocExpanded: {},
    settingsFilter: "",
    settingsCategory: "commonly_used",
    settingsScope: "user",

    hotCount: 0,
    lastHotFile: "ready",
    hotPulse: false
  };

  window.LCODE_STATE = S;

  function rpc(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return reject(new Error("WebSocket disconnected"));
      const id = reqSeq++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  window.lcodeRpc = rpc;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtDownloads(n) {
    n = Number(n) || 0;
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
    return n > 0 ? String(n) : "";
  }

  function notify(text, kind = "info") {
    const id = Date.now() + Math.random();
    S.toasts.push({ id, text, kind });
    renderOverlays();
    setTimeout(() => {
      S.toasts = S.toasts.filter(t => t.id !== id);
      renderOverlays();
    }, 3600);
  }
  window.lcodeNotify = notify;

  function logOutput(line) {
    const ts = new Date().toLocaleTimeString();
    S.outputLogs.push(`[${ts}] ${line}`);
    if (S.outputLogs.length > 500) S.outputLogs.shift();
    if (S.panelVisible && S.activePanelTab === "output") renderPanelBody();
  }

  function applyTheme(theme) {
    if (!theme) return;
    S.theme = theme;
    const root = document.documentElement;
    if (theme.colors) {
      for (const [k, v] of Object.entries(theme.colors)) {
        root.style.setProperty("--" + k.replace(/\./g, "-"), v);
      }
    }
    if (theme.tokens) {
      for (const [k, v] of Object.entries(theme.tokens)) {
        root.style.setProperty("--tok-" + k, v);
      }
    }
    const wb = document.getElementById("workbench");
    if (wb) wb.className = theme.isDark ? "vs-dark" : "vs-light";
    if (window.LCodeEditor && window.LCodeEditor.onThemeChanged) window.LCodeEditor.onThemeChanged(theme);
    if (window.LCodeTerminal && window.LCodeTerminal.onThemeChanged) window.LCodeTerminal.onThemeChanged(theme);
  }

  function applySettings(settings) {
    S.settings = Object.assign({}, S.settings, settings || {});
    const root = document.documentElement;
    const monoFam = S.settings["editor.fontFamily"] || "Menlo, Monaco, 'Courier New', monospace";
    const fontWeight = S.settings["editor.fontWeight"] || "400";
    const aliasing = S.settings["workbench.fontAliasing"] || "auto";
    root.style.setProperty("--vscode-mono", monoFam);
    root.style.setProperty("--editor-font-weight", String(fontWeight === "normal" ? "400" : fontWeight));
    root.style.setProperty("--editor-font-size", (S.settings["editor.fontSize"] || 13) + "px");
    root.style.setProperty("--editor-line-height", (S.settings["editor.lineHeight"] || 20) + "px");
    root.style.setProperty("--editor-tab-size", String(Math.max(1, Number(S.settings["editor.tabSize"] || 2))));
    root.classList.remove("font-aliasing-auto", "font-aliasing-default", "font-aliasing-antialiased", "font-aliasing-none");
    root.classList.add("font-aliasing-" + (["auto", "default", "antialiased", "none"].includes(aliasing) ? aliasing : "auto"));
    if (window.LCodeEditor && window.LCodeEditor.onSettingsChanged) window.LCodeEditor.onSettingsChanged();
  }

  function activeGroup() { return S.groups[S.activeGroupIdx] || S.groups[0]; }
  function activeTab(group = activeGroup()) { return group.tabs.find(t => t.id === group.activeTabId) || group.tabs[0] || null; }

  function saveSidebarScrollPositions() {
    const tScroll = document.getElementById("explorer-tree-scroll");
    if (tScroll) S.sidebarScrollTop = tScroll.scrollTop;
    const eiScroll = document.getElementById("ext-installed-scroll");
    if (eiScroll) S.extInstalledScrollTop = eiScroll.scrollTop;
    const emScroll = document.getElementById("ext-market-scroll");
    if (emScroll) S.extMarketScrollTop = emScroll.scrollTop;
  }

  function restoreSidebarScrollPositions() {
    const tScroll = document.getElementById("explorer-tree-scroll");
    if (tScroll) tScroll.scrollTop = S.sidebarScrollTop;
    const eiScroll = document.getElementById("ext-installed-scroll");
    if (eiScroll) eiScroll.scrollTop = S.extInstalledScrollTop;
    const emScroll = document.getElementById("ext-market-scroll");
    if (emScroll) emScroll.scrollTop = S.extMarketScrollTop;
  }

  function renderEditorGroupsHtml() {
    const parts = [];
    for (let idx = 0; idx < S.groups.length; idx++) {
      if (idx > 0) {
        parts.push(`<div class="sash-v editor-group-sash" data-gsash="${idx - 1}" title="Drag to resize split editors (double-click to reset)"></div>`);
      }
      parts.push(renderEditorGroupHtml(S.groups[idx], idx));
    }
    return parts.join("");
  }

  // Updates ONLY the Editor Groups + Status Bar without touching #wb-sidebar DOM or scrollTop!
  function renderCenterEditorsOnly() {
    const eg = document.getElementById("editor-groups-mount");
    if (!eg) {
      renderWorkbench();
      return;
    }
    const ae = document.activeElement;
    const keepOtherInput = !!(ae && ae !== document.body && !ae.closest("#editor-groups-mount") &&
      (ae.tagName === "INPUT" || (ae.tagName === "TEXTAREA" && !ae.classList.contains("lce-hidden-input"))));
    eg.innerHTML = renderEditorGroupsHtml();
    mountEditorsOnly();
    bindEditorGroupEvents();
    renderStatusBar();

    if (!keepOtherInput && !S.quickInput && !S.modalDialog && !S.ctxMenu) {
      const ni = document.querySelector(`#editor-mount-${S.activeGroupIdx} .lce-hidden-input`);
      if (ni) ni.focus({ preventScroll: true });
    }

    // Update selected highlight in Explorer in-place without scrolling or rebuilding!
    document.querySelectorAll("#wb-sidebar [data-tpath]").forEach(el => {
      el.classList.toggle("selected", el.dataset.tpath === S.selectedTreePath);
    });
    if (S.outlineExpanded) {
      const outBody = document.getElementById("explorer-outline-body");
      if (outBody) outBody.innerHTML = renderOutlineItemsHtml();
    }
    syncLiveWebviewBounds();
    if (!S.restoringSession) schedulePersistSession(60);
  }

  function findMatchingCustomEditor(filePath) {
    const base = (filePath || "").split("/").pop().toLowerCase();
    for (const ce of (S.customEditors || [])) {
      for (const sel of (ce.selector || [])) {
        const pat = String((sel && sel.filenamePattern) || "").toLowerCase();
        if (!pat) continue;
        if (pat.startsWith("*.") && base.endsWith(pat.slice(1))) return ce;
        if (pat === base) return ce;
      }
    }
    return null;
  }

  function normalizeWorkspacePath(relPath) {
    if (!relPath) return "";
    return (S.workspace && S.workspace !== "/" && relPath.startsWith(S.workspace + "/"))
      ? relPath.slice(S.workspace.length + 1)
      : relPath;
  }

  function resolveTargetGroupIdx(viewColumn) {
    const vc = Number(viewColumn || 0);
    if (vc === -2 || vc >= 1) {
      const targetIdx = Math.min(vc === -2 ? S.activeGroupIdx + 1 : vc - 1, 2);
      while (S.groups.length <= targetIdx) S.groups.push({ id: S.groups.length, tabs: [], activeTabId: "" });
      return targetIdx;
    }
    return S.activeGroupIdx;
  }

  async function openFile(relPath, opts = {}) {
    if (!relPath) return;
    const gIdx = opts.groupIdx != null ? opts.groupIdx : S.activeGroupIdx;
    const group = S.groups[gIdx] || S.groups[0];
    const normPath = normalizeWorkspacePath(relPath);

    if (!opts.forceText) {
      const ce = findMatchingCustomEditor(normPath);
      if (ce) {
        S.activeGroupIdx = gIdx;
        S.selectedTreePath = normPath;
        await rpc("customEditor.open", { extId: ce.extId, viewType: ce.viewType, filePath: normPath });
        return;
      }
    }

    if (!S.buffers[normPath]) {
      const res = await rpc("fs.read", { path: normPath });
      if (!res || !res.ok) {
        notify(res ? res.error : `Cannot open ${normPath}`, "error");
        return;
      }
      const lang = I.languageForFile(normPath);
      S.buffers[normPath] = {
        path: normPath,
        fullPath: res.fullPath,
        binary: !!res.binary,
        hex: res.hex || "",
        content: res.content || "",
        savedContent: res.content || "",
        language: lang,
        cursor: { line: opts.line || 1, col: opts.col || 1 },
        selections: [],
        scrollTop: 0,
        scrollLeft: 0,
        undoStack: [],
        redoStack: [],
        gitGutter: { added: [], modified: [], deleted: [] }
      };
      rpc("git.gutter", { file: normPath }).then(g => {
        if (S.buffers[normPath] && g) {
          S.buffers[normPath].gitGutter = g;
          if (window.LCodeEditor && window.LCodeEditor.refreshGutter) window.LCodeEditor.refreshGutter(normPath);
        }
      }).catch(() => {});
    } else if (opts.line) {
      const targetLine = Number(opts.line) || 1;
      const targetCol = Number(opts.col) || 1;
      S.buffers[normPath].cursor = { line: targetLine, col: targetCol };
      S.buffers[normPath].selections = [{ aLine: targetLine, aCol: targetCol, hLine: targetLine, hCol: targetCol }];
    }

    const tabId = "file:" + normPath;
    let existing = group.tabs.find(t => t.id === tabId);
    if (!existing) {
      if (opts.preview) {
        const prevIdx = group.tabs.findIndex(t => t.preview && !t.dirty);
        const newTab = { id: tabId, kind: "code", title: normPath.split("/").pop(), path: normPath, preview: true, dirty: false };
        if (prevIdx >= 0) group.tabs[prevIdx] = newTab;
        else group.tabs.push(newTab);
      } else {
        group.tabs.push({ id: tabId, kind: "code", title: normPath.split("/").pop(), path: normPath, preview: false, dirty: false });
      }
    } else if (!opts.preview) {
      existing.preview = false;
    }

    group.activeTabId = tabId;
    S.activeGroupIdx = gIdx;
    S.selectedTreePath = normPath;
    rpc("window.setTitle", { title: `${normPath.split("/").pop()} — ${S.workspaceName} — Lube Code` }).catch(() => {});
    if (!opts.fromHistory && S.navHistory[S.navIdx] !== normPath) {
      S.navHistory = S.navHistory.slice(0, S.navIdx + 1);
      S.navHistory.push(normPath);
      S.navIdx = S.navHistory.length - 1;
    }
    persistSession();
    renderCenterEditorsOnly();
    if (!S.quickInput && !S.modalDialog && !S.settingsModalOpen) focusActiveCodeEditor();
    const openedBuf = S.buffers[normPath];
    if (openedBuf && !openedBuf.binary) {
      rpc("ext.docSync", { kind: "docOpen", file: normPath, langId: openedBuf.language.id, content: openedBuf.content }).catch(() => {});
    }
    if (opts.line && window.LCodeEditor && window.LCodeEditor.revealLine) {
      window.LCodeEditor.revealLine(gIdx, opts.line, opts.col || 1);
    }
  }
  window.lcodeOpenFile = openFile;

  async function openExtensionDetailTab(ex) {
    const group = activeGroup();
    const tabId = "ext:" + ex.id;
    let t = group.tabs.find(x => x.id === tabId);
    if (!t) {
      t = { id: tabId, kind: "extension", title: `Extension: ${ex.displayName || ex.name}`, path: "", ext: ex };
      group.tabs.push(t);
    } else {
      t.ext = ex;
    }
    group.activeTabId = tabId;
    if (!ex.marketplace && !S.extReadmeCache[ex.id]) {
      rpc("ext.readme", { id: ex.id }).then(r => {
        if (r && r.readme) {
          S.extReadmeCache[ex.id] = r.readme;
          renderCenterEditorsOnly();
        }
      }).catch(() => {});
    }
    renderCenterEditorsOnly();
  }

  async function openDiffTab(file, staged = false) {
    const diff = await rpc("git.diff", { file, staged });
    const group = activeGroup();
    const tabId = `diff:${staged ? "staged:" : ""}${file}`;
    let t = group.tabs.find(x => x.id === tabId);
    const title = `${file.split("/").pop()} (${staged ? "Index" : "Working Tree"})`;
    if (!t) {
      t = { id: tabId, kind: "diff", title, path: file, diffData: diff };
      group.tabs.push(t);
    } else {
      t.diffData = diff;
      delete t.diffScrollTop;
    }
    group.activeTabId = tabId;
    renderCenterEditorsOnly();
  }

  async function openCompareFiles(leftPath, rightPath) {
    const [lRes, rRes] = await Promise.all([rpc("fs.read", { path: leftPath }), rpc("fs.read", { path: rightPath })]);
    const group = activeGroup();
    const tabId = `diff:${leftPath}<->${rightPath}`;
    const title = `${leftPath.split("/").pop()} ↔ ${rightPath.split("/").pop()}`;
    const diffData = { file: rightPath, original: lRes.content || "", modified: rRes.content || "" };
    const existing = group.tabs.find(x => x.id === tabId);
    if (existing) {
      existing.diffData = diffData;
      delete existing.diffScrollTop;
    } else {
      group.tabs.push({ id: tabId, kind: "diff", title, path: rightPath, diffData });
    }
    group.activeTabId = tabId;
    renderCenterEditorsOnly();
  }

  function openSpecialTab(kind, title) {
    const group = activeGroup();
    const tabId = "special:" + kind;
    if (!group.tabs.find(t => t.id === tabId)) {
      group.tabs.push({ id: tabId, kind, title, path: "" });
    }
    group.activeTabId = tabId;
    renderCenterEditorsOnly();
  }

  function openInputModal(message, defaultValue = "", placeholder = "", okLabel = "OK") {
    return new Promise((resolve) => {
      S.openMenuIdx = -1;
      S.ctxMenu = null;
      S.modalDialog = {
        severity: "info",
        message,
        isInput: true,
        inputValue: defaultValue,
        placeholder,
        actions: [okLabel],
        onResolve: (val) => resolve(val == null ? null : String(val))
      };
      renderOverlays();
    });
  }

  function openConfirmModal(message, detail = "", okLabel = "OK") {
    return new Promise((resolve) => {
      S.openMenuIdx = -1;
      S.ctxMenu = null;
      S.modalDialog = {
        severity: "warning",
        message,
        detail,
        actions: [okLabel],
        onResolve: (ok) => resolve(Boolean(ok))
      };
      renderOverlays();
    });
  }

  async function saveActiveFile(saveAs = false) {
    const tab = activeTab();
    if (!tab || tab.kind !== "code") return;
    const buf = S.buffers[tab.path];
    if (!buf) return;
    let targetPath = tab.path;
    if (saveAs || targetPath.startsWith("Untitled-")) {
      const entered = await openInputModal(
        "Save As (workspace-relative path):",
        targetPath.startsWith("Untitled-") ? "untitled.lube" : targetPath,
        "e.g. src/main.lube",
        "Save"
      );
      if (!entered || !entered.trim()) return;
      targetPath = entered.trim();
    }
    const res = await rpc("fs.write", { path: targetPath, content: buf.content });
    if (res && res.ok) {
      if (targetPath !== tab.path) {
        S.buffers[targetPath] = Object.assign({}, buf, { path: targetPath, savedContent: buf.content, language: I.languageForFile(targetPath) });
        delete S.buffers[tab.path];
        tab.path = targetPath;
        tab.id = "file:" + targetPath;
        tab.title = targetPath.split("/").pop();
        activeGroup().activeTabId = tab.id;
      } else {
        buf.savedContent = buf.content;
      }
      tab.dirty = false;
      tab.preview = false;
      rpc("ext.docSync", { kind: "docSave", file: targetPath, langId: (S.buffers[targetPath] && S.buffers[targetPath].language.id) || "plaintext", content: buf.content }).catch(() => {});
      refreshExplorerAndGit();
      renderCenterEditorsOnly();
    }
  }

  function closeTab(groupIdx, tabId) {
    const g = S.groups[groupIdx];
    if (!g) return;
    const idx = g.tabs.findIndex(t => t.id === tabId);
    if (idx < 0) return;
    const closed = g.tabs[idx];
    if (closed && closed.kind === "code" && closed.path && !closed.path.startsWith("Untitled-")) {
      S.closedTabsStack = (S.closedTabsStack || []).filter(p => p !== closed.path);
      S.closedTabsStack.push(closed.path);
      if (S.closedTabsStack.length > 30) S.closedTabsStack.shift();
    }
    if (closed && closed.kind === "webview-panel" && closed.panelId && liveWebviews.has(closed.panelId)) {
      const rec = liveWebviews.get(closed.panelId);
      if (rec && rec.iframe) rec.iframe.remove();
      liveWebviews.delete(closed.panelId);
    }
    g.tabs.splice(idx, 1);
    if (g.activeTabId === tabId) {
      const next = g.tabs[Math.min(idx, g.tabs.length - 1)];
      g.activeTabId = next ? next.id : "";
    }
    if (g.tabs.length === 0 && S.groups.length > 1) {
      S.groups.splice(groupIdx, 1);
      S.activeGroupIdx = 0;
    }
    persistSession();
    renderCenterEditorsOnly();
  }

  async function ensureTerminal() {
    if (S.terminals.length === 0) {
      const t = await rpc("term.create", { cols: 110, rows: 22 });
      S.terminals.push(t);
      S.activeTermId = t.id;
      if (window.LCodeTerminal && window.LCodeTerminal.attachSession) {
        window.LCodeTerminal.attachSession(t.id);
      }
    }
  }

  async function ensurePopularMarketplace() {
    if (S.popularExtensions.length > 0) return;
    try {
      const pop = await rpc("ext.popular");
      if (pop && pop.length) {
        S.popularExtensions = pop;
        if (S.activeActivity === "extensions") renderSidebar();
      }
    } catch (_) {}
  }

  async function refreshExplorerAndGit() {
    const expDirs = [...S.expandedDirs];
    const [tree, git, ...subTrees] = await Promise.all([
      rpc("fs.tree", { path: "", depth: 1 }),
      rpc("git.status"),
      ...expDirs.map(d => rpc("fs.tree", { path: d, depth: 1 }).catch(() => []))
    ]);
    S.tree = tree || [];
    expDirs.forEach((d, i) => { S.dirChildren[d] = subTrees[i] || []; });
    S.git = git || S.git;
    renderSidebar();
    renderStatusBar();
  }

  function updateActivityGitBadgeInPlace() {
    const cnt = (S.git.staged ? S.git.staged.length : 0) + (S.git.unstaged ? S.git.unstaged.length : 0) + (S.git.untracked ? S.git.untracked.length : 0);
    const scmBtn = document.querySelector('#wb-activitybar .ab-item[data-act="scm"]');
    if (!scmBtn) return;
    let badge = scmBtn.querySelector(".ab-badge");
    if (cnt > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "ab-badge";
        scmBtn.appendChild(badge);
      }
      badge.textContent = String(cnt);
    } else if (badge) {
      badge.remove();
    }
  }

  async function hydrateWorkspaceAfterPaint(targetWs) {
    if (!targetWs) return;
    try {
      const tree = await rpc("fs.tree", { path: "", depth: 1 });
      if (S.workspace !== targetWs) return;
      S.tree = tree || [];
      S.treeLoading = false;
      if (S.expandedDirs.size > 0) {
        const expDirs = [...S.expandedDirs];
        const subTrees = await Promise.all(expDirs.map(d => rpc("fs.tree", { path: d, depth: 1 }).catch(() => [])));
        if (S.workspace !== targetWs) return;
        expDirs.forEach((d, i) => { S.dirChildren[d] = subTrees[i] || []; });
      }
      if (S.sidebarVisible && S.activeActivity === "explorer") renderSidebar();
    } catch (_) {
      S.treeLoading = false;
    }

    try {
      const git = await rpc("git.status");
      if (S.workspace !== targetWs) return;
      S.git = git || S.git;
      updateActivityGitBadgeInPlace();
      renderStatusBar();
      if (S.sidebarVisible && (S.activeActivity === "explorer" || S.activeActivity === "scm")) renderSidebar();
    } catch (_) {}

    // Hydrate any remaining inactive restored tabs quietly in the background & prune files deleted on disk while closed
    try {
      let pruned = false;
      for (let gIdx = 0; gIdx < S.groups.length; gIdx++) {
        const grp = S.groups[gIdx];
        if (!grp) continue;
        for (const t of [...grp.tabs]) {
          if ((t.kind === "code" || t.kind === "markdown") && t.path && !t.path.startsWith("Untitled-") && !S.buffers[t.path]) {
            const ok = await ensureTabBufferLoaded(t.path);
            if (S.workspace !== targetWs) return;
            if (!ok && !t.dirty) {
              const idx = grp.tabs.findIndex(x => x.id === t.id);
              if (idx >= 0) {
                grp.tabs.splice(idx, 1);
                if (grp.activeTabId === t.id) {
                  const nxt = grp.tabs[Math.min(idx, grp.tabs.length - 1)];
                  grp.activeTabId = nxt ? nxt.id : "";
                }
                pruned = true;
              }
            }
          }
        }
      }
      if (pruned && S.workspace === targetWs) renderCenterEditorsOnly();
    } catch (_) {}
  }

  /* ---------------- Command Dispatcher ---------------- */
  async function execCommand(cmd, arg) {
    S.openMenuIdx = -1;
    if (typeof cmd === "string" && cmd.includes("?") && !cmd.startsWith("open_recent:")) {
      const qIdx = cmd.indexOf("?");
      const rawArgs = cmd.slice(qIdx + 1);
      cmd = cmd.slice(0, qIdx);
      if (arg === undefined && rawArgs) {
        try {
          const parsed = JSON.parse(decodeURIComponent(rawArgs));
          arg = Array.isArray(parsed) ? parsed[0] : parsed;
        } catch (_) {}
      }
    }
    if (typeof cmd === "string" && cmd.startsWith("open_recent:")) {
      const rp = cmd.slice(12);
      if (rp) {
        const r = await rpc("workspace.switch", { path: rp });
        if (r && r.ok === false) notify(r.error || "Could not open recent folder", "error");
      }
      return;
    }
    switch (cmd) {
      case "workbench.action.navigateBack":
        if (S.navIdx > 0) { S.navIdx--; openFile(S.navHistory[S.navIdx], { fromHistory: true }); }
        break;
      case "workbench.action.navigateForward":
        if (S.navIdx + 1 < S.navHistory.length) { S.navIdx++; openFile(S.navHistory[S.navIdx], { fromHistory: true }); }
        break;
      case "workbench.action.showCommands": openCommandPalette(">"); break;
      case "workbench.action.quickOpen": openQuickOpenFile(); break;
      case "workbench.action.gotoLine": openQuickInputLine(); break;
      case "workbench.action.gotoSymbol":
      case "workbench.action.showAllSymbols": openQuickSymbol(); break;
      case "workbench.action.selectTheme": openThemePicker(); break;
      case "workbench.action.openSettings":
        for (const grp of S.groups) {
          const sIdx = grp.tabs.findIndex(t => t.kind === "settings");
          if (sIdx >= 0) {
            grp.tabs.splice(sIdx, 1);
            if (grp.activeTabId === "special:settings") {
              grp.activeTabId = grp.tabs[0] ? grp.tabs[0].id : "";
            }
          }
        }
        S.settingsModalOpen = true;
        renderWorkbench();
        setTimeout(() => { const si = document.getElementById("settings-search-input"); if (si) si.focus(); }, 15);
        break;
      case "workbench.action.openSettingsJson":
        S.settingsModalOpen = false;
        openSettingsJsonBuffer();
        renderOverlays();
        break;
      case "workbench.action.openGlobalKeybindings": openSpecialTab("keybindings", "Keyboard Shortcuts"); break;
      case "workbench.action.openWalkthrough": openSpecialTab("welcome", "Welcome"); break;
      case "workbench.action.files.newUntitledFile": {
        if (S.agentsWindowMode) {
          S.agentsWindowMode = false;
          renderWorkbench();
        }
        let n = 1;
        while (S.buffers[`Untitled-${n}`]) n++;
        const name = `Untitled-${n}`;
        S.buffers[name] = {
          path: name, fullPath: name, binary: false, content: "", savedContent: "",
          language: { id: "lube", label: "Lube" }, cursor: { line: 1, col: 1 },
          selections: [{ aLine: 1, aCol: 1, hLine: 1, hCol: 1 }],
          scrollTop: 0, scrollLeft: 0, undoStack: [], redoStack: [], gitGutter: {}
        };
        const g = activeGroup();
        g.tabs.push({ id: "file:" + name, kind: "code", title: name, path: name, preview: false, dirty: true });
        g.activeTabId = "file:" + name;
        renderCenterEditorsOnly();
        focusActiveCodeEditor();
        break;
      }
      case "explorer.newFile": {
        const p = await openInputModal("New File path (relative to workspace):", "", "e.g. src/new_file.lube", "Create File");
        if (p && p.trim()) {
          const clean = p.trim();
          await rpc("fs.create", { path: clean, isDir: false, content: "" });
          await refreshExplorerAndGit();
          await openFile(clean, { preview: false });
        }
        break;
      }
      case "explorer.newFolder": {
        const p = await openInputModal("New Folder path (relative to workspace):", "", "e.g. src/utils", "Create Folder");
        if (p && p.trim()) {
          await rpc("fs.create", { path: p.trim(), isDir: true });
          await refreshExplorerAndGit();
        }
        break;
      }
      case "workbench.files.action.collapseExplorerFolders":
        S.expandedDirs.clear();
        S.sidebarScrollTop = 0;
        renderSidebar();
        break;
      case "workbench.action.files.openFolder": {
        await rpc("dialog.openFolder");
        break;
      }
      case "workbench.action.files.openFileFolder": {
        const res = await rpc("dialog.openFile");
        if (Array.isArray(res)) {
          for (const f of res) await openFile(f);
        } else if (res && res.kind === "files" && Array.isArray(res.files)) {
          for (const f of res.files) await openFile(f);
        }
        break;
      }
      case "workbench.action.openRecent": openRecentPicker(); break;
      case "workbench.action.files.save": await saveActiveFile(false); break;
      case "workbench.action.files.saveAs": await saveActiveFile(true); break;
      case "workbench.action.files.saveAll":
        for (const g of S.groups) {
          for (const t of g.tabs) {
            if (t.kind === "code" && t.dirty && S.buffers[t.path] && !t.path.startsWith("Untitled-")) {
              await rpc("fs.write", { path: t.path, content: S.buffers[t.path].content });
              S.buffers[t.path].savedContent = S.buffers[t.path].content;
              t.dirty = false;
            }
          }
        }
        refreshExplorerAndGit();
        renderCenterEditorsOnly();
        break;
      case "workbench.action.files.revert": {
        const t = activeTab();
        if (t && t.kind === "code" && !t.path.startsWith("Untitled-")) {
          delete S.buffers[t.path]; t.dirty = false; openFile(t.path);
        }
        break;
      }
      case "workbench.action.closeActiveEditor": {
        const t = activeTab();
        if (t) closeTab(S.activeGroupIdx, t.id);
        break;
      }
      case "workbench.action.closeAllEditors":
        S.groups = [{ id: 0, tabs: [], activeTabId: "" }];
        S.activeGroupIdx = 0;
        renderCenterEditorsOnly();
        break;
      case "workbench.action.nextEditor":
      case "workbench.action.previousEditor": {
        const g = activeGroup();
        if (g && g.tabs && g.tabs.length > 1) {
          const curIdx = Math.max(0, g.tabs.findIndex(t => t.id === g.activeTabId));
          const delta = cmd === "workbench.action.nextEditor" ? 1 : -1;
          const nextTab = g.tabs[(curIdx + delta + g.tabs.length) % g.tabs.length];
          if (nextTab) {
            g.activeTabId = nextTab.id;
            if (nextTab.path) S.selectedTreePath = nextTab.path;
            persistSession();
            renderCenterEditorsOnly();
            renderStatusBar();
          }
        }
        break;
      }
      case "workbench.action.minimizeWindow": await rpc("window.action", { action: "minimize" }); break;
      case "workbench.action.zoomWindow": await rpc("window.action", { action: "zoom" }); break;
      case "workbench.action.toggleFullScreen": await rpc("window.action", { action: "fullscreen" }); break;
      case "workbench.action.tileWindowLeft": await rpc("window.action", { action: "tileLeft" }); break;
      case "workbench.action.tileWindowRight": await rpc("window.action", { action: "tileRight" }); break;
      case "workbench.action.maximizeWindow": await rpc("window.action", { action: "maximize" }); break;
      case "workbench.action.centerWindow": await rpc("window.action", { action: "center" }); break;
      case "workbench.action.bringAllToFront": await rpc("window.action", { action: "front" }); break;
      case "workbench.action.newWindow": {
        const r = await rpc("window.newWindow");
        if (r && r.webOnly) window.open(location.origin + "/?empty=1", "_blank");
        break;
      }
      case "workbench.action.closeWindow": {
        const r = await rpc("window.action", { action: "close" });
        if (!r || !r.ok) window.close();
        break;
      }
      case "workbench.action.switchWindow": openSwitchWindowPicker(); break;
      case "workbench.action.splitEditor": {
        if (S.agentsWindowMode) {
          toggleAgentsSplitPane();
          break;
        }
        if (S.groups.length < 2) {
          const cur = activeTab();
          const tabsCopy = cur ? [Object.assign({}, cur)] : [];
          S.groups.push({ id: 1, tabs: tabsCopy, activeTabId: cur ? cur.id : "" });
          S.activeGroupIdx = 1;
        } else {
          S.activeGroupIdx = (S.activeGroupIdx + 1) % S.groups.length;
        }
        renderCenterEditorsOnly();
        break;
      }
      case "workbench.action.joinTwoGroups":
        if (S.groups.length > 1) {
          for (const t of S.groups[1].tabs) {
            if (!S.groups[0].tabs.find(x => x.id === t.id)) S.groups[0].tabs.push(t);
          }
          S.groups.pop();
          S.activeGroupIdx = 0;
          renderCenterEditorsOnly();
        }
        break;
      case "markdown.showPreview": {
        const t = activeTab();
        if (t && t.kind === "code") {
          if (S.groups.length < 2) S.groups.push({ id: 1, tabs: [], activeTabId: "" });
          const g = S.groups[1];
          const pid = "md:" + t.path;
          if (!g.tabs.find(x => x.id === pid)) g.tabs.push({ id: pid, kind: "markdown", title: "Preview " + t.title, path: t.path });
          g.activeTabId = pid;
          renderCenterEditorsOnly();
        }
        break;
      }
      case "workbench.view.explorer": S.activeActivity = "explorer"; S.sidebarVisible = true; renderWorkbench(); break;
      case "workbench.view.search":
      case "workbench.action.findInFiles":
      case "workbench.action.replaceInFiles":
        S.activeActivity = "search"; S.sidebarVisible = true; renderWorkbench();
        setTimeout(() => { const inp = document.getElementById("global-search-input"); if (inp) inp.focus(); }, 20);
        break;
      case "workbench.view.scm": S.activeActivity = "scm"; S.sidebarVisible = true; refreshExplorerAndGit(); renderWorkbench(); break;
      case "workbench.view.debug": S.activeActivity = "debug"; S.sidebarVisible = true; renderWorkbench(); break;
      case "workbench.view.extensions":
        S.activeActivity = "extensions"; S.sidebarVisible = true; ensurePopularMarketplace(); renderWorkbench(); break;
      case "workbench.action.toggleSidebarVisibility":
        if (S.agentsWindowMode) { S.agentsRailVisible = !S.agentsRailVisible; renderWorkbench(); break; }
        S.sidebarVisible = !S.sidebarVisible;
        renderWorkbench();
        break;
      case "workbench.action.toggleAuxiliaryBar":
        if (S.agentsWindowMode) { toggleAgentsSplitPane(); break; }
        S.auxVisible = !S.auxVisible;
        renderWorkbench();
        break;
      case "workbench.panel.chat.view.copilot.focus":
      case "github.copilot.toggleChat":
        if (S.auxVisible && S.auxMode === "copilot") {
          S.auxVisible = false;
        } else {
          S.auxMode = "copilot";
          S.auxVisible = true;
        }
        renderWorkbench();
        break;
      case "antigravity.panel.focus":
      case "antigravity.toggleChatFocus":
        if (isRealExtWebviewInstalled("google.google-antigravity")) {
          focusExtensionContainerById("google.google-antigravity");
          await ensureExtWebviewReady("google.google-antigravity", "antigravity.panel");
        } else {
          S.activeActivity = "extvc:antigravity-sidebar";
          S.sidebarVisible = true;
          renderWorkbench();
        }
        break;
      case "antigravity.startNewConversation":
        if (isRealExtWebviewInstalled("google.google-antigravity")) {
          focusExtensionContainerById("google.google-antigravity");
          await ensureExtWebviewReady("google.google-antigravity", "antigravity.panel");
          await rpc("command.exec", { command: "antigravity.startNewConversation", extId: "google.google-antigravity", args: [] }).catch(() => {});
        } else {
          S.chatHistories["antigravity-sidebar"] = [];
          S.activeActivity = "extvc:antigravity-sidebar";
          S.sidebarVisible = true;
          renderWorkbench();
        }
        break;
      case "antigravity.addFileToChat":
      case "antigravity.insertSnippet": {
        const cur = activeTab();
        if (isRealExtWebviewInstalled("google.google-antigravity")) {
          focusExtensionContainerById("google.google-antigravity");
          await ensureExtWebviewReady("google.google-antigravity", "antigravity.panel");
          if (cur && cur.kind === "code" && cur.path && window.LCodeEditor && window.LCodeEditor.syncSelection) {
            await window.LCodeEditor.syncSelection(S.activeGroupIdx);
          }
          await rpc("command.exec", { command: cmd, extId: "google.google-antigravity", args: [] }).catch(() => {});
        } else {
          S.activeActivity = "extvc:antigravity-sidebar";
          S.sidebarVisible = true;
          pushAgentMessage("antigravity-sidebar", "Antigravity", "user", cur && cur.path ? `Added @${cur.path} to Antigravity context.` : "Opened Antigravity chat.");
          renderWorkbench();
        }
        break;
      }
      case "inlineChat.start":
      case "workbench.action.quickchat.toggle": {
        const cur = activeTab();
        if (cur && cur.kind === "code" && window.LCodeEditor && window.LCodeEditor.execCommand) {
          if (window.LCodeEditor.execCommand(S.activeGroupIdx, "inlineChat.start")) break;
        }
        execCommand("workbench.panel.chat.view.copilot.focus");
        break;
      }
      case "editor.action.quickFix": {
        if (window.LCodeEditor && window.LCodeEditor.execCommand) {
          window.LCodeEditor.execCommand(S.activeGroupIdx, "editor.action.quickFix");
        }
        break;
      }
      case "workbench.action.toggleActivityBarVisibility": S.activityBarVisible = !S.activityBarVisible; renderWorkbench(); break;
      case "workbench.action.toggleStatusbarVisibility": S.statusBarVisible = !S.statusBarVisible; renderWorkbench(); break;
      case "workbench.action.openAgentsWindow": {
        if (S.agentsWindowMode && !(new URLSearchParams(location.search).get("agents") === "1")) {
          S.agentsWindowMode = false;
          renderWorkbench();
          break;
        }
        try {
          const res = await rpc("window.openAgents");
          if (res && res.webOnly) {
            S.agentsWindowMode = !S.agentsWindowMode;
            renderWorkbench();
          }
        } catch (_) {
          S.agentsWindowMode = !S.agentsWindowMode;
          renderWorkbench();
        }
        break;
      }
      case "workbench.action.focusEditorWindow": {
        const isDedicatedWin = new URLSearchParams(location.search).get("agents") === "1";
        if (isDedicatedWin) {
          try {
            const res = await rpc("window.focusEditor");
            if (res && res.webOnly) {
              S.agentsWindowMode = false;
              renderWorkbench();
            }
          } catch (_) {
            S.agentsWindowMode = false;
            renderWorkbench();
          }
        } else {
          S.agentsWindowMode = false;
          renderWorkbench();
        }
        break;
      }
      case "workbench.action.toggleZenMode":
        S.zenMode = !S.zenMode;
        S.sidebarVisible = !S.zenMode;
        S.activityBarVisible = !S.zenMode;
        S.statusBarVisible = !S.zenMode;
        if (S.zenMode) S.panelVisible = false;
        renderWorkbench();
        break;
      case "workbench.action.togglePanel":
        S.panelVisible = !S.panelVisible;
        if (S.panelVisible && S.activePanelTab === "terminal") await ensureTerminal();
        renderWorkbench();
        break;
      case "workbench.action.terminal.toggleTerminal":
        if (S.panelVisible && S.activePanelTab === "terminal") S.panelVisible = false;
        else { S.panelVisible = true; S.activePanelTab = "terminal"; await ensureTerminal(); }
        renderWorkbench();
        break;
      case "workbench.action.terminal.new": {
        S.panelVisible = true;
        S.activePanelTab = "terminal";
        const t = await rpc("term.create", { cols: 110, rows: 22 });
        S.terminals.push(t);
        S.activeTermId = t.id;
        renderWorkbench();
        break;
      }
      case "workbench.action.terminal.split": {
        S.panelVisible = true;
        S.activePanelTab = "terminal";
        await ensureTerminal();
        const t = await rpc("term.create", { cols: 60, rows: 22 });
        S.terminals.push(t);
        S.splitTermId = t.id;
        renderWorkbench();
        break;
      }
      case "workbench.action.terminal.clear":
        if (window.LCodeTerminal && window.LCodeTerminal.clear && S.activeTermId) window.LCodeTerminal.clear(S.activeTermId);
        break;
      case "workbench.action.terminal.kill":
        if (S.splitTermId) {
          const killId = S.splitTermId;
          S.splitTermId = "";
          await rpc("term.close", { id: killId });
          S.terminals = S.terminals.filter(t => t.id !== killId);
          renderWorkbench();
        } else if (S.activeTermId) {
          await rpc("term.close", { id: S.activeTermId });
          S.terminals = S.terminals.filter(t => t.id !== S.activeTermId);
          S.activeTermId = S.terminals[0] ? S.terminals[0].id : "";
          renderWorkbench();
        }
        break;
      case "workbench.actions.view.problems": S.panelVisible = true; S.activePanelTab = "problems"; renderWorkbench(); break;
      case "workbench.action.output.toggleOutput": S.panelVisible = true; S.activePanelTab = "output"; renderWorkbench(); break;
      case "workbench.debug.action.toggleRepl": S.panelVisible = true; S.activePanelTab = "debug_console"; renderWorkbench(); break;
      case "editor.action.toggleMinimap": await updateSetting("editor.minimap.enabled", !S.settings["editor.minimap.enabled"]); break;
      case "editor.action.toggleWordWrap": await updateSetting("editor.wordWrap", S.settings["editor.wordWrap"] === "on" ? "off" : "on"); break;
      case "workbench.action.toggleAutoSave":
        await updateSetting("files.autoSave", S.settings["files.autoSave"] === "afterDelay" ? "off" : "afterDelay");
        notify(`Auto Save: ${S.settings["files.autoSave"] === "afterDelay" ? "ON" : "OFF"}`);
        break;
      case "workbench.action.zoomIn":
        setZoom(Math.min(1.5, (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--zoom-scale")) || 1) + 0.08));
        break;
      case "workbench.action.zoomOut":
        setZoom(Math.max(0.75, (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--zoom-scale")) || 1) - 0.08));
        break;
      case "workbench.action.zoomReset": setZoom(1); break;
      case "lube.runFile":
      case "workbench.action.debug.run": {
        const t = activeTab();
        if (t && t.kind === "code") {
          await saveActiveFile(false);
          S.panelVisible = true; S.activePanelTab = "terminal";
          await ensureTerminal();
          renderWorkbench();
          const cmdLine = t.path.endsWith(".lube")
            ? `/Volumes/1tb_External/dev/lube/lube "${t.path}"\r`
            : t.path.endsWith(".js") ? `node "${t.path}"\r` : `echo "Running ${t.path}"\r`;
          rpc("term.input", { id: S.activeTermId, data: cmdLine });
        }
        break;
      }
      case "lube.runFileHot": {
        const t = activeTab();
        if (t && t.kind === "code" && t.path.endsWith(".lube")) {
          await saveActiveFile(false);
          S.panelVisible = true; S.activePanelTab = "terminal";
          await ensureTerminal();
          renderWorkbench();
          rpc("term.input", { id: S.activeTermId, data: `/Volumes/1tb_External/dev/lube/lube --hot "${t.path}"\r` });
        }
        break;
      }
      case "lube.buildFile":
      case "workbench.action.tasks.build": {
        S.panelVisible = true; S.activePanelTab = "terminal";
        await ensureTerminal();
        renderWorkbench();
        const t = activeTab();
        if (t && t.kind === "code" && t.path.endsWith(".lube")) {
          const outName = t.title.replace(/\.lube$/, "");
          rpc("term.input", { id: S.activeTermId, data: `/Volumes/1tb_External/dev/lube/lube --build "${t.path}" -o "${outName}"\r` });
        } else {
          rpc("term.input", { id: S.activeTermId, data: `make\r` });
        }
        break;
      }
      case "workbench.action.showAboutDialog":
        notify(`Lube Code v${S.version} — 100% from scratch in Lube + Pure C99 (macOS arm64, No Electron).`);
        break;
      case "workbench.action.debug.start": {
        let t = activeTab();
        let fp = (t && t.kind === "code" && t.path.endsWith(".lube")) ? t.path : "src/cli.lube";
        const bps = (S.debug.breakpoints && S.debug.breakpoints[fp]) || [];
        S.activeActivity = "debug";
        S.sidebarVisible = true;
        S.panelVisible = true;
        S.activePanelTab = "debug_console";
        const st = await rpc("debug.start", { file: fp, breakpoints: bps });
        S.debug = Object.assign(S.debug, st);
        renderWorkbench();
        break;
      }
      case "workbench.action.debug.stepOver": await rpc("debug.step", { action: "stepOver" }); break;
      case "workbench.action.debug.stepInto": await rpc("debug.step", { action: "stepInto" }); break;
      case "workbench.action.debug.stepOut": await rpc("debug.step", { action: "stepOut" }); break;
      case "workbench.action.debug.continue": await rpc("debug.step", { action: "continue" }); break;
      case "workbench.action.debug.stop": {
        const st = await rpc("debug.stop");
        S.debug = Object.assign(S.debug, st);
        renderWorkbench();
        break;
      }
      case "workbench.extensions.action.installVSIX": {
        const r = await rpc("ext.installVsixDialog");
        if (r && r.ok) {
          S.extensions = r.extensions || S.extensions;
          notify(`Installed VSIX: ${r.info.id} v${r.info.version}`);
          renderWorkbench();
        }
        break;
      }
      case "workbench.action.toggleMenuBar":
        S.menuBarVisible = S.menuBarVisible === false;
        renderWorkbench();
        break;
      case "workbench.action.reopenClosedEditor": {
        const lastClosed = S.closedTabsStack && S.closedTabsStack.pop();
        if (lastClosed) await openFile(lastClosed, { preview: false });
        else notify("No closed editor to reopen");
        break;
      }
      case "workbench.action.clearRecentFiles":
        S.recent = [];
        await rpc("recent.clear").catch(() => {});
        notify("Cleared recently opened workspaces");
        renderWorkbench();
        break;
      case "workbench.action.closeFolder":
        await rpc("workspace.close").catch(() => {});
        break;
      case "copyFilePath": {
        const cur = activeTab();
        if (cur && cur.path) {
          const full = cur.path.startsWith("/") || !S.workspace ? cur.path : `${S.workspace}/${cur.path}`;
          writeClipboardText(full);
          notify(`Copied path: ${full}`);
        }
        break;
      }
      case "copyRelativeFilePath": {
        const cur = activeTab();
        if (cur && cur.path) {
          writeClipboardText(cur.path);
          notify(`Copied relative path: ${cur.path}`);
        }
        break;
      }
      case "workbench.action.editorLayoutSingle":
        while (S.groups.length > 1) {
          const extra = S.groups.pop();
          for (const t of extra.tabs) {
            if (!S.groups[0].tabs.some(x => x.id === t.id)) S.groups[0].tabs.push(t);
          }
        }
        S.activeGroupIdx = 0;
        renderCenterEditorsOnly();
        break;
      case "workbench.action.editorLayoutTwoColumns":
      case "workbench.action.splitEditorLeft":
      case "workbench.action.splitEditorUp":
      case "workbench.action.splitEditorDown":
      case "workbench.action.splitEditorInGroup":
        await execCommand("workbench.action.splitEditor");
        break;
      case "workbench.action.editorLayoutThreeColumns":
        while (S.groups.length < 3) {
          const cur = activeTab();
          S.groups.push({ id: S.groups.length, tabs: cur ? [Object.assign({}, cur)] : [], activeTabId: cur ? cur.id : "" });
        }
        renderCenterEditorsOnly();
        break;
      case "workbench.action.focusFirstEditorGroup":
      case "workbench.action.focusSecondEditorGroup":
      case "workbench.action.focusThirdEditorGroup":
      case "workbench.action.focusFourthEditorGroup":
      case "workbench.action.focusFifthEditorGroup": {
        const map = {
          "workbench.action.focusFirstEditorGroup": 0,
          "workbench.action.focusSecondEditorGroup": 1,
          "workbench.action.focusThirdEditorGroup": 2,
          "workbench.action.focusFourthEditorGroup": 3,
          "workbench.action.focusFifthEditorGroup": 4
        };
        const want = map[cmd] || 0;
        if (want < S.groups.length) {
          S.activeGroupIdx = want;
          renderCenterEditorsOnly();
        }
        break;
      }
      case "workbench.action.focusNextGroup":
      case "workbench.action.focusRightGroup":
      case "workbench.action.focusBelowGroup":
        if (S.groups.length > 1) { S.activeGroupIdx = (S.activeGroupIdx + 1) % S.groups.length; renderCenterEditorsOnly(); }
        break;
      case "workbench.action.focusPreviousGroup":
      case "workbench.action.focusLeftGroup":
      case "workbench.action.focusAboveGroup":
        if (S.groups.length > 1) { S.activeGroupIdx = (S.activeGroupIdx - 1 + S.groups.length) % S.groups.length; renderCenterEditorsOnly(); }
        break;
      case "workbench.action.moveEditorToNewWindow":
      case "workbench.action.copyEditorToNewWindow":
        await rpc("window.newWindow");
        break;
      case "workbench.action.terminal.runActiveFile":
        await execCommand("lube.runFile");
        break;
      case "workbench.action.terminal.runSelectedText": {
        const selText = (window.LCodeEditor && window.LCodeEditor.getSelectedText)
          ? window.LCodeEditor.getSelectedText(S.activeGroupIdx) : "";
        if (selText) {
          S.panelVisible = true; S.activePanelTab = "terminal";
          await ensureTerminal();
          renderWorkbench();
          rpc("term.input", { id: S.activeTermId, data: selText.replace(/\r?\n$/, "") + "\r" });
        }
        break;
      }
      case "workbench.action.terminal.newInNewWindow":
        await execCommand("workbench.action.terminal.new");
        break;
      case "undo":
      case "redo":
      case "editor.action.clipboardCopyAction":
      case "editor.action.clipboardCutAction":
      case "editor.action.clipboardPasteAction":
      case "editor.action.selectAll":
        await handleGlobalEditCommand(cmd);
        break;
      case "workbench.action.openLicenseUrl":
        await openFile("LICENSE").catch(() => notify("MIT License © 2026 Lube Language Contributors"));
        break;
      case "update.showCurrentReleaseNotes":
      case "lube.openDocs":
        await openFile("README.md").catch(() => {});
        break;
      case "workbench.action.openWalkthrough":
      case "welcome.showAllWalkthroughs":
        openSpecialTab("welcome", "Welcome");
        break;
      case "workbench.action.openOnlineServicesSettings":
      case "workbench.action.openTelemetrySettings":
      case "workbench.profiles.actions.manageProfiles":
        S.settingsModalOpen = true;
        renderOverlays();
        break;
      case "workbench.action.reloadWindow": location.reload(); break;
      case "workbench.action.installCommandLine": {
        const res = await rpc("cli.installPath");
        if (res && res.ok) notify(`Shell command 'lcode' installed to ${(res.paths || []).join(", ")}`);
        else notify("Could not link 'lcode' onto PATH", "error");
        break;
      }
      case "workbench.action.uninstallCommandLine": {
        const res = await rpc("cli.uninstallPath");
        if (res && res.ok) notify(`Removed 'lcode' from ${(res.removed || []).join(", ") || "PATH"}`);
        break;
      }
      default: {
        const edRes = (window.LCodeEditor && window.LCodeEditor.execCommand)
          ? window.LCodeEditor.execCommand(S.activeGroupIdx, cmd, arg) : false;
        if (edRes) {
          if (typeof edRes.then === "function") await edRes;
          return;
        }
        try { await rpc("command.exec", { command: cmd, args: arg ? [arg] : [] }); } catch (_) { notify(`Executed: ${cmd}`); }
        break;
      }
    }
  }
  window.lcodeExec = execCommand;

  function writeClipboardText(text) {
    const str = String(text ?? "");
    window._lcodeClipboardText = str;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(str).catch(() => {});
    }
    rpc("clipboard.set", { text: str }).catch(() => {});
  }

  async function readClipboardText() {
    try {
      const nativeTxt = await rpc("clipboard.get");
      if (typeof nativeTxt === "string" && nativeTxt.length > 0) return nativeTxt;
    } catch (_) {}
    if (navigator.clipboard && navigator.clipboard.readText) {
      try {
        const webTxt = await navigator.clipboard.readText();
        if (typeof webTxt === "string" && webTxt.length > 0) return webTxt;
      } catch (_) {}
    }
    return typeof window._lcodeClipboardText === "string" ? window._lcodeClipboardText : "";
  }
  window.lcodeClipboard = { read: readClipboardText, write: writeClipboardText };

  async function handleGlobalEditCommand(cmd) {
    let doc = document;
    let ae = document.activeElement;
    if (ae && ae.tagName === "IFRAME") {
      try {
        if (ae.contentDocument) {
          doc = ae.contentDocument;
          ae = doc.activeElement;
        }
      } catch (_) {}
    }

    const isUiTextField = ae && !ae.classList.contains("lce-hidden-input") && !ae.classList.contains("lct-input") && (
      (ae.tagName === "INPUT" && /^(text|search|url|tel|password|email|number)$/i.test(ae.type || "text")) ||
      ae.tagName === "TEXTAREA"
    );
    if (isUiTextField) {
      const st = ae.selectionStart ?? 0;
      const en = ae.selectionEnd ?? 0;
      if (cmd === "editor.action.selectAll") { ae.select(); return true; }
      if (cmd === "editor.action.clipboardCopyAction") {
        if (en > st) writeClipboardText(ae.value.slice(st, en));
        return true;
      }
      if (cmd === "editor.action.clipboardCutAction") {
        if (en > st && !ae.readOnly && !ae.disabled) {
          writeClipboardText(ae.value.slice(st, en));
          ae.setRangeText("", st, en, "end");
          ae.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return true;
      }
      if (cmd === "editor.action.clipboardPasteAction") {
        const txt = await readClipboardText();
        if (txt && !ae.readOnly && !ae.disabled) {
          const pSt = ae.selectionStart ?? ae.value.length;
          const pEn = ae.selectionEnd ?? ae.value.length;
          ae.setRangeText(txt, pSt, pEn, "end");
          ae.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return true;
      }
      if (cmd === "undo" || cmd === "redo") {
        let ok = false;
        try { ok = doc.execCommand(cmd); } catch (_) {}
        if (!ok) await rpc("window.action", { action: "nativeEdit:" + cmd }).catch(() => {});
        return true;
      }
    }

    if (ae && ae.isContentEditable) {
      if (cmd === "editor.action.clipboardCopyAction" || cmd === "editor.action.clipboardCutAction") {
        const sel = (doc.getSelection && doc.getSelection().toString()) || "";
        if (sel) writeClipboardText(sel);
        if (cmd === "editor.action.clipboardCutAction") { try { doc.execCommand("delete"); } catch (_) {} }
        return true;
      }
      if (cmd === "editor.action.clipboardPasteAction") {
        const txt = await readClipboardText();
        if (txt) { try { doc.execCommand("insertText", false, txt); } catch (_) {} }
        return true;
      }
      try { doc.execCommand(cmd === "editor.action.selectAll" ? "selectAll" : cmd); } catch (_) {}
      return true;
    }

    if (ae && (ae.classList.contains("lct-input") || (ae.closest && ae.closest(".lct-wrap")))) {
      const sel = (doc.getSelection && doc.getSelection().toString()) || "";
      if (cmd === "editor.action.clipboardCopyAction" && sel) {
        writeClipboardText(sel);
        return true;
      }
      if (cmd === "editor.action.clipboardPasteAction") {
        const txt = await readClipboardText();
        if (txt && window.LCodeTerminal && window.LCodeTerminal.pasteText) window.LCodeTerminal.pasteText(txt);
        return true;
      }
      if (cmd === "editor.action.selectAll") {
        const scr = document.querySelector("#terminal-host .lct-screen");
        if (scr && doc.getSelection) {
          const r = doc.createRange();
          r.selectNodeContents(scr);
          const s = doc.getSelection();
          s.removeAllRanges();
          s.addRange(r);
        }
        return true;
      }
    }

    const domSel = (doc.getSelection && doc.getSelection().toString()) || "";
    const inEditorInput = ae && (ae.classList.contains("lce-hidden-input") || ae.classList.contains("lce-scroller"));
    if (cmd === "editor.action.clipboardCopyAction" && domSel && !inEditorInput) {
      writeClipboardText(domSel);
      return true;
    }

    const cur = activeTab();
    if (cmd === "editor.action.selectAll" && cur && cur.kind === "diff" && !inEditorInput) {
      const diffPane = document.querySelector(`#editor-mount-${S.activeGroupIdx} #diff-right`) ||
                       document.querySelector(`#editor-mount-${S.activeGroupIdx} .diff-container`);
      if (diffPane && doc.getSelection) {
        const r = doc.createRange();
        r.selectNodeContents(diffPane);
        const s = doc.getSelection();
        s.removeAllRanges();
        s.addRange(r);
        return true;
      }
    }

    if (doc === document && window.LCodeEditor && window.LCodeEditor.execCommand) {
      const edRes = window.LCodeEditor.execCommand(S.activeGroupIdx, cmd);
      if (edRes) {
        if (typeof edRes.then === "function") await edRes;
        return true;
      }
    }
    if (doc !== document) {
      const nativeMap = {
        "undo": "undo",
        "redo": "redo",
        "editor.action.clipboardCopyAction": "copy",
        "editor.action.clipboardCutAction": "cut",
        "editor.action.clipboardPasteAction": "paste",
        "editor.action.selectAll": "selectAll"
      };
      if (nativeMap[cmd]) await rpc("window.action", { action: "nativeEdit:" + nativeMap[cmd] }).catch(() => {});
    }
    return false;
  }

  function setZoom(z) { document.documentElement.style.setProperty("--zoom-scale", String(Number(z.toFixed(2)))); }

  async function updateSetting(key, value) {
    S.settings[key] = value;
    applySettings(S.settings);
    await rpc("settings.update", { key, value });
    renderWorkbench();
  }

  async function openSettingsJsonBuffer() {
    const p = "settings.json (User)";
    S.buffers[p] = {
      path: p, fullPath: p, binary: false,
      content: JSON.stringify(S.settings, null, 2),
      savedContent: JSON.stringify(S.settings, null, 2),
      language: { id: "json", label: "JSON" },
      cursor: { line: 1, col: 1 }, selections: [], scrollTop: 0, undoStack: [], redoStack: [], gitGutter: {}
    };
    const g = activeGroup();
    if (!g.tabs.find(t => t.id === "file:" + p)) {
      g.tabs.push({ id: "file:" + p, kind: "code", title: p, path: p, preview: false, dirty: false });
    }
    g.activeTabId = "file:" + p;
    renderCenterEditorsOnly();
  }

  /* ---------------- Quick Input / Command Palette / Theme Picker ---------------- */
  function openCommandPalette(prefix = ">") {
    const items = S.commands.map(c => ({ label: c.title, detail: c.command, kb: c.keybinding || "", command: c.command }));
    S.quickInput = {
      mode: "commands", placeholder: "Type the name of a command to run...", query: prefix,
      allItems: items, items, selectedIdx: 0,
      onAccept: (it) => { closeQuickInput(); if (it) execCommand(it.command); }
    };
    renderOverlays();
    focusQuickInput(prefix.length);
  }

  async function openQuickOpenFile() {
    const files = await rpc("fs.files");
    const items = (files || []).map(f => ({ label: f.split("/").pop(), detail: f, path: f }));
    S.quickInput = {
      mode: "files", placeholder: "Search files by name (append :line or type > for commands, @ for symbols)", query: "",
      allItems: items, items: items.slice(0, 80), selectedIdx: 0,
      onAccept: (it, rawQ) => {
        closeQuickInput();
        const parts = (rawQ || "").split(":");
        const ln = parts.length > 1 ? parseInt(parts[1], 10) || 1 : 1;
        if (it) openFile(it.path, { line: ln });
      }
    };
    renderOverlays();
    focusQuickInput(0);
  }

  function openThemePicker() {
    const origId = S.theme ? S.theme.id : "Default Dark Modern";
    const items = S.themes.map(t => ({ label: t.label, detail: t.uiTheme, kb: t.id === origId ? "current" : "", theme: t }));
    const curIdx = Math.max(0, items.findIndex(x => x.theme.id === origId));
    S.quickInput = {
      mode: "themes", placeholder: "Select Color Theme (Up/Down to live preview, Enter to apply, Esc to cancel)", query: "",
      allItems: items, items, selectedIdx: curIdx, origThemeId: origId,
      onPreview: (it) => { if (it && it.theme) applyTheme(it.theme); },
      onAccept: async (it) => { S.quickInput = null; renderOverlays(); if (it && it.theme) await rpc("theme.set", { id: it.theme.id }); },
      onCancel: () => { const prev = S.themes.find(t => t.id === origId); if (prev) applyTheme(prev); }
    };
    renderOverlays();
    focusQuickInput(0);
  }

  function openQuickInputLine() {
    S.quickInput = {
      mode: "line", placeholder: "Type a line number (and optional :column) to navigate to, e.g. 42:5", query: ":",
      allItems: [], items: [], selectedIdx: 0,
      onAccept: (_, rawQ) => {
        closeQuickInput();
        const clean = rawQ.replace(/^:/, "");
        const [lStr, cStr] = clean.split(":");
        const ln = Math.max(1, parseInt(lStr, 10) || 1);
        const col = Math.max(1, parseInt(cStr, 10) || 1);
        const t = activeTab();
        if (t && t.kind === "code" && S.buffers[t.path]) {
          S.buffers[t.path].cursor = { line: ln, col };
          if (window.LCodeEditor && window.LCodeEditor.revealLine) window.LCodeEditor.revealLine(S.activeGroupIdx, ln, col);
        }
      }
    };
    renderOverlays();
    focusQuickInput(1);
  }

  function openQuickSymbol() {
    const syms = extractActiveSymbols();
    const items = syms.map(s => ({ label: s.name, detail: `Ln ${s.line} · ${s.kind}`, line: s.line }));
    S.quickInput = {
      mode: "symbols", placeholder: "Go to Symbol in Editor...", query: "@",
      allItems: items, items, selectedIdx: 0,
      onAccept: (it) => {
        closeQuickInput();
        if (it && window.LCodeEditor && window.LCodeEditor.revealLine) window.LCodeEditor.revealLine(S.activeGroupIdx, it.line, 1);
      }
    };
    renderOverlays();
    focusQuickInput(1);
  }

  async function openSwitchWindowPicker() {
    let wins = [];
    try { wins = (await rpc("window.list")) || []; } catch (_) {}
    S.openWindows = wins;
    const winItems = wins.map(w => ({
      label: w.title || "Lube Code",
      detail: w.active ? "Active Window" : `Window #${w.id}`,
      kb: w.active ? "current" : "",
      winId: w.id
    }));
    const recentItems = (S.recent || [])
      .filter(r => r && r !== "/" && r !== S.workspace)
      .map(r => ({ label: r.split("/").pop() || r, detail: r, kb: "recent folder", path: r }));
    const items = [...winItems, ...recentItems];
    S.quickInput = {
      mode: "switch_win",
      placeholder: "Select a window or recent workspace to switch to...",
      query: "",
      allItems: items,
      items,
      selectedIdx: 0,
      onAccept: async (it) => {
        closeQuickInput();
        if (!it) return;
        if (it.winId) {
          await rpc("window.action", { winId: it.winId, action: "focus" });
        } else if (it.path) {
          await rpc("workspace.switch", { path: it.path });
        }
      }
    };
    renderOverlays();
    focusQuickInput(0);
  }

  function openRecentPicker() {
    const items = (S.recent || [])
      .filter(r => r && r !== "/")
      .map(r => ({ label: r.split("/").pop() || r, detail: r, path: r }));
    items.push({ label: "Open Folder...", detail: "Browse for a project folder on disk...", browseFolder: true });
    S.quickInput = {
      mode: "recent", placeholder: "Select a recent project folder or type a folder path...", query: "",
      allItems: items, items, selectedIdx: 0,
      onAccept: async (it, rawQ) => {
        closeQuickInput();
        if (it && it.browseFolder) {
          await rpc("dialog.openFolder");
        } else if (it && it.path) {
          const r = await rpc("workspace.switch", { path: it.path });
          if (r && r.ok === false) notify(r.error || "Could not open folder", "error");
        } else if (rawQ && rawQ.trim()) {
          const r = await rpc("workspace.switch", { path: rawQ.trim() });
          if (r && r.ok === false) notify(r.error || "Could not open folder", "error");
        }
      }
    };
    renderOverlays();
    focusQuickInput(0);
  }

  function closeQuickInput(cancelled = false) {
    if (cancelled && S.quickInput && S.quickInput.onCancel) S.quickInput.onCancel();
    S.quickInput = null;
    renderOverlays();
  }

  function focusQuickInput(pos) {
    setTimeout(() => {
      const inp = document.getElementById("qi-input");
      if (inp) { inp.focus(); inp.setSelectionRange(pos, inp.value.length); }
    }, 10);
  }

  function extractActiveSymbols() {
    const t = activeTab();
    if (!t || t.kind !== "code" || !S.buffers[t.path]) return [];
    const lines = S.buffers[t.path].content.split("\n");
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      let m = ln.match(/^\s*(?:export\s+)?(?:async\s+)?(?:fn|function|def)\s+([A-Za-z_]\w*)/);
      if (m) { out.push({ name: m[1], kind: "Function", kindSvg: I.symbolFn, line: i + 1 }); continue; }
      m = ln.match(/^\s*(?:export\s+)?(?:class|struct|interface|enum)\s+([A-Za-z_]\w*)/);
      if (m) { out.push({ name: m[1], kind: "Class", kindSvg: I.symbolClass, line: i + 1 }); continue; }
      m = ln.match(/^\s*(?:static\s+)?(?:const\s+)?[A-Za-z_][\w\s\*]+\s+([A-Za-z_]\w*)\s*\([^;]*\{\s*$/);
      if (m && !["if", "for", "while", "switch"].includes(m[1])) {
        out.push({ name: m[1], kind: "C Function", kindSvg: I.symbolFn, line: i + 1 });
      }
    }
    return out;
  }

  /* ---------------- Rendering ---------------- */
  function isMenuItemChecked(it) {
    if (!it) return false;
    switch (it.command) {
      case "workbench.action.toggleAutoSave": return S.settings["files.autoSave"] && S.settings["files.autoSave"] !== "off";
      case "workbench.action.toggleMenuBar": return S.menuBarVisible !== false;
      case "workbench.action.toggleSidebarVisibility": return !!S.sidebarVisible;
      case "workbench.action.toggleAuxiliaryBar": return !!S.auxVisible;
      case "workbench.action.toggleStatusbarVisibility": return S.statusBarVisible !== false;
      case "workbench.action.togglePanel": return !!S.panelVisible;
      case "editor.action.toggleMinimap": return S.settings["editor.minimap.enabled"] !== false;
      case "breadcrumbs.toggle": return S.settings["breadcrumbs.enabled"] !== false;
      case "editor.action.toggleWordWrap": return S.settings["editor.wordWrap"] === "on";
      case "workbench.action.activityBarLocation.default": return S.activityBarVisible !== false;
      case "workbench.action.toggleActivityBarVisibility": return S.activityBarVisible === false;
      default: return !!it.checked;
    }
  }

  function menuIconSvg(it) {
    if (!it) return "";
    let svg = (typeof it.icon === "string" && it.icon.trim().startsWith("<svg")) ? it.icon : "";
    if (!svg) {
      const cmd = String(it.command || "");
      if (cmd === "undo") svg = I.undo;
      else if (cmd === "redo") svg = I.redo;
      else if (cmd === "editor.action.clipboardCutAction") svg = I.cut;
      else if (cmd === "editor.action.clipboardCopyAction" || cmd === "copyFilePath" || cmd === "copyRelativeFilePath") svg = I.copyCode;
      else if (cmd === "editor.action.clipboardPasteAction") svg = I.paste;
      else if (cmd === "editor.action.selectAll") svg = I.selectAll;
      else if (cmd === "actions.find" || cmd === "editor.action.startFindReplaceAction" || cmd === "workbench.action.findInFiles") svg = I.searchSm;
      else if (cmd === "editor.action.quickFix") svg = I.lightbulb;
      else if (cmd === "inlineChat.start") svg = I.chatSparkle;
      else if (cmd === "antigravity.insertSnippet") svg = I.plus;
    }
    return svg ? svg.replace(/width="\d+" height="\d+"/, 'width="13" height="13"') : "";
  }

  function renderMenuItemsHtml(items) {
    const chkSvg = I.check.replace('width="16" height="16"', 'width="13" height="13"');
    return (items || []).map(it => {
      if (it.separator) return `<div class="menu-sep"></div>`;
      const checked = isMenuItemChecked(it);
      const leadSvg = checked ? chkSvg : menuIconSvg(it);
      const dispLabel = (it.command && it.command.startsWith("open_recent:") && it.label.length > 48)
        ? ("…" + it.label.slice(-46))
        : it.label;
      if (it.submenu) {
        return `<div class="menu-item has-submenu" title="${esc(it.label)}">
          <span class="menu-item-left"><span class="menu-check">${leadSvg}</span><span>${esc(dispLabel)}</span></span>
          <span class="accel">${I.chevronRight}</span>
          <div class="submenu-panel">${renderMenuItemsHtml(it.submenu)}</div>
        </div>`;
      }
      return `<div class="menu-item" ${it.winId ? `data-focuswin="${it.winId}"` : `data-cmd="${esc(it.command || "")}"`} title="${esc(it.label)}">
        <span class="menu-item-left"><span class="menu-check">${leadSvg}</span><span>${esc(dispLabel)}</span></span>
        <span class="accel">${esc(formatAccel(it.accel || ""))}</span>
      </div>`;
    }).join("");
  }

  function renderTitleBar() {
    const leftTitlebarHtml = IS_NATIVE_MAC_WINDOW
      ? `<div class="mac-titlebar-left"></div>`
      : `<div class="menubar">
          <div class="menubar-logo" id="menubar-lube-logo" title="Lube Code">${I.logo}</div>
          ${S.menuBarVisible === false ? "" : (S.menus || []).map((m, idx) => `
            <div class="menu-top ${S.openMenuIdx === idx ? "open" : ""}" data-midx="${idx}">
              ${esc(m.title)}
            </div>
          `).join("")}
        </div>`;

    const canBack = S.navIdx > 0;
    const canFwd = S.navIdx >= 0 && S.navIdx + 1 < S.navHistory.length;
    const chatIconSm = I.chatSparkle.replace('width="16" height="16"', 'width="13" height="13"');
    const chevTiny = I.chevronDown.replace('width="16" height="16"', 'width="11" height="11"');

    return `
      <div class="wb-titlebar" id="wb-titlebar">
        ${leftTitlebarHtml}
        <div class="command-center">
          ${S.navControlsVisible !== false ? `
            <span class="cc-nav-btn ${canBack ? "enabled" : ""}" data-cmd="workbench.action.navigateBack" title="Go Back (⌃-)">${I.arrowLeft}</span>
            <span class="cc-nav-btn ${canFwd ? "enabled" : ""}" data-cmd="workbench.action.navigateForward" title="Go Forward (⌃⇧-)">${I.arrowRight}</span>
          ` : ""}
          ${S.commandCenterVisible !== false ? `
            <div class="cc-search">
              <div class="cc-search-main" id="cc-trigger" title="Search files by name (⌘P) or type > for commands (⇧⌘P)">
                <span style="opacity:0.75;display:inline-flex">${I.searchSm}</span>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(S.workspace ? S.workspaceName : "Lube Code")}</span>
              </div>
              <div class="cc-chat-cluster">
                <span class="cc-chat-btn" id="cc-chat-toggle" title="Toggle Chat (⌃⌘I)">${chatIconSm}</span>
                <span class="cc-chat-drop" id="cc-chat-menu" title="Open Chat Menu...">${chevTiny}</span>
              </div>
            </div>
            <span class="cc-agent-hub-btn ${S.agentsWindowMode ? "active" : ""}" id="cc-agent-hub" title="${S.agentsWindowMode ? "Open in Editor" : "Open in Agents (⇧⌘A)"}">
              <span class="cc-agent-hub-icon">${I.agentsOpener || I.agentCube}</span>
              <span class="cc-agent-hub-label">${S.agentsWindowMode ? "Open in Editor" : "Open in Agents"}</span>
            </span>
          ` : ""}
        </div>
        <div class="titlebar-actions">
          ${S.layoutControlsVisible !== false ? `
            <div class="tb-btn" data-cmd="workbench.action.toggleSidebarVisibility" title="Toggle Primary Side Bar (⌘B)">${S.sidebarVisible ? I.sidebarLeftOn : I.sidebarLeftOff}</div>
            <div class="tb-btn" data-cmd="workbench.action.togglePanel" title="Toggle Panel (⌘J)">${S.panelVisible ? I.panelBottomOn : I.panelBottomOff}</div>
            <div class="tb-btn" data-cmd="workbench.action.toggleAuxiliaryBar" title="Toggle Secondary Side Bar (⌥⌘B)">${S.auxVisible ? I.sidebarRightOn : I.sidebarRightOff}</div>
            <div class="tb-btn" id="btn-customize-layout" title="Customize Layout...">${I.layoutConfig}</div>
          ` : ""}
        </div>
      </div>
    `;
  }

  function gitStatusMap() {
    const m = {};
    for (const x of (S.git.staged || [])) m[x.file] = x.status;
    for (const x of (S.git.unstaged || [])) m[x.file] = x.status;
    for (const x of (S.git.untracked || [])) m[x.file] = "U";
    return m;
  }

  // Exact vs-seti Explorer tree: vertical indent guides + chevrons on folders (NO yellow folder icon!) + Seti SVG on files
  function renderTreeNodes(nodes, depth, gmap) {
    return (nodes || []).map(n => {
      const pad = 8 + depth * 12;
      const isOpen = n.isDir && S.expandedDirs.has(n.path);
      const gst = gmap[n.path] || "";
      const sel = S.selectedTreePath === n.path ? "selected" : "";
      let guides = "";
      for (let d = 1; d <= depth; d++) {
        guides += `<span class="tree-indent-guide" style="left:${16 + (d - 1) * 12}px"></span>`;
      }
      let html = `
        <div class="tree-row ${sel}" style="padding-left:${pad}px" data-tpath="${esc(n.path)}" data-isdir="${n.isDir ? "1" : "0"}">
          ${guides}
          <span style="width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;opacity:0.85">${n.isDir ? (isOpen ? I.chevronDown : I.chevronRight) : ""}</span>
          ${n.isDir ? "" : I.fileIcon(n.name, false)}
          <span class="fname ${gst ? "git-" + gst : ""}">${esc(n.name)}</span>
          ${gst ? `<span class="git-tag git-${gst}">${gst}</span>` : ""}
        </div>
      `;
      if (isOpen) {
        const children = S.dirChildren[n.path] || n.children || [];
        html += renderTreeNodes(children, depth + 1, gmap);
      }
      return html;
    }).join("");
  }

  function renderOutlineItemsHtml() {
    const syms = extractActiveSymbols();
    return syms.length ? syms.map(s => `
      <div class="tree-row" style="padding-left:18px" data-gotoline="${s.line}">
        <span style="display:inline-flex">${s.kindSvg}</span>
        <span class="fname">${esc(s.name)}</span>
        <span style="opacity:0.5;font-size:11px">:${s.line}</span>
      </div>
    `).join("") : `<div style="padding:6px 16px;opacity:0.55;font-size:12px">No symbols in active editor</div>`;
  }

  function renderExtensionCardHtml(ex, installedSet) {
    const isInstalled = !ex.marketplace || installedSet.has(ex.id);
    const dl = fmtDownloads(ex.downloadCount);
    const rating = ex.averageRating ? Number(ex.averageRating).toFixed(1) : "";
    return `
      <div class="ext-row-card" data-extcard="${esc(ex.id)}" data-extmarket="${ex.marketplace ? "1" : "0"}">
        ${I.extensionIconSvg(ex, 40)}
        <div style="flex:1;min-width:0">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
            <span style="font-weight:600;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(ex.displayName || ex.name)}</span>
            ${dl ? `<span style="font-size:11px;opacity:0.65;display:inline-flex;align-items:center;gap:3px;flex-shrink:0">${I.downloads} ${dl}</span>` : ""}
          </div>
          <div style="font-size:12px;opacity:0.72;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin:1px 0 4px">${esc(ex.description || ex.id)}</div>
          <div style="font-size:11.5px;display:flex;justify-content:space-between;align-items:center">
            <span style="opacity:0.8;display:inline-flex;align-items:center;gap:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
              ${ex.verified ? I.verified : ""}
              <span>${esc(ex.publisher || "")}</span>
              ${rating ? `<span style="opacity:0.75;display:inline-flex;align-items:center;gap:2px;margin-left:4px">${I.star} ${rating}</span>` : ""}
            </span>
            ${!isInstalled
              ? `<button class="ext-install-pill" data-install-ext="${esc(ex.id)}">Install</button>`
              : `<span class="icon-btn" style="width:18px;height:18px" title="Manage Extension">${I.settingsSm}</span>`}
          </div>
        </div>
      </div>
    `;
  }

  function paneFlexStyle(paneId, defaultWeight) {
    const w = typeof S.paneWeights[paneId] === "number" ? S.paneWeights[paneId] : defaultWeight;
    return `flex:${w} 1 0%`;
  }

  const COPILOT_MODELS = [
    { id: "Auto", label: "Auto", detail: "10% discount", vendor: "GitHub Copilot" },
    { id: "GPT-5.6 Terra", label: "GPT-5.6 Terra", detail: "1x", vendor: "GitHub Copilot" },
    { id: "Claude Sonnet 4.6", label: "Claude Sonnet 4.6", detail: "1x", vendor: "GitHub Copilot" },
    { id: "Claude Haiku 5.5", label: "Claude Haiku 5.5", detail: "0.33x", vendor: "GitHub Copilot" },
    { id: "GPT-4.1", label: "GPT-4.1", detail: "0x", vendor: "GitHub Copilot" },
    { id: "Gemini 2.5 Pro", label: "Gemini 2.5 Pro", detail: "1x", vendor: "GitHub Copilot" },
    { id: "o4-mini", label: "o4-mini", detail: "0.33x", vendor: "GitHub Copilot" },
    { id: "qwen3:8b", label: "Qwen3 8B", detail: "Local", vendor: "Ollama" }
  ];

  const COPILOT_SLASH_COMMANDS = [
    { cmd: "/explain", desc: "Explain how the code in your active editor works" },
    { cmd: "/fix", desc: "Propose a fix for the problems in the selected code" },
    { cmd: "/tests", desc: "Generate unit tests for the selected code" },
    { cmd: "/review", desc: "Review the selected code in your active editor" },
    { cmd: "/new", desc: "Scaffold code for a new file or project in a workspace" },
    { cmd: "/search", desc: "Find relevant code in your workspace" },
    { cmd: "/setupTests", desc: "Configure a testing framework for your project" },
    { cmd: "/init", desc: "Generate workspace .github/copilot-instructions.md" },
    { cmd: "/clear", desc: "Start a new Copilot chat session" }
  ];

  const COPILOT_PARTICIPANTS = [
    { cmd: "@workspace", desc: "Ask about your workspace codebase & architecture" },
    { cmd: "@vscode", desc: "Ask questions about VS Code commands & settings" },
    { cmd: "@terminal", desc: "Ask how to run commands in the integrated terminal" }
  ];

  const COPILOT_VARIABLES = [
    { cmd: "#codebase", desc: "Include semantic search across the workspace" },
    { cmd: "#changes", desc: "Include current uncommitted Git working tree diffs" },
    { cmd: "#problems", desc: "Include active file diagnostics and compiler errors" },
    { cmd: "#selection", desc: "Include active editor selection" }
  ];

  const COPILOT_TOOLS_CATALOG = [
    { id: "copilot_searchCodebase", name: "Codebase", desc: "Find relevant file chunks & symbols via semantic search" },
    { id: "copilot_readFile", name: "Read File", desc: "Read the contents of workspace files" },
    { id: "copilot_applyPatch", name: "Apply Patch", desc: "Edit text files in the workspace" },
    { id: "copilot_findFiles", name: "Find Files", desc: "Find files by name using a glob pattern" },
    { id: "copilot_findTextInFiles", name: "Find Text In Files", desc: "Search for text in files by regular expression" },
    { id: "copilot_listDirectory", name: "List Dir", desc: "List the contents of a directory" },
    { id: "copilot_getErrors", name: "Get Problems", desc: "Check diagnostics for workspace files" },
    { id: "copilot_readProjectStructure", name: "Project Structure", desc: "Get a file tree representation of the workspace" },
    { id: "copilot_getChangedFiles", name: "Git Changes", desc: "Get diffs of modified & staged files" },
    { id: "copilot_searchWorkspaceSymbols", name: "Workspace Symbols", desc: "Search workspace symbols using language services" },
    { id: "execution_subagent", name: "Execution Subagent", desc: "Run terminal commands in an isolated subagent" },
    { id: "search_subagent", name: "Search Subagent", desc: "Iterative codebase search subagent" }
  ];

  let copCodeBlockStore = {};
  let copCodeBlockSeq = 1;

  function ensureCopilotSessionsLoaded(force = false) {
    if (S.copilot.loaded && !force) return;
    S.copilot.loaded = true;
    rpc("copilot.sessions").then(res => {
      if (res && res.ok) {
        S.copilot.account = res.account || S.copilot.account;
        S.copilot.sessions = res.sessions || [];
        rerenderVisibleCopilotContainers();
      }
    }).catch(() => {});
  }

  function rerenderVisibleCopilotContainers() {
    if (S.agentsWindowMode && S.activeAgentProvider === "copilot") {
      const stage = document.getElementById("agents-stage-mount");
      if (stage) {
        stage.innerHTML = renderActiveAgentStageHtml();
        bindChatInputs(stage, renderWorkbench);
      }
      const sessScroll = document.getElementById("agents-sessions-scroll");
      if (sessScroll) {
        sessScroll.innerHTML = renderAgentsSessionRowsHtml();
        bindAgentsSessionRowClicks(sessScroll);
      }
    }
    if (S.sidebarVisible && S.activeActivity === "copilot-chat") renderSidebar();
    if (S.auxVisible && S.auxMode === "copilot") {
      const aux = document.getElementById("wb-auxbar");
      if (aux) {
        aux.innerHTML = renderAuxBarInnerHtml();
        bindAuxBarEvents(aux);
      }
    }
  }

  async function loadCopilotSessionById(sessionId) {
    if (!sessionId) return;
    S.copilot.activeSessionId = sessionId;
    S.copilot.popover = "";
    try {
      const res = await rpc("copilot.sessionTurns", { sessionId });
      if (res && res.ok) {
        S.copilot.turns = (res.turns || []).map((t, idx) => ({
          id: `${sessionId}-${idx}`,
          userMessage: t.userMessage || "",
          assistantResponse: t.assistantResponse || "",
          timestamp: t.timestamp || "",
          model: t.model || S.aiUi.copModel || "Auto",
          mode: t.mode || S.aiUi.copMode || "Agent",
          refs: t.refs || [],
          steps: t.steps || [],
          streaming: false
        }));
        rerenderVisibleCopilotContainers();
        scrollCopilotTurnsBottom();
      }
    } catch (_) {}
  }

  function startNewCopilotSession() {
    if (S.copilot.streamingId) {
      rpc("copilot.cancelStream", { streamId: S.copilot.streamingId }).catch(() => {});
      S.copilot.streamingId = "";
    }
    S.copilot.activeSessionId = "lcode-cop-" + Date.now();
    S.copilot.turns = [];
    S.copilot.draft = "";
    S.copilot.popover = "";
    S.copilot.activeFileDetached = false;
    rerenderVisibleCopilotContainers();
  }

  function scrollCopilotTurnsBottom() {
    setTimeout(() => {
      document.querySelectorAll(".cop-turns-scroll").forEach(el => {
        el.scrollTop = el.scrollHeight;
      });
    }, 15);
  }

  function formatSessionShortTime(isoStr) {
    if (!isoStr || isoStr === "Just now" || isoStr === "now") return "now";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return "";
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[d.getMonth()]} ${d.getDate()}`;
  }

  function renderCopilotMarkdown(md) {
    const raw = String(md || "");
    if (!raw.trim()) return "";

    const segments = [];
    const fenceRe = /```([A-Za-z0-9_+-]*)\n([\s\S]*?)```/g;
    let last = 0;
    let m;
    while ((m = fenceRe.exec(raw)) !== null) {
      if (m.index > last) segments.push({ kind: "prose", text: raw.slice(last, m.index) });
      segments.push({ kind: "code", lang: (m[1] || "code").trim(), code: m[2].replace(/\n$/, "") });
      last = m.index + m[0].length;
    }
    const tail = raw.slice(last);
    // Support live in-progress unclosed ``` fence during streaming
    const openIdx = tail.indexOf("```");
    if (openIdx >= 0) {
      if (openIdx > 0) segments.push({ kind: "prose", text: tail.slice(0, openIdx) });
      const afterFence = tail.slice(openIdx + 3);
      const nl = afterFence.indexOf("\n");
      const lang = nl >= 0 ? (afterFence.slice(0, nl).trim() || "code") : "code";
      const code = nl >= 0 ? afterFence.slice(nl + 1) : "";
      segments.push({ kind: "code", lang, code });
    } else if (tail) {
      segments.push({ kind: "prose", text: tail });
    }

    return segments.map(seg => {
      if (seg.kind === "code") {
        const cid = "cb_" + (copCodeBlockSeq++);
        copCodeBlockStore[cid] = seg.code;
        return `
          <div class="cop-code-card">
            <div class="cop-code-hdr">
              <span class="cop-code-lang">${esc(seg.lang)}</span>
              <div class="cop-code-actions">
                <span class="icon-btn" style="width:20px;height:20px" data-cop-copy="${cid}" title="Copy">${I.copyCode}</span>
                <span class="icon-btn" style="width:20px;height:20px" data-cop-insert="${cid}" title="Insert at Cursor">${I.insertCode}</span>
                <span class="icon-btn" style="width:20px;height:20px" data-cop-apply="${cid}" title="Apply in Active Editor">${I.editSparkle}</span>
              </div>
            </div>
            <pre class="cop-code-pre"><code>${esc(seg.code)}</code></pre>
          </div>
        `;
      }
      const lines = seg.text.split("\n");
      let html = "";
      let inUl = false;
      const flushUl = () => { if (inUl) { html += "</ul>"; inUl = false; } };
      for (const ln of lines) {
        const trimmed = ln.trim();
        if (!trimmed) { flushUl(); continue; }
        let inline = esc(ln)
          .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
          .replace(/`([^`]+)`/g, "<code style='background:rgba(128,128,128,0.18);padding:1px 5px;border-radius:3px;font-family:var(--vscode-mono);font-size:11.5px'>$1</code>")
          .replace(/\[([^\]]+)\]\((?!https?:)([^)]+)\)/g, "<span class='chat-welcome-link' data-cop-openref='$2'>$1</span>");
        if (/^###\s+/.test(trimmed)) {
          flushUl();
          html += `<div style="font-weight:600;font-size:13px;margin:8px 0 3px">${inline.replace(/^\s*###\s+/, "")}</div>`;
        } else if (/^##\s+/.test(trimmed) || /^#\s+/.test(trimmed)) {
          flushUl();
          html += `<div style="font-weight:600;font-size:13.5px;margin:10px 0 4px">${inline.replace(/^\s*##?\s+/, "")}</div>`;
        } else if (/^[-*]\s+/.test(trimmed)) {
          if (!inUl) { html += "<ul>"; inUl = true; }
          html += `<li>${inline.replace(/^\s*[-*]\s+/, "")}</li>`;
        } else if (/^\d+\.\s+/.test(trimmed)) {
          flushUl();
          html += `<p style="margin:3px 0 3px 4px">${inline}</p>`;
        } else {
          flushUl();
          html += `<p>${inline}</p>`;
        }
      }
      flushUl();
      return html;
    }).join("");
  }

  function highlightCopilotPromptTokens(text) {
    return esc(text).replace(/(^|\s)(\/[A-Za-z]+|@[A-Za-z]+|#[A-Za-z0-9_./-]+)/g, "$1<span class='cop-inline-token'>$2</span>");
  }

  function submitCopilotPrompt(rawPrompt) {
    const prompt = String(rawPrompt != null ? rawPrompt : S.copilot.draft).trim();
    if (!prompt) return;

    if (prompt === "/clear") {
      startNewCopilotSession();
      return;
    }

    if (prompt === "/init") {
      S.copilot.draft = "";
      submitCopilotPrompt("Generate a concise `.github/copilot-instructions.md` tailored to this workspace's architecture, build commands, and conventions.");
      return;
    }

    const cur = activeTab();
    const activeFile = (!S.copilot.activeFileDetached && cur && cur.kind === "code" && cur.path) ? cur.path : "";
    let selection = "";
    if (activeFile && window.LCodeEditor && window.LCodeEditor.getSelectedText) {
      try { selection = window.LCodeEditor.getSelectedText(S.activeGroupIdx) || ""; } catch (_) {}
    }

    const streamId = "copstream-" + Date.now() + "-" + Math.floor(Math.random() * 1000);
    const history = S.copilot.turns.flatMap(t => {
      const arr = [];
      if (t.userMessage) arr.push({ role: "user", text: t.userMessage });
      if (t.assistantResponse) arr.push({ role: "assistant", text: t.assistantResponse });
      return arr;
    });

    const enabledTools = Object.keys(S.copilot.enabledTools).filter(k => S.copilot.enabledTools[k]);
    const allAtts = [...(activeFile ? [activeFile] : []), ...S.copilot.attachments];

    S.copilot.turns.push({
      id: streamId,
      streamId,
      userMessage: prompt,
      assistantResponse: "",
      attachments: allAtts,
      mode: S.aiUi.copMode,
      model: S.aiUi.copModel,
      refs: [],
      steps: [],
      streaming: true
    });
    S.copilot.streamingId = streamId;
    S.copilot.draft = "";
    S.copilot.popover = "";

    rerenderVisibleCopilotContainers();
    scrollCopilotTurnsBottom();

    rpc("copilot.chatStream", {
      streamId,
      sessionId: S.copilot.activeSessionId,
      prompt,
      mode: S.aiUi.copMode,
      model: S.aiUi.copModel,
      activeFile,
      selection,
      attachments: S.copilot.attachments,
      tools: enabledTools,
      history
    }).catch(err => {
      const turn = S.copilot.turns.find(t => t.streamId === streamId);
      if (turn) {
        turn.streaming = false;
        turn.assistantResponse = `Request failed: ${err.message}`;
      }
      S.copilot.streamingId = "";
      rerenderVisibleCopilotContainers();
    });
    return streamId;
  }

  function pushAgentMessage(chatKey, agentName, role, text) {
    if (!S.chatHistories[chatKey]) S.chatHistories[chatKey] = [];
    S.chatHistories[chatKey].push({ role, author: role === "user" ? "You" : agentName, text });
  }

  function handleAgentPrompt(chatKey, agentName, rawPrompt) {
    const prompt = (rawPrompt || "").trim();
    if (!prompt) return "";
    if (chatKey === "copilot-chat") {
      return submitCopilotPrompt(prompt);
    }
    pushAgentMessage(chatKey, agentName, "user", prompt);
    const streamId = `${chatKey}-${Date.now()}`;
    pushAgentMessage(chatKey, agentName, "assistant", "Thinking...");
    const histArr = S.chatHistories[chatKey];
    const targetMsg = histArr[histArr.length - 1];
    targetMsg._streamId = streamId;
    const cur = activeTab();
    const activeFile = (cur && cur.kind === "code" && cur.path) ? cur.path : "";
    const selection = (activeFile && window.LCodeEditor && window.LCodeEditor.getSelectedText)
      ? (window.LCodeEditor.getSelectedText(S.activeGroupIdx) || "")
      : "";
    rpc("copilot.chatStream", {
      streamId,
      sessionId: chatKey,
      prompt,
      mode: "Agent",
      model: S.aiUi.copModel || "Auto",
      activeFile,
      selection,
      attachments: [],
      tools: Object.keys(S.copilot.enabledTools).filter(k => S.copilot.enabledTools[k]),
      history: histArr.slice(0, -2).map(m => ({ role: m.role, text: m.text }))
    }).catch(err => {
      targetMsg.text = `Error: ${err.message}`;
      renderWorkbench();
    });
    return streamId;
  }

  function renderChatThreadMessages(msgs, badgeIconSvg) {
    return `
      <div class="chat-messages">
        ${msgs.map(m => `
          <div class="chat-bubble ${m.role === "user" ? "user" : "assistant"}">
            <div style="font-size:11px;font-weight:600;opacity:0.78;margin-bottom:4px;display:flex;align-items:center;gap:5px">
              ${m.role === "user" ? "" : badgeIconSvg}
              <span>${esc(m.author)}</span>
            </div>
            <div>${renderCopilotMarkdown(m.text)}</div>
          </div>
        `).join("")}
      </div>
    `;
  }

  // 1. Authentic Google Antigravity UI
  function renderAntigravityNativeUI(vc) {
    const chatKey = "antigravity-sidebar";
    const msgs = S.chatHistories[chatKey] || [];
    const cur = activeTab();
    const ctxFile = (cur && cur.path) ? cur.path : "";
    const smallAgy = I.antigravityColor.replace('width="36" height="36"', 'width="14" height="14"');

    return `
      <div class="agy-shell" data-chatkey="${chatKey}" data-chatname="Antigravity">
        <div class="agy-topbar">
          <div class="agy-conv-pill" title="Switch Conversation">
            ${smallAgy}
            <span>${msgs.length ? "Active conversation" : "New conversation"}</span>
            ${I.chevronDown.replace('width="16" height="16"', 'width="12" height="12"')}
          </div>
          <div style="display:flex;align-items:center;gap:2px">
            <span class="icon-btn" title="Conversation History (⇧⌘A)">${I.historyClock}</span>
            <span class="icon-btn" data-clear-chat="${chatKey}" title="New Conversation (⇧⌘L)">${I.plus}</span>
            <span class="icon-btn" data-open-extdetail="${esc((vc && vc.extId) || "google.google-antigravity")}" title="Antigravity Settings">${I.ellipsis}</span>
          </div>
        </div>
        ${msgs.length ? renderChatThreadMessages(msgs, smallAgy) : `
          <div class="agy-hero">
            <div class="agy-empty-center">
              ${I.antigravityColor}
              <div style="font-size:16px;font-weight:600;letter-spacing:-0.2px;margin-top:2px">Antigravity</div>
              <div style="font-size:12px;opacity:0.68;max-width:220px;line-height:1.4">Plan, orchestrate subagents, and build across <code>${esc(S.workspaceName)}</code>.</div>
              <div class="agy-workflow-grid">
                <div class="agy-wf-card" data-quick-prompt="/plan Create an implementation plan for active file">
                  <div class="agy-wf-cmd">/plan</div>
                  <div class="agy-wf-desc">Step-by-step architecture plan</div>
                </div>
                <div class="agy-wf-card" data-quick-prompt="/explain Summarize symbols and control flow">
                  <div class="agy-wf-cmd">/boost</div>
                  <div class="agy-wf-desc">Deep multi-angle verification</div>
                </div>
                <div class="agy-wf-card" data-quick-prompt="/review Audit workspace Git changes">
                  <div class="agy-wf-cmd">/teamwork</div>
                  <div class="agy-wf-desc">Parallel subagent swarm</div>
                </div>
                <div class="agy-wf-card" data-cmd="antigravity.openSettings">
                  <div class="agy-wf-cmd">MCP &amp; Tools</div>
                  <div class="agy-wf-desc">Configure servers &amp; skills</div>
                </div>
              </div>
            </div>
          </div>
        `}
        <div class="agy-composer-outer">
          <div class="agy-composer-card">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
              <span class="agy-chip" data-cmd="antigravity.addFileToChat" title="Mention file or symbol">${I.atSign} <span>Context</span></span>
              ${ctxFile ? `<span class="agy-chip">${I.fileIcon(ctxFile, false)} <span style="font-family:var(--vscode-mono)">${esc(ctxFile.split("/").pop())}</span></span>` : ""}
            </div>
            <textarea class="chat-textarea" data-chat-input="${chatKey}" placeholder="Ask anything, @ to mention, / for workflows..."></textarea>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:4px">
              <div style="display:flex;align-items:center;gap:3px;min-width:0">
                <button class="agy-chip" data-toggle-agymode="1" title="Toggle Planning vs Fast execution">${esc(S.aiUi.agyMode)} ▾</button>
                <select class="agy-pill-select" data-ai-select="agyModel" title="Select Gemini / Agent Model">
                  ${["Gemini 2.5 Pro", "Gemini 2.5 Flash", "Claude Sonnet 4.6"].map(m => `<option value="${m}" ${S.aiUi.agyModel === m ? "selected" : ""}>${m}</option>`).join("")}
                </select>
              </div>
              <button class="agy-send-circle" data-chat-send="${chatKey}" title="Send (Enter)">${I.sendUp}</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // 2. Authentic 1:1 VS Code 1.143.1 Built-in Chat View (vs/workbench/contrib/chat + stacked .agent-sessions-viewer)
  function getCopilotSuggestItems() {
    const k = S.copilot.suggestKind;
    const f = (S.copilot.suggestFilter || "").toLowerCase();
    const src = k === "/" ? COPILOT_SLASH_COMMANDS : k === "@" ? COPILOT_PARTICIPANTS : k === "#" ? COPILOT_VARIABLES : [];
    return src.filter(x => x.cmd.toLowerCase().includes(f));
  }

  function renderCopilotPopoverHtml() {
    const pop = S.copilot.popover;
    if (!pop) return "";

    if (pop === "suggest") {
      const items = getCopilotSuggestItems();
      if (!items.length) return "";
      const selIdx = Math.min(S.copilot.suggestIdx, items.length - 1);
      return `
        <div class="cop-floating-popover">
          ${items.map((it, i) => `
            <div class="cop-pop-row ${i === selIdx ? "active" : ""}" data-cop-pick-sug="${esc(it.cmd)}">
              <span class="cop-pop-cmd">${esc(it.cmd)}</span>
              <span class="cop-pop-desc">${esc(it.desc)}</span>
            </div>
          `).join("")}
        </div>
      `;
    }

    if (pop === "mode") {
      const modes = [
        { id: "Agent", icon: I.agentIcon, desc: "Edit files & run tools across workspace" },
        { id: "Plan", icon: I.sparkle, desc: "Design multi-step implementation plans" },
        { id: "Edit", icon: I.editSparkle, desc: "Edit attached files in context" },
        { id: "Ask", icon: I.commentDiscussion.replace('width="16" height="16"', 'width="14" height="14"'), desc: "Ask questions about your code" }
      ];
      return `
        <div class="cop-floating-popover">
          <div class="cop-pop-hdr"><span>Pick Mode</span></div>
          ${modes.map(m => `
            <div class="cop-pop-row ${S.aiUi.copMode === m.id ? "selected" : ""}" data-cop-pick-mode="${m.id}">
              <span style="display:inline-flex;align-items:center;gap:6px;font-weight:500">${m.icon}<span>${m.id}</span></span>
              <span class="cop-pop-desc">${esc(m.desc)}</span>
            </div>
          `).join("")}
        </div>
      `;
    }

    if (pop === "model") {
      return `
        <div class="cop-floating-popover">
          <div class="cop-pop-hdr">
            <span>GitHub Copilot</span>
            <span style="font-weight:400">${esc(S.copilot.account || "restimguay")}</span>
          </div>
          ${COPILOT_MODELS.map(m => `
            <div class="cop-pop-row ${S.aiUi.copModel === m.id ? "selected" : ""}" data-cop-pick-model="${esc(m.id)}">
              <span style="display:inline-flex;align-items:center;gap:6px">
                <span style="width:14px;display:inline-flex">${S.aiUi.copModel === m.id ? I.check.replace('width="16" height="16"', 'width="13" height="13"') : ""}</span>
                <span>${esc(m.label)}</span>
              </span>
              <span class="cop-pop-desc">${esc(m.detail)}</span>
            </div>
          `).join("")}
        </div>
      `;
    }

    if (pop === "tools") {
      const enabledCount = Object.values(S.copilot.enabledTools).filter(Boolean).length;
      return `
        <div class="cop-floating-popover">
          <div class="cop-pop-hdr">
            <span>Configure Tools...</span>
            <span>${enabledCount}/${COPILOT_TOOLS_CATALOG.length} enabled</span>
          </div>
          ${COPILOT_TOOLS_CATALOG.map(t => {
            const on = !!S.copilot.enabledTools[t.id];
            return `
              <div class="cop-pop-row" data-cop-tog-tool="${t.id}">
                <span style="display:inline-flex;align-items:center;gap:6px;min-width:0">
                  <span style="width:14px;display:inline-flex;color:var(--focusBorder,#4daafc)">${on ? I.check.replace('width="16" height="16"', 'width="13" height="13"') : ""}</span>
                  <span style="font-weight:500;white-space:nowrap">${esc(t.name)}</span>
                </span>
                <span class="cop-pop-desc">${esc(t.desc)}</span>
              </div>
            `;
          }).join("")}
        </div>
      `;
    }

    return "";
  }

  function renderCopilotTurnMetaHtml(t) {
    const refs = t.refs || [];
    const steps = t.steps || [];
    if (!refs.length && !steps.length) return "";
    const summaryLabel = steps.length
      ? `Used ${refs.length || steps.length} reference${(refs.length || steps.length) === 1 ? "" : "s"}`
      : `Used ${refs.length} reference${refs.length === 1 ? "" : "s"}`;
    return `
      <details class="cop-refs-details">
        <summary>
          ${I.chevronRight.replace('width="16" height="16"', 'width="12" height="12"')}
          <span>${esc(summaryLabel)}</span>
        </summary>
        <div class="cop-ref-list">
          ${steps.map(st => `
            <div class="cop-ref-item">
              <span style="color:#73c991;display:inline-flex">${I.check.replace('width="16" height="16"', 'width="12" height="12"')}</span>
              <span>${esc(st.label)}</span>
              <span style="opacity:0.55;margin-left:auto">${esc(st.detail || "")}</span>
            </div>
          `).join("")}
          ${refs.filter(r => r.path).map(r => `
            <div class="cop-ref-item" data-cop-openref="${esc(r.path)}">
              ${I.fileIcon(r.path, false)}
              <span style="font-family:var(--vscode-mono)">${esc(r.label)}</span>
              <span style="opacity:0.55;margin-left:auto">${esc(r.detail || "")}</span>
            </div>
          `).join("")}
        </div>
      </details>
    `;
  }

  function renderCopilotNativeUI(inAux = false) {
    ensureCopilotSessionsLoaded();
    const cur = activeTab();
    const activeFile = (!S.copilot.activeFileDetached && cur && cur.kind === "code" && cur.path) ? cur.path : "";
    const mode = S.aiUi.copMode || "Agent";
    const model = S.aiUi.copModel || "Auto";
    const modeHeadline = mode === "Agent" ? "Build with Agent"
      : mode === "Plan" ? "Plan with Agent"
      : mode === "Edit" ? "Edit in context"
      : "Ask about your code";
    const placeholder = mode === "Ask"
      ? "Ask questions or type / for topics"
      : mode === "Plan"
      ? "Describe what to plan, @ to mention, / for commands"
      : "Describe what to build next, @ to mention, / for commands";

    const modeIcon = mode === "Agent" ? I.agentIcon
      : mode === "Plan" ? I.sparkle
      : mode === "Edit" ? I.editSparkle
      : I.commentDiscussion.replace('width="16" height="16"', 'width="14" height="14"');

    const stackedSessions = S.settings["chat.viewSessions.orientation"] !== "sideBySide";
    const sessions = S.copilot.sessions || [];
    const turns = S.copilot.turns || [];
    const enabledToolsCount = Object.values(S.copilot.enabledTools).filter(Boolean).length;
    const chevronSm = I.chevronDown.replace('width="16" height="16"', 'width="12" height="12"');

    const topHeader = inAux ? "" : `
      <div class="sb-title">
        <span>CHAT</span>
        <div class="sb-actions">
          <span class="icon-btn" data-cop-action="new" title="New Chat (⌘N)">${I.plus}</span>
          <span class="icon-btn" data-cop-action="history" title="Show Chats...">${I.history}</span>
          <span class="icon-btn" data-open-extdetail="GitHub.copilot-chat" title="More Actions...">${I.ellipsis}</span>
        </div>
      </div>
    `;

    const sessionsPaneHtml = stackedSessions ? `
      <div class="agent-sessions-viewer ${S.copilot.sessionsExpanded ? "sb-resizable-pane" : ""}" data-pane-id="cop:sessions" data-default-weight="0.28" style="${S.copilot.sessionsExpanded ? paneFlexStyle("cop:sessions", 0.28) : "flex:0 0 auto"}">
        <div class="sb-section-hdr" data-cop-action="toggle-sessions">
          ${S.copilot.sessionsExpanded ? I.chevronDown : I.chevronRight}
          <span>SESSIONS</span>
          ${sessions.length ? `<span style="margin-left:auto;opacity:0.6;font-size:10.5px">${sessions.length}</span>` : ""}
        </div>
        ${S.copilot.sessionsExpanded ? `
          <div class="agent-sessions-list">
            ${sessions.length ? sessions.slice(0, 14).map(s => `
              <div class="agent-session-row ${S.copilot.activeSessionId === s.id ? "active" : ""}" data-cop-session="${esc(s.id)}" title="${esc(s.summary)}${s.cwd ? "\n" + esc(s.cwd) : ""}">
                <span style="opacity:0.78;display:inline-flex">${I.chatSparkle.replace('width="16" height="16"', 'width="14" height="14"')}</span>
                <span class="agent-session-title">${esc(s.summary)}</span>
                <span class="agent-session-meta">${esc(formatSessionShortTime(s.updatedAt))}</span>
              </div>
            `).join("") : `<div style="padding:6px 10px;font-size:11.5px;opacity:0.55">No recent sessions</div>`}
          </div>
        ` : ""}
      </div>
      ${S.copilot.sessionsExpanded ? `<div class="sb-stack-sash" title="Resize Sessions and Chat"></div>` : ""}
    ` : "";

    const bodyHtml = turns.length > 0 ? `
      <div class="cop-turns-scroll">
        ${turns.map(t => `
          <div class="cop-turn" data-turn-id="${esc(t.id || "")}">
            <div class="cop-user-req">
              <div class="cop-user-hdr">
                <span style="font-weight:600">${esc(S.copilot.account || "restimguay")}</span>
                ${(t.attachments && t.attachments.length) ? `<span>${esc(t.attachments.map(a => a.split("/").pop()).join(", "))}</span>` : ""}
              </div>
              <div>${highlightCopilotPromptTokens(t.userMessage)}</div>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;padding:0 2px">
              <div class="cop-resp-hdr">
                <span style="display:inline-flex;opacity:0.9">${I.chatSparkle.replace('width="16" height="16"', 'width="14" height="14"')}</span>
                <span>GitHub Copilot</span>
                <span class="cop-model-tag">${esc(t.model || model)}</span>
              </div>
              <div class="cop-stream-meta" data-stream-meta="${esc(t.streamId || "")}">${renderCopilotTurnMetaHtml(t)}</div>
              <div class="cop-resp-body cop-stream-body" data-stream-body="${esc(t.streamId || "")}">
                ${t.assistantResponse
                  ? renderCopilotMarkdown(t.assistantResponse)
                  : (t.streaming
                    ? `<span style="display:inline-flex;align-items:center;gap:6px;opacity:0.7;font-size:12px"><span class="lcode-spin" style="display:inline-flex">${I.sync || I.refresh}</span><span>Working...</span></span>`
                    : `<span style="opacity:0.55;font-style:italic">No response recorded in session log.</span>`)}
              </div>
            </div>
          </div>
        `).join("")}
      </div>
    ` : `
      <div class="chat-welcome-view">
        <div class="chat-welcome-icon">${I.chatSparkleHero}</div>
        <div class="chat-welcome-title">${esc(modeHeadline)}</div>
        <div class="chat-welcome-disclaimer">AI responses may be inaccurate.</div>
        <div class="chat-welcome-onboard">
          <span class="chat-welcome-link" data-cop-quick="/init">Generate Agent Instructions</span> to onboard AI onto your codebase.
        </div>
      </div>
    `;

    return `
      <div class="chat-pane-wrap" data-chatkey="copilot-chat" data-chatname="GitHub Copilot" style="height:100%;overflow:hidden">
        ${topHeader}
        ${sessionsPaneHtml}
        <div class="interactive-session ${stackedSessions && S.copilot.sessionsExpanded ? "sb-resizable-pane" : ""}" data-pane-id="cop:chat" data-default-weight="0.72" style="${stackedSessions && S.copilot.sessionsExpanded ? paneFlexStyle("cop:chat", 0.72) : "flex:1 1 0%"}">
          ${bodyHtml}
          <div class="chat-input-outer">
            ${renderCopilotPopoverHtml()}
            <div class="chat-input-container">
              <div class="chat-attached-context">
                <button class="chat-ctx-pill add-btn" data-cop-action="add-context" title="Use Add Context to attach files, folders, or workspace variables">
                  ${I.attach}
                  <span>Add Context...</span>
                </button>
                ${activeFile ? `
                  <span class="chat-ctx-pill" data-cop-openref="${esc(activeFile)}" title="${esc(activeFile)} (Active Editor)">
                    ${I.fileIcon(activeFile, false)}
                    <span class="pill-name">${esc(activeFile.split("/").pop())}</span>
                    <span class="pill-rm" data-cop-detach-active="1" title="Remove from context">${I.close.replace('width="16" height="16"', 'width="11" height="11"')}</span>
                  </span>
                ` : ""}
                ${S.copilot.attachments.map(att => `
                  <span class="chat-ctx-pill" title="${esc(att)}">
                    ${att.startsWith("#") ? I.sparkle : I.fileIcon(att, false)}
                    <span class="pill-name">${esc(att.split("/").pop())}</span>
                    <span class="pill-rm" data-cop-rm-att="${esc(att)}" title="Remove">${I.close.replace('width="16" height="16"', 'width="11" height="11"')}</span>
                  </span>
                `).join("")}
              </div>
              <textarea class="chat-editor-textarea" data-cop-textarea="1" rows="2" placeholder="${esc(placeholder)}">${esc(S.copilot.draft)}</textarea>
              <div class="chat-input-toolbars">
                <div class="chat-toolbar-left">
                  <button class="chat-picker-btn mode-btn" data-cop-pop="mode" title="Pick Mode (${esc(mode)})">
                    ${modeIcon}
                    <span>${esc(mode)}</span>
                    ${chevronSm}
                  </button>
                  <button class="chat-picker-btn" data-cop-pop="model" title="Pick Model (${esc(model)} · GitHub Copilot)">
                    <span>${esc(model)}</span>
                    ${chevronSm}
                  </button>
                  ${mode === "Agent" || mode === "Plan" ? `
                    <button class="chat-picker-btn" data-cop-pop="tools" title="Configure Tools... (${enabledToolsCount} enabled)">
                      ${I.tools}
                      <span class="chat-tool-badge">${enabledToolsCount}</span>
                    </button>
                  ` : ""}
                </div>
                <div class="chat-toolbar-right">
                  <span class="icon-btn" style="width:22px;height:22px" data-cop-action="voice" title="Voice Chat (⌃⌘V)">${I.mic}</span>
                  ${S.copilot.streamingId ? `
                    <button class="chat-send-btn ready" data-cop-action="stop" title="Cancel Request">${I.debugStop}</button>
                  ` : `
                    <button class="chat-send-btn ${S.copilot.draft.trim() ? "ready" : ""}" data-cop-action="send" title="Send (Enter)">${I.send}</button>
                  `}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // 3. Authentic Anthropic Claude Code UI (Clawd pixel mascot + #D97757 terracotta clay theme)
  function renderClaudeCodeNativeUI(vc) {
    const chatKey = vc.id;
    const msgs = S.chatHistories[chatKey] || [];
    const cur = activeTab();
    const ctxFile = (cur && cur.path) ? cur.path : "";
    const claudeSmall = `<svg width="14" height="14" viewBox="0 0 47 38" fill="#D97757"><rect x="5" y="1" width="37" height="27" rx="4"/></svg>`;

    return `
      <div class="claude-shell" data-chatkey="${esc(chatKey)}" data-chatname="Claude Code">
        <div class="agy-topbar">
          <div style="display:flex;align-items:center;gap:6px;font-weight:600;font-size:12.5px">
            <span style="color:#d97757;display:inline-flex">${I.activityIconSvg(vc, 16)}</span>
            <span>Claude Code</span>
          </div>
          <div style="display:flex;align-items:center;gap:2px">
            <span class="icon-btn" title="Past Sessions">${I.historyClock}</span>
            <span class="icon-btn" data-clear-chat="${esc(chatKey)}" title="New Session">${I.plus}</span>
            <span class="icon-btn" data-open-extdetail="${esc(vc.extId)}" title="Claude Code Settings">${I.settingsSm}</span>
          </div>
        </div>
        ${msgs.length ? renderChatThreadMessages(msgs, claudeSmall) : `
          <div style="flex:1;min-height:0;overflow-y:auto;padding-bottom:8px">
            <div class="claude-welcome-box">
              ${I.clawd}
              <div style="font-size:14.5px;font-weight:600;letter-spacing:-0.1px">Welcome to Claude Code</div>
              <div style="font-size:11.5px;opacity:0.72;font-family:var(--vscode-mono);word-break:break-all">${esc(S.workspace || S.workspaceName)}</div>
              <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:5px;margin-top:4px">
                <span class="claude-mode-pill" data-quick-prompt="/explain Architecture overview of workspace">/init</span>
                <span class="claude-mode-pill" data-quick-prompt="/review Code review active changes">/review</span>
                <span class="claude-mode-pill" data-quick-prompt="/status Summarize git status">/compact</span>
              </div>
            </div>
          </div>
        `}
        <div class="claude-composer-card">
          ${ctxFile ? `
            <div style="display:flex;align-items:center;gap:5px;font-size:11px;opacity:0.82">
              ${I.fileIcon(ctxFile, false)}
              <span style="font-family:var(--vscode-mono)">${esc(ctxFile)}</span>
            </div>
          ` : ""}
          <textarea class="chat-textarea" data-chat-input="${esc(chatKey)}" placeholder="Ask Claude to edit files, run commands, or /review..."></textarea>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:4px">
            <div style="display:flex;align-items:center;gap:4px;min-width:0">
              <span class="claude-mode-pill" data-toggle-claudeperm="1" title="Cycle permission mode">⏵⏵ ${esc(S.aiUi.claudePerm)}</span>
              <select class="agy-pill-select" data-ai-select="claudeModel">
                ${["Opus 4.6", "Sonnet 4.6", "Haiku 4.5"].map(m => `<option value="${m}" ${S.aiUi.claudeModel === m ? "selected" : ""}>${m}</option>`).join("")}
              </select>
            </div>
            <button class="claude-send-btn" data-chat-send="${esc(chatKey)}" title="Send to Claude">${I.sendUp}</button>
          </div>
        </div>
      </div>
    `;
  }

  // 4. Authentic Moonshot Kimi Code Dark Minimal UI
  function renderKimiCodeNativeUI(vc) {
    const chatKey = vc.id;
    const msgs = S.chatHistories[chatKey] || [];
    const cur = activeTab();
    const ctxFile = (cur && cur.path) ? cur.path : "";
    const kimiSmall = I.activityIconSvg(vc, 14);

    return `
      <div class="kimi-shell" data-chatkey="${esc(chatKey)}" data-chatname="Kimi Code">
        <div class="agy-topbar" style="border-bottom-color:rgba(255,255,255,0.08)">
          <div style="display:flex;align-items:center;gap:8px">
            ${I.kimiWordmark}
            <span style="font-size:10.5px;padding:1px 6px;border-radius:4px;background:rgba(255,255,255,0.1);font-weight:600">CODE</span>
          </div>
          <div style="display:flex;align-items:center;gap:2px">
            <span class="icon-btn" data-clear-chat="${esc(chatKey)}" title="New Session">${I.plus}</span>
            <span class="icon-btn" data-open-extdetail="${esc(vc.extId)}" title="Kimi Settings">${I.settingsSm}</span>
          </div>
        </div>
        ${msgs.length ? renderChatThreadMessages(msgs, kimiSmall) : `
          <div style="flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px 16px;text-align:center;gap:10px">
            <div style="opacity:0.9">${I.activityIconSvg(vc, 36)}</div>
            <div style="font-size:14px;font-weight:600">Kimi K2.5 Long-Context Agent</div>
            <div style="font-size:11.5px;opacity:0.62;line-height:1.45">256K repository context window ready for multi-file reasoning in <code>${esc(S.workspaceName)}</code>.</div>
          </div>
        `}
        <div class="kimi-composer">
          <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;opacity:0.75">
            <span>${ctxFile ? `@${esc(ctxFile.split("/").pop())}` : `@${esc(S.workspaceName)}`}</span>
            <span style="font-family:var(--vscode-mono);font-size:10.5px">256K ctx</span>
          </div>
          <textarea class="chat-textarea" data-chat-input="${esc(chatKey)}" placeholder="Message Kimi Code..."></textarea>
          <div style="display:flex;align-items:center;justify-content:space-between">
            <select class="agy-pill-select" data-ai-select="kimiModel">
              ${["K2.5 Thinking", "K2-Instruct", "k1.5-long"].map(m => `<option value="${m}" ${S.aiUi.kimiModel === m ? "selected" : ""}>${m}</option>`).join("")}
            </select>
            <button class="kimi-send-btn" data-chat-send="${esc(chatKey)}" title="Send">${I.sendUp}</button>
          </div>
        </div>
      </div>
    `;
  }

  // 5. Exact 1:1 Ollama Coding Agent Webview UI (matches local-dev.ollama-coding-agent/dist/extension.js verbatim!)
  function renderOllamaAgentNativeUI(vc) {
    const chatKey = vc.id;
    const msgs = S.chatHistories[chatKey] || [];
    const cur = activeTab();
    const ctxFile = (cur && cur.path) ? cur.path : "";

    return `
      <div class="chat-pane-wrap" data-chatkey="${esc(chatKey)}" data-chatname="Ollama Agent">
        <div class="ollama-hdr">
          <div style="display:flex;align-items:center;gap:5px">
            <select class="qi-input" style="flex:1;padding:4px 6px;font-size:12px" data-ai-select="ollamaModel" title="Ollama local model">
              ${["qwen2.5-coder:32b", "deepseek-r1:14b", "llama3.3:70b", "codellama:13b"].map(m => `<option value="${m}" ${S.aiUi.ollamaModel === m ? "selected" : ""}>${m}</option>`).join("")}
            </select>
            <span class="icon-btn" title="Refresh Ollama models">${I.refresh}</span>
            <button class="cop-ctx-btn" data-clear-chat="${esc(chatKey)}">Clear</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:4px">
            <button class="ollama-pill ${S.aiUi.ollamaThink ? "on" : ""}" data-ollama-tog="ollamaThink">Think: ${S.aiUi.ollamaThink ? "ON" : "OFF"}</button>
            <button class="ollama-pill ${S.aiUi.ollamaWeb ? "on" : ""}" data-ollama-tog="ollamaWeb">Web: ${S.aiUi.ollamaWeb ? "ON" : "OFF"}</button>
            <button class="ollama-pill ${S.aiUi.ollamaAuto ? "on" : ""}" data-ollama-tog="ollamaAuto">Auto-approve: ${S.aiUi.ollamaAuto ? "ON" : "OFF"}</button>
            ${ctxFile ? `<span class="ollama-pill on">${esc(ctxFile.split("/").pop())}</span>` : ""}
          </div>
        </div>
        ${msgs.length ? renderChatThreadMessages(msgs, I.activityIconSvg(vc, 14)) : `
          <div style="flex:1;min-height:0;overflow-y:auto;padding:14px 12px;display:flex;flex-direction:column;gap:8px">
            <div style="font-size:14px;font-weight:600">Ollama Coding Agent</div>
            <div style="font-size:12px;opacity:0.74;line-height:1.45">Ask your local Ollama model to inspect <code>${esc(S.workspaceName)}</code>, edit files, and run syntax checks locally.</div>
            <div style="display:flex;flex-direction:column;gap:6px;margin-top:4px">
              <button class="ollama-quick-btn" data-quick-prompt="/explain Summarize project structure and active symbols">Inspect workspace structure</button>
              <button class="ollama-quick-btn" data-quick-prompt="/review Review the currently open file for bugs &amp; type safety">Review active file</button>
              <button class="ollama-quick-btn" data-quick-prompt="/status Check git branch and uncommitted changes">Check Git status &amp; diffs</button>
            </div>
          </div>
        `}
        <div class="cop-composer">
          <textarea class="chat-textarea" data-chat-input="${esc(chatKey)}" placeholder="Ask Ollama Agent to read, write, or edit code..."></textarea>
          <div style="display:flex;align-items:center;justify-content:space-between">
            <span style="font-size:11px;opacity:0.6">127.0.0.1:11434 · ${esc(S.workspaceName)}</span>
            <button class="vs-btn" style="padding:3px 10px;font-size:11.5px" data-chat-send="${esc(chatKey)}">Send</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderWelcomeMarkdownWithButtons(rawText) {
    const lines = String(rawText || "").split("\n");
    return lines.map(line => {
      const trim = line.trim();
      const btnMatch = trim.match(/^\[([^\]]+)\]\(command:([^)]+)\)$/);
      if (btnMatch) {
        return `<div style="margin:8px 0"><button class="vs-btn" style="width:100%" data-cmd="${esc(btnMatch[2])}">${esc(btnMatch[1])}</button></div>`;
      }
      const html = esc(line)
        .replace(/\[([^\]]+)\]\(command:([^)]+)\)/g, '<span class="w-link" style="display:inline" data-cmd="$2">$1</span>')
        .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<span style="color:#4daafc">$1</span>');
      return `<p style="margin:4px 0;font-size:12px;opacity:0.85;line-height:1.45">${html}</p>`;
    }).join("");
  }

  // Persistent Live VS Code Extension Webview Layer (`retainContextWhenHidden: true`)
  const liveWebviews = new Map(); // viewId -> { iframe, loadedGen, ready, queue }

  function ensureWebviewOverlayRoot() {
    let layer = document.getElementById("lcode-persistent-webviews");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "lcode-persistent-webviews";
      layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:35;";
      document.body.appendChild(layer);
    }
    return layer;
  }

  function ensureLiveWebviewIframe(viewId, gen) {
    const layer = ensureWebviewOverlayRoot();
    let rec = liveWebviews.get(viewId);
    if (!rec) {
      const iframe = document.createElement("iframe");
      iframe.dataset.wvid = viewId;
      iframe.setAttribute("allow", "clipboard-read; clipboard-write");
      iframe.style.cssText = "position:fixed;left:-10000px;top:0;width:260px;height:600px;border:none;pointer-events:auto;background:var(--sideBar-background);visibility:hidden;";
      rec = { iframe, loadedGen: 0, ready: false, queue: [] };
      iframe.onload = () => {
        rec.ready = true;
        setTimeout(() => {
          while (rec.queue.length > 0 && rec.iframe.contentWindow) {
            const m = rec.queue.shift();
            rec.iframe.contentWindow.postMessage(m, "*");
          }
        }, 60);
      };
      layer.appendChild(iframe);
      liveWebviews.set(viewId, rec);
    }
    if (gen && rec.loadedGen !== gen) {
      rec.loadedGen = gen;
      rec.ready = false;
      rec.iframe.src = `/api/webview-doc?viewId=${encodeURIComponent(viewId)}&gen=${gen}`;
    }
    syncLiveWebviewBounds();
    return rec;
  }

  function reviveBinaryPayload(val) {
    if (val === null || val === undefined || typeof val !== "object") return val;
    if (typeof val.__lcode_u8__ === "string" && Object.keys(val).length === 1) {
      const bin = atob(val.__lcode_u8__);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return u8;
    }
    if (Array.isArray(val)) return val.map(reviveBinaryPayload);
    const out = {};
    for (const k of Object.keys(val)) out[k] = reviveBinaryPayload(val[k]);
    return out;
  }

  function ensureBodyOverlayRoot() {
    let ov = document.getElementById("wb-body-overlays");
    if (!ov) {
      ov = document.createElement("div");
      ov.id = "wb-body-overlays";
      document.body.appendChild(ov);
    }
    return ov;
  }

  let isSashDragging = false;
  let isItemDragging = false;
  let sashSyncRaf = 0;
  let tbRegionsSynced = false;

  function hasAnyBlockingPopup() {
    return S.openMenuIdx >= 0 || !!S.quickInput || !!S.ctxMenu || !!S.modalDialog || !!S.settingsModalOpen ||
      !!(S.copilot && S.copilot.popover) || !!(window.LCodeEditor && window.LCodeEditor.hasOpenPopup && window.LCodeEditor.hasOpenPopup());
  }

  function syncNativeTitlebarHitRegions() {
    if (!IS_NATIVE_MAC_WINDOW) return;
    try {
      const tb = document.getElementById("wb-titlebar");
      const blocked = (hasAnyBlockingPopup() || isSashDragging || isItemDragging) ? 1 : 0;
      if (!tb || S.zenMode) {
        window.webkit.messageHandlers.lcode.postMessage(`__lcode_tb:0|${blocked}|0|`);
        tbRegionsSynced = true;
        return;
      }
      const tr = tb.getBoundingClientRect();
      if (tr.height < 10) {
        window.webkit.messageHandlers.lcode.postMessage(`__lcode_tb:0|${blocked}|0|`);
        tbRegionsSynced = true;
        return;
      }
      const els = tb.querySelectorAll(".cc-nav-btn, .cc-search, .cc-agent-hub-btn, .tb-btn, .menubar");
      const spans = [];
      els.forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.width > 1 && r.height > 1) {
          spans.push(`${Math.round(r.left)},${Math.round(r.right)}`);
        }
      });
      window.webkit.messageHandlers.lcode.postMessage(`__lcode_tb:1|${blocked}|${Math.round(tr.height)}|${spans.join(";")}`);
      tbRegionsSynced = true;
    } catch (_) {}
  }

  function scheduleSashWebviewAndTermSync() {
    if (sashSyncRaf) return;
    sashSyncRaf = requestAnimationFrame(() => {
      sashSyncRaf = 0;
      syncLiveWebviewBounds();
      if (window.LCodeTerminal && window.LCodeTerminal.fit) window.LCodeTerminal.fit();
    });
  }

  function ensureSashDragShield(orientation) {
    let sh = document.getElementById("wb-sash-drag-shield");
    if (!sh) {
      sh = document.createElement("div");
      sh.id = "wb-sash-drag-shield";
      sh.style.display = "none";
      document.body.appendChild(sh);
    }
    sh.style.display = "block";
    sh.style.cursor = orientation === "h" ? "row-resize" : "col-resize";
    return sh;
  }

  function bindSashResize(sashEl, orientation, onStart) {
    if (!sashEl) return;
    sashEl.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const handlers = onStart(e);
      if (!handlers) return;

      isSashDragging = true;
      sashEl.classList.add("dragging");
      document.body.classList.add(orientation === "h" ? "sash-dragging-h" : "sash-dragging-v");
      const shield = ensureSashDragShield(orientation);
      const pid = e.pointerId;
      try { shield.setPointerCapture(pid); } catch (_) {}
      syncLiveWebviewBounds();

      let ended = false;
      const finish = (ev) => {
        if (ended) return;
        ended = true;
        isSashDragging = false;
        try { sashEl.classList.remove("dragging"); } catch (_) {}
        document.querySelectorAll(".sash-v.dragging, .sash-h.dragging").forEach(el => el.classList.remove("dragging"));
        document.body.classList.remove("sash-dragging-v", "sash-dragging-h");
        try { if (shield.hasPointerCapture && shield.hasPointerCapture(pid)) shield.releasePointerCapture(pid); } catch (_) {}
        shield.style.display = "none";
        shield.onpointermove = null;
        shield.onpointerup = null;
        shield.onpointercancel = null;
        window.removeEventListener("mousemove", onWinMove, true);
        window.removeEventListener("mouseup", finish, true);
        window.removeEventListener("blur", finish);
        if (handlers.onEnd) {
          try { handlers.onEnd(ev); } catch (_) {}
        }
        syncLiveWebviewBounds();
        if (window.LCodeTerminal && window.LCodeTerminal.fit) window.LCodeTerminal.fit();
        schedulePersistSession(60);
      };

      const handleMove = (ev) => {
        if (ended) return;
        if (typeof ev.buttons === "number" && (ev.buttons & 1) === 0) {
          finish(ev);
          return;
        }
        ev.preventDefault();
        if (handlers.onMove) handlers.onMove(ev);
      };

      const onWinMove = (ev) => handleMove(ev);

      shield.onpointermove = handleMove;
      shield.onpointerup = finish;
      shield.onpointercancel = finish;
      window.addEventListener("mousemove", onWinMove, true);
      window.addEventListener("mouseup", finish, true);
      window.addEventListener("blur", finish);
    };
  }

  function syncLiveWebviewBounds() {
    const hasBlockingPopup = isSashDragging || isItemDragging || hasAnyBlockingPopup();
    const visibleSlots = new Map();
    if (!S.zenMode) {
      document.querySelectorAll(".wb-wv-slot[data-wvid]").forEach(slot => {
        const vid = slot.dataset.wvid;
        if (!vid) return;
        const rect = slot.getBoundingClientRect();
        if (rect.width > 20 && rect.height > 20) {
          visibleSlots.set(vid, rect);
        }
      });
    }

    for (const [vid, rec] of liveWebviews.entries()) {
      const rect = visibleSlots.get(vid);
      if (rect && rec.loadedGen > 0) {
        rec.iframe.style.left = Math.round(rect.left) + "px";
        rec.iframe.style.top = Math.round(rect.top) + "px";
        rec.iframe.style.width = Math.round(rect.width) + "px";
        rec.iframe.style.height = Math.round(rect.height) + "px";
        rec.iframe.style.visibility = "visible";
        rec.iframe.style.pointerEvents = hasBlockingPopup ? "none" : "auto";
      } else {
        rec.iframe.style.left = "-10000px";
        rec.iframe.style.visibility = "hidden";
        rec.iframe.style.pointerEvents = "none";
      }
    }
    syncNativeTitlebarHitRegions();
  }
  window.lcodeSyncPopups = syncLiveWebviewBounds;

  window.addEventListener("resize", syncLiveWebviewBounds);
  if (typeof ResizeObserver === "function") {
    const wvRo = new ResizeObserver(() => {
      syncLiveWebviewBounds();
      requestAnimationFrame(syncLiveWebviewBounds);
    });
    wvRo.observe(document.documentElement);
    document.addEventListener("DOMContentLoaded", () => {
      const root = document.getElementById("workbench");
      if (root) wvRo.observe(root);
    });
    setTimeout(() => {
      const root = document.getElementById("workbench");
      if (root) wvRo.observe(root);
    }, 50);
  }
  window.addEventListener("message", (ev) => {
    const d = ev.data;
    if (d && d.__lcode_wv_rpc && d.viewId) {
      rpc("webview.message", { viewId: d.viewId, payload: d.payload }).catch(() => {});
    }
  });

  function findExtensionContainer(extId) {
    const low = String(extId || "").toLowerCase();
    for (const list of [S.activityContainers || [], S.secondaryContainers || []]) {
      const found = list.find(vc => String(vc.extId || "").toLowerCase() === low && (vc.views || []).some(v => v.viewType === "webview"));
      if (found) return found;
    }
    return null;
  }

  function isRealExtWebviewInstalled(extId) {
    return !!findExtensionContainer(extId);
  }

  function focusExtensionContainerById(extId, preserveEditor = false) {
    const vc = findExtensionContainer(extId);
    if (!vc) return null;
    if (!S.agentsWindowMode) {
      const inPrimary = (S.activityContainers || []).some(x => x.id === vc.id);
      if (inPrimary) {
        S.activeActivity = "extvc:" + vc.id;
        if (preserveEditor && S.sidebarVisible && document.getElementById("wb-sidebar")) {
          renderSidebar();
          return vc;
        }
        S.sidebarVisible = true;
      } else {
        if (preserveEditor && S.auxVisible && document.getElementById("wb-auxbar")) {
          S.auxMode = "extvc:" + vc.id;
          const aux = document.getElementById("wb-auxbar");
          aux.innerHTML = renderAuxBarInnerHtml();
          bindAuxBarEvents(aux);
          syncLiveWebviewBounds();
          return vc;
        }
        S.auxVisible = true;
        S.auxMode = "extvc:" + vc.id;
      }
      renderWorkbench();
    }
    return vc;
  }

  async function ensureExtWebviewReady(extId, viewId) {
    if (!extId || !viewId) return false;
    if (S.webviewGens[viewId]) {
      ensureLiveWebviewIframe(viewId, S.webviewGens[viewId]);
      return true;
    }
    S.webviewRequested[viewId] = true;
    try {
      const res = await rpc("webview.resolve", { extId, viewId, force: false });
      if (res && res.ok && res.gen) {
        S.webviewGens[viewId] = res.gen;
        ensureLiveWebviewIframe(viewId, res.gen);
        document.querySelectorAll(`.wb-wv-slot[data-wvid="${CSS.escape(viewId)}"]`).forEach(s => { s.innerHTML = ""; });
        syncLiveWebviewBounds();
        return true;
      }
    } catch (_) {}
    S.webviewRequested[viewId] = false;
    return false;
  }

  function requestExtensionWebviewResolve(extId, viewId, force = false) {
    if (!extId || !viewId) return;
    if (!force && S.webviewGens[viewId]) {
      ensureLiveWebviewIframe(viewId, S.webviewGens[viewId]);
      return;
    }
    if (!force && S.webviewRequested[viewId]) return;
    S.webviewRequested[viewId] = true;
    rpc("webview.resolve", { extId, viewId, force }).then(res => {
      if (res && res.ok && res.gen) {
        S.webviewGens[viewId] = res.gen;
        ensureLiveWebviewIframe(viewId, res.gen);
        document.querySelectorAll(`.wb-wv-slot[data-wvid="${CSS.escape(viewId)}"]`).forEach(s => { s.innerHTML = ""; });
        syncLiveWebviewBounds();
      } else if (!res || !res.ok) {
        S.webviewRequested[viewId] = false;
      }
    }).catch(() => {
      S.webviewRequested[viewId] = false;
    });
  }

  function bindExtViewBodyInteractions(container) {
    if (!container) return;
    container.querySelectorAll("[data-cmd]").forEach(el => {
      el.onclick = (e) => { e.stopPropagation(); execCommand(el.dataset.cmd); };
    });
    container.querySelectorAll("[data-exttree-node]").forEach(el => {
      el.onclick = async (e) => {
        e.stopPropagation();
        const viewId = el.dataset.exttreeView;
        const extId = el.dataset.exttreeExt;
        const nodeId = el.dataset.exttreeNode;
        const col = Number(el.dataset.exttreeCol) || 0;
        const cmd = el.dataset.exttreeCmd;
        const argTok = el.dataset.exttreeArg;

        if (col > 0) {
          const st = S.extTrees[viewId];
          if (st) {
            const curExp = !!st.expanded[nodeId];
            st.expanded[nodeId] = !curExp;
            refreshExtViewBodiesInPlace(viewId);
            if (!curExp && !st.childrenByNode[nodeId]) {
              try {
                const res = await rpc("tree.children", { extId, viewId, nodeId });
                st.childrenByNode[nodeId] = (res && res.items) || [];
              } catch (_) {
                st.childrenByNode[nodeId] = [];
              }
              refreshExtViewBodiesInPlace(viewId);
            }
          }
        } else if (cmd === "__open_resource__" && argTok) {
          openFile(argTok);
        } else if (cmd) {
          rpc("command.exec", { command: cmd, extId, argToken: argTok }).catch(() => {});
        }
      };
    });
  }

  function findContributedViewDef(viewId) {
    const bv = (S.builtinViews || []).find(v => v.id === viewId);
    if (bv) return { vw: bv, extId: bv.extId, extDisplayName: bv.extDisplayName || bv.extId, extCmds: [], isFirst: false };
    for (const vc of [...(S.activityContainers || []), ...(S.secondaryContainers || [])]) {
      const idx = (vc.views || []).findIndex(v => v.id === viewId);
      if (idx >= 0) {
        return {
          vw: vc.views[idx],
          extId: vc.extId,
          extDisplayName: vc.extDisplayName || vc.title,
          extCmds: S.commands.filter(c => c.extId === vc.extId),
          isFirst: idx === 0
        };
      }
    }
    return null;
  }

  function refreshExtViewBodiesInPlace(viewId) {
    const found = findContributedViewDef(viewId);
    if (!found) return;
    document.querySelectorAll(`[data-extview-body="${CSS.escape(viewId)}"]`).forEach(box => {
      box.innerHTML = renderExtTreeOrWelcomeInnerHtml(found.extId, found.extDisplayName, found.vw, found.extCmds, found.isFirst);
      bindExtViewBodyInteractions(box);
    });
  }

  function ensureExtensionTreeLoaded(extId, viewId, force = false) {
    if (!extId || !viewId) return;
    let st = S.extTrees[viewId];
    if (!st) {
      st = { extId, loading: false, loaded: false, hasProvider: false, items: [], childrenByNode: {}, expanded: {} };
      S.extTrees[viewId] = st;
    }
    if (st.loading || (st.loaded && !force)) return;
    st.loading = true;
    rpc("tree.children", { extId, viewId, nodeId: "" }).then(res => {
      st.loading = false;
      st.loaded = true;
      st.hasProvider = !!(res && res.hasProvider);
      st.items = (res && res.items) || [];
      refreshExtViewBodiesInPlace(viewId);
    }).catch(() => {
      st.loading = false;
      st.loaded = true;
      refreshExtViewBodiesInPlace(viewId);
    });
  }

  function renderTreeItemIconHtml(ic) {
    if (!ic || ic.kind === "none" || !ic.value) return "";
    if (ic.kind === "codicon") return `<span style="display:inline-flex;opacity:0.85">${I.codiconByName(ic.value, 14)}</span>`;
    if (ic.kind === "svg") return `<span style="display:inline-flex">${I.normalizeActivitySvg(ic.value, 14)}</span>`;
    if (ic.kind === "url") {
      return `<svg width="14" height="14" viewBox="0 0 14 14" style="flex-shrink:0"><image href="${esc(ic.value)}" x="0" y="0" width="14" height="14" preserveAspectRatio="xMidYMid meet"/></svg>`;
    }
    return "";
  }

  function renderExtTreeNodesHtml(extId, viewId, items, depth = 0) {
    const st = S.extTrees[viewId] || { childrenByNode: {}, expanded: {} };
    return (items || []).map(it => {
      const dispLabel = String(it.label || it.description || it.tooltip || "").trim();
      if (!dispLabel) return "";
      const hasKids = it.collapsibleState > 0;
      const isExp = !!st.expanded[it.nodeId] || (it.collapsibleState === 2 && st.expanded[it.nodeId] !== false);
      const pad = 8 + depth * 12;
      let html = `
        <div class="tree-row" style="padding-left:${pad}px" title="${esc(it.tooltip || dispLabel)}"
             data-exttree-view="${esc(viewId)}" data-exttree-ext="${esc(extId)}"
             data-exttree-node="${esc(it.nodeId)}" data-exttree-col="${it.collapsibleState}"
             data-exttree-cmd="${esc(it.command || "")}" data-exttree-arg="${esc(it.argToken || "")}">
          <span style="width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;opacity:0.82">
            ${hasKids ? (isExp ? I.chevronDown : I.chevronRight) : ""}
          </span>
          ${renderTreeItemIconHtml(it.icon)}
          <span class="fname">${I.renderTextWithCodicons(dispLabel, esc, 13)}</span>
          ${it.description && it.label ? `<span style="font-size:11px;opacity:0.55;margin-left:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.description)}</span>` : ""}
        </div>
      `;
      if (hasKids && isExp && st.childrenByNode[it.nodeId]) {
        html += renderExtTreeNodesHtml(extId, viewId, st.childrenByNode[it.nodeId], depth + 1);
      }
      return html;
    }).join("");
  }

  function renderExtTreeOrWelcomeInnerHtml(extId, extDisplayName, vw, extCmds, isFirst) {
    setTimeout(() => ensureExtensionTreeLoaded(extId, vw.id), 0);
    const st = S.extTrees[vw.id];
    const nonEmptyItems = (st && st.hasProvider && Array.isArray(st.items))
      ? st.items.filter(it => String(it.label || it.description || "").trim() !== "")
      : [];
    if (nonEmptyItems.length > 0) {
      return `<div style="padding:2px 0">${renderExtTreeNodesHtml(extId, vw.id, nonEmptyItems, 0)}</div>`;
    }
    const primaryWelcome = (vw.welcomes && vw.welcomes.length) ? [vw.welcomes[0]] : [];
    return `
      <div style="padding:8px 14px">
        ${st && st.loading ? `<div style="font-size:11.5px;opacity:0.65;margin-bottom:4px">Loading ${esc(vw.name || extDisplayName)}...</div>` : ""}
        ${primaryWelcome.length
          ? primaryWelcome.map(renderWelcomeMarkdownWithButtons).join("")
          : `<div style="font-size:12px;opacity:0.72">${esc( st && st.loaded ? `No ${vw.name} items in the current workspace.` : `${extDisplayName} — ${vw.name}` )}</div>`}
        ${isFirst && extCmds && extCmds.length ? `
          <div style="display:flex;flex-direction:column;gap:4px;margin-top:6px">
            ${extCmds.slice(0, 6).map(c => `
              <div class="tree-row" style="padding-left:6px" data-cmd="${esc(c.command)}">
                ${I.play}
                <span class="fname">${esc(c.title.replace(/^[^:]+:\s*/, ""))}</span>
              </div>
            `).join("")}
          </div>
        ` : ""}
      </div>
    `;
  }

  function renderExtTreeOrWelcomeBodyHtml(extId, extDisplayName, vw, extCmds, isFirst) {
    return `<div data-extview-body="${esc(vw.id)}">${renderExtTreeOrWelcomeInnerHtml(extId, extDisplayName, vw, extCmds, isFirst)}</div>`;
  }

  function renderContributedBuiltinViewsHtml(containerName) {
    const matching = (S.builtinViews || []).filter(v => v.container === containerName);
    if (!matching.length) return "";
    return matching.map(vw => {
      const skey = `builtin:${containerName}:${vw.id}`;
      const open = S.extSectionOpen[skey] === true;
      const paneId = `extpane-${skey}`;
      return `
        <div class="sash-h sb-stack-sash"></div>
        <div class="sb-section-hdr" data-tog-extsec="${esc(skey)}" data-sec-open="${open ? "1" : "0"}">
          <span class="left">${open ? I.chevronDown : I.chevronRight} <span>${esc(vw.name.toUpperCase())}</span></span>
        </div>
        ${open ? `
          <div class="sb-scroll sb-resizable-pane" data-pane-id="${esc(paneId)}" data-default-weight="0.45" style="${paneFlexStyle(paneId, 0.45)}">
            ${vw.viewType === "webview"
              ? (() => { setTimeout(() => requestExtensionWebviewResolve(vw.extId, vw.id), 0); return `<div class="wb-wv-slot" data-wvid="${esc(vw.id)}" data-wvext="${esc(vw.extId)}" style="width:100%;height:100%;min-height:120px"></div>`; })()
              : renderExtTreeOrWelcomeBodyHtml(vw.extId, vw.extDisplayName, vw, [], false)}
          </div>
        ` : ""}
      `;
    }).join("");
  }

  function renderContributedActivitySidebar(vc) {
    const sig = (vc.id + " " + vc.extId).toLowerCase();
    if (sig.includes("copilot")) return renderCopilotNativeUI(false);

    // Mount REAL built-in extension Webview UI (`WebviewViewProvider`) for any container with `webview` view(s)!
    const wvViews = (vc.views || []).filter(v => v.viewType === "webview");
    if (wvViews.length > 0) {
      const chosenId = S.activeContainerSubView[vc.id] && wvViews.some(v => v.id === S.activeContainerSubView[vc.id])
        ? S.activeContainerSubView[vc.id]
        : wvViews[0].id;
      const activeWv = wvViews.find(v => v.id === chosenId) || wvViews[0];
      setTimeout(() => requestExtensionWebviewResolve(vc.extId, activeWv.id), 0);
      const isAgy = sig.includes("antigravity");
      const loadingBarHtml = S.webviewGens[activeWv.id]
        ? ""
        : `<div class="vs-wv-loading-bar"><div class="vs-wv-loading-runner"></div></div>`;
      return `
        <div class="sb-title">
          <span>${esc(vc.title)}</span>
          <div class="sb-actions">
            ${isAgy ? `
              <span class="icon-btn" data-cmd="antigravity.startNewConversation" title="New Conversation">${I.plus}</span>
              <span class="icon-btn" data-cmd="antigravity.feedback" title="Provide Feedback">${I.feedback}</span>
            ` : ""}
            <span class="icon-btn" data-reload-wv="${esc(activeWv.id)}" data-reload-ext="${esc(vc.extId)}" title="Reload Webview">${I.refresh}</span>
            <span class="icon-btn" data-open-extdetail="${esc(vc.extId)}" title="Extension Details (${esc(vc.extDisplayName)})">${I.settingsSm}</span>
          </div>
        </div>
        ${wvViews.length > 1 ? `
          <div class="wv-subtabs-bar">
            ${wvViews.map(v => `
              <span class="wv-subtab-pill ${v.id === activeWv.id ? "active" : ""}" data-wv-subtab="${esc(v.id)}" data-wv-vc="${esc(vc.id)}">${esc(v.name || v.id)}</span>
            `).join("")}
          </div>
        ` : ""}
        <div class="wb-wv-slot" id="wb-sidebar-wv-slot" data-wvid="${esc(activeWv.id)}" data-wvext="${esc(vc.extId)}" style="flex:1;min-height:0;display:flex;flex-direction:column;position:relative">
          ${loadingBarHtml}
        </div>
      `;
    }

    const extCmds = S.commands.filter(c => c.extId === vc.extId);
    const views = (vc.views || []).length ? vc.views : [{ id: vc.id + ".main", name: vc.title, visibility: "expanded", welcomes: [] }];
    return `
      <div class="sb-title">
        <span>${esc(vc.title)}</span>
        <div class="sb-actions">
          <span class="icon-btn" data-refresh-extvc="${esc(vc.id)}" title="Refresh Views">${I.refresh}</span>
          <span class="icon-btn" data-open-extdetail="${esc(vc.extId)}" title="Manage ${esc(vc.extDisplayName)}">${I.settingsSm}</span>
        </div>
      </div>
      ${views.map((vw, idx) => {
        const skey = `${vc.id}:${vw.id}`;
        const open = S.extSectionOpen[skey] != null ? S.extSectionOpen[skey] : (vw.visibility !== "collapsed");
        const paneId = `extpane-${skey}`;
        return `
          ${idx > 0 ? `<div class="sash-h sb-stack-sash"></div>` : ""}
          <div class="sb-section-hdr ${idx === 0 ? "no-top-border" : ""}" data-tog-extsec="${esc(skey)}" data-sec-open="${open ? "1" : "0"}">
            <span class="left">${open ? I.chevronDown : I.chevronRight} <span>${esc(vw.name || vc.title)}</span></span>
          </div>
          ${open ? `
            <div class="sb-scroll sb-resizable-pane" data-pane-id="${esc(paneId)}" data-default-weight="1" style="${paneFlexStyle(paneId, 1)}">
              ${renderExtTreeOrWelcomeBodyHtml(vc.extId, vc.extDisplayName, vw, extCmds, idx === 0)}
            </div>
          ` : ""}
        `;
      }).join("")}
    `;
  }

  function renderSidebarInner() {
    if (S.activeActivity === "copilot-chat") {
      return renderCopilotNativeUI(false);
    }

    if (S.activeActivity.startsWith("extvc:")) {
      const vcId = S.activeActivity.slice(6);
      const vc = (S.activityContainers || []).find(x => x.id === vcId);
      if (vc) return renderContributedActivitySidebar(vc);
    }

    if (S.activeActivity === "explorer") {
      if (!S.workspace) {
        return `
          <div class="sb-title">
            <span>Explorer</span>
            <div class="sb-actions">
              <span class="icon-btn" id="btn-explorer-more" title="Views and More Actions...">${I.ellipsis}</span>
            </div>
          </div>
          <div class="sb-section-hdr no-top-border">
            <span class="left">${I.chevronDown} <span>NO FOLDER OPENED</span></span>
          </div>
          <div class="sb-pane-pad" style="padding:12px 20px 16px;gap:12px;font-size:13px;line-height:1.45">
            <div style="opacity:0.88">You have not yet opened a folder.</div>
            <button class="vs-btn" style="width:100%" data-cmd="workbench.action.files.openFolder">Open Folder</button>
            <div style="opacity:0.78;font-size:12.5px">Opening a folder will close all currently open editors.</div>
          </div>
          <div class="sash-h sb-stack-sash"></div>
          <div class="sb-section-hdr" id="tog-outline">
            <span class="left">${S.outlineExpanded ? I.chevronDown : I.chevronRight} <span>OUTLINE</span></span>
          </div>
          ${S.outlineExpanded ? `<div id="explorer-outline-body" class="sb-resizable-pane" style="padding:6px 18px;font-size:12px;opacity:0.72">The active editor cannot provide outline information.</div>` : ""}
          <div class="sash-h sb-stack-sash"></div>
          <div class="sb-section-hdr" id="tog-timeline">
            <span class="left">${S.timelineExpanded ? I.chevronDown : I.chevronRight} <span>TIMELINE</span></span>
          </div>
          ${S.timelineExpanded ? `<div class="sb-resizable-pane" style="padding:6px 18px;font-size:12px;opacity:0.72">The active editor cannot provide timeline information.</div>` : ""}
        `;
      }
      const gmap = gitStatusMap();
      const openTabs = activeGroup().tabs;
      return `
        <div class="sb-title">
          <span>Explorer</span>
          <div class="sb-actions">
            <span class="icon-btn" id="btn-explorer-more" title="Views and More Actions...">${I.ellipsis}</span>
          </div>
        </div>
        ${S.showOpenEditors ? `
          <div class="sb-section-hdr no-top-border" id="tog-open-editors"><span class="left">${I.chevronDown} OPEN EDITORS</span></div>
          <div class="sb-resizable-pane" data-pane-id="exp-open" data-default-weight="0.35" style="${paneFlexStyle("exp-open", 0.35)};padding:2px 0">
            ${openTabs.map(t => `
              <div class="tree-row ${t.id === activeGroup().activeTabId ? "selected" : ""}" style="padding-left:20px" data-opentab="${esc(t.id)}">
                ${I.fileIcon(t.title, false)}
                <span class="fname">${esc(t.title)}</span>
                ${t.dirty ? `<span class="dirty-dot"></span>` : ""}
              </div>
            `).join("")}
          </div>
          <div class="sash-h sb-stack-sash"></div>
        ` : ""}
        <div class="sb-section-hdr ${S.showOpenEditors ? "" : "no-top-border"}" id="tog-workspace-tree">
          <span class="left">${S.workspaceTreeExpanded !== false ? I.chevronDown : I.chevronRight} <span>${esc(S.workspaceName)}</span></span>
          <div class="hdr-hover-actions">
            <span class="icon-btn" data-cmd="explorer.newFile" title="New File... (${esc(formatAccel("⌃⌥⌘N"))})">${I.newFile}</span>
            <span class="icon-btn" data-cmd="explorer.newFolder" title="New Folder...">${I.newFolder}</span>
            <span class="icon-btn" id="btn-refresh-tree" title="Refresh Explorer">${I.refresh}</span>
            <span class="icon-btn" data-cmd="workbench.files.action.collapseExplorerFolders" title="Collapse Folders in Explorer">${I.collapseAll}</span>
          </div>
        </div>
        ${S.workspaceTreeExpanded !== false ? `<div class="sb-scroll sb-resizable-pane" id="explorer-tree-scroll" data-pane-id="exp-tree" data-default-weight="1.8" style="${paneFlexStyle("exp-tree", 1.8)}">${
          S.tree && S.tree.length > 0
            ? renderTreeNodes(S.tree, 0, gmap)
            : (S.treeLoading
                ? `<div style="padding:10px 18px;font-size:12px;opacity:0.65">Loading ${esc(S.workspaceName)}...</div>`
                : `<div style="padding:10px 18px;font-size:12px;display:flex;flex-direction:column;gap:8px">
                    <span style="opacity:0.75">No files listed in <code>${esc(S.workspaceName)}</code>.</span>
                    ${S.workspace.startsWith("/Volumes/") ? `<button class="vs-btn" style="width:100%" data-cmd="workbench.action.files.openFolder">Allow Access to External Volume...</button>` : ""}
                  </div>`)
        }</div>` : ""}
        <div class="sash-h sb-stack-sash"></div>
        <div class="sb-section-hdr" id="tog-outline">
          <span class="left">${S.outlineExpanded ? I.chevronDown : I.chevronRight} <span>OUTLINE</span></span>
        </div>
        ${S.outlineExpanded ? `<div id="explorer-outline-body" class="sb-resizable-pane" data-pane-id="exp-outline" data-default-weight="0.6" style="${paneFlexStyle("exp-outline", 0.6)};padding:2px 0">${renderOutlineItemsHtml()}</div>` : ""}
        <div class="sash-h sb-stack-sash"></div>
        <div class="sb-section-hdr" id="tog-timeline">
          <span class="left">${S.timelineExpanded ? I.chevronDown : I.chevronRight} <span>TIMELINE</span></span>
        </div>
        ${S.timelineExpanded ? `<div class="sb-resizable-pane" data-pane-id="exp-timeline" data-default-weight="0.45" style="${paneFlexStyle("exp-timeline", 0.45)};padding:6px 16px;font-size:12px;opacity:0.7">Git file history ready (${esc(S.git.branch || "main")})</div>` : ""}
        ${renderContributedBuiltinViewsHtml("explorer")}
      `;
    }

    if (S.activeActivity === "search") {
      const totalMatches = S.searchResults.reduce((a, f) => a + (f.matches ? f.matches.length : 0), 0);
      return `
        <div class="sb-title"><span>Search</span><div class="sb-actions"><span class="icon-btn" id="btn-clear-search" title="Clear Search Results">${I.refresh}</span></div></div>
        <div class="sb-pane-pad">
          <div class="vs-input-wrap">
            <input id="global-search-input" class="vs-input" placeholder="Search" value="${esc(S.searchQuery)}" />
            <span class="opt-toggle ${S.searchCase ? "on" : ""}" id="tog-case" title="Match Case">${I.caseSensitive}</span>
            <span class="opt-toggle ${S.searchWord ? "on" : ""}" id="tog-word" title="Match Whole Word">${I.wholeWord}</span>
          </div>
          <div class="vs-input-wrap">
            <input id="global-replace-input" class="vs-input" placeholder="Replace" value="${esc(S.replaceQuery)}" />
            <span class="opt-toggle" id="btn-replace-all" title="Replace All in Workspace">${I.replaceAll}</span>
          </div>
          ${S.searchQuery ? `<div style="font-size:11.5px;opacity:0.7">${totalMatches} results in ${S.searchResults.length} files</div>` : ""}
        </div>
        <div class="sb-scroll">
          ${S.searchResults.map(f => `
            <div>
              <div class="tree-row" style="padding-left:10px;font-weight:600" data-tpath="${esc(f.file)}" data-isdir="0">
                ${I.fileIcon(f.file, false)}
                <span class="fname">${esc(f.file)}</span>
                <span class="panel-badge">${f.matches.length}</span>
              </div>
              ${(f.matches || []).slice(0, 25).map(m => `
                <div class="tree-row" style="padding-left:28px;font-family:var(--vscode-mono);font-size:11.5px;opacity:0.86" data-searchjump="${esc(f.file)}:${m.line}:${m.col}">
                  <span style="opacity:0.55">${m.line}:</span>
                  <span class="fname">${esc(m.text.trim())}</span>
                </div>
              `).join("")}
            </div>
          `).join("")}
        </div>
      `;
    }

    if (S.activeActivity === "scm") {
      if (!S.git.isRepo) {
        return `
          <div class="sb-title"><span>Source Control</span></div>
          <div class="sb-pane-pad">
            <p style="opacity:0.8;line-height:1.45;margin-bottom:8px">The folder currently open does not have a Git repository.</p>
            <button class="vs-btn" id="btn-git-init">Initialize Repository</button>
          </div>
        `;
      }
      const changes = [...(S.git.unstaged || []), ...(S.git.untracked || [])];
      return `
        <div class="sb-title">
          <span>Source Control</span>
          <div class="sb-actions">
            <span class="icon-btn" id="btn-git-refresh" title="Refresh">${I.refresh}</span>
            <span class="icon-btn" id="btn-scm-more" title="Views and More Actions...">${I.ellipsis}</span>
          </div>
        </div>
        <div class="sb-pane-pad">
          <div class="vs-input-wrap">
            <input id="git-commit-input" class="vs-input" placeholder="Message (⌘Enter to commit on '${esc(S.git.branch)}')" value="${esc(S.gitCommitMsg)}" />
          </div>
          <button class="vs-btn" id="btn-git-commit">${I.check} <span>Commit</span></button>
        </div>
        ${(S.git.staged || []).length > 0 ? `
          <div class="sb-section-hdr" id="tog-scm-staged">
            <span class="left">${S.scmStagedOpen ? I.chevronDown : I.chevronRight} <span>Staged Changes</span></span>
            <div style="display:flex;align-items:center;gap:4px"><span class="icon-btn" id="btn-git-unstage-all" title="Unstage All">${I.minus}</span> <span class="panel-badge">${S.git.staged.length}</span></div>
          </div>
          ${S.scmStagedOpen ? `
            <div class="sb-resizable-pane" data-pane-id="scm-staged" data-default-weight="0.7" style="${paneFlexStyle("scm-staged", 0.7)}">
              ${S.git.staged.map(c => `
                <div class="tree-row" style="padding-left:16px" data-gitdiff="${esc(c.file)}" data-staged="1">
                  ${I.fileIcon(c.file, false)}
                  <span class="fname">${esc(c.file)}</span>
                  <span class="icon-btn" data-gitunstage="${esc(c.file)}" title="Unstage">${I.minus}</span>
                  <span class="git-tag git-${c.status}">${c.status}</span>
                </div>
              `).join("")}
            </div>
          ` : ""}
          <div class="sash-h sb-stack-sash"></div>
        ` : ""}
        <div class="sb-section-hdr" id="tog-scm-changes">
          <span class="left">${S.scmChangesOpen ? I.chevronDown : I.chevronRight} <span>Changes</span></span>
          <div style="display:flex;align-items:center;gap:4px"><span class="icon-btn" id="btn-git-stage-all" title="Stage All">${I.plus}</span> <span class="panel-badge">${changes.length}</span></div>
        </div>
        ${S.scmChangesOpen ? `
          <div class="sb-scroll sb-resizable-pane" data-pane-id="scm-changes" data-default-weight="1.3" style="${paneFlexStyle("scm-changes", 1.3)}">
            ${changes.map(c => `
              <div class="tree-row" style="padding-left:16px" data-gitdiff="${esc(c.file)}" data-staged="0">
                ${I.fileIcon(c.file, false)}
                <span class="fname">${esc(c.file)}</span>
                <span class="icon-btn" data-gitdiscard="${esc(c.file)}" title="Discard Changes">${I.discard}</span>
                <span class="icon-btn" data-gitstage="${esc(c.file)}" title="Stage Changes">${I.plus}</span>
                <span class="git-tag git-${c.status}">${c.status}</span>
              </div>
            `).join("")}
          </div>
        ` : ""}
      `;
    }

    if (S.activeActivity === "debug") {
      const bps = Object.entries(S.debug.breakpoints || {}).flatMap(([f, lines]) => (lines || []).map(l => ({ file: f, line: l })));
      return `
        <div class="sb-title"><span>Run and Debug</span><div class="sb-actions"><span class="icon-btn" id="btn-debug-more" title="Views and More Actions...">${I.ellipsis}</span></div></div>
        <div class="sb-pane-pad">
          <div style="display:flex;gap:6px">
            <button class="vs-btn" style="flex:1" data-cmd="workbench.action.debug.start">${I.play} <span>Run and Debug (F5)</span></button>
          </div>
          ${S.debug.active ? `
            <div style="display:flex;gap:4px;justify-content:center;padding-top:4px">
              <button class="vs-btn secondary" data-cmd="workbench.action.debug.continue" title="Continue">${I.debugContinue}</button>
              <button class="vs-btn secondary" data-cmd="workbench.action.debug.stepOver" title="Step Over (F10)">${I.debugStepOver}</button>
              <button class="vs-btn secondary" data-cmd="workbench.action.debug.stepInto" title="Step Into (F11)">${I.debugStepInto}</button>
              <button class="vs-btn secondary" data-cmd="workbench.action.debug.stepOut" title="Step Out">${I.debugStepOut}</button>
              <button class="vs-btn secondary" data-cmd="workbench.action.debug.stop" title="Stop">${I.debugStop}</button>
            </div>
          ` : ""}
        </div>
        <div class="sb-section-hdr" id="tog-dbg-vars"><span class="left">${S.dbgVarsOpen ? I.chevronDown : I.chevronRight} <span>VARIABLES</span></span></div>
        ${S.dbgVarsOpen ? `
          <div class="sb-resizable-pane" data-pane-id="dbg-vars" data-default-weight="0.8" style="${paneFlexStyle("dbg-vars", 0.8)};padding:6px 16px;font-family:var(--vscode-mono);font-size:12px">
            ${(S.debug.locals || []).length ? S.debug.locals.map(v => `<div><span style="color:var(--tok-variable)">${esc(v.name)}</span> = <span style="color:var(--tok-string)">${esc(v.value)}</span></div>`).join("") : `<span style="opacity:0.55">Not paused</span>`}
          </div>
        ` : ""}
        <div class="sash-h sb-stack-sash"></div>
        <div class="sb-section-hdr" id="tog-dbg-stack"><span class="left">${S.dbgStackOpen ? I.chevronDown : I.chevronRight} <span>CALL STACK</span></span></div>
        ${S.dbgStackOpen ? `
          <div class="sb-resizable-pane" data-pane-id="dbg-stack" data-default-weight="0.8" style="${paneFlexStyle("dbg-stack", 0.8)};padding:6px 16px;font-family:var(--vscode-mono);font-size:12px">
            ${(S.debug.stack || []).length ? S.debug.stack.map(fr => `<div style="padding:2px 0">${esc(fr)}</div>`).join("") : `<span style="opacity:0.55">No active debug session</span>`}
          </div>
        ` : ""}
        <div class="sash-h sb-stack-sash"></div>
        <div class="sb-section-hdr" id="tog-dbg-bps"><span class="left">${S.dbgBpsOpen ? I.chevronDown : I.chevronRight} <span>BREAKPOINTS</span></span><span class="panel-badge">${bps.length}</span></div>
        ${S.dbgBpsOpen ? `
          <div class="sb-scroll sb-resizable-pane" data-pane-id="dbg-bps" data-default-weight="1.1" style="${paneFlexStyle("dbg-bps", 1.1)}">
            ${bps.map(b => `
              <div class="tree-row" style="padding-left:16px" data-searchjump="${esc(b.file)}:${b.line}:1">
                ${I.dotRed}
                <span class="fname">${esc(b.file)}</span>
                <span style="opacity:0.6">:${b.line}</span>
              </div>
            `).join("")}
          </div>
        ` : ""}
      `;
    }

    // Extensions view: Shows BOTH Installed AND Popular/Marketplace simultaneously with REAL per-plugin icons & resizable sash!
    const installedSet = new Set((S.extensions || []).map(e => e.id));
    const q = S.extQuery.trim().toLowerCase();
    const installedFiltered = (S.extensions || []).filter(e =>
      !q || (e.displayName || e.name || "").toLowerCase().includes(q) || (e.description || "").toLowerCase().includes(q) || (e.id || "").toLowerCase().includes(q)
    );
    const marketList = q ? S.marketplaceResults : S.popularExtensions;

    return `
      <div class="sb-title">
        <span>Extensions</span>
        <div class="sb-actions">
          <span class="icon-btn" id="btn-install-vsix" title="Install from VSIX...">${I.plus}</span>
          <span class="icon-btn" id="btn-refresh-exts" title="Refresh Extensions">${I.refresh}</span>
          <span class="icon-btn" id="btn-ext-more" title="Views and More Actions...">${I.ellipsis}</span>
        </div>
      </div>
      <div class="sb-pane-pad">
        <div class="vs-input-wrap">
          <input id="ext-search-input" class="vs-input" placeholder="Search Extensions in Marketplace" value="${esc(S.extQuery)}" />
        </div>
      </div>
      <div class="sb-section-hdr" id="tog-ext-installed">
        <span class="left">${S.extInstalledOpen ? I.chevronDown : I.chevronRight} <span>INSTALLED</span></span>
        <span class="panel-badge">${installedFiltered.length}</span>
      </div>
      ${S.extInstalledOpen ? `
        <div class="sb-scroll sb-resizable-pane" id="ext-installed-scroll" data-pane-id="ext-installed" data-default-weight="1.0" style="${paneFlexStyle("ext-installed", 1.0)}">
          ${installedFiltered.map(ex => renderExtensionCardHtml(ex, installedSet)).join("")}
        </div>
      ` : ""}
      <div class="sash-h sb-stack-sash"></div>
      <div class="sb-section-hdr" id="tog-ext-market">
        <span class="left">${S.extMarketOpen ? I.chevronDown : I.chevronRight} <span>${q ? "MARKETPLACE RESULTS" : "POPULAR — MARKETPLACE"}</span></span>
        <span class="panel-badge">${marketList.length}</span>
      </div>
      ${S.extMarketOpen ? `
        <div class="sb-scroll sb-resizable-pane" id="ext-market-scroll" data-pane-id="ext-market" data-default-weight="1.15" style="${paneFlexStyle("ext-market", 1.15)}">
          ${marketList.length
            ? marketList.map(ex => renderExtensionCardHtml(ex, installedSet)).join("")
            : `<div style="padding:14px 16px;opacity:0.65;font-size:12px">Loading Visual Studio Marketplace extensions...</div>`}
        </div>
      ` : ""}
    `;
  }

  function renderEmptyWatermarkHtml() {
    const modKey = IS_MAC_OS ? "⌘" : "Ctrl";
    const shiftKey = IS_MAC_OS ? "⇧" : "Shift";
    const ctrlKey = IS_MAC_OS ? "⌃" : "Ctrl";
    return `
      <div class="empty-watermark">
        <div class="wm-logo">${I.watermarkLogo}</div>
        <div class="wm-shortcuts">
          <span class="lbl">New Text File</span><span><span class="wm-key">${modKey}</span> <span class="wm-key">N</span></span>
          <span class="lbl">Show All Commands</span><span><span class="wm-key">${shiftKey}</span> <span class="wm-key">${modKey}</span> <span class="wm-key">P</span></span>
          <span class="lbl">Go to File</span><span><span class="wm-key">${modKey}</span> <span class="wm-key">P</span></span>
          <span class="lbl">Find in Files</span><span><span class="wm-key">${shiftKey}</span> <span class="wm-key">${modKey}</span> <span class="wm-key">F</span></span>
          <span class="lbl">Start Debugging</span><span><span class="wm-key">F5</span></span>
          <span class="lbl">Toggle Terminal</span><span><span class="wm-key">${ctrlKey}</span> <span class="wm-key">\`</span></span>
        </div>
      </div>
    `;
  }

  function renderWelcomeHtml() {
    return `
      <div class="welcome-view">
        <div class="w-hero">
          <h1>Lube Code</h1>
          <div class="sub">Editing evolved</div>
          <div class="w-section">
            <h3>Start</h3>
            <div class="w-link" data-cmd="workbench.action.files.newUntitledFile">${I.newFile} <span>New File...</span><span class="w-kb">${esc(formatAccel("⌘N"))}</span></div>
            <div class="w-link" data-cmd="workbench.action.files.openFileFolder">${I.files.replace('width="24" height="24"', 'width="16" height="16"')} <span>Open...</span><span class="w-kb">${esc(formatAccel("⌘O"))}</span></div>
            <div class="w-link" data-cmd="workbench.action.files.openFolder">${I.folder} <span>Open Folder...</span></div>
            <div class="w-link" data-cmd="workbench.view.scm">${I.branch} <span>Clone Git Repository...</span></div>
            <div class="w-link" data-cmd="workbench.action.terminal.new">${I.terminal} <span>Open Integrated Terminal...</span><span class="w-kb">${esc(formatAccel("⌃⇧`"))}</span></div>
          </div>
          <div class="w-section">
            <h3>Recent</h3>
            ${(S.recent || []).slice(0, 5).map(r => `
              <div style="padding:3px 0;font-size:13px;display:flex;gap:10px;align-items:baseline">
                <span class="w-link" style="padding:0" data-openrecent="${esc(r)}">${esc(r.split("/").pop())}</span>
                <span style="opacity:0.55;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r)}</span>
              </div>
            `).join("")}
          </div>
        </div>
        <div>
          <div class="w-section">
            <h3>Walkthroughs</h3>
            <div class="w-card" data-openfile="src/main.lube">
              <h4 style="display:flex;align-items:center;gap:7px">${I.SETI.lube} <span>Get Started with Lube Code</span></h4>
              <p>Customize your editor, themes, shortcuts, and live 50ms Lube VM hot-reload workflow.</p>
              <div class="w-card-bar"></div>
            </div>
            <div class="w-card" data-openfile="src/c/lcode_os.c">
              <h4 style="display:flex;align-items:center;gap:7px">${I.SETI.c} <span>Explore Pure C99 Native OS Engine</span></h4>
              <p>Zero-Electron macOS WKWebView, NSMenu, POSIX forkpty terminals, and C99 JSONC indexer.</p>
            </div>
            <div class="w-card" data-cmd="workbench.view.extensions">
              <h4 style="display:flex;align-items:center;gap:7px">${I.extensions.replace('width="24" height="24"', 'width="16" height="16"')} <span>Browse Extensions & Open VSX Marketplace</span></h4>
              <p>${S.extensions.length} installed extensions active alongside live Open VSX one-click VSIX installs.</p>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderExtensionDetailHtml(ex) {
    const installed = S.extensions.some(e => e.id === ex.id);
    const readme = S.extReadmeCache[ex.id] || ex.description || "";
    return `
      <div style="height:100%;overflow-y:auto;padding:28px 44px;user-select:text">
        <div style="display:flex;gap:20px;align-items:flex-start;padding-bottom:20px;border-bottom:1px solid var(--sideBar-border)">
          ${I.extensionIconSvg(ex, 76)}
          <div style="flex:1">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:4px">
              <h2 style="font-size:22px;font-weight:600">${esc(ex.displayName || ex.name)}</h2>
              <span class="qi-kb">v${esc(ex.version || "1.0.0")}</span>
            </div>
            <div style="display:flex;align-items:center;gap:12px;font-size:13px;opacity:0.85;margin-bottom:8px">
              <span style="display:inline-flex;align-items:center;gap:4px">${ex.verified ? I.verified : ""} ${esc(ex.publisher)}</span>
              <span style="opacity:0.4">|</span>
              <span style="font-family:var(--vscode-mono);font-size:12px">${esc(ex.id)}</span>
              ${ex.downloadCount ? `<span style="opacity:0.4">|</span><span style="display:inline-flex;align-items:center;gap:4px">${I.downloads} ${fmtDownloads(ex.downloadCount)}</span>` : ""}
              ${ex.averageRating ? `<span style="opacity:0.4">|</span><span style="display:inline-flex;align-items:center;gap:3px">${I.star} ${Number(ex.averageRating).toFixed(1)}</span>` : ""}
            </div>
            <p style="font-size:13px;opacity:0.82;margin-bottom:12px">${esc(ex.description || "")}</p>
            <div style="display:flex;gap:8px">
              ${!installed
                ? `<button class="vs-btn" data-install-ext="${esc(ex.id)}">Install Extension</button>`
                : `<button class="vs-btn secondary">Installed & Enabled</button>`}
            </div>
          </div>
        </div>
        <div style="padding-top:18px;line-height:1.65;max-width:840px">${renderSimpleMarkdown(readme)}</div>
      </div>
    `;
  }

  const COMMONLY_USED_ORDER = [
    "editor.fontSize",
    "editor.formatOnSave",
    "files.autoSave",
    "editor.defaultFormatter",
    "editor.fontFamily",
    "editor.wordWrap",
    "chat.agent.maxRequests",
    "editor.tabSize",
    "editor.renderWhitespace",
    "editor.cursorStyle",
    "workbench.colorTheme"
  ];

  const SETTINGS_DEFAULT_VALUES = {
    "workbench.colorTheme": "Default Dark Modern",
    "workbench.iconTheme": "vs-seti",
    "workbench.fontAliasing": "auto",
    "workbench.sideBar.location": "left",
    "workbench.statusBar.visible": true,
    "workbench.activityBar.location": "default",
    "workbench.startupEditor": "welcomePage",
    "breadcrumbs.enabled": true,
    "editor.fontSize": 13,
    "editor.fontFamily": "Menlo, Monaco, 'Courier New', monospace",
    "editor.fontWeight": "normal",
    "editor.lineHeight": 20,
    "editor.tabSize": 2,
    "editor.insertSpaces": true,
    "editor.wordWrap": "off",
    "editor.minimap.enabled": true,
    "editor.lineNumbers": "on",
    "editor.renderWhitespace": "selection",
    "editor.cursorBlinking": "blink",
    "editor.cursorStyle": "line",
    "editor.bracketPairColorization.enabled": true,
    "editor.autoClosingBrackets": "always",
    "editor.formatOnSave": false,
    "editor.defaultFormatter": "None",
    "files.autoSave": "off",
    "files.autoSaveDelay": 1000,
    "chat.agent.maxRequests": 50,
    "chat.commandCenter.enabled": true,
    "window.newWindowDimensions": "default",
    "security.workspace.trust.enabled": true,
    "terminal.integrated.fontSize": 12.5,
    "terminal.integrated.fontFamily": "Menlo, Monaco, 'Courier New', monospace",
    "terminal.integrated.defaultProfile.osx": "zsh",
    "terminal.integrated.scrollback": 5000,
    "lube.path": "/Volumes/1tb_External/dev/lube/lube"
  };

  const SETTINGS_ENUM_OPTIONS = {
    "files.autoSave": ["off", "afterDelay", "onFocusChange", "onWindowChange"],
    "editor.defaultFormatter": ["None", "Lube Language Support (lube-lang.lube-lang)"],
    "editor.wordWrap": ["off", "on", "wordWrapColumn", "bounded"],
    "editor.renderWhitespace": ["none", "boundary", "selection", "trailing", "all"],
    "editor.cursorStyle": ["line", "block", "underline", "line-thin", "block-outline", "underline-thin"],
    "editor.cursorBlinking": ["blink", "smooth", "phase", "expand", "solid"],
    "editor.lineNumbers": ["on", "off", "relative", "interval"],
    "editor.autoClosingBrackets": ["always", "languageDefined", "beforeWhitespace", "never"],
    "editor.fontWeight": ["normal", "bold", "300", "400", "500", "600", "700"],
    "workbench.iconTheme": ["vs-seti", "minimal", "none"],
    "workbench.fontAliasing": ["auto", "default", "antialiased", "none"],
    "workbench.sideBar.location": ["left", "right"],
    "workbench.activityBar.location": ["default", "top", "bottom", "hidden"],
    "workbench.startupEditor": ["welcomePage", "readme", "newUntitledFile", "none"],
    "window.newWindowDimensions": ["default", "inherit", "offset", "maximized", "fullscreen"],
    "terminal.integrated.defaultProfile.osx": ["zsh", "bash", "fish"]
  };

  const SETTINGS_TOC_TREE = [
    { id: "commonly_used", label: "Commonly Used", match: k => COMMONLY_USED_ORDER.includes(k) },
    {
      id: "editor", label: "Text Editor", match: k => k.startsWith("editor.") || k.startsWith("files."),
      children: [
        { id: "editor_cursor", label: "Cursor", match: k => k.startsWith("editor.cursor") },
        { id: "editor_font", label: "Font", match: k => k.startsWith("editor.font") || k === "editor.lineHeight" },
        { id: "editor_formatting", label: "Formatting", match: k => k.includes("format") || k.includes("Formatter") || k === "editor.tabSize" || k === "editor.insertSpaces" },
        { id: "editor_minimap", label: "Minimap", match: k => k.startsWith("editor.minimap") },
        { id: "files", label: "Files", match: k => k.startsWith("files.") }
      ]
    },
    {
      id: "workbench", label: "Workbench", match: k => k.startsWith("workbench.") || k.startsWith("breadcrumbs."),
      children: [
        { id: "workbench_appearance", label: "Appearance", match: k => ["workbench.colorTheme", "workbench.iconTheme", "workbench.fontAliasing", "workbench.sideBar.location", "workbench.statusBar.visible", "workbench.activityBar.location"].includes(k) },
        { id: "workbench_breadcrumbs", label: "Breadcrumbs", match: k => k.startsWith("breadcrumbs.") },
        { id: "workbench_editor", label: "Editor Management", match: k => k === "workbench.startupEditor" }
      ]
    },
    {
      id: "window", label: "Window", match: k => k.startsWith("window.") || k === "workbench.startupEditor",
      children: [
        { id: "window_new", label: "New Window", match: k => k.startsWith("window.") }
      ]
    },
    {
      id: "chat", label: "Chat", match: k => k.startsWith("chat."),
      children: [
        { id: "chat_agent", label: "Agent", match: k => k.startsWith("chat.agent.") }
      ]
    },
    {
      id: "features", label: "Features", match: k => k.startsWith("terminal.") || k.startsWith("explorer.") || k.startsWith("search.") || k.startsWith("git."),
      children: [
        { id: "features_explorer", label: "Explorer", match: k => k.startsWith("files.exclude") || k.startsWith("explorer.") },
        { id: "features_terminal", label: "Terminal", match: k => k.startsWith("terminal.") }
      ]
    },
    {
      id: "application", label: "Application", match: k => k.startsWith("http.") || k.startsWith("update.") || k === "workbench.fontAliasing",
      children: [
        { id: "application_sync", label: "Settings Sync", match: k => k === "workbench.colorTheme" || k === "workbench.fontAliasing" }
      ]
    },
    {
      id: "security", label: "Security", match: k => k.startsWith("security."),
      children: [
        { id: "security_workspace", label: "Workspace", match: k => k.startsWith("security.workspace") }
      ]
    },
    {
      id: "extensions", label: "Extensions", match: k => k.startsWith("lube.") || (!k.startsWith("editor.") && !k.startsWith("workbench.") && !k.startsWith("files.") && !k.startsWith("terminal.") && !k.startsWith("chat.") && !k.startsWith("window.") && !k.startsWith("security.") && !k.startsWith("breadcrumbs.")),
      children: [
        { id: "ext_lube", label: "Lube", match: k => k.startsWith("lube.") }
      ]
    }
  ];

  const SETTINGS_DESCRIPTIONS = {
    "files.autoSave": "Controls auto save of editors that have unsaved changes.",
    "files.autoSaveDelay": "Controls the delay in ms after which an editor with unsaved changes is saved automatically.",
    "files.exclude": "Configure glob patterns for excluding files and folders in Explorer and search.",
    "editor.fontSize": "Controls the font size in pixels.",
    "editor.fontFamily": "Controls the font family.",
    "editor.fontWeight": "Controls the font weight. Accepts \"normal\" and \"bold\" keywords or values between 1 and 1000.",
    "editor.lineHeight": "Controls the line height in pixels.",
    "editor.tabSize": "The number of spaces a tab is equal to.",
    "editor.insertSpaces": "Insert spaces when pressing Tab.",
    "editor.wordWrap": "Controls how lines should wrap.",
    "editor.minimap.enabled": "Controls whether the minimap is shown.",
    "editor.lineNumbers": "Controls the display of line numbers.",
    "editor.renderWhitespace": "Controls how the editor should render whitespace characters.",
    "editor.cursorBlinking": "Control the cursor animation style.",
    "editor.cursorStyle": "Controls the cursor style in the editor.",
    "editor.bracketPairColorization.enabled": "Controls whether bracket pair colorization is enabled.",
    "editor.autoClosingBrackets": "Controls whether the editor should automatically close brackets after the user adds an opening bracket.",
    "editor.formatOnSave": "Format a file on save. A formatter must be available and the editor must not be shutting down. When Files: Auto Save is set to afterDelay, the file will only be formatted when saved explicitly.",
    "editor.defaultFormatter": "Defines a default formatter which takes precedence over all other formatter settings. Must be the identifier of an extension contributing a formatter.",
    "chat.agent.maxRequests": "The maximum number of requests to allow per-turn when using an agent. When the limit is reached, will ask to confirm to continue.",
    "chat.commandCenter.enabled": "Controls whether the chat icon and menu are shown in the title bar Command Center.",
    "window.newWindowDimensions": "Controls the dimensions of opening a new window when at least one window is already open.",
    "security.workspace.trust.enabled": "Controls whether or not Workspace Trust is enabled within Lube Code.",
    "breadcrumbs.enabled": "Enable/disable navigation breadcrumbs at the top of the editor.",
    "workbench.colorTheme": "Specifies the color theme used in the workbench.",
    "workbench.iconTheme": "Specifies the file icon theme used in the workbench.",
    "workbench.fontAliasing": "Controls font aliasing method in the workbench.",
    "workbench.sideBar.location": "Controls the location of the primary side bar and activity bar.",
    "workbench.statusBar.visible": "Controls the visibility of the status bar at the bottom of the workbench.",
    "workbench.activityBar.location": "Controls the location of the Activity Bar in the workbench.",
    "workbench.startupEditor": "Controls which editor is shown at startup, if none are restored from the previous session.",
    "terminal.integrated.fontSize": "Controls the font size in pixels of the integrated terminal.",
    "terminal.integrated.fontFamily": "Controls the font family of the integrated terminal.",
    "terminal.integrated.defaultProfile.osx": "The default terminal profile on macOS.",
    "terminal.integrated.scrollback": "Controls the maximum amount of lines the terminal keeps in its buffer.",
    "lube.path": "Path to the Lube compiler and runtime executable."
  };

  function findSettingsCategoryNode(catId) {
    for (const top of SETTINGS_TOC_TREE) {
      if (top.id === catId) return top;
      for (const ch of (top.children || [])) {
        if (ch.id === catId) return ch;
      }
    }
    return SETTINGS_TOC_TREE[0];
  }

  function renderSettingsRowsListHtml() {
    const mergedSettings = Object.assign({}, SETTINGS_DEFAULT_VALUES, S.settings || {});
    let allKeys = Object.keys(mergedSettings);
    const q = (S.settingsFilter || "").trim().toLowerCase();
    const activeCat = findSettingsCategoryNode(S.settingsCategory);

    let keys = allKeys.filter(k => {
      if (q === "@modified") {
        return JSON.stringify(mergedSettings[k]) !== JSON.stringify(SETTINGS_DEFAULT_VALUES[k]);
      }
      if (q) {
        const desc = (SETTINGS_DESCRIPTIONS[k] || "").toLowerCase();
        return k.toLowerCase().includes(q) || desc.includes(q) || String(mergedSettings[k]).toLowerCase().includes(q);
      }
      return activeCat ? activeCat.match(k) : true;
    });

    if (!q && activeCat && activeCat.id === "commonly_used") {
      keys.sort((a, b) => COMMONLY_USED_ORDER.indexOf(a) - COMMONLY_USED_ORDER.indexOf(b));
    } else {
      keys.sort();
    }

    const headingTitle = q ? `Search Results (${keys.length})` : (activeCat ? activeCat.label : "Commonly Used");
    if (!keys.length) {
      return `<div class="vs-settings-section-heading">${esc(headingTitle)}</div><div style="padding:12px 14px;opacity:0.65;font-size:13px">No settings found matching your query.</div>`;
    }

    const gearSm = I.settingsSm || I.settings.replace('width="24" height="24"', 'width="14" height="14"');
    const rowsHtml = keys.map(k => {
      const val = mergedSettings[k];
      const isMod = Object.prototype.hasOwnProperty.call(SETTINGS_DEFAULT_VALUES, k) && JSON.stringify(val) !== JSON.stringify(SETTINGS_DEFAULT_VALUES[k]);
      const parts = k.split(".");
      const fmtWord = s => s.replace(/([A-Z])/g, " $1").replace(/^./, c => c.toUpperCase());
      const catPrefix = parts.length > 2
        ? `${fmtWord(parts[0])} › ${parts.slice(1, -1).map(fmtWord).join(" › ")}:`
        : `${fmtWord(parts[0])}:`;
      const leafTitle = fmtWord(parts[parts.length - 1] || k);
      const desc = SETTINGS_DESCRIPTIONS[k] || `Configure ${k}.`;

      let ctrl = "";
      if (typeof val === "boolean") {
        ctrl = `<label class="setting-checkbox-row"><input type="checkbox" data-setbool="${esc(k)}" ${val ? "checked" : ""}/> <span>${esc(desc)}</span></label>`;
      } else if (k === "workbench.colorTheme") {
        ctrl = `<select class="setting-select" data-settheme="1">${S.themes.map(t => `<option value="${esc(t.id)}" ${t.id === val ? "selected" : ""}>${esc(t.label)}</option>`).join("")}</select>`;
      } else if (SETTINGS_ENUM_OPTIONS[k]) {
        const opts = SETTINGS_ENUM_OPTIONS[k].includes(String(val)) ? SETTINGS_ENUM_OPTIONS[k] : [String(val), ...SETTINGS_ENUM_OPTIONS[k]];
        ctrl = `<select class="setting-select" data-setstr="${esc(k)}">${opts.map(o => `<option value="${esc(o)}" ${String(val) === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
      } else if (typeof val === "number") {
        ctrl = `<input class="setting-input num" type="number" data-setnum="${esc(k)}" value="${val}" />`;
      } else if (typeof val === "string") {
        ctrl = `<input class="setting-input txt" type="text" data-setstr="${esc(k)}" value="${esc(val)}" />`;
      } else {
        ctrl = `<code style="opacity:0.78;font-family:var(--vscode-mono);font-size:12px">${esc(JSON.stringify(val))}</code>`;
      }

      return `
        <div class="setting-row ${isMod ? "modified" : ""}">
          <span class="setting-gear-btn" data-setgear="${esc(k)}" title="More Actions...">${gearSm}</span>
          <div class="setting-key"><span class="cat-prefix">${esc(catPrefix)}</span>${esc(leafTitle)}${isMod ? `<span class="mod-note">(Modified)</span>` : ""}</div>
          ${typeof val === "boolean" ? "" : `<div class="setting-desc">${esc(desc)}</div>`}
          <div>${ctrl}</div>
        </div>
      `;
    }).join("");

    return `<div class="vs-settings-section-heading">${esc(headingTitle)}</div>${rowsHtml}`;
  }

  function renderSettingsTocHtml() {
    const chevR = I.chevronRight.replace('width="16" height="16"', 'width="13" height="13"');
    const chevD = I.chevronDown.replace('width="16" height="16"', 'width="13" height="13"');
    let out = "";
    for (const cat of SETTINGS_TOC_TREE) {
      const hasKids = Array.isArray(cat.children) && cat.children.length > 0;
      const exp = !!S.settingsTocExpanded[cat.id];
      const active = !S.settingsFilter && S.settingsCategory === cat.id;
      out += `
        <div class="vs-settings-toc-item ${active ? "active" : ""}" data-setcat="${esc(cat.id)}" data-haschildren="${hasKids ? "1" : "0"}">
          <span class="toc-chev">${hasKids ? (exp ? chevD : chevR) : ""}</span>
          <span>${esc(cat.label)}</span>
        </div>
      `;
      if (hasKids && exp) {
        for (const sub of cat.children) {
          const subActive = !S.settingsFilter && S.settingsCategory === sub.id;
          out += `
            <div class="vs-settings-toc-item sub ${subActive ? "active" : ""}" data-setcat="${esc(sub.id)}">
              <span>${esc(sub.label)}</span>
            </div>
          `;
        }
      }
    }
    return out;
  }

  function renderSettingsHtml() {
    const clearIcon = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M10 3h3v1h-1v9l-1 1H4l-1-1V4H2V3h3V2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1zM9 2H6v1h3V2zM4 13h7V4H4v9zm2-8H5v7h1V5zm1 0h1v7H7V5zm2 0h1v7H9V5z"/></svg>`;
    const filterIcon = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M15 2v1.67l-5 4.759V14H6V8.429l-5-4.76V2h14zM7 8v5h2V8l5-4.76V3H2v.24L7 8z"/></svg>`;
    return `
      <div class="settings-view" id="vs-settings-view-root">
        <div class="vs-settings-header">
          <div class="vs-settings-search-box">
            <input id="settings-search-input" class="vs-settings-search-input" type="text" placeholder="Search settings (⇅ for history)" value="${esc(S.settingsFilter || "")}" autocomplete="off" spellcheck="false" />
            <div class="vs-settings-search-icons">
              <span class="icon-btn" id="btn-settings-clear" style="width:20px;height:20px" title="Clear Settings Search Input">${clearIcon}</span>
              <span class="icon-btn" id="btn-settings-filter" style="width:20px;height:20px" title="Filter Settings...">${filterIcon}</span>
            </div>
          </div>
          <div class="vs-settings-tabs-row">
            <div class="vs-settings-scope-tabs">
              <div class="vs-settings-scope-tab ${S.settingsScope !== "workspace" ? "active" : ""}" data-setscope="user">User</div>
              <div class="vs-settings-scope-tab ${S.settingsScope === "workspace" ? "active" : ""}" data-setscope="workspace">Workspace</div>
            </div>
            <button class="vs-settings-sync-btn" id="btn-settings-backup-sync">Backup and Sync Settings</button>
          </div>
        </div>
        <div class="vs-settings-body">
          <div class="vs-settings-toc" id="vs-settings-toc-mount">
            ${renderSettingsTocHtml()}
          </div>
          <div class="vs-settings-main" id="vs-settings-rows-mount">
            ${renderSettingsRowsListHtml()}
          </div>
        </div>
      </div>
    `;
  }

  function renderKeybindingsHtml() {
    return `
      <div class="settings-view">
        <h2 style="margin-bottom:14px">Keyboard Shortcuts (${S.commands.length} Commands)</h2>
        <table style="width:100%;border-collapse:collapse;font-size:12.5px">
          <thead>
            <tr style="text-align:left;border-bottom:1px solid var(--sideBar-border);opacity:0.75">
              <th style="padding:8px">Command</th>
              <th style="padding:8px">Keybinding</th>
              <th style="padding:8px">Command ID</th>
            </tr>
          </thead>
          <tbody>
            ${S.commands.map(c => `
              <tr style="border-bottom:1px solid rgba(128,128,128,0.1);cursor:pointer" data-cmd="${esc(c.command)}">
                <td style="padding:7px 8px">${esc(c.title)}</td>
                <td style="padding:7px 8px">${c.keybinding ? `<span class="qi-kb">${esc(formatAccel(c.keybinding))}</span>` : "—"}</td>
                <td style="padding:7px 8px;font-family:var(--vscode-mono);opacity:0.65">${esc(c.command)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderSimpleMarkdown(md) {
    let h = esc(md || "");
    h = h.replace(/^### (.*)$/gm, "<h3 style='margin:14px 0 6px'>$1</h3>");
    h = h.replace(/^## (.*)$/gm, "<h2 style='margin:18px 0 8px;border-bottom:1px solid rgba(128,128,128,0.25);padding-bottom:4px'>$1</h2>");
    h = h.replace(/^# (.*)$/gm, "<h1 style='margin:10px 0 12px'>$1</h1>");
    h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    h = h.replace(/`([^`]+)`/g, "<code style='background:rgba(128,128,128,0.2);padding:1px 5px;border-radius:3px;font-family:var(--vscode-mono)'>$1</code>");
    h = h.replace(/\n\n/g, "<br/><br/>");
    return `<div>${h}</div>`;
  }

  function renderEditorGroupHtml(g, gIdx) {
    const flexVal = typeof g.flex === "number" ? g.flex : 1;
    if (g.tabs.length === 0) {
      return `<div class="editor-group" data-gidx="${gIdx}" style="flex:${flexVal} 1 0%"><div class="editor-host">${renderEmptyWatermarkHtml()}</div></div>`;
    }
    const cur = activeTab(g);
    const tabsHtml = g.tabs.map(t => `
      <div class="ed-tab ${t.id === g.activeTabId ? "active" : ""} ${t.preview ? "preview" : ""} ${t.dirty ? "dirty" : ""}" data-gidx="${gIdx}" data-tabid="${esc(t.id)}">
        ${t.kind === "code" ? I.fileIcon(t.title, false) : t.kind === "welcome" ? I.logo : t.kind === "extension" ? I.extensions.replace('width="24" height="24"', 'width="15" height="15"') : ""}
        <span class="tname">${esc(t.title)}</span>
        <span class="tclose" data-closetab="${esc(t.id)}" data-gidx="${gIdx}">
          ${t.dirty ? `<span class="dirty-dot"></span>` : I.close}
        </span>
      </div>
    `).join("");

    const bcParts = cur && cur.path ? cur.path.split("/") : [];
    const syms = (gIdx === S.activeGroupIdx) ? extractActiveSymbols() : [];
    const curLine = (cur && S.buffers[cur.path]) ? S.buffers[cur.path].cursor.line : 1;
    let activeSym = "";
    for (const s of syms) { if (s.line <= curLine) activeSym = s.name; }

    let bodyHtml = "";
    if (!cur || cur.kind === "welcome") bodyHtml = renderWelcomeHtml();
    else if (cur.kind === "settings") bodyHtml = renderSettingsHtml();
    else if (cur.kind === "keybindings") bodyHtml = renderKeybindingsHtml();
    else if (cur.kind === "extension") bodyHtml = renderExtensionDetailHtml(cur.ext);
    else if (cur.kind === "webview-panel") {
      bodyHtml = `<div class="wb-wv-slot" data-wvid="${esc(cur.panelId)}" style="width:100%;height:100%"></div>`;
    } else if (cur.kind === "markdown") {
      const b = S.buffers[cur.path];
      bodyHtml = `<div style="height:100%;overflow-y:auto;padding:24px 36px;line-height:1.65;user-select:text">${renderSimpleMarkdown(b ? b.content : "")}</div>`;
    } else {
      bodyHtml = `<div class="editor-mount" id="editor-mount-${gIdx}" data-gidx="${gIdx}" style="width:100%;height:100%"></div>`;
    }

    return `
      <div class="editor-group" data-gidx="${gIdx}" style="flex:${flexVal} 1 0%">
        <div class="tabs-header">
          <div class="tabs-scroll">${tabsHtml}</div>
          <div class="tab-actions-bar">
            ${cur && cur.kind === "diff" ? `
              <div class="diff-nav-group" data-diff-nav-group="${gIdx}">
                <span class="diff-nav-count" data-diff-count="${gIdx}"></span>
                <span class="icon-btn" data-diff-nav="prev" data-gidx="${gIdx}" title="Previous Change (⇧⌥F3 / ⇧F7)">${I.arrowUp}</span>
                <span class="icon-btn" data-diff-nav="next" data-gidx="${gIdx}" title="Next Change (⌥F3 / F7)">${I.arrowDown}</span>
              </div>
            ` : ""}
            ${cur && cur.kind === "code" ? `
              <span class="icon-btn" data-cmd="undo" title="Undo (${esc(formatAccel("⌘Z"))})">${I.undo}</span>
              <span class="icon-btn" data-cmd="redo" title="Redo (${esc(formatAccel("⇧⌘Z"))})">${I.redo}</span>
              <span class="icon-btn" data-cmd="editor.action.clipboardCutAction" title="Cut (${esc(formatAccel("⌘X"))})">${I.cut}</span>
              <span class="icon-btn" data-cmd="editor.action.clipboardCopyAction" title="Copy (${esc(formatAccel("⌘C"))})">${I.copyCode}</span>
              <span class="icon-btn" data-cmd="editor.action.clipboardPasteAction" title="Paste (${esc(formatAccel("⌘V"))})">${I.paste}</span>
              <span class="tab-actions-sep"></span>
              <span class="icon-btn" data-cmd="lube.runFile" title="Run File">${I.play}</span>
            ` : (cur && cur.kind === "diff" ? `
              <span class="icon-btn" data-cmd="editor.action.clipboardCopyAction" title="Copy (${esc(formatAccel("⌘C"))})">${I.copyCode}</span>
              <span class="tab-actions-sep"></span>
            ` : "")}
            ${cur && cur.path && cur.path.endsWith(".md") ? `<span class="icon-btn" data-cmd="markdown.showPreview" title="Open Preview (${esc(formatAccel("⇧⌘V"))})">${I.eye}</span>` : ""}
            <span class="icon-btn" data-cmd="workbench.action.splitEditor" title="Split Editor Right (${esc(formatAccel("⌘\\"))})">${I.split}</span>
            <span class="icon-btn" data-ed-more="${gIdx}" title="More Actions...">${I.ellipsis}</span>
          </div>
        </div>
        ${cur && cur.path && S.settings["breadcrumbs.enabled"] !== false ? `
          <div class="breadcrumbs-bar">
            ${bcParts.map((p, i) => `<span class="bc-item">${i === bcParts.length - 1 ? I.fileIcon(p, false) : ""}${esc(p)}</span>${i < bcParts.length - 1 ? `<span class="bc-sep">${I.chevronRight}</span>` : ""}`).join("")}
            ${activeSym ? `<span class="bc-sep">${I.chevronRight}</span><span class="bc-item" style="color:var(--tok-function)">${I.symbolFn} ${esc(activeSym)}</span>` : ""}
          </div>
        ` : ""}
        <div class="editor-host">${bodyHtml}</div>
      </div>
    `;
  }

  function allDiagnosticsList() {
    const out = [];
    for (const [f, arr] of Object.entries(S.diagnostics)) {
      for (const d of (arr || [])) out.push(Object.assign({ file: f }, d));
    }
    return out;
  }

  function renderPanelHtml() {
    if (!S.panelVisible) return "";
    const diags = allDiagnosticsList();
    const curTerm = S.terminals.find(t => t.id === S.activeTermId) || S.terminals[0];
    const pHeight = S.panelMaximized ? Math.max(320, window.innerHeight - 100) : S.panelHeight;
    const panelDefs = {
      problems: { id: "problems", html: `Problems ${diags.length > 0 ? `<span class="panel-badge">${diags.length}</span>` : ""}` },
      output: { id: "output", html: "Output" },
      debug_console: { id: "debug_console", html: "Debug Console" },
      terminal: { id: "terminal", html: "Terminal" },
      ports: { id: "ports", html: "Ports" }
    };
    const orderedPanelIds = [...new Set([...(S.panelTabOrder || []), ...Object.keys(panelDefs)])].filter(k => panelDefs[k]);

    return `
      <div class="sash-h" id="panel-sash"></div>
      <div class="wb-panel" style="height:${pHeight}px">
        <div class="panel-hdr">
          <div class="panel-tabs">
            ${orderedPanelIds.map(pid => `
              <div class="panel-tab ${S.activePanelTab === pid ? "active" : ""}" data-ptab="${pid}">${panelDefs[pid].html}</div>
            `).join("")}
          </div>
          <div style="display:flex;align-items:center;gap:3px">
            ${S.activePanelTab === "terminal" ? `
              ${S.terminals.length === 1 && curTerm ? `<span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;opacity:0.85;margin-right:6px">${I.terminal} ${esc(curTerm.title)}</span>` : ""}
              <span class="icon-btn" data-cmd="workbench.action.terminal.new" title="New Terminal (⌃⇧\`)">${I.plus}</span>
              <span class="icon-btn" data-cmd="workbench.action.terminal.split" title="Split Terminal">${I.split}</span>
              <span class="icon-btn" data-cmd="workbench.action.terminal.kill" title="Kill Terminal">${I.trash}</span>
              <span class="icon-btn" id="btn-panel-more" title="Views and More Actions...">${I.ellipsis}</span>
            ` : `<span class="icon-btn" id="btn-panel-more" title="Views and More Actions...">${I.ellipsis}</span>`}
            <span class="icon-btn" id="btn-panel-max" title="Maximize Panel Size">${S.panelMaximized ? I.chevronDown : I.chevronUp}</span>
            <span class="icon-btn" data-cmd="workbench.action.togglePanel" title="Close Panel">${I.close}</span>
          </div>
        </div>
        <div class="panel-body" id="panel-body-mount"></div>
      </div>
    `;
  }

  function renderPanelBody() {
    const mount = document.getElementById("panel-body-mount");
    if (!mount) return;
    if (S.activePanelTab === "problems") {
      const diags = allDiagnosticsList();
      mount.innerHTML = `<div style="flex:1;overflow-y:auto;padding:6px 16px;font-size:12.5px">
        ${diags.length ? `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:2px 4px 6px;border-bottom:1px solid var(--sideBar-border);margin-bottom:4px">
            <span style="opacity:0.7;font-size:11.5px">${diags.length} problem${diags.length === 1 ? "" : "s"} in workspace</span>
            <button class="prob-fix-btn" id="btn-fix-all-problems" title="Ask active coding agent to fix all listed problems">${I.sparkle} Fix All with Agent</button>
          </div>
          ${diags.map((d, idx) => `
            <div class="tree-row" data-searchjump="${esc(d.file)}:${d.line}:${d.col || 1}" style="gap:8px">
              ${d.severity === "warning" ? I.warningColor : I.errorColor}
              <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.message)}</span>
              <span style="opacity:0.6;font-family:var(--vscode-mono);font-size:11.5px">${esc(d.file)} [${d.line}, ${d.col || 1}]</span>
              <button class="prob-fix-btn" data-fix-problem="${idx}" title="Fix this problem with Agent">${I.lightbulb} Fix</button>
            </div>
          `).join("")}
        ` : `<div style="padding:8px 4px;opacity:0.65">No problems have been detected in the workspace.</div>`}
      </div>`;
      mount.querySelectorAll("[data-searchjump]").forEach(el => {
        el.onclick = () => {
          const [f, l, c] = el.dataset.searchjump.split(":");
          openFile(f, { line: Number(l) || 1, col: Number(c) || 1 });
        };
      });
      mount.querySelectorAll("[data-fix-problem]").forEach(btn => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          const d = diags[Number(btn.dataset.fixProblem)];
          if (!d) return;
          await openFile(d.file, { line: d.line || 1, col: d.col || 1 });
          const provs = getQuickChatAgentList();
          const pref = provs[0] ? provs[0].id : "copilot";
          await dispatchAgentQuickChat(pref, `Fix problem on line ${d.line}: ${d.message}`, {
            file: d.file,
            startLine: d.line || 1,
            endLine: d.line || 1,
            startCol: d.col || 1,
            endCol: d.col || 1,
            actionKind: "fix",
            diagMessage: d.message
          });
        };
      });
      const fixAllBtn = mount.querySelector("#btn-fix-all-problems");
      if (fixAllBtn) {
        fixAllBtn.onclick = async (e) => {
          e.stopPropagation();
          const summary = diags.slice(0, 30).map(d => `${d.file}:${d.line}:${d.col || 1} [${d.severity}] ${d.message}`).join("\n");
          const provs = getQuickChatAgentList();
          const pref = provs[0] ? provs[0].id : "copilot";
          await dispatchAgentQuickChat(pref, `Fix these workspace problems:\n${summary}`, {
            file: diags[0] ? diags[0].file : "",
            startLine: diags[0] ? diags[0].line : 1,
            endLine: diags[0] ? diags[0].line : 1,
            actionKind: "fix",
            diagMessage: summary
          });
        };
      }
      return;
    }
    if (S.activePanelTab === "output") {
      mount.innerHTML = `<div style="flex:1;overflow-y:auto;padding:8px 18px;font-family:var(--vscode-mono);font-size:12px;line-height:1.55;user-select:text">${S.outputLogs.map(esc).join("<br/>")}</div>`;
      mount.firstChild.scrollTop = mount.firstChild.scrollHeight;
      return;
    }
    if (S.activePanelTab === "debug_console") {
      mount.innerHTML = `
        <div style="flex:1;display:flex;flex-direction:column;font-family:var(--vscode-mono);font-size:12px">
          <div id="dbg-repl-out" style="flex:1;overflow-y:auto;padding:8px 18px;opacity:0.85">${(S.debug.replLogs || ["Lube Debugger REPL ready."]).map(esc).join("<br/>")}</div>
          <div style="display:flex;align-items:center;border-top:1px solid var(--sideBar-border);padding:4px 12px 6px">
            <span style="color:#3794ff;margin-right:6px;display:inline-flex">${I.chevronRight}</span>
            <input id="dbg-repl-input" class="vs-input" style="font-family:var(--vscode-mono)" placeholder="Evaluate expression in Lube / Debug frame..." />
          </div>
        </div>
      `;
      const inp = document.getElementById("dbg-repl-input");
      if (inp) {
        inp.onkeydown = async (e) => {
          if (e.key === "Enter" && inp.value.trim()) {
            const expr = inp.value.trim();
            inp.value = "";
            S.debug.replLogs = S.debug.replLogs || [];
            S.debug.replLogs.push("> " + expr);
            try {
              const r = await rpc("debug.eval", { expr });
              S.debug.replLogs.push(String(r && r.output != null ? r.output : JSON.stringify(r)));
            } catch (err) {
              S.debug.replLogs.push("Error: " + err.message);
            }
            renderPanelBody();
          }
        };
      }
      return;
    }
    if (S.activePanelTab === "ports") {
      mount.innerHTML = `<div style="flex:1;padding:10px 20px;font-size:12.5px">
        <div class="tree-row">
          ${I.dotGreen}
          <strong>Port ${esc(location.port || "80")}</strong>
          <span style="opacity:0.7">— Lube Code Live Workbench & Hot-Reload RPC (${esc(location.origin)})</span>
        </div>
      </div>`;
      return;
    }
    // Terminal tab + optional Split Terminal pane + resizable right-side Terminal Tabs Sidebar
    const hasSplit = S.splitTermId && S.splitTermId !== S.activeTermId && S.terminals.some(t => t.id === S.splitTermId);
    const ratio = S.termSplitRatio || 0.5;
    mount.innerHTML = `
      <div id="terminal-panes-wrap" style="flex:1;min-width:120px;height:100%;display:flex;overflow:hidden">
        <div id="terminal-host" style="flex:${hasSplit ? ratio : 1} 1 0%;min-width:90px;height:100%;overflow:hidden;padding-bottom:4px"></div>
        ${hasSplit ? `
          <div class="sash-v" id="term-split-sash" title="Drag to resize split terminals (double-click to reset)"></div>
          <div id="terminal-split-host" style="flex:${1 - ratio} 1 0%;min-width:90px;height:100%;overflow:hidden;padding-bottom:4px;border-left:1px solid var(--panel-border)"></div>
        ` : ""}
      </div>
      ${S.terminals.length > 1 ? `
        <div class="sash-v" id="term-tabs-sash" title="Drag to resize terminal tabs list (double-click to reset)"></div>
        <div class="term-tabs-sidebar" id="term-tabs-sidebar" style="width:${S.termTabsWidth}px">
          ${S.terminals.map(t => `
            <div class="term-tab-item ${(t.id === S.activeTermId || (hasSplit && t.id === S.splitTermId)) ? "active" : ""}" data-switchterm="${esc(t.id)}">
              ${I.terminal}
              <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.title)}</span>
            </div>
          `).join("")}
        </div>
      ` : ""}
    `;
    mount.querySelectorAll("[data-switchterm]").forEach(el => {
      el.onclick = () => {
        const id = el.dataset.switchterm;
        if (S.splitTermId === id) { S.splitTermId = S.activeTermId; }
        S.activeTermId = id;
        renderPanelBody();
      };
    });
    if (window.LCodeTerminal && window.LCodeTerminal.mount) {
      window.LCodeTerminal.mount(document.getElementById("terminal-host"), S.activeTermId, { autoFocus: true });
      if (hasSplit) {
        window.LCodeTerminal.mount(document.getElementById("terminal-split-host"), S.splitTermId, { autoFocus: false });
      }
    }
    bindTerminalPanelSashes();
  }

  function renderStatusBarHtml() {
    if (!S.statusBarVisible) return "";
    const cur = activeTab();
    const buf = (cur && cur.kind === "code") ? S.buffers[cur.path] : null;
    const diags = allDiagnosticsList();
    const errs = diags.filter(d => d.severity !== "warning").length;
    const warns = diags.filter(d => d.severity === "warning").length;
    const selCount = buf && buf.selections && buf.selections.length > 1 ? ` (${buf.selections.length} cursors)` : "";

    const extSbAll = Object.values(S.extStatusItems || {}).filter(it => it && it.visible);
    const extSbLeft = extSbAll.filter(it => it.alignment !== "right").sort((a, b) => (b.priority || 0) - (a.priority || 0));
    const extSbRight = extSbAll.filter(it => it.alignment === "right").sort((a, b) => (b.priority || 0) - (a.priority || 0));
    const renderExtSbItem = (it) => `
      <div class="sb-item" ${it.command ? `data-extsb-cmd="${esc(it.command)}" data-extsb-arg="${esc(it.argToken || "")}"` : ""} title="${esc(it.tooltip || it.text)}">
        ${I.renderTextWithCodicons(it.text, esc, 13)}
      </div>
    `;

    return `
      <div class="wb-statusbar" id="wb-statusbar">
        <div class="sb-left">
          <div class="sb-item sb-remote ${S.hotPulse ? "pulse" : ""}" title="Lube Live Hot-Reload Runtime — #${S.hotCount} (${esc(S.lastHotFile)})">
            ${I.remote}
          </div>
          ${S.workspace && S.git && S.git.isRepo ? `
            <div class="sb-item" data-cmd="workbench.view.scm" title="Source Control Branch">
              ${I.branch} <span>${esc(S.git.branch || "main")}${S.git.unstaged && S.git.unstaged.length ? "*" : ""}</span>
            </div>
            <div class="sb-item" id="sb-git-sync" title="Synchronize Changes">${I.sync}</div>
          ` : ""}
          <div class="sb-item" data-cmd="workbench.actions.view.problems" title="Problems (Errors & Warnings)">
            ${I.error} <span>${errs}</span> &nbsp; ${I.warning} <span>${warns}</span>
          </div>
          ${extSbLeft.map(renderExtSbItem).join("")}
        </div>
        <div class="sb-right">
          ${extSbRight.map(renderExtSbItem).join("")}
          ${buf ? `
            <div class="sb-item" data-cmd="workbench.action.gotoLine">Ln ${buf.cursor.line}, Col ${buf.cursor.col}${selCount}</div>
            <div class="sb-item">Spaces: ${S.settings["editor.tabSize"] || 2}</div>
            <div class="sb-item">UTF-8</div>
            <div class="sb-item">LF</div>
            <div class="sb-item">${I.symbolNamespace} <span>${esc(buf.language.label)}</span></div>
          ` : ""}
          <div class="sb-item" title="Notifications">${I.bell}</div>
        </div>
      </div>
    `;
  }

  function visibleContributedActivities() {
    const list = (S.activityContainers || []).slice().sort((a, b) => {
      const rank = (x) => x.id === "antigravity-sidebar" ? "00_" : x.id.includes("claude") ? "01_" : x.title.toLowerCase();
      return rank(a).localeCompare(rank(b));
    });
    return list.filter(vc => {
      const key = "extvc:" + vc.id;
      if (S.activityOverrides[key] != null) return S.activityOverrides[key];
      return vc.showByDefault !== false;
    });
  }

  function isActivityShown(actKey, defaultShown = true) {
    return S.activityOverrides[actKey] != null ? S.activityOverrides[actKey] : defaultShown;
  }

  function sortByOrderList(items, keyFn, orderArr) {
    if (!Array.isArray(orderArr) || orderArr.length === 0) return items;
    const rank = new Map();
    orderArr.forEach((k, idx) => rank.set(k, idx));
    return [...items].sort((a, b) => {
      const ra = rank.has(keyFn(a)) ? rank.get(keyFn(a)) : 9999;
      const rb = rank.has(keyFn(b)) ? rank.get(keyFn(b)) : 9999;
      return ra - rb;
    });
  }

  function getGitChangesCount() {
    return (S.git.staged ? S.git.staged.length : 0) + (S.git.unstaged ? S.git.unstaged.length : 0) + (S.git.untracked ? S.git.untracked.length : 0);
  }

  function renderActivityBarInnerHtml(gitChangesCount = getGitChangesCount()) {
    const contribActs = visibleContributedActivities();
    const hasCopilotInstalled = S.extensions.some(e => e.id === "GitHub.copilot-chat");

    const rawActItems = [];
    if (isActivityShown("explorer")) rawActItems.push({ act: "explorer", title: "Explorer (⇧⌘E)", icon: I.files, badge: 0 });
    if (isActivityShown("search")) rawActItems.push({ act: "search", title: "Search (⇧⌘F)", icon: I.search, badge: 0 });
    if (isActivityShown("scm")) rawActItems.push({ act: "scm", title: "Source Control (⌃⇧G)", icon: I.scm, badge: gitChangesCount });
    if (isActivityShown("debug")) rawActItems.push({ act: "debug", title: "Run and Debug (⇧⌘D)", icon: I.debug, badge: 0 });
    if (isActivityShown("extensions")) rawActItems.push({ act: "extensions", title: "Extensions (⇧⌘X)", icon: I.extensions, badge: 0 });
    if (hasCopilotInstalled && isActivityShown("copilot-chat", true)) {
      rawActItems.push({ act: "copilot-chat", title: "Chat (⌃⌘I)", icon: I.chatSparkle24, badge: 0 });
    }
    for (const vc of contribActs) {
      rawActItems.push({
        act: "extvc:" + vc.id,
        title: `${vc.title} (${vc.extDisplayName})`,
        icon: I.activityIconSvg(vc, 24),
        badge: 0
      });
    }
    const actItems = sortByOrderList(rawActItems, it => it.act, S.activityOrder);
    return `
      <div class="ab-top">
        ${actItems.map(it => `
          <div class="ab-item ${S.sidebarVisible && S.activeActivity === it.act ? "active" : ""}" data-act="${esc(it.act)}" title="${esc(it.title)}">
            ${it.icon}
            ${it.badge > 0 ? `<span class="ab-badge">${it.badge}</span>` : ""}
          </div>
        `).join("")}
      </div>
      <div class="ab-bottom">
        <div class="ab-item" id="btn-accounts-menu" title="Accounts">${I.account}</div>
        <div class="ab-item" id="btn-gear-menu" title="Manage">${I.settings}</div>
      </div>
    `;
  }

  function renderAuxBarInnerHtml() {
    const secContainers = S.secondaryContainers || [];
    const isCopilot = !S.auxMode || S.auxMode === "copilot";
    const isOutline = S.auxMode === "outline";

    const rawAuxTabs = [
      { mode: "copilot", active: isCopilot, title: "Chat (⌃⌘I)", icon: I.chatSparkle },
      ...secContainers.map(sc => ({
        mode: "secvc:" + sc.id,
        active: S.auxMode === "secvc:" + sc.id,
        title: sc.title,
        icon: I.activityIconSvg(sc, 16)
      })),
      { mode: "outline", active: isOutline, title: "Outline", icon: I.listTree.replace('width="24" height="24"', 'width="16" height="16"') }
    ];
    const auxTabs = sortByOrderList(rawAuxTabs, t => t.mode, S.auxTabOrder);

    const compositeHeader = `
      <div class="vs-aux-composite-bar">
        <div class="vs-aux-composite-tabs">
          ${auxTabs.map(t => `
            <div class="vs-aux-tab ${t.active ? "active" : ""}" data-aux-mode="${esc(t.mode)}" title="${esc(t.title)}">
              ${t.icon}
            </div>
          `).join("")}
        </div>
        <div class="vs-aux-actions">
          ${isCopilot ? `
            <span class="icon-btn" data-cop-action="new" title="New Chat (⌘N)">${I.plus}</span>
            <span class="icon-btn" data-cop-action="history" title="Show Chats...">${I.history}</span>
            <span class="icon-btn" data-open-extdetail="GitHub.copilot-chat" title="More Actions...">${I.ellipsis}</span>
          ` : ""}
          <span class="icon-btn" data-cmd="workbench.action.toggleAuxiliaryBar" title="Hide Secondary Side Bar (⌥⌘B)">${I.close}</span>
        </div>
      </div>
    `;

    if (S.auxMode && S.auxMode.startsWith("secvc:")) {
      const scId = S.auxMode.slice(6);
      const sc = secContainers.find(x => x.id === scId);
      if (sc) {
        return `<div style="display:flex;flex-direction:column;height:100%">${compositeHeader}${renderContributedActivitySidebar(sc)}</div>`;
      }
    }
    if (isOutline) {
      return `
        <div style="display:flex;flex-direction:column;height:100%">
          ${compositeHeader}
          <div class="sb-scroll" style="padding:4px 0;flex:1">${renderOutlineItemsHtml()}</div>
        </div>
      `;
    }
    return `<div style="display:flex;flex-direction:column;height:100%">${compositeHeader}${renderCopilotNativeUI(true)}</div>`;
  }

  const GENUINE_AGENT_RE = /\b(copilot|antigravity|claude|kimi|ollama|cline|roo[-_]?cline|roo[-_]?code|continue|cody|codeium|windsurf|supermaven|tabnine|aider|codex|cursor|augment|amazon[-_]?q)\b/i;
  const NON_AGENT_PKG_RE = /\b(package|maven|gradle|java|golang|\bgo\b|csharp|dotnet|swift|cargo|rust|npm|cmake|makefile|project|outline|timeline|test|debug|run[-_ ]?config)\b/i;

  function isGenuineCodingAgentContainer(vc) {
    if (!vc) return false;
    const hay = `${vc.id || ""} ${vc.title || ""} ${vc.extId || ""} ${vc.extDisplayName || ""}`;
    if (NON_AGENT_PKG_RE.test(hay) && !GENUINE_AGENT_RE.test(hay)) return false;
    return GENUINE_AGENT_RE.test(hay);
  }

  function getCodingAgentProviders() {
    const providers = [
      { id: "copilot", label: "GitHub Copilot", badge: S.aiUi.copMode || "Agent", icon: I.chatSparkle },
      { id: "antigravity", label: "Google Antigravity", badge: "Swarm", icon: I.antigravityColor.replace('width="36" height="36"', 'width="16" height="16"') }
    ];
    const seenKinds = new Set(["copilot", "antigravity"]);
    const allConts = [...(S.activityContainers || []), ...(S.secondaryContainers || [])].sort((a, b) => {
      const aWv = (a.views || []).some(v => v.viewType === "webview") ? 1 : 0;
      const bWv = (b.views || []).some(v => v.viewType === "webview") ? 1 : 0;
      return bWv - aWv;
    });
    for (const vc of allConts) {
      if (!isGenuineCodingAgentContainer(vc)) continue;
      const sig = `${vc.id} ${vc.extId} ${vc.title}`.toLowerCase();
      if (sig.includes("copilot") || sig.includes("antigravity")) continue;
      const key = "vc:" + vc.id;
      const extDedupKey = "ext:" + String(vc.extId || vc.title || vc.id).toLowerCase();
      if (seenKinds.has(key) || seenKinds.has(extDedupKey)) continue;
      seenKinds.add(key);
      seenKinds.add(extDedupKey);
      if (sig.includes("claude")) seenKinds.add("claude");
      if (sig.includes("kimi")) seenKinds.add("kimi");
      if (sig.includes("ollama")) seenKinds.add("ollama");
      providers.push({
        id: key,
        label: vc.title || vc.extDisplayName || vc.id,
        badge: "Extension",
        icon: I.activityIconSvg(vc, 16),
        vc
      });
    }
    if (!seenKinds.has("claude")) {
      providers.push({
        id: "builtin:claude",
        label: "Claude Code",
        badge: S.aiUi.claudeModel || "Opus 4.6",
        icon: `<svg width="16" height="16" viewBox="0 0 47 38" fill="#D97757" style="flex-shrink:0"><rect x="5" y="2" width="37" height="27" rx="5"/></svg>`
      });
    }
    if (!seenKinds.has("kimi")) {
      providers.push({
        id: "builtin:kimi",
        label: "Kimi Code",
        badge: "256K",
        icon: `<span style="display:inline-flex;width:16px;height:16px;align-items:center;justify-content:center;font-weight:700;font-size:11px;border-radius:4px;background:rgba(255,255,255,0.12)">K</span>`
      });
    }
    if (!seenKinds.has("ollama")) {
      providers.push({
        id: "builtin:ollama",
        label: "Ollama Agent",
        badge: "Local",
        icon: I.terminal
      });
    }
    return providers;
  }

  function getQuickChatAgentList() {
    const raw = getCodingAgentProviders();
    const decorated = raw.map(p => {
      if (p.id === "antigravity") {
        const live = isRealExtWebviewInstalled("google.google-antigravity");
        return Object.assign({}, p, { extId: live ? "google.google-antigravity" : "", hasLiveExt: live, rank: live ? 0 : 3 });
      }
      if (p.id === "copilot") return Object.assign({}, p, { hasLiveExt: false, rank: 1 });
      if (p.vc && p.vc.extId) return Object.assign({}, p, { extId: p.vc.extId, hasLiveExt: true, rank: 0 });
      return Object.assign({}, p, { hasLiveExt: false, rank: 4 });
    });
    return decorated.sort((a, b) => a.rank - b.rank);
  }

  function resolveAbsFilePath(relOrAbs) {
    if (!relOrAbs) return "";
    if (relOrAbs.startsWith("/")) return relOrAbs;
    return S.workspace ? `${S.workspace}/${relOrAbs}` : relOrAbs;
  }

  async function dispatchAgentQuickChat(providerId, promptText, ctx = {}) {
    const prompt = String(promptText || "").trim();
    const absPath = resolveAbsFilePath(ctx.fullPath || ctx.file || "");
    const fileUri = absPath ? `file://${absPath}` : "";
    const startLine = Number(ctx.startLine || 1);
    const endLine = Number(ctx.endLine || startLine);

    if (providerId === "antigravity" && isRealExtWebviewInstalled("google.google-antigravity")) {
      focusExtensionContainerById("google.google-antigravity", !!ctx.inlineOnly);
      await ensureExtWebviewReady("google.google-antigravity", "antigravity.panel");
      if (ctx.file && window.LCodeEditor && window.LCodeEditor.syncSelection) {
        await window.LCodeEditor.syncSelection(S.activeGroupIdx);
      }
      if (ctx.actionKind === "fix" && ctx.diagMessage && fileUri) {
        await rpc("command.exec", {
          command: "antigravity.explainAndFixProblem",
          extId: "google.google-antigravity",
          args: [ctx.diagMessage, { absoluteUri: fileUri, startLine: Math.max(0, startLine - 1), endLine: Math.max(0, endLine - 1) }]
        }).catch(() => {});
        await rpc("command.exec", { command: "antigravity.triggerSend", extId: "google.google-antigravity", args: [] }).catch(() => {});
      } else {
        const args = [];
        if (prompt) args.push(prompt);
        if (fileUri) {
          args.push(ctx.startLine ? { type: "file", uri: fileUri, range: { startLineNumber: startLine, endLineNumber: endLine } } : { type: "file", uri: fileUri });
        }
        await rpc("command.exec", { command: "antigravity.addContext", extId: "google.google-antigravity", args }).catch(() => {});
        if (prompt) {
          await rpc("command.exec", { command: "antigravity.triggerSend", extId: "google.google-antigravity", args: [] }).catch(() => {});
        }
      }
      return { ok: true, mode: "extension", agentName: "Google Antigravity" };
    }

    if (String(providerId || "").startsWith("vc:")) {
      const vc = (S.activityContainers || []).concat(S.secondaryContainers || []).find(x => ("vc:" + x.id) === providerId);
      if (vc) {
        focusExtensionContainerById(vc.extId, !!ctx.inlineOnly);
        const wv = (vc.views || []).find(v => v.viewType === "webview");
        if (wv) await ensureExtWebviewReady(vc.extId, wv.id);
        if (ctx.file && window.LCodeEditor && window.LCodeEditor.syncSelection) {
          await window.LCodeEditor.syncSelection(S.activeGroupIdx);
        }
        const lowExt = String(vc.extId || "").toLowerCase();
        if (lowExt === "anthropic.claude-code") {
          if (ctx.actionKind === "fix" && ctx.file && window.LCodeEditor && window.LCodeEditor.applyExtensionQuickFix) {
            const applied = await window.LCodeEditor.applyExtensionQuickFix(S.activeGroupIdx, "claude");
            if (applied) return { ok: true, mode: "extension", agentName: vc.title || "Claude Code" };
          }
          if (ctx.hasSelection) {
            await rpc("command.exec", { command: "claude-vscode.insertAtMention", extId: vc.extId, args: ["fromEditor"] }).catch(() => {});
          } else if (fileUri) {
            await rpc("command.exec", { command: "claude-vscode.addToChat", extId: vc.extId, args: [fileUri] }).catch(() => {});
          }
        }
        if (prompt) {
          const fullMsg = ctx.file ? `${prompt}\n(${ctx.file}:${startLine}-${endLine})` : prompt;
          await rpc("clipboard.set", { text: fullMsg }).catch(() => {});
          notify(`Opened ${vc.title || vc.extDisplayName} with file context (prompt copied to clipboard)`);
        }
        return { ok: true, mode: "extension", agentName: vc.title || vc.extDisplayName };
      }
    }

    const snippetBlock = ctx.selectedText ? `\n\`\`\`\n${ctx.selectedText}\n\`\`\`` : "";
    const locTag = ctx.file ? ` (${ctx.file}:${startLine}${endLine > startLine ? "-" + endLine : ""})` : "";
    const fullPrompt = `${prompt}${locTag}${snippetBlock}`;

    if (providerId === "copilot" || !providerId) {
      if (!ctx.inlineOnly) {
        S.auxVisible = true;
        S.auxMode = "copilot";
        renderWorkbench();
      }
      const streamId = submitCopilotPrompt(fullPrompt);
      return { ok: true, mode: "stream", streamId, agentName: "GitHub Copilot" };
    }

    const provMap = {
      "antigravity": ["antigravity-sidebar", "Antigravity"],
      "builtin:claude": ["builtin-claude", "Claude Code"],
      "builtin:kimi": ["builtin-kimi", "Kimi Code"],
      "builtin:ollama": ["builtin-ollama", "Ollama Agent"]
    };
    const [chatKey, agentName] = provMap[providerId] || [providerId, "Agent"];
    const streamId = handleAgentPrompt(chatKey, agentName, fullPrompt);
    return { ok: true, mode: "stream", streamId, agentName };
  }

  window.lcodeGetAgentProviders = getQuickChatAgentList;
  window.lcodeDispatchQuickChat = dispatchAgentQuickChat;
  window.lcodeRenderOverlays = renderOverlays;

  function renderAgentsSessionRowsHtml() {
    ensureCopilotSessionsLoaded();
    const q = (S.agentSessionFilter || "").trim().toLowerCase();
    const sessions = (S.copilot.sessions || []).filter(s =>
      !q || (s.summary || "").toLowerCase().includes(q) || (s.cwd || "").toLowerCase().includes(q)
    );
    if (!sessions.length) {
      return `<div style="padding:10px 8px;font-size:11.5px;opacity:0.56">${q ? "No matching agent sessions" : "Start a prompt on the right to create a workspace agent session."}</div>`;
    }
    return sessions.slice(0, 24).map(s => `
      <div class="agent-session-row ${S.activeAgentProvider === "copilot" && S.copilot.activeSessionId === s.id ? "active" : ""}" data-agwin-session="${esc(s.id)}" title="${esc(s.summary)}${s.cwd ? "\n" + esc(s.cwd) : ""}">
        <span style="opacity:0.82;display:inline-flex">${I.chatSparkle.replace('width="16" height="16"', 'width="14" height="14"')}</span>
        <span class="agent-session-title">${esc(s.summary)}</span>
        <span class="agent-session-meta">${esc(formatSessionShortTime(s.updatedAt))}</span>
      </div>
    `).join("");
  }

  function pickComplementaryAgentProvider(primaryId) {
    const providers = getCodingAgentProviders();
    const diff = providers.find(p => p.id !== primaryId);
    return diff ? diff.id : (primaryId === "copilot" ? "builtin:claude" : "copilot");
  }

  function toggleAgentsSplitPane(explicitSecondId) {
    if (explicitSecondId) {
      if (S.agentsSplitProvider === explicitSecondId) {
        S.agentsSplitProvider = "";
      } else {
        S.agentsSplitProvider = explicitSecondId === S.activeAgentProvider
          ? pickComplementaryAgentProvider(S.activeAgentProvider)
          : explicitSecondId;
      }
    } else if (S.agentsSplitProvider) {
      S.agentsSplitProvider = "";
    } else {
      S.agentsSplitProvider = pickComplementaryAgentProvider(S.activeAgentProvider);
    }
    renderWorkbench();
  }

  function renderActiveAgentStageHtml(provId) {
    const p = provId || S.activeAgentProvider || "copilot";
    if (p === "copilot") {
      return renderCopilotNativeUI(true);
    }
    if (p === "antigravity") {
      const agVc = (S.activityContainers || []).find(v => String(v.id).toLowerCase().includes("antigravity"));
      if (agVc && (agVc.views || []).some(v => v.viewType === "webview")) {
        return renderContributedActivitySidebar(agVc);
      }
      return renderAntigravityNativeUI(agVc);
    }
    if (p === "builtin:claude") {
      return renderClaudeCodeNativeUI({ id: "claude-code-agent", extId: "Anthropic.claude-code", title: "Claude Code" });
    }
    if (p === "builtin:kimi") {
      return renderKimiCodeNativeUI({ id: "kimi-code-agent", extId: "moonshot-ai.kimi-code", title: "Kimi Code" });
    }
    if (p === "builtin:ollama") {
      return renderOllamaAgentNativeUI({ id: "ollama-coding-agent", extId: "local-dev.ollama-coding-agent", title: "Ollama Agent" });
    }
    if (p.startsWith("vc:")) {
      const vcId = p.slice(3);
      const allConts = [...(S.activityContainers || []), ...(S.secondaryContainers || [])];
      const vc = allConts.find(x => x.id === vcId);
      if (vc) {
        const sig = `${vc.id} ${vc.extId}`.toLowerCase();
        if (sig.includes("claude") && !(vc.views || []).some(v => v.viewType === "webview")) return renderClaudeCodeNativeUI(vc);
        if (sig.includes("kimi") && !(vc.views || []).some(v => v.viewType === "webview")) return renderKimiCodeNativeUI(vc);
        if (sig.includes("ollama") && !(vc.views || []).some(v => v.viewType === "webview")) return renderOllamaAgentNativeUI(vc);
        return renderContributedActivitySidebar(vc);
      }
    }
    return renderCopilotNativeUI(true);
  }

  function renderAgentsWindowBodyHtml(gitChangesCount) {
    const providers = getCodingAgentProviders();
    const activeProv = providers.find(x => x.id === S.activeAgentProvider) || providers[0];
    const hasSplit = !!(S.agentsSplitProvider && S.agentsSplitProvider !== activeProv.id);
    const secondProv = hasSplit ? (providers.find(x => x.id === S.agentsSplitProvider) || providers.find(x => x.id !== activeProv.id)) : null;
    const cur = activeTab();
    const activePath = (cur && cur.kind === "code" && cur.path) ? cur.path : "";
    const splitIconSm = I.split.replace('width="16" height="16"', 'width="13" height="13"');
    const ratio = Math.max(0.15, Math.min(0.85, Number(S.agentsSplitRatio) || 0.5));

    return `
      <div class="agents-win-body">
        ${S.agentsRailVisible !== false ? `
          <div class="agents-rail" id="agents-rail" style="width:${S.agentsRailWidth || 260}px">
            <div class="agents-rail-hdr">
              <div class="agents-rail-title-row">
                <span class="agents-rail-brand">
                  ${I.agentsOpener || I.agentCube}
                  <span>Agents</span>
                </span>
                <span style="font-size:11px;opacity:0.62;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(S.workspaceName)}</span>
              </div>
              <button class="agents-new-session-btn" id="btn-agwin-new-session">
                ${I.plus}
                <span>New Agent Session</span>
              </button>
            </div>
            <div class="agents-providers-sec">
              <div class="agents-sec-lbl">Coding Agents</div>
              ${providers.map(pr => `
                <div class="agents-provider-row ${(pr.id === activeProv.id || (secondProv && pr.id === secondProv.id)) ? "active" : ""}" data-agwin-prov="${esc(pr.id)}">
                  <span style="display:inline-flex;align-items:center">${pr.icon}</span>
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${esc(pr.label)}</span>
                  ${pr.badge ? `<span class="agents-provider-badge">${esc(pr.badge)}</span>` : ""}
                  <span class="agents-provider-split-btn" data-agwin-split-prov="${esc(pr.id)}" title="Open ${esc(pr.label)} Side-by-Side">${splitIconSm}</span>
                </div>
              `).join("")}
            </div>
            <div class="agents-sessions-sec">
              <div class="agents-sec-lbl">Workspace Sessions</div>
              <div class="vs-input-wrap">
                <input id="agwin-session-filter" class="vs-input" placeholder="Filter agent sessions..." value="${esc(S.agentSessionFilter)}" />
              </div>
              <div class="agents-sessions-scroll" id="agents-sessions-scroll">
                ${renderAgentsSessionRowsHtml()}
              </div>
            </div>
          </div>
          <div class="sash-v" id="agents-rail-sash" title="Drag to resize Agents sidebar (double-click to reset)"></div>
        ` : ""}
        <div class="agents-stage">
          <div class="agents-stage-topbar">
            <div class="agents-stage-meta">
              <span class="icon-btn" id="btn-agwin-toggle-rail" title="Toggle Agents Sidebar (⌘B)">${S.agentsRailVisible !== false ? I.sidebarLeftOn : I.sidebarLeftOff}</span>
              <span style="font-weight:600;display:inline-flex;align-items:center;gap:6px">${activeProv.icon} <span>${esc(activeProv.label)}${secondProv ? ` + ${secondProv.label}` : ""}</span></span>
              <span class="agents-stage-chip">${I.branch} <span>${esc(S.git.branch || "main")}${gitChangesCount > 0 ? ` · ${gitChangesCount} changed` : ""}</span></span>
              ${activePath ? `<span class="agents-stage-chip">${I.fileIcon(activePath, false)} <span>${esc(activePath)}</span></span>` : ""}
            </div>
            <div style="display:flex;align-items:center;gap:6px">
              <button class="agents-open-editor-btn" id="btn-agwin-split" title="${secondProv ? "Close Split Chat Pane (⌘\\)" : "Split Chat Right — Two Side-by-Side Chats (⌘\\)"}">
                ${I.split.replace('width="16" height="16"', 'width="14" height="14"')}
                <span>${secondProv ? "Single Chat" : "Split Chat"}</span>
              </button>
              <button class="agents-open-editor-btn" id="btn-agwin-open-editor" title="Focus Code Editor Window">
                ${I.files.replace('width="24" height="24"', 'width="14" height="14"')}
                <span>Open in Editor</span>
              </button>
            </div>
          </div>
          <div class="agents-stage-inner" id="agents-stage-mount">
            <div class="agents-chat-pane" id="agents-pane-left" style="flex:${secondProv ? ratio : 1} 1 0%">
              ${secondProv ? `
                <div class="agents-pane-subbar">
                  <span style="display:inline-flex;align-items:center;gap:6px;font-weight:600">${activeProv.icon} <span>Left Chat</span></span>
                  <select class="agents-pane-select" id="agwin-left-prov-select">
                    ${providers.filter(p => p.id !== secondProv.id).map(p => `<option value="${esc(p.id)}" ${p.id === activeProv.id ? "selected" : ""}>${esc(p.label)}</option>`).join("")}
                  </select>
                </div>
              ` : ""}
              <div style="flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden">
                ${renderActiveAgentStageHtml(activeProv.id)}
              </div>
            </div>
            ${secondProv ? `
              <div class="sash-v" id="agents-split-sash" title="Drag to resize side-by-side chats (double-click for 50/50)"></div>
              <div class="agents-chat-pane" id="agents-pane-right" style="flex:${1 - ratio} 1 0%;border-left:1px solid var(--sideBar-border)">
                <div class="agents-pane-subbar">
                  <span style="display:inline-flex;align-items:center;gap:6px;font-weight:600">${secondProv.icon} <span>Right Chat</span></span>
                  <div style="display:inline-flex;align-items:center;gap:4px">
                    <select class="agents-pane-select" id="agwin-right-prov-select">
                      ${providers.filter(p => p.id !== activeProv.id).map(p => `<option value="${esc(p.id)}" ${p.id === secondProv.id ? "selected" : ""}>${esc(p.label)}</option>`).join("")}
                    </select>
                    <span class="icon-btn" id="btn-agwin-close-right" title="Close Right Chat Pane">${I.close}</span>
                  </div>
                </div>
                <div style="flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden">
                  ${renderActiveAgentStageHtml(secondProv.id)}
                </div>
              </div>
            ` : ""}
          </div>
        </div>
      </div>
    `;
  }

  function bindAgentsSessionRowClicks(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll("[data-agwin-session]").forEach(el => {
      el.onclick = () => {
        S.activeAgentProvider = "copilot";
        loadCopilotSessionById(el.dataset.agwinSession);
        renderWorkbench();
      };
    });
  }

  function bindAgentsWindowEvents() {
    const newBtn = document.getElementById("btn-agwin-new-session");
    if (newBtn) {
      newBtn.onclick = () => {
        if (S.activeAgentProvider === "copilot") {
          startNewCopilotSession();
          renderWorkbench();
        } else if (S.activeAgentProvider === "antigravity") {
          S.chatHistories["antigravity-sidebar"] = [];
          renderWorkbench();
        } else {
          const stage = document.getElementById("agents-stage-mount");
          const wrap = stage && stage.querySelector("[data-chatkey]");
          if (wrap && wrap.dataset.chatkey) delete S.chatHistories[wrap.dataset.chatkey];
          renderWorkbench();
        }
      };
    }
    document.querySelectorAll("[data-agwin-split-prov]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const pid = el.dataset.agwinSplitProv;
        if (pid === S.activeAgentProvider) {
          toggleAgentsSplitPane();
        } else {
          S.agentsSplitProvider = pid;
          renderWorkbench();
        }
      };
    });
    document.querySelectorAll("[data-agwin-prov]").forEach(el => {
      el.onclick = (e) => {
        if (e.target.closest("[data-agwin-split-prov]")) return;
        const pid = el.dataset.agwinProv;
        if (e.shiftKey || e.metaKey) {
          if (pid !== S.activeAgentProvider) S.agentsSplitProvider = pid;
        } else {
          if (S.agentsSplitProvider === pid) S.agentsSplitProvider = S.activeAgentProvider;
          S.activeAgentProvider = pid;
        }
        renderWorkbench();
      };
      el.oncontextmenu = (e) => {
        e.preventDefault();
        const pid = el.dataset.agwinProv;
        S.ctxMenu = {
          x: e.clientX,
          y: e.clientY,
          items: [
            { label: "Open in Main Chat Pane", action: () => { if (S.agentsSplitProvider === pid) S.agentsSplitProvider = S.activeAgentProvider; S.activeAgentProvider = pid; renderWorkbench(); } },
            { label: "Open Side-by-Side (Right Pane)", accel: "⌘\\", action: () => { if (pid === S.activeAgentProvider) toggleAgentsSplitPane(); else { S.agentsSplitProvider = pid; renderWorkbench(); } } }
          ]
        };
        renderOverlays();
      };
    });
    const togRailBtn = document.getElementById("btn-agwin-toggle-rail");
    if (togRailBtn) togRailBtn.onclick = () => { S.agentsRailVisible = S.agentsRailVisible === false; renderWorkbench(); };
    const splitBtn = document.getElementById("btn-agwin-split");
    if (splitBtn) splitBtn.onclick = () => toggleAgentsSplitPane();
    const closeRightBtn = document.getElementById("btn-agwin-close-right");
    if (closeRightBtn) closeRightBtn.onclick = () => { S.agentsSplitProvider = ""; renderWorkbench(); };
    const leftSel = document.getElementById("agwin-left-prov-select");
    if (leftSel) leftSel.onchange = () => { S.activeAgentProvider = leftSel.value; renderWorkbench(); };
    const rightSel = document.getElementById("agwin-right-prov-select");
    if (rightSel) rightSel.onchange = () => { S.agentsSplitProvider = rightSel.value; renderWorkbench(); };

    const railSash = document.getElementById("agents-rail-sash");
    if (railSash) {
      bindSashResize(railSash, "v", (e) => {
        const startX = e.clientX;
        const startW = S.agentsRailWidth || 260;
        return {
          onMove(ev) {
            const rawW = startW + (ev.clientX - startX);
            if (rawW < 85) {
              if (S.agentsRailVisible !== false) {
                S.agentsRailVisible = false;
                renderWorkbench();
              }
              return;
            }
            const maxW = Math.max(420, window.innerWidth - 320);
            const nextW = Math.max(180, Math.min(maxW, rawW));
            if (S.agentsRailVisible === false) {
              if (rawW < 125) return;
              S.agentsRailVisible = true;
              S.agentsRailWidth = nextW;
              renderWorkbench();
              const newSash = document.getElementById("agents-rail-sash");
              if (newSash) newSash.classList.add("dragging");
              return;
            }
            S.agentsRailWidth = nextW;
            const rl = document.getElementById("agents-rail");
            if (rl) rl.style.width = S.agentsRailWidth + "px";
            scheduleSashWebviewAndTermSync();
          }
        };
      });
      railSash.ondblclick = () => {
        S.agentsRailWidth = 260;
        const rl = document.getElementById("agents-rail");
        if (rl) rl.style.width = "260px";
        syncLiveWebviewBounds();
      };
    }

    const agSplitSash = document.getElementById("agents-split-sash");
    if (agSplitSash) {
      bindSashResize(agSplitSash, "v", () => ({
        onMove(ev) {
          const sm = document.getElementById("agents-stage-mount");
          if (!sm) return;
          const rect = sm.getBoundingClientRect();
          if (rect.width < 280) return;
          const r = Math.max(0.15, Math.min(0.85, (ev.clientX - rect.left) / rect.width));
          S.agentsSplitRatio = r;
          const lp = document.getElementById("agents-pane-left");
          const rp = document.getElementById("agents-pane-right");
          if (lp) lp.style.flex = `${r} 1 0%`;
          if (rp) rp.style.flex = `${1 - r} 1 0%`;
          scheduleSashWebviewAndTermSync();
        }
      }));
      agSplitSash.ondblclick = () => {
        S.agentsSplitRatio = 0.5;
        const lp = document.getElementById("agents-pane-left");
        const rp = document.getElementById("agents-pane-right");
        if (lp) lp.style.flex = "0.5 1 0%";
        if (rp) rp.style.flex = "0.5 1 0%";
        syncLiveWebviewBounds();
      };
    }
    const filt = document.getElementById("agwin-session-filter");
    if (filt) {
      filt.oninput = () => {
        S.agentSessionFilter = filt.value;
        const sc = document.getElementById("agents-sessions-scroll");
        if (sc) {
          sc.innerHTML = renderAgentsSessionRowsHtml();
          bindAgentsSessionRowClicks(sc);
        }
      };
    }
    bindAgentsSessionRowClicks(document.getElementById("agents-sessions-scroll"));
    const openEdBtn = document.getElementById("btn-agwin-open-editor");
    if (openEdBtn) {
      openEdBtn.onclick = () => execCommand("workbench.action.focusEditorWindow");
    }
    const stage = document.getElementById("agents-stage-mount");
    if (stage) {
      bindChatInputs(stage, renderWorkbench);
      stage.querySelectorAll("[data-toggle-agymode]").forEach(el => {
        el.onclick = () => { S.aiUi.agyMode = S.aiUi.agyMode === "Planning" ? "Fast" : "Planning"; renderWorkbench(); };
      });
      stage.querySelectorAll("[data-toggle-claudeperm]").forEach(el => {
        el.onclick = () => {
          const modes = ["Auto-accept edits", "Ask before edits", "Plan only"];
          S.aiUi.claudePerm = modes[(modes.indexOf(S.aiUi.claudePerm) + 1) % modes.length];
          renderWorkbench();
        };
      });
      stage.querySelectorAll("[data-ai-select]").forEach(el => {
        el.onchange = () => { S.aiUi[el.dataset.aiSelect] = el.value; };
      });
      stage.querySelectorAll("[data-ollama-tog]").forEach(el => {
        el.onclick = () => { S.aiUi[el.dataset.ollamaTog] = !S.aiUi[el.dataset.ollamaTog]; renderWorkbench(); };
      });
      stage.querySelectorAll("[data-quick-prompt]").forEach(el => {
        el.onclick = () => {
          const wrap = el.closest("[data-chatkey]");
          if (wrap) {
            handleAgentPrompt(wrap.dataset.chatkey, wrap.dataset.chatname || "Agent", el.dataset.quickPrompt);
            renderWorkbench();
          }
        };
      });
      stage.querySelectorAll("[data-reload-wv]").forEach(el => {
        el.onclick = (e) => {
          e.stopPropagation();
          const vid = el.dataset.reloadWv;
          const eid = el.dataset.reloadExt;
          delete S.webviewGens[vid];
          S.webviewRequested[vid] = false;
          const rec = liveWebviews.get(vid);
          if (rec) rec.loadedGen = 0;
          requestExtensionWebviewResolve(eid, vid, true);
        };
      });
      stage.querySelectorAll("[data-wv-subtab]").forEach(el => {
        el.onclick = (e) => {
          e.stopPropagation();
          S.activeContainerSubView[el.dataset.wvVc] = el.dataset.wvSubtab;
          renderWorkbench();
        };
      });
      stage.querySelectorAll("[data-open-extdetail]").forEach(el => {
        el.onclick = (e) => {
          e.stopPropagation();
          const found = S.extensions.find(x => x.id === el.dataset.openExtdetail);
          if (found) {
            S.agentsWindowMode = false;
            openExtensionDetailTab(found);
          }
        };
      });
      stage.querySelectorAll("[data-cmd]").forEach(el => {
        el.onclick = (e) => { e.stopPropagation(); execCommand(el.dataset.cmd); };
      });
    }
  }

  function renderWorkbench() {
    saveSidebarScrollPositions();
    const root = document.getElementById("workbench");
    if (!root) return;
    const gitChangesCount = (S.git.staged ? S.git.staged.length : 0) + (S.git.unstaged ? S.git.unstaged.length : 0) + (S.git.untracked ? S.git.untracked.length : 0);

    if (S.agentsWindowMode) {
      root.innerHTML = `
        <div class="wb-shell">
          ${S.zenMode ? "" : renderTitleBar()}
          ${renderAgentsWindowBodyHtml(gitChangesCount)}
          ${renderStatusBarHtml()}
        </div>
        <div id="wb-overlays"></div>
      `;
      renderOverlays();
      bindWorkbenchEvents();
      bindAgentsWindowEvents();
      syncLiveWebviewBounds();
      return;
    }

    root.innerHTML = `
      <div class="wb-shell">
        ${S.zenMode ? "" : renderTitleBar()}
        <div class="wb-body">
          ${S.activityBarVisible ? `<div class="wb-activitybar" id="wb-activitybar">${renderActivityBarInnerHtml(gitChangesCount)}</div>` : ""}
          ${S.sidebarVisible ? `
            <div class="wb-sidebar" id="wb-sidebar" style="width:${S.sidebarWidth}px">${renderSidebarInner()}</div>
            <div class="sash-v" id="sidebar-sash" title="Drag to resize Primary Side Bar (double-click to reset)"></div>
          ` : ""}
          <div class="wb-center-col">
            <div class="editor-groups" id="editor-groups-mount" style="${S.panelVisible && S.panelMaximized ? "display:none" : ""}">
              ${renderEditorGroupsHtml()}
            </div>
            ${renderPanelHtml()}
          </div>
          ${S.auxVisible ? `
            <div class="sash-v" id="aux-sash" title="Drag to resize Secondary Side Bar (double-click to reset)"></div>
            <div class="wb-auxbar" id="wb-auxbar" style="width:${S.auxWidth}px">
              ${renderAuxBarInnerHtml()}
            </div>
          ` : ""}
        </div>
        ${renderStatusBarHtml()}
      </div>
      <div id="wb-overlays"></div>
    `;

    restoreSidebarScrollPositions();
    mountEditorsOnly();
    if (S.panelVisible) renderPanelBody();
    renderOverlays();
    bindWorkbenchEvents();
    syncLiveWebviewBounds();
    if (!S.restoringSession) schedulePersistSession(80);
  }
  window.lcodeRender = renderWorkbench;

  function renderSidebar() {
    saveSidebarScrollPositions();
    const sb = document.getElementById("wb-sidebar");
    if (sb) {
      sb.innerHTML = renderSidebarInner();
      restoreSidebarScrollPositions();
      bindSidebarEvents();
      syncLiveWebviewBounds();
    }
  }

  function renderStatusBar() {
    const sb = document.getElementById("wb-statusbar");
    if (sb) {
      const tmp = document.createElement("div");
      tmp.innerHTML = renderStatusBarHtml();
      if (tmp.firstElementChild) {
        sb.replaceWith(tmp.firstElementChild);
        document.querySelectorAll("#wb-statusbar [data-cmd]").forEach(el => {
          el.onclick = (e) => { e.stopPropagation(); execCommand(el.dataset.cmd); };
        });
        document.querySelectorAll("#wb-statusbar [data-extsb-cmd]").forEach(el => {
          el.onclick = (e) => {
            e.stopPropagation();
            rpc("command.exec", { command: el.dataset.extsbCmd, argToken: el.dataset.extsbArg || "" }).catch(() => {});
          };
        });
      }
    }
  }

  async function ensureTabBufferLoaded(normPath) {
    if (!normPath) return false;
    if (S.buffers[normPath]) return true;
    const res = await rpc("fs.read", { path: normPath }).catch(() => null);
    if (!res || !res.ok) return false;
    const meta = (S.savedBufferMeta && S.savedBufferMeta[normPath]) || {};
    const cur = meta.cursor && meta.cursor.line ? { line: Number(meta.cursor.line) || 1, col: Number(meta.cursor.col) || 1 } : { line: 1, col: 1 };
    S.buffers[normPath] = {
      path: normPath,
      fullPath: res.fullPath,
      binary: !!res.binary,
      hex: res.hex || "",
      content: res.content || "",
      savedContent: res.content || "",
      language: I.languageForFile(normPath),
      cursor: cur,
      selections: [{ aLine: cur.line, aCol: cur.col, hLine: cur.line, hCol: cur.col }],
      scrollTop: Number(meta.scrollTop) || 0,
      scrollLeft: Number(meta.scrollLeft) || 0,
      undoStack: [],
      redoStack: [],
      gitGutter: { added: [], modified: [], deleted: [] }
    };
    rpc("git.gutter", { file: normPath }).then(g => {
      if (S.buffers[normPath] && g) {
        S.buffers[normPath].gitGutter = g;
        if (window.LCodeEditor && window.LCodeEditor.refreshGutter) window.LCodeEditor.refreshGutter(normPath);
      }
    }).catch(() => {});
    return true;
  }

  function mountEditorsOnly() {
    S.groups.forEach((g, idx) => {
      const mount = document.getElementById(`editor-mount-${idx}`);
      const cur = activeTab(g);
      if (!mount || !cur) return;
      if (cur.kind === "code" && cur.path && !S.buffers[cur.path]) {
        ensureTabBufferLoaded(cur.path).then(ok => {
          if (ok) renderCenterEditorsOnly();
          else closeTab(idx, cur.id);
        });
        return;
      }
      if (window.LCodeEditor && window.LCodeEditor.mount) {
        try {
          window.LCodeEditor.mount(mount, g, cur, idx);
        } catch (err) {
          console.error("Editor mount error:", err);
        }
      }
    });
  }

  function renderOverlays() {
    const ov = ensureBodyOverlayRoot();
    const legacy = document.getElementById("wb-overlays");
    if (legacy) legacy.innerHTML = "";
    if (S.ctxMenu && S.openMenuIdx >= 0) {
      S.openMenuIdx = -1;
      document.querySelectorAll(".menu-top.open").forEach(el => el.classList.remove("open"));
    }
    let html = "";

    // Top Menubar Dropdown Portal (escapes #workbench stacking context so it always floats above all webviews!)
    if (S.openMenuIdx >= 0 && S.menus && S.menus[S.openMenuIdx]) {
      const curMenu = S.menus[S.openMenuIdx];
      const trig = document.querySelector(`.menu-top[data-midx="${S.openMenuIdx}"]`);
      const r = trig ? trig.getBoundingClientRect() : { left: 42 + S.openMenuIdx * 48, bottom: 32 };
      let menuItems = curMenu.items || [];
      if (curMenu.title === "Window" && S.openWindows && S.openWindows.length > 0) {
        menuItems = [
          ...menuItems,
          { separator: true },
          ...S.openWindows.map(w => ({
            label: w.title || "Lube Code",
            checked: !!w.active,
            winId: w.id
          }))
        ];
      }
      html += `
        <div class="menu-dropdown" style="position:fixed;left:${Math.round(r.left)}px;top:${Math.round(r.bottom)}px;z-index:10350;pointer-events:auto">
          ${renderMenuItemsHtml(menuItems)}
        </div>
      `;
    }

    if (S.settingsModalOpen) {
      const slidersIcon = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" style="opacity:0.8"><path d="M2 3h2V2h1v3H4V4H2V3zm4 0h8v1H6V3zm5 5h3V7h-3V6h-1v3h1V8zM2 7h7v1H2V7zm4 5h8v1H6v-1zm-4 0h2v-1h1v3H4v-1H2v-1z"/></svg>`;
      const openJsonIcon = `<svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M13.85 4.44l-3.28-3.3-.35-.14H2.5l-.5.5v13l.5.5h11l.5-.5V4.8l-.15-.36zM13 14H3V2h6v3.5l.5.5H13v8zM10 5V2.2L12.8 5H10z"/></svg>`;
      const dockTabIcon = `<svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M14 2H2L1 3v10l1 1h12l1-1V3l-1-1zm0 11H8V3h6v10zM7 13H2V3h5v10z"/></svg>`;
      const maxIcon = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M3 3v10h10V3H3zm9 9H4V4h8v8z"/></svg>`;
      html += `
        <div class="vs-settings-modal-backdrop" id="settings-modal-backdrop"></div>
        <div class="vs-settings-modal ${S.settingsModalMaximized ? "maximized" : ""}" id="vs-settings-modal">
          <div class="vs-settings-modal-titlebar">
            <div class="vs-settings-modal-title">${slidersIcon} <span>Settings</span></div>
            <div class="vs-settings-modal-actions">
              <span class="icon-btn" id="btn-smodal-json" title="Open Settings (JSON)">${openJsonIcon}</span>
              <span class="icon-btn" id="btn-smodal-dock" title="Open Settings in Editor Tab">${dockTabIcon}</span>
              <span class="icon-btn" id="btn-smodal-max" title="${S.settingsModalMaximized ? "Restore" : "Maximize"}">${maxIcon}</span>
              <span class="icon-btn" id="btn-smodal-close" title="Close (Esc)">${I.close}</span>
            </div>
          </div>
          ${renderSettingsHtml()}
        </div>
      `;
    }

    if (S.modalDialog) {
      const md = S.modalDialog;
      const sevIcon = md.severity === "error" ? I.errorColor : md.severity === "warning" ? I.warningColor : I.logo;
      html += `
        <div class="modal-backdrop" id="modal-backdrop"></div>
        <div class="modal-dialog-card">
          <div style="display:flex;align-items:flex-start;gap:12px">
            <div style="margin-top:2px;transform:scale(1.25)">${sevIcon}</div>
            <div style="flex:1;min-width:0">
              <div style="font-size:14px;font-weight:600;line-height:1.4">${esc(md.message)}</div>
              ${md.detail ? `<div style="font-size:12px;opacity:0.78;line-height:1.5;margin-top:8px;white-space:pre-line">${esc(md.detail)}</div>` : ""}
              ${md.isInput ? `<input id="modal-prompt-input" class="vs-input" style="width:100%;margin-top:10px" placeholder="${esc(md.placeholder || "")}" value="${esc(md.inputValue || "")}" autocomplete="off" spellcheck="false" />` : ""}
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
            <button class="vs-btn" style="width:auto;padding:5px 14px;background:var(--input-background);color:var(--editor-foreground)" id="btn-modal-cancel">Cancel</button>
            ${(md.actions || []).map((lbl, aIdx) => `
              <button class="vs-btn" style="width:auto;padding:5px 14px" data-modalact="${aIdx}">${esc(lbl)}</button>
            `).join("")}
          </div>
        </div>
      `;
    }

    if (S.quickInput) {
      const qi = S.quickInput;
      html += `
        <div class="quick-input-backdrop" id="qi-backdrop"></div>
        <div class="quick-input-box">
          <div class="qi-header">
            <input id="qi-input" class="qi-input" placeholder="${esc(qi.placeholder)}" value="${esc(qi.query)}" autocomplete="off" spellcheck="false" />
          </div>
          <div class="qi-list" id="qi-list">
            ${qi.items.slice(0, 80).map((it, idx) => `
              <div class="qi-row ${idx === qi.selectedIdx ? "active" : ""}" data-qiidx="${idx}">
                <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                  <span>${esc(it.label)}</span>
                  ${it.detail ? `<span style="opacity:0.55;margin-left:8px;font-size:11.5px">${esc(it.detail)}</span>` : ""}
                </div>
                ${it.kb ? `<span class="qi-kb">${esc(it.kb)}</span>` : ""}
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }

    if (S.ctxMenu) {
      activeCtxActions = [];
      html += `
        <div class="ctx-menu" id="wb-ctx-menu" style="left:${S.ctxMenu.x}px;top:${S.ctxMenu.y}px">
          ${renderCtxMenuItemsHtml(S.ctxMenu.items || [])}
        </div>
      `;
    }

    if (S.toasts.length > 0) {
      html += `<div class="toast-stack">${S.toasts.map(t => `
        <div class="toast-card" style="flex-direction:column;align-items:stretch">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span>${esc(t.text)}</span>
            ${t.reqId ? `<span class="icon-btn" data-toastdismiss="${esc(strId(t.id))}" title="Dismiss">${I.close}</span>` : ""}
          </div>
          ${t.actions && t.actions.length ? `
            <div class="toast-actions">
              ${t.actions.map((actLbl, aIdx) => `
                <button class="vs-btn" style="padding:3px 10px;font-size:11.5px;width:auto" data-toastact="${esc(strId(t.id))}" data-aidx="${aIdx}">${esc(actLbl)}</button>
              `).join("")}
            </div>
          ` : ""}
        </div>
      `).join("")}</div>`;
    }

    ov.innerHTML = html;
    bindOverlayEvents();
    syncLiveWebviewBounds();
  }
  function strId(v) { return String(v == null ? "" : v); }

  let activeCtxActions = [];
  let dismissedAnchorOnMouseDown = "";
  let lastPointerDismissTs = 0;
  let dismissedAnchorTimer = 0;
  function setDismissedAnchor(anchorId) {
    dismissedAnchorOnMouseDown = anchorId || "";
    if (dismissedAnchorTimer) {
      clearTimeout(dismissedAnchorTimer);
      dismissedAnchorTimer = 0;
    }
    if (anchorId) {
      dismissedAnchorTimer = setTimeout(() => {
        dismissedAnchorOnMouseDown = "";
        dismissedAnchorTimer = 0;
      }, 450);
    }
  }

  function renderCtxMenuItemsHtml(items) {
    const chkSvg = I.check.replace('width="16" height="16"', 'width="13" height="13"');
    return (items || []).map(it => {
      if (!it) return "";
      if (it.separator) return `<div class="menu-sep"></div>`;
      let rawLabel = String(it.label || "");
      let checked = !!it.checked;
      if (rawLabel.startsWith("✓ ")) {
        checked = true;
        rawLabel = rawLabel.slice(2);
      } else if (rawLabel.startsWith("   ")) {
        rawLabel = rawLabel.slice(3);
      }
      const disCls = it.enabled === false ? " disabled" : "";
      const leadSvg = checked ? chkSvg : menuIconSvg(it);
      if (Array.isArray(it.submenu)) {
        return `<div class="menu-item has-submenu${disCls}">
          <span class="menu-item-left"><span class="menu-check">${leadSvg}</span><span>${esc(rawLabel)}</span></span>
          <span class="accel">${I.chevronRight}</span>
          <div class="submenu-panel">${renderCtxMenuItemsHtml(it.submenu)}</div>
        </div>`;
      }
      const actIdx = activeCtxActions.length;
      activeCtxActions.push(it.action || null);
      return `<div class="menu-item${disCls}" data-ctxidx="${actIdx}">
        <span class="menu-item-left"><span class="menu-check">${leadSvg}</span><span>${esc(rawLabel)}</span></span>
        <span class="accel">${esc(formatAccel(it.accel || ""))}</span>
      </div>`;
    }).join("");
  }

  function toggleAnchorMenu(anchorId, x, y, items, anchorEl) {
    if (dismissedAnchorOnMouseDown === anchorId) {
      setDismissedAnchor("");
      return;
    }
    if (S.ctxMenu && S.ctxMenu.anchor === anchorId) {
      S.ctxMenu = null;
      renderOverlays();
      return;
    }
    S.openMenuIdx = -1;
    document.querySelectorAll(".menu-top.open").forEach(el => el.classList.remove("open"));
    S.ctxMenu = { anchor: anchorId, anchorEl: anchorEl || null, x, y, items };
    renderOverlays();
  }

  function bindSettingsInteractiveRoot(rootEl) {
    if (!rootEl) return;
    const bindRowControls = (scopeEl) => {
      if (!scopeEl) return;
      scopeEl.querySelectorAll("[data-setbool]").forEach(el => {
        el.onchange = async () => {
          S.settings[el.dataset.setbool] = el.checked;
          applySettings(S.settings);
          await rpc("settings.update", { key: el.dataset.setbool, value: el.checked });
          const rowsMount = rootEl.querySelector("#vs-settings-rows-mount");
          if (rowsMount) { rowsMount.innerHTML = renderSettingsRowsListHtml(); bindRowControls(rowsMount); }
        };
      });
      scopeEl.querySelectorAll("[data-setnum]").forEach(el => {
        el.onchange = async () => {
          const nv = Number(el.value);
          S.settings[el.dataset.setnum] = nv;
          applySettings(S.settings);
          await rpc("settings.update", { key: el.dataset.setnum, value: nv });
          const rowsMount = rootEl.querySelector("#vs-settings-rows-mount");
          if (rowsMount) { rowsMount.innerHTML = renderSettingsRowsListHtml(); bindRowControls(rowsMount); }
        };
      });
      scopeEl.querySelectorAll("[data-setstr]").forEach(el => {
        el.onchange = async () => {
          S.settings[el.dataset.setstr] = el.value;
          applySettings(S.settings);
          await rpc("settings.update", { key: el.dataset.setstr, value: el.value });
          const rowsMount = rootEl.querySelector("#vs-settings-rows-mount");
          if (rowsMount) { rowsMount.innerHTML = renderSettingsRowsListHtml(); bindRowControls(rowsMount); }
        };
      });
      scopeEl.querySelectorAll("[data-settheme]").forEach(el => {
        el.onchange = () => rpc("theme.set", { id: el.value });
      });
      scopeEl.querySelectorAll("[data-setgear]").forEach(el => {
        el.onclick = (e) => {
          e.stopPropagation();
          const k = el.dataset.setgear;
          const r = el.getBoundingClientRect();
          const defVal = SETTINGS_DEFAULT_VALUES[k];
          toggleAnchorMenu(`setgear:${k}`, Math.round(r.right + 4), Math.round(r.top), [
            {
              label: "Reset Setting",
              enabled: defVal !== undefined && JSON.stringify(S.settings[k]) !== JSON.stringify(defVal),
              action: async () => {
                if (defVal !== undefined) {
                  S.settings[k] = defVal;
                  applySettings(S.settings);
                  await rpc("settings.update", { key: k, value: defVal });
                  if (S.settingsModalOpen) renderOverlays();
                  else renderCenterEditorsOnly();
                }
              }
            },
            { separator: true },
            { label: "Copy Setting ID", action: () => { rpc("clipboard.set", { text: k }); notify(`Copied '${k}'`); } },
            { label: "Copy Setting as JSON", action: () => { rpc("clipboard.set", { text: `"${k}": ${JSON.stringify(S.settings[k])}` }); notify(`Copied '${k}' as JSON`); } }
          ], el);
        };
      });
    };

    bindRowControls(rootEl);

    const refreshTocAndRows = () => {
      const tocM = rootEl.querySelector("#vs-settings-toc-mount");
      const rowsM = rootEl.querySelector("#vs-settings-rows-mount");
      if (tocM) {
        tocM.innerHTML = renderSettingsTocHtml();
        bindTocClicks(tocM);
      }
      if (rowsM) {
        rowsM.innerHTML = renderSettingsRowsListHtml();
        bindRowControls(rowsM);
      }
    };

    const bindTocClicks = (tocScope) => {
      tocScope.querySelectorAll("[data-setcat]").forEach(el => {
        el.onmousedown = (e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          const cid = el.dataset.setcat;
          if (el.dataset.haschildren === "1") {
            S.settingsTocExpanded[cid] = (S.settingsCategory === cid) ? !S.settingsTocExpanded[cid] : true;
          }
          S.settingsCategory = cid;
          S.settingsFilter = "";
          const si = rootEl.querySelector("#settings-search-input");
          if (si) si.value = "";
          refreshTocAndRows();
        };
      });
    };
    bindTocClicks(rootEl);

    const setSearch = rootEl.querySelector("#settings-search-input");
    if (setSearch) {
      setSearch.oninput = () => {
        S.settingsFilter = setSearch.value;
        refreshTocAndRows();
      };
    }

    const clrBtn = rootEl.querySelector("#btn-settings-clear");
    if (clrBtn) {
      clrBtn.onclick = () => {
        S.settingsFilter = "";
        if (setSearch) { setSearch.value = ""; setSearch.focus(); }
        refreshTocAndRows();
      };
    }

    const fltBtn = rootEl.querySelector("#btn-settings-filter");
    if (fltBtn) {
      fltBtn.onclick = (e) => {
        e.stopPropagation();
        const r = fltBtn.getBoundingClientRect();
        toggleAnchorMenu("btn-settings-filter", Math.max(8, Math.round(r.right - 210)), Math.round(r.bottom + 4), [
          { label: "Modified", detail: "@modified", action: () => { S.settingsFilter = "@modified"; if (setSearch) setSearch.value = "@modified"; refreshTocAndRows(); } },
          { label: "Commonly Used", action: () => { S.settingsFilter = ""; S.settingsCategory = "commonly_used"; if (setSearch) setSearch.value = ""; refreshTocAndRows(); } },
          { separator: true },
          { label: "Open Settings (JSON)", action: () => execCommand("workbench.action.openSettingsJson") }
        ]);
      };
    }

    const syncBtn = rootEl.querySelector("#btn-settings-backup-sync");
    if (syncBtn) {
      syncBtn.onclick = () => {
        notify("Settings Sync: Backed up User settings to ~/.lcode/User/settings.json");
      };
    }

    rootEl.querySelectorAll("[data-setscope]").forEach(el => {
      el.onclick = () => {
        S.settingsScope = el.dataset.setscope;
        rootEl.querySelectorAll("[data-setscope]").forEach(t => t.classList.toggle("active", t.dataset.setscope === S.settingsScope));
      };
    });
  }

  /* ---------------- Event Binding ---------------- */
  function bindOverlayEvents() {
    const qb = document.getElementById("qi-backdrop");
    if (qb) qb.onclick = () => closeQuickInput(true);

    const smBack = document.getElementById("settings-modal-backdrop");
    if (smBack) smBack.onmousedown = (e) => { if (e.button === 0) { S.settingsModalOpen = false; renderOverlays(); } };
    const smClose = document.getElementById("btn-smodal-close");
    if (smClose) smClose.onclick = () => { S.settingsModalOpen = false; renderOverlays(); };
    const smMax = document.getElementById("btn-smodal-max");
    if (smMax) smMax.onclick = () => { S.settingsModalMaximized = !S.settingsModalMaximized; renderOverlays(); };
    const smJson = document.getElementById("btn-smodal-json");
    if (smJson) smJson.onclick = () => execCommand("workbench.action.openSettingsJson");
    const smDock = document.getElementById("btn-smodal-dock");
    if (smDock) smDock.onclick = () => { S.settingsModalOpen = false; openSpecialTab("settings", "Settings"); renderOverlays(); };
    const smRoot = document.querySelector("#vs-settings-modal #vs-settings-view-root");
    if (smRoot) bindSettingsInteractiveRoot(smRoot);

    const ctxEl = document.getElementById("wb-ctx-menu");
    if (ctxEl) {
      const cr = ctxEl.getBoundingClientRect();
      if (cr.bottom > window.innerHeight - 8) {
        ctxEl.style.top = `${Math.max(8, Math.round(window.innerHeight - cr.height - 8))}px`;
      }
      if (cr.right > window.innerWidth - 8) {
        ctxEl.style.left = `${Math.max(8, Math.round(window.innerWidth - cr.width - 8))}px`;
      }
    }

    document.querySelectorAll("#wb-body-overlays .menu-dropdown .menu-item, #wb-body-overlays .ctx-menu .menu-item").forEach(mi => {
      mi.addEventListener("mousedown", (e) => e.preventDefault());
    });

    document.querySelectorAll(".menu-dropdown .menu-item.has-submenu, .ctx-menu .menu-item.has-submenu").forEach(mi => {
      mi.onmouseenter = () => {
        const panel = mi.querySelector(":scope > .submenu-panel");
        if (!panel) return;
        panel.style.top = "-4px";
        panel.style.left = "100%";
        panel.style.right = "auto";
        const pr = panel.getBoundingClientRect();
        if (pr.bottom > window.innerHeight - 10) {
          const shift = Math.round((window.innerHeight - 10) - pr.bottom);
          panel.style.top = `${-4 + shift}px`;
        }
        if (pr.right > window.innerWidth - 10) {
          panel.style.left = "auto";
          panel.style.right = "100%";
        }
      };
    });

    const qinp = document.getElementById("qi-input");
    if (qinp && S.quickInput) {
      qinp.oninput = () => {
        const val = qinp.value;
        const qi = S.quickInput;
        qi.query = val;
        if (qi.mode === "files" && val.startsWith(">")) { openCommandPalette(val); return; }
        if (qi.mode === "files" && val.startsWith("@")) { openQuickSymbol(); return; }
        if (qi.mode === "files" && val.startsWith(":")) { openQuickInputLine(); return; }
        let needle = val;
        if (qi.mode === "commands") needle = val.replace(/^>\s*/, "");
        else if (qi.mode === "symbols") needle = val.replace(/^@\s*/, "");
        else if (qi.mode === "files") needle = val.split(":")[0];
        const low = needle.toLowerCase();
        qi.items = qi.allItems.filter(it => it.label.toLowerCase().includes(low) || (it.detail && it.detail.toLowerCase().includes(low)));
        qi.selectedIdx = 0;
        if (qi.onPreview && qi.items[0]) qi.onPreview(qi.items[0]);
        const listEl = document.getElementById("qi-list");
        if (listEl) {
          listEl.innerHTML = qi.items.slice(0, 80).map((it, idx) => `
            <div class="qi-row ${idx === qi.selectedIdx ? "active" : ""}" data-qiidx="${idx}">
              <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                <span>${esc(it.label)}</span>
                ${it.detail ? `<span style="opacity:0.55;margin-left:8px;font-size:11.5px">${esc(it.detail)}</span>` : ""}
              </div>
              ${it.kb ? `<span class="qi-kb">${esc(it.kb)}</span>` : ""}
            </div>
          `).join("");
          bindQiRowClicks();
        }
      };
      qinp.onkeydown = (e) => {
        const qi = S.quickInput;
        if (!qi) return;
        const max = Math.min(80, qi.items.length);
        if (e.key === "Escape") { e.preventDefault(); closeQuickInput(true); }
        else if (e.key === "ArrowDown") {
          e.preventDefault();
          if (max > 0) { qi.selectedIdx = (qi.selectedIdx + 1) % max; if (qi.onPreview) qi.onPreview(qi.items[qi.selectedIdx]); updateQiActiveRow(); }
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          if (max > 0) { qi.selectedIdx = (qi.selectedIdx - 1 + max) % max; if (qi.onPreview) qi.onPreview(qi.items[qi.selectedIdx]); updateQiActiveRow(); }
        } else if (e.key === "Enter") {
          e.preventDefault();
          qi.onAccept(qi.items[qi.selectedIdx], qi.query);
        }
      };
      bindQiRowClicks();
    }

    document.querySelectorAll("[data-ctxidx]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const fn = activeCtxActions[Number(el.dataset.ctxidx)];
        S.ctxMenu = null;
        renderOverlays();
        if (typeof fn === "function") fn();
      };
    });

    document.querySelectorAll("#wb-body-overlays .menu-dropdown [data-cmd]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const cmd = el.dataset.cmd;
        S.openMenuIdx = -1;
        renderOverlays();
        if (cmd) execCommand(cmd);
      };
    });
    document.querySelectorAll("#wb-body-overlays .menu-dropdown [data-focuswin]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const wid = Number(el.dataset.focuswin);
        S.openMenuIdx = -1;
        renderOverlays();
        if (wid > 0) rpc("window.action", { winId: wid, action: "focus" }).catch(() => {});
      };
    });

    const mBack = document.getElementById("modal-backdrop");
    const mCancel = document.getElementById("btn-modal-cancel");
    const mPromptInp = document.getElementById("modal-prompt-input");
    const dismissModal = () => {
      const md = S.modalDialog;
      S.modalDialog = null;
      renderOverlays();
      if (md && md.onResolve) md.onResolve(null);
      if (md && md.reqId) rpc("ext.uiResponse", { reqId: md.reqId, value: null }).catch(() => {});
    };
    const submitModalAction = (aIdx) => {
      const md = S.modalDialog;
      const inputVal = mPromptInp ? mPromptInp.value : undefined;
      S.modalDialog = null;
      renderOverlays();
      if (md && md.onResolve) md.onResolve(md.isInput ? inputVal : (aIdx === 0));
      if (md && md.reqId) rpc("ext.uiResponse", { reqId: md.reqId, value: aIdx }).catch(() => {});
    };
    if (mBack) mBack.onclick = dismissModal;
    if (mCancel) mCancel.onclick = dismissModal;
    document.querySelectorAll("[data-modalact]").forEach(el => {
      el.onclick = () => submitModalAction(Number(el.dataset.modalact));
    });
    if (mPromptInp) {
      mPromptInp.onkeydown = (e) => {
        if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); submitModalAction(0); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); dismissModal(); }
      };
      setTimeout(() => { mPromptInp.focus(); mPromptInp.select(); }, 10);
    }

    document.querySelectorAll("[data-toastact]").forEach(el => {
      el.onclick = () => {
        const tid = el.dataset.toastact;
        const aIdx = Number(el.dataset.aidx);
        const found = S.toasts.find(t => String(t.id) === tid);
        S.toasts = S.toasts.filter(t => String(t.id) !== tid);
        renderOverlays();
        if (found && found.reqId) {
          rpc("ext.uiResponse", { reqId: found.reqId, value: aIdx }).catch(() => {});
        }
      };
    });
    document.querySelectorAll("[data-toastdismiss]").forEach(el => {
      el.onclick = () => {
        const tid = el.dataset.toastdismiss;
        const found = S.toasts.find(t => String(t.id) === tid);
        S.toasts = S.toasts.filter(t => String(t.id) !== tid);
        renderOverlays();
        if (found && found.reqId) {
          rpc("ext.uiResponse", { reqId: found.reqId, value: null }).catch(() => {});
        }
      };
    });
  }

  function bindQiRowClicks() {
    document.querySelectorAll("[data-qiidx]").forEach(el => {
      el.onclick = () => {
        const idx = Number(el.dataset.qiidx);
        if (S.quickInput) S.quickInput.onAccept(S.quickInput.items[idx], S.quickInput.query);
      };
    });
  }

  function updateQiActiveRow() {
    document.querySelectorAll("[data-qiidx]").forEach(el => {
      const active = Number(el.dataset.qiidx) === S.quickInput.selectedIdx;
      el.classList.toggle("active", active);
      if (active) el.scrollIntoView({ block: "nearest" });
    });
  }

  function bindSidebarEvents() {
    const sb = document.getElementById("wb-sidebar");
    if (!sb) return;

    const tScroll = document.getElementById("explorer-tree-scroll");
    if (tScroll) tScroll.onscroll = () => { S.sidebarScrollTop = tScroll.scrollTop; };
    const eiScroll = document.getElementById("ext-installed-scroll");
    if (eiScroll) eiScroll.onscroll = () => { S.extInstalledScrollTop = eiScroll.scrollTop; };
    const emScroll = document.getElementById("ext-market-scroll");
    if (emScroll) emScroll.onscroll = () => { S.extMarketScrollTop = emScroll.scrollTop; };

    sb.querySelectorAll("[data-cmd]").forEach(el => {
      el.onclick = (e) => { e.stopPropagation(); execCommand(el.dataset.cmd); };
    });

    const moreExp = document.getElementById("btn-explorer-more");
    if (moreExp) {
      moreExp.onclick = (e) => {
        e.stopPropagation();
        const r = moreExp.getBoundingClientRect();
        toggleAnchorMenu("btn-explorer-more", r.left, r.bottom + 4, [
          { label: `${S.showOpenEditors ? "✓ " : ""}Open Editors`, action: () => { S.showOpenEditors = !S.showOpenEditors; renderSidebar(); } },
          { label: `${S.outlineExpanded ? "✓ " : ""}Outline`, action: () => { S.outlineExpanded = !S.outlineExpanded; renderSidebar(); } },
          { label: `${S.timelineExpanded ? "✓ " : ""}Timeline`, action: () => { S.timelineExpanded = !S.timelineExpanded; renderSidebar(); } }
        ]);
      };
    }

    const bindInstantSectionToggle = (el, fn) => {
      if (!el) return;
      el.onmousedown = (e) => {
        if (e.button !== 0 || e.target.closest(".icon-btn, .hdr-hover-actions")) return;
        e.preventDefault();
        e.stopPropagation();
        fn();
      };
    };

    bindInstantSectionToggle(document.getElementById("tog-workspace-tree"), () => { S.workspaceTreeExpanded = S.workspaceTreeExpanded === false; renderSidebar(); });
    bindInstantSectionToggle(document.getElementById("tog-outline"), () => { S.outlineExpanded = !S.outlineExpanded; renderSidebar(); });
    bindInstantSectionToggle(document.getElementById("tog-timeline"), () => { S.timelineExpanded = !S.timelineExpanded; renderSidebar(); });
    bindInstantSectionToggle(document.getElementById("tog-open-editors"), () => { S.showOpenEditors = false; renderSidebar(); });
    bindInstantSectionToggle(document.getElementById("tog-ext-installed"), () => { S.extInstalledOpen = !S.extInstalledOpen; renderSidebar(); });
    bindInstantSectionToggle(document.getElementById("tog-ext-market"), () => { S.extMarketOpen = !S.extMarketOpen; renderSidebar(); });
    bindInstantSectionToggle(document.getElementById("tog-scm-staged"), () => { S.scmStagedOpen = !S.scmStagedOpen; renderSidebar(); });
    bindInstantSectionToggle(document.getElementById("tog-scm-changes"), () => { S.scmChangesOpen = !S.scmChangesOpen; renderSidebar(); });
    bindInstantSectionToggle(document.getElementById("tog-dbg-vars"), () => { S.dbgVarsOpen = !S.dbgVarsOpen; renderSidebar(); });
    bindInstantSectionToggle(document.getElementById("tog-dbg-stack"), () => { S.dbgStackOpen = !S.dbgStackOpen; renderSidebar(); });
    bindInstantSectionToggle(document.getElementById("tog-dbg-bps"), () => { S.dbgBpsOpen = !S.dbgBpsOpen; renderSidebar(); });

    sb.querySelectorAll("[data-tog-extsec]").forEach(el => {
      bindInstantSectionToggle(el, () => {
        const k = el.dataset.togExtsec;
        const currentlyOpen = el.dataset.secOpen === "1";
        S.extSectionOpen[k] = !currentlyOpen;
        renderSidebar();
      });
    });

    sb.querySelectorAll("[data-open-extdetail]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const found = S.extensions.find(x => x.id === el.dataset.openExtdetail);
        if (found) openExtensionDetailTab(found);
      };
    });

    sb.querySelectorAll("[data-reload-wv]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const vid = el.dataset.reloadWv;
        const eid = el.dataset.reloadExt;
        delete S.webviewGens[vid];
        S.webviewRequested[vid] = false;
        const rec = liveWebviews.get(vid);
        if (rec) rec.loadedGen = 0;
        requestExtensionWebviewResolve(eid, vid, true);
      };
    });

    sb.querySelectorAll("[data-wv-subtab]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        S.activeContainerSubView[el.dataset.wvVc] = el.dataset.wvSubtab;
        renderSidebar();
      };
    });

    sb.querySelectorAll("[data-refresh-extvc]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const vc = (S.activityContainers || []).find(x => x.id === el.dataset.refreshExtvc);
        if (vc) {
          for (const vw of (vc.views || [])) ensureExtensionTreeLoaded(vc.extId, vw.id, true);
        }
      };
    });

    bindExtViewBodyInteractions(sb);

    bindChatInputs(sb, renderSidebar);
    bindStackedSidebarSashes(sb);

    // Explorer tree clicks (ZERO scroll reset!)
    sb.querySelectorAll("[data-tpath]").forEach(el => {
      const p = el.dataset.tpath;
      const isDir = el.dataset.isdir === "1";
      el.onclick = async () => {
        S.selectedTreePath = p;
        if (isDir) {
          saveSidebarScrollPositions();
          if (S.expandedDirs.has(p)) {
            S.expandedDirs.delete(p);
          } else {
            S.expandedDirs.add(p);
            S.dirChildren[p] = await rpc("fs.tree", { path: p, depth: 1 });
          }
          renderSidebar();
        } else {
          openFile(p, { preview: true });
        }
      };
      el.ondblclick = () => { if (!isDir) openFile(p, { preview: false }); };
      el.oncontextmenu = (e) => {
        e.preventDefault();
        S.ctxMenu = {
          x: e.clientX, y: e.clientY,
          items: [
            { label: "Open to the Side", accel: "⌘\\", action: async () => { if (S.groups.length < 2) S.groups.push({ id: 1, tabs: [], activeTabId: "" }); openFile(p, { groupIdx: 1 }); } },
            { separator: true },
            { label: "New File...", action: () => execCommand("explorer.newFile") },
            { label: "New Folder...", action: () => execCommand("explorer.newFolder") },
            { separator: true },
            { label: "Select for Compare", action: () => { S.compareSelectedPath = p; notify(`Selected '${p}' for compare`); } },
            ...(S.compareSelectedPath && S.compareSelectedPath !== p ? [{ label: `Compare with '${S.compareSelectedPath.split("/").pop()}'`, action: () => openCompareFiles(S.compareSelectedPath, p) }] : []),
            { separator: true },
            { label: "Copy Relative Path", action: () => rpc("clipboard.set", { text: p }) },
            { label: "Rename...", action: async () => { const to = await openInputModal("Rename file or folder:", p, "", "Rename"); if (to && to.trim() && to.trim() !== p) { await rpc("fs.rename", { from: p, to: to.trim() }); refreshExplorerAndGit(); } } },
            { label: "Delete", action: async () => { if (await openConfirmModal(`Delete '${p}'?`, "This will permanently remove it from disk.", "Delete")) { await rpc("fs.delete", { path: p }); refreshExplorerAndGit(); } } }
          ]
        };
        renderOverlays();
      };
    });

    sb.querySelectorAll("[data-opentab]").forEach(el => {
      el.onclick = () => { activeGroup().activeTabId = el.dataset.opentab; renderCenterEditorsOnly(); };
    });
    sb.querySelectorAll("[data-gotoline]").forEach(el => {
      el.onclick = () => {
        const ln = Number(el.dataset.gotoline) || 1;
        if (window.LCodeEditor && window.LCodeEditor.revealLine) window.LCodeEditor.revealLine(S.activeGroupIdx, ln, 1);
      };
    });
    sb.querySelectorAll("[data-searchjump]").forEach(el => {
      el.onclick = () => {
        const [f, l, c] = el.dataset.searchjump.split(":");
        openFile(f, { line: Number(l) || 1, col: Number(c) || 1 });
      };
    });

    const refTree = document.getElementById("btn-refresh-tree");
    if (refTree) refTree.onclick = (e) => { e.stopPropagation(); refreshExplorerAndGit(); };

    // Search inputs
    const sInp = document.getElementById("global-search-input");
    if (sInp) {
      let timer = null;
      sInp.oninput = () => {
        S.searchQuery = sInp.value;
        clearTimeout(timer);
        timer = setTimeout(async () => {
          if (!S.searchQuery) { S.searchResults = []; renderSidebar(); const ni = document.getElementById("global-search-input"); if (ni) ni.focus(); return; }
          S.searchResults = await rpc("fs.search", { query: S.searchQuery, caseSensitive: S.searchCase, wholeWord: S.searchWord });
          const pos = sInp.selectionStart;
          renderSidebar();
          const nInp = document.getElementById("global-search-input");
          if (nInp) { nInp.focus(); nInp.setSelectionRange(pos, pos); }
        }, 120);
      };
    }
    const rInp = document.getElementById("global-replace-input");
    if (rInp) rInp.oninput = () => { S.replaceQuery = rInp.value; };
    const tc = document.getElementById("tog-case");
    if (tc) tc.onclick = async () => {
      S.searchCase = !S.searchCase;
      if (S.searchQuery) S.searchResults = await rpc("fs.search", { query: S.searchQuery, caseSensitive: S.searchCase, wholeWord: S.searchWord });
      renderSidebar();
    };
    const tw = document.getElementById("tog-word");
    if (tw) tw.onclick = async () => {
      S.searchWord = !S.searchWord;
      if (S.searchQuery) S.searchResults = await rpc("fs.search", { query: S.searchQuery, caseSensitive: S.searchCase, wholeWord: S.searchWord });
      renderSidebar();
    };
    const repBtn = document.getElementById("btn-replace-all");
    if (repBtn) repBtn.onclick = async () => {
      if (!S.searchQuery) return;
      const r = await rpc("fs.replaceAll", { query: S.searchQuery, replacement: S.replaceQuery, caseSensitive: S.searchCase, wholeWord: S.searchWord });
      notify(`Replaced ${r.replacements} occurrences across ${r.filesChanged} files.`);
      S.searchResults = await rpc("fs.search", { query: S.searchQuery, caseSensitive: S.searchCase, wholeWord: S.searchWord });
      renderSidebar();
    };

    // Git SCM
    const cInp = document.getElementById("git-commit-input");
    if (cInp) {
      cInp.oninput = () => { S.gitCommitMsg = cInp.value; };
      cInp.onkeydown = async (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey || S.gitCommitMsg.trim())) await doGitCommit(); };
    }
    const cBtn = document.getElementById("btn-git-commit");
    if (cBtn) cBtn.onclick = doGitCommit;
    const gInit = document.getElementById("btn-git-init");
    if (gInit) gInit.onclick = async () => { await rpc("git.init"); refreshExplorerAndGit(); };
    const gRef = document.getElementById("btn-git-refresh");
    if (gRef) gRef.onclick = refreshExplorerAndGit;
    const gStageAll = document.getElementById("btn-git-stage-all");
    if (gStageAll) gStageAll.onclick = async (e) => { e.stopPropagation(); S.git = await rpc("git.stageAll"); renderSidebar(); };
    const gUnstageAll = document.getElementById("btn-git-unstage-all");
    if (gUnstageAll) gUnstageAll.onclick = async (e) => { e.stopPropagation(); S.git = await rpc("git.unstageAll"); renderSidebar(); };

    sb.querySelectorAll("[data-gitstage]").forEach(el => {
      el.onclick = async (e) => { e.stopPropagation(); S.git = await rpc("git.stage", { files: [el.dataset.gitstage] }); renderSidebar(); };
    });
    sb.querySelectorAll("[data-gitunstage]").forEach(el => {
      el.onclick = async (e) => { e.stopPropagation(); S.git = await rpc("git.unstage", { files: [el.dataset.gitunstage] }); renderSidebar(); };
    });
    sb.querySelectorAll("[data-gitdiscard]").forEach(el => {
      el.onclick = async (e) => { e.stopPropagation(); S.git = await rpc("git.discard", { file: el.dataset.gitdiscard }); renderSidebar(); };
    });
    sb.querySelectorAll("[data-gitdiff]").forEach(el => {
      el.onclick = () => openDiffTab(el.dataset.gitdiff, el.dataset.staged === "1");
    });

    // Extensions cards & search
    const vsixBtn = document.getElementById("btn-install-vsix");
    if (vsixBtn) vsixBtn.onclick = () => execCommand("workbench.extensions.action.installVSIX");
    const refExt = document.getElementById("btn-refresh-exts");
    if (refExt) refExt.onclick = async () => {
      try {
        const [inst, pop] = await Promise.all([rpc("ext.list"), rpc("ext.popular")]);
        S.extensions = inst || S.extensions;
        S.popularExtensions = pop || S.popularExtensions;
        renderSidebar();
      } catch (_) {}
    };

    sb.querySelectorAll("[data-install-ext]").forEach(el => {
      el.onclick = async (e) => {
        e.stopPropagation();
        const extId = el.dataset.installExt;
        notify(`Installing ${extId} from Open VSX...`);
        try {
          const r = await rpc("ext.install", { id: extId });
          if (r && r.ok) { S.extensions = r.extensions || S.extensions; notify(`Installed ${extId}`); renderSidebar(); }
          else notify((r && r.info && r.info.error) || `Failed installing ${extId}`, "error");
        } catch (err) { notify(err.message, "error"); }
      };
    });

    sb.querySelectorAll("[data-extcard]").forEach(el => {
      el.onclick = () => {
        const id = el.dataset.extcard;
        const pool = [...S.extensions, ...S.marketplaceResults, ...S.popularExtensions];
        const found = pool.find(x => x.id === id);
        if (found) openExtensionDetailTab(found);
      };
    });

    const extInp = document.getElementById("ext-search-input");
    if (extInp) {
      let et = null;
      extInp.oninput = () => {
        S.extQuery = extInp.value;
        clearTimeout(et);
        et = setTimeout(async () => {
          if (S.extQuery.trim().length >= 1) {
            try { S.marketplaceResults = await rpc("ext.searchMarketplace", { query: S.extQuery.trim() }); } catch (_) { S.marketplaceResults = []; }
          } else {
            S.marketplaceResults = [];
          }
          const pos = extInp.selectionStart;
          renderSidebar();
          const ni = document.getElementById("ext-search-input");
          if (ni) { ni.focus(); ni.setSelectionRange(pos, pos); }
        }, 250);
      };
    }
  }

  function bindEditorGroupEvents() {
    const eg = document.getElementById("editor-groups-mount");
    if (!eg) return;

    eg.querySelectorAll("[data-cmd]").forEach(el => {
      el.onmousedown = (e) => {
        if (el.closest(".tab-actions-bar")) e.preventDefault();
      };
      el.onclick = (e) => {
        e.stopPropagation();
        const grpEl = el.closest(".editor-group[data-gidx]");
        if (grpEl) S.activeGroupIdx = Number(grpEl.dataset.gidx);
        execCommand(el.dataset.cmd);
      };
    });
    eg.querySelectorAll("[data-diff-nav]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const gIdx = Number(el.dataset.gidx);
        const delta = el.dataset.diffNav === "prev" ? -1 : 1;
        S.activeGroupIdx = gIdx;
        if (window.LCodeEditor && window.LCodeEditor.diffStep) {
          window.LCodeEditor.diffStep(gIdx, delta);
        }
      };
    });
    eg.querySelectorAll("[data-openfile]").forEach(el => {
      el.onclick = () => openFile(el.dataset.openfile);
    });
    eg.querySelectorAll("[data-openrecent]").forEach(el => {
      el.onclick = () => rpc("workspace.switch", { path: el.dataset.openrecent });
    });
    eg.querySelectorAll("[data-install-ext]").forEach(el => {
      el.onclick = async () => {
        const extId = el.dataset.installExt;
        notify(`Installing ${extId}...`);
        const r = await rpc("ext.install", { id: extId });
        if (r && r.ok) { S.extensions = r.extensions || S.extensions; notify(`Installed ${extId}`); renderWorkbench(); }
      };
    });

    eg.querySelectorAll(".ed-tab").forEach(el => {
      el.onclick = () => {
        const gIdx = Number(el.dataset.gidx);
        S.activeGroupIdx = gIdx;
        S.groups[gIdx].activeTabId = el.dataset.tabid;
        const cur = activeTab(S.groups[gIdx]);
        if (cur && cur.path) {
          S.selectedTreePath = cur.path;
          if (S.navHistory[S.navIdx] !== cur.path) {
            S.navHistory = S.navHistory.slice(0, S.navIdx + 1);
            S.navHistory.push(cur.path);
            S.navIdx = S.navHistory.length - 1;
          }
        }
        persistSession();
        renderCenterEditorsOnly();
      };
      el.onauxclick = (e) => {
        if (e.button === 1) {
          e.preventDefault();
          e.stopPropagation();
          closeTab(Number(el.dataset.gidx), el.dataset.tabid);
        }
      };
      el.ondblclick = () => {
        const gIdx = Number(el.dataset.gidx);
        const t = S.groups[gIdx].tabs.find(x => x.id === el.dataset.tabid);
        if (t) { t.preview = false; renderCenterEditorsOnly(); }
      };
      el.oncontextmenu = (e) => {
        e.preventDefault();
        const gIdx = Number(el.dataset.gidx);
        const tabId = el.dataset.tabid;
        const grp = S.groups[gIdx];
        if (!grp) return;
        const tIdx = grp.tabs.findIndex(x => x.id === tabId);
        const tab = grp.tabs[tIdx];
        if (!tab) return;
        const items = [
          { label: "Close", accel: "⌘W", action: () => closeTab(gIdx, tabId) },
          { label: "Close Others", action: () => {
            grp.tabs.filter(x => x.id !== tabId).map(x => x.id).forEach(id => closeTab(gIdx, id));
          }},
          { label: "Close to the Right", action: () => {
            grp.tabs.slice(tIdx + 1).map(x => x.id).forEach(id => closeTab(gIdx, id));
          }},
          { label: "Close Saved", action: () => {
            grp.tabs.filter(x => !x.dirty).map(x => x.id).forEach(id => closeTab(gIdx, id));
          }},
          { label: "Close All", action: () => {
            grp.tabs.map(x => x.id).forEach(id => closeTab(gIdx, id));
          }},
          { separator: true },
          ...(tab.preview ? [{ label: "Keep Open", action: () => { tab.preview = false; renderCenterEditorsOnly(); } }] : []),
          { label: "Split Right", accel: "⌘\\", action: () => moveOrSplitEditorTab(gIdx, tabId, { splitDir: "right", dstGroupIdx: gIdx }) },
          { label: "Split Left", action: () => moveOrSplitEditorTab(gIdx, tabId, { splitDir: "left", dstGroupIdx: gIdx }) },
          ...(tab.path ? [
            { separator: true },
            { label: "Copy Path", action: () => rpc("clipboard.set", { text: `${S.workspace}/${tab.path}` }) },
            { label: "Copy Relative Path", action: () => rpc("clipboard.set", { text: tab.path }) }
          ] : [])
        ];
        S.ctxMenu = { x: e.clientX, y: Math.min(e.clientY, window.innerHeight - 280), items };
        renderOverlays();
      };
    });
    eg.querySelectorAll("[data-closetab]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        closeTab(Number(el.dataset.gidx), el.dataset.closetab);
      };
    });
    eg.querySelectorAll("[data-ed-more]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const gIdx = Number(el.dataset.edMore);
        const grp = S.groups[gIdx] || activeGroup();
        const r = el.getBoundingClientRect();
        toggleAnchorMenu(`ed-more-${gIdx}`, Math.max(8, Math.round(r.right - 220)), Math.round(r.bottom + 4), [
          { label: "Close All", accel: "⌘K ⌘W", action: () => grp.tabs.map(t => t.id).forEach(id => closeTab(gIdx, id)) },
          { label: "Close Saved", accel: "⌘K U", action: () => grp.tabs.filter(t => !t.dirty).map(t => t.id).forEach(id => closeTab(gIdx, id)) },
          { separator: true },
          { label: "Split Editor Right", accel: "⌘\\", action: () => execCommand("workbench.action.splitEditor") },
          ...(S.groups.length > 1 ? [{ label: "Join All Editor Groups", action: () => execCommand("workbench.action.joinTwoGroups") }] : []),
          { separator: true },
          { label: `${S.settings["breadcrumbs.enabled"] !== false ? "✓ " : "   "}Show Breadcrumbs`, action: () => updateSetting("breadcrumbs.enabled", S.settings["breadcrumbs.enabled"] === false) },
          { label: `${S.settings["editor.minimap.enabled"] !== false ? "✓ " : "   "}Show Minimap`, action: () => updateSetting("editor.minimap.enabled", S.settings["editor.minimap.enabled"] === false) },
          { label: `${S.settings["editor.wordWrap"] === "on" ? "✓ " : "   "}Toggle Word Wrap`, accel: "⌥Z", action: () => execCommand("editor.action.toggleWordWrap") }
        ], el);
      };
    });

    const dockedSettings = eg.querySelector("#vs-settings-view-root");
    if (dockedSettings) bindSettingsInteractiveRoot(dockedSettings);

    // Resizable Split Editor Group vertical sashes
    eg.querySelectorAll(".editor-group-sash").forEach(sash => {
      const idx = Number(sash.dataset.gsash);
      bindSashResize(sash, "v", (e) => {
        const leftEl0 = eg.querySelector(`.editor-group[data-gidx="${idx}"]`);
        const rightEl0 = eg.querySelector(`.editor-group[data-gidx="${idx + 1}"]`);
        const gL = S.groups[idx], gR = S.groups[idx + 1];
        if (!leftEl0 || !rightEl0 || !gL || !gR) return null;
        const startX = e.clientX;
        const wL0 = leftEl0.getBoundingClientRect().width;
        const wR0 = rightEl0.getBoundingClientRect().width;
        const totalPx = wL0 + wR0;
        const totalFlex = (typeof gL.flex === "number" ? gL.flex : 1) + (typeof gR.flex === "number" ? gR.flex : 1);
        return {
          onMove(ev) {
            if (totalPx < 240) return;
            const nextWL = Math.max(120, Math.min(totalPx - 120, wL0 + (ev.clientX - startX)));
            const rL = nextWL / totalPx;
            gL.flex = Number((totalFlex * rL).toFixed(4));
            gR.flex = Number((totalFlex * (1 - rL)).toFixed(4));
            const curLeft = document.querySelector(`#editor-groups-mount .editor-group[data-gidx="${idx}"]`);
            const curRight = document.querySelector(`#editor-groups-mount .editor-group[data-gidx="${idx + 1}"]`);
            if (curLeft) curLeft.style.flex = `${gL.flex} 1 0%`;
            if (curRight) curRight.style.flex = `${gR.flex} 1 0%`;
            scheduleSashWebviewAndTermSync();
          },
          onEnd() {
            if (window.LCodeEditor && window.LCodeEditor.onThemeChanged && S.theme) window.LCodeEditor.onThemeChanged(S.theme);
          }
        };
      });
      sash.ondblclick = () => {
        const leftEl = eg.querySelector(`.editor-group[data-gidx="${idx}"]`);
        const rightEl = eg.querySelector(`.editor-group[data-gidx="${idx + 1}"]`);
        const gL = S.groups[idx], gR = S.groups[idx + 1];
        if (!gL || !gR) return;
        const avg = ((typeof gL.flex === "number" ? gL.flex : 1) + (typeof gR.flex === "number" ? gR.flex : 1)) / 2;
        gL.flex = avg;
        gR.flex = avg;
        if (leftEl) leftEl.style.flex = `${avg} 1 0%`;
        if (rightEl) rightEl.style.flex = `${avg} 1 0%`;
      };
    });
  }

  function openCopilotAddContextPicker(rerenderFn) {
    rpc("fs.files").then(files => {
      const varItems = COPILOT_VARIABLES.map(v => ({ label: v.cmd, detail: v.desc, value: v.cmd }));
      const fileItems = (files || []).map(f => ({ label: f.split("/").pop(), detail: f, value: f }));
      const all = [...varItems, ...fileItems];
      S.quickInput = {
        mode: "cop_ctx",
        placeholder: "Select Files or Context Variables to Attach to Chat...",
        query: "",
        allItems: all,
        items: all.slice(0, 80),
        selectedIdx: 0,
        onAccept: (it) => {
          closeQuickInput();
          if (it && it.value && !S.copilot.attachments.includes(it.value)) {
            S.copilot.attachments.push(it.value);
            rerenderFn();
          }
        }
      };
      renderOverlays();
      focusQuickInput(0);
    }).catch(() => {});
  }

  function openCopilotHistoryPicker() {
    const items = (S.copilot.sessions || []).map(s => ({
      label: s.summary,
      detail: s.cwd ? `${s.agentName || "GitHub Copilot"} · ${s.cwd}` : (s.agentName || "GitHub Copilot"),
      kb: formatSessionShortTime(s.updatedAt),
      sessionId: s.id
    }));
    S.quickInput = {
      mode: "cop_hist",
      placeholder: "Select a Chat Session to Open...",
      query: "",
      allItems: items,
      items,
      selectedIdx: 0,
      onAccept: (it) => {
        closeQuickInput();
        if (it && it.sessionId) loadCopilotSessionById(it.sessionId);
      }
    };
    renderOverlays();
    focusQuickInput(0);
  }

  function bindCopilotCodeActions(container) {
    if (!container) return;
    container.querySelectorAll("[data-cop-copy]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const code = copCodeBlockStore[el.dataset.copCopy] || "";
        rpc("clipboard.set", { text: code }).catch(() => {});
        notify("Copied code block to clipboard");
      };
    });
    container.querySelectorAll("[data-cop-insert]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const code = copCodeBlockStore[el.dataset.copInsert] || "";
        const cur = activeTab();
        if (cur && cur.kind === "code" && S.buffers[cur.path]) {
          const buf = S.buffers[cur.path];
          const lines = buf.content.split("\n");
          const ln = Math.max(1, Math.min(lines.length + 1, (buf.cursor && buf.cursor.line) || 1));
          lines.splice(ln - 1, 0, code);
          buf.content = lines.join("\n");
          cur.dirty = buf.content !== buf.savedContent;
          renderCenterEditorsOnly();
          notify(`Inserted code at Ln ${ln} in ${cur.path}`);
        } else {
          rpc("clipboard.set", { text: code }).catch(() => {});
          notify("No active code editor — copied to clipboard");
        }
      };
    });
    container.querySelectorAll("[data-cop-apply]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const code = copCodeBlockStore[el.dataset.copApply] || "";
        const cur = activeTab();
        if (cur && cur.kind === "code" && S.buffers[cur.path]) {
          const buf = S.buffers[cur.path];
          buf.undoStack.push(buf.content);
          buf.content = code + (code.endsWith("\n") ? "" : "\n");
          cur.dirty = buf.content !== buf.savedContent;
          renderCenterEditorsOnly();
          notify(`Applied edit to ${cur.path}`);
        } else {
          notify("Open a file in the editor first to apply changes");
        }
      };
    });
    container.querySelectorAll("[data-cop-openref]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const p = el.dataset.copOpenref;
        if (p) openFile(p);
      };
    });
  }

  function bindChatInputs(container, rerenderFn) {
    if (!container) return;

    // 1:1 VS Code 1.143.1 Copilot Chat interactions
    container.querySelectorAll("[data-cop-action]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const act = el.dataset.copAction;
        if (act === "new") startNewCopilotSession();
        else if (act === "history") openCopilotHistoryPicker();
        else if (act === "toggle-sessions") {
          S.copilot.sessionsExpanded = !S.copilot.sessionsExpanded;
          rerenderFn();
        } else if (act === "add-context") openCopilotAddContextPicker(rerenderFn);
        else if (act === "send") submitCopilotPrompt();
        else if (act === "stop") {
          if (S.copilot.streamingId) {
            rpc("copilot.cancelStream", { streamId: S.copilot.streamingId }).catch(() => {});
            S.copilot.streamingId = "";
            rerenderFn();
          }
        } else if (act === "voice") {
          notify("Voice dictation ready — speak or type prompt");
        }
      };
    });

    container.querySelectorAll("[data-cop-session]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        loadCopilotSessionById(el.dataset.copSession);
      };
    });

    container.querySelectorAll("[data-cop-quick]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        submitCopilotPrompt(el.dataset.copQuick);
      };
    });

    container.querySelectorAll("[data-cop-detach-active]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        S.copilot.activeFileDetached = true;
        rerenderFn();
      };
    });

    container.querySelectorAll("[data-cop-rm-att]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        S.copilot.attachments = S.copilot.attachments.filter(x => x !== el.dataset.copRmAtt);
        rerenderFn();
      };
    });

    container.querySelectorAll("[data-cop-pop]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const target = el.dataset.copPop;
        S.copilot.popover = S.copilot.popover === target ? "" : target;
        rerenderFn();
        syncLiveWebviewBounds();
      };
    });

    container.querySelectorAll("[data-cop-pick-mode]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        S.aiUi.copMode = el.dataset.copPickMode;
        S.copilot.popover = "";
        rerenderFn();
        syncLiveWebviewBounds();
      };
    });

    container.querySelectorAll("[data-cop-pick-model]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        S.aiUi.copModel = el.dataset.copPickModel;
        S.copilot.popover = "";
        rerenderFn();
        syncLiveWebviewBounds();
      };
    });

    container.querySelectorAll("[data-cop-tog-tool]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const tid = el.dataset.copTogTool;
        S.copilot.enabledTools[tid] = !S.copilot.enabledTools[tid];
        rerenderFn();
      };
    });

    container.querySelectorAll("[data-cop-pick-sug]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const picked = el.dataset.copPickSug;
        S.copilot.draft = S.copilot.draft.replace(/(^|\s)([/@#][A-Za-z0-9_./-]*)$/, `$1${picked} `);
        S.copilot.popover = "";
        rerenderFn();
        syncLiveWebviewBounds();
        const nta = container.querySelector("[data-cop-textarea]");
        if (nta) { nta.focus(); nta.setSelectionRange(nta.value.length, nta.value.length); }
      };
    });

    container.querySelectorAll("[data-cop-textarea]").forEach(ta => {
      ta.oninput = () => {
        S.copilot.draft = ta.value;
        const sendBtn = container.querySelector('[data-cop-action="send"]');
        if (sendBtn) sendBtn.classList.toggle("ready", !!ta.value.trim());

        const beforeCursor = ta.value.slice(0, ta.selectionStart);
        const m = beforeCursor.match(/(?:^|\s)([/@#])([A-Za-z0-9_./-]*)$/);
        if (m) {
          const prevPop = S.copilot.popover;
          const prevFilter = S.copilot.suggestFilter;
          S.copilot.popover = "suggest";
          S.copilot.suggestKind = m[1];
          S.copilot.suggestFilter = m[1] + m[2];
          S.copilot.suggestIdx = 0;
          if (prevPop !== "suggest" || prevFilter !== S.copilot.suggestFilter) {
            const pos = ta.selectionStart;
            rerenderFn();
            const nta = container.querySelector("[data-cop-textarea]");
            if (nta) { nta.focus(); nta.setSelectionRange(pos, pos); }
          }
        } else if (S.copilot.popover === "suggest") {
          const pos = ta.selectionStart;
          S.copilot.popover = "";
          rerenderFn();
          const nta = container.querySelector("[data-cop-textarea]");
          if (nta) { nta.focus(); nta.setSelectionRange(pos, pos); }
        }
      };

      ta.onkeydown = (e) => {
        if (S.copilot.popover === "suggest") {
          const items = getCopilotSuggestItems();
          if (items.length > 0) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              S.copilot.suggestIdx = (S.copilot.suggestIdx + 1) % items.length;
              const pos = ta.selectionStart;
              rerenderFn();
              const nta = container.querySelector("[data-cop-textarea]");
              if (nta) { nta.focus(); nta.setSelectionRange(pos, pos); }
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              S.copilot.suggestIdx = (S.copilot.suggestIdx - 1 + items.length) % items.length;
              const pos = ta.selectionStart;
              rerenderFn();
              const nta = container.querySelector("[data-cop-textarea]");
              if (nta) { nta.focus(); nta.setSelectionRange(pos, pos); }
              return;
            }
            if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && S.copilot.draft.trim() === S.copilot.suggestFilter && items[S.copilot.suggestIdx].cmd !== S.copilot.draft.trim())) {
              e.preventDefault();
              const picked = items[Math.min(S.copilot.suggestIdx, items.length - 1)].cmd;
              S.copilot.draft = S.copilot.draft.replace(/(^|\s)([/@#][A-Za-z0-9_./-]*)$/, `$1${picked} `);
              S.copilot.popover = "";
              rerenderFn();
              const nta = container.querySelector("[data-cop-textarea]");
              if (nta) { nta.focus(); nta.setSelectionRange(nta.value.length, nta.value.length); }
              return;
            }
          }
        }
        if (e.key === "Escape" && S.copilot.popover) {
          e.preventDefault();
          S.copilot.popover = "";
          rerenderFn();
          const nta = container.querySelector("[data-cop-textarea]");
          if (nta) nta.focus();
          return;
        }
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          if (ta.value.trim()) submitCopilotPrompt(ta.value);
        }
      };
    });

    bindCopilotCodeActions(container);

    container.querySelectorAll("[data-clear-chat]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        delete S.chatHistories[el.dataset.clearChat];
        rerenderFn();
      };
    });
    container.querySelectorAll("[data-chat-input]").forEach(ta => {
      const key = ta.dataset.chatInput;
      const wrap = ta.closest("[data-chatkey]");
      const name = (wrap && wrap.dataset.chatname) || "Assistant";
      ta.onkeydown = (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          const val = ta.value;
          if (!val.trim()) return;
          handleAgentPrompt(key, name, val);
          rerenderFn();
        }
      };
    });
    container.querySelectorAll("[data-chat-send]").forEach(btn => {
      btn.onclick = () => {
        const key = btn.dataset.chatSend;
        const ta = container.querySelector(`[data-chat-input="${key}"]`);
        const wrap = btn.closest("[data-chatkey]");
        const name = (wrap && wrap.dataset.chatname) || "Assistant";
        if (ta && ta.value.trim()) {
          handleAgentPrompt(key, name, ta.value);
          rerenderFn();
        }
      };
    });
    container.querySelectorAll("[data-cmd='copilot.explainActive']").forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const wrap = btn.closest("[data-chatkey]");
        const key = (wrap && wrap.dataset.chatkey) || "copilot-chat";
        const name = (wrap && wrap.dataset.chatname) || "GitHub Copilot Chat";
        handleAgentPrompt(key, name, "/explain");
        rerenderFn();
      };
    });
    container.querySelectorAll("[data-quick-prompt]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const wrap = el.closest("[data-chatkey]");
        const key = (wrap && wrap.dataset.chatkey) || "copilot-chat";
        const name = (wrap && wrap.dataset.chatname) || "Assistant";
        handleAgentPrompt(key, name, el.dataset.quickPrompt);
        rerenderFn();
      };
    });
    container.querySelectorAll("[data-ai-select]").forEach(sel => {
      sel.onchange = () => {
        S.aiUi[sel.dataset.aiSelect] = sel.value;
        rerenderFn();
      };
    });
    container.querySelectorAll("[data-toggle-agymode]").forEach(btn => {
      btn.onclick = () => {
        S.aiUi.agyMode = S.aiUi.agyMode === "Planning" ? "Fast" : "Planning";
        rerenderFn();
      };
    });
    container.querySelectorAll("[data-toggle-claudeperm]").forEach(btn => {
      btn.onclick = () => {
        const modes = ["Auto-accept edits", "Plan mode", "Ask before edits"];
        S.aiUi.claudePerm = modes[(modes.indexOf(S.aiUi.claudePerm) + 1) % modes.length];
        rerenderFn();
      };
    });
    container.querySelectorAll("[data-ollama-tog]").forEach(btn => {
      btn.onclick = () => {
        const k = btn.dataset.ollamaTog;
        S.aiUi[k] = !S.aiUi[k];
        rerenderFn();
      };
    });
  }

  function bindStackedSidebarSashes(container) {
    if (!container) return;
    const children = Array.from(container.children);
    container.querySelectorAll(".sb-stack-sash").forEach(sash => {
      const idx = children.indexOf(sash);
      if (idx < 0) return;
      let prevPane = null, nextPane = null;
      if (idx > 0 && children[idx - 1].classList.contains("sb-resizable-pane")) {
        prevPane = children[idx - 1];
      }
      for (let i = idx + 1; i < children.length; i++) {
        if (children[i].classList.contains("sb-resizable-pane")) { nextPane = children[i]; break; }
      }
      if (!prevPane || !nextPane) {
        sash.style.display = "none";
        return;
      }
      sash.style.display = "";
      const keyA = prevPane.dataset.paneId;
      const keyB = nextPane.dataset.paneId;
      const defA = parseFloat(prevPane.dataset.defaultWeight || "1");
      const defB = parseFloat(nextPane.dataset.defaultWeight || "1");

      bindSashResize(sash, "h", (e) => {
        const startY = e.clientY;
        const hA0 = prevPane.getBoundingClientRect().height;
        const hB0 = nextPane.getBoundingClientRect().height;
        const totalPx = hA0 + hB0;
        const wA0 = typeof S.paneWeights[keyA] === "number" ? S.paneWeights[keyA] : defA;
        const wB0 = typeof S.paneWeights[keyB] === "number" ? S.paneWeights[keyB] : defB;
        const totalW = wA0 + wB0;
        return {
          onMove(ev) {
            if (totalPx < 96) return;
            const nextHA = Math.max(46, Math.min(totalPx - 46, hA0 + (ev.clientY - startY)));
            const rA = nextHA / totalPx;
            S.paneWeights[keyA] = Number((totalW * rA).toFixed(4));
            S.paneWeights[keyB] = Number((totalW * (1 - rA)).toFixed(4));
            const curA = container.querySelector(`[data-pane-id="${CSS.escape(keyA)}"]`) || prevPane;
            const curB = container.querySelector(`[data-pane-id="${CSS.escape(keyB)}"]`) || nextPane;
            if (curA) curA.style.flex = `${S.paneWeights[keyA]} 1 0%`;
            if (curB) curB.style.flex = `${S.paneWeights[keyB]} 1 0%`;
            scheduleSashWebviewAndTermSync();
          }
        };
      });
      sash.ondblclick = () => {
        S.paneWeights[keyA] = defA;
        S.paneWeights[keyB] = defB;
        prevPane.style.flex = `${defA} 1 0%`;
        nextPane.style.flex = `${defB} 1 0%`;
      };
    });
  }

  function bindTerminalPanelSashes() {
    const splitSash = document.getElementById("term-split-sash");
    const panesWrap = document.getElementById("terminal-panes-wrap");
    if (splitSash && panesWrap) {
      bindSashResize(splitSash, "v", () => ({
        onMove(ev) {
          const pw = document.getElementById("terminal-panes-wrap");
          if (!pw) return;
          const rect = pw.getBoundingClientRect();
          if (rect.width < 180) return;
          const r = Math.max(0.15, Math.min(0.85, (ev.clientX - rect.left) / rect.width));
          S.termSplitRatio = r;
          const lh = document.getElementById("terminal-host");
          const rh = document.getElementById("terminal-split-host");
          if (lh) lh.style.flex = `${r} 1 0%`;
          if (rh) rh.style.flex = `${1 - r} 1 0%`;
          scheduleSashWebviewAndTermSync();
        }
      }));
      splitSash.ondblclick = () => {
        S.termSplitRatio = 0.5;
        const lh = document.getElementById("terminal-host");
        const rh = document.getElementById("terminal-split-host");
        if (lh) lh.style.flex = "0.5 1 0%";
        if (rh) rh.style.flex = "0.5 1 0%";
        if (window.LCodeTerminal && window.LCodeTerminal.fit) window.LCodeTerminal.fit();
      };
    }

    const tabsSash = document.getElementById("term-tabs-sash");
    const tabsBar = document.getElementById("term-tabs-sidebar");
    if (tabsSash && tabsBar) {
      bindSashResize(tabsSash, "v", (e) => {
        const startX = e.clientX, startW = S.termTabsWidth;
        return {
          onMove(ev) {
            S.termTabsWidth = Math.max(96, Math.min(380, startW - (ev.clientX - startX)));
            const tb = document.getElementById("term-tabs-sidebar");
            if (tb) tb.style.width = S.termTabsWidth + "px";
            scheduleSashWebviewAndTermSync();
          }
        };
      });
      tabsSash.ondblclick = () => {
        S.termTabsWidth = 150;
        const tb = document.getElementById("term-tabs-sidebar");
        if (tb) tb.style.width = "150px";
        if (window.LCodeTerminal && window.LCodeTerminal.fit) window.LCodeTerminal.fit();
      };
    }
  }

  async function doGitCommit() {
    if (!S.gitCommitMsg.trim()) { notify("Enter a commit message first."); return; }
    if ((S.git.staged || []).length === 0) await rpc("git.stageAll");
    const res = await rpc("git.commit", { message: S.gitCommitMsg.trim() });
    if (res && res.ok) {
      S.gitCommitMsg = "";
      S.git = res.status;
      notify("Committed changes to " + S.git.branch);
      renderSidebar();
      renderStatusBar();
    } else {
      notify((res && (res.stderr || res.error)) || "Git commit failed", "error");
    }
  }

  function bindAuxBarEvents(auxBar) {
    if (!auxBar) return;
    bindChatInputs(auxBar, renderWorkbench);
    bindStackedSidebarSashes(auxBar);
    const swOut = document.getElementById("btn-aux-switch-outline");
    if (swOut) swOut.onclick = () => { S.auxMode = "outline"; renderWorkbench(); };
    const swChat = document.getElementById("btn-aux-switch-chat");
    if (swChat) swChat.onclick = () => { S.auxMode = "copilot"; renderWorkbench(); };
    auxBar.querySelectorAll("[data-aux-mode]").forEach(el => {
      el.onclick = () => { S.auxMode = el.dataset.auxMode; renderWorkbench(); };
    });
    auxBar.querySelectorAll("[data-reload-wv]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const vid = el.dataset.reloadWv;
        const eid = el.dataset.reloadExt;
        delete S.webviewGens[vid];
        S.webviewRequested[vid] = false;
        const rec = liveWebviews.get(vid);
        if (rec) rec.loadedGen = 0;
        requestExtensionWebviewResolve(eid, vid, true);
      };
    });
    auxBar.querySelectorAll("[data-open-extdetail]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const found = S.extensions.find(x => x.id === el.dataset.openExtdetail);
        if (found) openExtensionDetailTab(found);
      };
    });
  }

  function bindActivityBarEvents() {
    const actBar = document.getElementById("wb-activitybar");
    if (actBar) {
      actBar.oncontextmenu = (e) => {
        e.preventDefault();
        const builtins = [
          { key: "explorer", label: "Explorer", def: true },
          { key: "search", label: "Search", def: true },
          { key: "scm", label: "Source Control", def: true },
          { key: "debug", label: "Run and Debug", def: true },
          { key: "extensions", label: "Extensions", def: true },
          { key: "copilot-chat", label: "GitHub Copilot Chat", def: true }
        ];
        const items = builtins.map(b => ({
          label: `${isActivityShown(b.key, b.def) ? "✓ " : "   "}${b.label}`,
          action: () => { S.activityOverrides[b.key] = !isActivityShown(b.key, b.def); renderWorkbench(); }
        }));
        if ((S.activityContainers || []).length) {
          items.push({ separator: true });
          for (const vc of S.activityContainers) {
            const k = "extvc:" + vc.id;
            const shown = isActivityShown(k, vc.showByDefault !== false);
            items.push({
              label: `${shown ? "✓ " : "   "}${vc.title}`,
              action: () => { S.activityOverrides[k] = !shown; renderWorkbench(); }
            });
          }
        }
        S.ctxMenu = { x: e.clientX, y: Math.min(e.clientY, window.innerHeight - 320), items };
        renderOverlays();
      };
    }

    document.querySelectorAll("#wb-activitybar [data-cmd]").forEach(el => {
      el.onclick = (e) => { e.stopPropagation(); execCommand(el.dataset.cmd); };
    });

    document.querySelectorAll("#wb-activitybar [data-act]").forEach(el => {
      el.onclick = () => {
        const act = el.dataset.act;
        if (S.activeActivity === act && S.sidebarVisible) {
          S.sidebarVisible = false;
        } else {
          S.activeActivity = act;
          S.sidebarVisible = true;
          if (act === "extensions") ensurePopularMarketplace();
        }
        renderWorkbench();
      };
    });

    const accountsBtn = document.getElementById("btn-accounts-menu");
    if (accountsBtn) {
      accountsBtn.onclick = (e) => {
        e.stopPropagation();
        ensureCopilotSessionsLoaded(false);
        const r = accountsBtn.getBoundingClientRect();
        const rawAcc = S.copilot && S.copilot.account;
        const ghUser = typeof rawAcc === "string" ? rawAcc : (rawAcc && (rawAcc.login || rawAcc.user || rawAcc.name) ? (rawAcc.login || rawAcc.user || rawAcc.name) : "");
        const hasAgy = (S.extensions || []).some(ex => /antigravity/i.test(ex.id));
        const hasClaude = (S.extensions || []).some(ex => /claude-code/i.test(ex.id));
        const accountItems = [];
        if (ghUser) {
          accountItems.push({
            label: `${ghUser} (GitHub)`,
            submenu: [
              { label: "Open Copilot Chat", accel: "⌃⌘I", action: () => execCommand("github.copilot.toggleChat") },
              { label: "Manage Trusted Extensions...", action: () => execCommand("workbench.view.extensions") },
              { separator: true },
              { label: "Sign Out", action: () => { S.copilot.account = ""; notify("Signed out of GitHub session in Lube Code."); } }
            ]
          });
        } else {
          accountItems.push({
            label: "Sign in with GitHub to use GitHub Copilot...",
            action: () => { S.copilot.loaded = false; ensureCopilotSessionsLoaded(true); execCommand("github.copilot.toggleChat"); }
          });
        }
        if (hasAgy) {
          accountItems.push({
            label: "Google Antigravity",
            submenu: [
              { label: "Open Antigravity", action: () => execCommand("antigravity.panel.focus") },
              { label: "Manage Extension", action: () => { const ex = S.extensions.find(x => /antigravity/i.test(x.id)); if (ex) openExtensionDetailTab(ex); } }
            ]
          });
        }
        if (hasClaude) {
          accountItems.push({
            label: "Anthropic (Claude Code)",
            submenu: [
              { label: "Open Claude Code", action: () => {
                const vc = (S.secondaryContainers || []).find(c => /claude/i.test(c.id)) || (S.activityContainers || []).find(c => /claude/i.test(c.id));
                if (vc) {
                  if ((S.secondaryContainers || []).some(c => c.id === vc.id)) { S.auxMode = "secvc:" + vc.id; S.auxVisible = true; }
                  else { S.activeActivity = "extvc:" + vc.id; S.sidebarVisible = true; }
                  renderWorkbench();
                }
              }},
              { label: "Manage Extension", action: () => { const ex = S.extensions.find(x => /claude-code/i.test(x.id)); if (ex) openExtensionDetailTab(ex); } }
            ]
          });
        }
        accountItems.push(
          { separator: true },
          { label: "Backup and Sync Settings...", action: () => { S.settingsCategory = "application"; execCommand("workbench.action.openSettings"); } },
          { label: "Turn on Cloud Changes...", action: () => execCommand("workbench.view.scm") },
          { separator: true },
          { label: "Manage Trusted Extensions...", action: () => execCommand("workbench.view.extensions") },
          { label: "Manage Trusted Domains...", action: () => { S.settingsCategory = "security"; execCommand("workbench.action.openSettings"); } }
        );
        toggleAnchorMenu("btn-accounts-menu", Math.round(r.right + 4), Math.max(8, Math.round(r.bottom - 210)), accountItems);
      };
    }

    const gear = document.getElementById("btn-gear-menu");
    if (gear) {
      gear.onclick = (e) => {
        e.stopPropagation();
        const r = gear.getBoundingClientRect();
        const openFileIconThemePicker = () => {
          const curIcon = S.settings["workbench.iconTheme"] || "vs-seti";
          const opts = [
            { id: "vs-seti", label: "Seti (Lube Code)", detail: "vs-seti" },
            { id: "minimal", label: "Minimal", detail: "vs-minimal" },
            { id: "none", label: "None", detail: "Disable file icons" }
          ];
          const items = opts.map(o => ({ label: o.label, detail: o.detail, kb: o.id === curIcon ? "current" : "", id: o.id }));
          S.quickInput = {
            mode: "icon_themes",
            placeholder: "Select File Icon Theme",
            query: "",
            allItems: items,
            items,
            selectedIdx: Math.max(0, items.findIndex(x => x.id === curIcon)),
            onAccept: (it) => { closeQuickInput(); if (it) updateSetting("workbench.iconTheme", it.id); }
          };
          renderOverlays();
          focusQuickInput(0);
        };
        const openProductIconThemePicker = () => {
          const items = [{ label: "Default", detail: "Default Codicons SVG Product Icons", kb: "current" }];
          S.quickInput = {
            mode: "product_icons",
            placeholder: "Select Product Icon Theme",
            query: "",
            allItems: items,
            items,
            selectedIdx: 0,
            onAccept: () => closeQuickInput()
          };
          renderOverlays();
          focusQuickInput(0);
        };
        const gearItems = [
          { label: "Command Palette...", accel: "⇧⌘P", action: () => openCommandPalette(">") },
          { separator: true },
          {
            label: "Profiles",
            submenu: [
              { label: "Default", checked: true, action: () => notify("Active Profile: Default") },
              { separator: true },
              { label: "New Profile...", action: () => { S.settingsCategory = "workbench"; execCommand("workbench.action.openSettings"); } },
              { label: "Delete Profile...", enabled: false },
              { separator: true },
              { label: "Export Profile...", action: () => execCommand("workbench.action.openSettingsJson") },
              { label: "Import Profile...", action: () => execCommand("workbench.action.openSettingsJson") }
            ]
          },
          { label: "Settings", accel: "⌘,", action: () => execCommand("workbench.action.openSettings") },
          { label: "Extensions", accel: "⇧⌘X", action: () => execCommand("workbench.view.extensions") },
          { label: "Keyboard Shortcuts", accel: "⌘K ⌘S", action: () => execCommand("workbench.action.openGlobalKeybindings") },
          { label: "Snippets", action: () => openCommandPalette(">Snippets") },
          {
            label: "Tasks",
            submenu: [
              { label: "Run Task...", action: () => execCommand("workbench.action.tasks.build") },
              { label: "Run Build Task...", accel: "⇧⌘B", action: () => execCommand("workbench.action.tasks.build") },
              { separator: true },
              { label: "Configure Tasks...", action: () => execCommand("workbench.action.openSettingsJson") },
              { label: "Configure Default Build Task...", action: () => execCommand("workbench.action.openSettingsJson") }
            ]
          },
          { separator: true },
          {
            label: "Themes",
            submenu: [
              { label: "Color Theme", accel: "⌘K ⌘T", action: () => openThemePicker() },
              { label: "File Icon Theme", action: () => openFileIconThemePicker() },
              { label: "Product Icon Theme", action: () => openProductIconThemePicker() }
            ]
          },
          { separator: true },
          { label: "Backup and Sync Settings...", action: () => { S.settingsCategory = "application"; execCommand("workbench.action.openSettings"); } },
          { separator: true },
          { label: "Check for Updates...", action: () => notify(`There are currently no updates available (Lube Code v${S.version}).`) }
        ];
        toggleAnchorMenu("btn-gear-menu", Math.round(r.right + 4), Math.max(8, Math.round(r.bottom - 375)), gearItems);
      };
    }
  }

  function bindWorkbenchEvents() {
    bindSidebarEvents();
    bindEditorGroupEvents();

    const cc = document.getElementById("cc-trigger");
    if (cc) cc.onclick = () => openQuickOpenFile();

    const lubeLogoBtn = document.getElementById("menubar-lube-logo");
    if (lubeLogoBtn) {
      lubeLogoBtn.onclick = (e) => {
        e.stopPropagation();
        S.ctxMenu = null;
        if (window.LCodeEditor && window.LCodeEditor.dismissPopups) window.LCodeEditor.dismissPopups(null);
        S.openMenuIdx = S.openMenuIdx === 0 ? -1 : 0;
        renderWorkbench();
      };
    }

    const ccChatToggle = document.getElementById("cc-chat-toggle");
    if (ccChatToggle) {
      ccChatToggle.onclick = (e) => {
        e.stopPropagation();
        execCommand("github.copilot.toggleChat");
      };
    }

    const ccChatMenu = document.getElementById("cc-chat-menu");
    if (ccChatMenu) {
      ccChatMenu.onclick = (e) => {
        e.stopPropagation();
        const r = ccChatMenu.getBoundingClientRect();
        toggleAnchorMenu("cc-chat-menu", Math.max(8, Math.round(r.right - 224)), Math.round(r.bottom + 4), [
          { label: "Open Chat", accel: "⌃⌘I", action: () => { S.auxMode = "copilot"; S.auxVisible = true; renderWorkbench(); } },
          { label: "New Chat", accel: "⌘N", action: () => { S.auxMode = "copilot"; S.auxVisible = true; startNewCopilotSession(); renderWorkbench(); } },
          { label: "Show Chats...", action: () => { S.auxMode = "copilot"; S.auxVisible = true; renderWorkbench(); openCopilotHistoryPicker(); } },
          { label: "Open in Agents", accel: "⇧⌘A", action: () => execCommand("workbench.action.openAgentsWindow") },
          { separator: true },
          { label: "Open Chat in Primary Side Bar", action: () => { S.activeActivity = "copilot-chat"; S.sidebarVisible = true; renderWorkbench(); } },
          { label: "Configure Tools...", action: () => { S.auxMode = "copilot"; S.auxVisible = true; S.copilot.popover = "tools"; renderWorkbench(); } }
        ]);
      };
    }

    const ccAgentHub = document.getElementById("cc-agent-hub");
    if (ccAgentHub) {
      ccAgentHub.onmouseenter = () => { setTimeout(syncNativeTitlebarHitRegions, 190); };
      ccAgentHub.onmouseleave = () => { setTimeout(syncNativeTitlebarHitRegions, 190); };
      ccAgentHub.onclick = (e) => {
        e.stopPropagation();
        execCommand(S.agentsWindowMode ? "workbench.action.focusEditorWindow" : "workbench.action.openAgentsWindow");
      };
      ccAgentHub.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const r = ccAgentHub.getBoundingClientRect();
        const providers = getCodingAgentProviders();
        const items = [
          {
            label: S.agentsWindowMode ? "Open in Editor Window" : "Open Workspace in Agents Window",
            accel: S.agentsWindowMode ? "" : "⇧⌘A",
            action: () => execCommand(S.agentsWindowMode ? "workbench.action.focusEditorWindow" : "workbench.action.openAgentsWindow")
          },
          {
            label: `${S.agentsWindowMode ? "✓ " : "   "}Agents Workspace Mode`,
            action: () => { S.agentsWindowMode = !S.agentsWindowMode; renderWorkbench(); }
          },
          { separator: true },
          ...providers.map(pr => ({
            label: pr.label,
            accel: pr.id === "copilot" ? "⌃⌘I" : "",
            action: () => {
              if (S.agentsWindowMode) {
                S.activeAgentProvider = pr.id;
                renderWorkbench();
              } else if (pr.id === "copilot") {
                S.auxMode = "copilot";
                S.auxVisible = true;
                renderWorkbench();
              } else if (pr.id === "antigravity") {
                execCommand("antigravity.panel.focus");
              } else if (pr.vc) {
                const isSec = (S.secondaryContainers || []).some(s => s.id === pr.vc.id);
                if (isSec) { S.auxMode = "secvc:" + pr.vc.id; S.auxVisible = true; }
                else { S.activeActivity = "extvc:" + pr.vc.id; S.sidebarVisible = true; }
                renderWorkbench();
              } else {
                S.activeAgentProvider = pr.id;
                S.agentsWindowMode = true;
                renderWorkbench();
              }
            }
          }))
        ];
        S.ctxMenu = { x: Math.max(8, Math.round(r.left - 60)), y: Math.round(r.bottom + 4), items };
        renderOverlays();
      };
    }

    const custLayoutBtn = document.getElementById("btn-customize-layout");
    if (custLayoutBtn) {
      custLayoutBtn.onclick = (e) => {
        e.stopPropagation();
        const r = custLayoutBtn.getBoundingClientRect();
        toggleAnchorMenu("btn-customize-layout", Math.max(8, Math.round(r.right - 235)), Math.round(r.bottom + 4), [
          { label: "Primary Side Bar", checked: !!S.sidebarVisible, accel: "⌘B", action: () => execCommand("workbench.action.toggleSidebarVisibility") },
          { label: "Secondary Side Bar", checked: !!S.auxVisible, accel: "⌥⌘B", action: () => execCommand("workbench.action.toggleAuxiliaryBar") },
          { label: "Panel", checked: !!S.panelVisible, accel: "⌘J", action: () => execCommand("workbench.action.togglePanel") },
          { label: "Activity Bar", checked: !!S.activityBarVisible, action: () => { S.activityBarVisible = !S.activityBarVisible; renderWorkbench(); } },
          { label: "Status Bar", checked: !!S.statusBarVisible, action: () => { S.statusBarVisible = !S.statusBarVisible; renderWorkbench(); } },
          { separator: true },
          { label: "Split Editor Right", accel: "⌘\\", action: () => execCommand("workbench.action.splitEditor") },
          { label: "Zen Mode", checked: !!S.zenMode, accel: "⌘K Z", action: () => execCommand("workbench.action.toggleZenMode") }
        ]);
      };
    }

    const titleBarEl = document.getElementById("wb-titlebar");
    if (titleBarEl) {
      titleBarEl.onmousedown = (e) => {
        if (!IS_NATIVE_MAC_WINDOW || e.button !== 0 || tbRegionsSynced) return;
        if (e.target.closest(".cc-nav-btn, .cc-search, .cc-agent-hub-btn, .tb-btn, .menubar, .menu-dropdown, .ctx-menu, button, input, a")) return;
        e.preventDefault();
        try {
          if (e.detail === 2) window.webkit.messageHandlers.lcode.postMessage("__lcode_zoom");
          else if (e.detail === 1) window.webkit.messageHandlers.lcode.postMessage("__lcode_drag");
        } catch (_) {}
      };
      titleBarEl.oncontextmenu = (e) => {
        if (e.target.closest(".menu-dropdown")) return;
        e.preventDefault();
        S.ctxMenu = {
          x: e.clientX,
          y: e.clientY,
          items: [
            { label: "Command Center", checked: S.commandCenterVisible !== false, action: () => { S.commandCenterVisible = S.commandCenterVisible === false; renderWorkbench(); } },
            { label: "Navigation Controls", checked: S.navControlsVisible !== false, action: () => { S.navControlsVisible = S.navControlsVisible === false; renderWorkbench(); } },
            { label: "Layout Controls", checked: S.layoutControlsVisible !== false, action: () => { S.layoutControlsVisible = S.layoutControlsVisible === false; renderWorkbench(); } }
          ]
        };
        renderOverlays();
      };
    }

    const scmMore = document.getElementById("btn-scm-more");
    if (scmMore) {
      scmMore.onclick = (e) => {
        e.stopPropagation();
        const r = scmMore.getBoundingClientRect();
        toggleAnchorMenu("btn-scm-more", Math.round(r.left), Math.round(r.bottom + 4), [
          { label: "Refresh", action: () => refreshExplorerAndGit() },
          { label: "Stage All Changes", action: async () => { S.git = await rpc("git.stageAll"); renderSidebar(); } },
          { label: "Unstage All Changes", action: async () => { S.git = await rpc("git.unstageAll"); renderSidebar(); } },
          { separator: true },
          { label: "Commit", action: () => doGitCommit() }
        ]);
      };
    }

    const dbgMore = document.getElementById("btn-debug-more");
    if (dbgMore) {
      dbgMore.onclick = (e) => {
        e.stopPropagation();
        const r = dbgMore.getBoundingClientRect();
        toggleAnchorMenu("btn-debug-more", Math.round(r.left), Math.round(r.bottom + 4), [
          { label: "Start Debugging", accel: "F5", action: () => execCommand("workbench.action.debug.start") },
          { label: "Stop Debugging", action: () => execCommand("workbench.action.debug.stop") },
          { separator: true },
          { label: `${S.dbgVarsOpen ? "✓ " : "   "}Variables`, action: () => { S.dbgVarsOpen = !S.dbgVarsOpen; renderSidebar(); } },
          { label: `${S.dbgStackOpen ? "✓ " : "   "}Call Stack`, action: () => { S.dbgStackOpen = !S.dbgStackOpen; renderSidebar(); } },
          { label: `${S.dbgBpsOpen ? "✓ " : "   "}Breakpoints`, action: () => { S.dbgBpsOpen = !S.dbgBpsOpen; renderSidebar(); } }
        ]);
      };
    }

    const extMore = document.getElementById("btn-ext-more");
    if (extMore) {
      extMore.onclick = (e) => {
        e.stopPropagation();
        const r = extMore.getBoundingClientRect();
        toggleAnchorMenu("btn-ext-more", Math.round(r.left), Math.round(r.bottom + 4), [
          { label: "Refresh Extensions", action: () => document.getElementById("btn-refresh-exts")?.click() },
          { label: "Install from VSIX...", action: () => execCommand("workbench.extensions.action.installVSIX") },
          { separator: true },
          { label: `${S.extInstalledOpen ? "✓ " : "   "}Installed`, action: () => { S.extInstalledOpen = !S.extInstalledOpen; renderSidebar(); } },
          { label: `${S.extMarketOpen ? "✓ " : "   "}Marketplace`, action: () => { S.extMarketOpen = !S.extMarketOpen; renderSidebar(); } }
        ]);
      };
    }

    const panelMore = document.getElementById("btn-panel-more");
    if (panelMore) {
      panelMore.onclick = (e) => {
        e.stopPropagation();
        const r = panelMore.getBoundingClientRect();
        toggleAnchorMenu("btn-panel-more", Math.max(8, Math.round(r.right - 200)), Math.max(8, Math.round(r.top - 170)), [
          { label: "New Terminal", accel: "⌃⇧`", action: () => execCommand("workbench.action.terminal.new") },
          { label: "Split Terminal", action: () => execCommand("workbench.action.terminal.split") },
          { label: "Clear Output", action: () => { S.outputLogs = []; renderPanelBody(); } },
          { separator: true },
          { label: S.panelMaximized ? "Restore Panel Size" : "Maximize Panel Size", action: () => { S.panelMaximized = !S.panelMaximized; renderWorkbench(); } },
          { label: "Hide Panel", accel: "⌘J", action: () => execCommand("workbench.action.togglePanel") }
        ]);
      };
    }

    const copBtn = document.getElementById("btn-copilot-chat");
    if (copBtn) copBtn.onclick = () => execCommand("github.copilot.toggleChat");

    const auxBar = document.getElementById("wb-auxbar");
    if (auxBar) bindAuxBarEvents(auxBar);

    document.querySelectorAll("#wb-statusbar [data-extsb-cmd]").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        rpc("command.exec", { command: el.dataset.extsbCmd, argToken: el.dataset.extsbArg || "" }).catch(() => {});
      };
    });

    document.querySelectorAll(".menu-top").forEach(el => {
      const idx = Number(el.dataset.midx);
      const refreshWinListIfNeeded = (mIdx) => {
        if (mIdx >= 0 && S.menus && S.menus[mIdx] && S.menus[mIdx].title === "Window") {
          rpc("window.list").then(ws => {
            if (Array.isArray(ws)) {
              S.openWindows = ws;
              if (S.openMenuIdx === mIdx) renderOverlays();
            }
          }).catch(() => {});
        }
      };
      el.onclick = (e) => {
        if (e.target.closest(".menu-dropdown")) return;
        e.stopPropagation();
        S.ctxMenu = null;
        if (window.LCodeEditor && window.LCodeEditor.dismissPopups) window.LCodeEditor.dismissPopups(null);
        S.openMenuIdx = S.openMenuIdx === idx ? -1 : idx;
        renderWorkbench();
        refreshWinListIfNeeded(S.openMenuIdx);
      };
      el.onmouseenter = () => {
        if (S.openMenuIdx >= 0 && S.openMenuIdx !== idx) {
          S.openMenuIdx = idx;
          renderWorkbench();
          refreshWinListIfNeeded(idx);
        }
      };
    });

    document.querySelectorAll(".wb-titlebar [data-cmd], .wb-panel [data-cmd], .wb-statusbar [data-cmd], .wb-auxbar [data-cmd]").forEach(el => {
      el.onclick = (e) => { e.stopPropagation(); execCommand(el.dataset.cmd); };
    });

    bindActivityBarEvents();

    document.querySelectorAll("[data-ptab]").forEach(el => {
      el.onclick = async () => {
        S.activePanelTab = el.dataset.ptab;
        if (S.activePanelTab === "terminal") await ensureTerminal();
        renderWorkbench();
      };
    });

    const pMax = document.getElementById("btn-panel-max");
    if (pMax) pMax.onclick = () => { S.panelMaximized = !S.panelMaximized; renderWorkbench(); };

    const sbSash = document.getElementById("sidebar-sash");
    if (sbSash) {
      bindSashResize(sbSash, "v", (e) => {
        const startX = e.clientX;
        const startW = S.sidebarWidth;
        return {
          onMove(ev) {
            const rawW = startW + (ev.clientX - startX);
            if (rawW < 80) {
              if (S.sidebarVisible) {
                S.sidebarVisible = false;
                renderWorkbench();
              }
              return;
            }
            const maxSbW = Math.max(320, window.innerWidth - (S.activityBarVisible ? 48 : 0) - (S.auxVisible ? S.auxWidth : 0) - 80);
            const nextW = Math.max(150, Math.min(maxSbW, rawW));
            if (!S.sidebarVisible) {
              if (rawW < 115) return;
              S.sidebarVisible = true;
              S.sidebarWidth = nextW;
              renderWorkbench();
              const ns = document.getElementById("sidebar-sash");
              if (ns) ns.classList.add("dragging");
              return;
            }
            S.sidebarWidth = nextW;
            const sb = document.getElementById("wb-sidebar");
            if (sb) sb.style.width = S.sidebarWidth + "px";
            scheduleSashWebviewAndTermSync();
          }
        };
      });
      sbSash.ondblclick = () => {
        S.sidebarWidth = 260;
        const sb = document.getElementById("wb-sidebar");
        if (sb) sb.style.width = "260px";
        syncLiveWebviewBounds();
      };
    }

    const auxSash = document.getElementById("aux-sash");
    if (auxSash) {
      bindSashResize(auxSash, "v", (e) => {
        const startX = e.clientX;
        const startW = S.auxWidth;
        return {
          onMove(ev) {
            const rawAuxW = startW - (ev.clientX - startX);
            if (rawAuxW < 80) {
              if (S.auxVisible) {
                S.auxVisible = false;
                renderWorkbench();
              }
              return;
            }
            const maxAuxW = Math.max(320, window.innerWidth - (S.activityBarVisible ? 48 : 0) - (S.sidebarVisible ? S.sidebarWidth : 0) - 80);
            const nextW = Math.max(180, Math.min(maxAuxW, rawAuxW));
            if (!S.auxVisible) {
              if (rawAuxW < 120) return;
              S.auxVisible = true;
              S.auxWidth = nextW;
              renderWorkbench();
              const ns = document.getElementById("aux-sash");
              if (ns) ns.classList.add("dragging");
              return;
            }
            S.auxWidth = nextW;
            const ab = document.getElementById("wb-auxbar");
            if (ab) ab.style.width = S.auxWidth + "px";
            scheduleSashWebviewAndTermSync();
          }
        };
      });
      auxSash.ondblclick = () => {
        S.auxWidth = 310;
        const ab = document.getElementById("wb-auxbar");
        if (ab) ab.style.width = "310px";
        syncLiveWebviewBounds();
      };
    }

    const pSash = document.getElementById("panel-sash");
    if (pSash) {
      bindSashResize(pSash, "h", (e) => {
        const startY = e.clientY;
        const startH = S.panelHeight;
        return {
          onMove(ev) {
            S.panelMaximized = false;
            const rawH = startH - (ev.clientY - startY);
            if (rawH < 55) {
              if (S.panelVisible) {
                S.panelVisible = false;
                renderWorkbench();
              }
              return;
            }
            const nextH = Math.max(95, Math.min(window.innerHeight - 120, rawH));
            if (!S.panelVisible) {
              if (rawH < 95) return;
              S.panelVisible = true;
              S.panelHeight = nextH;
              renderWorkbench();
              const ns = document.getElementById("panel-sash");
              if (ns) ns.classList.add("dragging");
              return;
            }
            S.panelHeight = nextH;
            const p = document.querySelector(".wb-panel");
            if (p) p.style.height = S.panelHeight + "px";
            scheduleSashWebviewAndTermSync();
          }
        };
      });
      pSash.ondblclick = () => {
        S.panelHeight = 228;
        const p = document.querySelector(".wb-panel");
        if (p) p.style.height = "228px";
        if (window.LCodeTerminal && window.LCodeTerminal.fit) window.LCodeTerminal.fit();
      };
    }
  }

  function dismissTransientMenus(targetEl) {
    let changedOverlay = false;
    let changedWorkbench = false;
    if (S.openMenuIdx >= 0 && (!targetEl || !targetEl.closest(".menu-dropdown, .menu-top, #menubar-lube-logo"))) {
      S.openMenuIdx = -1;
      document.querySelectorAll(".menu-top.open").forEach(el => el.classList.remove("open"));
      changedOverlay = true;
    }
    if (S.ctxMenu && (!targetEl || !targetEl.closest(".ctx-menu"))) {
      if (targetEl && S.ctxMenu.anchor) {
        const anc = S.ctxMenu.anchorEl || document.getElementById(S.ctxMenu.anchor);
        if (anc && anc.isConnected && anc.contains(targetEl)) setDismissedAnchor(S.ctxMenu.anchor);
      }
      S.ctxMenu = null;
      changedOverlay = true;
    }
    if (S.copilot && S.copilot.popover && (!targetEl || !targetEl.closest(".cop-floating-popover, [data-cop-pop]"))) {
      S.copilot.popover = "";
      changedWorkbench = true;
    }
    const changedEditor = !!(window.LCodeEditor && window.LCodeEditor.dismissPopups && window.LCodeEditor.dismissPopups(targetEl));
    if (changedWorkbench) renderWorkbench();
    else if (changedOverlay) renderOverlays();
    return changedWorkbench || changedOverlay || changedEditor;
  }

  function handleGlobalOutsidePointer(e) {
    const now = Date.now();
    if (e.type === "pointerdown") {
      lastPointerDismissTs = now;
    } else if (now - lastPointerDismissTs <= 80) {
      return;
    }
    setDismissedAnchor("");
    const t = e.target instanceof Element ? e.target : null;
    dismissTransientMenus(t);
  }
  window.addEventListener("pointerdown", handleGlobalOutsidePointer, true);
  window.addEventListener("mousedown", handleGlobalOutsidePointer, true);

  window.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented) return;
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const inTextField = (t.tagName === "INPUT" && /^(text|search|url|tel|password|email|number)$/i.test(t.type || "text")) ||
      (t.tagName === "TEXTAREA" && !t.classList.contains("lce-hidden-input") && !t.classList.contains("lct-input"));
    const inTerminal = !!t.closest(".lct-wrap");
    const inDiff = !!t.closest(".diff-container");
    const domSel = (window.getSelection && window.getSelection().toString()) || "";
    const inSelectable = inDiff || !!t.closest(".lce-hover-card, .lce-ic-resp, .wb-panel");
    if (!inTextField && !inTerminal && !inSelectable && !domSel) return;

    e.preventDefault();
    const icon13 = (svg) => svg ? svg.replace(/width="\d+" height="\d+"/, 'width="13" height="13"') : "";
    const items = [];
    if (inTextField && !t.readOnly && !t.disabled) {
      items.push(
        { label: "Undo", accel: "⌘Z", icon: icon13(I.undo), action: () => { t.focus(); execCommand("undo"); } },
        { label: "Redo", accel: "⇧⌘Z", icon: icon13(I.redo), action: () => { t.focus(); execCommand("redo"); } },
        { separator: true },
        { label: "Cut", accel: "⌘X", icon: icon13(I.cut), action: () => { t.focus(); execCommand("editor.action.clipboardCutAction"); } },
        { label: "Copy", accel: "⌘C", icon: icon13(I.copyCode), action: () => { t.focus(); execCommand("editor.action.clipboardCopyAction"); } },
        { label: "Paste", accel: "⌘V", icon: icon13(I.paste), action: () => { t.focus(); execCommand("editor.action.clipboardPasteAction"); } },
        { separator: true },
        { label: "Select All", accel: "⌘A", icon: icon13(I.selectAll), action: () => { t.focus(); execCommand("editor.action.selectAll"); } }
      );
    } else if (inTerminal) {
      items.push(
        { label: "Copy", accel: "⌘C", icon: icon13(I.copyCode), enabled: !!domSel, action: () => { if (domSel) writeClipboardText(domSel); } },
        { label: "Paste", accel: "⌘V", icon: icon13(I.paste), action: async () => { const txt = await readClipboardText(); if (txt && window.LCodeTerminal && window.LCodeTerminal.pasteText) window.LCodeTerminal.pasteText(txt); } },
        { label: "Select All", accel: "⌘A", icon: icon13(I.selectAll), action: () => execCommand("editor.action.selectAll") },
        { separator: true },
        { label: "Clear", icon: icon13(I.trash), action: () => execCommand("workbench.action.terminal.clear") }
      );
    } else {
      items.push(
        { label: "Copy", accel: "⌘C", icon: icon13(I.copyCode), enabled: !!domSel, action: () => { if (domSel) writeClipboardText(domSel); } },
        { label: "Select All", accel: "⌘A", icon: icon13(I.selectAll), action: () => {
          const scope = t.closest("#diff-left, #diff-right, .lce-hover-card, .lce-ic-resp, .diff-container, .wb-panel");
          if (scope && window.getSelection) {
            const r = document.createRange();
            r.selectNodeContents(scope);
            const s = window.getSelection();
            s.removeAllRanges();
            s.addRange(r);
          } else {
            execCommand("editor.action.selectAll");
          }
        } }
      );
    }
    S.ctxMenu = { x: e.clientX, y: e.clientY, items };
    renderOverlays();
  });

  window.addEventListener("blur", () => {
    setDismissedAnchor("");
    dismissTransientMenus(null);
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (S.modalDialog) {
        e.preventDefault();
        e.stopPropagation();
        const md = S.modalDialog;
        S.modalDialog = null;
        renderOverlays();
        if (md.onResolve) md.onResolve(null);
        if (md.reqId) rpc("ext.uiResponse", { reqId: md.reqId, value: null }).catch(() => {});
        return;
      }
      if (S.openMenuIdx >= 0 || S.ctxMenu || (S.copilot && S.copilot.popover)) {
        e.preventDefault();
        e.stopPropagation();
        dismissTransientMenus(null);
        return;
      }
      if (S.settingsModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        S.settingsModalOpen = false;
        renderOverlays();
        return;
      }
    }
  }, true);

  let chordPending = "";
  window.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const t = e.target instanceof Element ? e.target : null;
    const inTerminal = !!(t && t.closest && t.closest(".lct-wrap"));
    const inFormInput = !!(t && (
      t.tagName === "INPUT" ||
      (t.tagName === "TEXTAREA" && !t.classList.contains("lce-hidden-input") && !t.classList.contains("lct-input")) ||
      t.tagName === "SELECT" ||
      t.isContentEditable
    ));
    const inEditorInput = !!(t && t.classList && t.classList.contains("lce-hidden-input"));
    const meta = IS_MAC_OS ? (e.metaKey && !e.ctrlKey) : (e.metaKey || e.ctrlKey);
    const key = (e.key || "").toLowerCase();

    if (S.modalDialog && !meta && e.key !== "F1") return;
    if (inTerminal && e.ctrlKey && !e.metaKey && key !== "`" && !(e.shiftKey && key === "g")) return;

    if (chordPending === "k") {
      chordPending = "";
      if (key === "t") { e.preventDefault(); e.stopPropagation(); openThemePicker(); return; }
      if (key === "s" || key === "r") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.openGlobalKeybindings"); return; }
      if (key === "z") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.toggleZenMode"); return; }
      if (key === "w") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.closeAllEditors"); return; }
      if (key === "f") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.closeFolder"); return; }
      if (key === "u") {
        e.preventDefault(); e.stopPropagation();
        const gIdx = S.activeGroupIdx || 0;
        const grp = S.groups[gIdx];
        if (grp) grp.tabs.filter(tb => !tb.dirty).map(tb => tb.id).forEach(id => closeTab(gIdx, id));
        return;
      }
    }
    if (meta && !e.shiftKey && !e.altKey && key === "k") {
      e.preventDefault();
      chordPending = "k";
      setTimeout(() => { chordPending = ""; }, 1200);
      return;
    }
    if (e.ctrlKey && e.altKey && e.metaKey && !e.shiftKey && key === "n") { e.preventDefault(); e.stopPropagation(); execCommand("explorer.newFile"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "t") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.reopenClosedEditor"); return; }
    if (meta && !e.shiftKey && !e.altKey && ["1", "2", "3", "4", "5"].includes(key)) {
      e.preventDefault();
      e.stopPropagation();
      const cmds = ["workbench.action.focusFirstEditorGroup", "workbench.action.focusSecondEditorGroup", "workbench.action.focusThirdEditorGroup", "workbench.action.focusFourthEditorGroup", "workbench.action.focusFifthEditorGroup"];
      execCommand(cmds[Number(key) - 1]);
      return;
    }
    if (e.key === "F1" || (meta && e.shiftKey && !e.altKey && key === "p")) { e.preventDefault(); e.stopPropagation(); openCommandPalette(">"); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "p") { e.preventDefault(); e.stopPropagation(); openQuickOpenFile(); return; }
    if (meta && !e.shiftKey && !e.altKey && key === ",") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.openSettings"); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "b") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.toggleSidebarVisibility"); return; }
    if (meta && e.altKey && !e.shiftKey && key === "b") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.toggleAuxiliaryBar"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "b") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.tasks.build"); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "j") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.togglePanel"); return; }
    if (e.ctrlKey && !e.shiftKey && !e.metaKey && e.key === "`") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.terminal.toggleTerminal"); return; }
    if (e.ctrlKey && e.shiftKey && !e.metaKey && e.key === "`") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.terminal.new"); return; }
    if (e.ctrlKey && !e.metaKey && !e.shiftKey && key === "g") { e.preventDefault(); e.stopPropagation(); openQuickInputLine(); return; }
    if (meta && e.shiftKey && !e.altKey && key === "o") { e.preventDefault(); e.stopPropagation(); openQuickSymbol(); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "o") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.files.openFileFolder"); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "t") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.showAllSymbols"); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "s") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.files.save"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "s") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.files.saveAs"); return; }
    if (meta && e.altKey && !e.shiftKey && key === "s") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.files.saveAll"); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "w") {
      e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.closeActiveEditor"); return;
    }
    if (IS_MAC_OS && e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && key === "w") {
      e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.switchWindow"); return;
    }
    if (meta && e.shiftKey && !e.altKey && key === "w") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.closeWindow"); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "n") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.files.newUntitledFile"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "n") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.newWindow"); return; }
    if (meta && e.shiftKey && e.key === "]") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.nextEditor"); return; }
    if (meta && e.shiftKey && e.key === "[") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.previousEditor"); return; }
    if (meta && !e.shiftKey && e.key === "\\") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.splitEditor"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "a") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.openAgentsWindow"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "e") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.view.explorer"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "f") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.view.search"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "h") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.replaceInFiles"); return; }
    if (e.ctrlKey && e.shiftKey && !e.metaKey && key === "g") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.view.scm"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "d") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.view.debug"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "x") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.view.extensions"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "m") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.actions.view.problems"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "u") { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.output.toggleOutput"); return; }
    if (meta && e.shiftKey && !e.altKey && key === "v") { e.preventDefault(); e.stopPropagation(); execCommand("markdown.showPreview"); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "r" && !inFormInput) { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.reloadWindow"); return; }
    if (e.altKey && !meta && !e.shiftKey && key === "z") { e.preventDefault(); e.stopPropagation(); execCommand("editor.action.toggleWordWrap"); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "i") { e.preventDefault(); e.stopPropagation(); execCommand("inlineChat.start"); return; }
    if (meta && !e.shiftKey && !e.altKey && e.key === ".") { e.preventDefault(); e.stopPropagation(); execCommand("editor.action.quickFix"); return; }
    if (meta && !e.shiftKey && !e.altKey && key === "l") {
      const cur = activeTab();
      if (cur && cur.kind === "code") { e.preventDefault(); e.stopPropagation(); execCommand("antigravity.insertSnippet"); return; }
    }
    if (e.key === "F5" && !meta && !e.altKey) {
      e.preventDefault(); e.stopPropagation();
      execCommand(e.shiftKey ? "workbench.action.debug.stop" : (e.ctrlKey ? "workbench.action.debug.run" : "workbench.action.debug.start"));
      return;
    }
    if (e.key === "F10" && !meta && !e.altKey && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); execCommand("workbench.action.debug.stepOver"); return; }
    if (e.key === "F11" && !meta && !e.altKey) { e.preventDefault(); e.stopPropagation(); execCommand(e.shiftKey ? "workbench.action.debug.stepOut" : "workbench.action.debug.stepInto"); return; }
    if (e.key === "F7" && !meta && !e.altKey) { e.preventDefault(); e.stopPropagation(); execCommand(e.shiftKey ? "workbench.action.compareEditor.previousChange" : "workbench.action.compareEditor.nextChange"); return; }
    if (e.key === "F3" && e.altKey && !meta) { e.preventDefault(); e.stopPropagation(); execCommand(e.shiftKey ? "editor.action.dirtydiff.previous" : "editor.action.dirtydiff.next"); return; }

    // Fallback editor/edit shortcuts when focus is on a non-input container (e.g. after opening tab, diff view, toolbar click)
    if (!inFormInput && !inEditorInput && !inTerminal && activeTab()?.kind === "code") {
      if (meta && !e.altKey && !e.shiftKey && key === "f") { e.preventDefault(); execCommand("actions.find"); return; }
      if (meta && e.altKey && !e.shiftKey && key === "f") { e.preventDefault(); execCommand("editor.action.startFindReplaceAction"); return; }
      if (meta && !e.altKey && !e.shiftKey && key === "/") { e.preventDefault(); execCommand("editor.action.commentLine"); return; }
      if (e.altKey && e.shiftKey && !meta && key === "f") { e.preventDefault(); execCommand("editor.action.formatDocument"); return; }
      if (meta && !e.altKey && !e.shiftKey && key === "z") { e.preventDefault(); execCommand("undo"); return; }
      if ((meta && e.shiftKey && !e.altKey && key === "z") || (e.ctrlKey && !e.metaKey && !e.shiftKey && key === "y")) { e.preventDefault(); execCommand("redo"); return; }
      if (meta && !e.altKey && !e.shiftKey && key === "x") { e.preventDefault(); execCommand("editor.action.clipboardCutAction"); return; }
      if (meta && !e.altKey && !e.shiftKey && key === "c") { e.preventDefault(); execCommand("editor.action.clipboardCopyAction"); return; }
      if (meta && !e.altKey && !e.shiftKey && key === "v") { e.preventDefault(); execCommand("editor.action.clipboardPasteAction"); return; }
      if (meta && !e.altKey && !e.shiftKey && key === "a") { e.preventDefault(); execCommand("editor.action.selectAll"); return; }
    }
  }, true);

  let persistTimer = null;

  function buildSessionSnapshot() {
    const restorableKinds = new Set(["code", "welcome", "settings", "keybindings", "markdown"]);
    const bufferStates = {};
    const groupsSnap = S.groups.map((g, idx) => {
      const tabs = (g.tabs || [])
        .filter(t => t && restorableKinds.has(t.kind))
        .map(t => {
          if ((t.kind === "code" || t.kind === "markdown") && t.path) {
            const buf = S.buffers[t.path];
            const prevMeta = (S.savedBufferMeta && S.savedBufferMeta[t.path]) || {};
            if (buf) {
              const st = {
                cursor: buf.cursor || { line: 1, col: 1 },
                scrollTop: Math.round(buf.scrollTop || 0),
                scrollLeft: Math.round(buf.scrollLeft || 0)
              };
              if ((t.dirty || t.path.startsWith("Untitled-")) && typeof buf.content === "string" && buf.content.length < 512000) {
                st.dirty = true;
                st.dirtyContent = buf.content;
                st.savedContent = typeof buf.savedContent === "string" ? buf.savedContent : "";
              }
              bufferStates[t.path] = st;
            } else if (prevMeta.cursor || prevMeta.scrollTop) {
              bufferStates[t.path] = prevMeta;
            }
          }
          return {
            id: t.id,
            kind: t.kind,
            title: t.title,
            path: t.path || "",
            preview: !!t.preview,
            dirty: !!t.dirty
          };
        });
      let actId = g.activeTabId || "";
      if (actId && !tabs.some(t => t.id === actId)) {
        actId = tabs[0] ? tabs[0].id : "";
      }
      return {
        id: g.id != null ? g.id : idx,
        flex: typeof g.flex === "number" ? g.flex : 1,
        activeTabId: actId,
        tabs
      };
    });

    return {
      workspace: S.workspace || "",
      hasSavedGroups: true,
      groups: groupsSnap,
      activeGroupIdx: Math.min(Math.max(0, S.activeGroupIdx || 0), Math.max(0, groupsSnap.length - 1)),
      bufferStates,
      selectedTreePath: S.selectedTreePath || "",
      expandedDirs: [...S.expandedDirs],
      activeActivity: S.activeActivity || "explorer",
      sidebarVisible: S.sidebarVisible !== false,
      sidebarWidth: S.sidebarWidth || 260,
      auxVisible: !!S.auxVisible,
      auxWidth: S.auxWidth || 310,
      auxMode: S.auxMode || "copilot",
      panelVisible: !!S.panelVisible,
      panelHeight: S.panelHeight || 228,
      activePanelTab: S.activePanelTab || "terminal",
      sidebarScrollTop: Math.round(S.sidebarScrollTop || 0),
      activityOrder: S.activityOrder || [],
      auxTabOrder: S.auxTabOrder || [],
      panelTabOrder: S.panelTabOrder || ["problems", "output", "debug_console", "terminal", "ports"],
      updatedAt: Date.now()
    };
  }

  function persistSession() {
    if (S.restoringSession || S.agentsWindowMode || !S.workspace || S.workspace === "/") return;
    try {
      saveSidebarScrollPositions();
      const snap = buildSessionSnapshot();
      const raw = JSON.stringify(snap);
      sessionStorage.setItem("lcode_session", raw);
      sessionStorage.setItem("lcode_session:" + S.workspace, raw);
      if (ws && ws.readyState === WebSocket.OPEN) {
        rpc("session.save", { workspace: S.workspace, session: snap }).catch(() => {});
      }
    } catch (_) {}
  }

  function schedulePersistSession(delayMs = 120) {
    if (S.restoringSession || S.agentsWindowMode || !S.workspace || S.workspace === "/") return;
    if (persistTimer) clearTimeout(persistTimer);
    if (delayMs <= 0) {
      persistTimer = null;
      persistSession();
      return;
    }
    persistTimer = setTimeout(() => {
      persistTimer = null;
      persistSession();
    }, delayMs);
  }
  window.lcodeSchedulePersistSession = schedulePersistSession;

  function flushSessionBeacon() {
    if (S.restoringSession || S.agentsWindowMode || !S.workspace || S.workspace === "/") return;
    try {
      saveSidebarScrollPositions();
      const snap = buildSessionSnapshot();
      const payload = JSON.stringify({ workspace: S.workspace, session: snap });
      sessionStorage.setItem("lcode_session", payload);
      sessionStorage.setItem("lcode_session:" + S.workspace, JSON.stringify(snap));
      if (navigator.sendBeacon) {
        navigator.sendBeacon("/api/session", payload);
      }
    } catch (_) {}
  }
  window.addEventListener("pagehide", flushSessionBeacon);
  window.addEventListener("beforeunload", flushSessionBeacon);

  function restoreWorkspaceSession(diskSess) {
    try {
      let sess = (diskSess && diskSess.valid) ? diskSess : null;
      if (!sess) {
        let raw = S.workspace ? sessionStorage.getItem("lcode_session:" + S.workspace) : null;
        if (!raw) raw = sessionStorage.getItem("lcode_session");
        if (raw) {
          const parsed = JSON.parse(raw);
          const candidate = parsed && parsed.session ? parsed.session : parsed;
          if (candidate && (!candidate.workspace || candidate.workspace === S.workspace)) {
            sess = candidate;
          }
        }
      }
      if (!sess) return;

      if (sess.activeActivity) S.activeActivity = sess.activeActivity;
      if (sess.sidebarVisible != null) S.sidebarVisible = !!sess.sidebarVisible;
      if (sess.sidebarWidth) S.sidebarWidth = Math.max(160, Number(sess.sidebarWidth) || 260);
      if (sess.auxVisible != null) S.auxVisible = !!sess.auxVisible;
      if (sess.auxWidth) S.auxWidth = Math.max(200, Number(sess.auxWidth) || 310);
      if (sess.auxMode) S.auxMode = sess.auxMode;
      if (sess.panelVisible != null) S.panelVisible = !!sess.panelVisible;
      if (sess.panelHeight) S.panelHeight = Math.max(110, Number(sess.panelHeight) || 228);
      if (sess.activePanelTab) S.activePanelTab = sess.activePanelTab;
      if (sess.sidebarScrollTop != null) S.sidebarScrollTop = Number(sess.sidebarScrollTop) || 0;
      if (sess.selectedTreePath != null) S.selectedTreePath = sess.selectedTreePath;
      if (Array.isArray(sess.expandedDirs)) S.expandedDirs = new Set(sess.expandedDirs);
      if (Array.isArray(sess.activityOrder) && sess.activityOrder.length) S.activityOrder = sess.activityOrder;
      if (Array.isArray(sess.auxTabOrder) && sess.auxTabOrder.length) S.auxTabOrder = sess.auxTabOrder;
      if (Array.isArray(sess.panelTabOrder) && sess.panelTabOrder.length) S.panelTabOrder = sess.panelTabOrder;

      S.savedBufferMeta = (sess.bufferStates && typeof sess.bufferStates === "object") ? sess.bufferStates : {};

      // Restore cursor/scroll metadata and any dirty / Untitled hot-exit buffers
      for (const [p, st] of Object.entries(S.savedBufferMeta)) {
        if (!st || typeof st !== "object") continue;
        const cur = st.cursor && st.cursor.line ? { line: Number(st.cursor.line) || 1, col: Number(st.cursor.col) || 1 } : { line: 1, col: 1 };
        const sTop = Number(st.scrollTop) || 0;
        const sLeft = Number(st.scrollLeft) || 0;
        if (st.dirty && typeof st.dirtyContent === "string") {
          const existing = S.buffers[p];
          S.buffers[p] = {
            path: p,
            fullPath: (existing && existing.fullPath) || p,
            binary: false,
            hex: "",
            content: st.dirtyContent,
            savedContent: existing ? existing.savedContent : (typeof st.savedContent === "string" ? st.savedContent : ""),
            language: I.languageForFile(p),
            cursor: cur,
            selections: [{ aLine: cur.line, aCol: cur.col, hLine: cur.line, hCol: cur.col }],
            scrollTop: sTop,
            scrollLeft: sLeft,
            undoStack: [],
            redoStack: [],
            gitGutter: (existing && existing.gitGutter) || { added: [], modified: [], deleted: [] }
          };
        } else if (S.buffers[p]) {
          S.buffers[p].cursor = cur;
          S.buffers[p].selections = [{ aLine: cur.line, aCol: cur.col, hLine: cur.line, hCol: cur.col }];
          S.buffers[p].scrollTop = sTop;
          S.buffers[p].scrollLeft = sLeft;
        }
      }

      if (sess.hasSavedGroups && Array.isArray(sess.groups) && sess.groups.length > 0) {
        const rebuiltGroups = sess.groups.map((g, idx) => {
          const tabs = (g.tabs || []).filter(t => t.kind !== "settings").map(t => ({
            id: t.id,
            kind: t.kind || "code",
            title: t.title || (t.path ? t.path.split("/").pop() : "Tab"),
            path: t.path || "",
            preview: !!t.preview,
            dirty: !!(t.dirty && S.savedBufferMeta[t.path] && S.savedBufferMeta[t.path].dirty)
          }));
          let actId = g.activeTabId || "";
          if (actId && !tabs.some(x => x.id === actId)) actId = tabs[0] ? tabs[0].id : "";
          return {
            id: g.id != null ? g.id : idx,
            flex: typeof g.flex === "number" ? g.flex : 1,
            tabs,
            activeTabId: actId
          };
        });
        S.groups = rebuiltGroups;
        S.activeGroupIdx = Math.min(Math.max(0, Number(sess.activeGroupIdx) || 0), S.groups.length - 1);
      } else if (Array.isArray(sess.openPaths) && sess.openPaths.length > 0) {
        const tabs = sess.openPaths.map(p => ({
          id: "file:" + p,
          kind: "code",
          title: p.split("/").pop(),
          path: p,
          preview: false,
          dirty: false
        }));
        const actId = sess.activePath ? ("file:" + sess.activePath) : tabs[0].id;
        S.groups = [{ id: 0, flex: 1, tabs, activeTabId: actId }];
        S.activeGroupIdx = 0;
      }

      const curTab = activeTab();
      if (curTab && curTab.path) {
        S.selectedTreePath = curTab.path;
        rpc("window.setTitle", { title: `${curTab.title} — ${S.workspaceName} — Lube Code` }).catch(() => {});
      }
    } catch (_) {}
  }

  async function applyWorkspaceInitPayload(init, isSwitch = false) {
    if (!init) return;
    if (isSwitch && S.workspace && init.workspace && S.workspace !== init.workspace) {
      persistSession();
    }
    S.restoringSession = true;
    if (isSwitch) {
      for (const rec of liveWebviews.values()) {
        try { rec.iframe.remove(); } catch (_) {}
      }
      liveWebviews.clear();
      S.buffers = {};
      S.savedBufferMeta = {};
      S.expandedDirs = new Set();
      S.dirChildren = {};
      S.selectedTreePath = "";
      S.diagnostics = {};
      S.searchResults = [];
      S.navHistory = [];
      S.navIdx = -1;
      S.terminals = [];
      S.activeTermId = "";
      S.extTrees = {};
      S.extStatusItems = {};
      S.webviewGens = {};
      S.webviewRequested = {};
      S.groups = [{ id: 0, tabs: [], activeTabId: "" }];
      S.activeGroupIdx = 0;
      S.sidebarScrollTop = 0;
      S.sidebarVisible = true;
      S.activeActivity = "explorer";
    }

    const isEmptyWin = !!init.emptyWindow || !init.workspace;
    S.emptyWindow = isEmptyWin;
    S.version = init.version || S.version;
    S.workspace = isEmptyWin ? "" : (init.workspace || "");
    S.workspaceName = isEmptyWin ? "" : (init.workspaceName || (S.workspace ? S.workspace.split("/").pop() : "") || "");
    if (!isEmptyWin && S.workspaceName) {
      try { localStorage.setItem("lcode_cached_wsname", S.workspaceName); } catch (_) {}
    }
    applySettings(init.settings);
    S.keybindings = init.keybindings || [];
    S.recent = (init.recent || []).filter(r => r && r !== "/");
    S.themes = init.themes || [];
    S.menus = init.menus || [];
    S.commands = init.commands || [];
    S.tree = isEmptyWin ? [] : (init.tree || []);
    S.treeLoading = !isEmptyWin && !!init.treeDeferred && (!init.tree || init.tree.length === 0);
    S.git = isEmptyWin
      ? { isRepo: false, branch: "", ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [] }
      : (init.git || S.git);
    S.extensions = init.extensions || [];
    S.activityContainers = init.activityContainers || [];
    S.secondaryContainers = init.secondaryContainers || [];
    S.builtinViews = init.builtinViews || [];
    S.customEditors = init.customEditors || [];

    if (!isEmptyWin && init.initialBuffers && typeof init.initialBuffers === "object") {
      for (const [relP, res] of Object.entries(init.initialBuffers)) {
        if (res && res.ok) {
          S.buffers[relP] = {
            path: relP,
            fullPath: res.fullPath,
            binary: !!res.binary,
            hex: res.hex || "",
            content: res.content || "",
            savedContent: res.content || "",
            language: I.languageForFile(relP),
            cursor: { line: 1, col: 1 },
            selections: [{ aLine: 1, aCol: 1, hLine: 1, hCol: 1 }],
            scrollTop: 0,
            undoStack: [],
            redoStack: [],
            gitGutter: { added: [], modified: [], deleted: [] }
          };
        }
      }
    }
    if (!isEmptyWin && init.initialDiagnostics && typeof init.initialDiagnostics === "object") {
      for (const [relP, items] of Object.entries(init.initialDiagnostics)) {
        if (Array.isArray(items)) S.diagnostics[relP] = items;
      }
    }

    if (init.hotCount != null && init.hotCount > S.hotCount) S.hotCount = init.hotCount;
    applyTheme(init.theme);
    try { if (init.theme) localStorage.setItem("lcode_cached_theme", JSON.stringify(init.theme)); } catch (_) {}

    if (isEmptyWin) {
      S.buffers = {};
      S.savedBufferMeta = {};
      S.expandedDirs = new Set();
      S.dirChildren = {};
      S.selectedTreePath = "";
      S.groups = [{ id: 0, tabs: [], activeTabId: "" }];
      S.activeGroupIdx = 0;
      document.title = S.agentsWindowMode ? "Agents — Lube Code" : "Lube Code";
    } else {
      document.title = S.agentsWindowMode ? `Agents — ${S.workspaceName} — Lube Code` : `${S.workspaceName} — Lube Code`;
      restoreWorkspaceSession(init.workspaceSession);
      for (const req of (init.openRequests || [])) {
        if (req.kind === "file") await openFile(req.path);
        else if (req.kind === "diff") await openCompareFiles(req.left, req.right);
      }
    }

    S.restoringSession = false;
    if (S.panelVisible && S.activePanelTab === "terminal") ensureTerminal();

    // RENDER FIRST: commit the entire Workbench + Editor paint BEFORE scanning Explorer files or Git status!
    renderWorkbench();

    if (!isEmptyWin && (init.treeDeferred || init.gitDeferred)) {
      const targetWs = S.workspace;
      setTimeout(() => { hydrateWorkspaceAfterPaint(targetWs); }, 16);
    }
  }

  function connect() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${location.host}/ws${location.search || ""}`);
    ws.onopen = async () => {
      const init = await rpc("workbench.init");
      await applyWorkspaceInitPayload(init, false);

      // Focus active code editor input immediately and report exact start-before-edit latency!
      const edInput = document.querySelector(".lce-hidden-input");
      if (edInput) edInput.focus();
      if (!S.readyToEditReported) {
        S.readyToEditReported = true;
        rpc("bench.readyToEdit", { editable: !!edInput }).catch(() => {});
      }

      // Pre-load Popular Marketplace plugins in the background
      ensurePopularMarketplace();
    };

    ws.onmessage = async (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error));
        else p.resolve(msg.result);
        return;
      }
      if (msg.type === "init") {
        await applyWorkspaceInitPayload(msg, true);
        logOutput(`Opened project folder: ${S.workspace}`);
        return;
      }
      if (msg.type === "hot_reload") {
        S.hotCount = msg.count || (S.hotCount + 1);
        S.lastHotFile = (msg.files && msg.files[0]) ? msg.files[0].split("/").pop() : msg.target;
        S.hotPulse = true;
        logOutput(`Hot reloaded (${msg.target}): ${(msg.files || []).join(", ")}`);
        if (msg.target === "css") {
          const link = document.getElementById("lcode-css");
          if (link) link.href = "/workbench.css?t=" + Date.now();
          renderStatusBar();
        } else if (msg.target === "ui") {
          saveSidebarScrollPositions();
          persistSession();
          sessionStorage.setItem("lcode_hot_count", String(S.hotCount));
          sessionStorage.setItem("lcode_hot_file", S.lastHotFile);
          location.reload();
        } else {
          const init = await rpc("workbench.init");
          S.themes = init.themes || S.themes;
          S.menus = init.menus || S.menus;
          S.commands = init.commands || S.commands;
          S.extensions = init.extensions || S.extensions;
          S.activityContainers = init.activityContainers || S.activityContainers;
          S.secondaryContainers = init.secondaryContainers || S.secondaryContainers;
          S.builtinViews = init.builtinViews || S.builtinViews;
          S.customEditors = init.customEditors || S.customEditors;
          applyTheme(init.theme);
          renderWorkbench();
        }
        setTimeout(() => { S.hotPulse = false; renderStatusBar(); }, 650);
      } else if (msg.type === "extensions_loaded") {
        S.extensions = msg.extensions || S.extensions;
        S.activityContainers = msg.activityContainers || S.activityContainers;
        S.secondaryContainers = msg.secondaryContainers || S.secondaryContainers;
        S.builtinViews = msg.builtinViews || S.builtinViews;
        S.customEditors = msg.customEditors || S.customEditors;
        S.themes = msg.themes || S.themes;
        S.commands = msg.commands || S.commands;
        for (const k of Object.keys(S.webviewRequested)) {
          if (!S.webviewGens[k]) delete S.webviewRequested[k];
        }
        const hasLiveEditors = !!document.getElementById("editor-groups-mount") && !S.agentsWindowMode &&
          !S.groups.some(g => { const t = activeTab(g); return t && t.kind === "extdetail"; });
        if (hasLiveEditors) {
          const actBar = document.getElementById("wb-activitybar");
          if (actBar) {
            actBar.innerHTML = renderActivityBarInnerHtml();
            bindActivityBarEvents();
          }
          if (S.sidebarVisible && document.getElementById("wb-sidebar")) renderSidebar();
          const aux = S.auxVisible ? document.getElementById("wb-auxbar") : null;
          if (aux && !aux.contains(document.activeElement)) {
            aux.innerHTML = renderAuxBarInnerHtml();
            bindAuxBarEvents(aux);
          }
          renderStatusBar();
          const wantTheme = S.settings && S.settings["workbench.colorTheme"];
          if (wantTheme && (!S.theme || (S.theme.id !== wantTheme && S.theme.label !== wantTheme))) {
            const foundTheme = (S.themes || []).find(t => t.id === wantTheme || t.label === wantTheme);
            if (foundTheme) applyTheme(foundTheme);
          }
          syncLiveWebviewBounds();
        } else {
          renderWorkbench();
        }
      } else if (msg.type === "recent_cleared") {
        S.recent = [];
        S.menus = msg.menus || S.menus;
        renderWorkbench();
      } else if (msg.type === "command") {
        execCommand(msg.command, msg.arg);
      } else if (msg.type === "open_file") {
        const isDedicatedAgents = new URLSearchParams(location.search).get("agents") === "1";
        if (!isDedicatedAgents && msg.file) {
          if (S.agentsWindowMode) S.agentsWindowMode = false;
          const opts = {
            preview: !!msg.preview,
            forceText: msg.forceText !== false,
            groupIdx: resolveTargetGroupIdx(msg.viewColumn)
          };
          if (msg.line > 0) {
            opts.line = msg.line;
            opts.col = msg.col > 0 ? msg.col : 1;
          }
          await openFile(msg.file, opts);
        }
      } else if (msg.type === "open_diff") {
        const isDedicatedAgents = new URLSearchParams(location.search).get("agents") === "1";
        if (!isDedicatedAgents && (msg.file || msg.rightUri || msg.leftUri)) {
          if (S.agentsWindowMode) S.agentsWindowMode = false;
          const gIdx = resolveTargetGroupIdx(msg.viewColumn);
          const group = S.groups[gIdx] || S.groups[0];
          const normPath = normalizeWorkspacePath(msg.file || "");
          const tabId = `diff:${msg.leftUri || ""}<->${msg.rightUri || normPath}`;
          const title = msg.title || `${(normPath || "Diff").split("/").pop()} (Diff)`;
          const diffData = {
            file: normPath || msg.file || "",
            original: msg.original || "",
            modified: msg.modified || ""
          };
          const existing = group.tabs.find(x => x.id === tabId);
          if (existing) {
            existing.title = title;
            existing.diffData = diffData;
            existing.diffLine = msg.line > 0 ? msg.line : 0;
            existing._diffLineApplied = 0;
            delete existing.diffScrollTop;
            if (!msg.preview) existing.preview = false;
          } else {
            const newTab = {
              id: tabId,
              kind: "diff",
              title,
              path: normPath,
              leftUri: msg.leftUri || "",
              rightUri: msg.rightUri || "",
              diffLine: msg.line > 0 ? msg.line : 0,
              preview: !!msg.preview,
              diffData
            };
            const prevIdx = msg.preview ? group.tabs.findIndex(t => t.preview && !t.dirty) : -1;
            if (prevIdx >= 0) group.tabs[prevIdx] = newTab;
            else group.tabs.push(newTab);
          }
          if (normPath && S.buffers[normPath] && S.buffers[normPath].content === S.buffers[normPath].savedContent &&
              (!msg.rightUri || msg.rightUri.startsWith("file://")) && typeof msg.modified === "string") {
            S.buffers[normPath].content = msg.modified;
            S.buffers[normPath].savedContent = msg.modified;
          }
          group.activeTabId = tabId;
          S.activeGroupIdx = gIdx;
          if (normPath) S.selectedTreePath = normPath;
          renderCenterEditorsOnly();
        }
      } else if (msg.type === "close_tab") {
        const normPath = normalizeWorkspacePath(msg.file || "");
        for (let gIdx = S.groups.length - 1; gIdx >= 0; gIdx--) {
          const g = S.groups[gIdx];
          const matches = g.tabs.filter(t => {
            if (msg.kind === "diff" && t.kind === "diff") {
              return (!msg.leftUri || t.leftUri === msg.leftUri) && (!msg.rightUri || t.rightUri === msg.rightUri);
            }
            if (msg.kind === "code" && t.kind === "code") {
              return normPath && t.path === normPath;
            }
            return false;
          });
          for (const t of matches) closeTab(gIdx, t.id);
        }
      } else if (msg.type === "theme_changed") {
        applyTheme(msg.theme);
        renderStatusBar();
      } else if (msg.type === "settings_changed") {
        applySettings(msg.settings);
        renderWorkbench();
      } else if (msg.type === "diagnostics") {
        const diagFile = normalizeWorkspacePath(msg.file || "");
        if (diagFile) S.diagnostics[diagFile] = msg.items || [];
        renderStatusBar();
        if (S.panelVisible && S.activePanelTab === "problems") renderPanelBody();
        if (window.LCodeEditor && window.LCodeEditor.onDiagnostics) window.LCodeEditor.onDiagnostics(diagFile, msg.items || []);
      } else if (msg.type === "file_edited") {
        const norm = normalizeWorkspacePath(msg.file || "");
        if (norm && S.buffers[norm] && typeof msg.content === "string") {
          S.buffers[norm].content = msg.content;
          S.buffers[norm].savedContent = msg.content;
          for (const g of S.groups) {
            for (const t of g.tabs) {
              if (t.kind === "code" && t.path === norm) t.dirty = false;
            }
          }
          renderCenterEditorsOnly();
        }
      } else if (msg.type === "term_data") {
        if (window.LCodeTerminal && window.LCodeTerminal.onData) window.LCodeTerminal.onData(msg.id, msg.data);
      } else if (msg.type === "term_exit") {
        S.terminals = S.terminals.filter(t => t.id !== msg.id);
        if (S.activeTermId === msg.id) S.activeTermId = S.terminals[0] ? S.terminals[0].id : "";
        if (S.panelVisible) renderWorkbench();
      } else if (msg.type === "debug_state") {
        S.debug = Object.assign(S.debug, msg.state || {});
        if (S.debug.paused && S.debug.file && S.debug.line > 0) await openFile(S.debug.file, { line: S.debug.line });
        else renderWorkbench();
      } else if (msg.type === "webview_html") {
        S.webviewGens[msg.viewId] = msg.gen || 1;
        ensureLiveWebviewIframe(msg.viewId, S.webviewGens[msg.viewId]);
        document.querySelectorAll(`.wb-wv-slot[data-wvid="${CSS.escape(msg.viewId)}"]`).forEach(s => { s.innerHTML = ""; });
        syncLiveWebviewBounds();
      } else if (msg.type === "webview_post_message") {
        const rec = liveWebviews.get(msg.viewId);
        const revived = reviveBinaryPayload(msg.payload);
        if (rec) {
          if (rec.ready && rec.iframe.contentWindow) {
            rec.iframe.contentWindow.postMessage(revived, "*");
          } else {
            rec.queue.push(revived);
          }
        }
      } else if (msg.type === "webview_panel_open") {
        const g = activeGroup();
        let t = g.tabs.find(x => x.id === msg.panelId);
        if (!t) {
          t = { id: msg.panelId, kind: "webview-panel", title: msg.title || "Webview", path: "", panelId: msg.panelId, viewType: msg.viewType };
          g.tabs.push(t);
        } else {
          t.title = msg.title || t.title;
        }
        g.activeTabId = msg.panelId;
        renderCenterEditorsOnly();
      } else if (msg.type === "webview_panel_title" || msg.type === "webview_panel_reveal") {
        for (const g of S.groups) {
          const t = g.tabs.find(x => x.id === msg.panelId);
          if (t) {
            if (msg.title) t.title = msg.title;
            if (msg.type === "webview_panel_reveal") g.activeTabId = msg.panelId;
          }
        }
        renderCenterEditorsOnly();
      } else if (msg.type === "webview_panel_dispose") {
        S.groups.forEach((g, gIdx) => {
          if (g.tabs.some(x => x.id === msg.panelId)) closeTab(gIdx, msg.panelId);
        });
      } else if (msg.type === "tree_refresh") {
        const st = S.extTrees[msg.viewId];
        if (st && st.extId) {
          ensureExtensionTreeLoaded(st.extId, msg.viewId, true);
        }
      } else if (msg.type === "statusbar_item") {
        if (msg.visible) S.extStatusItems[msg.id] = msg;
        else delete S.extStatusItems[msg.id];
        renderStatusBar();
      } else if (msg.type === "context_key") {
        S.extContextKeys[msg.key] = msg.value;
      } else if (msg.type === "ext_ui_request") {
        if (msg.kind === "quickPick") {
          const items = (msg.items || []).map(it => ({ label: it.label, detail: it.detail || "", idx: it.idx }));
          S.quickInput = {
            mode: "ext_qp",
            placeholder: msg.placeholder || "Select an option...",
            query: "",
            allItems: items,
            items,
            selectedIdx: 0,
            onAccept: (picked) => {
              S.quickInput = null;
              renderOverlays();
              rpc("ext.uiResponse", { reqId: msg.reqId, value: picked ? picked.idx : null }).catch(() => {});
            },
            onCancel: () => {
              rpc("ext.uiResponse", { reqId: msg.reqId, value: null }).catch(() => {});
            }
          };
          renderOverlays();
          focusQuickInput(0);
        } else if (msg.kind === "inputBox") {
          S.quickInput = {
            mode: "ext_ib",
            placeholder: msg.placeholder || "Enter value...",
            query: msg.value || "",
            allItems: [],
            items: [],
            selectedIdx: 0,
            onAccept: (_, rawQ) => {
              S.quickInput = null;
              renderOverlays();
              rpc("ext.uiResponse", { reqId: msg.reqId, value: rawQ }).catch(() => {});
            },
            onCancel: () => {
              rpc("ext.uiResponse", { reqId: msg.reqId, value: null }).catch(() => {});
            }
          };
          renderOverlays();
          focusQuickInput((msg.value || "").length);
        } else if (msg.kind === "message") {
          if (msg.modal) {
            S.modalDialog = {
              reqId: msg.reqId,
              severity: msg.severity || "info",
              message: msg.message || "",
              detail: msg.detail || "",
              actions: msg.actions || ["OK"]
            };
          } else {
            S.toasts.push({
              id: Date.now() + Math.random(),
              text: msg.message || "",
              kind: msg.severity || "info",
              reqId: msg.reqId,
              actions: msg.actions || []
            });
          }
          renderOverlays();
        }
      } else if (msg.type === "copilot_stream") {
        const sid = msg.streamId;
        const turn = S.copilot.turns.find(t => t.streamId === sid);
        if (turn) {
          if (msg.kind === "meta") {
            turn.refs = msg.refs || [];
            turn.steps = msg.steps || [];
            document.querySelectorAll(`[data-stream-meta="${CSS.escape(sid)}"]`).forEach(el => {
              el.innerHTML = renderCopilotTurnMetaHtml(turn);
              bindCopilotCodeActions(el);
            });
          } else if (msg.kind === "delta") {
            turn.assistantResponse = (turn.assistantResponse || "") + (msg.delta || "");
            document.querySelectorAll(`[data-stream-body="${CSS.escape(sid)}"]`).forEach(el => {
              el.innerHTML = renderCopilotMarkdown(turn.assistantResponse);
              bindCopilotCodeActions(el);
            });
            scrollCopilotTurnsBottom();
          } else if (msg.kind === "done") {
            turn.streaming = false;
            if (msg.text) turn.assistantResponse = msg.text;
            if (S.copilot.streamingId === sid) S.copilot.streamingId = "";
            document.querySelectorAll(`[data-stream-body="${CSS.escape(sid)}"]`).forEach(el => {
              el.innerHTML = renderCopilotMarkdown(turn.assistantResponse);
              bindCopilotCodeActions(el);
            });
            rerenderVisibleCopilotContainers();
            scrollCopilotTurnsBottom();
            ensureCopilotSessionsLoaded(true);
          }
        } else {
          // Non-copilot chat key fallback stream
          document.querySelectorAll(`[data-stream-body="${CSS.escape(sid)}"]`).forEach(el => {
            if (msg.kind === "delta") {
              el.dataset.rawText = (el.dataset.rawText || "") + (msg.delta || "");
              el.innerHTML = renderCopilotMarkdown(el.dataset.rawText);
            } else if (msg.kind === "done" && msg.text) {
              el.dataset.rawText = msg.text;
              el.innerHTML = renderCopilotMarkdown(msg.text);
            }
          });
          for (const arr of Object.values(S.chatHistories)) {
            const found = (arr || []).find(m => m._streamId === sid);
            if (found) {
              if (msg.kind === "delta") {
                found.text = (found.text === "Thinking..." ? "" : found.text) + (msg.delta || "");
              } else if (msg.kind === "done" && msg.text) {
                found.text = msg.text;
              }
              if (S.agentsWindowMode) {
                const stage = document.getElementById("agents-stage-mount");
                if (stage) { stage.innerHTML = renderActiveAgentStageHtml(); bindChatInputs(stage, renderWorkbench); }
              } else if (S.sidebarVisible && document.getElementById("wb-sidebar")) {
                renderSidebar();
              } else if (S.auxVisible && document.getElementById("wb-auxbar")) {
                const aux = document.getElementById("wb-auxbar");
                aux.innerHTML = renderAuxBarInnerHtml();
                bindAuxBarEvents(aux);
              }
              break;
            }
          }
        }
      } else if (msg.type === "ext_notify") {
        notify(msg.message, msg.kind || "info");
      } else if (msg.type === "ext_output") {
        logOutput(`[${msg.channel}] ${msg.text}`);
      } else if (msg.type === "cli_open") {
        const p = msg.payload || {};
        if (p.diff && p.diff.length === 2) await openCompareFiles(p.diff[0], p.diff[1]);
        else if (p.paths && p.paths.length) {
          for (const spec of p.paths) {
            if (p.goto) {
              const parts = spec.split(":");
              const col = parts.length >= 3 ? Number(parts.pop()) || 1 : 1;
              const ln = parts.length >= 2 ? Number(parts.pop()) || 1 : 1;
              await openFile(parts.join(":"), { line: ln, col });
            } else {
              await openFile(spec);
            }
          }
        }
        if (p.stdinText) {
          const name = "Untitled-Stdin";
          S.buffers[name] = {
            path: name, fullPath: name, binary: false, content: p.stdinText, savedContent: "",
            language: { id: "plaintext", label: "Plain Text" }, cursor: { line: 1, col: 1 },
            selections: [], scrollTop: 0, undoStack: [], redoStack: [], gitGutter: {}
          };
          const g = activeGroup();
          g.tabs.push({ id: "file:" + name, kind: "code", title: name, path: name, dirty: true });
          g.activeTabId = "file:" + name;
          renderCenterEditorsOnly();
        }
      }
    };

    ws.onclose = () => setTimeout(connect, 350);
  }

  /* ---------------- 1:1 VS Code Universal Tab, Split-Editor & View Drag-and-Drop Engine ---------------- */
  let suppressNextClickUntil = 0;

  function moveOrSplitEditorTab(srcGroupIdx, tabId, target) {
    const srcGroup = S.groups[srcGroupIdx];
    if (!srcGroup) return;
    const srcTabIdx = srcGroup.tabs.findIndex(t => t.id === tabId);
    if (srcTabIdx < 0) return;
    const tabObj = srcGroup.tabs[srcTabIdx];
    tabObj.preview = false;

    if (target.splitDir === "left" || target.splitDir === "right") {
      const refIdx = Math.max(0, Math.min(S.groups.length - 1, target.dstGroupIdx));
      const isSoleTabSelfSplit = (srcGroupIdx === refIdx && srcGroup.tabs.length === 1);
      const movedTab = isSoleTabSelfSplit ? Object.assign({}, tabObj) : srcGroup.tabs.splice(srcTabIdx, 1)[0];
      if (!isSoleTabSelfSplit && srcGroup.activeTabId === tabId) {
        const fallback = srcGroup.tabs[Math.min(srcTabIdx, srcGroup.tabs.length - 1)];
        srcGroup.activeTabId = fallback ? fallback.id : "";
      }
      const insertGroupAt = target.splitDir === "left" ? refIdx : refIdx + 1;
      const newGroup = { id: Date.now(), flex: 1, tabs: [movedTab], activeTabId: movedTab.id };
      S.groups.splice(insertGroupAt, 0, newGroup);

      // Clean up empty source group if needed
      const emptyIdx = S.groups.findIndex(g => g !== newGroup && g.tabs.length === 0);
      if (emptyIdx >= 0 && S.groups.length > 1) S.groups.splice(emptyIdx, 1);

      S.activeGroupIdx = Math.max(0, S.groups.indexOf(newGroup));
      if (movedTab.path) S.selectedTreePath = movedTab.path;
      persistSession();
      renderCenterEditorsOnly();
      return;
    }

    // Move or reorder into target.dstGroupIdx at target.insertIdx
    let dstGroup = S.groups[target.dstGroupIdx];
    if (!dstGroup) return;
    let insertIdx = typeof target.insertIdx === "number" ? target.insertIdx : dstGroup.tabs.length;

    if (srcGroup === dstGroup) {
      if (insertIdx === srcTabIdx || insertIdx === srcTabIdx + 1) {
        srcGroup.activeTabId = tabObj.id;
        S.activeGroupIdx = srcGroupIdx;
        renderCenterEditorsOnly();
        return;
      }
      srcGroup.tabs.splice(srcTabIdx, 1);
      if (insertIdx > srcTabIdx) insertIdx -= 1;
      insertIdx = Math.max(0, Math.min(srcGroup.tabs.length, insertIdx));
      srcGroup.tabs.splice(insertIdx, 0, tabObj);
      srcGroup.activeTabId = tabObj.id;
      S.activeGroupIdx = srcGroupIdx;
    } else {
      srcGroup.tabs.splice(srcTabIdx, 1);
      if (srcGroup.activeTabId === tabId) {
        const fallback = srcGroup.tabs[Math.min(srcTabIdx, srcGroup.tabs.length - 1)];
        srcGroup.activeTabId = fallback ? fallback.id : "";
      }
      const existingIdx = dstGroup.tabs.findIndex(t => t.id === tabObj.id);
      if (existingIdx >= 0) {
        dstGroup.tabs.splice(existingIdx, 1);
        if (insertIdx > existingIdx) insertIdx -= 1;
      }
      insertIdx = Math.max(0, Math.min(dstGroup.tabs.length, insertIdx));
      dstGroup.tabs.splice(insertIdx, 0, tabObj);
      dstGroup.activeTabId = tabObj.id;

      if (srcGroup.tabs.length === 0 && S.groups.length > 1) {
        S.groups.splice(srcGroupIdx, 1);
      }
      S.activeGroupIdx = Math.max(0, S.groups.indexOf(dstGroup));
    }

    if (tabObj.path) S.selectedTreePath = tabObj.path;
    persistSession();
    renderCenterEditorsOnly();
  }

  async function dropExplorerFileOnEditors(relPath, target) {
    if (!relPath) return;
    if (target.splitDir === "left" || target.splitDir === "right") {
      const refIdx = Math.max(0, Math.min(S.groups.length - 1, target.dstGroupIdx));
      const insertAt = target.splitDir === "left" ? refIdx : refIdx + 1;
      const newGroup = { id: Date.now(), flex: 1, tabs: [], activeTabId: "" };
      S.groups.splice(insertAt, 0, newGroup);
      const newIdx = S.groups.indexOf(newGroup);
      S.activeGroupIdx = newIdx;
      await openFile(relPath, { groupIdx: newIdx, preview: false });
      const t = newGroup.tabs.find(x => x.path === relPath || x.id === "file:" + relPath);
      if (t) t.preview = false;
      renderCenterEditorsOnly();
      return;
    }

    const gIdx = Math.max(0, Math.min(S.groups.length - 1, target.dstGroupIdx));
    S.activeGroupIdx = gIdx;
    await openFile(relPath, { groupIdx: gIdx, preview: false });
    const grp = S.groups[gIdx];
    if (grp) {
      const curIdx = grp.tabs.findIndex(x => x.path === relPath || x.id === "file:" + relPath);
      if (curIdx >= 0) {
        const [tObj] = grp.tabs.splice(curIdx, 1);
        tObj.preview = false;
        let ins = typeof target.insertIdx === "number" ? target.insertIdx : grp.tabs.length;
        if (ins > curIdx) ins -= 1;
        grp.tabs.splice(Math.max(0, Math.min(grp.tabs.length, ins)), 0, tObj);
        grp.activeTabId = tObj.id;
        persistSession();
        renderCenterEditorsOnly();
      }
    }
  }

  function ensureDndLayer() {
    let layer = document.getElementById("wb-dnd-layer");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "wb-dnd-layer";
      document.body.appendChild(layer);
    }
    return layer;
  }

  function computeHorizontalInsertSlot(items, clientX, fallbackRect) {
    if (!items.length) {
      return { index: 0, x: fallbackRect ? fallbackRect.left + 2 : clientX, top: fallbackRect ? fallbackRect.top + 3 : 0, height: fallbackRect ? fallbackRect.height - 6 : 28 };
    }
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect();
      if (clientX < r.left + r.width / 2) {
        return { index: i, x: Math.round(r.left), top: Math.round(r.top + 3), height: Math.round(r.height - 6) };
      }
    }
    const lastR = items[items.length - 1].getBoundingClientRect();
    return { index: items.length, x: Math.round(lastR.right), top: Math.round(lastR.top + 3), height: Math.round(lastR.height - 6) };
  }

  function computeVerticalInsertSlot(items, clientY, fallbackRect) {
    if (!items.length) {
      return { index: 0, y: fallbackRect ? fallbackRect.top + 2 : clientY, left: fallbackRect ? fallbackRect.left + 4 : 0, width: fallbackRect ? fallbackRect.width - 8 : 36 };
    }
    for (let i = 0; i < items.length; i++) {
      const r = items[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) {
        return { index: i, y: Math.round(r.top), left: Math.round(r.left + 4), width: Math.round(r.width - 8) };
      }
    }
    const lastR = items[items.length - 1].getBoundingClientRect();
    return { index: items.length, y: Math.round(lastR.bottom), left: Math.round(lastR.left + 4), width: Math.round(lastR.width - 8) };
  }

  function installUniversalDragAndDrop() {
    if (window.__lcodeDndInstalled) return;
    window.__lcodeDndInstalled = true;

    try {
      const savedActOrder = JSON.parse(localStorage.getItem("lcode_act_order") || "[]");
      if (Array.isArray(savedActOrder) && savedActOrder.length) S.activityOrder = savedActOrder;
      const savedAuxOrder = JSON.parse(localStorage.getItem("lcode_aux_order") || "[]");
      if (Array.isArray(savedAuxOrder) && savedAuxOrder.length) S.auxTabOrder = savedAuxOrder;
      const savedPanelOrder = JSON.parse(localStorage.getItem("lcode_panel_order") || "[]");
      if (Array.isArray(savedPanelOrder) && savedPanelOrder.length) S.panelTabOrder = savedPanelOrder;
    } catch (_) {}

    window.addEventListener("click", (e) => {
      if (Date.now() < suppressNextClickUntil) {
        e.stopPropagation();
        e.preventDefault();
      }
    }, true);

    let drag = null;

    function cleanupDrag() {
      if (!drag) return;
      isItemDragging = false;
      if (drag.el) drag.el.classList.remove("wb-dnd-source-dim");
      document.body.classList.remove("wb-is-dragging");
      const layer = document.getElementById("wb-dnd-layer");
      if (layer) layer.innerHTML = "";
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mouseup", onUp, true);
      window.removeEventListener("keydown", onEsc, true);
      drag = null;
      syncLiveWebviewBounds();
    }

    function onEsc(e) {
      if (e.key === "Escape" && drag && drag.active) {
        e.preventDefault();
        e.stopPropagation();
        suppressNextClickUntil = Date.now() + 80;
        cleanupDrag();
      }
    }

    function evaluateDropTarget(cx, cy) {
      if (!drag) return null;

      if (drag.kind === "ed-tab" || drag.kind === "explorer-file") {
        // 1. Check all Editor Group .tabs-header bars first
        const groupEls = Array.from(document.querySelectorAll("#editor-groups-mount .editor-group"));
        for (const gEl of groupEls) {
          const gIdx = Number(gEl.dataset.gidx);
          const hdr = gEl.querySelector(".tabs-header");
          if (hdr) {
            const hr = hdr.getBoundingClientRect();
            if (cx >= hr.left && cx <= hr.right && cy >= hr.top - 8 && cy <= hr.bottom + 8) {
              const tabEls = Array.from(hdr.querySelectorAll(".ed-tab"));
              const slot = computeHorizontalInsertSlot(tabEls, cx, hr);
              return {
                action: "editor-tabbar",
                dstGroupIdx: gIdx,
                insertIdx: slot.index,
                indicator: { left: slot.x - 1, top: slot.top, width: 2, height: slot.height }
              };
            }
          }
        }
        // 2. Check all Editor Group .editor-host panes for Left / Right Split or Center Group Drop!
        for (const gEl of groupEls) {
          const gIdx = Number(gEl.dataset.gidx);
          const host = gEl.querySelector(".editor-host") || gEl;
          const r = host.getBoundingClientRect();
          if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
            const relX = (cx - r.left) / Math.max(1, r.width);
            if (relX <= 0.26) {
              return {
                action: "editor-split",
                dstGroupIdx: gIdx,
                splitDir: "left",
                dropzone: { left: Math.round(r.left + 2), top: Math.round(r.top + 2), width: Math.round(r.width / 2 - 4), height: Math.round(r.height - 4) }
              };
            }
            if (relX >= 0.74) {
              return {
                action: "editor-split",
                dstGroupIdx: gIdx,
                splitDir: "right",
                dropzone: { left: Math.round(r.left + r.width / 2 + 2), top: Math.round(r.top + 2), width: Math.round(r.width / 2 - 4), height: Math.round(r.height - 4) }
              };
            }
            if (drag.kind === "explorer-file" || gIdx !== drag.srcGroupIdx) {
              return {
                action: "editor-center",
                dstGroupIdx: gIdx,
                dropzone: { left: Math.round(r.left + 2), top: Math.round(r.top + 2), width: Math.round(r.width - 4), height: Math.round(r.height - 4) }
              };
            }
          }
        }
        return null;
      }

      if (drag.kind === "panel-tab") {
        const bar = document.querySelector(".wb-panel .panel-tabs");
        if (!bar) return null;
        const br = bar.getBoundingClientRect();
        if (cy >= br.top - 24 && cy <= br.bottom + 24) {
          const tabs = Array.from(bar.querySelectorAll(".panel-tab"));
          const slot = computeHorizontalInsertSlot(tabs, cx, br);
          return {
            action: "panel-reorder",
            insertIdx: slot.index,
            indicator: { left: slot.x - 1, top: slot.top, width: 2, height: slot.height }
          };
        }
      }

      if (drag.kind === "term-tab") {
        const side = document.getElementById("term-tabs-sidebar");
        if (side) {
          const sr = side.getBoundingClientRect();
          if (cx >= sr.left - 16 && cx <= sr.right + 16 && cy >= sr.top - 16 && cy <= sr.bottom + 16) {
            const rows = Array.from(side.querySelectorAll(".term-tab-item"));
            const slot = computeVerticalInsertSlot(rows, cy, sr);
            return {
              action: "term-reorder",
              insertIdx: slot.index,
              indicator: { left: slot.left, top: slot.y - 1, width: slot.width, height: 2 }
            };
          }
        }
        const panes = document.getElementById("terminal-panes-wrap");
        if (panes) {
          const pr = panes.getBoundingClientRect();
          if (cx >= pr.left && cx <= pr.right && cy >= pr.top && cy <= pr.bottom && drag.termId !== S.activeTermId) {
            return {
              action: "term-split",
              dropzone: { left: Math.round(pr.left + pr.width / 2), top: Math.round(pr.top + 2), width: Math.round(pr.width / 2 - 2), height: Math.round(pr.height - 4) }
            };
          }
        }
      }

      if (drag.kind === "act-item") {
        const topCol = document.querySelector("#wb-activitybar .ab-top");
        if (!topCol) return null;
        const tr = topCol.getBoundingClientRect();
        if (cx >= tr.left - 32 && cx <= tr.right + 32 && cy >= tr.top - 16 && cy <= tr.bottom + 24) {
          const items = Array.from(topCol.querySelectorAll(".ab-item[data-act]"));
          const slot = computeVerticalInsertSlot(items, cy, tr);
          return {
            action: "act-reorder",
            insertIdx: slot.index,
            indicator: { left: slot.left, top: slot.y - 1, width: slot.width, height: 2 }
          };
        }
      }

      if (drag.kind === "aux-tab") {
        const bar = document.querySelector("#wb-auxbar .vs-aux-composite-tabs");
        if (!bar) return null;
        const br = bar.getBoundingClientRect();
        if (cy >= br.top - 24 && cy <= br.bottom + 24) {
          const items = Array.from(bar.querySelectorAll(".vs-aux-tab[data-aux-mode]"));
          const slot = computeHorizontalInsertSlot(items, cx, br);
          return {
            action: "aux-reorder",
            insertIdx: slot.index,
            indicator: { left: slot.x - 1, top: slot.top, width: 2, height: slot.height }
          };
        }
      }

      return null;
    }

    function renderDragOverlay(cx, cy, target) {
      const layer = ensureDndLayer();
      let html = `
        <div class="wb-dnd-ghost" style="left:${cx + 12}px;top:${cy + 10}px">
          ${drag.iconHtml || ""}
          <span style="overflow:hidden;text-overflow:ellipsis">${esc(drag.label)}</span>
        </div>
      `;
      if (target && target.indicator) {
        const ind = target.indicator;
        html += `<div class="wb-dnd-indicator" style="left:${ind.left}px;top:${ind.top}px;width:${ind.width}px;height:${ind.height}px"></div>`;
      }
      if (target && target.dropzone) {
        const dz = target.dropzone;
        html += `<div class="wb-dnd-dropzone" style="left:${dz.left}px;top:${dz.top}px;width:${dz.width}px;height:${dz.height}px"></div>`;
      }
      layer.innerHTML = html;
    }

    function onMove(ev) {
      if (!drag) return;
      if (typeof ev.buttons === "number" && (ev.buttons & 1) === 0) {
        onUp();
        return;
      }
      const dist = Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY);
      if (!drag.active) {
        if (dist < 4) return;
        drag.active = true;
        isItemDragging = true;
        if (window.getSelection) {
          try { window.getSelection().removeAllRanges(); } catch (_) {}
        }
        if (drag.el) drag.el.classList.add("wb-dnd-source-dim");
        document.body.classList.add("wb-is-dragging");
        syncLiveWebviewBounds();
      }
      ev.preventDefault();
      drag.target = evaluateDropTarget(ev.clientX, ev.clientY);
      renderDragOverlay(ev.clientX, ev.clientY, drag.target);
    }

    function reorderIdsArray(currentIds, movedId, insertIdx) {
      const arr = [...currentIds];
      const from = arr.indexOf(movedId);
      if (from < 0) return arr;
      if (insertIdx === from || insertIdx === from + 1) return arr;
      arr.splice(from, 1);
      const adj = insertIdx > from ? insertIdx - 1 : insertIdx;
      arr.splice(Math.max(0, Math.min(arr.length, adj)), 0, movedId);
      return arr;
    }

    function onUp() {
      if (!drag) return;
      const finished = drag;
      const wasActive = finished.active;
      const tgt = finished.target;
      cleanupDrag();
      if (!wasActive) return;

      suppressNextClickUntil = Date.now() + 90;
      if (!tgt) return;

      if (finished.kind === "ed-tab") {
        if (tgt.action === "editor-tabbar") {
          moveOrSplitEditorTab(finished.srcGroupIdx, finished.tabId, { dstGroupIdx: tgt.dstGroupIdx, insertIdx: tgt.insertIdx });
        } else if (tgt.action === "editor-split") {
          moveOrSplitEditorTab(finished.srcGroupIdx, finished.tabId, { dstGroupIdx: tgt.dstGroupIdx, splitDir: tgt.splitDir });
        } else if (tgt.action === "editor-center") {
          moveOrSplitEditorTab(finished.srcGroupIdx, finished.tabId, { dstGroupIdx: tgt.dstGroupIdx });
        }
      } else if (finished.kind === "explorer-file") {
        if (tgt.action === "editor-tabbar") {
          dropExplorerFileOnEditors(finished.filePath, { dstGroupIdx: tgt.dstGroupIdx, insertIdx: tgt.insertIdx });
        } else if (tgt.action === "editor-split") {
          dropExplorerFileOnEditors(finished.filePath, { dstGroupIdx: tgt.dstGroupIdx, splitDir: tgt.splitDir });
        } else if (tgt.action === "editor-center") {
          dropExplorerFileOnEditors(finished.filePath, { dstGroupIdx: tgt.dstGroupIdx });
        }
      } else if (finished.kind === "panel-tab" && tgt.action === "panel-reorder") {
        const curIds = Array.from(document.querySelectorAll(".wb-panel .panel-tab[data-ptab]")).map(el => el.dataset.ptab);
        S.panelTabOrder = reorderIdsArray(curIds, finished.panelId, tgt.insertIdx);
        S.activePanelTab = finished.panelId;
        try { localStorage.setItem("lcode_panel_order", JSON.stringify(S.panelTabOrder)); } catch (_) {}
        renderWorkbench();
      } else if (finished.kind === "term-tab") {
        if (tgt.action === "term-reorder") {
          const curIds = S.terminals.map(t => t.id);
          const nextIds = reorderIdsArray(curIds, finished.termId, tgt.insertIdx);
          S.terminals = nextIds.map(id => S.terminals.find(t => t.id === id)).filter(Boolean);
          renderPanelBody();
          bindTerminalPanelSashes();
        } else if (tgt.action === "term-split") {
          S.splitTermId = finished.termId;
          renderPanelBody();
          bindTerminalPanelSashes();
          if (window.LCodeTerminal && window.LCodeTerminal.attachSession) {
            window.LCodeTerminal.attachSession(S.activeTermId);
          }
        }
      } else if (finished.kind === "act-item" && tgt.action === "act-reorder") {
        const curIds = Array.from(document.querySelectorAll("#wb-activitybar .ab-top .ab-item[data-act]")).map(el => el.dataset.act);
        S.activityOrder = reorderIdsArray(curIds, finished.actId, tgt.insertIdx);
        try { localStorage.setItem("lcode_act_order", JSON.stringify(S.activityOrder)); } catch (_) {}
        renderWorkbench();
      } else if (finished.kind === "aux-tab" && tgt.action === "aux-reorder") {
        const curIds = Array.from(document.querySelectorAll("#wb-auxbar .vs-aux-tab[data-aux-mode]")).map(el => el.dataset.auxMode);
        S.auxTabOrder = reorderIdsArray(curIds, finished.auxMode, tgt.insertIdx);
        S.auxMode = finished.auxMode;
        try { localStorage.setItem("lcode_aux_order", JSON.stringify(S.auxTabOrder)); } catch (_) {}
        renderWorkbench();
      }
    }

    window.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      if (e.target.closest("[data-closetab], .tclose, .icon-btn, input, textarea, button, select, .sash-v, .sash-h")) return;

      const edTab = e.target.closest(".ed-tab[data-tabid]");
      if (edTab) {
        const gIdx = Number(edTab.dataset.gidx);
        const tabId = edTab.dataset.tabid;
        const grp = S.groups[gIdx];
        const tab = grp && grp.tabs.find(t => t.id === tabId);
        if (!tab) return;
        const iconHtml = tab.kind === "code" ? I.fileIcon(tab.title, false) : tab.kind === "welcome" ? I.logo : "";
        drag = { kind: "ed-tab", el: edTab, srcGroupIdx: gIdx, tabId, label: tab.title, iconHtml, startX: e.clientX, startY: e.clientY, active: false, target: null };
      } else {
        const pTab = e.target.closest(".panel-tab[data-ptab]");
        const termTab = e.target.closest(".term-tab-item[data-switchterm]");
        const actItem = e.target.closest("#wb-activitybar .ab-top .ab-item[data-act]");
        const auxTab = e.target.closest("#wb-auxbar .vs-aux-tab[data-aux-mode]");
        const expFile = e.target.closest("#wb-sidebar .tree-row[data-tpath][data-isdir='0']");

        if (pTab) {
          drag = { kind: "panel-tab", el: pTab, panelId: pTab.dataset.ptab, label: pTab.textContent.trim(), iconHtml: "", startX: e.clientX, startY: e.clientY, active: false, target: null };
        } else if (termTab) {
          drag = { kind: "term-tab", el: termTab, termId: termTab.dataset.switchterm, label: termTab.textContent.trim(), iconHtml: I.terminal, startX: e.clientX, startY: e.clientY, active: false, target: null };
        } else if (actItem) {
          drag = { kind: "act-item", el: actItem, actId: actItem.dataset.act, label: (actItem.getAttribute("title") || actItem.dataset.act).replace(/\s*\([^)]*\)$/, ""), iconHtml: "", startX: e.clientX, startY: e.clientY, active: false, target: null };
        } else if (auxTab) {
          drag = { kind: "aux-tab", el: auxTab, auxMode: auxTab.dataset.auxMode, label: (auxTab.getAttribute("title") || auxTab.dataset.auxMode).replace(/\s*\([^)]*\)$/, ""), iconHtml: "", startX: e.clientX, startY: e.clientY, active: false, target: null };
        } else if (expFile) {
          const fp = expFile.dataset.tpath;
          drag = { kind: "explorer-file", el: expFile, filePath: fp, label: fp.split("/").pop(), iconHtml: I.fileIcon(fp, false), startX: e.clientX, startY: e.clientY, active: false, target: null };
        }
      }

      if (drag) {
        e.preventDefault();
        if (window.getSelection) {
          try { window.getSelection().removeAllRanges(); } catch (_) {}
        }
        window.addEventListener("mousemove", onMove, true);
        window.addEventListener("mouseup", onUp, true);
        window.addEventListener("keydown", onEsc, true);
      }
    }, true);

    window.addEventListener("selectstart", (e) => {
      if (drag) e.preventDefault();
    }, true);

    window.addEventListener("dragstart", (e) => {
      if (drag) e.preventDefault();
    }, true);
  }

  const savedHot = sessionStorage.getItem("lcode_hot_count");
  if (savedHot) S.hotCount = Number(savedHot) || 0;
  const savedFile = sessionStorage.getItem("lcode_hot_file");
  if (savedFile) S.lastHotFile = savedFile;

  try {
    const cachedTheme = localStorage.getItem("lcode_cached_theme");
    if (cachedTheme) applyTheme(JSON.parse(cachedTheme));
  } catch (_) {}

  installUniversalDragAndDrop();
  renderWorkbench();
  connect();
})();
