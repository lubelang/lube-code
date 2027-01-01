// terminal.js - 100% From-Scratch VT100 / xterm-256color / TrueColor Terminal Emulator
(function () {
  const sessions = new Map(); // termId -> TermSession
  const mounts = new Map();   // termId -> { container, obs }
  let focusedTermId = "";

  const ANSI_16 = [
    "#1e1e1e", "#cd3131", "#0dbc79", "#e5e510", "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
    "#666666", "#f14c4c", "#23d18b", "#f5f543", "#3b8eea", "#d670d6", "#29b8db", "#ffffff"
  ];

  function color256(n) {
    if (n < 16) return ANSI_16[n];
    if (n < 232) {
      const idx = n - 16;
      const r = Math.floor(idx / 36), g = Math.floor((idx % 36) / 6), b = idx % 6;
      const v = (x) => (x === 0 ? 0 : 55 + x * 40);
      return `rgb(${v(r)},${v(g)},${v(b)})`;
    }
    const gray = 8 + (n - 232) * 10;
    return `rgb(${gray},${gray},${gray})`;
  }

  function makeCell(ch = " ", fg = "", bg = "", bold = false, ul = false, inv = false) {
    return { ch, fg, bg, bold, ul, inv };
  }

  function makeRow(cols) {
    const r = new Array(cols);
    for (let i = 0; i < cols; i++) r[i] = makeCell();
    return r;
  }

  class TermSession {
    constructor(id, cols = 110, rows = 22) {
      this.id = id;
      this.cols = cols;
      this.rows = rows;
      this.scrollback = [];
      this.maxScrollback = 4000;
      this.grid = Array.from({ length: rows }, () => makeRow(cols));
      this.altGrid = null;
      this.inAlt = false;
      this.cx = 0;
      this.cy = 0;
      this.savedCx = 0;
      this.savedCy = 0;
      this.scrollTopReg = 0;
      this.scrollBotReg = rows - 1;
      this.cursorVisible = true;
      this.appCursor = false;
      this.bracketedPaste = false;
      this.fg = "";
      this.bg = "";
      this.bold = false;
      this.ul = false;
      this.inv = false;
      this.decoder = new TextDecoder("utf-8");
      this.state = "normal"; // normal | esc | csi | osc
      this.csiBuf = "";
      this.oscBuf = "";
      this.viewScrollOffset = 0; // 0 = bottom live, >0 = lines scrolled up
    }

    resize(newCols, newRows) {
      newCols = Math.max(20, newCols);
      newRows = Math.max(5, newRows);
      if (newCols === this.cols && newRows === this.rows) return false;
      const next = Array.from({ length: newRows }, (_, r) => {
        const nr = makeRow(newCols);
        if (r < this.grid.length) {
          const old = this.grid[r];
          for (let c = 0; c < Math.min(old.length, newCols); c++) nr[c] = old[c];
        }
        return nr;
      });
      this.grid = next;
      this.cols = newCols;
      this.rows = newRows;
      this.scrollTopReg = 0;
      this.scrollBotReg = newRows - 1;
      this.cx = Math.min(this.cx, newCols - 1);
      this.cy = Math.min(this.cy, newRows - 1);
      return true;
    }

    scrollUpRegion() {
      const top = this.scrollTopReg;
      const bot = Math.min(this.rows - 1, this.scrollBotReg);
      if (top === 0 && !this.inAlt) {
        this.scrollback.push(this.grid[0]);
        if (this.scrollback.length > this.maxScrollback) this.scrollback.shift();
      }
      for (let r = top; r < bot; r++) this.grid[r] = this.grid[r + 1];
      this.grid[bot] = makeRow(this.cols);
    }

    scrollDownRegion() {
      const top = this.scrollTopReg;
      const bot = Math.min(this.rows - 1, this.scrollBotReg);
      for (let r = bot; r > top; r--) this.grid[r] = this.grid[r - 1];
      this.grid[top] = makeRow(this.cols);
    }

    feedBase64(b64) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const text = this.decoder.decode(bytes, { stream: true });
      this.feedText(text);
    }

    feedText(str) {
      for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        const code = ch.charCodeAt(0);

        if (this.state === "osc") {
          if (ch === "\x07") {
            this.handleOsc(this.oscBuf);
            this.state = "normal";
          } else if (ch === "\x1b" && str[i + 1] === "\\") {
            this.handleOsc(this.oscBuf);
            this.state = "normal";
            i++;
          } else {
            this.oscBuf += ch;
          }
          continue;
        }

        if (this.state === "esc") {
          if (ch === "[") { this.state = "csi"; this.csiBuf = ""; }
          else if (ch === "]") { this.state = "osc"; this.oscBuf = ""; }
          else if (ch === "7") { this.savedCx = this.cx; this.savedCy = this.cy; this.state = "normal"; }
          else if (ch === "8") { this.cx = this.savedCx; this.cy = this.savedCy; this.state = "normal"; }
          else if (ch === "M") {
            if (this.cy === this.scrollTopReg) this.scrollDownRegion();
            else if (this.cy > 0) this.cy--;
            this.state = "normal";
          } else if (ch === "c") {
            this.clearScreen(2);
            this.cx = 0; this.cy = 0;
            this.state = "normal";
          } else if (ch === "(" || ch === ")") {
            i++; // skip charset designator
            this.state = "normal";
          } else {
            this.state = "normal";
          }
          continue;
        }

        if (this.state === "csi") {
          if (code >= 0x40 && code <= 0x7E) {
            this.handleCsi(this.csiBuf, ch);
            this.state = "normal";
          } else {
            this.csiBuf += ch;
          }
          continue;
        }

        // Normal state
        if (ch === "\x1b") { this.state = "esc"; continue; }
        if (ch === "\r") { this.cx = 0; continue; }
        if (ch === "\n" || ch === "\x0b" || ch === "\x0c") {
          if (this.cy >= this.scrollBotReg) this.scrollUpRegion();
          else this.cy++;
          continue;
        }
        if (ch === "\b") { if (this.cx > 0) this.cx--; continue; }
        if (ch === "\t") { this.cx = Math.min(this.cols - 1, (Math.floor(this.cx / 8) + 1) * 8); continue; }
        if (code < 32) continue;

        if (this.cx >= this.cols) {
          this.cx = 0;
          if (this.cy >= this.scrollBotReg) this.scrollUpRegion();
          else this.cy++;
        }
        this.grid[this.cy][this.cx] = makeCell(ch, this.fg, this.bg, this.bold, this.ul, this.inv);
        this.cx++;
      }
    }

    clearScreen(mode) {
      if (mode === 2 || mode === 3) {
        if (mode === 3) this.scrollback = [];
        for (let r = 0; r < this.rows; r++) this.grid[r] = makeRow(this.cols);
      } else if (mode === 0) {
        for (let c = this.cx; c < this.cols; c++) this.grid[this.cy][c] = makeCell(" ", this.fg, this.bg);
        for (let r = this.cy + 1; r < this.rows; r++) this.grid[r] = makeRow(this.cols);
      } else if (mode === 1) {
        for (let r = 0; r < this.cy; r++) this.grid[r] = makeRow(this.cols);
        for (let c = 0; c <= Math.min(this.cols - 1, this.cx); c++) this.grid[this.cy][c] = makeCell(" ", this.fg, this.bg);
      }
    }

    handleOsc(buf) {
      const semi = buf.indexOf(";");
      if (semi < 0) return;
      const cmd = buf.slice(0, semi);
      const val = buf.slice(semi + 1);
      if ((cmd === "0" || cmd === "2") && val && window.LCODE_STATE) {
        const t = window.LCODE_STATE.terminals.find(x => x.id === this.id);
        if (t) t.title = val.slice(0, 32);
      }
    }

    handleCsi(rawParams, finalCh) {
      const priv = rawParams.startsWith("?");
      const clean = priv ? rawParams.slice(1) : rawParams.replace(/^[>!]/, "");
      const parts = clean === "" ? [] : clean.split(";").map(x => parseInt(x, 10) || 0);
      const p0 = parts[0] || 0;
      const p1 = parts[1] || 0;

      if (priv) {
        const on = finalCh === "h";
        for (const mode of parts) {
          if (mode === 25) this.cursorVisible = on;
          else if (mode === 1) this.appCursor = on;
          else if (mode === 2004) this.bracketedPaste = on;
          else if (mode === 1049 || mode === 47 || mode === 1047) {
            if (on && !this.inAlt) {
              this.altGrid = this.grid;
              this.savedCx = this.cx; this.savedCy = this.cy;
              this.grid = Array.from({ length: this.rows }, () => makeRow(this.cols));
              this.cx = 0; this.cy = 0;
              this.inAlt = true;
            } else if (!on && this.inAlt) {
              this.grid = this.altGrid || this.grid;
              this.altGrid = null;
              this.cx = Math.min(this.cols - 1, this.savedCx);
              this.cy = Math.min(this.rows - 1, this.savedCy);
              this.inAlt = false;
            }
          }
        }
        return;
      }

      switch (finalCh) {
        case "A": this.cy = Math.max(0, this.cy - (p0 || 1)); break;
        case "B": this.cy = Math.min(this.rows - 1, this.cy + (p0 || 1)); break;
        case "C": this.cx = Math.min(this.cols - 1, this.cx + (p0 || 1)); break;
        case "D": this.cx = Math.max(0, this.cx - (p0 || 1)); break;
        case "E": this.cy = Math.min(this.rows - 1, this.cy + (p0 || 1)); this.cx = 0; break;
        case "F": this.cy = Math.max(0, this.cy - (p0 || 1)); this.cx = 0; break;
        case "G": this.cx = Math.max(0, Math.min(this.cols - 1, (p0 || 1) - 1)); break;
        case "d": this.cy = Math.max(0, Math.min(this.rows - 1, (p0 || 1) - 1)); break;
        case "H":
        case "f":
          this.cy = Math.max(0, Math.min(this.rows - 1, (p0 || 1) - 1));
          this.cx = Math.max(0, Math.min(this.cols - 1, (p1 || 1) - 1));
          break;
        case "J": this.clearScreen(p0); break;
        case "K": {
          const row = this.grid[this.cy];
          if (p0 === 0) { for (let c = this.cx; c < this.cols; c++) row[c] = makeCell(" ", this.fg, this.bg); }
          else if (p0 === 1) { for (let c = 0; c <= Math.min(this.cols - 1, this.cx); c++) row[c] = makeCell(" ", this.fg, this.bg); }
          else if (p0 === 2) { for (let c = 0; c < this.cols; c++) row[c] = makeCell(" ", this.fg, this.bg); }
          break;
        }
        case "P": {
          const n = p0 || 1;
          const row = this.grid[this.cy];
          row.splice(this.cx, n);
          while (row.length < this.cols) row.push(makeCell());
          break;
        }
        case "@": {
          const n = p0 || 1;
          const row = this.grid[this.cy];
          for (let k = 0; k < n; k++) row.splice(this.cx, 0, makeCell());
          row.length = this.cols;
          break;
        }
        case "L": {
          const n = p0 || 1;
          for (let k = 0; k < n; k++) {
            this.grid.splice(this.cy, 0, makeRow(this.cols));
            this.grid.splice(this.scrollBotReg + 1, 1);
          }
          break;
        }
        case "M": {
          const n = p0 || 1;
          for (let k = 0; k < n; k++) {
            this.grid.splice(this.cy, 1);
            this.grid.splice(this.scrollBotReg, 0, makeRow(this.cols));
          }
          break;
        }
        case "r":
          this.scrollTopReg = Math.max(0, (p0 || 1) - 1);
          this.scrollBotReg = Math.min(this.rows - 1, (p1 || this.rows) - 1);
          if (this.scrollTopReg >= this.scrollBotReg) { this.scrollTopReg = 0; this.scrollBotReg = this.rows - 1; }
          this.cx = 0; this.cy = 0;
          break;
        case "s": this.savedCx = this.cx; this.savedCy = this.cy; break;
        case "u": this.cx = this.savedCx; this.cy = this.savedCy; break;
        case "m": this.handleSgr(parts.length ? parts : [0]); break;
      }
    }

    handleSgr(codes) {
      for (let i = 0; i < codes.length; i++) {
        const c = codes[i];
        if (c === 0) { this.fg = ""; this.bg = ""; this.bold = false; this.ul = false; this.inv = false; }
        else if (c === 1) this.bold = true;
        else if (c === 4) this.ul = true;
        else if (c === 7) this.inv = true;
        else if (c === 22) this.bold = false;
        else if (c === 24) this.ul = false;
        else if (c === 27) this.inv = false;
        else if (c >= 30 && c <= 37) this.fg = ANSI_16[(c - 30) + (this.bold ? 8 : 0)];
        else if (c === 39) this.fg = "";
        else if (c >= 40 && c <= 47) this.bg = ANSI_16[c - 40];
        else if (c === 49) this.bg = "";
        else if (c >= 90 && c <= 97) this.fg = ANSI_16[8 + (c - 90)];
        else if (c >= 100 && c <= 107) this.bg = ANSI_16[8 + (c - 100)];
        else if (c === 38 || c === 48) {
          const isFg = c === 38;
          const mode = codes[i + 1];
          if (mode === 5 && i + 2 < codes.length) {
            const col = color256(codes[i + 2]);
            if (isFg) this.fg = col; else this.bg = col;
            i += 2;
          } else if (mode === 2 && i + 4 < codes.length) {
            const col = `rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})`;
            if (isFg) this.fg = col; else this.bg = col;
            i += 4;
          }
        }
      }
    }

    renderToHtml() {
      const allRows = this.inAlt ? this.grid : [...this.scrollback, ...this.grid];
      const total = allRows.length;
      const start = Math.max(0, total - this.rows - this.viewScrollOffset);
      const end = Math.min(total, start + this.rows);
      const liveStart = total - this.rows;

      let html = "";
      for (let idx = start; idx < end; idx++) {
        const row = allRows[idx];
        const liveRowIdx = idx - liveStart;
        let lineHtml = "";
        let curStyle = "";
        let spanOpen = false;

        for (let c = 0; c < row.length; c++) {
          const cell = row[c];
          const isCur = this.viewScrollOffset === 0 && this.cursorVisible && liveRowIdx === this.cy && c === this.cx;
          let fg = cell.inv ? (cell.bg || "var(--terminal-background)") : cell.fg;
          let bg = cell.inv ? (cell.fg || "var(--terminal-foreground)") : cell.bg;
          if (isCur) {
            bg = "var(--focusBorder, #0078d4)";
            fg = "#ffffff";
          }
          const st = `${fg ? "color:" + fg + ";" : ""}${bg ? "background:" + bg + ";" : ""}${cell.bold ? "font-weight:700;" : ""}${cell.ul ? "text-decoration:underline;" : ""}`;
          if (st !== curStyle) {
            if (spanOpen) lineHtml += "</span>";
            if (st) { lineHtml += `<span style="${st}">`; spanOpen = true; }
            else spanOpen = false;
            curStyle = st;
          }
          const ch = cell.ch;
          lineHtml += ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch;
        }
        if (spanOpen) lineHtml += "</span>";
        html += `<div style="height:18px;line-height:18px;white-space:pre">${lineHtml}</div>`;
      }
      return html;
    }
  }

  function ensureSession(id) {
    if (!sessions.has(id)) sessions.set(id, new TermSession(id, 110, 22));
    return sessions.get(id);
  }

  function paintPane(id) {
    const m = mounts.get(id);
    if (!m || !m.container) return;
    const screen = m.container.querySelector(".lct-screen");
    if (!screen) return;
    const sess = ensureSession(id);
    screen.innerHTML = sess.renderToHtml();
  }

  function paintAll() {
    for (const id of mounts.keys()) paintPane(id);
  }

  function fitPane(id) {
    const m = mounts.get(id);
    if (!m || !m.container) return;
    const rect = m.container.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    const cols = Math.max(20, Math.floor((rect.width - 20) / 7.35));
    const rows = Math.max(4, Math.floor((rect.height - 10) / 18));
    const sess = ensureSession(id);
    if (sess.resize(cols, rows)) {
      window.lcodeRpc("term.resize", { id, cols, rows }).catch(() => {});
      paintPane(id);
    }
  }

  function fitAll() {
    for (const id of mounts.keys()) fitPane(id);
  }

  function sendInputTo(id, data) {
    if (!id || !data) return;
    const sess = sessions.get(id);
    if (sess) sess.viewScrollOffset = 0;
    window.lcodeRpc("term.input", { id, data }).catch(() => {});
  }

  function pruneDisconnectedMounts() {
    for (const [id, m] of Array.from(mounts.entries())) {
      if (!m.container || !document.body.contains(m.container)) {
        if (m.obs) m.obs.disconnect();
        mounts.delete(id);
      }
    }
  }

  function mount(container, termId, opts = {}) {
    pruneDisconnectedMounts();
    if (!container) return;
    if (!termId) {
      container.innerHTML = `<div style="padding:14px;opacity:0.65">No active terminal. Click + to open a shell.</div>`;
      return;
    }
    const prev = mounts.get(termId);
    if (prev && prev.obs) prev.obs.disconnect();

    ensureSession(termId);
    container.innerHTML = `
      <div class="lct-wrap" tabindex="0" style="position:relative;width:100%;height:100%;padding:5px 10px;background:var(--terminal-background);color:var(--terminal-foreground);font-family:var(--vscode-mono);font-size:12px;outline:none;overflow:hidden;user-select:text;cursor:text">
        <textarea class="lct-input" style="position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea>
        <div class="lct-screen" style="width:100%;height:100%"></div>
      </div>
    `;
    const wrap = container.querySelector(".lct-wrap");
    const ta = container.querySelector(".lct-input");
    const obs = new ResizeObserver(() => fitPane(termId));
    obs.observe(container);
    mounts.set(termId, { container, obs });
    focusedTermId = termId;

    wrap.onmousedown = () => {
      focusedTermId = termId;
      setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed) ta.focus();
      }, 10);
    };

    wrap.onwheel = (e) => {
      e.preventDefault();
      const sess = ensureSession(termId);
      const delta = e.deltaY < 0 ? 3 : -3;
      sess.viewScrollOffset = Math.max(0, Math.min(sess.scrollback.length, sess.viewScrollOffset + delta));
      paintPane(termId);
    };

    ta.oninput = () => {
      const v = ta.value;
      ta.value = "";
      if (v) sendInputTo(termId, v);
    };

    ta.onpaste = (e) => {
      e.preventDefault();
      const txt = (e.clipboardData && e.clipboardData.getData("text/plain")) || "";
      if (!txt) return;
      const sess = ensureSession(termId);
      sendInputTo(termId, sess.bracketedPaste ? `\x1b[200~${txt}\x1b[201~` : txt);
    };

    ta.onkeydown = (e) => {
      const sess = ensureSession(termId);
      if (e.metaKey) return;
      if (e.ctrlKey && e.key === "`") return;

      if (e.ctrlKey && !e.altKey && e.key.length === 1) {
        const ch = e.key.toUpperCase().charCodeAt(0);
        if (ch >= 65 && ch <= 90) {
          e.preventDefault();
          sendInputTo(termId, String.fromCharCode(ch - 64));
          return;
        }
      }

      const app = sess.appCursor;
      const map = {
        Enter: "\r",
        Backspace: "\x7f",
        Tab: "\t",
        Escape: "\x1b",
        ArrowUp: app ? "\x1bOA" : "\x1b[A",
        ArrowDown: app ? "\x1bOB" : "\x1b[B",
        ArrowRight: app ? "\x1bOC" : "\x1b[C",
        ArrowLeft: app ? "\x1bOD" : "\x1b[D",
        Home: "\x1b[H",
        End: "\x1b[F",
        Delete: "\x1b[3~",
        PageUp: "\x1b[5~",
        PageDown: "\x1b[6~"
      };
      if (map[e.key]) {
        e.preventDefault();
        sendInputTo(termId, map[e.key]);
      }
    };

    fitPane(termId);
    paintPane(termId);
    if (opts.autoFocus !== false) setTimeout(() => ta.focus(), 20);
  }

  window.LCodeTerminal = {
    attachSession(id) { ensureSession(id); },
    mount,
    fit: fitAll,
    onData(id, b64) {
      const sess = ensureSession(id);
      sess.feedBase64(b64);
      if (mounts.has(id)) paintPane(id);
    },
    clear(id) {
      const target = id || focusedTermId;
      const sess = sessions.get(target);
      if (sess) {
        sess.clearScreen(3);
        sendInputTo(target, "\x0c");
        if (mounts.has(target)) paintPane(target);
      }
    },
    pasteText(txt, id) {
      const target = id || focusedTermId;
      if (!target || !txt) return false;
      const sess = ensureSession(target);
      sendInputTo(target, sess.bracketedPaste ? `\x1b[200~${txt}\x1b[201~` : txt);
      return true;
    },
    sendInput(txt, id) {
      const target = id || focusedTermId;
      if (!target || !txt) return false;
      sendInputTo(target, txt);
      return true;
    },
    onThemeChanged() { paintAll(); }
  };
})();
