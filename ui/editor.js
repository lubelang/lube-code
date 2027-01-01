// editor.js - 100% From-Scratch Multi-Cursor Code Editor, Syntax/TextMate Tokenizer, Canvas Minimap, IntelliSense & Diff Editor
(function () {
  const instances = new Map(); // groupIdx -> EditorInstance
  const diffInstances = new Map(); // groupIdx -> DiffController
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

  function getEffectiveZoom(el) {
    try {
      if (el && el.clientHeight > 0) {
        const r = el.getBoundingClientRect();
        if (r.height > 0) return r.height / el.clientHeight;
      }
      const rootZ = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--zoom-scale"));
      if (Number.isFinite(rootZ) && rootZ > 0.1) return rootZ;
      const bodyZ = parseFloat(getComputedStyle(document.body).zoom);
      if (Number.isFinite(bodyZ) && bodyZ > 0.1) return bodyZ;
    } catch (_) {}
    return 1;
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
        probe.style.cssText = `position:fixed;left:-9999px;top:-9999px;visibility:hidden;white-space:pre;font-family:${fam};font-size:${fontSize}px;font-weight:${weight};font-variant-ligatures:none;zoom:1;`;
        probe.textContent = "MMMMMMMMMMMMMMMMMMMM";
        document.body.appendChild(probe);
        const rawW = probe.getBoundingClientRect().width;
        const bodyZ = parseFloat(getComputedStyle(document.body).zoom);
        const w = (rawW / (Number.isFinite(bodyZ) && bodyZ > 0.1 ? bodyZ : 1)) / 20;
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

  /* ---------------- Patience + Myers Linear-Space Line Diff ---------------- */
  function computeLineDiff(origText, modText) {
    const a = String(origText || "").split(/\r?\n/);
    const b = String(modText || "").split(/\r?\n/);
    const rows = [];

    function pushEq(ia, ib) {
      rows.push({ lNum: ia + 1, lTxt: a[ia], lKind: "", rNum: ib + 1, rTxt: b[ib], rKind: "" });
    }
    function pushDel(ia) {
      rows.push({ lNum: ia + 1, lTxt: a[ia], lKind: "del", rNum: "", rTxt: "", rKind: "pad" });
    }
    function pushIns(ib) {
      rows.push({ lNum: "", lTxt: "", lKind: "pad", rNum: ib + 1, rTxt: b[ib], rKind: "ins" });
    }

    function dpDiff(aStart, aEnd, bStart, bEnd) {
      const M = aEnd - aStart, N = bEnd - bStart;
      const dp = Array.from({ length: M + 1 }, () => new Int32Array(N + 1));
      for (let i = M - 1; i >= 0; i--) {
        for (let j = N - 1; j >= 0; j--) {
          dp[i][j] = a[aStart + i] === b[bStart + j]
            ? 1 + dp[i + 1][j + 1]
            : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      let i = 0, j = 0;
      while (i < M || j < N) {
        if (i < M && j < N && a[aStart + i] === b[bStart + j]) {
          pushEq(aStart + i, bStart + j);
          i++; j++;
        } else if (j < N && (i === M || dp[i][j + 1] >= dp[i + 1][j])) {
          pushIns(bStart + j);
          j++;
        } else {
          pushDel(aStart + i);
          i++;
        }
      }
    }

    function findUniqueAnchors(aStart, aEnd, bStart, bEnd) {
      const countA = new Map();
      const idxA = new Map();
      for (let i = aStart; i < aEnd; i++) {
        const ln = a[i];
        const c = (countA.get(ln) || 0) + 1;
        countA.set(ln, c);
        if (c === 1) idxA.set(ln, i);
      }
      const countB = new Map();
      const idxB = new Map();
      for (let j = bStart; j < bEnd; j++) {
        const ln = b[j];
        if (countA.get(ln) !== 1) continue;
        const c = (countB.get(ln) || 0) + 1;
        countB.set(ln, c);
        if (c === 1) idxB.set(ln, j);
      }
      const pairs = [];
      for (const [ln, ja] of idxA) {
        if (countA.get(ln) === 1 && countB.get(ln) === 1) {
          pairs.push([ja, idxB.get(ln)]);
        }
      }
      if (pairs.length === 0) return [];

      // Patience LIS over ib ordered by ia
      const tails = [];
      const tailIdx = [];
      const prev = new Int32Array(pairs.length).fill(-1);
      for (let p = 0; p < pairs.length; p++) {
        const jb = pairs[p][1];
        let lo = 0, hi = tails.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (tails[mid] < jb) lo = mid + 1;
          else hi = mid;
        }
        tails[lo] = jb;
        tailIdx[lo] = p;
        if (lo > 0) prev[p] = tailIdx[lo - 1];
      }
      const out = [];
      for (let cur = tailIdx[tails.length - 1]; cur >= 0; cur = prev[cur]) {
        out.push(pairs[cur]);
      }
      out.reverse();
      return out;
    }

    function findMiddleSnake(aStart, aEnd, bStart, bEnd) {
      const M = aEnd - aStart, N = bEnd - bStart;
      const max = M + N;
      const delta = M - N;
      const odd = (delta & 1) !== 0;
      const offset = max + 1;
      const vf = new Int32Array(2 * max + 3);
      const vb = new Int32Array(2 * max + 3);
      vf[offset + 1] = 0;
      vb[offset + 1] = 0;
      const maxD = Math.min(Math.ceil(max / 2), 2000);

      for (let d = 0; d <= maxD; d++) {
        for (let k = -d; k <= d; k += 2) {
          const down = k === -d || (k !== d && vf[offset + k - 1] < vf[offset + k + 1]);
          const sx = down ? vf[offset + k + 1] : vf[offset + k - 1] + 1;
          const sy = sx - k;
          let x = sx, y = sy;
          while (x < M && y < N && a[aStart + x] === b[bStart + y]) { x++; y++; }
          vf[offset + k] = x;
          if (odd) {
            const c = delta - k;
            if (c >= -(d - 1) && c <= (d - 1)) {
              const revX = M - vb[offset + c];
              if (x >= revX) return { sx: aStart + sx, sy: bStart + sy, ex: aStart + x, ey: bStart + y };
            }
          }
        }
        for (let c = -d; c <= d; c += 2) {
          const up = c === -d || (c !== d && vb[offset + c - 1] < vb[offset + c + 1]);
          const uRev = up ? vb[offset + c + 1] : vb[offset + c - 1] + 1;
          const vRev = uRev - c;
          let rx = M - uRev, ry = N - vRev;
          const ex = rx, ey = ry;
          while (rx > 0 && ry > 0 && a[aStart + rx - 1] === b[bStart + ry - 1]) { rx--; ry--; }
          vb[offset + c] = M - rx;
          if (!odd) {
            const k = delta - c;
            if (k >= -d && k <= d) {
              const fx = vf[offset + k];
              if (fx >= rx) return { sx: aStart + rx, sy: bStart + ry, ex: aStart + ex, ey: bStart + ey };
            }
          }
        }
      }
      return null;
    }

    function diffRange(aStart, aEnd, bStart, bEnd, allowAnchors = true) {
      while (aStart < aEnd && bStart < bEnd && a[aStart] === b[bStart]) {
        pushEq(aStart, bStart);
        aStart++; bStart++;
      }
      let suffix = 0;
      while (aEnd > aStart && bEnd > bStart && a[aEnd - 1] === b[bEnd - 1]) {
        aEnd--; bEnd--; suffix++;
      }

      const M = aEnd - aStart, N = bEnd - bStart;
      if (M === 0) {
        for (let j = bStart; j < bEnd; j++) pushIns(j);
      } else if (N === 0) {
        for (let i = aStart; i < aEnd; i++) pushDel(i);
      } else if (M * N <= 40000) {
        dpDiff(aStart, aEnd, bStart, bEnd);
      } else {
        const anchors = allowAnchors ? findUniqueAnchors(aStart, aEnd, bStart, bEnd) : [];
        if (anchors.length > 0) {
          let curA = aStart, curB = bStart;
          for (const [anchA, anchB] of anchors) {
            diffRange(curA, anchA, curB, anchB, false);
            pushEq(anchA, anchB);
            curA = anchA + 1;
            curB = anchB + 1;
          }
          diffRange(curA, aEnd, curB, bEnd, false);
        } else {
          const snake = findMiddleSnake(aStart, aEnd, bStart, bEnd);
          if (snake && (snake.sx < aEnd || snake.sy < bEnd) && (snake.ex > aStart || snake.ey > bStart)) {
            diffRange(aStart, snake.sx, bStart, snake.sy, true);
            for (let x = snake.sx, y = snake.sy; x < snake.ex && y < snake.ey; x++, y++) {
              pushEq(x, y);
            }
            diffRange(snake.ex, aEnd, snake.ey, bEnd, true);
          } else {
            // Bounded fallback for gigantic un-anchorable files (>4000 edits in one block)
            const max = Math.max(M, N);
            for (let k = 0; k < max; k++) {
              if (k < M && k < N && a[aStart + k] === b[bStart + k]) pushEq(aStart + k, bStart + k);
              else {
                if (k < M) pushDel(aStart + k);
                if (k < N) pushIns(bStart + k);
              }
            }
          }
        }
      }

      for (let s = 0; s < suffix; s++) {
        pushEq(aEnd + s, bEnd + s);
      }
    }

    diffRange(0, a.length, 0, b.length, true);
    return rows;
  }

  function buildDiffOverviewMarkersHtml(rows) {
    const total = Math.max(1, rows.length);
    const delSegs = [];
    const insSegs = [];
    let delSeg = null;
    let insSeg = null;

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      if (r.lKind === "del") {
        if (!delSeg) delSeg = { start: idx, end: idx, count: 1, firstLine: r.lNum || (idx + 1) };
        else { delSeg.end = idx; delSeg.count++; }
      } else if (delSeg) {
        delSegs.push(delSeg);
        delSeg = null;
      }
      if (r.rKind === "ins") {
        if (!insSeg) insSeg = { start: idx, end: idx, count: 1, firstLine: r.rNum || (idx + 1) };
        else { insSeg.end = idx; insSeg.count++; }
      } else if (insSeg) {
        insSegs.push(insSeg);
        insSeg = null;
      }
    }
    if (delSeg) delSegs.push(delSeg);
    if (insSeg) insSegs.push(insSeg);

    function renderSegs(segs, kind) {
      let list = segs;
      if (segs.length > 400) {
        const minGap = total / 400;
        list = [];
        let cur = null;
        for (const s of segs) {
          if (!cur) cur = Object.assign({}, s);
          else if (s.start - cur.end <= minGap) {
            cur.end = s.end;
            cur.count += s.count;
          } else {
            list.push(cur);
            cur = Object.assign({}, s);
          }
        }
        if (cur) list.push(cur);
      }
      const marks = new Array(list.length);
      for (let i = 0; i < list.length; i++) {
        const seg = list[i];
        const topPct = (seg.start / total) * 100;
        const hPct = ((seg.end - seg.start + 1) / total) * 100;
        const label = kind === "del"
          ? `-${seg.count} line${seg.count === 1 ? "" : "s"} (L${seg.firstLine})`
          : `+${seg.count} line${seg.count === 1 ? "" : "s"} (L${seg.firstLine})`;
        marks[i] = `<div class="diff-ov-mark ${kind}" data-ov-row="${seg.start}" style="top:${topPct.toFixed(3)}%;height:${hPct.toFixed(3)}%" title="${esc(label)}"></div>`;
      }
      return marks.join("");
    }

    return renderSegs(delSegs, "del") + renderSegs(insSegs, "ins");
  }

  function computeDiffHunks(rows) {
    const hunks = [];
    let cur = null;
    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      if (r.lKind || r.rKind) {
        if (!cur) {
          cur = { startRow: idx, endRow: idx, firstLine: r.rNum || r.lNum || (idx + 1) };
        } else {
          cur.endRow = idx;
        }
      } else if (cur) {
        hunks.push(cur);
        cur = null;
      }
    }
    if (cur) hunks.push(cur);
    return hunks;
  }

  function updateDiffNavIndicator(groupIdx, activeIdx, total) {
    const countEl = document.querySelector(`[data-diff-count="${groupIdx}"]`);
    if (countEl) {
      countEl.textContent = total > 0 ? `${activeIdx + 1} / ${total}` : "0 / 0";
    }
    document.querySelectorAll(`[data-diff-nav][data-gidx="${groupIdx}"]`).forEach(btn => {
      btn.classList.toggle("disabled", total <= 0);
    });
  }

  function highlightDiffText(txt, lang) {
    if (!txt) return "";
    if (txt.length > 2000) return esc(txt);
    return highlightLine(txt, lang, true);
  }

  function measureDiffMaxCols(rows, tabSize) {
    let maxCols = 0;
    const tabPad = Math.max(1, tabSize - 1);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      for (let side = 0; side < 2; side++) {
        const s = side === 0 ? r.lTxt : r.rTxt;
        if (!s) continue;
        let len = s.length;
        if (s.indexOf("\t") >= 0) {
          for (let k = 0; k < s.length; k++) if (s.charCodeAt(k) === 9) len += tabPad;
        }
        if (len > maxCols) maxCols = len;
      }
    }
    return maxCols;
  }

  function mountDiffEditor(container, tab, groupIdx = 0) {
    const d = tab.diffData || { original: "", modified: "", file: tab.path || "" };
    const lang = window.LCODE_ICONS.languageForFile(d.file || tab.title).id;
    const settings = (window.LCODE_STATE && window.LCODE_STATE.settings) || {};
    const fontSize = Number(settings["editor.fontSize"] || 13);
    const lineH = Number(settings["editor.lineHeight"] || 20);
    const tabSz = Number(settings["editor.tabSize"] || 2);
    const charW = measureCharWidth(fontSize);

    let cache = tab._diffCache;
    const cacheHit = !!(
      cache &&
      cache.original === d.original &&
      cache.modified === d.modified &&
      cache.file === (d.file || "") &&
      cache.lang === lang
    );
    if (!cacheHit) {
      const rows = computeLineDiff(d.original, d.modified);
      const hunks = computeDiffHunks(rows);
      const overviewMarksHtml = buildDiffOverviewMarkersHtml(rows);
      const maxCols = measureDiffMaxCols(rows, tabSz);
      cache = {
        original: d.original,
        modified: d.modified,
        file: d.file || "",
        lang,
        rows,
        hunks,
        overviewMarksHtml,
        maxCols,
        lHtml: new Array(rows.length),
        rHtml: new Array(rows.length)
      };
      tab._diffCache = cache;
    }

    const { rows, hunks, overviewMarksHtml, maxCols } = cache;
    const lnW = Math.max(46, String(rows.length).length * 9 + 14);
    const totalH = Math.max(lineH, rows.length * lineH + 40);
    const spacerW = Math.ceil(lnW + maxCols * charW + 64);

    let targetRowIdx = -1;
    if (tab.diffLine > 0) {
      for (let idx = 0; idx < rows.length; idx++) {
        if (Number(rows[idx].rNum) === tab.diffLine) { targetRowIdx = idx; break; }
      }
    }

    const ratio = typeof tab.diffSplitRatio === "number" ? tab.diffSplitRatio : 0.5;
    container.innerHTML = `
      <div class="diff-container" style="--diff-line-h:${lineH}px;--diff-ln-w:${lnW}px">
        <div class="diff-pane" id="diff-left" style="flex:${ratio} 1 0%">
          <div class="diff-spacer" style="height:${totalH}px;width:${spacerW}px"><div class="diff-viewport" id="diff-vp-left"></div></div>
        </div>
        <div class="sash-v diff-sash" title="Drag to resize diff panes (double-click to reset)"></div>
        <div class="diff-pane" id="diff-right" style="flex:${1 - ratio} 1 0%;border-right:none">
          <div class="diff-spacer" style="height:${totalH}px;width:${spacerW}px"><div class="diff-viewport" id="diff-vp-right"></div></div>
        </div>
        <div class="diff-overview" id="diff-overview" title="Click or drag to jump to changes">
          <div class="diff-overview-viewport"></div>
          ${overviewMarksHtml}
        </div>
      </div>
    `;
    const wrap = container.querySelector(".diff-container");
    const lp = container.querySelector("#diff-left");
    const rp = container.querySelector("#diff-right");
    const vpLeft = container.querySelector("#diff-vp-left");
    const vpRight = container.querySelector("#diff-vp-right");
    const sash = container.querySelector(".diff-sash");
    const ov = container.querySelector("#diff-overview");
    const ovViewport = container.querySelector(".diff-overview-viewport");

    let activeHunkIdx = -1;
    let lastRenderedFirst = -1;
    let lastRenderedLast = -1;
    let lastRenderedHunk = -2;

    function syncOverviewViewport() {
      if (!ovViewport || !rp) return;
      const sh = Math.max(1, rp.scrollHeight || totalH);
      const ch = Math.max(1, rp.clientHeight || 720);
      const topPct = Math.min(100, Math.max(0, (rp.scrollTop / sh) * 100));
      const hPct = Math.min(100, Math.max(2, (ch / sh) * 100));
      ovViewport.style.top = `${topPct.toFixed(3)}%`;
      ovViewport.style.height = `${hPct.toFixed(3)}%`;
    }

    function renderDiffViewport(force = false) {
      if (!lp || !rp || !vpLeft || !vpRight) return;
      if (rows.length === 0) {
        vpLeft.innerHTML = "";
        vpRight.innerHTML = "";
        return;
      }
      const st = rp.scrollTop;
      const ch = rp.clientHeight || lp.clientHeight || 720;
      const firstVis = Math.max(0, Math.floor(st / lineH) - 10);
      const lastVis = Math.min(rows.length - 1, Math.ceil((st + ch) / lineH) + 12);
      if (!force && firstVis === lastRenderedFirst && lastVis === lastRenderedLast && activeHunkIdx === lastRenderedHunk) {
        return;
      }
      lastRenderedFirst = firstVis;
      lastRenderedLast = lastVis;
      lastRenderedHunk = activeHunkIdx;

      const activeHunk = (activeHunkIdx >= 0 && activeHunkIdx < hunks.length) ? hunks[activeHunkIdx] : null;
      const lOut = [];
      const rOut = [];
      for (let idx = firstVis; idx <= lastVis; idx++) {
        const r = rows[idx];
        let lCode = cache.lHtml[idx];
        let rCode;
        if (r.lKind === "" && r.rKind === "") {
          if (lCode === undefined) {
            lCode = highlightDiffText(r.lTxt, lang);
            cache.lHtml[idx] = lCode;
          }
          rCode = lCode;
          cache.rHtml[idx] = lCode;
        } else {
          if (lCode === undefined) {
            lCode = highlightDiffText(r.lTxt, lang);
            cache.lHtml[idx] = lCode;
          }
          rCode = cache.rHtml[idx];
          if (rCode === undefined) {
            rCode = highlightDiffText(r.rTxt, lang);
            cache.rHtml[idx] = rCode;
          }
        }
        const top = idx * lineH;
        const activeCls = (activeHunk && idx >= activeHunk.startRow && idx <= activeHunk.endRow) ? " hunk-active" : "";
        lOut.push(`<div class="diff-line ${r.lKind}${activeCls}" style="top:${top}px"><span class="diff-ln">${r.lNum}</span><span>${lCode}</span></div>`);
        rOut.push(`<div class="diff-line ${r.rKind}${activeCls}" style="top:${top}px"><span class="diff-ln">${r.rNum}</span><span>${rCode}</span></div>`);
      }
      vpLeft.innerHTML = lOut.join("");
      vpRight.innerHTML = rOut.join("");
    }

    let syncing = false;
    function setDiffScrollTop(nextTop, nextLeft) {
      syncing = true;
      const ch = rp.clientHeight || 0;
      const sh = Math.max(totalH, rp.scrollHeight || 0);
      const maxS = ch > 0 ? Math.max(0, sh - ch) : sh;
      const clamped = Math.max(0, Math.min(maxS, nextTop));
      lp.scrollTop = clamped;
      rp.scrollTop = clamped;
      if (typeof nextLeft === "number") {
        lp.scrollLeft = nextLeft;
        rp.scrollLeft = nextLeft;
      }
      tab.diffScrollTop = rp.scrollTop;
      tab.diffScrollLeft = rp.scrollLeft;
      syncOverviewViewport();
      renderDiffViewport(false);
      syncing = false;
    }

    function scrollToDiffRow(rowIdx) {
      if (!rp || !lp || rowIdx < 0) return;
      const top = Math.max(0, rowIdx * lineH - 80);
      setDiffScrollTop(top);
    }

    function setActiveHunk(idx, shouldScroll) {
      if (hunks.length === 0) {
        activeHunkIdx = -1;
        tab.diffHunkIdx = -1;
        updateDiffNavIndicator(groupIdx, -1, 0);
        renderDiffViewport(false);
        return false;
      }
      activeHunkIdx = ((idx % hunks.length) + hunks.length) % hunks.length;
      tab.diffHunkIdx = activeHunkIdx;
      updateDiffNavIndicator(groupIdx, activeHunkIdx, hunks.length);
      if (shouldScroll) scrollToDiffRow(hunks[activeHunkIdx].startRow);
      else renderDiffViewport(false);
      return true;
    }

    let initHunk = 0;
    if (targetRowIdx >= 0) {
      const exact = hunks.findIndex(h => targetRowIdx >= h.startRow && targetRowIdx <= h.endRow);
      if (exact >= 0) initHunk = exact;
      else {
        const next = hunks.findIndex(h => h.startRow >= targetRowIdx);
        initHunk = next >= 0 ? next : Math.max(0, hunks.length - 1);
      }
    } else if (typeof tab.diffHunkIdx === "number" && tab.diffHunkIdx >= 0 && tab.diffHunkIdx < hunks.length) {
      initHunk = tab.diffHunkIdx;
    }

    const shouldApplyTargetLine = targetRowIdx >= 0 && tab._diffLineApplied !== tab.diffLine;
    const hasSavedScroll = cacheHit && typeof tab.diffScrollTop === "number";

    if (shouldApplyTargetLine) {
      tab._diffLineApplied = tab.diffLine;
      setActiveHunk(initHunk, false);
      scrollToDiffRow(targetRowIdx);
    } else if (hasSavedScroll) {
      if (hunks.length > 0) setActiveHunk(initHunk, false);
      else setActiveHunk(-1, false);
      setDiffScrollTop(tab.diffScrollTop, tab.diffScrollLeft || 0);
    } else if (hunks.length > 0) {
      setActiveHunk(initHunk, true);
    } else {
      setActiveHunk(-1, false);
      syncOverviewViewport();
    }
    if (lastRenderedFirst < 0) renderDiffViewport(true);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        syncOverviewViewport();
        renderDiffViewport(false);
      });
    }

    diffInstances.set(groupIdx, {
      hunks,
      step(delta) {
        if (hunks.length === 0) return false;
        const base = activeHunkIdx < 0 ? 0 : activeHunkIdx;
        return setActiveHunk(base + delta, true);
      },
      getStatus() {
        return { activeIdx: activeHunkIdx, total: hunks.length };
      }
    });

    function onPaneScroll(src, dst) {
      if (syncing) return;
      syncing = true;
      if (Math.abs(dst.scrollTop - src.scrollTop) >= 1) dst.scrollTop = src.scrollTop;
      if (Math.abs(dst.scrollLeft - src.scrollLeft) >= 1) dst.scrollLeft = src.scrollLeft;
      tab.diffScrollTop = src.scrollTop;
      tab.diffScrollLeft = src.scrollLeft;
      syncOverviewViewport();
      renderDiffViewport(false);
      syncing = false;
    }
    lp.onscroll = () => onPaneScroll(lp, rp);
    rp.onscroll = () => onPaneScroll(rp, lp);

    if (ov && rp && lp) {
      const scrollToOverviewClientY = (clientY) => {
        const rect = ov.getBoundingClientRect();
        if (rect.height <= 0) return;
        const frac = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
        const sh = Math.max(totalH, rp.scrollHeight || 0);
        const ch = rp.clientHeight || 720;
        const maxScroll = Math.max(0, sh - ch);
        setDiffScrollTop(Math.max(0, Math.min(maxScroll, frac * sh - ch / 2)));
      };
      ov.onmousedown = (e) => {
        e.preventDefault();
        const markAttr = e.target && e.target.dataset ? e.target.dataset.ovRow : "";
        if (markAttr !== "" && markAttr !== undefined && rows[Number(markAttr)]) {
          const rowNum = Number(markAttr);
          const hunkIdx = hunks.findIndex(h => rowNum >= h.startRow && rowNum <= h.endRow);
          if (hunkIdx >= 0) setActiveHunk(hunkIdx, true);
          else scrollToDiffRow(rowNum);
        } else {
          scrollToOverviewClientY(e.clientY);
        }
        const onMove = (ev) => scrollToOverviewClientY(ev.clientY);
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      };
    }
    if (typeof ResizeObserver !== "undefined" && rp) {
      const ro = new ResizeObserver(() => {
        syncOverviewViewport();
        renderDiffViewport(false);
      });
      ro.observe(rp);
    }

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
      const rawContent = this.buf.content || "";
      this.eol = this.buf.eol || (/\r\n/.test(rawContent) ? "\r\n" : "\n");
      this.buf.eol = this.eol;
      this.lines = rawContent.replace(/\r\n?/g, "\n").split("\n");
      if (!this.buf.folded) this.buf.folded = new Set();
      this.folded = this.buf.folded; // line numbers (1-indexed) whose blocks are collapsed
      if (!this.buf.selections || this.buf.selections.length === 0) {
        const c = this.buf.cursor || { line: 1, col: 1 };
        this.buf.selections = [{ aLine: c.line, aCol: c.col, hLine: c.line, hCol: c.col }];
      } else {
        this.buf.selections = this.buf.selections.map(s => {
          const a = this.clampPos(s.aLine || 1, s.aCol || 1);
          const h = this.clampPos(s.hLine || a.line, s.hCol || a.col);
          return { aLine: a.line, aCol: a.col, hLine: h.line, hCol: h.col };
        });
      }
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
      this.selBar = null; // { startLine, endLine, x, y, hasDiag }
      this.quickFix = null; // { line, x, y, items, idx }
      this.inlineChat = null; // { startLine, endLine, startCol, endCol, y, x, agentId, prompt, streamId, statusText }
      this._hoverCardEntered = false;
      this._hoverHideTimer = null;
      this._hoverShowTimer = null;
      this._selSyncTimer = null;
      this._isComposing = false;
      this._handledClipEvent = false;
      this._handledPasteEvent = false;
      this.autoSaveTimer = null;
      this._measureCtx = null;
      this._lastFontSpec = "";

      this.syncTypographyMetrics();
      this.buildDOM();
      if (this.buf.binary || !this.scroller) return;
      this.rebuildVisibleMap();
      this.scroller.scrollTop = this.buf.scrollTop || 0;
      this.scroller.scrollLeft = this.buf.scrollLeft || 0;
      this.normalizeSelections();
      this.renderViewport();
      this.syncTextareaPos();
      this.drawMinimap();
    }

    syncTypographyMetrics() {
      const settings = this.S.settings || {};
      this.fontSize = Number(settings["editor.fontSize"] || 13);
      this.lineH = Number(settings["editor.lineHeight"] || 20);
      this.tabSz = Math.max(1, Number(settings["editor.tabSize"] || 2));
      this.fontFam = settings["editor.fontFamily"] || "Menlo, Monaco, 'Courier New', monospace";
      this.fontWeight = String(settings["editor.fontWeight"] || "400");
      this.charW = measureCharWidth(this.fontSize);
      try {
        if (!this._measureCtx && document) {
          this._measureCtx = document.createElement("canvas").getContext("2d");
        }
        if (this._measureCtx) {
          const fsSpec = `${this.fontWeight === "normal" ? "400" : this.fontWeight} ${this.fontSize}px ${this.fontFam}`;
          this._measureCtx.font = fsSpec;
          this._lastFontSpec = fsSpec;
          const sp = this._measureCtx.measureText(" ").width;
          const wm = this._measureCtx.measureText("iiiiWWWW").width / 8;
          this._spaceW = sp > 1 ? sp : this.charW;
          this._isMonospace = Math.abs(wm - this.charW) < 0.08 && Math.abs(this._spaceW - this.charW) < 0.08;
        } else {
          this._spaceW = this.charW;
          this._isMonospace = true;
        }
      } catch (_) {
        this._spaceW = this.charW;
        this._isMonospace = true;
      }
    }

    isLineHeadingBold(line1) {
      const langId = this.buf.language ? this.buf.language.id : "plaintext";
      return langId === "markdown" && /^#{1,6}\s/.test(this.lines[line1 - 1] || "");
    }

    measureLineX(lineStr, col0, isBold = false) {
      if (!lineStr || col0 <= 0) return Math.max(0, col0) * this.charW;
      const n = Math.min(col0, lineStr.length);
      let simple = !isBold && this._isMonospace;
      if (simple) {
        for (let i = 0; i < n; i++) {
          const cc = lineStr.charCodeAt(i);
          if (cc < 32 || cc >= 127) { simple = false; break; }
        }
      }
      if (simple) {
        return (n + Math.max(0, col0 - lineStr.length)) * this.charW;
      }
      const ctx = this._measureCtx;
      if (!ctx) return col0 * this.charW;
      const fsSpec = `${isBold ? "700" : (this.fontWeight === "normal" ? "400" : this.fontWeight)} ${this.fontSize}px ${this.fontFam}`;
      if (this._lastFontSpec !== fsSpec) {
        ctx.font = fsSpec;
        this._lastFontSpec = fsSpec;
      }
      const tabUnit = this.tabSz * (this._spaceW || this.charW);
      let x = 0;
      let segStart = 0;
      for (let i = 0; i <= n; i++) {
        if (i === n || lineStr.charCodeAt(i) === 9) {
          if (i > segStart) x += ctx.measureText(lineStr.slice(segStart, i)).width;
          if (i < n) x = (Math.floor((x + 1e-4) / tabUnit) + 1) * tabUnit;
          segStart = i + 1;
        }
      }
      if (col0 > lineStr.length) x += (col0 - lineStr.length) * this.charW;
      return x;
    }

    xToCol(lineStr, localX, isBold = false) {
      const len = lineStr.length;
      if (len === 0 || localX <= 0) return 1;
      let simple = !isBold && this._isMonospace;
      if (simple) {
        for (let i = 0; i < len; i++) {
          const cc = lineStr.charCodeAt(i);
          if (cc < 32 || cc >= 127) { simple = false; break; }
        }
      }
      if (simple) {
        return Math.max(1, Math.min(len + 1, Math.round(localX / this.charW) + 1));
      }
      // Binary search visual X on codepoint boundaries
      let lo = 0, hi = len;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const x0 = this.measureLineX(lineStr, mid, isBold);
        let next = mid + 1;
        if (next < len) {
          const cc = lineStr.charCodeAt(next);
          if (cc >= 0xDC00 && cc <= 0xDFFF) next++;
        }
        const x1 = this.measureLineX(lineStr, next, isBold);
        if (localX < (x0 + x1) * 0.5) hi = mid;
        else lo = next;
      }
      if (lo > 0 && lo < len) {
        const cc = lineStr.charCodeAt(lo);
        if (cc >= 0xDC00 && cc <= 0xDFFF) lo++;
      }
      return Math.max(1, Math.min(len + 1, lo + 1));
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
        let maxPx = 0;
        for (let i = 0; i < this.lines.length; i++) {
          const s = this.lines[i];
          if (!s) continue;
          const px = this.measureLineX(s, s.length, this.isLineHeadingBold(i + 1));
          if (px > maxPx) maxPx = px;
        }
        this.spacer.style.width = Math.ceil(72 + maxPx + 140) + "px";
      }
    }

    isWordChar(ch) {
      if (!ch) return false;
      return /[A-Za-z0-9_$]/.test(ch) || ch.charCodeAt(0) >= 128 && !/\s/.test(ch);
    }

    stepColLeft(str, col1) {
      if (col1 <= 1) return 1;
      let idx = Math.min(col1 - 1, str.length) - 1;
      if (idx > 0) {
        const lo = str.charCodeAt(idx), hi = str.charCodeAt(idx - 1);
        if (lo >= 0xDC00 && lo <= 0xDFFF && hi >= 0xD800 && hi <= 0xDBFF) idx--;
      }
      return idx + 1;
    }

    stepColRight(str, col1) {
      const len = str.length;
      if (col1 > len) return len + 1;
      let idx = Math.max(0, col1 - 1) + 1;
      if (idx < len) {
        const hi = str.charCodeAt(idx - 1), lo = str.charCodeAt(idx);
        if (hi >= 0xD800 && hi <= 0xDBFF && lo >= 0xDC00 && lo <= 0xDFFF) idx++;
      }
      return Math.min(len + 1, idx + 1);
    }

    wordRangeAt(lineStr, col0) {
      const len = lineStr.length;
      if (len === 0) return { startCol: 1, endCol: 1 };
      let idx = Math.max(0, Math.min(len - 1, col0));
      if (col0 >= len) idx = len - 1;
      const ch = lineStr[idx];
      if (this.isWordChar(ch)) {
        let l = idx, r = idx + 1;
        while (l > 0 && this.isWordChar(lineStr[l - 1])) l--;
        while (r < len && this.isWordChar(lineStr[r])) r++;
        return { startCol: l + 1, endCol: r + 1 };
      }
      if (/[ \t]/.test(ch)) {
        let l = idx, r = idx + 1;
        while (l > 0 && /[ \t]/.test(lineStr[l - 1])) l--;
        while (r < len && /[ \t]/.test(lineStr[r])) r++;
        return { startCol: l + 1, endCol: r + 1 };
      }
      let l = idx, r = idx + 1;
      while (l > 0 && !this.isWordChar(lineStr[l - 1]) && !/[ \t]/.test(lineStr[l - 1])) l--;
      while (r < len && !this.isWordChar(lineStr[r]) && !/[ \t]/.test(lineStr[r])) r++;
      return { startCol: l + 1, endCol: r + 1 };
    }

    prevWordPos(line1, col1) {
      if (col1 <= 1) {
        if (line1 <= 1) return { line: 1, col: 1 };
        const pl = line1 - 1;
        return { line: pl, col: (this.lines[pl - 1] || "").length + 1 };
      }
      const ln = this.lines[line1 - 1] || "";
      let i = Math.min(col1 - 1, ln.length);
      while (i > 0 && /[ \t]/.test(ln[i - 1])) i--;
      if (i > 0) {
        if (this.isWordChar(ln[i - 1])) {
          while (i > 0 && this.isWordChar(ln[i - 1])) i--;
        } else {
          while (i > 0 && !this.isWordChar(ln[i - 1]) && !/[ \t]/.test(ln[i - 1])) i--;
        }
      }
      return { line: line1, col: i + 1 };
    }

    nextWordPos(line1, col1) {
      const ln = this.lines[line1 - 1] || "";
      const len = ln.length;
      if (col1 > len) {
        if (line1 >= this.lines.length) return { line: this.lines.length, col: len + 1 };
        return { line: line1 + 1, col: 1 };
      }
      let i = Math.max(0, col1 - 1);
      while (i < len && /[ \t]/.test(ln[i])) i++;
      if (i < len) {
        if (this.isWordChar(ln[i])) {
          while (i < len && this.isWordChar(ln[i])) i++;
        } else {
          while (i < len && !this.isWordChar(ln[i]) && !/[ \t]/.test(ln[i])) i++;
        }
      }
      return { line: line1, col: i + 1 };
    }

    sortedSelBounds(s) {
      const forward = (s.aLine < s.hLine) || (s.aLine === s.hLine && s.aCol <= s.hCol);
      const startLine = forward ? s.aLine : s.hLine;
      const startCol = forward ? s.aCol : s.hCol;
      const endLine = forward ? s.hLine : s.aLine;
      const endCol = forward ? s.hCol : s.aCol;
      const hasSelection = !(startLine === endLine && startCol === endCol);
      return { startLine, startCol, endLine, endCol, hasSelection, forward };
    }

    effectiveLineSpan(s) {
      const b = this.sortedSelBounds(s);
      const hi = (b.endLine > b.startLine && b.endCol === 1) ? b.endLine - 1 : b.endLine;
      return { lo: b.startLine, hi: Math.max(b.startLine, hi) };
    }

    normalizeSelections() {
      if (!this.buf.selections || !this.buf.selections.length) {
        this.buf.selections = [{ aLine: 1, aCol: 1, hLine: 1, hCol: 1 }];
        return;
      }
      const primaryRef = this.buf.selections[this.buf.selections.length - 1];
      const tagged = this.buf.selections.map((s, idx) => {
        const a = this.clampPos(s.aLine, s.aCol);
        const h = this.clampPos(s.hLine, s.hCol);
        const norm = { aLine: a.line, aCol: a.col, hLine: h.line, hCol: h.col, _goalCol: s._goalCol };
        const stOff = this.posToOffset(a.line, a.col);
        const enOff = this.posToOffset(h.line, h.col);
        return {
          s: norm,
          lo: Math.min(stOff, enOff),
          hi: Math.max(stOff, enOff),
          isPrimary: idx === this.buf.selections.length - 1 || s === primaryRef
        };
      }).sort((x, y) => x.lo - y.lo || x.hi - y.hi);

      const merged = [];
      for (const item of tagged) {
        const prev = merged[merged.length - 1];
        if (prev && (item.lo < prev.hi || (item.lo === prev.hi && item.lo === item.hi && prev.lo === prev.hi) || (item.lo === prev.lo && item.hi === prev.hi))) {
          if (item.hi > prev.hi) {
            prev.hi = item.hi;
            const ep = this.offsetToPos(prev.hi);
            const sp = this.offsetToPos(prev.lo);
            prev.s = { aLine: sp.line, aCol: sp.col, hLine: ep.line, hCol: ep.col };
          }
          if (item.isPrimary) prev.isPrimary = true;
        } else {
          merged.push(item);
        }
      }
      let pIdx = merged.findIndex(m => m.isPrimary);
      if (pIdx < 0) pIdx = merged.length - 1;
      const ordered = [];
      for (let i = 0; i < merged.length; i++) {
        if (i !== pIdx) ordered.push(merged[i].s);
      }
      ordered.push(merged[pIdx].s);
      this.buf.selections = ordered;
    }

    syncTextareaPos() {
      if (!this.textarea || !this.root || !this.scroller) return;
      const p = this.primarySel();
      const visIdx = Math.max(0, this.visibleLines.indexOf(p.hLine));
      const cx = this.measureLineX(this.lines[p.hLine - 1] || "", p.hCol - 1, this.isLineHeadingBold(p.hLine));
      const rootW = this.root.clientWidth || 600;
      const rootH = this.root.clientHeight || 400;
      const left = Math.max(68, Math.min(rootW - 4, 68 + cx - (this.scroller.scrollLeft || 0)));
      const top = Math.max(0, Math.min(rootH - this.lineH, visIdx * this.lineH - (this.scroller.scrollTop || 0)));
      this.textarea.style.left = `${Math.round(left)}px`;
      this.textarea.style.top = `${Math.round(top)}px`;
      this.textarea.style.height = `${this.lineH}px`;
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
      this.syncTextareaPos();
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
      clearTimeout(this._selSyncTimer);
      this._selSyncTimer = setTimeout(() => { this.syncSelectionToExtHost().catch(() => {}); }, 140);
    }

    getSelectionBounds() {
      return this.sortedSelBounds(this.primarySel());
    }

    getSelectedText() {
      const b = this.getSelectionBounds();
      if (!b.hasSelection) return "";
      const full = this.lines.join("\n");
      const a = this.posToOffset(b.startLine, b.startCol);
      const h = this.posToOffset(b.endLine, b.endCol);
      return full.slice(Math.min(a, h), Math.max(a, h));
    }

    async syncSelectionToExtHost() {
      if (!this.tab || !this.tab.path || !window.lcodeRpc) return;
      const b = this.getSelectionBounds();
      const langId = (this.buf.language && this.buf.language.id) || "plaintext";
      await window.lcodeRpc("ext.syncSelection", {
        file: this.tab.path,
        langId,
        content: this.lines.join("\n"),
        startLine: b.startLine,
        startCol: b.startCol,
        endLine: b.endLine,
        endCol: b.endCol
      }).catch(() => {});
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
      const normText = this.lines.join("\n");
      this.buf.content = this.eol === "\r\n" ? normText.replace(/\n/g, "\r\n") : normText;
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

      const hadOverlay = !!(this.selBar || this.hover);
      this.selBar = null;
      this.hover = null;
      this._hoverCardEntered = false;
      if (triggerSuggest) this.updateAutocomplete();
      else if (this.suggest || hadOverlay) { this.suggest = null; this.renderWidgets(); }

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

    applyOffsetReplacements(ops) {
      let full = this.lines.join("\n");
      const sorted = ops.slice().sort((a, b) => b.start - a.start || b.idx - a.idx);
      const newOffsets = new Array(ops.length);
      for (const op of sorted) {
        const delta = op.text.length - (op.end - op.start);
        full = full.slice(0, op.start) + op.text + full.slice(op.end);
        const cOff = op.cursorOffsetInText != null ? op.cursorOffsetInText : op.text.length;
        newOffsets[op.idx] = op.start + cOff;
        for (let k = 0; k < newOffsets.length; k++) {
          if (k !== op.idx && newOffsets[k] != null && newOffsets[k] > op.start) {
            newOffsets[k] += delta;
          }
        }
      }
      this.lines = full.split("\n");
      this.buf.selections = newOffsets.map(off => {
        const p = this.offsetToPos(off);
        return { aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col };
      });
      this.normalizeSelections();
    }

    insertRawTextAtCursors(rawText) {
      const text = String(rawText ?? "").replace(/\r\n?/g, "\n");
      this.pushUndo();
      const docOrder = this.buf.selections.map((s, idx) => {
        const a = this.posToOffset(s.aLine, s.aCol);
        const h = this.posToOffset(s.hLine, s.hCol);
        return { idx, start: Math.min(a, h), end: Math.max(a, h) };
      }).sort((x, y) => x.start - y.start || x.end - y.end);

      const pasteLines = text.split("\n");
      const perCursorLine = docOrder.length > 1 && pasteLines.length === docOrder.length;
      const ops = docOrder.map((it, orderIdx) => ({
        idx: it.idx,
        start: it.start,
        end: it.end,
        text: perCursorLine ? pasteLines[orderIdx] : text
      }));
      this.applyOffsetReplacements(ops);
      this.commitEdit(false);
      this.ensurePrimaryVisible();
    }

    insertTextAtCursors(rawText) {
      const text = String(rawText ?? "").replace(/\r\n?/g, "\n");
      if (text.length !== 1) {
        this.insertRawTextAtCursors(text);
        return;
      }
      this.pushUndo();
      const pairs = { "(": ")", "[": "]", "{": "}", '"': '"', "'": "'", "`": "`" };
      const autoClose = this.S.settings["editor.autoClosingBrackets"] !== "never";
      const full = this.lines.join("\n");

      const ops = this.buf.selections.map((s, idx) => {
        const a = this.posToOffset(s.aLine, s.aCol);
        const h = this.posToOffset(s.hLine, s.hCol);
        const start = Math.min(a, h), end = Math.max(a, h);
        let rep = text;
        let cursorDelta = text.length;

        if (autoClose) {
          const prevCh = start > 0 ? full[start - 1] : "";
          const nextCh = full[end] || "";
          const isQuote = text === '"' || text === "'" || text === "`";
          if (")]}'\"`".includes(text) && start === end && nextCh === text) {
            rep = "";
            cursorDelta = 1;
          } else if (pairs[text]) {
            if (start !== end) {
              const selTxt = full.slice(start, end);
              rep = text + selTxt + pairs[text];
              cursorDelta = rep.length;
            } else if (!/[A-Za-z0-9_]/.test(nextCh) && (!isQuote || !/[A-Za-z0-9_'"`]/.test(prevCh))) {
              rep = text + pairs[text];
              cursorDelta = 1;
            }
          }
        }
        return { idx, start, end, text: rep, cursorOffsetInText: cursorDelta };
      });

      this.applyOffsetReplacements(ops);
      this.commitEdit(/^[A-Za-z0-9_.$]$/.test(text));
      this.ensurePrimaryVisible();
    }

    deleteAtCursors(mode = "char-back") {
      if (mode === true) mode = "char-back";
      else if (mode === false) mode = "char-fwd";
      this.pushUndo();
      const full = this.lines.join("\n");
      const emptyPairs = new Set(["()", "[]", "{}", '""', "''", "``"]);
      const autoClose = this.S.settings["editor.autoClosingBrackets"] !== "never";

      const ops = this.buf.selections.map((s, idx) => {
        const a = this.posToOffset(s.aLine, s.aCol);
        const h = this.posToOffset(s.hLine, s.hCol);
        let start = Math.min(a, h), end = Math.max(a, h);
        if (start === end) {
          const ln = this.lines[s.hLine - 1] || "";
          if (mode === "char-back" && start > 0) {
            if (autoClose && end < full.length && emptyPairs.has(full[start - 1] + full[end])) {
              start--;
              end++;
            } else if (s.hCol > 1) {
              const prevCol = this.stepColLeft(ln, s.hCol);
              start = this.posToOffset(s.hLine, prevCol);
            } else {
              start--;
            }
          } else if (mode === "char-fwd" && end < full.length) {
            if (s.hCol <= ln.length) {
              const nextCol = this.stepColRight(ln, s.hCol);
              end = this.posToOffset(s.hLine, nextCol);
            } else {
              end++;
            }
          } else if (mode === "word-back" && start > 0) {
            const np = this.prevWordPos(s.hLine, s.hCol);
            start = this.posToOffset(np.line, np.col);
          } else if (mode === "word-fwd" && end < full.length) {
            const np = this.nextWordPos(s.hLine, s.hCol);
            end = this.posToOffset(np.line, np.col);
          } else if (mode === "line-back" && start > 0) {
            if (s.hCol === 1) start--;
            else {
              const lead = (ln.match(/^\s*/) || [""])[0].length + 1;
              const targetCol = (s.hCol > lead && lead > 1) ? lead : 1;
              start = this.posToOffset(s.hLine, targetCol);
            }
          } else if (mode === "line-fwd" && end < full.length) {
            if (s.hCol > ln.length) end++;
            else end = this.posToOffset(s.hLine, ln.length + 1);
          }
        }
        return { idx, start, end, text: "" };
      });
      this.applyOffsetReplacements(ops);
      this.commitEdit(false);
      this.ensurePrimaryVisible();
    }

    insertNewlineWithIndent() {
      const tabSz = Number(this.S.settings["editor.tabSize"] || 2);
      const padUnit = this.S.settings["editor.insertSpaces"] === false ? "\t" : " ".repeat(tabSz);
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
      this.insertRawTextAtCursors("\n" + indent + extra);
    }

    updateAutocomplete(explicit = false) {
      const p = this.primarySel();
      const lineTxt = this.lines[p.hLine - 1] || "";
      const prefixMatch = lineTxt.slice(0, p.hCol - 1).match(/([A-Za-z_][A-Za-z0-9_]*)$/);
      const lid = (this.buf.language && this.buf.language.id) || "plaintext";
      if (!explicit && (lid === "plaintext" || lid === "markdown" || this.S.settings["editor.quickSuggestions"] === false)) {
        if (this.suggest) { this.suggest = null; this.renderWidgets(); }
        else this.renderWidgets();
        return;
      }
      const minLen = explicit ? 1 : 2;
      if (!prefixMatch || prefixMatch[1].length < minLen) {
        this.suggest = null;
        this.quickFix = null;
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
      const pad = this.S.settings["editor.insertSpaces"] === false ? "\t" : " ".repeat(tabSz);
      switch (cmd) {
        case "undo":
          if (this.buf.undoStack && this.buf.undoStack.length > 0) {
            this.buf.redoStack.push({ content: this.lines.join("\n"), selections: JSON.parse(JSON.stringify(this.buf.selections)) });
            const prev = this.buf.undoStack.pop();
            this.lines = prev.content.replace(/\r\n?/g, "\n").split("\n");
            this.buf.selections = prev.selections;
            this.normalizeSelections();
            this.suggest = null;
            this.quickFix = null;
            this.commitEdit(false);
            this.ensurePrimaryVisible();
          }
          return true;
        case "redo":
          if (this.buf.redoStack && this.buf.redoStack.length > 0) {
            this.buf.undoStack.push({ content: this.lines.join("\n"), selections: JSON.parse(JSON.stringify(this.buf.selections)) });
            const nxt = this.buf.redoStack.pop();
            this.lines = nxt.content.replace(/\r\n?/g, "\n").split("\n");
            this.buf.selections = nxt.selections;
            this.normalizeSelections();
            this.suggest = null;
            this.quickFix = null;
            this.commitEdit(false);
            this.ensurePrimaryVisible();
          }
          return true;
        case "editor.action.clipboardCopyAction":
          this.doCopyCut(false);
          return true;
        case "editor.action.clipboardCutAction":
          this.doCopyCut(true);
          return true;
        case "editor.action.clipboardPasteAction":
          return this.doPasteFromClipboard();
        case "editor.action.selectAll":
          this.buf.selections = [{ aLine: 1, aCol: 1, hLine: this.lines.length, hCol: (this.lines[this.lines.length - 1] || "").length + 1 }];
          this.syncPrimaryCursor();
          this.renderViewport();
          this.refreshSelectionBar();
          if (this.textarea) this.textarea.focus({ preventScroll: true });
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
          const lid = (this.buf.language && this.buf.language.id) || "plaintext";
          const isHash = ["python", "shellscript", "yaml", "toml", "dockerfile", "makefile", "ruby", "r", "perl"].includes(lid);
          const cmtTok = isHash ? "#" : "//";
          const cmtStr = cmtTok + " ";
          const touched = new Set();
          for (const s of this.buf.selections) {
            const span = this.effectiveLineSpan(s);
            for (let l = span.lo; l <= span.hi; l++) touched.add(l);
          }
          const lineNums = [...touched].sort((a, b) => a - b);
          const nonBlank = lineNums.filter(l => (this.lines[l - 1] || "").trim().length > 0);
          const targetLines = nonBlank.length ? nonBlank : lineNums;
          const allCommented = targetLines.every(l => (this.lines[l - 1] || "").trimStart().startsWith(cmtTok));
          if (allCommented) {
            const re = new RegExp(`^(\\s*)${cmtTok === "#" ? "#" : "\\/\\/"} ?`);
            for (const l of lineNums) {
              const before = this.lines[l - 1];
              const after = before.replace(re, "$1");
              const removed = before.length - after.length;
              this.lines[l - 1] = after;
              const indentLen = (after.match(/^\s*/) || [""])[0].length + 1;
              for (const s of this.buf.selections) {
                if (s.aLine === l && s.aCol > indentLen) s.aCol = Math.max(indentLen, s.aCol - removed);
                if (s.hLine === l && s.hCol > indentLen) s.hCol = Math.max(indentLen, s.hCol - removed);
              }
            }
          } else {
            let minIndent = Infinity;
            for (const l of targetLines) {
              const ln = this.lines[l - 1] || "";
              if (ln.trim().length > 0 || targetLines.length === 1) {
                minIndent = Math.min(minIndent, (ln.match(/^\s*/) || [""])[0].length);
              }
            }
            if (!Number.isFinite(minIndent)) minIndent = 0;
            for (const l of lineNums) {
              const ln = this.lines[l - 1] || "";
              if (nonBlank.length && !ln.trim()) continue;
              const insCol = Math.min(ln.length, minIndent);
              this.lines[l - 1] = ln.slice(0, insCol) + cmtStr + ln.slice(insCol);
              for (const s of this.buf.selections) {
                if (s.aLine === l && s.aCol > insCol) s.aCol += cmtStr.length;
                if (s.hLine === l && s.hCol > insCol) s.hCol += cmtStr.length;
              }
            }
          }
          this.commitEdit(false);
          return true;
        }
        case "editor.action.blockComment": {
          const b = this.getSelectionBounds();
          const lid = (this.buf.language && this.buf.language.id) || "plaintext";
          const [openTok, closeTok] = (lid === "html" || lid === "xml" || lid === "markdown") ? ["<!-- ", " -->"] : ["/* ", " */"];
          const st = this.posToOffset(b.startLine, b.startCol);
          const en = this.posToOffset(b.endLine, b.endCol);
          const full = this.lines.join("\n");
          const slice = full.slice(st, en);
          this.pushUndo();
          if (slice.startsWith(openTok.trim()) && slice.endsWith(closeTok.trim())) {
            const inner = slice.replace(new RegExp(`^${openTok.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s?`), "")
                               .replace(new RegExp(`\\s?${closeTok.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "");
            this.applyOffsetReplacements([{ idx: 0, start: st, end: en, text: inner }]);
            const sp = this.offsetToPos(st);
            const ep = this.offsetToPos(st + inner.length);
            this.buf.selections = [{ aLine: sp.line, aCol: sp.col, hLine: ep.line, hCol: ep.col }];
          } else {
            const wrapped = openTok + slice + closeTok;
            this.applyOffsetReplacements([{ idx: 0, start: st, end: en, text: wrapped }]);
            const sp = this.offsetToPos(st);
            const ep = this.offsetToPos(st + wrapped.length);
            this.buf.selections = [{ aLine: sp.line, aCol: sp.col, hLine: ep.line, hCol: ep.col }];
          }
          this.commitEdit(false);
          return true;
        }
        case "editor.action.addSelectionToNextFindMatch":
        case "editor.action.addSelectionToPreviousFindMatch": {
          const backward = cmd === "editor.action.addSelectionToPreviousFindMatch";
          const p = this.primarySel();
          if (p.aLine === p.hLine && p.aCol === p.hCol) {
            const wr = this.wordRangeAt(this.lines[p.hLine - 1] || "", Math.max(0, p.hCol - 1));
            if (wr.endCol > wr.startCol) {
              p.aCol = wr.startCol; p.hCol = wr.endCol;
              this.syncPrimaryCursor();
              this.renderViewport();
              this.refreshSelectionBar();
            }
            return true;
          }
          const a = this.posToOffset(p.aLine, p.aCol), h = this.posToOffset(p.hLine, p.hCol);
          const full = this.lines.join("\n");
          const lo = Math.min(a, h), hi = Math.max(a, h);
          const needle = full.slice(lo, hi);
          if (!needle) return true;
          let nextIdx = -1;
          if (backward) {
            if (lo > 0) nextIdx = full.lastIndexOf(needle, lo - 1);
            if (nextIdx < 0) nextIdx = full.lastIndexOf(needle);
          } else {
            nextIdx = full.indexOf(needle, hi);
            if (nextIdx < 0) nextIdx = full.indexOf(needle, 0);
          }
          if (nextIdx >= 0) {
            const sp = this.offsetToPos(nextIdx);
            const ep = this.offsetToPos(nextIdx + needle.length);
            if (!this.buf.selections.some(s => Math.min(s.aLine, s.hLine) === sp.line && Math.min(s.aCol, s.hCol) === sp.col)) {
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
            const wr = this.wordRangeAt(this.lines[p.hLine - 1] || "", Math.max(0, p.hCol - 1));
            needle = (this.lines[p.hLine - 1] || "").slice(wr.startCol - 1, wr.endCol - 1);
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
        case "editor.action.duplicateSelection": {
          const p = this.primarySel();
          if (p.aLine === p.hLine && p.aCol === p.hCol) return this.execEditorCommand("editor.action.copyLinesDownAction");
          const sel = this.getSelectedText();
          const a = this.posToOffset(p.aLine, p.aCol), h = this.posToOffset(p.hLine, p.hCol);
          const endOff = Math.max(a, h);
          this.pushUndo();
          this.applyOffsetReplacements([{ idx: 0, start: endOff, end: endOff, text: sel }]);
          const sp = this.offsetToPos(endOff);
          const ep = this.offsetToPos(endOff + sel.length);
          this.buf.selections = [{ aLine: sp.line, aCol: sp.col, hLine: ep.line, hCol: ep.col }];
          this.commitEdit(false);
          return true;
        }
        case "editor.action.insertCursorAbove": {
          const top = this.buf.selections.reduce((m, s) => s.hLine < m.hLine ? s : m, this.primarySel());
          if (top.hLine > 1) {
            const np = this.clampPos(top.hLine - 1, top.hCol);
            this.buf.selections.push({ aLine: np.line, aCol: np.col, hLine: np.line, hCol: np.col });
            this.normalizeSelections();
            this.syncPrimaryCursor();
            this.ensurePrimaryVisible();
            this.renderViewport();
          }
          return true;
        }
        case "editor.action.insertCursorBelow": {
          const bot = this.buf.selections.reduce((m, s) => s.hLine > m.hLine ? s : m, this.primarySel());
          if (bot.hLine < this.lines.length) {
            const np = this.clampPos(bot.hLine + 1, bot.hCol);
            this.buf.selections.push({ aLine: np.line, aCol: np.col, hLine: np.line, hCol: np.col });
            this.normalizeSelections();
            this.syncPrimaryCursor();
            this.ensurePrimaryVisible();
            this.renderViewport();
          }
          return true;
        }
        case "editor.action.insertCursorAtEndOfEachLineSelected": {
          const span = this.effectiveLineSpan(this.primarySel());
          const sels = [];
          for (let l = span.lo; l <= span.hi; l++) {
            const c = (this.lines[l - 1] || "").length + 1;
            sels.push({ aLine: l, aCol: c, hLine: l, hCol: c });
          }
          this.buf.selections = sels;
          this.syncPrimaryCursor();
          this.renderViewport();
          return true;
        }
        case "editor.action.moveLinesUpAction": {
          const p = this.primarySel();
          const span = this.effectiveLineSpan(p);
          if (span.lo > 1) {
            this.pushUndo();
            const above = this.lines[span.lo - 2];
            this.lines.splice(span.lo - 2, 1);
            this.lines.splice(span.hi - 1, 0, above);
            p.aLine--; p.hLine--;
            this.commitEdit(false);
            this.ensurePrimaryVisible();
          }
          return true;
        }
        case "editor.action.moveLinesDownAction": {
          const p = this.primarySel();
          const span = this.effectiveLineSpan(p);
          if (span.hi < this.lines.length) {
            this.pushUndo();
            const below = this.lines[span.hi];
            this.lines.splice(span.hi, 1);
            this.lines.splice(span.lo - 1, 0, below);
            p.aLine++; p.hLine++;
            this.commitEdit(false);
            this.ensurePrimaryVisible();
          }
          return true;
        }
        case "editor.action.copyLinesDownAction": {
          this.pushUndo();
          const p = this.primarySel();
          const span = this.effectiveLineSpan(p);
          const count = span.hi - span.lo + 1;
          const dup = this.lines.slice(span.lo - 1, span.hi);
          this.lines.splice(span.hi, 0, ...dup);
          p.aLine += count; p.hLine += count;
          this.commitEdit(false);
          this.ensurePrimaryVisible();
          return true;
        }
        case "editor.action.copyLinesUpAction": {
          this.pushUndo();
          const p = this.primarySel();
          const span = this.effectiveLineSpan(p);
          const dup = this.lines.slice(span.lo - 1, span.hi);
          this.lines.splice(span.lo - 1, 0, ...dup);
          this.commitEdit(false);
          this.ensurePrimaryVisible();
          return true;
        }
        case "editor.action.deleteLines": {
          this.pushUndo();
          const delLines = new Set();
          for (const s of this.buf.selections) {
            const span = this.effectiveLineSpan(s);
            for (let l = span.lo; l <= span.hi; l++) delLines.add(l);
          }
          const sorted = [...delLines].sort((a, b) => b - a);
          const primaryPos = this.primarySel();
          for (const ln of sorted) {
            if (this.lines.length > 1) this.lines.splice(ln - 1, 1);
            else this.lines[0] = "";
          }
          const np = this.clampPos(primaryPos.hLine, primaryPos.hCol);
          this.buf.selections = [{ aLine: np.line, aCol: np.col, hLine: np.line, hCol: np.col }];
          this.commitEdit(false);
          this.ensurePrimaryVisible();
          return true;
        }
        case "editor.action.indentLines": {
          this.pushUndo();
          const touched = new Set();
          for (const s of this.buf.selections) {
            const span = this.effectiveLineSpan(s);
            for (let l = span.lo; l <= span.hi; l++) touched.add(l);
          }
          for (const l of touched) {
            this.lines[l - 1] = pad + this.lines[l - 1];
            for (const s of this.buf.selections) {
              if (s.aLine === l && (s.aCol > 1 || (s.aLine === s.hLine && s.aCol === s.hCol))) s.aCol += pad.length;
              if (s.hLine === l && (s.hCol > 1 || (s.aLine === s.hLine && s.aCol === s.hCol))) s.hCol += pad.length;
            }
          }
          this.commitEdit(false);
          return true;
        }
        case "editor.action.outdentLines": {
          this.pushUndo();
          const outRe = new RegExp(`^(?:\\t| {1,${tabSz}})`);
          const touched = new Set();
          for (const s of this.buf.selections) {
            const span = this.effectiveLineSpan(s);
            for (let l = span.lo; l <= span.hi; l++) touched.add(l);
          }
          for (const l of touched) {
            const before = this.lines[l - 1];
            const after = before.replace(outRe, "");
            const removed = before.length - after.length;
            if (removed > 0) {
              this.lines[l - 1] = after;
              for (const s of this.buf.selections) {
                if (s.aLine === l) s.aCol = Math.max(1, s.aCol - removed);
                if (s.hLine === l) s.hCol = Math.max(1, s.hCol - removed);
              }
            }
          }
          this.commitEdit(false);
          return true;
        }
        case "editor.action.sortLinesAscending":
        case "editor.action.sortLinesDescending": {
          this.pushUndo();
          const p = this.primarySel();
          const span = this.effectiveLineSpan(p);
          let lo = span.lo, hi = span.hi;
          if (lo === hi) { lo = 1; hi = this.lines.length; }
          const sub = this.lines.slice(lo - 1, hi).sort();
          if (cmd.endsWith("Descending")) sub.reverse();
          this.lines.splice(lo - 1, hi - lo + 1, ...sub);
          this.commitEdit(false);
          return true;
        }
        case "editor.action.transformToUppercase":
        case "editor.action.transformToLowercase": {
          const toUpper = cmd.endsWith("Uppercase");
          const full = this.lines.join("\n");
          const ops = this.buf.selections.map((s, idx) => {
            let a = this.posToOffset(s.aLine, s.aCol);
            let h = this.posToOffset(s.hLine, s.hCol);
            if (a === h) {
              const wr = this.wordRangeAt(this.lines[s.hLine - 1] || "", Math.max(0, s.hCol - 1));
              a = this.posToOffset(s.hLine, wr.startCol);
              h = this.posToOffset(s.hLine, wr.endCol);
            }
            const start = Math.min(a, h), end = Math.max(a, h);
            const raw = full.slice(start, end);
            return { idx, start, end, text: toUpper ? raw.toUpperCase() : raw.toLowerCase() };
          });
          this.pushUndo();
          this.applyOffsetReplacements(ops);
          this.commitEdit(false);
          return true;
        }
        case "editor.action.joinLines": {
          const p = this.primarySel();
          const span = this.effectiveLineSpan(p);
          const lo = span.lo;
          const hi = span.hi > lo ? span.hi : Math.min(this.lines.length, lo + 1);
          if (hi > lo) {
            this.pushUndo();
            let joined = this.lines[lo - 1].replace(/\s+$/, "");
            let caretCol = joined.length + 1;
            for (let l = lo + 1; l <= hi; l++) {
              const part = (this.lines[l - 1] || "").trimStart();
              caretCol = joined.length + 1;
              if (part) joined += (joined && !/\s$/.test(joined) ? " " : "") + part;
            }
            this.lines.splice(lo - 1, hi - lo + 1, joined);
            this.buf.selections = [{ aLine: lo, aCol: caretCol, hLine: lo, hCol: caretCol }];
            this.commitEdit(false);
          }
          return true;
        }
        case "editor.action.trimTrailingWhitespace":
          this.pushUndo();
          this.lines = this.lines.map(l => l.replace(/\s+$/, ""));
          this.buf.selections.forEach(s => {
            const a = this.clampPos(s.aLine, s.aCol), h = this.clampPos(s.hLine, s.hCol);
            s.aLine = a.line; s.aCol = a.col; s.hLine = h.line; s.hCol = h.col;
          });
          this.commitEdit(false);
          return true;
        case "editor.action.formatDocument": {
          const lid = (this.buf.language && this.buf.language.id) || "plaintext";
          this.pushUndo();
          if (lid === "json") {
            try {
              this.lines = JSON.stringify(JSON.parse(this.lines.join("\n")), null, tabSz).split("\n");
              this.buf.selections = [this.clampPos(this.primarySel().hLine, this.primarySel().hCol)].map(p => ({ aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col }));
              this.commitEdit(false);
              return true;
            } catch (_) {}
          }
          const braceLang = ["lube", "c", "cpp", "javascript", "typescript", "rust", "go", "java", "css"].includes(lid);
          if (braceLang) {
            let depth = 0;
            this.lines = this.lines.map(raw => {
              const trimmed = raw.trim();
              if (!trimmed) return "";
              const leadClose = /^[\}\]\)]+/.test(trimmed);
              const myDepth = leadClose ? Math.max(0, depth - 1) : depth;
              const out = pad.repeat(myDepth) + trimmed;
              const opens = (trimmed.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, "").match(/[\{\[\(]/g) || []).length;
              const closes = (trimmed.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, "").match(/[\}\]\)]/g) || []).length;
              depth = Math.max(0, depth + opens - closes);
              return out;
            });
          } else {
            this.lines = this.lines.map(l => l.replace(/\s+$/, ""));
          }
          const np = this.clampPos(this.primarySel().hLine, this.primarySel().hCol);
          this.buf.selections = [{ aLine: np.line, aCol: np.col, hLine: np.line, hCol: np.col }];
          this.commitEdit(false);
          return true;
        }
        case "editor.action.jumpToBracket": {
          const p = this.primarySel();
          const full = this.lines.join("\n");
          let off = this.posToOffset(p.hLine, p.hCol);
          const openToClose = { "(": ")", "[": "]", "{": "}" };
          const closeToOpen = { ")": "(", "]": "[", "}": "{" };
          let ch = full[off];
          if (!openToClose[ch] && !closeToOpen[ch] && off > 0) {
            const prev = full[off - 1];
            if (openToClose[prev] || closeToOpen[prev]) { off--; ch = prev; }
          }
          let matchOff = -1;
          if (openToClose[ch]) {
            const want = openToClose[ch];
            let d = 0;
            for (let i = off; i < full.length; i++) {
              if (full[i] === ch) d++;
              else if (full[i] === want && --d === 0) { matchOff = i; break; }
            }
          } else if (closeToOpen[ch]) {
            const want = closeToOpen[ch];
            let d = 0;
            for (let i = off; i >= 0; i--) {
              if (full[i] === ch) d++;
              else if (full[i] === want && --d === 0) { matchOff = i; break; }
            }
          }
          if (matchOff >= 0) {
            const np = this.offsetToPos(matchOff);
            this.revealLine(np.line, np.col);
          }
          return true;
        }
        case "editor.action.marker.next":
        case "editor.action.marker.prev": {
          const diags = ((this.S.diagnostics && this.S.diagnostics[this.tab.path]) || [])
            .slice()
            .sort((a, b) => (a.line - b.line) || ((a.col || 1) - (b.col || 1)));
          if (!diags.length) return true;
          const p = this.primarySel();
          const prevMode = cmd.endsWith(".prev");
          let target = prevMode ? diags[diags.length - 1] : diags[0];
          if (prevMode) {
            for (let i = diags.length - 1; i >= 0; i--) {
              if (diags[i].line < p.hLine || (diags[i].line === p.hLine && (diags[i].col || 1) < p.hCol)) {
                target = diags[i]; break;
              }
            }
          } else {
            for (let i = 0; i < diags.length; i++) {
              if (diags[i].line > p.hLine || (diags[i].line === p.hLine && (diags[i].col || 1) > p.hCol)) {
                target = diags[i]; break;
              }
            }
          }
          this.revealLine(target.line, target.col || 1);
          return true;
        }
        case "editor.debug.action.toggleBreakpoint": {
          const ln = this.primarySel().hLine;
          this.toggleBreakpoint(ln);
          return true;
        }
        case "editor.action.revealDefinition": {
          this.goToDefinition();
          return true;
        }
        case "editor.action.quickFix": {
          this.openQuickFixWidget();
          return true;
        }
        case "inlineChat.start":
        case "workbench.action.quickchat.toggle": {
          this.openQuickChatWidget();
          return true;
        }
        default:
          return false;
      }
    }

    getDiagnosticsAtLine(line1) {
      const diags = (this.S.diagnostics && this.S.diagnostics[this.tab.path]) || [];
      return diags.filter(d => d.line === line1);
    }

    async fetchExtensionCodeActions(line1) {
      if (!window.lcodeRpc || !this.tab || !this.tab.path) return [];
      const b = this.getSelectionBounds();
      const sLine = line1 || b.startLine;
      const eLine = line1 || b.endLine;
      const sCol = line1 ? 1 : b.startCol;
      const eCol = line1 ? Math.max(1, (this.lines[sLine - 1] || "").length + 1) : b.endCol;
      const langId = (this.buf.language && this.buf.language.id) || "plaintext";
      const fileDiags = (this.S.diagnostics && this.S.diagnostics[this.tab.path]) || [];
      try {
        const res = await window.lcodeRpc("ext.codeActions", {
          file: this.tab.path,
          langId,
          content: this.lines.join("\n"),
          startLine: sLine,
          startCol: sCol,
          endLine: eLine,
          endCol: eCol,
          diagnostics: fileDiags
        });
        return (res && Array.isArray(res.actions)) ? res.actions : [];
      } catch (_) {
        return [];
      }
    }

    async applyExtensionQuickFix(filterStr = "") {
      const acts = await this.fetchExtensionCodeActions();
      const low = String(filterStr || "").toLowerCase();
      const picked = low ? acts.find(a => (a.title + " " + a.commandId).toLowerCase().includes(low)) : acts[0];
      if (!picked) return false;
      await window.lcodeRpc("ext.applyCodeAction", { actionId: picked.id }).catch(() => {});
      return true;
    }

    async openQuickFixWidget(line1) {
      const ln = line1 || this.primarySel().hLine;
      clearTimeout(this._hoverShowTimer);
      clearTimeout(this._hoverHideTimer);
      this._hoverCardEntered = false;
      this.hover = null;
      this.selBar = null;
      this.suggest = null;
      const visIdx = Math.max(0, this.visibleLines.indexOf(ln));
      const top = Math.min(Math.max(10, this.root.clientHeight - 230), Math.max(10, (visIdx + 1) * this.lineH - this.scroller.scrollTop));
      const left = Math.min(Math.max(70, this.root.clientWidth - 360), 76);

      const lineDiags = this.getDiagnosticsAtLine(ln);
      const allFileDiags = (this.S.diagnostics && this.S.diagnostics[this.tab.path]) || [];
      const diag = lineDiags[0] || allFileDiags[0] || null;
      const diagLine = diag ? diag.line : ln;

      const items = [];
      const extActs = await this.fetchExtensionCodeActions(ln);
      for (const a of extActs) {
        items.push({
          label: a.title,
          badge: a.commandId && a.commandId.includes("claude") ? "Claude Code" : "Quick Fix",
          kind: "ext",
          actionId: a.id
        });
      }

      const agents = (window.lcodeGetAgentProviders ? window.lcodeGetAgentProviders() : [{ id: "copilot", label: "GitHub Copilot" }]);
      if (diag) {
        const shownAgents = agents.slice(0, 4);
        for (const ag of shownAgents) {
          items.push({
            label: `Fix with ${ag.label}`,
            badge: ag.hasLiveExt ? "Installed" : "Agent",
            kind: "agent-fix",
            agentId: ag.id,
            diag,
            diagLine
          });
        }
        items.push({
          label: "Explain Problem with Agent",
          badge: shownAgents[0] ? shownAgents[0].label : "Agent",
          kind: "agent-explain",
          agentId: shownAgents[0] ? shownAgents[0].id : "copilot",
          diag,
          diagLine
        });
      }

      items.push({
        label: "Ask Agent in Quick Chat...",
        badge: "⌘I",
        kind: "quick-chat",
        diag,
        diagLine: ln
      });

      this.quickFix = { line: ln, x: left, y: top, items, idx: 0 };
      this.renderWidgets();
      this.textarea.focus();
    }

    async executeQuickFixItem(item) {
      if (!item) return;
      this.quickFix = null;
      this.renderWidgets();
      if (item.kind === "ext") {
        await window.lcodeRpc("ext.applyCodeAction", { actionId: item.actionId }).catch(() => {});
        return;
      }
      if (item.kind === "quick-chat") {
        const prefill = item.diag ? `Fix this problem: ${item.diag.message}` : "";
        this.openQuickChatWidget(prefill);
        return;
      }
      if (item.kind === "agent-fix" || item.kind === "agent-explain") {
        const d = item.diag;
        const ln = item.diagLine || (d && d.line) || this.primarySel().hLine;
        const codeLine = this.lines[ln - 1] || "";
        const prompt = item.kind === "agent-fix"
          ? `Fix this problem on line ${ln}: ${d.message}`
          : `Explain why this problem occurs on line ${ln} and how to fix it: ${d.message}`;
        if (window.lcodeDispatchQuickChat) {
          await window.lcodeDispatchQuickChat(item.agentId, prompt, {
            file: this.tab.path,
            fullPath: this.buf.fullPath,
            startLine: ln,
            endLine: ln,
            startCol: d.col || 1,
            endCol: d.col || 1,
            selectedText: codeLine,
            actionKind: item.kind === "agent-fix" ? "fix" : "explain",
            diagMessage: d.message
          });
        }
      }
    }

    openQuickChatWidget(prefill = "") {
      clearTimeout(this._hoverShowTimer);
      clearTimeout(this._hoverHideTimer);
      this._hoverCardEntered = false;
      this.quickFix = null;
      this.hover = null;
      this.selBar = null;
      this.suggest = null;
      const b = this.getSelectionBounds();
      const visIdx = Math.max(0, this.visibleLines.indexOf(b.startLine));
      const top = Math.min(Math.max(12, this.root.clientHeight - 220), Math.max(12, (visIdx + 1) * this.lineH - this.scroller.scrollTop + 4));
      const left = 72;
      const agents = window.lcodeGetAgentProviders ? window.lcodeGetAgentProviders() : [{ id: "copilot", label: "GitHub Copilot" }];
      const savedId = this.S.aiUi && this.S.aiUi._quickChatAgent;
      const defaultAgent = (savedId && agents.some(a => a.id === savedId)) ? savedId : (agents[0] ? agents[0].id : "copilot");
      const diag = this.getDiagnosticsAtLine(b.startLine)[0] || null;
      const initialPrompt = prefill || (diag ? `Fix: ${diag.message}` : "");
      this.inlineChat = {
        startLine: b.startLine,
        endLine: b.endLine,
        startCol: b.startCol,
        endCol: b.endCol,
        hasSelection: b.hasSelection,
        selectedText: this.getSelectedText(),
        diag,
        x: left,
        y: top,
        agentId: defaultAgent,
        prompt: initialPrompt,
        streamId: "",
        statusText: ""
      };
      this.renderWidgets();
      setTimeout(() => {
        const inp = this.widgetsEl && this.widgetsEl.querySelector("#lce-ic-input");
        if (inp) { inp.focus(); inp.select(); }
      }, 15);
    }

    async submitInlineQuickChat(overridePrompt) {
      if (!this.inlineChat || !window.lcodeDispatchQuickChat) return;
      const ic = this.inlineChat;
      const prompt = String(overridePrompt != null ? overridePrompt : ic.prompt).trim();
      if (!prompt) return;
      ic.prompt = prompt;
      if (this.S.aiUi) this.S.aiUi._quickChatAgent = ic.agentId;
      const isFix = /\bfix\b/i.test(prompt) && ic.diag;
      ic.statusText = "Sending...";
      ic.streamId = "";
      this.renderWidgets();

      const res = await window.lcodeDispatchQuickChat(ic.agentId, prompt, {
        file: this.tab.path,
        fullPath: this.buf.fullPath,
        startLine: ic.startLine,
        endLine: ic.endLine,
        startCol: ic.startCol,
        endCol: ic.endCol,
        hasSelection: ic.hasSelection,
        selectedText: ic.selectedText || (this.lines[ic.startLine - 1] || ""),
        actionKind: isFix ? "fix" : "chat",
        diagMessage: ic.diag ? ic.diag.message : "",
        inlineOnly: true
      });
      if (!this.inlineChat) return;
      if (res && res.mode === "stream" && res.streamId) {
        this.inlineChat.streamId = res.streamId;
        this.inlineChat.statusText = "";
      } else {
        this.inlineChat.statusText = `Sent to ${(res && res.agentName) || "Agent"}`;
      }
      this.renderWidgets();
    }

    async sendSelectionToAgentChat() {
      await this.syncSelectionToExtHost();
      const agents = window.lcodeGetAgentProviders ? window.lcodeGetAgentProviders() : [];
      const primary = agents[0] ? agents[0].id : "copilot";
      const b = this.getSelectionBounds();
      if (window.lcodeDispatchQuickChat) {
        await window.lcodeDispatchQuickChat(primary, "", {
          file: this.tab.path,
          fullPath: this.buf.fullPath,
          startLine: b.startLine,
          endLine: b.endLine,
          startCol: b.startCol,
          endCol: b.endCol,
          hasSelection: b.hasSelection,
          selectedText: this.getSelectedText() || (this.lines[b.startLine - 1] || "")
        });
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

      const x = this.measureLineX(this.lines[p.hLine - 1] || "", p.hCol - 1, this.isLineHeadingBold(p.hLine));
      const cw = this.scroller.clientWidth || 600;
      const codeW = Math.max(80, cw - 72);
      const sl = this.scroller.scrollLeft;
      if (x < sl + 16) this.scroller.scrollLeft = Math.max(0, x - 32);
      else if (x > sl + codeW - 24) this.scroller.scrollLeft = Math.max(0, x - codeW + 48);
    }

    revealLine(line1, col1 = 1) {
      const p = this.clampPos(line1, col1);
      this.buf.selections = [{ aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col }];
      this.syncPrimaryCursor();
      if (this.scroller) {
        const visIdx = Math.max(0, this.visibleLines.indexOf(p.line));
        this.scroller.scrollTop = Math.max(0, visIdx * this.lineH - (this.scroller.clientHeight / 3));
        this.ensurePrimaryVisible();
      }
      this.renderViewport();
    }

    refreshSelectionBar() {
      const b = this.getSelectionBounds();
      if (!b.hasSelection || this.quickFix || this.inlineChat || this.findOpen) {
        if (this.selBar) {
          this.selBar = null;
          this.renderWidgets();
        }
        return;
      }
      const visIdx = Math.max(0, this.visibleLines.indexOf(b.startLine));
      const lineY = visIdx * this.lineH - (this.scroller ? this.scroller.scrollTop : 0);
      const y = lineY >= 34 ? (lineY - 30) : (lineY + this.lineH + 2);
      const startX = this.measureLineX(this.lines[b.startLine - 1] || "", b.startCol - 1, this.isLineHeadingBold(b.startLine));
      const visStartX = 68 + startX - (this.scroller ? this.scroller.scrollLeft : 0);
      const x = Math.min(Math.max(70, (this.root ? this.root.clientWidth : 600) - 430), Math.max(70, visStartX));
      const hasDiag = this.getDiagnosticsAtLine(b.startLine).length > 0 || this.getDiagnosticsAtLine(b.endLine).length > 0;
      this.selBar = { startLine: b.startLine, endLine: b.endLine, x, y, hasDiag };
      this.renderWidgets();
    }

    dismissPopups(targetEl) {
      let changed = false;
      if (this.suggest && (!targetEl || !this.root || !this.root.contains(targetEl) || !targetEl.closest(".lce-suggest"))) {
        this.suggest = null;
        changed = true;
      }
      if (this.quickFix && (!targetEl || !this.root || !this.root.contains(targetEl) || (!targetEl.closest(".lce-quickfix") && !targetEl.closest("[data-quickfix]")))) {
        this.quickFix = null;
        changed = true;
      }
      if (this.hover && (!targetEl || !this.root || !this.root.contains(targetEl) || !targetEl.closest(".lce-hover-card"))) {
        this._hoverCardEntered = false;
        this.hover = null;
        changed = true;
      }
      if (this.selBar && (!targetEl || !this.root || !this.root.contains(targetEl) || (!targetEl.closest(".lce-sel-bar") && !targetEl.closest(".lce-scroller")))) {
        this.selBar = null;
        changed = true;
      }
      if (changed) this.renderWidgets();
      return changed;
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
        const sugX = this.measureLineX(this.lines[this.suggest.line - 1] || "", this.suggest.wordStartCol - 1, this.isLineHeadingBold(this.suggest.line));
        const left = Math.min(Math.max(70, this.root.clientWidth - 320), Math.max(70, 68 + sugX - (this.scroller.scrollLeft || 0)));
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
        const I = window.LCODE_ICONS;
        html += `
          <div class="lce-hover-card" style="top:${this.hover.y}px;left:${this.hover.x}px">
            <div style="font-family:var(--vscode-mono);color:${this.hover.isDiag ? "#f14c4c" : "var(--tok-function)"};margin-bottom:4px">${esc(this.hover.sig)}</div>
            ${this.hover.doc ? `<div style="font-family:var(--vscode-font);opacity:0.9">${esc(this.hover.doc)}</div>` : ""}
            <div class="lce-hover-actions">
              <button class="lce-diag-fix-pill" style="margin-left:0" id="lce-hover-qf" data-qfline="${this.hover.line1 || this.hover.diagLine || 1}">${I.lightbulb} Quick Fix... (⌘.)</button>
              ${this.hover.isDiag ? `<button class="lce-diag-fix-pill" style="margin-left:0" id="lce-hover-fixagent" data-qfline="${this.hover.diagLine}">${I.sparkle} Fix with Agent</button>` : ""}
              <button class="lce-diag-fix-pill" style="margin-left:0" id="lce-hover-qc" data-qfline="${this.hover.line1 || 1}">${I.chatSparkle.replace('width="16" height="16"', 'width="12" height="12"')} Quick Chat (⌘I)</button>
              <button class="lce-diag-fix-pill" style="margin-left:0" id="lce-hover-addchat">${I.plus.replace('width="16" height="16"', 'width="12" height="12"')} Add to Chat (⌘L)</button>
            </div>
          </div>
        `;
      }

      if (this.selBar && !this.inlineChat && !this.quickFix) {
        const I = window.LCODE_ICONS;
        const copySm = (I.copyCode || "").replace(/width="\d+" height="\d+"/, 'width="12" height="12"');
        const cutSm = (I.cut || "").replace(/width="\d+" height="\d+"/, 'width="12" height="12"');
        const pasteSm = (I.paste || "").replace(/width="\d+" height="\d+"/, 'width="12" height="12"');
        html += `
          <div class="lce-sel-bar" style="top:${this.selBar.y}px;left:${this.selBar.x}px">
            <button class="lce-sel-icon-btn" id="lce-sb-copy" title="Copy (⌘C)">${copySm}</button>
            <button class="lce-sel-icon-btn" id="lce-sb-cut" title="Cut (⌘X)">${cutSm}</button>
            <button class="lce-sel-icon-btn" id="lce-sb-paste" title="Paste (⌘V)">${pasteSm}</button>
            <span class="lce-sel-sep"></span>
            <button class="lce-diag-fix-pill" style="margin-left:0" id="lce-sb-qc">${I.chatSparkle.replace('width="16" height="16"', 'width="12" height="12"')} Quick Chat (⌘I)</button>
            <button class="lce-diag-fix-pill" style="margin-left:0" id="lce-sb-qf" data-qfline="${this.selBar.startLine}">${I.lightbulb} Quick Fix (⌘.)</button>
            <button class="lce-diag-fix-pill" style="margin-left:0" id="lce-sb-add">${I.plus.replace('width="16" height="16"', 'width="12" height="12"')} Chat (⌘L)</button>
          </div>
        `;
      }

      if (this.quickFix) {
        const I = window.LCODE_ICONS;
        html += `
          <div class="lce-quickfix" style="top:${this.quickFix.y}px;left:${this.quickFix.x}px">
            <div class="lce-qf-hdr">Quick Fix (Line ${this.quickFix.line})</div>
            ${this.quickFix.items.map((it, idx) => `
              <div class="lce-qf-row ${idx === this.quickFix.idx ? "active" : ""}" data-qfidx="${idx}">
                <span style="display:inline-flex;align-items:center;gap:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                  <span style="color:${it.kind === "ext" ? "#ffcc02" : "#4fc1ff"};display:inline-flex">${it.kind === "ext" ? I.lightbulb : I.sparkle}</span>
                  <span>${esc(it.label)}</span>
                </span>
                <span style="opacity:0.6;font-size:11px;flex-shrink:0">${esc(it.badge || "")}</span>
              </div>
            `).join("")}
          </div>
        `;
      }

      if (this.inlineChat) {
        const ic = this.inlineChat;
        const I = window.LCODE_ICONS;
        const agents = window.lcodeGetAgentProviders ? window.lcodeGetAgentProviders() : [{ id: "copilot", label: "GitHub Copilot" }];
        const locLabel = `${(this.tab.path || "").split("/").pop()}:${ic.startLine}${ic.endLine > ic.startLine ? "-" + ic.endLine : ""}`;
        html += `
          <div class="lce-inline-chat" style="top:${ic.y}px;left:${ic.x}px">
            <div class="lce-ic-hdr">
              <div style="display:flex;align-items:center;gap:6px;min-width:0">
                <span style="color:#4fc1ff;display:inline-flex">${I.chatSparkle}</span>
                <select class="lce-ic-agent-sel" id="lce-ic-agent" title="Select installed coding agent">
                  ${agents.map(ag => `<option value="${esc(ag.id)}" ${ag.id === ic.agentId ? "selected" : ""}>${esc(ag.label)}${ag.hasLiveExt ? " (Installed)" : ""}</option>`).join("")}
                </select>
                <span class="lce-ic-ctx">${esc(locLabel)}</span>
              </div>
              <span class="icon-btn" id="lce-ic-close" title="Close (Esc)">${I.close}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px">
              <input id="lce-ic-input" class="vs-input" style="flex:1" placeholder="Ask agent about this code or request a fix..." value="${esc(ic.prompt)}" autocomplete="off" spellcheck="false" />
              <button class="vs-btn" style="width:auto;padding:4px 10px;font-size:11.5px" id="lce-ic-send">Send</button>
            </div>
            <div class="lce-ic-chips">
              <span class="lce-ic-chip" data-ic-chip="${ic.diag ? `Fix: ${ic.diag.message}` : "Fix bugs or issues in this code"}">Fix</span>
              <span class="lce-ic-chip" data-ic-chip="Explain what this code does">Explain</span>
              <span class="lce-ic-chip" data-ic-chip="Refactor this code cleanly">Refactor</span>
              <span class="lce-ic-chip" data-ic-chip="Write unit tests for this code">Tests</span>
              ${ic.statusText ? `<span style="margin-left:auto;font-size:11px;color:#4fc1ff">${esc(ic.statusText)}</span>` : ""}
            </div>
            ${ic.streamId ? `<div class="lce-ic-resp" data-stream-body="${esc(ic.streamId)}">Thinking...</div>` : ""}
          </div>
        `;
      }

      this.widgetsEl.innerHTML = html;
      this.bindWidgetEvents();
      const hasBlockingPopup = Boolean(this.suggest || this.quickFix || this.hover);
      if (hasBlockingPopup !== Boolean(this._hadBlockingPopup)) {
        this._hadBlockingPopup = hasBlockingPopup;
        if (window.lcodeSyncPopups) window.lcodeSyncPopups();
      }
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
          if (e.key === "Escape") { this.findOpen = false; this.renderWidgets(); this.renderViewport(); this.textarea.focus({ preventScroll: true }); }
          else if (e.key === "Enter") { e.preventDefault(); this.jumpFindMatch(e.shiftKey ? -1 : 1); }
          else if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "f") { e.preventDefault(); fIn.select(); }
        };
      }
      const rIn = this.widgetsEl.querySelector("#lce-rep-in");
      if (rIn) {
        rIn.oninput = () => { this.replaceQuery = rIn.value; };
        rIn.onkeydown = (e) => {
          if (e.key === "Escape") { this.findOpen = false; this.renderWidgets(); this.renderViewport(); this.textarea.focus({ preventScroll: true }); }
          else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); const b = this.widgetsEl.querySelector("#lce-rep-all"); if (b) b.click(); }
          else if (e.key === "Enter") { e.preventDefault(); const b = this.widgetsEl.querySelector("#lce-rep-one"); if (b) b.click(); }
        };
      }
      const togR = this.widgetsEl.querySelector("#lce-tog-rep");
      if (togR) togR.onclick = () => { this.replaceOpen = !this.replaceOpen; this.renderWidgets(); const fi = this.widgetsEl.querySelector("#lce-find-in"); if (fi) fi.focus(); };
      const fc = this.widgetsEl.querySelector("#lce-fc");
      if (fc) fc.onclick = () => { this.findCase = !this.findCase; this.computeFindMatches(); this.renderWidgets(); this.renderViewport(); const fi = this.widgetsEl.querySelector("#lce-find-in"); if (fi) fi.focus(); };
      const fr = this.widgetsEl.querySelector("#lce-fr");
      if (fr) fr.onclick = () => { this.findRegex = !this.findRegex; this.computeFindMatches(); this.renderWidgets(); this.renderViewport(); const fi = this.widgetsEl.querySelector("#lce-find-in"); if (fi) fi.focus(); };
      const fp = this.widgetsEl.querySelector("#lce-fprev");
      if (fp) fp.onclick = () => this.jumpFindMatch(-1);
      const fn = this.widgetsEl.querySelector("#lce-fnext");
      if (fn) fn.onclick = () => this.jumpFindMatch(1);
      const fcl = this.widgetsEl.querySelector("#lce-fclose");
      if (fcl) fcl.onclick = () => { this.findOpen = false; this.renderWidgets(); this.renderViewport(); this.textarea.focus({ preventScroll: true }); };

      const repOne = this.widgetsEl.querySelector("#lce-rep-one");
      if (repOne) repOne.onclick = () => {
        if (!this.findMatches.length) return;
        const m = this.findMatches[this.findIdx] || this.findMatches[0];
        this.buf.selections = [{ aLine: m.line, aCol: m.startCol, hLine: m.line, hCol: m.endCol }];
        this.insertRawTextAtCursors(this.replaceQuery);
        if (this.findMatches.length) {
          this.findIdx = this.findIdx % this.findMatches.length;
          const nxt = this.findMatches[this.findIdx];
          if (nxt) {
            this.buf.selections = [{ aLine: nxt.line, aCol: nxt.startCol, hLine: nxt.line, hCol: nxt.endCol }];
            this.ensurePrimaryVisible();
            this.renderViewport();
          }
        }
        this.updateFindCounter();
      };
      const repAll = this.widgetsEl.querySelector("#lce-rep-all");
      if (repAll) repAll.onclick = () => {
        if (!this.findQuery) return;
        let re;
        try {
          const pat = this.findRegex ? this.findQuery : this.findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          re = new RegExp(pat, this.findCase ? "g" : "gi");
        } catch (_) { return; }
        this.pushUndo();
        this.lines = this.lines.join("\n").replace(re, () => this.replaceQuery).split("\n");
        this.normalizeSelections();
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

      const hoverCard = this.widgetsEl.querySelector(".lce-hover-card");
      if (hoverCard) {
        hoverCard.onmouseenter = () => {
          this._hoverCardEntered = true;
          clearTimeout(this._hoverHideTimer);
        };
        hoverCard.onmouseleave = () => {
          this._hoverCardEntered = false;
          clearTimeout(this._hoverHideTimer);
          this._hoverHideTimer = setTimeout(() => {
            if (!this._hoverCardEntered && this.hover) {
              this.hover = null;
              this.renderWidgets();
            }
          }, 220);
        };
      }

      const hQf = this.widgetsEl.querySelector("#lce-hover-qf");
      if (hQf) hQf.onmousedown = (e) => { e.preventDefault(); e.stopPropagation(); this.openQuickFixWidget(Number(hQf.dataset.qfline)); };
      const hQc = this.widgetsEl.querySelector("#lce-hover-qc");
      if (hQc) hQc.onmousedown = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const ln = Number(hQc.dataset.qfline || 0);
        const d = ln > 0 ? this.getDiagnosticsAtLine(ln)[0] : null;
        this.openQuickChatWidget(d ? `Fix: ${d.message}` : "");
      };
      const hAdd = this.widgetsEl.querySelector("#lce-hover-addchat");
      if (hAdd) hAdd.onmousedown = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.hover = null;
        this.renderWidgets();
        this.sendSelectionToAgentChat();
      };
      const hFa = this.widgetsEl.querySelector("#lce-hover-fixagent");
      if (hFa) hFa.onmousedown = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const ln = Number(hFa.dataset.qfline);
        const d = this.getDiagnosticsAtLine(ln)[0];
        this._hoverCardEntered = false;
        this.hover = null;
        this.renderWidgets();
        if (d && window.lcodeDispatchQuickChat) {
          const provs = window.lcodeGetAgentProviders ? window.lcodeGetAgentProviders() : [];
          const pref = provs[0] ? provs[0].id : "copilot";
          await window.lcodeDispatchQuickChat(pref, `Fix this problem on line ${ln}: ${d.message}`, {
            file: this.tab.path,
            fullPath: this.buf.fullPath,
            startLine: ln,
            endLine: ln,
            startCol: d.col || 1,
            endCol: d.col || 1,
            selectedText: this.lines[ln - 1] || "",
            actionKind: "fix",
            diagMessage: d.message
          });
        }
      };

      const sbCopy = this.widgetsEl.querySelector("#lce-sb-copy");
      if (sbCopy) sbCopy.onmousedown = (e) => { e.preventDefault(); e.stopPropagation(); this.doCopyCut(false); };
      const sbCut = this.widgetsEl.querySelector("#lce-sb-cut");
      if (sbCut) sbCut.onmousedown = (e) => { e.preventDefault(); e.stopPropagation(); this.doCopyCut(true); };
      const sbPaste = this.widgetsEl.querySelector("#lce-sb-paste");
      if (sbPaste) sbPaste.onmousedown = (e) => { e.preventDefault(); e.stopPropagation(); this.doPasteFromClipboard(); };
      const sbQc = this.widgetsEl.querySelector("#lce-sb-qc");
      if (sbQc) sbQc.onmousedown = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const d = this.getDiagnosticsAtLine(this.primarySel().hLine)[0];
        this.openQuickChatWidget(d ? `Fix: ${d.message}` : "");
      };
      const sbQf = this.widgetsEl.querySelector("#lce-sb-qf");
      if (sbQf) sbQf.onmousedown = (e) => { e.preventDefault(); e.stopPropagation(); this.openQuickFixWidget(Number(sbQf.dataset.qfline)); };
      const sbAdd = this.widgetsEl.querySelector("#lce-sb-add");
      if (sbAdd) sbAdd.onmousedown = (e) => { e.preventDefault(); e.stopPropagation(); this.selBar = null; this.renderWidgets(); this.sendSelectionToAgentChat(); };

      this.widgetsEl.querySelectorAll("[data-qfidx]").forEach(el => {
        el.onmousedown = (e) => {
          e.preventDefault();
          if (this.quickFix) {
            this.executeQuickFixItem(this.quickFix.items[Number(el.dataset.qfidx)]);
          }
        };
      });

      const icClose = this.widgetsEl.querySelector("#lce-ic-close");
      if (icClose) icClose.onclick = () => { this.inlineChat = null; this.renderWidgets(); this.textarea.focus(); };
      const icAgent = this.widgetsEl.querySelector("#lce-ic-agent");
      if (icAgent) icAgent.onchange = () => { if (this.inlineChat) this.inlineChat.agentId = icAgent.value; };
      const icInput = this.widgetsEl.querySelector("#lce-ic-input");
      if (icInput) {
        icInput.oninput = () => { if (this.inlineChat) this.inlineChat.prompt = icInput.value; };
        icInput.onkeydown = (e) => {
          if (e.key === "Escape") { e.preventDefault(); this.inlineChat = null; this.renderWidgets(); this.textarea.focus(); }
          else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); this.submitInlineQuickChat(); }
        };
      }
      const icSend = this.widgetsEl.querySelector("#lce-ic-send");
      if (icSend) icSend.onclick = () => this.submitInlineQuickChat();
      this.widgetsEl.querySelectorAll("[data-ic-chip]").forEach(chip => {
        chip.onclick = () => {
          if (this.inlineChat) {
            this.inlineChat.prompt = chip.dataset.icChip;
            this.submitInlineQuickChat(chip.dataset.icChip);
          }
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
        const isHeadingBold = this.isLineHeadingBold(line1);
        // Vertical indentation guides (every tabSize spaces or tabs)
        const leadMatch = rawLine.match(/^[ \t]+/);
        if (leadMatch) {
          const leadPx = this.measureLineX(rawLine, leadMatch[0].length, isHeadingBold);
          const tabStepPx = this.tabSz * (this._spaceW || this.charW);
          for (let gx = tabStepPx; gx < leadPx - 1; gx += tabStepPx) {
            overlays += `<div class="lce-indent-guide" style="left:${10 + gx}px"></div>`;
          }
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
              const x0 = this.measureLineX(rawLine, c0, isHeadingBold);
              const x1 = this.measureLineX(rawLine, c1, isHeadingBold);
              overlays += `<div class="lce-sel" style="left:${10 + x0}px;width:${Math.max(2, x1 - x0)}px"></div>`;
            }
          }
          if (s.hLine === line1 && this.S.activeGroupIdx === this.groupIdx) {
            const cx = this.measureLineX(rawLine, s.hCol - 1, isHeadingBold);
            overlays += `<div class="lce-cursor" style="left:${10 + cx}px"></div>`;
          }
        }

        // Find highlights on this line
        if (this.findOpen && this.findMatches.length) {
          for (let mi = 0; mi < this.findMatches.length; mi++) {
            const fm = this.findMatches[mi];
            if (fm.line === line1) {
              const fx0 = this.measureLineX(rawLine, fm.startCol - 1, isHeadingBold);
              const fx1 = this.measureLineX(rawLine, fm.endCol - 1, isHeadingBold);
              overlays += `<div class="lce-find-hl ${mi === this.findIdx ? "current" : ""}" style="left:${10 + fx0}px;width:${Math.max(2, fx1 - fx0)}px"></div>`;
            }
          }
        }

        const I = window.LCODE_ICONS;
        let codeHtml = highlightLine(rawLine, langId, bracketColors, bState);
        if (diag) {
          codeHtml = `<span class="${diag.severity === "warning" ? "lce-squiggle-warn" : "lce-squiggle-err"}">${codeHtml}</span><span class="lce-diag-inline" style="display:inline-flex;align-items:center;gap:4px">${I.errorColor || I.error} ${esc(diag.message)}<span class="lce-diag-fix-pill" data-quickfix="${line1}" title="Quick Fix with Agent (⌘.)">${I.lightbulb} Fix</span></span>`;
        }
        if (isFolded) {
          codeHtml += ` <span style="background:rgba(128,128,128,0.25);padding:1px 5px;border-radius:3px;cursor:pointer;display:inline-flex;align-items:center" data-unfold="${line1}">${I.ellipsis}</span>`;
        }

        html += `
          <div class="lce-row ${isActive ? "active-line" : ""}" style="top:${top}px;height:${this.lineH}px" data-ln="${line1}">
            <div class="lce-gutter">
              ${diag ? `<span class="lce-lightbulb" data-quickfix="${line1}" title="Quick Fix... (⌘.)">${I.lightbulb}</span>` : (isActive && !hasBp ? `<span class="lce-lightbulb subtle" data-quickfix="${line1}" title="Quick Fix / Agent Actions... (⌘.)">${I.lightbulb}</span>` : `<span class="lce-bp ${hasBp ? "on" : ""}" data-bp="${line1}" title="Toggle Breakpoint (F9)">${I.dotRed}</span>`)}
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
      const zoom = getEffectiveZoom(this.root);
      const rect = this.scroller.getBoundingClientRect();
      const y = (clientY - rect.top) / zoom + this.scroller.scrollTop;
      const visIdx = Math.max(0, Math.min(this.visibleLines.length - 1, Math.floor(y / this.lineH)));
      const line1 = this.visibleLines[visIdx] || 1;
      const lineStr = this.lines[line1 - 1] || "";

      let localX = null;
      const rowEl = this.viewport && this.viewport.querySelector(`.lce-row[data-ln="${line1}"] .lce-text`);
      if (rowEl) {
        const textRect = rowEl.getBoundingClientRect();
        localX = (clientX - textRect.left) / zoom;
      } else {
        localX = (clientX - rect.left) / zoom + this.scroller.scrollLeft - 68;
      }
      const col1 = this.xToCol(lineStr, localX, this.isLineHeadingBold(line1));
      return this.clampPos(line1, col1);
    }

    bindEvents() {
      this.scroller.onfocus = () => {
        if (this.textarea && document.activeElement === this.scroller) {
          this.textarea.focus({ preventScroll: true });
        }
      };

      this.scroller.onscroll = () => {
        this.buf.scrollTop = this.scroller.scrollTop;
        this.buf.scrollLeft = this.scroller.scrollLeft;
        this.renderViewport();
        this.syncTextareaPos();
        if (this.mmWrap && this.visibleLines.length > (this._mmMaxRows || 120)) {
          this.drawMinimap();
        }
        if (window.lcodeSchedulePersistSession) window.lcodeSchedulePersistSession(260);
      };

      this.scroller.onmousedown = (e) => {
        this.S.activeGroupIdx = this.groupIdx;
        const qfEl = e.target.closest("[data-quickfix]");
        if (qfEl) {
          e.preventDefault();
          e.stopPropagation();
          this.openQuickFixWidget(Number(qfEl.dataset.quickfix));
          return;
        }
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
        this.textarea.focus({ preventScroll: true });

        const p = this.mouseToPos(e.clientX, e.clientY);
        if (e.metaKey) {
          this.buf.selections = [{ aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col }];
          this.syncPrimaryCursor();
          this.renderViewport();
          this.goToDefinition();
          return;
        }

        const inGutter = !!(e.target.closest && e.target.closest(".lce-gutter"));
        let dragMode = "char";
        let anchorWord = null;
        let anchorLine = p.line;

        const lineSelBounds = (ln1, ln2) => {
          const lo = Math.min(ln1, ln2);
          const hi = Math.max(ln1, ln2);
          if (hi < this.lines.length) {
            return { startLine: lo, startCol: 1, endLine: hi + 1, endCol: 1 };
          }
          return { startLine: lo, startCol: 1, endLine: hi, endCol: (this.lines[hi - 1] || "").length + 1 };
        };

        if (!e.altKey && !e.shiftKey && e.detail >= 4) {
          this.execEditorCommand("editor.action.selectAll");
          return;
        } else if (!e.altKey && !e.shiftKey && (e.detail === 3 || inGutter)) {
          dragMode = "line";
          const lb = lineSelBounds(p.line, p.line);
          this.buf.selections = [{ aLine: lb.startLine, aCol: lb.startCol, hLine: lb.endLine, hCol: lb.endCol }];
        } else if (!e.altKey && !e.shiftKey && e.detail === 2) {
          dragMode = "word";
          const wr = this.wordRangeAt(this.lines[p.line - 1] || "", Math.max(0, p.col - 1));
          anchorWord = { line: p.line, startCol: wr.startCol, endCol: wr.endCol };
          this.buf.selections = [{ aLine: p.line, aCol: wr.startCol, hLine: p.line, hCol: wr.endCol }];
        } else if (e.altKey) {
          this.buf.selections.push({ aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col });
        } else if (e.shiftKey) {
          const cur = this.primarySel();
          cur.hLine = p.line;
          cur.hCol = p.col;
          delete cur._goalCol;
        } else {
          this.buf.selections = [{ aLine: p.line, aCol: p.col, hLine: p.line, hCol: p.col }];
        }

        this.normalizeSelections();
        this.suggest = null;
        this.quickFix = null;
        this.selBar = null;
        this.hover = null;
        this._hoverCardEntered = false;
        this.renderWidgets();
        this.syncPrimaryCursor();
        this.renderViewport();

        let lastX = e.clientX;
        let lastY = e.clientY;
        let autoScrollTimer = null;

        const applyDragAt = (cx, cy) => {
          const mp = this.mouseToPos(cx, cy);
          const cur = this.primarySel();
          if (dragMode === "line") {
            const lb = lineSelBounds(anchorLine, mp.line);
            if (mp.line >= anchorLine) {
              cur.aLine = lb.startLine; cur.aCol = lb.startCol;
              cur.hLine = lb.endLine; cur.hCol = lb.endCol;
            } else {
              cur.aLine = lb.endLine; cur.aCol = lb.endCol;
              cur.hLine = lb.startLine; cur.hCol = lb.startCol;
            }
          } else if (dragMode === "word" && anchorWord) {
            const mwr = this.wordRangeAt(this.lines[mp.line - 1] || "", Math.max(0, mp.col - 1));
            if (mp.line > anchorWord.line || (mp.line === anchorWord.line && mp.col >= anchorWord.endCol)) {
              cur.aLine = anchorWord.line; cur.aCol = anchorWord.startCol;
              cur.hLine = mp.line; cur.hCol = mwr.endCol;
            } else if (mp.line < anchorWord.line || (mp.line === anchorWord.line && mp.col < anchorWord.startCol)) {
              cur.aLine = anchorWord.line; cur.aCol = anchorWord.endCol;
              cur.hLine = mp.line; cur.hCol = mwr.startCol;
            } else {
              cur.aLine = anchorWord.line; cur.aCol = anchorWord.startCol;
              cur.hLine = anchorWord.line; cur.hCol = anchorWord.endCol;
            }
          } else {
            cur.hLine = mp.line;
            cur.hCol = mp.col;
          }
          delete cur._goalCol;
          this.syncPrimaryCursor();
          this.renderViewport();
        };

        const tickAutoScroll = () => {
          const sr = this.scroller.getBoundingClientRect();
          const zoom = getEffectiveZoom(this.root);
          let dy = 0, dx = 0;
          if (lastY < sr.top + 12) dy = -Math.max(4, Math.min(28, (sr.top + 12 - lastY) / zoom));
          else if (lastY > sr.bottom - 12) dy = Math.max(4, Math.min(28, (lastY - (sr.bottom - 12)) / zoom));
          if (lastX < sr.left + 64) dx = -Math.max(6, Math.min(28, (sr.left + 64 - lastX) / zoom));
          else if (lastX > sr.right - 12) dx = Math.max(6, Math.min(28, (lastX - (sr.right - 12)) / zoom));
          if (dy !== 0 || dx !== 0) {
            if (dy !== 0) this.scroller.scrollTop += dy;
            if (dx !== 0) this.scroller.scrollLeft += dx;
            applyDragAt(lastX, lastY);
          }
        };

        const onMove = (ev) => {
          lastX = ev.clientX;
          lastY = ev.clientY;
          applyDragAt(lastX, lastY);
          const sr = this.scroller.getBoundingClientRect();
          const nearEdge = lastY < sr.top + 12 || lastY > sr.bottom - 12 || lastX < sr.left + 64 || lastX > sr.right - 12;
          if (nearEdge && !autoScrollTimer) {
            autoScrollTimer = setInterval(tickAutoScroll, 16);
          } else if (!nearEdge && autoScrollTimer) {
            clearInterval(autoScrollTimer);
            autoScrollTimer = null;
          }
        };
        const onUp = () => {
          if (autoScrollTimer) { clearInterval(autoScrollTimer); autoScrollTimer = null; }
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          this.normalizeSelections();
          this.renderViewport();
          this.refreshSelectionBar();
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      };

      // Interactive hover card for diagnostics, Lube built-ins, symbols & selection Quick Fix / Quick Chat
      this.scroller.onmouseleave = () => {
        clearTimeout(this._hoverShowTimer);
        clearTimeout(this._hoverHideTimer);
        this._hoverHideTimer = setTimeout(() => {
          if (!this._hoverCardEntered && this.hover) {
            this.hover = null;
            this.renderWidgets();
          }
        }, 260);
      };

      this.scroller.onmousemove = (e) => {
        if (this.inlineChat || this.quickFix || this._hoverCardEntered) return;
        clearTimeout(this._hoverShowTimer);
        if (e.target.closest && e.target.closest(".lce-gutter")) {
          if (this.hover) {
            clearTimeout(this._hoverHideTimer);
            this._hoverHideTimer = setTimeout(() => {
              if (!this._hoverCardEntered && this.hover) { this.hover = null; this.renderWidgets(); }
            }, 180);
          }
          return;
        }
        const p = this.mouseToPos(e.clientX, e.clientY);
        if (this.hover && Math.abs(p.line - (this.hover.line1 || 0)) > 1) {
          clearTimeout(this._hoverHideTimer);
          this._hoverHideTimer = setTimeout(() => {
            if (!this._hoverCardEntered && this.hover) {
              this.hover = null;
              this.renderWidgets();
            }
          }, 260);
        }
        this._hoverShowTimer = setTimeout(() => {
          if (this.inlineChat || this.quickFix || this._hoverCardEntered) return;
          const pos = this.mouseToPos(e.clientX, e.clientY);
          const diag = this.getDiagnosticsAtLine(pos.line)[0];
          const zoom = getEffectiveZoom(this.root);
          const rect = this.root.getBoundingClientRect();
          const rootW = this.root.clientWidth || (rect.width / zoom);
          const rootH = this.root.clientHeight || (rect.height / zoom);
          const visIdx = Math.max(0, this.visibleLines.indexOf(pos.line));
          const lineY = visIdx * this.lineH - this.scroller.scrollTop;
          const cardTop = (lineY + this.lineH + 125 <= rootH)
            ? Math.max(8, lineY + this.lineH)
            : Math.max(8, lineY - 112);
          const cardLeft = Math.min(Math.max(70, rootW - 420), Math.max(70, (e.clientX - rect.left) / zoom));
          const selB = this.getSelectionBounds();
          const inSel = selB.hasSelection && pos.line >= selB.startLine && pos.line <= selB.endLine;

          clearTimeout(this._hoverHideTimer);
          if (diag) {
            this.hover = {
              x: cardLeft,
              y: cardTop,
              line1: pos.line,
              isDiag: true,
              diagLine: pos.line,
              sig: `${diag.severity === "warning" ? "Warning" : "Error"} (Line ${pos.line})`,
              doc: diag.message
            };
            this.renderWidgets();
            return;
          }
          const ln = this.lines[pos.line - 1] || "";
          let l = pos.col - 1, r = pos.col - 1;
          while (l > 0 && /\w/.test(ln[l - 1])) l--;
          while (r < ln.length && /\w/.test(ln[r])) r++;
          const w = ln.slice(l, r);
          if (w && LUBE_DOCS[w]) {
            this.hover = {
              x: cardLeft,
              y: cardTop,
              line1: pos.line,
              sig: LUBE_DOCS[w].sig,
              doc: LUBE_DOCS[w].doc
            };
            this.renderWidgets();
            return;
          }
          if (inSel || (w && w.length >= 2) || (ln.trim().length > 0 && pos.col <= ln.length + 2)) {
            const label = inSel
              ? `Selection (Ln ${selB.startLine}-${selB.endLine})`
              : (w ? `${w} (Ln ${pos.line})` : `Line ${pos.line}`);
            this.hover = {
              x: cardLeft,
              y: cardTop,
              line1: pos.line,
              sig: label,
              doc: inSel ? "Ask an agent to edit, explain, or quick-fix this selection." : ""
            };
            this.renderWidgets();
          } else if (this.hover) {
            this.hover = null;
            this.renderWidgets();
          }
        }, 320);
      };

      // Editor context menu
      this.scroller.oncontextmenu = (e) => {
        e.preventDefault();
        const p = this.mouseToPos(e.clientX, e.clientY);
        const diag = this.getDiagnosticsAtLine(p.line)[0];
        const I = window.LCODE_ICONS;
        const refocus = (fn) => () => { Promise.resolve(fn()).finally(() => { if (this.textarea) this.textarea.focus({ preventScroll: true }); }); };
        const ctxItems = [
          { label: "Quick Fix...", accel: "⌘.", icon: I.lightbulb, action: () => this.openQuickFixWidget(p.line) },
          { label: "Quick Chat...", accel: "⌘I", icon: I.chatSparkle, action: () => this.openQuickChatWidget(diag ? `Fix: ${diag.message}` : "") },
          { label: "Add Selection to Agent Chat", accel: "⌘L", icon: I.plus, action: () => this.sendSelectionToAgentChat() },
          { separator: true },
          { label: "Undo", accel: "⌘Z", icon: I.undo, action: refocus(() => this.execEditorCommand("undo")) },
          { label: "Redo", accel: "⇧⌘Z", icon: I.redo, action: refocus(() => this.execEditorCommand("redo")) },
          { separator: true },
          { label: "Cut", accel: "⌘X", icon: I.cut, action: refocus(() => this.doCopyCut(true)) },
          { label: "Copy", accel: "⌘C", icon: I.copyCode, action: refocus(() => this.doCopyCut(false)) },
          { label: "Paste", accel: "⌘V", icon: I.paste, action: refocus(() => this.doPasteFromClipboard()) },
          { label: "Select All", accel: "⌘A", icon: I.selectAll, action: refocus(() => this.execEditorCommand("editor.action.selectAll")) },
          { separator: true },
          { label: "Go to Definition", accel: "F12", action: refocus(() => this.goToDefinition()) },
          { label: "Go to Symbol...", accel: "⇧⌘O", action: () => window.lcodeExec("workbench.action.gotoSymbol") },
          { separator: true },
          { label: "Toggle Line Comment", accel: "⌘/", action: refocus(() => this.execEditorCommand("editor.action.commentLine")) },
          { label: "Command Palette", accel: "⇧⌘P", action: () => window.lcodeExec("workbench.action.showCommands") }
        ];
        this.S.ctxMenu = { x: e.clientX, y: e.clientY, items: ctxItems };
        if (window.lcodeRenderOverlays) window.lcodeRenderOverlays();
        else if (window.lcodeRender && document.getElementById("wb-overlays")) window.lcodeExec("");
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

      // Keyboard & IME composition input handling on hidden textarea
      this.textarea.addEventListener("compositionstart", () => {
        this._isComposing = true;
      });
      this.textarea.addEventListener("compositionend", (e) => {
        this._isComposing = false;
        const v = (e && e.data != null && !this.textarea.value) ? e.data : this.textarea.value;
        this.textarea.value = "";
        if (v) this.insertRawTextAtCursors(v);
      });

      this.textarea.oninput = (e) => {
        if (this._isComposing || this._preparingClip || (e && e.isComposing)) return;
        const v = this.textarea.value;
        this.textarea.value = "";
        if (v) this.insertTextAtCursors(v);
      };

      this.textarea.onpaste = (e) => {
        this._handledPasteEvent = true;
        e.preventDefault();
        const txt = (e.clipboardData && e.clipboardData.getData("text/plain")) || "";
        this.textarea.value = "";
        if (txt) this.insertRawTextAtCursors(txt);
        else this.doPasteFromClipboard();
      };

      this.textarea.oncopy = (e) => {
        this._handledClipEvent = true;
        this._preparingClip = false;
        e.preventDefault();
        this.doCopyCut(false, e.clipboardData);
        this.textarea.value = "";
      };

      this.textarea.oncut = (e) => {
        this._handledClipEvent = true;
        this._preparingClip = false;
        e.preventDefault();
        this.doCopyCut(true, e.clipboardData);
        this.textarea.value = "";
      };

      this.textarea.onkeydown = (e) => {
        if (e.isComposing || this._isComposing || e.keyCode === 229) return;
        const meta = e.metaKey || e.ctrlKey;
        const key = e.key;
        const lowKey = key.toLowerCase();

        // Quick Fix menu navigation
        if (this.quickFix && this.quickFix.items.length) {
          if (key === "ArrowDown") { e.preventDefault(); this.quickFix.idx = (this.quickFix.idx + 1) % this.quickFix.items.length; this.renderWidgets(); return; }
          if (key === "ArrowUp") { e.preventDefault(); this.quickFix.idx = (this.quickFix.idx - 1 + this.quickFix.items.length) % this.quickFix.items.length; this.renderWidgets(); return; }
          if (key === "Enter") { e.preventDefault(); this.executeQuickFixItem(this.quickFix.items[this.quickFix.idx]); return; }
          if (key === "Escape") { e.preventDefault(); this.quickFix = null; this.renderWidgets(); return; }
        }

        // Autocomplete popup navigation
        if (this.suggest && this.suggest.items.length) {
          if (key === "ArrowDown") { e.preventDefault(); this.suggest.idx = (this.suggest.idx + 1) % this.suggest.items.length; this.renderWidgets(); return; }
          if (key === "ArrowUp") { e.preventDefault(); this.suggest.idx = (this.suggest.idx - 1 + this.suggest.items.length) % this.suggest.items.length; this.renderWidgets(); return; }
          if (key === "Tab" || key === "Enter") { e.preventDefault(); this.acceptSuggestion(this.suggest.items[this.suggest.idx]); return; }
          if (key === "Escape") { e.preventDefault(); this.suggest = null; this.renderWidgets(); return; }
        }

        if (e.ctrlKey && key === " ") { e.preventDefault(); this.updateAutocomplete(true); return; }
        if (key === "Escape") {
          if (this.inlineChat) { this.inlineChat = null; this.renderWidgets(); return; }
          if (this.hover) { this._hoverCardEntered = false; this.hover = null; this.renderWidgets(); return; }
          if (this.selBar) { this.selBar = null; this.renderWidgets(); return; }
          if (this.findOpen) { this.findOpen = false; this.renderWidgets(); this.renderViewport(); return; }
          if (this.buf.selections.length > 1) {
            this.buf.selections = [this.primarySel()];
            this.syncPrimaryCursor();
            this.renderViewport();
            return;
          }
        }

        // Clipboard Copy / Cut / Paste: native WKWebView reads NSPasteboard directly without NSMenu double-paste race; Web falls back to DOM copy/cut/paste
        const isNativeMacWv = Boolean(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lcode);
        if (meta && !e.shiftKey && !e.altKey && (lowKey === "c" || lowKey === "x")) {
          const isCut = lowKey === "x";
          if (isNativeMacWv) {
            e.preventDefault();
            e.stopPropagation();
            this.doCopyCut(isCut);
            return;
          }
          const pay = this.getCopyPayload();
          this._handledClipEvent = false;
          this._preparingClip = true;
          this.textarea.value = pay.text || " ";
          this.textarea.setSelectionRange(0, this.textarea.value.length);
          setTimeout(() => {
            this._preparingClip = false;
            if (!this._handledClipEvent) {
              this.textarea.value = "";
              this.doCopyCut(isCut);
            }
          }, 0);
          return;
        }
        if (meta && !e.shiftKey && !e.altKey && lowKey === "v") {
          if (isNativeMacWv) {
            e.preventDefault();
            e.stopPropagation();
            this.doPasteFromClipboard();
            return;
          }
          this._handledPasteEvent = false;
          setTimeout(() => {
            if (!this._handledPasteEvent) {
              this.textarea.value = "";
              this.doPasteFromClipboard();
            }
          }, 20);
          return;
        }

        if (e.altKey && e.shiftKey && !meta && lowKey === "f") { e.preventDefault(); this.execEditorCommand("editor.action.formatDocument"); return; }
        if (e.altKey && e.shiftKey && !meta && lowKey === "i") { e.preventDefault(); this.execEditorCommand("editor.action.insertCursorAtEndOfEachLineSelected"); return; }

        if (meta && !e.shiftKey && !e.altKey && lowKey === "i") { e.preventDefault(); e.stopPropagation(); this.openQuickChatWidget(); return; }
        if (meta && !e.shiftKey && !e.altKey && key === ".") { e.preventDefault(); e.stopPropagation(); this.openQuickFixWidget(); return; }
        if (meta && !e.shiftKey && !e.altKey && lowKey === "l") { e.preventDefault(); e.stopPropagation(); this.sendSelectionToAgentChat(); return; }
        if (meta && !e.altKey && lowKey === "f") { e.preventDefault(); this.execEditorCommand("actions.find"); return; }
        if (meta && e.altKey && lowKey === "f") { e.preventDefault(); this.execEditorCommand("editor.action.startFindReplaceAction"); return; }
        if (meta && !e.shiftKey && !e.altKey && lowKey === "d") { e.preventDefault(); this.execEditorCommand("editor.action.addSelectionToNextFindMatch"); return; }
        if (meta && e.shiftKey && !e.altKey && lowKey === "l") { e.preventDefault(); this.execEditorCommand("editor.action.selectHighlights"); return; }
        if (meta && !e.altKey && key === "/") { e.preventDefault(); this.execEditorCommand("editor.action.commentLine"); return; }
        if (e.altKey && e.shiftKey && !meta && lowKey === "a") { e.preventDefault(); this.execEditorCommand("editor.action.blockComment"); return; }
        if (meta && !e.shiftKey && !e.altKey && key === "]") { e.preventDefault(); this.execEditorCommand("editor.action.indentLines"); return; }
        if (meta && !e.shiftKey && !e.altKey && key === "[") { e.preventDefault(); this.execEditorCommand("editor.action.outdentLines"); return; }
        if (meta && e.shiftKey && !e.altKey && key === "\\") { e.preventDefault(); this.execEditorCommand("editor.action.jumpToBracket"); return; }
        if (meta && !e.shiftKey && !e.altKey && lowKey === "z") { e.preventDefault(); this.execEditorCommand("undo"); return; }
        if ((meta && e.shiftKey && !e.altKey && lowKey === "z") || (e.ctrlKey && !e.metaKey && !e.shiftKey && lowKey === "y")) { e.preventDefault(); this.execEditorCommand("redo"); return; }
        if (meta && !e.shiftKey && !e.altKey && lowKey === "a") { e.preventDefault(); this.execEditorCommand("editor.action.selectAll"); return; }
        if (meta && e.shiftKey && !e.altKey && lowKey === "k") { e.preventDefault(); this.execEditorCommand("editor.action.deleteLines"); return; }
        if (key === "F8") { e.preventDefault(); this.execEditorCommand(e.shiftKey ? "editor.action.marker.prev" : "editor.action.marker.next"); return; }
        if (key === "F9") { e.preventDefault(); this.execEditorCommand("editor.debug.action.toggleBreakpoint"); return; }
        if (key === "F12") { e.preventDefault(); this.goToDefinition(); return; }

        if (e.altKey && !meta && key === "ArrowUp") { e.preventDefault(); e.shiftKey ? this.execEditorCommand("editor.action.copyLinesUpAction") : this.execEditorCommand("editor.action.moveLinesUpAction"); return; }
        if (e.altKey && !meta && key === "ArrowDown") { e.preventDefault(); e.shiftKey ? this.execEditorCommand("editor.action.copyLinesDownAction") : this.execEditorCommand("editor.action.moveLinesDownAction"); return; }
        if (e.altKey && meta && key === "ArrowUp") { e.preventDefault(); this.execEditorCommand("editor.action.insertCursorAbove"); return; }
        if (e.altKey && meta && key === "ArrowDown") { e.preventDefault(); this.execEditorCommand("editor.action.insertCursorBelow"); return; }

        if (key === "Tab") {
          e.preventDefault();
          const hasBlockSel = this.buf.selections.some(s => {
            if (s.aLine !== s.hLine) return true;
            const b = this.sortedSelBounds(s);
            const len = (this.lines[b.startLine - 1] || "").length;
            return b.hasSelection && b.startCol === 1 && b.endCol === len + 1;
          });
          if (e.shiftKey) this.execEditorCommand("editor.action.outdentLines");
          else if (hasBlockSel) this.execEditorCommand("editor.action.indentLines");
          else {
            const tabSz = Number(this.S.settings["editor.tabSize"] || 2);
            const tabStr = this.S.settings["editor.insertSpaces"] === false ? "\t" : " ".repeat(tabSz);
            this.insertRawTextAtCursors(tabStr);
          }
          return;
        }
        if (key === "Enter" && !meta) { e.preventDefault(); this.insertNewlineWithIndent(); return; }
        if (key === "Backspace") {
          e.preventDefault();
          if (e.metaKey && !e.altKey) this.deleteAtCursors("line-back");
          else if (e.altKey || (e.ctrlKey && !e.metaKey)) this.deleteAtCursors("word-back");
          else this.deleteAtCursors("char-back");
          return;
        }
        if (key === "Delete") {
          e.preventDefault();
          if (e.metaKey && !e.altKey) this.deleteAtCursors("line-fwd");
          else if (e.altKey || (e.ctrlKey && !e.metaKey)) this.deleteAtCursors("word-fwd");
          else this.deleteAtCursors("char-fwd");
          return;
        }

        // Arrow / Home / End / PageUp / PageDown movement (supports Alt word-jump!)
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(key)) {
          e.preventDefault();
          this.moveCursors(key, e.shiftKey, e.metaKey, e.altKey, e.ctrlKey);
        }
      };
    }

    getCopyPayload() {
      const full = this.lines.join("\n");
      const sorted = this.buf.selections.slice().sort((a, b) => this.posToOffset(a.hLine, a.hCol) - this.posToOffset(b.hLine, b.hCol));
      const allCollapsed = sorted.every(s => s.aLine === s.hLine && s.aCol === s.hCol);
      if (allCollapsed) {
        const seenLines = new Set();
        const out = [];
        for (const s of sorted) {
          if (!seenLines.has(s.hLine)) {
            seenLines.add(s.hLine);
            out.push(this.lines[s.hLine - 1] || "");
          }
        }
        return { text: out.join("\n") + "\n", isLineCopy: true };
      }
      const texts = [];
      for (const s of sorted) {
        if (s.aLine === s.hLine && s.aCol === s.hCol) {
          texts.push(this.lines[s.hLine - 1] || "");
        } else {
          const a = this.posToOffset(s.aLine, s.aCol), h = this.posToOffset(s.hLine, s.hCol);
          texts.push(full.slice(Math.min(a, h), Math.max(a, h)));
        }
      }
      return { text: texts.join("\n"), isLineCopy: false };
    }

    doCopyCut(isCut, clipData) {
      const pay = this.getCopyPayload();
      if (clipData) clipData.setData("text/plain", pay.text);
      if (window.lcodeClipboard && window.lcodeClipboard.write) {
        window.lcodeClipboard.write(pay.text);
      } else {
        window._lcodeClipboardText = pay.text;
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(pay.text).catch(() => {});
        if (window.lcodeRpc) window.lcodeRpc("clipboard.set", { text: pay.text }).catch(() => {});
      }
      if (isCut) {
        if (pay.isLineCopy) this.execEditorCommand("editor.action.deleteLines");
        else this.insertRawTextAtCursors("");
      }
      if (this.textarea) this.textarea.focus({ preventScroll: true });
    }

    async doPasteFromClipboard() {
      this._handledPasteEvent = true;
      if (this._pasteInFlight) return this._pasteInFlight;
      this._pasteInFlight = (async () => {
        let txt = "";
        if (window.lcodeClipboard && window.lcodeClipboard.read) {
          txt = await window.lcodeClipboard.read();
        } else {
          if (window.lcodeRpc) {
            try { txt = await window.lcodeRpc("clipboard.get"); } catch (_) {}
          }
          if (!txt && navigator.clipboard && navigator.clipboard.readText) {
            try { txt = await navigator.clipboard.readText(); } catch (_) {}
          }
          if (!txt && typeof window._lcodeClipboardText === "string") txt = window._lcodeClipboardText;
        }
        if (txt) this.insertRawTextAtCursors(txt);
        if (this.textarea) this.textarea.focus({ preventScroll: true });
      })().finally(() => {
        this._pasteInFlight = null;
      });
      return this._pasteInFlight;
    }

    moveCursors(key, extend, meta, alt = false, ctrl = false) {
      const isMac = /Mac|iPhone|iPad/i.test((navigator && navigator.platform) || "");
      const wordMod = isMac ? alt : ctrl;
      const lineMod = isMac ? meta : false;
      const docMod = isMac ? meta : ctrl;
      const pageLines = Math.max(5, Math.floor((this.scroller.clientHeight || 400) / this.lineH) - 2);

      for (const s of this.buf.selections) {
        if (!extend && (s.aLine !== s.hLine || s.aCol !== s.hCol) && !lineMod && !wordMod && (key === "ArrowLeft" || key === "ArrowRight")) {
          const b = this.sortedSelBounds(s);
          const l = key === "ArrowLeft" ? b.startLine : b.endLine;
          const c = key === "ArrowLeft" ? b.startCol : b.endCol;
          s.aLine = s.hLine = l;
          s.aCol = s.hCol = c;
          delete s._goalCol;
          continue;
        }

        let l = s.hLine, c = s.hCol;
        const lnStr = this.lines[l - 1] || "";
        const lnLen = lnStr.length;

        if (key === "ArrowLeft") {
          delete s._goalCol;
          if (lineMod) {
            const lead = (lnStr.match(/^\s*/) || [""])[0].length + 1;
            c = (c !== lead && lead <= lnLen + 1) ? lead : 1;
          } else if (wordMod) {
            const np = this.prevWordPos(l, c);
            l = np.line; c = np.col;
          } else if (c > 1) {
            c = this.stepColLeft(lnStr, c);
          } else if (l > 1) {
            let vi = this.visibleLines.indexOf(l);
            l = vi > 0 ? this.visibleLines[vi - 1] : (l - 1);
            c = (this.lines[l - 1] || "").length + 1;
          }
        } else if (key === "ArrowRight") {
          delete s._goalCol;
          if (lineMod) {
            c = lnLen + 1;
          } else if (wordMod) {
            const np = this.nextWordPos(l, c);
            l = np.line; c = np.col;
          } else if (c <= lnLen) {
            c = this.stepColRight(lnStr, c);
          } else if (l < this.lines.length) {
            let vi = this.visibleLines.indexOf(l);
            l = (vi >= 0 && vi + 1 < this.visibleLines.length) ? this.visibleLines[vi + 1] : (l + 1);
            c = 1;
          }
        } else if (key === "Home") {
          delete s._goalCol;
          if (docMod) { l = 1; c = 1; }
          else {
            const lead = (lnStr.match(/^\s*/) || [""])[0].length + 1;
            c = (c !== lead && lead <= lnLen + 1) ? lead : 1;
          }
        } else if (key === "End") {
          delete s._goalCol;
          if (docMod) { l = this.lines.length; c = (this.lines[l - 1] || "").length + 1; }
          else c = lnLen + 1;
        } else if (key === "ArrowUp" || key === "ArrowDown" || key === "PageUp" || key === "PageDown") {
          const goal = s._goalCol || c;
          s._goalCol = goal;
          if (key === "ArrowUp" && docMod) { l = 1; c = 1; delete s._goalCol; }
          else if (key === "ArrowDown" && docMod) { l = this.lines.length; c = (this.lines[l - 1] || "").length + 1; delete s._goalCol; }
          else {
            let vi = this.visibleLines.indexOf(l);
            if (vi < 0) {
              vi = this.visibleLines.findIndex(v => v >= l);
              if (vi < 0) vi = Math.max(0, this.visibleLines.length - 1);
            }
            const step = (key === "PageUp" || key === "PageDown") ? pageLines : 1;
            const nextVi = (key === "ArrowUp" || key === "PageUp")
              ? Math.max(0, vi - step)
              : Math.min(this.visibleLines.length - 1, vi + step);
            l = this.visibleLines[nextVi] || l;
            c = Math.min(goal, (this.lines[l - 1] || "").length + 1);
          }
        }

        s.hLine = l; s.hCol = c;
        if (!extend) { s.aLine = l; s.aCol = c; }
      }
      this.normalizeSelections();
      this.syncPrimaryCursor();
      this.ensurePrimaryVisible();
      this.renderViewport();
      this.refreshSelectionBar();
    }

    destroy() {
      clearTimeout(this._hoverShowTimer);
      clearTimeout(this._hoverHideTimer);
      clearTimeout(this._selSyncTimer);
      clearTimeout(this.autoSaveTimer);
      if (this._mmResizeObs) {
        try { this._mmResizeObs.disconnect(); } catch (_) {}
        this._mmResizeObs = null;
      }
    }
  }

  function stepCodeGutterChange(inst, delta) {
    const gg = inst && inst.buf && inst.buf.gitGutter;
    if (!gg) return false;
    const raw = [...(gg.added || []), ...(gg.modified || []), ...(gg.deleted || [])]
      .filter(n => n > 0)
      .sort((a, b) => a - b);
    if (raw.length === 0) return false;
    const starts = [];
    for (const ln of raw) {
      if (starts.length === 0 || ln > starts[starts.length - 1] + 1) starts.push(ln);
    }
    const curLine = inst.primarySel().hLine;
    let target = starts[0];
    if (delta > 0) {
      target = starts.find(l => l > curLine) || starts[0];
    } else {
      for (let i = starts.length - 1; i >= 0; i--) {
        if (starts[i] < curLine) { target = starts[i]; break; }
      }
      if (target === starts[0] && curLine <= starts[0]) target = starts[starts.length - 1];
    }
    inst.revealLine(target, 1);
    return true;
  }

  function diffStep(groupIdx, delta) {
    const dc = diffInstances.get(groupIdx);
    if (dc) return dc.step(delta);
    const inst = instances.get(groupIdx);
    if (inst && !inst.buf.binary && inst.scroller) return stepCodeGutterChange(inst, delta);
    return false;
  }

  window.LCodeEditor = {
    mount(container, group, tab, groupIdx) {
      const prev = instances.get(groupIdx);
      if (prev && prev.destroy) prev.destroy();
      if (tab.kind === "diff") {
        instances.delete(groupIdx);
        mountDiffEditor(container, tab, groupIdx);
        return;
      }
      diffInstances.delete(groupIdx);
      if (tab.kind === "code" && window.LCODE_STATE.buffers[tab.path]) {
        const inst = new CodeEditorInstance(container, group, tab, groupIdx);
        instances.set(groupIdx, inst);
      }
    },
    execCommand(groupIdx, cmd, arg) {
      if (cmd === "editor.action.dirtydiff.next" || cmd === "workbench.action.compareEditor.nextChange") {
        return diffStep(groupIdx, 1);
      }
      if (cmd === "editor.action.dirtydiff.previous" || cmd === "workbench.action.compareEditor.previousChange") {
        return diffStep(groupIdx, -1);
      }
      const inst = instances.get(groupIdx);
      return (inst && !inst.buf.binary && inst.scroller) ? inst.execEditorCommand(cmd, arg) : false;
    },
    diffStep,
    getSelectedText(groupIdx) {
      const inst = instances.get(groupIdx);
      return (inst && !inst.buf.binary && inst.scroller) ? inst.getSelectedText() : "";
    },
    async syncSelection(groupIdx) {
      const inst = instances.get(groupIdx);
      if (inst && !inst.buf.binary && inst.scroller) await inst.syncSelectionToExtHost();
    },
    async applyExtensionQuickFix(groupIdx, filterStr = "") {
      const inst = instances.get(groupIdx);
      return (inst && !inst.buf.binary && inst.scroller) ? await inst.applyExtensionQuickFix(filterStr) : false;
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
    onSettingsChanged() {
      for (const inst of instances.values()) {
        if (!inst.buf.binary && inst.scroller) {
          inst.syncTypographyMetrics();
          inst.rebuildVisibleMap();
          inst.renderViewport();
          inst.drawMinimap();
          inst.refreshSelectionBar();
        }
      }
    },
    hasOpenPopup() {
      for (const inst of instances.values()) {
        if (inst && (inst.suggest || inst.quickFix || inst.hover)) return true;
      }
      return false;
    },
    dismissPopups(targetEl) {
      let changed = false;
      for (const inst of instances.values()) {
        if (inst && inst.dismissPopups && inst.dismissPopups(targetEl)) changed = true;
      }
      return changed;
    },
    registerGrammar(langId, rules) {
      customGrammars.set(langId, rules);
    }
  };
})();
