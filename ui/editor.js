// editor.js - 100% From-Scratch Multi-Cursor Code Editor, Syntax/TextMate Tokenizer, Canvas Minimap, IntelliSense & Diff Editor
(function () {
  const instances = new Map(); // groupIdx -> EditorInstance
  const customGrammars = new Map(); // langId -> [{regex, tokenClass}]

  // Complete Lube Built-in & Plugin IntelliSense Dictionary
  const LUBE_DOCS = {
    imut: { kind: "keyword", sig: "imut name = expr", doc: "Declares a deeply immutable value binding." },
    mut: { kind: "keyword", sig: "mut name = expr", doc: "Declares a mutable value variable (preserves initial type)." },
    fn: { kind: "keyword", sig: "fn name(params): ReturnType { ... }", doc: "Declares a function, lambda, or live component (`fn Name() component`)." },
    component: { kind: "keyword", sig: "fn Name(props) component { ... }", doc: "Stateful reactive Lube component with handlers, `on` effects, and live view." },
    on: { kind: "keyword", sig: "on variable (old, new) { ... }", doc: "Reactive observer block triggered deterministically whenever a `mut` changes." },
    unsafe: { kind: "keyword", sig: "unsafe { ... }", doc: "Enables low-level raw pointer (`mem.Ptr`), C FFI (`ffi`), and raw FD operations." },
    spawn: { kind: "function", sig: "spawn(fn, args...): Isolate", doc: "Runs top-level `fn` on an OS thread in an isolated heap; join with `.join()`." },
    channel: { kind: "function", sig: "channel(capacity?): Channel", doc: "Creates an isolate communication queue with automatic deadlock detection." },
    hot_reload: { kind: "function", sig: "hot_reload(): str[]", doc: "Reloads modified `.lube` source files into the running VM while keeping `mut` state." },
    parallel_map: { kind: "function", sig: "parallel_map(xs: List, f: Function): List", doc: "Maps `f` across `xs` across all CPU cores, returning results in order." },
    read_file: { kind: "function", sig: "read_file(path: str): str", doc: "Reads an entire UTF-8 text file from disk." },
    write_file: { kind: "function", sig: "write_file(path: str, text: str)", doc: "Writes text to `path`, creating or replacing the file." },
    print: { kind: "function", sig: "print(values...)", doc: "Prints values separated by spaces followed by a newline." },
    Bytes: { kind: "type", sig: "Bytes(size_or_data?)", doc: "Copy-on-write byte buffer supporting `.pack()`, `.unpack()`, `.decode()`, `.hex()`." },
    Money: { kind: "type", sig: "m(amount, currency?): Money", doc: "Exact 64-bit decimal currency value with `.split()`, `.allocate()`, `.to()`." },
    fs: { kind: "module", sig: "import fs", doc: "Built-in file & directory plugin (`open`, `exists`, `is_dir`, `list_dir`, `make_dir`, `read_bytes`)." },
    net: { kind: "module", sig: "import net", doc: "Built-in non-blocking TCP/UDP socket plugin (`tcp_listen`, `tcp_connect`, `udp_open`, `poll`)." },
    gfx: { kind: "module", sig: "import gfx", doc: "Built-in 2D window, PNG, pixel drawing & gamepad controller plugin." },
    gfx3d: { kind: "module", sig: "import gfx3d", doc: "Built-in C99 Z-buffered 3D software renderer (`Vec3`, `Mat4`, `Camera`, `Mesh`, `Renderer`)." },
    web: { kind: "module", sig: "import web", doc: "Built-in live HTTP + WebSocket reactive component web server plugin." },
    sys: { kind: "module", sig: "import sys", doc: "Built-in OS/POSIX layer (`env`, `cwd`, `stat`, `run`, `spawn`, `pipe`, `mmap`, `kill`)." },
    ffi: { kind: "module", sig: "import ffi", doc: "Built-in dynamic C ABI FFI loader (`ffi.open`, `lib.fn`, `cfn.call`, `cstr`)." },
    mem: { kind: "module", sig: "import mem", doc: "Built-in raw memory, `Buffer`, `Slice`, `Arena`, `Struct`, and `Ptr` plugin." },
    sync: { kind: "module", sig: "import sync", doc: "Built-in cross-isolate `AtomicInt`, `Mutex`, `RwLock`, `CondVar`, `WaitGroup`, `SharedBuf`." },
    array: { kind: "module", sig: "import array as np", doc: "Built-in NumPy + Accelerate/OpenBLAS n-dimensional array & linear algebra plugin." },
    nn: { kind: "module", sig: "import nn", doc: "Built-in PyTorch-compatible autograd Tensor, neural layers, losses & Adam/SGD plugin." },
    learn: { kind: "module", sig: "import learn", doc: "Built-in scikit-learn-compatible ML models, trees, random forests, KMeans, PCA & metrics." },
    llm: { kind: "module", sig: "import llm", doc: "Built-in GGUF local LLM inference engine (Llama, Qwen, Mistral, Gemma, Phi-3)." },
    lcode_os: { kind: "module", sig: "import lcode_os", doc: "Native C99 Lube Code OS plugin (WKWebView, NSMenu, forkpty PTY, JSONC, WebSocket, Search)." }
  };

  const KEYWORDS = {
    lube: new Set(["imut", "mut", "fn", "component", "class", "extends", "constructor", "super", "this", "import", "package", "as", "unsafe", "and", "or", "not", "in", "is", "true", "false"]),
    lubeCtl: new Set(["if", "else", "while", "for", "return", "break", "continue", "try", "catch", "throw", "on", "when", "leave", "spawn"]),
    lubeTypes: new Set(["Number", "Bool", "str", "String", "List", "Object", "Map", "Range", "Function", "Bytes", "Money", "Channel", "Isolate", "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64"]),
    c: new Set(["static", "const", "struct", "typedef", "enum", "union", "inline", "extern", "volatile", "sizeof", "unsigned", "signed", "true", "false", "NULL"]),
    cCtl: new Set(["if", "else", "for", "while", "do", "switch", "case", "default", "return", "break", "continue", "goto", "#include", "#define", "#if", "#ifdef", "#ifndef", "#else", "#endif"]),
    cTypes: new Set(["void", "int", "char", "long", "short", "float", "double", "size_t", "ssize_t", "uint8_t", "uint16_t", "uint32_t", "uint64_t", "int32_t", "int64_t", "bool", "pid_t", "FILE", "DIR", "LubeValue", "LubeVM", "LubeAPI", "LubePlugin", "LubeType", "id", "SEL", "Class"]),
    js: new Set(["const", "let", "var", "function", "class", "extends", "new", "this", "super", "typeof", "instanceof", "in", "of", "true", "false", "null", "undefined", "async"]),
    jsCtl: new Set(["if", "else", "for", "while", "switch", "case", "default", "return", "break", "continue", "try", "catch", "finally", "throw", "await", "import", "export", "from"]),
    py: new Set(["def", "class", "lambda", "self", "True", "False", "None", "and", "or", "not", "in", "is", "global", "nonlocal"]),
    pyCtl: new Set(["if", "elif", "else", "for", "while", "return", "yield", "break", "continue", "try", "except", "finally", "raise", "with", "as", "import", "from", "pass", "async", "await"]),
    rs: new Set(["fn", "let", "mut", "const", "static", "struct", "enum", "impl", "trait", "pub", "mod", "use", "crate", "self", "Self", "unsafe", "true", "false", "where", "type"]),
    rsCtl: new Set(["if", "else", "match", "for", "while", "loop", "return", "break", "continue", "async", "await", "move"])
  };

  function esc(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  let cachedCharW = 0;
  let cachedCharKey = "";
  function measureCharWidth(fontSize) {
    const settings = (window.LCODE_STATE && window.LCODE_STATE.settings) || {};
    const fam = settings["editor.fontFamily"] || "Menlo, Monaco, 'Courier New', monospace";
    const weight = settings["editor.fontWeight"] || "normal";
    const aliasing = settings["workbench.fontAliasing"] || "auto";
    const key = `${fontSize}|${weight}|${fam}|${aliasing}`;
    if (cachedCharW > 0 && cachedCharKey === key) return cachedCharW;

    try {
      if (document && document.body) {
        const probe = document.createElement("span");
        probe.style.cssText = `position:fixed;left:-9999px;top:-9999px;visibility:hidden;white-space:pre;font-family:${fam};font-size:${fontSize}px;font-weight:${weight};font-variant-ligatures:none;`;
        probe.textContent = "MMMMMMMMMMMMMMMMMMMM";
        document.body.appendChild(probe);
        const w = probe.getBoundingClientRect().width / 20;
        probe.remove();
        if (w > 2) {
          cachedCharW = w;
          cachedCharKey = key;
          return cachedCharW;
        }
      }
    } catch (_) {}

    const c = document.createElement("canvas");
    const ctx = c.getContext("2d");
    ctx.font = `${weight} ${fontSize}px ${fam}`;
    cachedCharW = ctx.measureText("MMMMMMMMMM").width / 10;
    cachedCharKey = key;
    return cachedCharW || 7.8;
  }

  /* ---------------- Polyglot & TextMate Syntax Highlighter ---------------- */
  function highlightLine(line, langId, bracketColorsOn, stateObj) {
    if (!line) return "";
    if (langId === "markdown") {
      if (/^#{1,6}\s/.test(line)) return `<span class="tk-kw" style="font-weight:700">${esc(line)}</span>`;
      if (/^\s*[-*>]\s/.test(line)) return `<span class="tk-ctl">${esc(line)}</span>`;
      return esc(line).replace(/`([^`]+)`/g, `<span class="tk-str">\`$1\`</span>`);
    }

    let kws = KEYWORDS.js, ctls = KEYWORDS.jsCtl, typs = new Set();
    if (langId === "lube") { kws = KEYWORDS.lube; ctls = KEYWORDS.lubeCtl; typs = KEYWORDS.lubeTypes; }
    else if (langId === "c" || langId === "cpp") { kws = KEYWORDS.c; ctls = KEYWORDS.cCtl; typs = KEYWORDS.cTypes; }
    else if (langId === "python") { kws = KEYWORDS.py; ctls = KEYWORDS.pyCtl; }
    else if (langId === "rust") { kws = KEYWORDS.rs; ctls = KEYWORDS.rsCtl; }

    const isHashCommentLang = (langId === "lube" || langId === "python" || langId === "shellscript");
    let out = "";
    let i = 0;
    const n = line.length;
    let bDepth = (stateObj && stateObj.bDepth) || 0;

    while (i < n) {
      const ch = line[i];
      const next = i + 1 < n ? line[i + 1] : "";

      // Single-line comment
      if ((ch === "/" && next === "/") || (isHashCommentLang && ch === "#" && !(langId === "c" || langId === "cpp"))) {
        out += `<span class="tk-cmt">${esc(line.slice(i))}</span>`;
        break;
      }
      // Block comment on single line
      if (ch === "/" && next === "*") {
        const end = line.indexOf("*/", i + 2);
        if (end >= 0) {
          out += `<span class="tk-cmt">${esc(line.slice(i, end + 2))}</span>`;
          i = end + 2;
          continue;
        } else {
          out += `<span class="tk-cmt">${esc(line.slice(i))}</span>`;
          break;
        }
      }
      // C Preprocessor directive
      if ((langId === "c" || langId === "cpp") && ch === "#" && /^\s*#/.test(line.slice(0, i + 1))) {
        out += `<span class="tk-ctl">${esc(line.slice(i))}</span>`;
        break;
      }
      // Strings
      if (ch === '"' || ch === "'" || ch === "`") {
        let j = i + 1;
        while (j < n) {
          if (line[j] === "\\") { j += 2; continue; }
          if (line[j] === ch) { j++; break; }
          j++;
        }
        const sTok = line.slice(i, j);
        if (langId === "json" && /^\s*:/.test(line.slice(j))) {
          out += `<span class="tk-var">${esc(sTok)}</span>`;
        } else {
          out += `<span class="tk-str">${esc(sTok)}</span>`;
        }
        i = j;
        continue;
      }
      // Numbers
      if ((ch >= "0" && ch <= "9") && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
        let j = i + 1;
        while (j < n && /[0-9a-fA-FxXoObB._eE+-]/.test(line[j])) j++;
        out += `<span class="tk-num">${esc(line.slice(i, j))}</span>`;
        i = j;
        continue;
      }
      // Identifiers & Keywords
      if (/[A-Za-z_$]/.test(ch)) {
        let j = i + 1;
        while (j < n && /[A-Za-z0-9_$]/.test(line[j])) j++;
        const word = line.slice(i, j);
        const after = line.slice(j);
        if (ctls.has(word)) out += `<span class="tk-ctl">${esc(word)}</span>`;
        else if (kws.has(word)) out += `<span class="tk-kw">${esc(word)}</span>`;
        else if (typs.has(word) || /^[A-Z][A-Za-z0-9_]*$/.test(word)) out += `<span class="tk-typ">${esc(word)}</span>`;
        else if (/^\s*\(/.test(after)) out += `<span class="tk-fn">${esc(word)}</span>`;
        else out += `<span class="tk-var">${esc(word)}</span>`;
        i = j;
        continue;
      }
      // Rainbow Brackets
      if (bracketColorsOn && "([{".includes(ch)) {
        const cls = "tk-br" + (Math.abs(bDepth) % 3);
        bDepth++;
        out += `<span class="${cls}">${ch}</span>`;
        i++;
        continue;
      }
      if (bracketColorsOn && ")]}".includes(ch)) {
        bDepth = Math.max(0, bDepth - 1);
        const cls = "tk-br" + (Math.abs(bDepth) % 3);
        out += `<span class="${cls}">${ch}</span>`;
        i++;
        continue;
      }
      out += esc(ch);
      i++;
    }
    if (stateObj) stateObj.bDepth = bDepth;
    return out;
  }

  /* ---------------- LCS Line Diff for Side-by-Side Diff Editor ---------------- */
  function computeLineDiff(origText, modText) {
    const a = (origText || "").split("\n");
    const b = (modText || "").split("\n");
    if (a.length * b.length > 2500000) {
      // Linear fallback for huge files
      const max = Math.max(a.length, b.length);
      const rows = [];
      for (let i = 0; i < max; i++) {
        const same = a[i] === b[i];
        rows.push({
          lNum: i < a.length ? i + 1 : "",
          lTxt: i < a.length ? a[i] : "",
          lKind: same ? "" : (i < a.length ? "del" : "pad"),
          rNum: i < b.length ? i + 1 : "",
          rTxt: i < b.length ? b[i] : "",
          rKind: same ? "" : (i < b.length ? "ins" : "pad")
        });
      }
      return rows;
    }
    // Prefix/suffix trim + Myers/DP table
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length - 1, endB = b.length - 1;
    while (endA >= start && endB >= start && a[endA] === b[endB]) { endA--; endB--; }

    const rows = [];
    for (let i = 0; i < start; i++) {
      rows.push({ lNum: i + 1, lTxt: a[i], lKind: "", rNum: i + 1, rTxt: b[i], rKind: "" });
    }

    const ma = a.slice(start, endA + 1);
    const mb = b.slice(start, endB + 1);
    const M = ma.length, N = mb.length;
    const dp = Array.from({ length: M + 1 }, () => new Int32Array(N + 1));
    for (let i = M - 1; i >= 0; i--) {
      for (let j = N - 1; j >= 0; j--) {
        dp[i][j] = ma[i] === mb[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < M || j < N) {
      if (i < M && j < N && ma[i] === mb[j]) {
        rows.push({ lNum: start + i + 1, lTxt: ma[i], lKind: "", rNum: start + j + 1, rTxt: mb[j], rKind: "" });
        i++; j++;
      } else if (j < N && (i === M || dp[i][j + 1] >= dp[i + 1][j])) {
        rows.push({ lNum: "", lTxt: "", lKind: "pad", rNum: start + j + 1, rTxt: mb[j], rKind: "ins" });
        j++;
      } else {
        rows.push({ lNum: start + i + 1, lTxt: ma[i], lKind: "del", rNum: "", rTxt: "", rKind: "pad" });
        i++;
      }
    }

    const tailLen = a.length - 1 - endA;
    for (let k = 1; k <= tailLen; k++) {
      rows.push({ lNum: endA + k + 1, lTxt: a[endA + k], lKind: "", rNum: endB + k + 1, rTxt: b[endB + k], rKind: "" });
    }
    return rows;
  }

  function mountDiffEditor(container, tab) {
    const d = tab.diffData || { original: "", modified: "", file: tab.path || "" };
    const lang = window.LCODE_ICONS.languageForFile(d.file || tab.title).id;
    const rows = computeLineDiff(d.original, d.modified);
    let leftHtml = "", rightHtml = "";
    for (const r of rows) {
      leftHtml += `<div class="diff-line ${r.lKind}"><span class="diff-ln">${r.lNum}</span><span>${highlightLine(r.lTxt, lang, true)}</span></div>`;
      rightHtml += `<div class="diff-line ${r.rKind}"><span class="diff-ln">${r.rNum}</span><span>${highlightLine(r.rTxt, lang, true)}</span></div>`;
    }
    const ratio = typeof tab.diffSplitRatio === "number" ? tab.diffSplitRatio : 0.5;
    container.innerHTML = `
      <div class="diff-container">
        <div class="diff-pane" id="diff-left" style="flex:${ratio} 1 0%">${leftHtml}</div>
        <div class="sash-v diff-sash" title="Drag to resize diff panes (double-click to reset)"></div>
        <div class="diff-pane" id="diff-right" style="flex:${1 - ratio} 1 0%;border-right:none">${rightHtml}</div>
      </div>
    `;
    const wrap = container.querySelector(".diff-container");
    const lp = container.querySelector("#diff-left");
    const rp = container.querySelector("#diff-right");
    const sash = container.querySelector(".diff-sash");
    let syncing = false;
    lp.onscroll = () => { if (!syncing) { syncing = true; rp.scrollTop = lp.scrollTop; rp.scrollLeft = lp.scrollLeft; syncing = false; } };
    rp.onscroll = () => { if (!syncing) { syncing = true; lp.scrollTop = rp.scrollTop; lp.scrollLeft = rp.scrollLeft; syncing = false; } };

    if (sash && wrap) {
      sash.onmousedown = (e) => {
        e.preventDefault();
        sash.classList.add("dragging");
        document.body.classList.add("sash-dragging-v");
        const onMove = (ev) => {
          const rect = wrap.getBoundingClientRect();
          if (rect.width < 120) return;
          const r = Math.max(0.15, Math.min(0.85, (ev.clientX - rect.left) / rect.width));
          tab.diffSplitRatio = r;
          lp.style.flex = `${r} 1 0%`;
          rp.style.flex = `${1 - r} 1 0%`;
        };
        const onUp = () => {
          sash.classList.remove("dragging");
          document.body.classList.remove("sash-dragging-v");
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      };
      sash.ondblclick = () => {
        tab.diffSplitRatio = 0.5;
        lp.style.flex = "0.5 1 0%";
        rp.style.flex = "0.5 1 0%";
      };
    }
  }

  /* ---------------- Full Multi-Cursor Editor Instance ---------------- */
  class CodeEditorInstance {
    constructor(container, group, tab, groupIdx) {
      this.container = container;
      this.group = group;
      this.tab = tab;
      this.groupIdx = groupIdx;
      this.S = window.LCODE_STATE;
      this.buf = this.S.buffers[tab.path];
      this.lines = (this.buf.content || "").split("\n");
      if (!this.buf.selections || this.buf.selections.length === 0) {
        const c = this.buf.cursor || { line: 1, col: 1 };
        this.buf.selections = [{ aLine: c.line, aCol: c.col, hLine: c.line, hCol: c.col }];
      }
      this.folded = new Set(); // line numbers (1-indexed) whose blocks are collapsed
      this.visibleLines = [];  // mapped 1-indexed source lines
      this.findOpen = false;
      this.replaceOpen = false;
      this.findQuery = "";
      this.replaceQuery = "";
      this.findCase = false;
      this.findRegex = false;
      this.findMatches = []; // [{line, startCol, endCol}]
      this.findIdx = 0;
      this.suggest = null; // { items, idx, wordStartCol, line }
      this.hover = null;
      this.autoSaveTimer = null;

      this.fontSize = Number(this.S.settings["editor.fontSize"] || 13);
      this.lineH = Number(this.S.settings["editor.lineHeight"] || 20);
      this.charW = measureCharWidth(this.fontSize);

      this.buildDOM();
      if (this.buf.binary || !this.scroller) return;
      this.rebuildVisibleMap();
      this.scroller.scrollTop = this.buf.scrollTop || 0;
      this.renderViewport();
      this.drawMinimap();
    }

    buildDOM() {
      if (this.buf.binary) {
        const lowerP = String(this.buf.path || "").toLowerCase();
        if (this.buf.fullPath && /\.(png|jpe?g|gif|webp|ico|bmp)$/.test(lowerP)) {
          const imgSrc = `/api/ext-webview-file?path=${encodeURIComponent(this.buf.fullPath)}`;
          this.container.innerHTML = `
            <div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;overflow:auto;padding:24px;background:var(--editor-background)">
              <img src="${esc(imgSrc)}" alt="${esc(this.buf.path)}" style="max-width:90%;max-height:82%;object-fit:contain;border-radius:4px;box-shadow:0 8px 28px rgba(0,0,0,0.45);background-image:linear-gradient(45deg,rgba(128,128,128,0.14) 25%,transparent 25%),linear-gradient(-45deg,rgba(128,128,128,0.14) 25%,transparent 25%),linear-gradient(45deg,transparent 75%,rgba(128,128,128,0.14) 75%),linear-gradient(-45deg,transparent 75%,rgba(128,128,128,0.14) 75%);background-size:16px 16px;background-position:0 0,0 8px,8px -8px,-8px 0" />
              <div style="font-size:12px;opacity:0.68;font-family:var(--vscode-mono)">${esc(this.buf.path)}</div>
            </div>
          `;
          return;
        }
        const hexPairs = (this.buf.hex || "").match(/.{1,2}/g) || [];
        let rows = "";
        for (let i = 0; i < hexPairs.length; i += 16) {
          const slice = hexPairs.slice(i, i + 16);
          rows += `${i.toString(16).padStart(8, "0")}  ${slice.join(" ").padEnd(48, " ")}\n`;
        }
        this.container.innerHTML = `<div style="padding:18px 24px;font-family:var(--vscode-mono);font-size:12.5px;overflow:auto;height:100%"><div style="opacity:0.7;margin-bottom:10px">Binary File Hex Preview (${esc(this.buf.path)})</div><pre>${esc(rows || "[Binary asset]")}</pre></div>`;
        return;
      }

      const mmEnabled = this.S.settings["editor.minimap.enabled"] !== false;
      this.container.innerHTML = `
        <div class="lce-root">
          <textarea class="lce-hidden-input" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"></textarea>
          <div class="lce-scroller" tabindex="0">
            <div class="lce-canvas-spacer">
              <div class="lce-viewport"></div>
            </div>
          </div>
          ${mmEnabled ? `
            <div class="lce-minimap">
              <canvas></canvas>
              <div class="lce-mm-slider"></div>
            </div>
          ` : ""}
          <div class="lce-widgets"></div>
        </div>
      `;
      this.root = this.container.querySelector(".lce-root");
      this.textarea = this.container.querySelector(".lce-hidden-input");
      this.scroller = this.container.querySelector(".lce-scroller");
      this.spacer = this.container.querySelector(".lce-canvas-spacer");
      this.viewport = this.container.querySelector(".lce-viewport");
      this.mmWrap = this.container.querySelector(".lce-minimap");
      this.mmCanvas = this.mmWrap ? this.mmWrap.querySelector("canvas") : null;
      this.mmSlider = this.mmWrap ? this.mmWrap.querySelector(".lce-mm-slider") : null;
      this.widgetsEl = this.container.querySelector(".lce-widgets");

      this.bindEvents();
    }

    foldEndFor(line1) {
      const txt = this.lines[line1 - 1] || "";
      if (!txt.trim() || (!txt.trim().endsWith("{") && !txt.trim().endsWith(":"))) return -1;
      const baseIndent = txt.match(/^\s*/)[0].length;
      let end = line1;
      for (let k = line1 + 1; k <= this.lines.length; k++) {
        const lk = this.lines[k - 1];
        if (!lk.trim()) continue;
        const ind = lk.match(/^\s*/)[0].length;
        if (ind > baseIndent) end = k;
        else break;
      }
      return end > line1 ? end : -1;
    }

    rebuildVisibleMap() {
      this.visibleLines = [];
      let ln = 1;
      while (ln <= this.lines.length) {
        this.visibleLines.push(ln);
        if (this.folded.has(ln)) {
          const end = this.foldEndFor(ln);
          if (end > ln) { ln = end + 1; continue; }
        }
        ln++;
      }
      if (this.spacer) {
        this.spacer.style.height = (this.visibleLines.length * this.lineH + 140) + "px";
      }
    }

    clampPos(line, col) {
      const l = Math.max(1, Math.min(this.lines.length, line));
      const maxC = (this.lines[l - 1] || "").length + 1;
      return { line: l, col: Math.max(1, Math.min(maxC, col)) };
    }

    primarySel() {
      return this.buf.selections[this.buf.selections.length - 1];
    }

    syncPrimaryCursor() {
      const p = this.primarySel();
      this.buf.cursor = { line: p.hLine, col: p.hCol };
      const sb = document.getElementById("wb-statusbar");
      if (sb && window.lcodeRender) {
        // Lightweight status bar cursor update
        const items = sb.querySelectorAll(".sb-right .sb-item");
        if (items[0]) {
          const extra = this.buf.selections.length > 1 ? ` (${this.buf.selections.length} cursors)` : "";
          items[0].textContent = `Ln ${p.hLine}, Col ${p.hCol}${extra}`;
        }
      }
      if (window.lcodeSchedulePersistSession) window.lcodeSchedulePersistSession(260);
    }

    pushUndo() {
      this.buf.undoStack = this.buf.undoStack || [];
      const snap = {
        content: this.lines.join("\n"),
        selections: JSON.parse(JSON.stringify(this.buf.selections))
      };
      const last = this.buf.undoStack[this.buf.undoStack.length - 1];
      if (!last || last.content !== snap.content) {
        this.buf.undoStack.push(snap);
        if (this.buf.undoStack.length > 200) this.buf.undoStack.shift();
      }
      this.buf.redoStack = [];
    }

    commitEdit(triggerSuggest = false) {
      this.buf.content = this.lines.join("\n");
      const dirty = this.buf.content !== this.buf.savedContent;
      if (this.tab.dirty !== dirty) {
        this.tab.dirty = dirty;
        this.tab.preview = false;
        const tabEl = document.querySelector(`.ed-tab[data-gidx="${this.groupIdx}"][data-tabid="${CSS.escape(this.tab.id)}"] .tclose`);
        if (tabEl) tabEl.innerHTML = dirty ? `<span class="dirty-dot"></span>` : window.LCODE_ICONS.close;
      }
      this.rebuildVisibleMap();
      if (this.findOpen && this.findQuery) this.computeFindMatches();
      this.syncPrimaryCursor();
      this.renderViewport();
      this.drawMinimap();

      if (triggerSuggest) this.updateAutocomplete();
      else if (this.suggest) { this.suggest = null; this.renderWidgets(); }

      if (this.S.settings["files.autoSave"] === "afterDelay" && !this.tab.path.startsWith("Untitled-")) {
        clearTimeout(this.autoSaveTimer);
        this.autoSaveTimer = setTimeout(() => {
          window.lcodeRpc("fs.write", { path: this.tab.path, content: this.buf.content }).then(() => {
            this.buf.savedContent = this.buf.content;
            this.tab.dirty = false;
          }).catch(() => {});
        }, Number(this.S.settings["files.autoSaveDelay"] || 1000));
      }
    }

    posToOffset(line, col) {
      let off = 0;
      for (let i = 0; i < line - 1; i++) off += this.lines[i].length + 1;
      return off + (col - 1);
    }

    offsetToPos(off) {
      let rem = Math.max(0, off);
      for (let i = 0; i < this.lines.length; i++) {
        const len = this.lines[i].length;
        if (rem <= len) return { line: i + 1, col: rem + 1 };
        rem -= (len + 1);
      }
      const last = this.lines.length;
      return { line: last, col: this.lines[last - 1].length + 1 };
    }

    insertTextAtCursors(text) {
      this.pushUndo();
      const pairs = { "(": ")", "[": "]", "{": "}", '"': '"', "'": "'", "`": "`" };
      const autoClose = this.S.settings["editor.autoClosingBrackets"] !== "never";

      // Work in character offsets sorted descending so edits shift cleanly
      let full = this.lines.join("\n");
      const items = this.buf.selections.map((s, idx) => {
        const a = this.posToOffset(s.aLine, s.aCol);
        const h = this.posToOffset(s.hLine, s.hCol);
        return { idx, start: Math.min(a, h), end: Math.max(a, h) };
      }).sort((x, y) => y.start - x.start);

      const newOffsets = new Array(items.length);
      for (const it of items) {
        let rep = text;
        let cursorDelta = text.length;

        if (autoClose && text.length === 1) {
          const nextCh = full[it.end] || "";
          if (")]}'\"".includes(text) && it.start === it.end && nextCh === text) {
            // Skip over existing closing delimiter
            rep = "";
            cursorDelta = 1;
          } else if (pairs[text]) {
            if (it.start !== it.end) {
              const selTxt = full.slice(it.start, it.end);
              rep = text + selTxt + pairs[text];
              cursorDelta = rep.length;
            } else if (!/[A-Za-z0-9_]/.test(nextCh)) {
              rep = text + pairs[text];
              cursorDelta = 1;
            }
          }
        }

        const delta = rep.length - (it.end - it.start);
        full = full.slice(0, it.start) + rep + full.slice(it.end);
        newOffsets[it.idx] = it.start + cursorDelta;
        // Shift already-recorded offsets that were strictly after this edit
        for (let k = 0; k < newOffsets.length; k++) {
          if (k !== it.idx && newOffsets[k] != null && newOffsets[k] > it.start) {
            newOffsets[k] += delta;
          }
        }
      }

      this.lines = full.split("\n");
      this.buf.selections = newOffsets.map(off => {
        const p = this.offsetToPos(off);
        return { aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col };
      });
      this.commitEdit(/^[A-Za-z0-9_.$]$/.test(text));
      this.ensurePrimaryVisible();
    }

    deleteAtCursors(backward = true) {
      this.pushUndo();
      let full = this.lines.join("\n");
      const items = this.buf.selections.map((s, idx) => {
        const a = this.posToOffset(s.aLine, s.aCol);
        const h = this.posToOffset(s.hLine, s.hCol);
        return { idx, start: Math.min(a, h), end: Math.max(a, h) };
      }).sort((x, y) => y.start - x.start);

      const newOffsets = new Array(items.length);
      for (const it of items) {
        let s = it.start, e = it.end;
        if (s === e) {
          if (backward && s > 0) s--;
          else if (!backward && e < full.length) e++;
        }
        const delta = -(e - s);
        full = full.slice(0, s) + full.slice(e);
        newOffsets[it.idx] = s;
        for (let k = 0; k < newOffsets.length; k++) {
          if (k !== it.idx && newOffsets[k] != null && newOffsets[k] > s) newOffsets[k] += delta;
        }
      }
      this.lines = full.split("\n");
      this.buf.selections = newOffsets.map(off => {
        const p = this.offsetToPos(off);
        return { aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col };
      });
      this.commitEdit(false);
    }

    insertNewlineWithIndent() {
      const tabSz = Number(this.S.settings["editor.tabSize"] || 2);
      const padUnit = " ".repeat(tabSz);
      const p = this.primarySel();
      const curLine = this.lines[p.hLine - 1] || "";
      const indent = (curLine.match(/^\s*/) || [""])[0];
      const before = curLine.slice(0, p.hCol - 1).trim();
      const after = curLine.slice(p.hCol - 1).trim();
      if ((before.endsWith("{") && after.startsWith("}")) || (before.endsWith("[") && after.startsWith("]"))) {
        this.pushUndo();
        const off = this.posToOffset(p.hLine, p.hCol);
        let full = this.lines.join("\n");
        const ins = "\n" + indent + padUnit + "\n" + indent;
        full = full.slice(0, off) + ins + full.slice(off);
        this.lines = full.split("\n");
        const np = this.offsetToPos(off + 1 + indent.length + padUnit.length);
        this.buf.selections = [{ aLine: np.line, aCol: np.col, hLine: np.line, hCol: np.col }];
        this.commitEdit(false);
        this.ensurePrimaryVisible();
        return;
      }
      const extra = (before.endsWith("{") || before.endsWith(":")) ? padUnit : "";
      this.insertTextAtCursors("\n" + indent + extra);
    }

    updateAutocomplete() {
      const p = this.primarySel();
      const lineTxt = this.lines[p.hLine - 1] || "";
      const prefixMatch = lineTxt.slice(0, p.hCol - 1).match(/([A-Za-z_][A-Za-z0-9_]*)$/);
      if (!prefixMatch || prefixMatch[1].length < 1) {
        this.suggest = null;
        this.renderWidgets();
        return;
      }
      const word = prefixMatch[1];
      const low = word.toLowerCase();
      const seen = new Set();
      const candidates = [];

      for (const [k, info] of Object.entries(LUBE_DOCS)) {
        if (k.toLowerCase().startsWith(low) && k !== word) {
          seen.add(k);
          candidates.push({ label: k, kind: info.kind, detail: info.sig, doc: info.doc });
        }
      }
      // Harvest identifiers from current buffer
      const words = this.buf.content.match(/\b[A-Za-z_][A-Za-z0-9_]{2,}\b/g) || [];
      for (const w of words) {
        if (!seen.has(w) && w !== word && w.toLowerCase().startsWith(low)) {
          seen.add(w);
          candidates.push({ label: w, kind: "symbol", detail: "workspace" });
          if (candidates.length >= 25) break;
        }
      }

      if (candidates.length === 0) {
        this.suggest = null;
      } else {
        this.suggest = {
          items: candidates.slice(0, 18),
          idx: 0,
          line: p.hLine,
          wordStartCol: p.hCol - word.length
        };
      }
      this.renderWidgets();
    }

    acceptSuggestion(item) {
      if (!this.suggest || !item) return;
      const s = this.suggest;
      const p = this.primarySel();
      this.buf.selections[this.buf.selections.length - 1] = {
        aLine: s.line, aCol: s.wordStartCol, hLine: p.hLine, hCol: p.hCol
      };
      this.suggest = null;
      this.insertTextAtCursors(item.label);
    }

    execEditorCommand(cmd) {
      const tabSz = Number(this.S.settings["editor.tabSize"] || 2);
      const pad = " ".repeat(tabSz);
      switch (cmd) {
        case "undo":
          if (this.buf.undoStack && this.buf.undoStack.length > 0) {
            this.buf.redoStack.push({ content: this.lines.join("\n"), selections: JSON.parse(JSON.stringify(this.buf.selections)) });
            const prev = this.buf.undoStack.pop();
            this.lines = prev.content.split("\n");
            this.buf.selections = prev.selections;
            this.commitEdit(false);
          }
          return true;
        case "redo":
          if (this.buf.redoStack && this.buf.redoStack.length > 0) {
            this.buf.undoStack.push({ content: this.lines.join("\n"), selections: JSON.parse(JSON.stringify(this.buf.selections)) });
            const nxt = this.buf.redoStack.pop();
            this.lines = nxt.content.split("\n");
            this.buf.selections = nxt.selections;
            this.commitEdit(false);
          }
          return true;
        case "editor.action.selectAll":
          this.buf.selections = [{ aLine: 1, aCol: 1, hLine: this.lines.length, hCol: this.lines[this.lines.length - 1].length + 1 }];
          this.syncPrimaryCursor();
          this.renderViewport();
          return true;
        case "actions.find":
          this.findOpen = true;
          this.openFindWithSelection();
          return true;
        case "editor.action.startFindReplaceAction":
          this.findOpen = true;
          this.replaceOpen = true;
          this.openFindWithSelection();
          return true;
        case "editor.action.commentLine": {
          this.pushUndo();
          const cmt = (this.buf.language.id === "python" || this.buf.language.id === "shellscript") ? "# " : "// ";
          const touched = new Set();
          for (const s of this.buf.selections) {
            const lo = Math.min(s.aLine, s.hLine), hi = Math.max(s.aLine, s.hLine);
            for (let l = lo; l <= hi; l++) touched.add(l);
          }
          const allCommented = [...touched].every(l => this.lines[l - 1].trimStart().startsWith(cmt.trim()));
          for (const l of touched) {
            if (allCommented) {
              this.lines[l - 1] = this.lines[l - 1].replace(new RegExp("^(\\s*)" + cmt.trim() + "\\s?"), "$1");
            } else {
              this.lines[l - 1] = cmt + this.lines[l - 1];
            }
          }
          this.commitEdit(false);
          return true;
        }
        case "editor.action.addSelectionToNextFindMatch": {
          const p = this.primarySel();
          if (p.aLine === p.hLine && p.aCol === p.hCol) {
            // Expand to word under cursor
            const ln = this.lines[p.hLine - 1] || "";
            let l = p.hCol - 1, r = p.hCol - 1;
            while (l > 0 && /\w/.test(ln[l - 1])) l--;
            while (r < ln.length && /\w/.test(ln[r])) r++;
            if (r > l) {
              p.aCol = l + 1; p.hCol = r + 1;
              this.renderViewport();
            }
            return true;
          }
          const a = this.posToOffset(p.aLine, p.aCol), h = this.posToOffset(p.hLine, p.hCol);
          const full = this.lines.join("\n");
          const needle = full.slice(Math.min(a, h), Math.max(a, h));
          if (!needle) return true;
          let nextIdx = full.indexOf(needle, Math.max(a, h));
          if (nextIdx < 0) nextIdx = full.indexOf(needle, 0);
          if (nextIdx >= 0) {
            const sp = this.offsetToPos(nextIdx);
            const ep = this.offsetToPos(nextIdx + needle.length);
            if (!this.buf.selections.some(s => s.aLine === sp.line && s.aCol === sp.col)) {
              this.buf.selections.push({ aLine: sp.line, aCol: sp.col, hLine: ep.line, hCol: ep.col });
              this.syncPrimaryCursor();
              this.ensurePrimaryVisible();
              this.renderViewport();
            }
          }
          return true;
        }
        case "editor.action.selectHighlights": {
          const p = this.primarySel();
          const a = this.posToOffset(p.aLine, p.aCol), h = this.posToOffset(p.hLine, p.hCol);
          const full = this.lines.join("\n");
          let needle = full.slice(Math.min(a, h), Math.max(a, h));
          if (!needle) {
            const ln = this.lines[p.hLine - 1] || "";
            let l = p.hCol - 1, r = p.hCol - 1;
            while (l > 0 && /\w/.test(ln[l - 1])) l--;
            while (r < ln.length && /\w/.test(ln[r])) r++;
            needle = ln.slice(l, r);
          }
          if (!needle) return true;
          const sels = [];
          let pos = 0;
          while ((pos = full.indexOf(needle, pos)) >= 0) {
            const sp = this.offsetToPos(pos);
            const ep = this.offsetToPos(pos + needle.length);
            sels.push({ aLine: sp.line, aCol: sp.col, hLine: ep.line, hCol: ep.col });
            pos += needle.length;
          }
          if (sels.length) {
            this.buf.selections = sels;
            this.syncPrimaryCursor();
            this.renderViewport();
          }
          return true;
        }
        case "editor.action.insertCursorAbove": {
          const top = this.buf.selections.reduce((m, s) => s.hLine < m.hLine ? s : m, this.primarySel());
          if (top.hLine > 1) {
            const np = this.clampPos(top.hLine - 1, top.hCol);
            this.buf.selections.push({ aLine: np.line, aCol: np.col, hLine: np.line, hCol: np.col });
            this.syncPrimaryCursor();
            this.renderViewport();
          }
          return true;
        }
        case "editor.action.insertCursorBelow": {
          const bot = this.buf.selections.reduce((m, s) => s.hLine > m.hLine ? s : m, this.primarySel());
          if (bot.hLine < this.lines.length) {
            const np = this.clampPos(bot.hLine + 1, bot.hCol);
            this.buf.selections.push({ aLine: np.line, aCol: np.col, hLine: np.line, hCol: np.col });
            this.syncPrimaryCursor();
            this.renderViewport();
          }
          return true;
        }
        case "editor.action.insertCursorAtEndOfEachLineSelected": {
          const p = this.primarySel();
          const lo = Math.min(p.aLine, p.hLine), hi = Math.max(p.aLine, p.hLine);
          const sels = [];
          for (let l = lo; l <= hi; l++) {
            const c = this.lines[l - 1].length + 1;
            sels.push({ aLine: l, aCol: c, hLine: l, hCol: c });
          }
          this.buf.selections = sels;
          this.syncPrimaryCursor();
          this.renderViewport();
          return true;
        }
        case "editor.action.moveLinesUpAction": {
          const p = this.primarySel();
          if (p.hLine > 1) {
            this.pushUndo();
            const l = p.hLine - 1;
            const tmp = this.lines[l - 1];
            this.lines[l - 1] = this.lines[l];
            this.lines[l] = tmp;
            p.aLine = p.hLine = l;
            this.commitEdit(false);
          }
          return true;
        }
        case "editor.action.moveLinesDownAction": {
          const p = this.primarySel();
          if (p.hLine < this.lines.length) {
            this.pushUndo();
            const l = p.hLine - 1;
            const tmp = this.lines[l + 1];
            this.lines[l + 1] = this.lines[l];
            this.lines[l] = tmp;
            p.aLine = p.hLine = l + 2;
            this.commitEdit(false);
          }
          return true;
        }
        case "editor.action.copyLinesDownAction": {
          this.pushUndo();
          const p = this.primarySel();
          this.lines.splice(p.hLine, 0, this.lines[p.hLine - 1]);
          p.aLine = p.hLine = p.hLine + 1;
          this.commitEdit(false);
          return true;
        }
        case "editor.action.copyLinesUpAction": {
          this.pushUndo();
          const p = this.primarySel();
          this.lines.splice(p.hLine - 1, 0, this.lines[p.hLine - 1]);
          this.commitEdit(false);
          return true;
        }
        case "editor.action.deleteLines": {
          this.pushUndo();
          const p = this.primarySel();
          if (this.lines.length > 1) this.lines.splice(p.hLine - 1, 1);
          else this.lines[0] = "";
          const np = this.clampPos(p.hLine, p.hCol);
          this.buf.selections = [{ aLine: np.line, aCol: np.col, hLine: np.line, hCol: np.col }];
          this.commitEdit(false);
          return true;
        }
        case "editor.action.indentLines":
          this.pushUndo();
          for (const s of this.buf.selections) {
            for (let l = Math.min(s.aLine, s.hLine); l <= Math.max(s.aLine, s.hLine); l++) {
              this.lines[l - 1] = pad + this.lines[l - 1];
            }
          }
          this.commitEdit(false);
          return true;
        case "editor.action.outdentLines":
          this.pushUndo();
          for (const s of this.buf.selections) {
            for (let l = Math.min(s.aLine, s.hLine); l <= Math.max(s.aLine, s.hLine); l++) {
              this.lines[l - 1] = this.lines[l - 1].replace(new RegExp(`^ {1,${tabSz}}`), "");
            }
          }
          this.commitEdit(false);
          return true;
        case "editor.action.sortLinesAscending":
        case "editor.action.sortLinesDescending": {
          this.pushUndo();
          const p = this.primarySel();
          let lo = Math.min(p.aLine, p.hLine), hi = Math.max(p.aLine, p.hLine);
          if (lo === hi) { lo = 1; hi = this.lines.length; }
          const sub = this.lines.slice(lo - 1, hi).sort();
          if (cmd.endsWith("Descending")) sub.reverse();
          this.lines.splice(lo - 1, hi - lo + 1, ...sub);
          this.commitEdit(false);
          return true;
        }
        case "editor.action.trimTrailingWhitespace":
          this.pushUndo();
          this.lines = this.lines.map(l => l.replace(/\s+$/, ""));
          this.commitEdit(false);
          return true;
        case "editor.debug.action.toggleBreakpoint": {
          const ln = this.primarySel().hLine;
          this.toggleBreakpoint(ln);
          return true;
        }
        case "editor.action.revealDefinition": {
          this.goToDefinition();
          return true;
        }
        default:
          return false;
      }
    }

    toggleBreakpoint(line1) {
      const bps = this.S.debug.breakpoints;
      bps[this.tab.path] = bps[this.tab.path] || [];
      const idx = bps[this.tab.path].indexOf(line1);
      if (idx >= 0) bps[this.tab.path].splice(idx, 1);
      else bps[this.tab.path].push(line1);
      this.renderViewport();
      if (this.S.activeActivity === "debug" && window.lcodeRender) window.lcodeRender();
    }

    async goToDefinition() {
      const p = this.primarySel();
      const ln = this.lines[p.hLine - 1] || "";
      let l = p.hCol - 1, r = p.hCol - 1;
      while (l > 0 && /\w/.test(ln[l - 1])) l--;
      while (r < ln.length && /\w/.test(ln[r])) r++;
      const sym = ln.slice(l, r);
      if (!sym) return;

      // 1. Check current buffer
      const defRe = new RegExp(`^\\s*(?:export\\s+)?(?:fn|function|class|def|struct|imut|mut)\\s+${sym}\\b`);
      for (let i = 0; i < this.lines.length; i++) {
        if (defRe.test(this.lines[i])) {
          this.revealLine(i + 1, 1);
          return;
        }
      }
      // 2. Search across workspace
      const hits = await window.lcodeRpc("fs.search", { query: `fn ${sym}`, caseSensitive: true });
      if (hits && hits.length && hits[0].matches && hits[0].matches.length) {
        window.lcodeOpenFile(hits[0].file, { line: hits[0].matches[0].line, col: hits[0].matches[0].col });
      }
    }

    openFindWithSelection() {
      const p = this.primarySel();
      if (p.aLine === p.hLine && p.aCol !== p.hCol) {
        this.findQuery = (this.lines[p.aLine - 1] || "").slice(Math.min(p.aCol, p.hCol) - 1, Math.max(p.aCol, p.hCol) - 1);
      }
      this.computeFindMatches();
      this.renderWidgets();
      this.renderViewport();
      setTimeout(() => { const f = this.widgetsEl.querySelector("#lce-find-in"); if (f) { f.focus(); f.select(); } }, 15);
    }

    computeFindMatches() {
      this.findMatches = [];
      if (!this.findQuery) return;
      let re = null;
      try {
        const pat = this.findRegex ? this.findQuery : this.findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        re = new RegExp(pat, this.findCase ? "g" : "gi");
      } catch (_) { return; }

      for (let i = 0; i < this.lines.length; i++) {
        const ln = this.lines[i];
        let m;
        re.lastIndex = 0;
        while ((m = re.exec(ln)) !== null) {
          if (m[0].length === 0) { re.lastIndex++; continue; }
          this.findMatches.push({ line: i + 1, startCol: m.index + 1, endCol: m.index + 1 + m[0].length });
          if (this.findMatches.length > 5000) return;
        }
      }
      if (this.findIdx >= this.findMatches.length) this.findIdx = 0;
    }

    jumpFindMatch(dir) {
      if (!this.findMatches.length) return;
      this.findIdx = (this.findIdx + dir + this.findMatches.length) % this.findMatches.length;
      const m = this.findMatches[this.findIdx];
      this.buf.selections = [{ aLine: m.line, aCol: m.startCol, hLine: m.line, hCol: m.endCol }];
      this.ensurePrimaryVisible();
      this.renderViewport();
      this.updateFindCounter();
    }

    updateFindCounter() {
      const cnt = this.widgetsEl && this.widgetsEl.querySelector("#lce-find-cnt");
      if (cnt) cnt.textContent = this.findMatches.length ? `${this.findIdx + 1} of ${this.findMatches.length}` : "No results";
    }

    ensurePrimaryVisible() {
      if (!this.scroller) return;
      const p = this.primarySel();
      const visIdx = Math.max(0, this.visibleLines.indexOf(p.hLine));
      const y = visIdx * this.lineH;
      const st = this.scroller.scrollTop;
      const vh = this.scroller.clientHeight || 400;
      if (y < st + this.lineH) this.scroller.scrollTop = Math.max(0, y - this.lineH);
      else if (y + this.lineH * 2 > st + vh) this.scroller.scrollTop = y - vh + this.lineH * 3;
    }

    revealLine(line1, col1 = 1) {
      const p = this.clampPos(line1, col1);
      this.buf.selections = [{ aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col }];
      this.syncPrimaryCursor();
      if (this.scroller) {
        const visIdx = Math.max(0, this.visibleLines.indexOf(p.line));
        this.scroller.scrollTop = Math.max(0, visIdx * this.lineH - (this.scroller.clientHeight / 3));
      }
      this.renderViewport();
    }

    renderWidgets() {
      if (!this.widgetsEl) return;
      let html = "";

      if (this.findOpen) {
        const I = window.LCODE_ICONS;
        const cntTxt = this.findMatches.length ? `${this.findIdx + 1} of ${this.findMatches.length}` : "No results";
        html += `
          <div class="lce-find-widget">
            <div class="lce-find-row">
              <span class="icon-btn" id="lce-tog-rep" title="Toggle Replace">${this.replaceOpen ? I.chevronDown : I.chevronRight}</span>
              <div class="vs-input-wrap" style="flex:1">
                <input id="lce-find-in" class="vs-input" placeholder="Find" value="${esc(this.findQuery)}" />
                <span class="opt-toggle ${this.findCase ? "on" : ""}" id="lce-fc" title="Match Case" style="display:inline-flex">${I.caseSensitive}</span>
                <span class="opt-toggle ${this.findRegex ? "on" : ""}" id="lce-fr" title="Use Regular Expression" style="display:inline-flex">${I.regex}</span>
              </div>
              <span id="lce-find-cnt" style="font-size:11px;min-width:58px;opacity:0.75">${cntTxt}</span>
              <span class="icon-btn" id="lce-fprev" title="Previous Match">${I.arrowUp}</span>
              <span class="icon-btn" id="lce-fnext" title="Next Match">${I.arrowDown}</span>
              <span class="icon-btn" id="lce-fclose" title="Close (Esc)">${I.close}</span>
            </div>
            ${this.replaceOpen ? `
              <div class="lce-find-row" style="padding-left:27px">
                <div class="vs-input-wrap" style="flex:1">
                  <input id="lce-rep-in" class="vs-input" placeholder="Replace" value="${esc(this.replaceQuery)}" />
                </div>
                <button class="vs-btn secondary" style="padding:3px 7px;font-size:11px" id="lce-rep-one">Replace</button>
                <button class="vs-btn" style="padding:3px 7px;font-size:11px" id="lce-rep-all">All</button>
              </div>
            ` : ""}
          </div>
        `;
      }

      if (this.suggest && this.suggest.items.length) {
        const visIdx = Math.max(0, this.visibleLines.indexOf(this.suggest.line));
        const top = Math.min(this.root.clientHeight - 190, Math.max(10, (visIdx + 1) * this.lineH - this.scroller.scrollTop));
        const left = Math.min(this.root.clientWidth - 320, 74 + (this.suggest.wordStartCol - 1) * this.charW);
        const activeItem = this.suggest.items[this.suggest.idx];
        html += `
          <div class="lce-suggest" style="top:${top}px;left:${left}px">
            ${this.suggest.items.map((it, idx) => `
              <div class="lce-sug-row ${idx === this.suggest.idx ? "active" : ""}" data-sugidx="${idx}">
                <span><strong>${esc(it.label)}</strong></span>
                <span style="opacity:0.65;font-size:11px">${esc(it.kind)}</span>
              </div>
            `).join("")}
            ${activeItem && activeItem.doc ? `<div style="padding:6px 8px;border-top:1px solid rgba(128,128,128,0.2);font-family:var(--vscode-font);font-size:11.5px;opacity:0.85"><div style="font-family:var(--vscode-mono);color:var(--tok-function);margin-bottom:2px">${esc(activeItem.detail || "")}</div>${esc(activeItem.doc)}</div>` : ""}
          </div>
        `;
      }

      if (this.hover) {
        html += `
          <div class="lce-hover-card" style="top:${this.hover.y}px;left:${this.hover.x}px">
            <div style="font-family:var(--vscode-mono);color:var(--tok-function);margin-bottom:4px">${esc(this.hover.sig)}</div>
            <div style="font-family:var(--vscode-font);opacity:0.88">${esc(this.hover.doc)}</div>
          </div>
        `;
      }

      this.widgetsEl.innerHTML = html;
      this.bindWidgetEvents();
    }

    bindWidgetEvents() {
      const fIn = this.widgetsEl.querySelector("#lce-find-in");
      if (fIn) {
        fIn.oninput = () => {
          this.findQuery = fIn.value;
          this.findIdx = 0;
          this.computeFindMatches();
          this.updateFindCounter();
          this.renderViewport();
        };
        fIn.onkeydown = (e) => {
          if (e.key === "Escape") { this.findOpen = false; this.renderWidgets(); this.renderViewport(); this.textarea.focus(); }
          else if (e.key === "Enter") { e.preventDefault(); this.jumpFindMatch(e.shiftKey ? -1 : 1); }
        };
      }
      const rIn = this.widgetsEl.querySelector("#lce-rep-in");
      if (rIn) rIn.oninput = () => { this.replaceQuery = rIn.value; };
      const togR = this.widgetsEl.querySelector("#lce-tog-rep");
      if (togR) togR.onclick = () => { this.replaceOpen = !this.replaceOpen; this.renderWidgets(); };
      const fc = this.widgetsEl.querySelector("#lce-fc");
      if (fc) fc.onclick = () => { this.findCase = !this.findCase; this.computeFindMatches(); this.renderWidgets(); this.renderViewport(); };
      const fr = this.widgetsEl.querySelector("#lce-fr");
      if (fr) fr.onclick = () => { this.findRegex = !this.findRegex; this.computeFindMatches(); this.renderWidgets(); this.renderViewport(); };
      const fp = this.widgetsEl.querySelector("#lce-fprev");
      if (fp) fp.onclick = () => this.jumpFindMatch(-1);
      const fn = this.widgetsEl.querySelector("#lce-fnext");
      if (fn) fn.onclick = () => this.jumpFindMatch(1);
      const fcl = this.widgetsEl.querySelector("#lce-fclose");
      if (fcl) fcl.onclick = () => { this.findOpen = false; this.renderWidgets(); this.renderViewport(); this.textarea.focus(); };

      const repOne = this.widgetsEl.querySelector("#lce-rep-one");
      if (repOne) repOne.onclick = () => {
        if (!this.findMatches.length) return;
        const m = this.findMatches[this.findIdx];
        this.buf.selections = [{ aLine: m.line, aCol: m.startCol, hLine: m.line, hCol: m.endCol }];
        this.insertTextAtCursors(this.replaceQuery);
      };
      const repAll = this.widgetsEl.querySelector("#lce-rep-all");
      if (repAll) repAll.onclick = () => {
        if (!this.findQuery) return;
        this.pushUndo();
        const pat = this.findRegex ? this.findQuery : this.findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp(pat, this.findCase ? "g" : "gi");
        this.lines = this.lines.join("\n").replace(re, this.replaceQuery).split("\n");
        this.commitEdit(false);
        this.renderWidgets();
      };

      this.widgetsEl.querySelectorAll("[data-sugidx]").forEach(el => {
        el.onmousedown = (e) => {
          e.preventDefault();
          this.acceptSuggestion(this.suggest.items[Number(el.dataset.sugidx)]);
          this.textarea.focus();
        };
      });
    }

    renderViewport() {
      if (!this.viewport || this.buf.binary) return;
      const st = this.scroller.scrollTop;
      const vh = this.scroller.clientHeight || 700;
      const firstVis = Math.max(0, Math.floor(st / this.lineH) - 6);
      const lastVis = Math.min(this.visibleLines.length - 1, Math.ceil((st + vh) / this.lineH) + 8);

      const pSel = this.primarySel();
      const langId = this.buf.language ? this.buf.language.id : "plaintext";
      const bracketColors = this.S.settings["editor.bracketPairColorization.enabled"] !== false;
      const bps = new Set((this.S.debug.breakpoints && this.S.debug.breakpoints[this.tab.path]) || []);
      const gg = this.buf.gitGutter || {};
      const gAdd = new Set(gg.added || []), gMod = new Set(gg.modified || []), gDel = new Set(gg.deleted || []);
      const diags = (this.S.diagnostics && this.S.diagnostics[this.tab.path]) || [];
      const diagByLine = {};
      for (const d of diags) diagByLine[d.line] = d;

      let html = "";
      const bState = { bDepth: 0 };

      for (let vi = firstVis; vi <= lastVis; vi++) {
        const line1 = this.visibleLines[vi];
        const rawLine = this.lines[line1 - 1] || "";
        const top = vi * this.lineH;
        const isActive = this.buf.selections.some(s => s.hLine === line1);
        const canFold = this.foldEndFor(line1) > line1;
        const isFolded = this.folded.has(line1);
        const hasBp = bps.has(line1);
        const gitCls = gAdd.has(line1) ? "lce-git-add" : gMod.has(line1) ? "lce-git-mod" : gDel.has(line1) ? "lce-git-del" : "";
        const diag = diagByLine[line1];

        let overlays = "";
        // Vertical indentation guides (every tabSize spaces)
        const tabSz = Number(this.S.settings["editor.tabSize"] || 2);
        const leadSpaces = (rawLine.match(/^ +/) || [""])[0].length;
        const guideCount = Math.floor(leadSpaces / tabSz);
        for (let gi = 1; gi < guideCount; gi++) {
          overlays += `<div class="lce-indent-guide" style="left:${10 + gi * tabSz * this.charW}px"></div>`;
        }

        // Selection overlays on this line
        for (const s of this.buf.selections) {
          const loL = Math.min(s.aLine, s.hLine), hiL = Math.max(s.aLine, s.hLine);
          if (line1 >= loL && line1 <= hiL && !(s.aLine === s.hLine && s.aCol === s.hCol)) {
            const forward = (s.aLine < s.hLine) || (s.aLine === s.hLine && s.aCol <= s.hCol);
            const startLine = forward ? s.aLine : s.hLine;
            const startCol = forward ? s.aCol : s.hCol;
            const endLine = forward ? s.hLine : s.aLine;
            const endCol = forward ? s.hCol : s.aCol;
            const c0 = (line1 === startLine) ? startCol - 1 : 0;
            const c1 = (line1 === endLine) ? endCol - 1 : rawLine.length + 1;
            if (c1 > c0) {
              overlays += `<div class="lce-sel" style="left:${10 + c0 * this.charW}px;width:${(c1 - c0) * this.charW}px"></div>`;
            }
          }
          if (s.hLine === line1 && this.S.activeGroupIdx === this.groupIdx) {
            overlays += `<div class="lce-cursor" style="left:${10 + (s.hCol - 1) * this.charW}px"></div>`;
          }
        }

        // Find highlights on this line
        if (this.findOpen && this.findMatches.length) {
          for (let mi = 0; mi < this.findMatches.length; mi++) {
            const fm = this.findMatches[mi];
            if (fm.line === line1) {
              overlays += `<div class="lce-find-hl ${mi === this.findIdx ? "current" : ""}" style="left:${10 + (fm.startCol - 1) * this.charW}px;width:${(fm.endCol - fm.startCol) * this.charW}px"></div>`;
            }
          }
        }

        const I = window.LCODE_ICONS;
        let codeHtml = highlightLine(rawLine, langId, bracketColors, bState);
        if (diag) {
          codeHtml = `<span class="${diag.severity === "warning" ? "lce-squiggle-warn" : "lce-squiggle-err"}">${codeHtml}</span><span class="lce-diag-inline" style="display:inline-flex;align-items:center;gap:4px">${I.errorColor || I.error} ${esc(diag.message)}</span>`;
        }
        if (isFolded) {
          codeHtml += ` <span style="background:rgba(128,128,128,0.25);padding:1px 5px;border-radius:3px;cursor:pointer;display:inline-flex;align-items:center" data-unfold="${line1}">${I.ellipsis}</span>`;
        }

        html += `
          <div class="lce-row ${isActive ? "active-line" : ""}" style="top:${top}px;height:${this.lineH}px" data-ln="${line1}">
            <div class="lce-gutter">
              <span class="lce-bp ${hasBp ? "on" : ""}" data-bp="${line1}" title="Toggle Breakpoint (F9)">${I.dotRed}</span>
              <span>${this.S.settings["editor.lineNumbers"] === "off" ? "" : line1}</span>
              <span class="lce-fold ${isFolded ? "folded" : ""}" data-fold="${canFold ? line1 : 0}">${canFold ? (isFolded ? I.chevronRight : I.chevronDown) : ""}</span>
              ${gitCls ? `<span class="lce-gitbar ${gitCls}"></span>` : ""}
            </div>
            <div class="lce-code">${overlays}<span class="lce-text">${codeHtml}</span></div>
          </div>
        `;
      }

      this.viewport.style.transform = `translateY(0px)`;
      this.viewport.innerHTML = html;
      this.updateMinimapSlider();
    }

    drawMinimap() {
      if (!this.mmCanvas || !this.mmWrap || this.buf.binary) return;
      const cssW = Math.max(1, Math.round(this.mmWrap.clientWidth || 84));
      const cssH = Math.max(1, Math.round(this.mmWrap.clientHeight || 480));
      const dpr = Math.max(2, Math.round(window.devicePixelRatio || 2));
      const W = cssW * dpr;
      const H = cssH * dpr;
      if (this.mmCanvas.width !== W || this.mmCanvas.height !== H) {
        this.mmCanvas.width = W;
        this.mmCanvas.height = H;
      }

      const ctx = this.mmCanvas.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, W, H);

      const isDark = !this.S.theme || this.S.theme.isDark;
      const cs = getComputedStyle(document.documentElement);
      const cKw = cs.getPropertyValue("--tok-keyword").trim() || "#569CD6";
      const cCtl = cs.getPropertyValue("--tok-control").trim() || "#C586C0";
      const cStr = cs.getPropertyValue("--tok-string").trim() || "#CE9178";
      const cNum = cs.getPropertyValue("--tok-number").trim() || "#B5CEA8";
      const cFn = cs.getPropertyValue("--tok-function").trim() || "#DCDCAA";
      const cTyp = cs.getPropertyValue("--tok-type").trim() || "#4EC9B0";
      const cCmt = cs.getPropertyValue("--tok-comment").trim() || "#6A9955";
      const cFg = isDark ? "#c8c8c8" : "#383838";
      const cOp = isDark ? "#9da3ad" : "#666666";

      // Crisp 1:1 VS Code physical pixel metrics (3 CSS px row pitch = 6 physical px at 2x Retina)
      const rowPitchCss = 3;
      const rowPitch = rowPitchCss * dpr;
      const charW = Math.max(2, dpr);          // 2 physical px glyph width
      const charAdv = charW + Math.max(1, Math.floor(dpr * 0.5)); // 3 physical px advance (1px crisp gap!)
      const leftPad = 4 * dpr;
      const rightLimit = W - 4 * dpr;

      const total = Math.max(1, this.visibleLines.length);
      const maxMmRows = Math.max(1, Math.floor(H / rowPitch));
      const vh = this.scroller.clientHeight || 400;
      const maxScroll = Math.max(1, total * this.lineH - vh);
      const scrollRatio = total * this.lineH <= vh ? 0 : Math.max(0, Math.min(1, this.scroller.scrollTop / maxScroll));
      const mmStart = total > maxMmRows ? Math.round(scrollRatio * (total - maxMmRows)) : 0;
      this._mmStart = mmStart;
      this._mmMaxRows = maxMmRows;
      this._mmRowPitchCss = rowPitchCss;

      const curLine = (this.primarySel && this.primarySel()) ? this.primarySel().hLine : -1;
      const diags = (this.S.diagnostics && this.S.diagnostics[this.tab.path]) || [];
      const diagLines = new Set(diags.map(d => d.line));

      const drawCount = Math.min(total - mmStart, maxMmRows);
      const kwRe = /^(imut|mut|fn|class|struct|enum|trait|impl|import|export|let|const|var|function|async|await|static|void|int|char|double|float|bool|typedef|sizeof|def)$/;
      const ctlRe = /^(if|else|for|while|loop|match|return|break|continue|try|catch|throw|switch|case|default|in)$/;

      ctx.globalAlpha = isDark ? 0.88 : 0.84;

      for (let r = 0; r < drawCount; r++) {
        const line1 = this.visibleLines[mmStart + r];
        const ln = this.lines[line1 - 1];
        const py = r * rowPitch;

        if (line1 === curLine) {
          ctx.save();
          ctx.globalAlpha = isDark ? 0.16 : 0.12;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, py, W, rowPitch);
          ctx.restore();
        }
        if (diagLines.has(line1)) {
          ctx.fillStyle = "#f14c4c";
          ctx.fillRect(W - 3 * dpr, py, 3 * dpr, 2 * dpr);
        }
        if (!ln) continue;

        let trimmedCheck = 0;
        while (trimmedCheck < ln.length && (ln[trimmedCheck] === " " || ln[trimmedCheck] === "\t")) trimmedCheck++;
        if (trimmedCheck >= ln.length) continue;

        const rest = ln.slice(trimmedCheck);
        const isLineComment = rest.startsWith("//") || rest.startsWith("/*") || rest.startsWith("*") || (rest.startsWith("#") && !rest.startsWith("#include") && !rest.startsWith("#define") && !rest.startsWith("#if") && !rest.startsWith("#else") && !rest.startsWith("#endif"));

        let col = 0;
        let i = 0;
        const n = Math.min(ln.length, 110);

        while (i < n) {
          const ch = ln[i];
          if (ch === " ") { col += 1; i++; continue; }
          if (ch === "\t") { col += 2; i++; continue; }
          const px0 = leftPad + col * charAdv;
          if (px0 >= rightLimit) break;

          if (isLineComment || (ch === "/" && ln[i + 1] === "/")) {
            ctx.fillStyle = cCmt;
            while (i < n) {
              const c = ln[i];
              if (c !== " " && c !== "\t") {
                const x = leftPad + col * charAdv;
                if (x >= rightLimit) break;
                const upper = (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "/";
                ctx.fillRect(x, py + (upper ? 0 : Math.floor(dpr * 0.5)), charW, upper ? 2 * dpr : Math.round(1.5 * dpr));
              }
              col++; i++;
            }
            break;
          }

          // String literal
          if (ch === '"' || ch === "'" || ch === "`") {
            const q = ch;
            ctx.fillStyle = cStr;
            let j = i;
            while (j < n) {
              const c = ln[j];
              if (c !== " " && c !== "\t") {
                const x = leftPad + col * charAdv;
                if (x < rightLimit) ctx.fillRect(x, py + Math.floor(dpr * 0.4), charW, Math.round(1.5 * dpr));
              }
              col++;
              if (j > i && c === q && ln[j - 1] !== "\\") { j++; break; }
              j++;
            }
            i = j;
            continue;
          }

          // Identifier / Keyword / Type / Function
          if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_" || ch === "#") {
            let j = i + 1;
            while (j < n && ((ln[j] >= "a" && ln[j] <= "z") || (ln[j] >= "A" && ln[j] <= "Z") || (ln[j] >= "0" && ln[j] <= "9") || ln[j] === "_")) j++;
            const word = ln.slice(i, j);
            if (word.startsWith("#")) ctx.fillStyle = cCtl;
            else if (ctlRe.test(word)) ctx.fillStyle = cCtl;
            else if (kwRe.test(word)) ctx.fillStyle = cKw;
            else if (word[0] >= "A" && word[0] <= "Z") ctx.fillStyle = cTyp;
            else if (ln[j] === "(") ctx.fillStyle = cFn;
            else ctx.fillStyle = cFg;

            for (let k = i; k < j; k++) {
              const x = leftPad + col * charAdv;
              if (x >= rightLimit) break;
              const c = ln[k];
              const asc = (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || "bdfhklt#".includes(c);
              const desc = "gjpqy".includes(c);
              const yOff = asc ? 0 : Math.floor(dpr * 0.5);
              const gh = (asc || desc) ? 2 * dpr : Math.round(1.5 * dpr);
              ctx.fillRect(x, py + yOff, charW, gh);
              col++;
            }
            i = j;
            continue;
          }

          // Numbers
          if (ch >= "0" && ch <= "9") {
            ctx.fillStyle = cNum;
            while (i < n && ((ln[i] >= "0" && ln[i] <= "9") || ln[i] === "." || ln[i] === "x")) {
              const x = leftPad + col * charAdv;
              if (x < rightLimit) ctx.fillRect(x, py, charW, 2 * dpr);
              col++; i++;
            }
            continue;
          }

          // Punctuation / Braces / Operators
          ctx.fillStyle = cOp;
          const isTall = "{}()[]|/\\".includes(ch);
          ctx.fillRect(px0, py + (isTall ? 0 : dpr), charW, isTall ? 2 * dpr : dpr);
          col++;
          i++;
        }
      }

      ctx.globalAlpha = 1;
      this.updateMinimapSlider();
    }

    updateMinimapSlider() {
      if (!this.mmSlider || !this.scroller || !this.mmWrap) return;
      const total = Math.max(1, this.visibleLines.length);
      const vh = this.scroller.clientHeight || 400;
      const mmH = this.mmWrap.clientHeight || 400;
      const rowPitchCss = this._mmRowPitchCss || 3;
      const maxMmRows = this._mmMaxRows || Math.max(1, Math.floor(mmH / rowPitchCss));
      const visEditorLines = vh / this.lineH;

      const firstVisLine = this.scroller.scrollTop / this.lineH;
      const mmStart = this._mmStart || 0;
      const sliderTop = Math.max(0, (firstVisLine - mmStart) * rowPitchCss);
      const renderedH = Math.min(mmH, total * rowPitchCss);
      const rawSliderH = Math.min(renderedH, Math.max(18, visEditorLines * rowPitchCss));
      const clampedTop = Math.max(0, Math.min(mmH - rawSliderH, sliderTop));

      this.mmSlider.style.top = Math.round(clampedTop) + "px";
      this.mmSlider.style.height = Math.round(rawSliderH) + "px";
    }

    mouseToPos(clientX, clientY) {
      const rect = this.scroller.getBoundingClientRect();
      const y = clientY - rect.top + this.scroller.scrollTop;
      const visIdx = Math.max(0, Math.min(this.visibleLines.length - 1, Math.floor(y / this.lineH)));
      const line1 = this.visibleLines[visIdx] || 1;
      const x = clientX - rect.left + this.scroller.scrollLeft - 68;
      const col1 = Math.max(1, Math.round(x / this.charW) + 1);
      return this.clampPos(line1, col1);
    }

    bindEvents() {
      this.scroller.onscroll = () => {
        this.buf.scrollTop = this.scroller.scrollTop;
        this.renderViewport();
        if (this.mmWrap && this.visibleLines.length > (this._mmMaxRows || 120)) {
          this.drawMinimap();
        }
        if (window.lcodeSchedulePersistSession) window.lcodeSchedulePersistSession(260);
      };

      this.scroller.onmousedown = (e) => {
        this.S.activeGroupIdx = this.groupIdx;
        const bpEl = e.target.closest("[data-bp]");
        if (bpEl) {
          e.preventDefault();
          this.toggleBreakpoint(Number(bpEl.dataset.bp));
          return;
        }
        const foldEl = e.target.closest("[data-fold]");
        if (foldEl && Number(foldEl.dataset.fold) > 0) {
          e.preventDefault();
          const ln = Number(foldEl.dataset.fold);
          if (this.folded.has(ln)) this.folded.delete(ln);
          else this.folded.add(ln);
          this.rebuildVisibleMap();
          this.renderViewport();
          return;
        }
        const unfoldEl = e.target.closest("[data-unfold]");
        if (unfoldEl) {
          e.preventDefault();
          this.folded.delete(Number(unfoldEl.dataset.unfold));
          this.rebuildVisibleMap();
          this.renderViewport();
          return;
        }

        if (e.button !== 0) return;
        e.preventDefault();
        this.textarea.focus();

        const p = this.mouseToPos(e.clientX, e.clientY);
        if (e.metaKey) {
          this.buf.selections = [{ aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col }];
          this.goToDefinition();
          return;
        }
        if (e.altKey) {
          this.buf.selections.push({ aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col });
        } else if (e.shiftKey) {
          const cur = this.primarySel();
          cur.hLine = p.line;
          cur.hCol = p.col;
        } else {
          this.buf.selections = [{ aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col }];
        }
        this.suggest = null;
        this.renderWidgets();
        this.syncPrimaryCursor();
        this.renderViewport();

        const onMove = (ev) => {
          const mp = this.mouseToPos(ev.clientX, ev.clientY);
          const cur = this.primarySel();
          cur.hLine = mp.line;
          cur.hCol = mp.col;
          this.syncPrimaryCursor();
          this.renderViewport();
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      };

      this.scroller.ondblclick = (e) => {
        const p = this.mouseToPos(e.clientX, e.clientY);
        const ln = this.lines[p.line - 1] || "";
        let l = p.col - 1, r = p.col - 1;
        while (l > 0 && /\w/.test(ln[l - 1])) l--;
        while (r < ln.length && /\w/.test(ln[r])) r++;
        this.buf.selections = [{ aLine: p.line, aCol: l + 1, hLine: p.line, hCol: r + 1 }];
        this.syncPrimaryCursor();
        this.renderViewport();
      };

      // Hover tooltip for Lube built-ins/plugins
      let hoverTimer = null;
      this.scroller.onmousemove = (e) => {
        clearTimeout(hoverTimer);
        if (this.hover) { this.hover = null; this.renderWidgets(); }
        hoverTimer = setTimeout(() => {
          const p = this.mouseToPos(e.clientX, e.clientY);
          const ln = this.lines[p.line - 1] || "";
          let l = p.col - 1, r = p.col - 1;
          while (l > 0 && /\w/.test(ln[l - 1])) l--;
          while (r < ln.length && /\w/.test(ln[r])) r++;
          const w = ln.slice(l, r);
          if (w && LUBE_DOCS[w]) {
            const rect = this.root.getBoundingClientRect();
            this.hover = {
              x: Math.min(rect.width - 360, Math.max(70, e.clientX - rect.left)),
              y: Math.max(8, e.clientY - rect.top - 58),
              sig: LUBE_DOCS[w].sig,
              doc: LUBE_DOCS[w].doc
            };
            this.renderWidgets();
          }
        }, 420);
      };

      // Editor context menu
      this.scroller.oncontextmenu = (e) => {
        e.preventDefault();
        this.S.ctxMenu = {
          x: e.clientX,
          y: e.clientY,
          items: [
            { label: "Go to Definition", accel: "F12", action: () => this.goToDefinition() },
            { label: "Go to Symbol...", accel: "⇧⌘O", action: () => window.lcodeExec("workbench.action.gotoSymbol") },
            { separator: true },
            { label: "Cut", accel: "⌘X", action: () => this.doCopyCut(true) },
            { label: "Copy", accel: "⌘C", action: () => this.doCopyCut(false) },
            { label: "Paste", accel: "⌘V", action: async () => { const t = await window.lcodeRpc("clipboard.get"); if (t) this.insertTextAtCursors(t); } },
            { separator: true },
            { label: "Toggle Line Comment", accel: "⌘/", action: () => this.execEditorCommand("editor.action.commentLine") },
            { label: "Command Palette", accel: "⇧⌘P", action: () => window.lcodeExec("workbench.action.showCommands") }
          ]
        };
        window.lcodeRender && document.getElementById("wb-overlays") && window.lcodeExec("");
      };

      if (this.mmWrap) {
        if (typeof ResizeObserver !== "undefined") {
          this._mmResizeObs = new ResizeObserver(() => this.drawMinimap());
          this._mmResizeObs.observe(this.mmWrap);
        }
        const scrollFromMm = (ev) => {
          const rect = this.mmWrap.getBoundingClientRect();
          const yCss = Math.max(0, ev.clientY - rect.top);
          const pitch = this._mmRowPitchCss || 3;
          const total = Math.max(1, this.visibleLines.length);
          const maxMmRows = this._mmMaxRows || Math.max(1, Math.floor(rect.height / pitch));
          const maxScroll = Math.max(0, total * this.lineH - this.scroller.clientHeight);
          if (total <= maxMmRows) {
            const targetLine = yCss / pitch;
            this.scroller.scrollTop = Math.max(0, Math.min(maxScroll, (targetLine * this.lineH) - this.scroller.clientHeight * 0.5));
          } else {
            const ratio = Math.max(0, Math.min(1, yCss / Math.max(1, rect.height)));
            this.scroller.scrollTop = ratio * maxScroll;
          }
        };
        this.mmWrap.onmousedown = (e) => {
          e.preventDefault();
          scrollFromMm(e);
          const mv = (ev) => scrollFromMm(ev);
          const up = () => { window.removeEventListener("mousemove", mv); window.removeEventListener("mouseup", up); };
          window.addEventListener("mousemove", mv);
          window.addEventListener("mouseup", up);
        };
      }

      // Keyboard input handling on hidden textarea
      this.textarea.oninput = () => {
        const v = this.textarea.value;
        this.textarea.value = "";
        if (v) this.insertTextAtCursors(v);
      };

      this.textarea.onpaste = (e) => {
        e.preventDefault();
        const txt = (e.clipboardData && e.clipboardData.getData("text/plain")) || "";
        if (txt) this.insertTextAtCursors(txt);
      };

      this.textarea.oncopy = (e) => {
        e.preventDefault();
        this.doCopyCut(false, e.clipboardData);
      };

      this.textarea.oncut = (e) => {
        e.preventDefault();
        this.doCopyCut(true, e.clipboardData);
      };

      this.textarea.onkeydown = (e) => {
        const meta = e.metaKey || e.ctrlKey;
        const key = e.key;

        // Autocomplete popup navigation
        if (this.suggest && this.suggest.items.length) {
          if (key === "ArrowDown") { e.preventDefault(); this.suggest.idx = (this.suggest.idx + 1) % this.suggest.items.length; this.renderWidgets(); return; }
          if (key === "ArrowUp") { e.preventDefault(); this.suggest.idx = (this.suggest.idx - 1 + this.suggest.items.length) % this.suggest.items.length; this.renderWidgets(); return; }
          if (key === "Tab" || key === "Enter") { e.preventDefault(); this.acceptSuggestion(this.suggest.items[this.suggest.idx]); return; }
          if (key === "Escape") { e.preventDefault(); this.suggest = null; this.renderWidgets(); return; }
        }

        if (e.ctrlKey && key === " ") { e.preventDefault(); this.updateAutocomplete(); return; }
        if (key === "Escape") {
          if (this.findOpen) { this.findOpen = false; this.renderWidgets(); this.renderViewport(); return; }
          if (this.buf.selections.length > 1) {
            this.buf.selections = [this.primarySel()];
            this.syncPrimaryCursor();
            this.renderViewport();
            return;
          }
        }

        if (meta && !e.altKey && key.toLowerCase() === "f") { e.preventDefault(); this.execEditorCommand("actions.find"); return; }
        if (meta && e.altKey && key.toLowerCase() === "f") { e.preventDefault(); this.execEditorCommand("editor.action.startFindReplaceAction"); return; }
        if (meta && !e.shiftKey && key.toLowerCase() === "d") { e.preventDefault(); this.execEditorCommand("editor.action.addSelectionToNextFindMatch"); return; }
        if (meta && e.shiftKey && key.toLowerCase() === "l") { e.preventDefault(); this.execEditorCommand("editor.action.selectHighlights"); return; }
        if (meta && key === "/") { e.preventDefault(); this.execEditorCommand("editor.action.commentLine"); return; }
        if (meta && !e.shiftKey && key.toLowerCase() === "z") { e.preventDefault(); this.execEditorCommand("undo"); return; }
        if (meta && e.shiftKey && key.toLowerCase() === "z") { e.preventDefault(); this.execEditorCommand("redo"); return; }
        if (meta && !e.shiftKey && key.toLowerCase() === "a") { e.preventDefault(); this.execEditorCommand("editor.action.selectAll"); return; }
        if (meta && e.shiftKey && key.toLowerCase() === "k") { e.preventDefault(); this.execEditorCommand("editor.action.deleteLines"); return; }
        if (key === "F9") { e.preventDefault(); this.execEditorCommand("editor.debug.action.toggleBreakpoint"); return; }
        if (key === "F12") { e.preventDefault(); this.goToDefinition(); return; }

        if (e.altKey && !meta && key === "ArrowUp") { e.preventDefault(); e.shiftKey ? this.execEditorCommand("editor.action.copyLinesUpAction") : this.execEditorCommand("editor.action.moveLinesUpAction"); return; }
        if (e.altKey && !meta && key === "ArrowDown") { e.preventDefault(); e.shiftKey ? this.execEditorCommand("editor.action.copyLinesDownAction") : this.execEditorCommand("editor.action.moveLinesDownAction"); return; }
        if (e.altKey && meta && key === "ArrowUp") { e.preventDefault(); this.execEditorCommand("editor.action.insertCursorAbove"); return; }
        if (e.altKey && meta && key === "ArrowDown") { e.preventDefault(); this.execEditorCommand("editor.action.insertCursorBelow"); return; }

        if (key === "Tab") {
          e.preventDefault();
          if (e.shiftKey) this.execEditorCommand("editor.action.outdentLines");
          else {
            const tabSz = Number(this.S.settings["editor.tabSize"] || 2);
            this.insertTextAtCursors(" ".repeat(tabSz));
          }
          return;
        }
        if (key === "Enter" && !meta) { e.preventDefault(); this.insertNewlineWithIndent(); return; }
        if (key === "Backspace") { e.preventDefault(); this.deleteAtCursors(true); return; }
        if (key === "Delete") { e.preventDefault(); this.deleteAtCursors(false); return; }

        // Arrow / Home / End / PageUp / PageDown movement
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(key) && !e.altKey) {
          e.preventDefault();
          this.moveCursors(key, e.shiftKey, meta);
        }
      };
    }

    doCopyCut(isCut, clipData) {
      const full = this.lines.join("\n");
      const texts = [];
      for (const s of this.buf.selections) {
        if (s.aLine === s.hLine && s.aCol === s.hCol) {
          texts.push((this.lines[s.hLine - 1] || "") + "\n");
        } else {
          const a = this.posToOffset(s.aLine, s.aCol), h = this.posToOffset(s.hLine, s.hCol);
          texts.push(full.slice(Math.min(a, h), Math.max(a, h)));
        }
      }
      const joined = texts.join("\n");
      if (clipData) clipData.setData("text/plain", joined);
      window.lcodeRpc("clipboard.set", { text: joined }).catch(() => {});
      if (isCut) {
        const p = this.primarySel();
        if (p.aLine === p.hLine && p.aCol === p.hCol) this.execEditorCommand("editor.action.deleteLines");
        else this.insertTextAtCursors("");
      }
    }

    moveCursors(key, extend, meta) {
      const pageLines = Math.max(5, Math.floor((this.scroller.clientHeight || 400) / this.lineH) - 2);
      for (const s of this.buf.selections) {
        let l = s.hLine, c = s.hCol;
        const lnLen = (this.lines[l - 1] || "").length;
        if (key === "ArrowLeft") {
          if (meta) c = 1;
          else if (c > 1) c--;
          else if (l > 1) { l--; c = (this.lines[l - 1] || "").length + 1; }
        } else if (key === "ArrowRight") {
          if (meta) c = lnLen + 1;
          else if (c <= lnLen) c++;
          else if (l < this.lines.length) { l++; c = 1; }
        } else if (key === "ArrowUp") {
          if (meta) { l = 1; c = 1; }
          else if (l > 1) { l--; c = Math.min(c, (this.lines[l - 1] || "").length + 1); }
        } else if (key === "ArrowDown") {
          if (meta) { l = this.lines.length; c = (this.lines[l - 1] || "").length + 1; }
          else if (l < this.lines.length) { l++; c = Math.min(c, (this.lines[l - 1] || "").length + 1); }
        } else if (key === "Home") c = 1;
        else if (key === "End") c = lnLen + 1;
        else if (key === "PageUp") { l = Math.max(1, l - pageLines); c = Math.min(c, (this.lines[l - 1] || "").length + 1); }
        else if (key === "PageDown") { l = Math.min(this.lines.length, l + pageLines); c = Math.min(c, (this.lines[l - 1] || "").length + 1); }

        s.hLine = l; s.hCol = c;
        if (!extend) { s.aLine = l; s.aCol = c; }
      }
      this.syncPrimaryCursor();
      this.ensurePrimaryVisible();
      this.renderViewport();
    }
  }

  window.LCodeEditor = {
    mount(container, group, tab, groupIdx) {
      if (tab.kind === "diff") {
        instances.delete(groupIdx);
        mountDiffEditor(container, tab);
        return;
      }
      if (tab.kind === "code" && window.LCODE_STATE.buffers[tab.path]) {
        const inst = new CodeEditorInstance(container, group, tab, groupIdx);
        instances.set(groupIdx, inst);
      }
    },
    execCommand(groupIdx, cmd, arg) {
      const inst = instances.get(groupIdx);
      return (inst && !inst.buf.binary && inst.scroller) ? inst.execEditorCommand(cmd, arg) : false;
    },
    revealLine(groupIdx, line, col) {
      const inst = instances.get(groupIdx);
      if (inst && !inst.buf.binary && inst.scroller) inst.revealLine(line, col);
    },
    refreshGutter(filePath) {
      for (const inst of instances.values()) {
        if (inst.tab && inst.tab.path === filePath && !inst.buf.binary && inst.scroller) inst.renderViewport();
      }
    },
    onDiagnostics(filePath) {
      for (const inst of instances.values()) {
        if (inst.tab && inst.tab.path === filePath && !inst.buf.binary && inst.scroller) inst.renderViewport();
      }
    },
    onThemeChanged() {
      for (const inst of instances.values()) {
        if (!inst.buf.binary && inst.scroller) {
          inst.renderViewport();
          inst.drawMinimap();
        }
      }
    },
    registerGrammar(langId, rules) {
      customGrammars.set(langId, rules);
    }
  };
})();
