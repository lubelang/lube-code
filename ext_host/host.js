#!/usr/bin/env node
'use strict';
// ext_host/host.js - Universal Lazy Memory-Tuned Node.js `vscode.*` Extension Host for Lube Code (lcode)
// Supports CommonJS + ESM (`Module.registerHooks`) extensions, WebviewViewProviders, WebviewPanels,
// CustomEditorProviders, TreeDataProviders/TreeViews, StatusBarItems, Interactive QuickPick/InputBox,
// Configuration Schema Defaults, and Language Providers across all installed VS Code plugins.

const Module = require('module');
const path = require('path');
const fs = require('fs');
const os = require('os');
const url = require('url');
const readline = require('readline');
const net = require('net');

const workspaceRoot = process.argv[2] || process.cwd();
const serverPort = Number(process.argv[3] || 0);
let settingsStore = {
  'lube.path': '/Volumes/1tb_External/dev/lube/lube',
  'lube.diagnostics.onType': true,
  'telemetry.telemetryLevel': 'all',
  'antigravity.enableInlineDiff': false
};
// Load real VS Code user settings.json (JSONC-safe) so installed extensions inherit user preferences
try {
  const vsUserSettings = path.join(os.homedir(), 'Library/Application Support/Code/User/settings.json');
  if (fs.existsSync(vsUserSettings)) {
    const raw = fs.readFileSync(vsUserSettings, 'utf8')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/,(\s*[}\]])/g, '$1');
    Object.assign(settingsStore, JSON.parse(raw));
  }
} catch (_) {}
// Lube Code renders diffs via side-by-side diff tabs rather than inline editor decorations
settingsStore['antigravity.enableInlineDiff'] = false;
const schemaDefaults = {};
let ipcSock = null;

function emitToLube(obj) {
  try {
    const line = JSON.stringify(obj) + '\n';
    if (ipcSock && !ipcSock.destroyed) ipcSock.write(line);
    else process.stdout.write(line);
  } catch (_) {}
}

class Disposable {
  constructor(fn) { this._fn = fn; }
  static from(...items) {
    return new Disposable(() => items.forEach(d => d && d.dispose && d.dispose()));
  }
  dispose() { if (this._fn) { const f = this._fn; this._fn = null; try { f(); } catch (_) {} } }
}

class EventEmitter {
  constructor() { this._listeners = new Set(); }
  get event() {
    return (listener, thisArgs, disposables) => {
      if (typeof listener !== 'function') return new Disposable();
      const bound = thisArgs ? listener.bind(thisArgs) : listener;
      this._listeners.add(bound);
      const disp = new Disposable(() => this._listeners.delete(bound));
      if (Array.isArray(disposables)) disposables.push(disp);
      return disp;
    };
  }
  fire(data) {
    for (const fn of [...this._listeners]) {
      try { fn(data); } catch (_) {}
    }
  }
  dispose() { this._listeners.clear(); }
}

class CancellationError extends Error {
  constructor(msg = 'Canceled') {
    super(msg);
    this.name = 'Canceled';
  }
}

class FileSystemError extends Error {
  constructor(msg = 'FileSystemError', code = 'Unknown') {
    super(typeof msg === 'string' ? msg : String(msg));
    this.name = 'EntryError';
    this.code = code;
  }
  static FileNotFound(u) { return new FileSystemError(u ? String(u) : 'FileNotFound', 'FileNotFound'); }
  static FileExists(u) { return new FileSystemError(u ? String(u) : 'FileExists', 'FileExists'); }
  static FileNotADirectory(u) { return new FileSystemError(u ? String(u) : 'FileNotADirectory', 'FileNotADirectory'); }
  static FileIsADirectory(u) { return new FileSystemError(u ? String(u) : 'FileIsADirectory', 'FileIsADirectory'); }
  static NoPermissions(u) { return new FileSystemError(u ? String(u) : 'NoPermissions', 'NoPermissions'); }
  static Unavailable(u) { return new FileSystemError(u ? String(u) : 'Unavailable', 'Unavailable'); }
}

function safeDecodeURIComponent(s) {
  try { return decodeURIComponent(s); } catch (_) { return s; }
}

class Uri {
  constructor(scheme, authority, fsPathOrPath, query, fragment) {
    this.scheme = scheme || 'file';
    this.authority = authority || '';
    const norm = String(fsPathOrPath || '').replace(/\\/g, '/');
    this.path = norm;
    this.fsPath = norm;
    this.query = query || '';
    this.fragment = fragment || '';
  }
  static file(p) { return new Uri('file', '', path.resolve(String(p || ''))); }
  static parse(s) {
    const str = String(s || '');
    try {
      const u = new URL(str);
      const scheme = u.protocol.replace(/:$/, '');
      const pathname = safeDecodeURIComponent(u.pathname);
      return new Uri(scheme, u.host, pathname, u.search.replace(/^\?/, ''), u.hash.replace(/^#/, ''));
    } catch (_) {
      if (str.startsWith('file://')) return new Uri('file', '', safeDecodeURIComponent(str.slice(7)));
      return new Uri('file', '', str);
    }
  }
  static joinPath(base, ...segs) {
    const clean = segs.map(x => String(x || ''));
    if (!base) return Uri.file(path.join(...clean));
    if (base.scheme === 'file') return Uri.file(path.join(base.fsPath, ...clean));
    return new Uri(base.scheme, base.authority, path.posix.join(base.path || '/', ...clean), base.query, base.fragment);
  }
  static from(comp) {
    return new Uri(comp.scheme || 'file', comp.authority || '', comp.path || comp.fsPath || '', comp.query || '', comp.fragment || '');
  }
  with(change = {}) {
    return new Uri(
      change.scheme !== undefined ? change.scheme : this.scheme,
      change.authority !== undefined ? change.authority : this.authority,
      change.path !== undefined ? change.path : this.path,
      change.query !== undefined ? change.query : this.query,
      change.fragment !== undefined ? change.fragment : this.fragment
    );
  }
  toString() {
    const q = this.query ? `?${this.query}` : '';
    const f = this.fragment ? `#${this.fragment}` : '';
    if (this.scheme === 'http' || this.scheme === 'https' || this.authority) {
      return `${this.scheme}://${this.authority}${this.path}${q}${f}`;
    }
    return `${this.scheme}://${this.path}${q}${f}`;
  }
  toJSON() {
    return { $mid: 1, scheme: this.scheme, authority: this.authority, path: this.path, fsPath: this.fsPath, query: this.query, fragment: this.fragment, external: this.toString() };
  }
}

class Position {
  constructor(line, character) {
    this.line = Math.max(0, Number(line) || 0);
    this.character = Math.max(0, Number(character) || 0);
  }
  isEqual(o) { return !!(o && this.line === o.line && this.character === o.character); }
  isBefore(o) { return !!(o && (this.line < o.line || (this.line === o.line && this.character < o.character))); }
  isBeforeOrEqual(o) { return this.isBefore(o) || this.isEqual(o); }
  isAfter(o) { return !!(o && o.isBefore(this)); }
  isAfterOrEqual(o) { return this.isAfter(o) || this.isEqual(o); }
  compareTo(o) { return this.isBefore(o) ? -1 : this.isAfter(o) ? 1 : 0; }
  translate(dl = 0, dc = 0) {
    if (typeof dl === 'object' && dl !== null) return new Position(this.line + (dl.lineDelta || 0), this.character + (dl.characterDelta || 0));
    return new Position(this.line + dl, this.character + dc);
  }
  with(line, character) {
    if (typeof line === 'object' && line !== null) return new Position(line.line != null ? line.line : this.line, line.character != null ? line.character : this.character);
    return new Position(line != null ? line : this.line, character != null ? character : this.character);
  }
}

class Range {
  constructor(a, b, c, d) {
    let s, e;
    if (typeof a === 'number') {
      s = new Position(a, b);
      e = new Position(c, d);
    } else {
      s = a || new Position(0, 0);
      e = b || s;
    }
    if (s.isAfter(e)) {
      this.start = e;
      this.end = s;
    } else {
      this.start = s;
      this.end = e;
    }
  }
  get isEmpty() { return this.start.isEqual(this.end); }
  get isSingleLine() { return this.start.line === this.end.line; }
  contains(posOrRange) {
    if (posOrRange instanceof Range) return this.contains(posOrRange.start) && this.contains(posOrRange.end);
    return !posOrRange.isBefore(this.start) && !posOrRange.isAfter(this.end);
  }
  isEqual(other) { return !!(other && this.start.isEqual(other.start) && this.end.isEqual(other.end)); }
  intersection(other) {
    if (!other) return undefined;
    const s = this.start.isAfter(other.start) ? this.start : other.start;
    const e = this.end.isBefore(other.end) ? this.end : other.end;
    if (s.isAfter(e)) return undefined;
    return new Range(s, e);
  }
  union(other) {
    if (!other) return this;
    const s = this.start.isBefore(other.start) ? this.start : other.start;
    const e = this.end.isAfter(other.end) ? this.end : other.end;
    return new Range(s, e);
  }
  with(start, end) { return new Range(start || this.start, end || this.end); }
}

class Selection extends Range {
  constructor(a, b, c, d) {
    let anc, act;
    if (typeof a === 'number') {
      anc = new Position(a, b);
      act = new Position(c, d);
    } else {
      anc = a || new Position(0, 0);
      act = b || anc;
    }
    super(anc, act);
    this.anchor = anc;
    this.active = act;
    this.isReversed = anc.isAfter(act);
  }
}

class Location {
  constructor(uri, rangeOrPos) {
    this.uri = uri;
    this.range = rangeOrPos instanceof Range ? rangeOrPos : new Range(rangeOrPos, rangeOrPos);
  }
}

class DocumentLink { constructor(range, target) { this.range = range; this.target = target; this.tooltip = ''; } }
class MarkdownString {
  constructor(value = '', supportThemeIcons = false) {
    this.value = String(value);
    this.isTrusted = false;
    this.supportHtml = false;
    this.supportThemeIcons = supportThemeIcons;
  }
  appendText(v) { this.value += String(v); return this; }
  appendMarkdown(v) { this.value += String(v); return this; }
  appendCodeblock(code, lang = '') { this.value += `\n\`\`\`${lang}\n${code}\n\`\`\`\n`; return this; }
}
class Hover { constructor(contents, range) { this.contents = Array.isArray(contents) ? contents : [contents]; this.range = range; } }
class SnippetString {
  constructor(value = '') { this.value = String(value); }
  appendText(s) { this.value += String(s); return this; }
  appendTabstop(n = 0) { this.value += `$${n}`; return this; }
  appendPlaceholder(v, n = 1) { this.value += `\${${n}:${v}}`; return this; }
  appendVariable(name, def = '') { this.value += `\${${name}:${def}}`; return this; }
}
class CompletionItem {
  constructor(label, kind) {
    this.label = typeof label === 'object' ? label.label : String(label);
    this.kind = kind || 0;
    this.detail = '';
    this.documentation = '';
    this.insertText = '';
  }
}
class CompletionList { constructor(items = [], isIncomplete = false) { this.items = items; this.isIncomplete = isIncomplete; } }
class ParameterInformation { constructor(label, documentation) { this.label = label; this.documentation = documentation; } }
class SignatureInformation { constructor(label, documentation) { this.label = label; this.documentation = documentation; this.parameters = []; } }
class SignatureHelp { constructor() { this.signatures = []; this.activeSignature = 0; this.activeParameter = 0; } }
class DocumentSymbol {
  constructor(name, detail, kind, range, selectionRange) {
    this.name = name; this.detail = detail; this.kind = kind;
    this.range = range; this.selectionRange = selectionRange || range;
    this.children = [];
  }
}
class SymbolInformation {
  constructor(name, kind, containerNameOrRange, locationOrUri, containerName) {
    this.name = name;
    this.kind = kind;
    if (containerNameOrRange instanceof Range) {
      this.location = new Location(locationOrUri, containerNameOrRange);
      this.containerName = containerName || '';
    } else {
      this.containerName = containerNameOrRange || '';
      this.location = locationOrUri;
    }
  }
}
class CallHierarchyItem {
  constructor(kind, name, detail, uri, range, selectionRange) {
    this.kind = kind; this.name = name; this.detail = detail;
    this.uri = uri; this.range = range; this.selectionRange = selectionRange;
  }
}
class CallHierarchyIncomingCall { constructor(from, fromRanges) { this.from = from; this.fromRanges = fromRanges || []; } }
class CallHierarchyOutgoingCall { constructor(to, fromRanges) { this.to = to; this.fromRanges = fromRanges || []; } }
class TypeHierarchyItem {
  constructor(kind, name, detail, uri, range, selectionRange) {
    this.kind = kind; this.name = name; this.detail = detail;
    this.uri = uri; this.range = range; this.selectionRange = selectionRange;
  }
}
class InlayHintLabelPart { constructor(value) { this.value = value; } }
class InlayHint {
  constructor(position, label, kind) {
    this.position = position; this.label = label; this.kind = kind;
    this.paddingLeft = false; this.paddingRight = false;
  }
}
class SemanticTokensLegend {
  constructor(tokenTypes = [], tokenModifiers = []) {
    this.tokenTypes = tokenTypes;
    this.tokenModifiers = tokenModifiers;
  }
}
class SemanticTokens { constructor(data, resultId) { this.data = data || new Uint32Array(0); this.resultId = resultId; } }
class SemanticTokensEdit { constructor(start, deleteCount, data) { this.start = start; this.deleteCount = deleteCount; this.data = data; } }
class SemanticTokensEdits { constructor(edits = [], resultId) { this.edits = edits; this.resultId = resultId; } }
class SemanticTokensBuilder {
  constructor(legend) { this._legend = legend; this._data = []; }
  push() {}
  build(resultId) { return new SemanticTokens(new Uint32Array(this._data), resultId); }
}
class FoldingRange { constructor(start, end, kind) { this.start = start; this.end = end; this.kind = kind; } }
class SelectionRange { constructor(range, parent) { this.range = range; this.parent = parent; } }
class DocumentHighlight { constructor(range, kind = 0) { this.range = range; this.kind = kind; } }
class Color { constructor(red, green, blue, alpha) { this.red = red; this.green = green; this.blue = blue; this.alpha = alpha; } }
class ColorInformation { constructor(range, color) { this.range = range; this.color = color; } }
class ColorPresentation { constructor(label) { this.label = label; } }
class EvaluatableExpression { constructor(range, expression) { this.range = range; this.expression = expression; } }
class InlineValueText { constructor(range, text) { this.range = range; this.text = text; } }
class InlineValueVariableLookup { constructor(range, variableName, caseSensitiveLookup = true) { this.range = range; this.variableName = variableName; this.caseSensitiveLookup = caseSensitiveLookup; } }
class InlineValueEvaluatableExpression { constructor(range, expression) { this.range = range; this.expression = expression; } }
class InlineCompletionItem { constructor(insertText, range, command) { this.insertText = insertText; this.range = range; this.command = command; } }
class InlineCompletionList { constructor(items = []) { this.items = items; } }
class LinkedEditingRanges { constructor(ranges = [], wordPattern) { this.ranges = ranges; this.wordPattern = wordPattern; } }
class DataTransferItem {
  constructor(value) { this.value = value; }
  async asString() { return typeof this.value === 'string' ? this.value : JSON.stringify(this.value || ''); }
  asFile() { return undefined; }
}
class DataTransfer {
  constructor() { this._map = new Map(); }
  get(mime) { return this._map.get(mime); }
  set(mime, item) { this._map.set(mime, item instanceof DataTransferItem ? item : new DataTransferItem(item)); }
  forEach(cb) { this._map.forEach((v, k) => cb(v, k, this)); }
  [Symbol.iterator]() { return this._map[Symbol.iterator](); }
}
class DocumentDropEdit { constructor(insertText, title, kind) { this.insertText = insertText; this.title = title; this.kind = kind; } }
class DocumentPasteEdit { constructor(insertText, title, kind) { this.insertText = insertText; this.title = title; this.kind = kind; } }

class NotebookRange {
  constructor(start, end) { this.start = start; this.end = end; }
  get isEmpty() { return this.start === this.end; }
  with(change = {}) { return new NotebookRange(change.start != null ? change.start : this.start, change.end != null ? change.end : this.end); }
}
class NotebookCellOutputItem {
  constructor(data, mime) {
    this.data = data instanceof Uint8Array ? data : Buffer.from(String(data || ''));
    this.mime = mime || 'text/plain';
  }
  static text(value, mime = 'text/plain') { return new NotebookCellOutputItem(Buffer.from(String(value)), mime); }
  static json(value, mime = 'text/x-json') { return new NotebookCellOutputItem(Buffer.from(JSON.stringify(value)), mime); }
  static stdout(value) { return new NotebookCellOutputItem(Buffer.from(String(value)), 'application/vnd.code.notebook.stdout'); }
  static stderr(value) { return new NotebookCellOutputItem(Buffer.from(String(value)), 'application/vnd.code.notebook.stderr'); }
  static error(err) {
    const obj = err instanceof Error ? { name: err.name, message: err.message, stack: err.stack || '' } : { name: 'Error', message: String(err) };
    return new NotebookCellOutputItem(Buffer.from(JSON.stringify(obj)), 'application/vnd.code.notebook.error');
  }
}
class NotebookCellOutput { constructor(items = [], metadata) { this.items = items; this.metadata = metadata; } }
class NotebookCellData {
  constructor(kind, value, languageId) {
    this.kind = kind; this.value = value; this.languageId = languageId;
    this.outputs = []; this.metadata = {};
  }
}
class NotebookData { constructor(cells = []) { this.cells = cells; this.metadata = {}; } }
class NotebookEdit {
  constructor(range, newCells) { this.range = range; this.newCells = newCells || []; }
  static replaceCells(range, newCells) { return new NotebookEdit(range, newCells); }
  static insertCells(index, newCells) { return new NotebookEdit(new NotebookRange(index, index), newCells); }
  static deleteCells(range) { return new NotebookEdit(range, []); }
  static updateCellMetadata(index, newCellMetadata) { return { index, newCellMetadata }; }
  static updateNotebookMetadata(newNotebookMetadata) { return { newNotebookMetadata }; }
}
class NotebookCellStatusBarItem { constructor(text, alignment) { this.text = text; this.alignment = alignment; } }

class TestTag { constructor(id) { this.id = id; } }
class TestRunRequest { constructor(include, exclude, profile, continuous = false) { this.include = include; this.exclude = exclude; this.profile = profile; this.continuous = continuous; } }
class TestMessage {
  constructor(message) { this.message = message; }
  static diff(message, expected, actual) { const m = new TestMessage(message); m.expectedOutput = expected; m.actualOutput = actual; return m; }
}
class DebugAdapterExecutable { constructor(command, args = [], options = {}) { this.command = command; this.args = args; this.options = options; } }
class DebugAdapterServer { constructor(port, host) { this.port = port; this.host = host; } }
class DebugAdapterNamedPipeServer { constructor(pathStr) { this.path = pathStr; } }
class DebugAdapterInlineImplementation { constructor(impl) { this.implementation = impl; } }
class Breakpoint { constructor(enabled = true, condition, hitCondition, logMessage) { this.id = 'bp_' + Math.random().toString(36).slice(2); this.enabled = enabled; this.condition = condition; this.hitCondition = hitCondition; this.logMessage = logMessage; } }
class SourceBreakpoint extends Breakpoint { constructor(location, enabled, condition, hitCondition, logMessage) { super(enabled, condition, hitCondition, logMessage); this.location = location; } }
class FunctionBreakpoint extends Breakpoint { constructor(functionName, enabled, condition, hitCondition, logMessage) { super(enabled, condition, hitCondition, logMessage); this.functionName = functionName; } }
class TelemetryTrustedValue { constructor(value) { this.value = value; } }

class Diagnostic {
  constructor(range, message, severity = 0) {
    this.range = range; this.message = message; this.severity = severity; this.source = '';
  }
}
class DiagnosticRelatedInformation { constructor(location, message) { this.location = location; this.message = message; } }
class ThemeIcon {
  constructor(id, color) { this.id = id; this.color = color; }
  static get File() { return new ThemeIcon('file'); }
  static get Folder() { return new ThemeIcon('folder'); }
}
class ThemeColor { constructor(id) { this.id = id; } }
class TreeItem {
  constructor(labelOrUri, collapsibleState = 0) {
    if (labelOrUri instanceof Uri) {
      this.resourceUri = labelOrUri;
      this.label = path.basename(labelOrUri.fsPath);
    } else {
      this.label = labelOrUri;
    }
    this.collapsibleState = collapsibleState;
  }
}
class CodeAction { constructor(title, kind) { this.title = title; this.kind = kind; } }
class CodeActionKind {
  constructor(value) { this.value = value || ''; }
  append(parts) { return new CodeActionKind(this.value ? `${this.value}.${parts}` : parts); }
  intersects() { return true; }
  contains(other) { return !!(other && String(other.value || '').startsWith(this.value)); }
}
CodeActionKind.Empty = new CodeActionKind('');
CodeActionKind.QuickFix = new CodeActionKind('quickfix');
CodeActionKind.Refactor = new CodeActionKind('refactor');
CodeActionKind.RefactorExtract = new CodeActionKind('refactor.extract');
CodeActionKind.RefactorInline = new CodeActionKind('refactor.inline');
CodeActionKind.RefactorMove = new CodeActionKind('refactor.move');
CodeActionKind.RefactorRewrite = new CodeActionKind('refactor.rewrite');
CodeActionKind.Source = new CodeActionKind('source');
CodeActionKind.SourceOrganizeImports = new CodeActionKind('source.organizeImports');
CodeActionKind.SourceFixAll = new CodeActionKind('source.fixAll');
CodeActionKind.Notebook = new CodeActionKind('notebook');

class CodeLens { constructor(range, command) { this.range = range; this.command = command; } }
class TextEdit {
  constructor(range, newText) { this.range = range; this.newText = String(newText || ''); }
  static replace(range, newText) { return new TextEdit(range, newText); }
  static insert(pos, newText) { return new TextEdit(new Range(pos, pos), newText); }
  static delete(range) { return new TextEdit(range, ''); }
  static setEndOfLine(eol) { const e = new TextEdit(new Range(0, 0, 0, 0), ''); e.newEol = eol; return e; }
}
class RelativePattern {
  constructor(base, pattern) {
    this.baseUri = base instanceof Uri ? base : (base && base.uri instanceof Uri ? base.uri : Uri.file(String((base && base.fsPath) || base || workspaceRoot)));
    this.base = this.baseUri.fsPath;
    this.pattern = String(pattern || '');
  }
}
class TabInputText { constructor(uri) { this.uri = uri; } }
class TabInputTextDiff { constructor(original, modified) { this.original = original; this.modified = modified; } }
class TabInputCustom { constructor(uri, viewType) { this.uri = uri; this.viewType = viewType; } }
class TabInputWebview { constructor(viewType) { this.viewType = viewType; } }
class TabInputNotebook { constructor(uri, notebookType) { this.uri = uri; this.notebookType = notebookType; } }
class TabInputNotebookDiff { constructor(original, modified, notebookType) { this.original = original; this.modified = modified; this.notebookType = notebookType; } }
class TabInputTerminal { constructor() {} }
class WorkspaceEdit {
  constructor() { this._edits = []; }
  replace(uri, range, newText) { this._edits.push({ uri, range, newText }); }
  insert(uri, pos, newText) { this._edits.push({ uri, pos, newText }); }
  delete(uri, range) { this._edits.push({ uri, range, newText: '' }); }
  set(uri, edits) { this._edits.push({ uri, edits }); }
  get() { return []; }
  has() { return false; }
  createFile() {}
  deleteFile() {}
  renameFile() {}
  get size() { return this._edits.length; }
  entries() { return []; }
}
class Task {
  constructor(definition, scope, name, source, execution, problemMatchers) {
    this.definition = definition; this.scope = scope; this.name = name;
    this.source = source; this.execution = execution; this.problemMatchers = problemMatchers;
  }
}
class ShellExecution { constructor(cmd, args, opts) { this.command = cmd; this.args = args; this.options = opts; } }
class ProcessExecution { constructor(proc, args, opts) { this.process = proc; this.args = args; this.options = opts; } }
class CustomExecution { constructor(cb) { this.callback = cb; } }

class ChatResponseMarkdownPart { constructor(value) { this.value = value instanceof MarkdownString ? value : new MarkdownString(String(value || '')); } }
class ChatResponseFileTreePart { constructor(value, baseUri) { this.value = value; this.baseUri = baseUri; } }
class ChatResponseAnchorPart { constructor(value, title) { this.value = value; this.title = title; } }
class ChatResponseCommandButtonPart { constructor(value) { this.value = value; } }
class LanguageModelTextPart { constructor(value) { this.value = String(value || ''); } }
class LanguageModelToolResult { constructor(content = []) { this.content = content; } }
class LanguageModelChatMessage {
  constructor(role, content, name) { this.role = role; this.content = content; this.name = name; }
  static User(content, name) { return new LanguageModelChatMessage(1, content, name); }
  static Assistant(content, name) { return new LanguageModelChatMessage(2, content, name); }
}

class TextDocument {
  constructor(uri, languageId, text, version = 1) {
    this.uri = uri instanceof Uri ? uri : Uri.file(uri);
    this.fileName = this.uri.fsPath;
    this.languageId = languageId || 'plaintext';
    this.version = version;
    this.isDirty = false;
    this.isUntitled = false;
    this.isClosed = false;
    this.encoding = 'utf8';
    this.eol = 1;
    this._update(text || '');
  }
  _update(text) {
    this._text = String(text);
    this._lines = this._text.split(/\r?\n/);
    this.lineCount = this._lines.length;
  }
  async save() { return true; }
  getText(range) {
    if (!range) return this._text;
    const s = this.offsetAt(range.start);
    const e = this.offsetAt(range.end);
    return this._text.slice(s, e);
  }
  lineAt(lineOrPos) {
    const ln = typeof lineOrPos === 'number' ? lineOrPos : lineOrPos.line;
    const clamped = Math.max(0, Math.min(this._lines.length - 1, ln));
    const text = this._lines[clamped] || '';
    const firstNonWs = (text.match(/^\s*/) || [''])[0].length;
    return {
      lineNumber: clamped,
      text,
      range: new Range(clamped, 0, clamped, text.length),
      rangeIncludingLineBreak: new Range(clamped, 0, clamped + 1, 0),
      firstNonWhitespaceCharacterIndex: firstNonWs,
      isEmptyOrWhitespace: text.trim().length === 0
    };
  }
  offsetAt(pos) {
    let off = 0;
    for (let i = 0; i < pos.line && i < this._lines.length; i++) off += this._lines[i].length + 1;
    return off + Math.min(pos.character, (this._lines[pos.line] || '').length);
  }
  positionAt(offset) {
    let rem = Math.max(0, offset);
    for (let i = 0; i < this._lines.length; i++) {
      if (rem <= this._lines[i].length) return new Position(i, rem);
      rem -= (this._lines[i].length + 1);
    }
    return new Position(this._lines.length - 1, (this._lines[this._lines.length - 1] || '').length);
  }
  validateRange(r) { return r; }
  validatePosition(p) { return p; }
  getWordRangeAtPosition(pos, regex = /[A-Za-z_][A-Za-z0-9_]*/) {
    const line = (this._lines[pos.line] || '');
    const flags = regex.flags.includes('g') ? regex.flags : regex.flags + 'g';
    const re = new RegExp(regex.source, flags);
    let m;
    while ((m = re.exec(line)) !== null) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      if (pos.character >= m.index && pos.character <= m.index + m[0].length) {
        return new Range(pos.line, m.index, pos.line, m.index + m[0].length);
      }
    }
    return undefined;
  }
}

function withAutoEvents(obj) {
  return new Proxy(obj, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (typeof prop !== 'string') return undefined;
      if (prop.startsWith('onDid') || prop.startsWith('onWill')) {
        const em = new EventEmitter();
        t[prop] = em.event;
        return t[prop];
      }
      if (prop.startsWith('register')) {
        return () => new Disposable();
      }
      return undefined;
    }
  });
}

// Registries
const commandMap = new Map();
const contextKeys = {};
const hoverProviders = [];
const completionProviders = [];
const signatureProviders = [];
const definitionProviders = [];
const symbolProviders = [];
const linkProviders = [];
const codeActionProviders = [];
const diagnosticCollections = new Map(); // name -> Map<fsPath, Diagnostic[]>
const externalDiagnostics = new Map();   // fsPath -> Diagnostic[]
const cachedCodeActions = new Map();     // actionId -> { action, doc }
const documents = new Map();
const webviewProviders = new Map();      // viewId -> { provider, options }
const customEditorProviders = new Map(); // viewType -> { provider, options }
const activeWebviews = new Map();        // viewIdOrPanelId -> { view, msgEmitter, disposeEmitter, visEmitter, gen, rawHtml }
const treeProviders = new Map();         // viewId -> { provider, nodesById: Map, seq: 0 }
const statusBarItems = new Map();        // itemId -> state
const pendingUiRequests = new Map();     // reqId -> { resolve }
const cachedCmdArgs = new Map();         // argToken -> raw JS args array
const textDocContentProviders = new Map(); // scheme -> provider
const fileSystemProviders = new Map();     // scheme -> { provider, options }
const tabGroupsState = [{ tabs: [], activeTab: undefined, isActive: true, viewColumn: 1 }];
let panelSeq = 0;
let statusSeq = 0;
let uiReqSeq = 0;
let cmdArgSeq = 0;
let codeActionSeq = 0;
let currentThemeMeta = { isDark: true, colors: {} };

const didOpenDoc = new EventEmitter();
const didChangeDoc = new EventEmitter();
const didSaveDoc = new EventEmitter();
const didCloseDoc = new EventEmitter();
const didChangeCfg = new EventEmitter();
const didGrantTrust = new EventEmitter();
const didCloseTerm = new EventEmitter();
const didEndTask = new EventEmitter();
const didChangeColorTheme = new EventEmitter();
const didChangeActiveEditor = new EventEmitter();
const didChangeVisibleEditors = new EventEmitter();
const didChangeEditorSelection = new EventEmitter();
const didChangeDiagnostics = new EventEmitter();
const didChangeTabs = new EventEmitter();
const didChangeTabGroups = new EventEmitter();

// Pre-populate installed extensions & configuration schema defaults
const allExtensionsById = new Map();
const extMetaById = new Map();

function materializeSchemaDefault(spec) {
  if (!spec || typeof spec !== 'object') return undefined;
  if (spec.type === 'object' && spec.properties && typeof spec.properties === 'object') {
    const base = (spec.default && typeof spec.default === 'object' && !Array.isArray(spec.default))
      ? Object.assign({}, spec.default)
      : {};
    for (const [subK, subSpec] of Object.entries(spec.properties)) {
      if (base[subK] === undefined) {
        const subDef = materializeSchemaDefault(subSpec);
        if (subDef !== undefined) base[subK] = subDef;
      }
    }
    return base;
  }
  return spec.default;
}

function harvestConfigSection(cfgNode) {
  if (!cfgNode) return;
  if (Array.isArray(cfgNode)) {
    for (const c of cfgNode) harvestConfigSection(c);
    return;
  }
  const props = cfgNode.properties;
  if (props && typeof props === 'object') {
    for (const [k, spec] of Object.entries(props)) {
      if (spec && typeof spec === 'object' && schemaDefaults[k] === undefined) {
        const mat = materializeSchemaDefault(spec);
        if (mat !== undefined) schemaDefaults[k] = mat;
      }
    }
  }
}

function preScanExtensionCatalog() {
  const home = os.homedir();
  const lcodeHome = process.env.LCODE_HOME || path.join(home, '.lcode');
  const roots = [
    '/Applications/Visual Studio Code.app/Contents/Resources/app/extensions/copilot',
    path.join(home, '.vscode/extensions'),
    path.join(home, '.antigravity/extensions'),
    '/Volumes/1tb_External/dev/lube-vscode',
    path.join(lcodeHome, 'extensions')
  ];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    let dirs = [];
    if (fs.existsSync(path.join(root, 'package.json'))) {
      dirs = [root];
    } else {
      try {
        dirs = fs.readdirSync(root).sort().filter(d => !d.startsWith('.')).map(d => path.join(root, d));
      } catch (_) {}
    }
    for (const d of dirs) {
      const pj = path.join(d, 'package.json');
      if (!fs.existsSync(pj)) continue;
      try {
        const pkg = JSON.parse(fs.readFileSync(pj, 'utf8'));
        if (!pkg || !pkg.name) continue;
        const pub = pkg.publisher || 'local';
        const id = `${pub}.${pkg.name}`;
        const low = id.toLowerCase();
        if (pkg.contributes && pkg.contributes.configuration) {
          harvestConfigSection(pkg.contributes.configuration);
        }
        const extObj = {
          id,
          extensionUri: Uri.file(d),
          extensionPath: d,
          isActive: false,
          packageJSON: pkg,
          extensionKind: 1,
          exports: undefined,
          async activate() {
            if (!pkg.main) { extObj.isActive = true; return extObj.exports; }
            const rec = await ensureActivated(id, d, pkg.main);
            return rec ? rec.ctx.extension.exports : undefined;
          }
        };
        allExtensionsById.set(low, extObj);
        extMetaById.set(low, { id, dir: d, main: pkg.main || '', pkg });
      } catch (_) {}
    }
  }
}
preScanExtensionCatalog();
if (!schemaDefaults['cmake.options'] || typeof schemaDefaults['cmake.options'] !== 'object') {
  schemaDefaults['cmake.options'] = { advanced: {}, statusBarVisibility: 'visible' };
} else if (!schemaDefaults['cmake.options'].advanced) {
  schemaDefaults['cmake.options'].advanced = {};
}

function lookupConfigValue(fullKey, defVal) {
  if (settingsStore[fullKey] !== undefined) return settingsStore[fullKey];
  if (schemaDefaults[fullKey] !== undefined) return schemaDefaults[fullKey];
  const prefix = fullKey ? fullKey + '.' : '';
  let built = null;
  for (const [k, v] of Object.entries(schemaDefaults)) {
    if (k.startsWith(prefix)) {
      if (!built) built = {};
      const rest = k.slice(prefix.length).split('.');
      let cur = built;
      for (let i = 0; i < rest.length - 1; i++) {
        if (typeof cur[rest[i]] !== 'object' || cur[rest[i]] === null) cur[rest[i]] = {};
        cur = cur[rest[i]];
      }
      cur[rest[rest.length - 1]] = v;
    }
  }
  for (const [k, v] of Object.entries(settingsStore)) {
    if (k.startsWith(prefix)) {
      if (!built) built = {};
      const rest = k.slice(prefix.length).split('.');
      let cur = built;
      for (let i = 0; i < rest.length - 1; i++) {
        if (typeof cur[rest[i]] !== 'object' || cur[rest[i]] === null) cur[rest[i]] = {};
        cur = cur[rest[i]];
      }
      cur[rest[rest.length - 1]] = v;
    }
  }
  if (built !== null) return built;
  return defVal;
}

function matchesSelector(sel, doc) {
  if (!sel) return true;
  if (typeof sel === 'string') return sel === doc.languageId || sel === '*';
  if (Array.isArray(sel)) return sel.some(s => matchesSelector(s, doc));
  if (sel.scheme && doc.uri && sel.scheme !== doc.uri.scheme) return false;
  if (sel.language) return sel.language === doc.languageId || sel.language === '*';
  return true;
}

const tokenDummy = { isCancellationRequested: false, onCancellationRequested: new EventEmitter().event };

function encodeBinaryForJson(val) {
  if (val === null || val === undefined) return val;
  if (typeof val === 'bigint') return { $bigint: val.toString() };
  if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
    return { __lcode_u8__: Buffer.from(val.buffer, val.byteOffset, val.byteLength).toString('base64') };
  }
  if (val instanceof ArrayBuffer) {
    return { __lcode_u8__: Buffer.from(val).toString('base64') };
  }
  if (Array.isArray(val)) return val.map(encodeBinaryForJson);
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) out[k] = encodeBinaryForJson(v);
    return out;
  }
  return val;
}

function reviveBinaryFromJson(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (typeof val.__lcode_u8__ === 'string' && Object.keys(val).length === 1) {
    const b = Buffer.from(val.__lcode_u8__, 'base64');
    return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  }
  if (Array.isArray(val)) return val.map(reviveBinaryFromJson);
  const out = {};
  for (const [k, v] of Object.entries(val)) out[k] = reviveBinaryFromJson(v);
  return out;
}

function instrumentWebviewHtml(viewId, rawHtml, isDark, themeColors) {
  const colors = Object.assign({
    'editor.background': isDark ? '#1f1f1f' : '#ffffff',
    'editor.foreground': isDark ? '#cccccc' : '#3b3b3b',
    'foreground': isDark ? '#cccccc' : '#3b3b3b',
    'descriptionForeground': isDark ? '#9d9d9d' : '#717171',
    'sideBar.background': isDark ? '#181818' : '#f8f8f8',
    'sideBar.foreground': isDark ? '#cccccc' : '#3b3b3b',
    'sideBar.border': isDark ? '#2b2b2b' : '#e5e5e5',
    'panel.border': isDark ? '#2b2b2b' : '#e5e5e5',
    'input.background': isDark ? '#313131' : '#ffffff',
    'input.foreground': isDark ? '#cccccc' : '#3b3b3b',
    'input.border': isDark ? '#3c3c3c' : '#cecece',
    'input.placeholderForeground': isDark ? '#8c8c8c' : '#767676',
    'dropdown.background': isDark ? '#313131' : '#ffffff',
    'dropdown.foreground': isDark ? '#cccccc' : '#3b3b3b',
    'dropdown.border': isDark ? '#3c3c3c' : '#cecece',
    'button.background': '#0078d4',
    'button.foreground': '#ffffff',
    'button.hoverBackground': '#026ec1',
    'button.secondaryBackground': isDark ? '#313131' : '#e5e5e5',
    'button.secondaryForeground': isDark ? '#cccccc' : '#3b3b3b',
    'focusBorder': '#0078d4',
    'progressBar.background': '#0078d4',
    'errorForeground': '#f14c4c',
    'textLink.foreground': '#4daafc',
    'textCodeBlock.background': isDark ? '#2b2b2b' : '#f2f2f2',
    'editorWidget.background': isDark ? '#202020' : '#f3f3f3',
    'widget.border': isDark ? '#313131' : '#d4d4d4'
  }, themeColors || {});

  const cssVars = Object.entries(colors)
    .map(([k, v]) => `--vscode-${k.replace(/\./g, '-')}: ${v};`)
    .join(' ');
  const themeClass = isDark ? 'vscode-dark' : 'vscode-light';

  const bridgePreamble = `
<style id="lcode-vscode-theme-vars">
:root, html, body {
  ${cssVars}
  --vscode-font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
  --vscode-font-size: 13px;
  --vscode-chat-font-size: 13px;
  --vscode-chat-font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
  --vscode-editor-font-family: Menlo, Monaco, "Courier New", monospace;
  --vscode-editor-font-size: 13px;
  -webkit-font-smoothing: auto;
}
@media (-webkit-min-device-pixel-ratio: 2), (min-resolution: 192dpi) {
  :root, html, body {
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }
}
</style>
<script>
(function() {
  const VIEW_ID = ${JSON.stringify(viewId)};
  let savedState = undefined;
  try {
    const raw = sessionStorage.getItem('__lcode_wv_state_' + VIEW_ID);
    if (raw) savedState = JSON.parse(raw);
  } catch (_) {}
  function u8ToB64(u8) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }
  function encBin(v) {
    if (v === null || v === undefined) return v;
    if (typeof v === 'bigint') return { $bigint: v.toString() };
    if (v instanceof Uint8Array) return { __lcode_u8__: u8ToB64(v) };
    if (v instanceof ArrayBuffer) return { __lcode_u8__: u8ToB64(new Uint8Array(v)) };
    if (Array.isArray(v)) return v.map(encBin);
    if (typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v)) o[k] = encBin(v[k]);
      return o;
    }
    return v;
  }
  const api = {
    postMessage(msg) {
      window.parent.postMessage({ __lcode_wv_rpc: true, viewId: VIEW_ID, payload: encBin(msg) }, '*');
    },
    getState() { return savedState; },
    setState(next) {
      savedState = next;
      try { sessionStorage.setItem('__lcode_wv_state_' + VIEW_ID, JSON.stringify(next)); } catch (_) {}
      return next;
    }
  };
  window.acquireVsCodeApi = function() { return api; };
  document.addEventListener('DOMContentLoaded', function() {
    if (document.body) {
      document.body.classList.add(${JSON.stringify(themeClass)});
      document.body.dataset.vscodeThemeKind = ${JSON.stringify(themeClass)};
    }
  });
})();
</script>`;

  let html = String(rawHtml || '').replace(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, '');

  if (/<body\b([^>]*)>/i.test(html)) {
    html = html.replace(/<body\b([^>]*)>/i, (m, attrs) => {
      if (/\bclass=["']/i.test(attrs)) {
        return `<body${attrs.replace(/\bclass=(["'])/i, `class=$1${themeClass} `)}>`;
      }
      return `<body class="${themeClass}" data-vscode-theme-kind="${themeClass}"${attrs}>`;
    });
  }

  if (/<head\b[^>]*>/i.test(html)) {
    html = html.replace(/<head\b[^>]*>/i, (m) => m + bridgePreamble);
  } else {
    html = bridgePreamble + html;
  }
  return html;
}

function registerTreeProviderInternal(viewId, provider) {
  if (!viewId || !provider) return new Disposable();
  const entry = {
    provider,
    nodesById: new Map(),
    seq: 0
  };
  treeProviders.set(viewId, entry);
  if (typeof provider.onDidChangeTreeData === 'function') {
    provider.onDidChangeTreeData(() => {
      emitToLube({ event: 'tree_refresh', viewId });
    });
  }
  emitToLube({ event: 'tree_provider_registered', viewId });
  return new Disposable(() => treeProviders.delete(viewId));
}

function createWebviewObject(viewOrPanelId, record) {
  return {
    options: { enableScripts: true },
    cspSource: `http://127.0.0.1:${serverPort}`,
    asWebviewUri(uri) {
      const fsP = uri instanceof Uri ? uri.fsPath : (uri && uri.fsPath ? uri.fsPath : String(uri));
      return Uri.parse(`http://127.0.0.1:${serverPort}/api/ext-webview-file?path=${encodeURIComponent(fsP)}`);
    },
    onDidReceiveMessage: record.msgEmitter.event,
    async postMessage(payload) {
      emitToLube({ event: 'webview_post_message', viewId: viewOrPanelId, payload: encodeBinaryForJson(payload) });
      return true;
    },
    get html() { return record.rawHtml; },
    set html(val) {
      record.rawHtml = String(val || '');
      record.gen += 1;
      const instrumented = instrumentWebviewHtml(viewOrPanelId, record.rawHtml, currentThemeMeta.isDark, currentThemeMeta.colors);
      emitToLube({ event: 'webview_html', viewId: viewOrPanelId, gen: record.gen, html: instrumented });
    }
  };
}

function requestInteractiveUi(kind, payload, fallbackValue) {
  if (!ipcSock || ipcSock.destroyed) return Promise.resolve(fallbackValue);
  const reqId = 'ui_' + (++uiReqSeq);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (pendingUiRequests.has(reqId)) {
        pendingUiRequests.delete(reqId);
        resolve(fallbackValue);
      }
    }, 60000);
    pendingUiRequests.set(reqId, {
      resolve: (val) => { clearTimeout(timer); resolve(val); }
    });
    emitToLube(Object.assign({ event: 'ui_request', reqId, kind }, payload));
  });
}

const vscodeApi = {
  version: '1.96.0',
  CancellationError, FileSystemError,
  Uri, Position, Range, Selection, Location, DocumentLink,
  MarkdownString, Hover, SnippetString,
  CompletionItem, CompletionList,
  CompletionItemKind: { Text: 0, Method: 1, Function: 2, Constructor: 3, Field: 4, Variable: 5, Class: 6, Interface: 7, Module: 8, Property: 9, Unit: 10, Value: 11, Enum: 12, Keyword: 13, Snippet: 14, Color: 15, File: 16, Reference: 17, Folder: 18, EnumMember: 19, Constant: 20, Struct: 21, Event: 22, Operator: 23, TypeParameter: 24, User: 25, Issue: 26 },
  CompletionTriggerKind: { Invoke: 0, TriggerCharacter: 1, TriggerForIncompleteCompletions: 2 },
  ParameterInformation, SignatureInformation, SignatureHelp,
  SignatureHelpTriggerKind: { Invoke: 1, TriggerCharacter: 2, ContentChange: 3 },
  DocumentSymbol, SymbolInformation,
  SymbolKind: { File: 0, Module: 1, Namespace: 2, Package: 3, Class: 4, Method: 5, Property: 6, Field: 7, Constructor: 8, Enum: 9, Interface: 10, Function: 11, Variable: 12, Constant: 13, String: 14, Number: 15, Boolean: 16, Array: 17, Object: 18, Key: 19, Null: 20, EnumMember: 21, Struct: 22, Event: 23, Operator: 24, TypeParameter: 25 },
  SymbolTag: { Deprecated: 1 },
  CallHierarchyItem, CallHierarchyIncomingCall, CallHierarchyOutgoingCall,
  TypeHierarchyItem,
  InlayHint, InlayHintLabelPart, InlayHintKind: { Type: 1, Parameter: 2 },
  SemanticTokensLegend, SemanticTokens, SemanticTokensEdit, SemanticTokensEdits, SemanticTokensBuilder,
  FoldingRange, FoldingRangeKind: { Comment: 1, Imports: 2, Region: 3 },
  SelectionRange, DocumentHighlight, DocumentHighlightKind: { Text: 0, Read: 1, Write: 2 },
  Color, ColorInformation, ColorPresentation,
  EvaluatableExpression, InlineValueText, InlineValueVariableLookup, InlineValueEvaluatableExpression,
  InlineCompletionItem, InlineCompletionList, InlineCompletionTriggerKind: { Invoke: 0, Automatic: 1 },
  LinkedEditingRanges,
  LanguageStatusSeverity: { Information: 0, Warning: 1, Error: 2 },
  DataTransfer, DataTransferItem, DocumentDropEdit, DocumentPasteEdit,
  NotebookRange, NotebookCellOutputItem, NotebookCellOutput, NotebookCellData, NotebookData, NotebookEdit,
  NotebookCellKind: { Markup: 1, Code: 2 },
  NotebookCellStatusBarAlignment: { Left: 1, Right: 2 },
  NotebookCellStatusBarItem,
  NotebookControllerAffinity: { Default: 1, Preferred: 2 },
  TestTag, TestRunRequest, TestMessage,
  TestRunProfileKind: { Run: 1, Debug: 2, Coverage: 3 },
  DebugConfigurationProviderTriggerKind: { Initial: 1, Dynamic: 2 },
  DebugAdapterExecutable, DebugAdapterServer, DebugAdapterNamedPipeServer, DebugAdapterInlineImplementation,
  Breakpoint, SourceBreakpoint, FunctionBreakpoint,
  DebugConsoleMode: { Separate: 0, MergeWithParent: 1 },
  TelemetryTrustedValue,
  LogLevel: { Off: 0, Trace: 1, Debug: 2, Info: 3, Warning: 4, Error: 5 },
  Diagnostic, DiagnosticRelatedInformation,
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  DiagnosticTag: { Unnecessary: 1, Deprecated: 2 },
  DecorationRangeBehavior: { OpenOpen: 0, ClosedClosed: 1, OpenClosed: 2, ClosedOpen: 3 },
  TextEditorRevealType: { Default: 0, InCenter: 1, InCenterIfOutsideViewport: 2, AtTop: 3 },
  TextEditorCursorStyle: { Line: 1, Block: 2, Underline: 3, LineThin: 4, BlockOutline: 5, UnderlineThin: 6 },
  TextDocumentSaveReason: { Manual: 1, AfterDelay: 2, FocusOut: 3 },
  FileType: { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 },
  FileChangeType: { Changed: 1, Created: 2, Deleted: 3 },
  EndOfLine: { LF: 1, CRLF: 2 },
  UIKind: { Desktop: 1, Web: 2 },
  ExtensionMode: { Production: 1, Development: 2, Test: 3 },
  ExtensionKind: { UI: 1, Workspace: 2 },
  ViewColumn: { Active: -1, Beside: -2, One: 1, Two: 2, Three: 3, Four: 4, Five: 5, Six: 6, Seven: 7, Eight: 8, Nine: 9 },
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
  ProgressLocation: { SourceControl: 1, Window: 10, Notification: 15 },
  QuickPickItemKind: { Separator: -1, Default: 0 },
  InputBoxValidationSeverity: { Info: 1, Warning: 2, Error: 3 },
  CommentMode: { Editing: 0, Preview: 1 },
  CommentThreadCollapsibleState: { Collapsed: 0, Expanded: 1 },
  TreeItem, TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  TreeItemCheckboxState: { Unchecked: 0, Checked: 1 },
  ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
  CodeAction, CodeActionKind, CodeActionTriggerKind: { Invoke: 1, Automatic: 2 },
  CodeLens, TextEdit, RelativePattern, WorkspaceEdit,
  TabInputText, TabInputTextDiff, TabInputCustom, TabInputWebview, TabInputNotebook, TabInputNotebookDiff, TabInputTerminal,
  IndentAction: { None: 0, Indent: 1, IndentOutdent: 2, Outdent: 3 },
  ShellQuoting: { Escape: 1, Strong: 2, Weak: 3 },
  EnvironmentVariableMutatorType: { Replace: 1, Append: 2, Prepend: 3 },
  Disposable, EventEmitter,
  CancellationTokenSource: class { constructor() { this.token = tokenDummy; } cancel() {} dispose() {} },
  ThemeIcon, ThemeColor,
  Task, TaskScope: { Global: 1, Workspace: 2 }, ShellExecution, ProcessExecution, CustomExecution,
  TaskRevealKind: { Always: 1, Silent: 2, Never: 3 }, TaskPanelKind: { Shared: 1, Dedicated: 2, New: 3 },
  StatusBarAlignment: { Left: 1, Right: 2 },
  OverviewRulerLane: { Left: 1, Center: 2, Right: 4, Full: 7 },
  ChatResponseMarkdownPart, ChatResponseFileTreePart, ChatResponseAnchorPart, ChatResponseCommandButtonPart,
  LanguageModelTextPart, LanguageModelToolResult, LanguageModelChatMessage,
  LanguageModelChatMessageRole: { User: 1, Assistant: 2 },

  l10n: {
    t(message, ...args) {
      let s = typeof message === 'object' && message !== null ? String(message.message || '') : String(message || '');
      if (args.length === 1 && typeof args[0] === 'object' && !Array.isArray(args[0])) {
        for (const [k, v] of Object.entries(args[0])) s = s.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      } else {
        args.forEach((v, idx) => { s = s.replace(new RegExp(`\\{${idx}\\}`, 'g'), String(v)); });
      }
      return s;
    },
    bundle: undefined,
    uri: undefined
  },

  commands: withAutoEvents({
    registerCommand(id, handler, thisArg) {
      const fn = thisArg ? handler.bind(thisArg) : handler;
      commandMap.set(id, fn);
      return new Disposable(() => commandMap.delete(id));
    },
    registerTextEditorCommand(id, handler, thisArg) {
      const fn = thisArg ? handler.bind(thisArg) : handler;
      commandMap.set(id, (...args) => fn(vscodeApi.window.activeTextEditor, { insert() {}, replace() {}, delete() {} }, ...args));
      return new Disposable(() => commandMap.delete(id));
    },
    async executeCommand(id, ...args) {
      if (id === 'setContext') {
        const k = String(args[0] || '');
        const v = args[1];
        contextKeys[k] = v;
        emitToLube({ event: 'context_key', key: k, value: v });
        return undefined;
      }
      if (id === 'vscode.diff') {
        const leftUri = resolveUriArg(args[0]);
        const rightUri = resolveUriArg(args[1]);
        const hasTitle = typeof args[2] === 'string';
        const title = hasTitle ? args[2] : '';
        const showArg = hasTitle ? args[3] : args[2];
        await openDiffImpl(leftUri, rightUri, title, showArg);
        return undefined;
      }
      if (id === 'vscode.changes') {
        const entries = Array.isArray(args[1]) ? args[1] : [];
        const baseTitle = typeof args[0] === 'string' ? args[0] : '';
        for (const item of entries.slice(0, 10)) {
          if (Array.isArray(item) && item.length >= 3) {
            const resUri = resolveUriArg(item[0]);
            const leftUri = resolveUriArg(item[1]);
            const rightUri = resolveUriArg(item[2]);
            const label = baseTitle ? `${path.basename(filePathFromUri(resUri))} (${baseTitle})` : '';
            await openDiffImpl(leftUri, rightUri, label, { preview: entries.length === 1 });
          }
        }
        return undefined;
      }
      if (id === 'vscode.open' || id === 'vscode.openWith') {
        const target = args[0];
        const rawStr = target instanceof Uri ? target.toString() : (typeof target === 'string' ? target : '');
        if (rawStr.startsWith('http://') || rawStr.startsWith('https://')) {
          emitToLube({ event: 'open_external', url: rawStr });
          return undefined;
        }
        const u = resolveUriArg(target);
        if (u.scheme === 'http' || u.scheme === 'https') {
          emitToLube({ event: 'open_external', url: u.toString() });
          return undefined;
        }
        if (u.scheme === 'file' || !u.scheme) {
          if (id === 'vscode.openWith' && typeof args[1] === 'string' && args[1] !== 'default' && customEditorProviders.has(args[1])) {
            await openCustomEditorPanel({ viewType: args[1], filePath: u.fsPath });
            return undefined;
          }
          const showOpts = id === 'vscode.openWith' ? args[2] : args[1];
          await showTextDocumentImpl(u, showOpts, undefined, false);
          return undefined;
        }
      }
      if (commandMap.has(id)) return await commandMap.get(id)(...args);
      emitToLube({ event: 'command', command: id, args: args.map(a => (a instanceof Uri ? a.fsPath : a)) });
      return undefined;
    },
    async getCommands() { return [...commandMap.keys()]; }
  }),

  languages: withAutoEvents({
    onDidChangeDiagnostics: didChangeDiagnostics.event,
    createDiagnosticCollection(name) {
      const store = new Map();
      const colKey = name || ('diag_' + diagnosticCollections.size);
      diagnosticCollections.set(colKey, store);
      const notifyUri = (fsPath) => {
        try { didChangeDiagnostics.fire({ uris: [Uri.file(fsPath)] }); } catch (_) {}
      };
      return {
        name,
        set(uri, diags) {
          if (Array.isArray(uri)) { for (const [u, d] of uri) this.set(u, d); return; }
          if (!uri || !uri.fsPath) return;
          const key = uri.fsPath;
          const list = Array.isArray(diags) ? diags : [];
          if (list.length > 0) store.set(key, list);
          else store.delete(key);
          notifyUri(key);
          emitToLube({
            event: 'diagnostics',
            source: name,
            file: key,
            items: list.map(d => ({
              line: (d.range ? d.range.start.line : 0) + 1,
              col: (d.range ? d.range.start.character : 0) + 1,
              severity: d.severity === 1 ? 'warning' : 'error',
              message: typeof d.message === 'string' ? d.message : String(d.message || ''),
              source: d.source || name
            }))
          });
        },
        delete(uri) {
          if (uri && uri.fsPath) {
            store.delete(uri.fsPath);
            notifyUri(uri.fsPath);
            emitToLube({ event: 'diagnostics', source: name, file: uri.fsPath, items: [] });
          }
        },
        clear() {
          const paths = [...store.keys()];
          for (const k of paths) emitToLube({ event: 'diagnostics', source: name, file: k, items: [] });
          store.clear();
          if (paths.length) didChangeDiagnostics.fire({ uris: paths.map(p => Uri.file(p)) });
        },
        forEach(cb, thisArg) { store.forEach((v, k) => cb.call(thisArg, Uri.file(k), v, this)); },
        get(uri) { return uri ? (store.get(uri.fsPath) || []) : []; },
        has(uri) { return uri ? store.has(uri.fsPath) : false; },
        dispose() { this.clear(); diagnosticCollections.delete(colKey); }
      };
    },
    createLanguageStatusItem(id, selector) {
      return { id, selector, name: id, text: '', detail: '', severity: 0, busy: false, command: undefined, dispose() {} };
    },
    async getLanguages() {
      return ['lube', 'javascript', 'typescript', 'python', 'c', 'cpp', 'rust', 'go', 'java', 'json', 'markdown', 'html', 'css', 'shellscript', 'yaml', 'toml', 'lua', 'zig', 'swift'];
    },
    getDiagnostics(uri) {
      const collectFor = (fsPath) => {
        const out = [];
        if (externalDiagnostics.has(fsPath)) out.push(...externalDiagnostics.get(fsPath));
        for (const col of diagnosticCollections.values()) {
          if (col.has(fsPath)) out.push(...col.get(fsPath));
        }
        return out;
      };
      if (uri) return collectFor(resolveUriArg(uri).fsPath);
      const allPaths = new Set(externalDiagnostics.keys());
      for (const col of diagnosticCollections.values()) {
        for (const fp of col.keys()) allPaths.add(fp);
      }
      return [...allPaths].map(fp => [Uri.file(fp), collectFor(fp)]);
    },
    setTextDocumentLanguage(doc) { return Promise.resolve(doc); },
    setLanguageConfiguration() { return new Disposable(); },
    registerHoverProvider(sel, provider) { hoverProviders.push({ sel, provider }); return new Disposable(); },
    registerCompletionItemProvider(sel, provider, ...triggers) { completionProviders.push({ sel, provider, triggers }); return new Disposable(); },
    registerSignatureHelpProvider(sel, provider, ...triggers) { signatureProviders.push({ sel, provider, triggers }); return new Disposable(); },
    registerDefinitionProvider(sel, provider) { definitionProviders.push({ sel, provider }); return new Disposable(); },
    registerDocumentSymbolProvider(sel, provider) { symbolProviders.push({ sel, provider }); return new Disposable(); },
    registerDocumentLinkProvider(sel, provider) { linkProviders.push({ sel, provider }); return new Disposable(); },
    registerCodeActionsProvider(sel, provider, metadata = {}) {
      const entry = { sel, provider, metadata };
      codeActionProviders.push(entry);
      return new Disposable(() => {
        const idx = codeActionProviders.indexOf(entry);
        if (idx >= 0) codeActionProviders.splice(idx, 1);
      });
    },
    match(sel, doc) { return matchesSelector(sel, doc) ? 10 : 0; }
  }),

  workspace: withAutoEvents({
    workspaceFolders: [{ uri: Uri.file(workspaceRoot), name: path.basename(workspaceRoot), index: 0 }],
    rootPath: workspaceRoot,
    name: path.basename(workspaceRoot),
    workspaceFile: undefined,
    isTrusted: true,
    notebookDocuments: [],
    get textDocuments() { return [...documents.values()]; },
    fs: {
      isWritableFileSystem() { return true; },
      async readFile(u) {
        try { return new Uint8Array(await fs.promises.readFile(u.fsPath)); }
        catch (_) { throw FileSystemError.FileNotFound(u); }
      },
      async writeFile(u, b) { await fs.promises.mkdir(path.dirname(u.fsPath), { recursive: true }); await fs.promises.writeFile(u.fsPath, Buffer.from(b)); },
      async stat(u) {
        try {
          const s = await fs.promises.stat(u.fsPath);
          return { type: s.isDirectory() ? 2 : 1, size: s.size, mtime: s.mtimeMs, ctime: s.ctimeMs };
        } catch (_) { throw FileSystemError.FileNotFound(u); }
      },
      async createDirectory(u) { await fs.promises.mkdir(u.fsPath, { recursive: true }); },
      async readDirectory(u) {
        try {
          const entries = await fs.promises.readdir(u.fsPath, { withFileTypes: true });
          return entries.map(e => [e.name, e.isDirectory() ? 2 : 1]);
        } catch (_) { return []; }
      },
      async delete(u, opts = {}) { await fs.promises.rm(u.fsPath, { recursive: !!opts.recursive, force: true }); },
      async rename(a, b) { await fs.promises.rename(a.fsPath, b.fsPath); },
      async copy(a, b) { await fs.promises.cp(a.fsPath, b.fsPath, { recursive: true }); }
    },
    getWorkspaceFolder() {
      return { uri: Uri.file(workspaceRoot), name: path.basename(workspaceRoot), index: 0 };
    },
    asRelativePath(pOrUri) {
      const fp = pOrUri instanceof Uri ? pOrUri.fsPath : String(pOrUri || '');
      return fp.startsWith(workspaceRoot + '/') ? fp.slice(workspaceRoot.length + 1) : fp;
    },
    async findFiles(include, _exclude, maxResults = 100) {
      const out = [];
      const pat = typeof include === 'string' ? include : (include && include.pattern ? include.pattern : '');
      const extMatch = pat.match(/\*\.([A-Za-z0-9_]+)$/);
      const exactName = !pat.includes('*') && !pat.includes('/') ? pat : (pat.startsWith('**/') && !pat.slice(3).includes('*') ? pat.slice(3) : '');
      function walk(dir, depth) {
        if (depth > 4 || out.length >= maxResults) return;
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
        for (const e of entries) {
          if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'target') continue;
          const full = path.join(dir, e.name);
          if (e.isDirectory()) walk(full, depth + 1);
          else {
            if (exactName && e.name === exactName) out.push(Uri.file(full));
            else if (extMatch && e.name.endsWith('.' + extMatch[1])) out.push(Uri.file(full));
            else if (!exactName && !extMatch) out.push(Uri.file(full));
            if (out.length >= maxResults) return;
          }
        }
      }
      walk(workspaceRoot, 0);
      return out;
    },
    getConfiguration(section) {
      const sec = typeof section === 'string' ? section : '';
      const cfgTarget = {
        get(key, defVal) {
          const full = sec ? (key ? `${sec}.${key}` : sec) : (key || '');
          return lookupConfigValue(full, defVal);
        },
        has(key) {
          const full = sec ? (key ? `${sec}.${key}` : sec) : (key || '');
          return lookupConfigValue(full, undefined) !== undefined;
        },
        inspect(key) {
          const full = sec ? (key ? `${sec}.${key}` : sec) : (key || '');
          return { key: full, defaultValue: schemaDefaults[full], globalValue: settingsStore[full] };
        },
        update(key, val) {
          const full = sec ? (key ? `${sec}.${key}` : sec) : (key || '');
          settingsStore[full] = val;
          return Promise.resolve();
        }
      };
      return new Proxy(cfgTarget, {
        get(t, prop) {
          if (prop in t) return t[prop];
          if (typeof prop === 'string') return t.get(prop);
          return undefined;
        }
      });
    },
    registerTextDocumentContentProvider(scheme, provider) {
      if (!scheme || !provider) return new Disposable();
      textDocContentProviders.set(scheme, provider);
      let changeSub = null;
      if (typeof provider.onDidChange === 'function') {
        changeSub = provider.onDidChange(async (uri) => {
          const u = resolveUriArg(uri);
          const existing = documents.get(docKeyForUri(u));
          if (existing && typeof provider.provideTextDocumentContent === 'function') {
            try {
              const next = await Promise.resolve(provider.provideTextDocumentContent(u, tokenDummy));
              if (next !== undefined && next !== null) {
                const nextStr = String(next);
                if (nextStr !== existing._text) {
                  existing._update(nextStr);
                  existing.version++;
                  didChangeDoc.fire({ document: existing, contentChanges: [{ text: nextStr }], reason: undefined });
                }
              }
            } catch (_) {}
          }
        });
      }
      return new Disposable(() => {
        if (textDocContentProviders.get(scheme) === provider) textDocContentProviders.delete(scheme);
        if (changeSub && changeSub.dispose) changeSub.dispose();
      });
    },
    registerFileSystemProvider(scheme, provider, options = {}) {
      if (!scheme || !provider) return new Disposable();
      fileSystemProviders.set(scheme, { provider, options });
      return new Disposable(() => {
        const cur = fileSystemProviders.get(scheme);
        if (cur && cur.provider === provider) fileSystemProviders.delete(scheme);
      });
    },
    async openTextDocument(uriOrPath) {
      const isObjWithContent = typeof uriOrPath === 'object' && uriOrPath && uriOrPath.content !== undefined;
      const u = isObjWithContent
        ? Uri.file(path.join(workspaceRoot, 'Untitled'))
        : resolveUriArg(uriOrPath);
      const key = docKeyForUri(u);
      if (!isObjWithContent && u.scheme === 'file' && !u.query && documents.has(key)) {
        return documents.get(key);
      }
      const txt = isObjWithContent ? String(uriOrPath.content) : await readUriText(u);
      if (!isObjWithContent && documents.has(key)) {
        const existing = documents.get(key);
        if (txt !== existing._text) {
          existing._update(txt);
          existing.version++;
        }
        return existing;
      }
      const lang = (isObjWithContent && uriOrPath.language)
        ? String(uriOrPath.language)
        : languageIdForPath(filePathFromUri(u));
      const doc = new TextDocument(u, lang, txt);
      if (isObjWithContent) doc.isUntitled = true;
      documents.set(key, doc);
      return doc;
    },
    async applyEdit(wsEdit) {
      if (!wsEdit || !Array.isArray(wsEdit._edits) || wsEdit._edits.length === 0) return true;
      const byUri = new Map();
      for (const entry of wsEdit._edits) {
        if (!entry || !entry.uri) continue;
        const u = resolveUriArg(entry.uri);
        const key = docKeyForUri(u);
        if (!byUri.has(key)) byUri.set(key, { uri: u, edits: [] });
        const bucket = byUri.get(key).edits;
        if (Array.isArray(entry.edits)) {
          for (const te of entry.edits) if (te) bucket.push(te);
        } else if (entry.range) {
          bucket.push(new TextEdit(entry.range, entry.newText || ''));
        } else if (entry.pos) {
          bucket.push(TextEdit.insert(entry.pos, entry.newText || ''));
        }
      }
      for (const { uri, edits } of byUri.values()) {
        if (edits.length === 0) continue;
        const doc = await vscodeApi.workspace.openTextDocument(uri);
        const ops = edits.map(te => ({
          start: doc.offsetAt(te.range ? te.range.start : new Position(0, 0)),
          end: doc.offsetAt(te.range ? te.range.end : new Position(0, 0)),
          text: String(te.newText || '')
        })).sort((a, b) => (b.start - a.start) || (b.end - a.end));
        let txt = doc.getText();
        for (const op of ops) {
          txt = txt.slice(0, op.start) + op.text + txt.slice(op.end);
        }
        doc._update(txt);
        doc.version++;
        if (uri.scheme === 'file' || !uri.scheme) {
          try { fs.writeFileSync(uri.fsPath, txt, 'utf8'); } catch (_) {}
          emitToLube({ event: 'file_edited', file: uri.fsPath, content: txt });
        }
        didChangeDoc.fire({ document: doc, contentChanges: [{ text: txt }], reason: undefined });
      }
      return true;
    },
    async saveAll() { return true; },
    createFileSystemWatcher() {
      const e = new EventEmitter();
      return { ignoreCreateEvents: false, ignoreChangeEvents: false, ignoreDeleteEvents: false, onDidCreate: e.event, onDidChange: e.event, onDidDelete: e.event, dispose() {} };
    },
    onDidOpenTextDocument: didOpenDoc.event,
    onDidChangeTextDocument: didChangeDoc.event,
    onDidSaveTextDocument: didSaveDoc.event,
    onDidCloseTextDocument: didCloseDoc.event,
    onDidChangeConfiguration: didChangeCfg.event,
    onDidGrantWorkspaceTrust: didGrantTrust.event
  }),

  window: withAutoEvents({
    activeTextEditor: undefined,
    visibleTextEditors: [],
    activeNotebookEditor: undefined,
    visibleNotebookEditors: [],
    activeTerminal: undefined,
    terminals: [],
    state: { focused: true, active: true },
    get activeColorTheme() { return { kind: currentThemeMeta.isDark ? 2 : 1 }; },
    onDidChangeActiveColorTheme: didChangeColorTheme.event,
    onDidChangeActiveTextEditor: didChangeActiveEditor.event,
    onDidChangeVisibleTextEditors: didChangeVisibleEditors.event,
    onDidChangeTextEditorSelection: didChangeEditorSelection.event,
    async showTextDocument(docOrUri, columnOrOptions, preserveFocus) {
      return await showTextDocumentImpl(docOrUri, columnOrOptions, preserveFocus, true);
    },
    tabGroups: {
      get all() { return tabGroupsState; },
      get activeTabGroup() { return tabGroupsState.find(g => g.isActive) || tabGroupsState[0]; },
      close: async (tabOrGroup, _preserveFocus) => {
        const targets = Array.isArray(tabOrGroup)
          ? tabOrGroup
          : (tabOrGroup && Array.isArray(tabOrGroup.tabs) ? tabOrGroup.tabs : (tabOrGroup ? [tabOrGroup] : []));
        const closed = [];
        for (const g of tabGroupsState) {
          const nextTabs = [];
          for (const t of g.tabs) {
            if (targets.includes(t)) {
              closed.push(t);
              const inp = t.input;
              if (inp instanceof TabInputTextDiff) {
                emitToLube({
                  event: 'close_tab',
                  kind: 'diff',
                  leftUri: inp.original ? inp.original.toString() : '',
                  rightUri: inp.modified ? inp.modified.toString() : '',
                  file: filePathFromUri(inp.modified || inp.original),
                  label: t.label || ''
                });
              } else if (inp && inp.uri) {
                emitToLube({
                  event: 'close_tab',
                  kind: 'code',
                  file: filePathFromUri(inp.uri),
                  label: t.label || ''
                });
              }
            } else {
              nextTabs.push(t);
            }
          }
          g.tabs = nextTabs;
          if (g.activeTab && targets.includes(g.activeTab)) {
            g.activeTab = g.tabs[g.tabs.length - 1];
            if (g.activeTab) g.activeTab.isActive = true;
          }
        }
        if (closed.length > 0) didChangeTabs.fire({ opened: [], closed, changed: [] });
        return true;
      },
      onDidChangeTabs: didChangeTabs.event,
      onDidChangeTabGroups: didChangeTabGroups.event
    },
    createOutputChannel(name) {
      const logLvEm = new EventEmitter();
      return {
        name,
        logLevel: 3,
        onDidChangeLogLevel: logLvEm.event,
        append(v) { emitToLube({ event: 'output', channel: name, text: String(v) }); },
        appendLine(v) { emitToLube({ event: 'output', channel: name, text: String(v) }); },
        replace(v) { emitToLube({ event: 'output', channel: name, text: String(v) }); },
        info(v) { emitToLube({ event: 'output', channel: name, text: String(v) }); },
        warn(v) { emitToLube({ event: 'output', channel: name, text: '[WARN] ' + String(v) }); },
        error(v) { emitToLube({ event: 'output', channel: name, text: '[ERROR] ' + String(v) }); },
        debug() {},
        trace() {},
        clear() {},
        show() {},
        hide() {},
        dispose() {}
      };
    },
    createTerminal(opts = {}) {
      const term = {
        name: (typeof opts === 'string' ? opts : opts.name) || 'Ext Terminal',
        processId: Promise.resolve(process.pid),
        creationOptions: typeof opts === 'object' ? opts : { name: opts },
        exitStatus: undefined,
        state: { isInteractedWith: false },
        show() { emitToLube({ event: 'terminal_create', name: term.name, shellPath: (opts && opts.shellPath) || '', cwd: (opts && opts.cwd) || workspaceRoot }); },
        hide() {},
        sendText(text, addNewLine = true) { emitToLube({ event: 'terminal_send', name: term.name, text: text + (addNewLine ? '\r' : '') }); },
        dispose() {}
      };
      return term;
    },
    createStatusBarItem(idOrAlign, alignOrPrio, maybePrio) {
      const itemId = 'sb_' + (++statusSeq);
      let alignment = 1;
      let priority = 0;
      if (typeof idOrAlign === 'string') {
        alignment = typeof alignOrPrio === 'number' ? alignOrPrio : 1;
        priority = typeof maybePrio === 'number' ? maybePrio : 0;
      } else if (typeof idOrAlign === 'number') {
        alignment = idOrAlign;
        priority = typeof alignOrPrio === 'number' ? alignOrPrio : 0;
      }
      const st = {
        id: itemId, alignment, priority, name: '', text: '', tooltip: '',
        command: undefined, visible: false, scheduled: false
      };
      statusBarItems.set(itemId, st);
      const sync = () => {
        if (st.scheduled) return;
        st.scheduled = true;
        queueMicrotask(() => {
          st.scheduled = false;
          if (!statusBarItems.has(itemId)) return;
          let cmdStr = '';
          let argTok = '';
          if (typeof st.command === 'string') {
            cmdStr = st.command;
          } else if (st.command && typeof st.command === 'object' && st.command.command) {
            cmdStr = st.command.command;
            if (Array.isArray(st.command.arguments) && st.command.arguments.length) {
              argTok = 'arg_' + (++cmdArgSeq);
              cachedCmdArgs.set(argTok, st.command.arguments);
            }
          }
          const tip = st.tooltip instanceof MarkdownString ? st.tooltip.value : String(st.tooltip || '');
          emitToLube({
            event: 'statusbar_item',
            id: itemId,
            visible: st.visible && !!String(st.text || '').trim(),
            alignment: st.alignment === 2 ? 'right' : 'left',
            priority: st.priority,
            text: String(st.text || ''),
            tooltip: tip,
            command: cmdStr,
            argToken: argTok
          });
        });
      };
      return {
        id: itemId,
        alignment,
        priority,
        get name() { return st.name; }, set name(v) { st.name = v; },
        get text() { return st.text; }, set text(v) { st.text = v; if (st.visible) sync(); },
        get tooltip() { return st.tooltip; }, set tooltip(v) { st.tooltip = v; if (st.visible) sync(); },
        get command() { return st.command; }, set command(v) { st.command = v; if (st.visible) sync(); },
        color: undefined,
        backgroundColor: undefined,
        accessibilityInformation: undefined,
        show() { st.visible = true; sync(); },
        hide() { st.visible = false; sync(); },
        dispose() {
          st.visible = false;
          statusBarItems.delete(itemId);
          emitToLube({ event: 'statusbar_item', id: itemId, visible: false });
        }
      };
    },
    createTextEditorDecorationType() { return { key: 'dec_' + Math.random().toString(36).slice(2), dispose() {} }; },
    registerTreeDataProvider(viewId, provider) {
      return registerTreeProviderInternal(viewId, provider);
    },
    createTreeView(viewId, options = {}) {
      if (options && options.treeDataProvider) {
        registerTreeProviderInternal(viewId, options.treeDataProvider);
      }
      return {
        visible: true,
        selection: [],
        title: undefined,
        description: undefined,
        message: undefined,
        badge: undefined,
        onDidChangeVisibility: new EventEmitter().event,
        onDidChangeSelection: new EventEmitter().event,
        onDidCollapseElement: new EventEmitter().event,
        onDidExpandElement: new EventEmitter().event,
        onDidChangeCheckboxState: new EventEmitter().event,
        reveal: async () => {},
        dispose() { treeProviders.delete(viewId); }
      };
    },
    registerWebviewViewProvider(viewId, provider, options = {}) {
      webviewProviders.set(viewId, { provider, options });
      emitToLube({ event: 'webview_provider_registered', viewId });
      return new Disposable(() => webviewProviders.delete(viewId));
    },
    registerCustomEditorProvider(viewType, provider, options = {}) {
      customEditorProviders.set(viewType, { provider, options });
      return new Disposable(() => customEditorProviders.delete(viewType));
    },
    registerCustomReadonlyEditorProvider(viewType, provider, options = {}) {
      customEditorProviders.set(viewType, { provider, options });
      return new Disposable(() => customEditorProviders.delete(viewType));
    },
    createWebviewPanel(viewType, title, showOptions, options = {}) {
      const panelId = 'wvpanel:' + (++panelSeq);
      const msgEmitter = new EventEmitter();
      const disposeEmitter = new EventEmitter();
      const stateEmitter = new EventEmitter();
      const record = { view: null, msgEmitter, disposeEmitter, visEmitter: stateEmitter, gen: 0, rawHtml: '' };
      activeWebviews.set(panelId, record);

      let curTitle = String(title || viewType || 'Webview');
      emitToLube({ event: 'webview_panel_open', panelId, viewType: String(viewType || ''), title: curTitle });

      const panel = {
        viewType,
        get title() { return curTitle; },
        set title(v) {
          curTitle = String(v || '');
          emitToLube({ event: 'webview_panel_title', panelId, title: curTitle });
        },
        iconPath: undefined,
        options,
        viewColumn: 1,
        active: true,
        visible: true,
        onDidDispose: disposeEmitter.event,
        onDidChangeViewState: stateEmitter.event,
        webview: createWebviewObject(panelId, record),
        reveal() {
          emitToLube({ event: 'webview_panel_reveal', panelId, title: curTitle });
        },
        dispose() {
          activeWebviews.delete(panelId);
          disposeEmitter.fire();
          emitToLube({ event: 'webview_panel_dispose', panelId });
        }
      };
      record.view = panel;
      return panel;
    },
    createQuickPick() {
      const acceptEm = new EventEmitter();
      const hideEm = new EventEmitter();
      const changeValEm = new EventEmitter();
      const changeSelEm = new EventEmitter();
      const qp = {
        value: '', placeholder: '', title: '', items: [], selectedItems: [], activeItems: [],
        canSelectMany: false, busy: false, enabled: true, ignoreFocusOut: false, buttons: [],
        onDidChangeValue: changeValEm.event,
        onDidAccept: acceptEm.event,
        onDidChangeSelection: changeSelEm.event,
        onDidChangeActive: new EventEmitter().event,
        onDidTriggerButton: new EventEmitter().event,
        onDidTriggerItemButton: new EventEmitter().event,
        onDidHide: hideEm.event,
        show() {
          const valid = (qp.items || []).filter(it => !it || it.kind !== -1);
          const serialized = valid.map((it, idx) => ({
            idx,
            label: typeof it === 'string' ? it : String(it.label || ''),
            detail: typeof it === 'object' && it ? String(it.description || it.detail || '') : ''
          }));
          requestInteractiveUi('quickPick', {
            placeholder: qp.placeholder || qp.title || 'Select an option...',
            items: serialized
          }, null).then((pickedIdx) => {
            if (pickedIdx != null && valid[pickedIdx]) {
              const rawItem = valid[pickedIdx];
              qp.selectedItems = [rawItem];
              qp.activeItems = [rawItem];
              changeSelEm.fire([rawItem]);
              acceptEm.fire();
            }
            hideEm.fire();
          });
        },
        hide() { hideEm.fire(); },
        dispose() {}
      };
      return qp;
    },
    createInputBox() {
      const acceptEm = new EventEmitter();
      const hideEm = new EventEmitter();
      const changeEm = new EventEmitter();
      const ib = {
        value: '', placeholder: '', prompt: '', title: '', password: false, validationMessage: '',
        busy: false, enabled: true, ignoreFocusOut: false, buttons: [],
        onDidChangeValue: changeEm.event,
        onDidAccept: acceptEm.event,
        onDidTriggerButton: new EventEmitter().event,
        onDidHide: hideEm.event,
        show() {
          requestInteractiveUi('inputBox', {
            placeholder: ib.prompt || ib.placeholder || ib.title || 'Enter value...',
            value: ib.value || ''
          }, null).then((val) => {
            if (typeof val === 'string') {
              ib.value = val;
              changeEm.fire(val);
              acceptEm.fire();
            }
            hideEm.fire();
          });
        },
        hide() { hideEm.fire(); },
        dispose() {}
      };
      return ib;
    },
    withProgress(_opts, taskFn) {
      return Promise.resolve(taskFn({ report() {} }, tokenDummy));
    },
    async showInformationMessage(msg, ...rest) {
      const opts = (rest[0] && typeof rest[0] === 'object' && !rest[0].title) ? rest[0] : null;
      const actions = rest.filter(x => typeof x === 'string' || (x && typeof x.title === 'string'));
      const labels = actions.map(a => typeof a === 'string' ? a : a.title);
      if (labels.length === 0 && !(opts && opts.modal)) {
        emitToLube({ event: 'notify', kind: 'info', message: String(msg) });
        return undefined;
      }
      const picked = await requestInteractiveUi('message', {
        severity: 'info',
        modal: !!(opts && opts.modal),
        detail: (opts && opts.detail) ? String(opts.detail) : '',
        message: String(msg),
        actions: labels.length ? labels : ['OK']
      }, undefined);
      if (typeof picked === 'number' && actions[picked] !== undefined) return actions[picked];
      return undefined;
    },
    async showWarningMessage(msg, ...rest) {
      const opts = (rest[0] && typeof rest[0] === 'object' && !rest[0].title) ? rest[0] : null;
      const actions = rest.filter(x => typeof x === 'string' || (x && typeof x.title === 'string'));
      const labels = actions.map(a => typeof a === 'string' ? a : a.title);
      if (labels.length === 0 && !(opts && opts.modal)) {
        emitToLube({ event: 'notify', kind: 'warning', message: String(msg) });
        return undefined;
      }
      const picked = await requestInteractiveUi('message', {
        severity: 'warning',
        modal: !!(opts && opts.modal),
        detail: (opts && opts.detail) ? String(opts.detail) : '',
        message: String(msg),
        actions: labels.length ? labels : ['OK']
      }, undefined);
      if (typeof picked === 'number' && actions[picked] !== undefined) return actions[picked];
      return undefined;
    },
    async showErrorMessage(msg, ...rest) {
      const opts = (rest[0] && typeof rest[0] === 'object' && !rest[0].title) ? rest[0] : null;
      const actions = rest.filter(x => typeof x === 'string' || (x && typeof x.title === 'string'));
      const labels = actions.map(a => typeof a === 'string' ? a : a.title);
      if (labels.length === 0 && !(opts && opts.modal)) {
        emitToLube({ event: 'notify', kind: 'error', message: String(msg) });
        return undefined;
      }
      const picked = await requestInteractiveUi('message', {
        severity: 'error',
        modal: !!(opts && opts.modal),
        detail: (opts && opts.detail) ? String(opts.detail) : '',
        message: String(msg),
        actions: labels.length ? labels : ['OK']
      }, undefined);
      if (typeof picked === 'number' && actions[picked] !== undefined) return actions[picked];
      return undefined;
    },
    async showQuickPick(itemsOrPromise, options = {}) {
      const rawItems = await Promise.resolve(itemsOrPromise);
      if (!Array.isArray(rawItems) || rawItems.length === 0) return undefined;
      const valid = rawItems.filter(it => !it || it.kind !== -1);
      const serialized = valid.map((it, idx) => ({
        idx,
        label: typeof it === 'string' ? it : String(it.label || ''),
        detail: typeof it === 'object' && it ? String(it.description || it.detail || '') : ''
      }));
      const pickedIdx = await requestInteractiveUi('quickPick', {
        placeholder: (options && (options.placeHolder || options.title)) || 'Select an option...',
        items: serialized
      }, 0);
      return pickedIdx != null ? valid[pickedIdx] : undefined;
    },
    async showInputBox(options = {}) {
      return await requestInteractiveUi('inputBox', {
        placeholder: (options && (options.prompt || options.placeHolder || options.title)) || 'Enter input...',
        value: (options && options.value) || ''
      }, undefined);
    },
    async showOpenDialog() { return undefined; },
    async showSaveDialog() { return undefined; },
    setStatusBarMessage(text) {
      emitToLube({ event: 'output', channel: 'Status', text: String(text || '') });
      return new Disposable();
    },
    onDidCloseTerminal: didCloseTerm.event
  }),

  notebooks: withAutoEvents({
    createNotebookController(id, notebookType, label) {
      return {
        id, notebookType, label, supportedLanguages: [], supportsExecutionOrder: true,
        createNotebookCellExecution: () => ({ start() {}, end() {}, clearOutput: async () => {}, replaceOutput: async () => {}, appendOutput: async () => {} }),
        onDidChangeSelectedNotebooks: new EventEmitter().event,
        updateNotebookAffinity() {},
        dispose() {}
      };
    }
  }),

  comments: withAutoEvents({
    createCommentController(id, label) {
      return { id, label, commentingRangeProvider: null, options: null, createCommentThread: () => ({ dispose() {} }), dispose() {} };
    }
  }),

  authentication: withAutoEvents({
    async getSession() { return undefined; },
    async getAccounts() { return []; }
  }),

  tests: withAutoEvents({
    createTestController(id, label) {
      const items = {
        size: 0, add() {}, delete() {}, replace() {}, get() { return undefined; }, forEach() {},
        [Symbol.iterator]: function* () {}
      };
      return {
        id, label, items,
        createRunProfile: (lbl, kind, runHandler) => ({ label: lbl, kind, isDefault: true, runHandler, dispose() {} }),
        createTestItem: (tid, tlabel, uri) => ({ id: tid, label: tlabel, uri, children: items, tags: [], canResolveChildren: false }),
        createTestRun: () => ({ started() {}, passed() {}, failed() {}, skipped() {}, errored() {}, appendOutput() {}, end() {} }),
        invalidateTestResults() {},
        dispose() {}
      };
    }
  }),

  chat: withAutoEvents({
    createChatParticipant(id, handler) {
      return { id, requestHandler: handler, iconPath: undefined, followupProvider: undefined, onDidReceiveFeedback: new EventEmitter().event, dispose() {} };
    }
  }),

  lm: withAutoEvents({
    tools: [],
    async selectChatModels() { return []; },
    registerTool() { return new Disposable(); }
  }),

  scm: withAutoEvents({
    inputBox: { value: '', placeholder: '', enabled: true, visible: true },
    createSourceControl(id, label, rootUri) {
      return {
        id, label, rootUri, inputBox: { value: '', placeholder: '' }, count: 0,
        createResourceGroup: (gid, glabel) => ({ id: gid, label: glabel, resourceStates: [], dispose() {} }),
        dispose() {}
      };
    }
  }),

  extensions: withAutoEvents({
    get all() { return [...allExtensionsById.values()]; },
    getExtension(id) {
      if (!id) return undefined;
      return allExtensionsById.get(String(id).toLowerCase());
    }
  }),

  tasks: withAutoEvents({
    taskExecutions: [],
    async fetchTasks() { return []; },
    onDidEndTaskProcess: didEndTask.event,
    executeTask(task) {
      if (task && task.execution && task.execution.command) {
        emitToLube({ event: 'task_exec', command: task.execution.command, args: task.execution.args || [] });
      }
      return Promise.resolve({});
    }
  }),

  debug: withAutoEvents({
    activeDebugSession: undefined,
    activeDebugConsole: { append() {}, appendLine() {} },
    breakpoints: [],
    addBreakpoints() {},
    removeBreakpoints() {},
    async startDebugging() { return false; },
    async stopDebugging() {}
  }),

  env: withAutoEvents({
    appName: 'Visual Studio Code',
    appHost: 'desktop',
    appRoot: workspaceRoot,
    uriScheme: 'vscode',
    uiKind: 1,
    language: 'en',
    shell: process.env.SHELL || '/bin/zsh',
    machineId: 'lcode-darwin-arm64-native',
    sessionId: 'lcode-' + process.pid,
    isNewAppInstall: false,
    get isTelemetryEnabled() {
      return settingsStore['telemetry.telemetryLevel'] !== 'off';
    },
    logLevel: 3,
    createTelemetryLogger() {
      return {
        get isUsageEnabled() { return settingsStore['telemetry.telemetryLevel'] !== 'off'; },
        get isErrorsEnabled() { return settingsStore['telemetry.telemetryLevel'] !== 'off'; },
        onDidChangeEnableStates: new EventEmitter().event,
        logUsage() {},
        logError() {},
        dispose() {}
      };
    },
    clipboard: {
      readText: async () => '',
      writeText: async () => {}
    },
    openExternal: async (uri) => {
      emitToLube({ event: 'open_external', url: uri ? uri.toString() : '' });
      return true;
    },
    asExternalUri: async (u) => u
  })
};

const topVscodeProxy = new Proxy(vscodeApi, {
  get(t, prop) {
    if (prop in t) return t[prop];
    return undefined;
  }
});
globalThis.__LCODE_VSCODE_API__ = topVscodeProxy;

// 1. Intercept CommonJS `require('vscode')`
const origLoad = Module._load;
Module._load = function (request) {
  if (request === 'vscode') return topVscodeProxy;
  return origLoad.apply(this, arguments);
};

// 2. Intercept ESM `import ... from 'vscode'` (`kimi-code`, `prettier-vscode`, etc.)
if (typeof Module.registerHooks === 'function') {
  const exportedKeys = Object.keys(vscodeApi).filter(k => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k));
  const esmSource =
    'const v = globalThis.__LCODE_VSCODE_API__;\nexport default v;\n' +
    exportedKeys.map(k => `export const ${k} = v[${JSON.stringify(k)}];`).join('\n');

  Module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'vscode') {
        return { url: 'lcode-virtual:///vscode.mjs', shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(targetUrl, context, nextLoad) {
      if (targetUrl === 'lcode-virtual:///vscode.mjs') {
        return { format: 'module', source: esmSource, shortCircuit: true };
      }
      return nextLoad(targetUrl, context);
    }
  });
}

const activatedExts = new Map();
const activatingPromises = new Map();

async function loadExtensionModule(extDir, mainRel, pkgJson) {
  const candidate = path.resolve(extDir, mainRel || 'extension.js');
  let resolved = candidate;
  try {
    resolved = require.resolve(candidate);
  } catch (_) {
    if (fs.existsSync(candidate + '.js')) resolved = candidate + '.js';
    else if (fs.existsSync(candidate + '.cjs')) resolved = candidate + '.cjs';
    else if (fs.existsSync(candidate + '.mjs')) resolved = candidate + '.mjs';
  }
  if ((pkgJson && pkgJson.type === 'module') || resolved.endsWith('.mjs')) {
    return await import(url.pathToFileURL(resolved).href);
  }
  try {
    return require(resolved);
  } catch (err) {
    if (err && (err.code === 'ERR_REQUIRE_ESM' || err.code === 'ERR_REQUIRE_ASYNC_MODULE')) {
      return await import(url.pathToFileURL(resolved).href);
    }
    throw err;
  }
}

async function ensureActivated(extId, extDir, mainRel) {
  if (!extId) return null;
  const lowId = String(extId).toLowerCase();
  if (activatedExts.has(lowId)) return activatedExts.get(lowId);
  if (activatingPromises.has(lowId)) return await activatingPromises.get(lowId);

  const meta = extMetaById.get(lowId);
  const actualDir = extDir || (meta && meta.dir) || '';
  const actualMain = mainRel || (meta && meta.main) || '';
  if (!actualDir || !actualMain) return null;

  const p = (async () => {
    const pkgPath = path.join(actualDir, 'package.json');
    const pkgJson = (meta && meta.pkg) || (fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')) : { name: extId });
    const canonicalId = (meta && meta.id) || extId;

    const home = os.homedir();
    const lcodeHome = process.env.LCODE_HOME || path.join(home, '.lcode');
    const vsCodeGlobalStorage = path.join(home, 'Library/Application Support/Code/User/globalStorage', canonicalId.toLowerCase());
    const vsCodeGlobalStorageExact = path.join(home, 'Library/Application Support/Code/User/globalStorage', canonicalId);
    const lcodeGlobalStorage = path.join(lcodeHome, 'globalStorage', canonicalId);
    const storageDir = fs.existsSync(vsCodeGlobalStorageExact)
      ? vsCodeGlobalStorageExact
      : (fs.existsSync(vsCodeGlobalStorage) ? vsCodeGlobalStorage : lcodeGlobalStorage);
    fs.mkdirSync(storageDir, { recursive: true });
    const logDir = path.join(lcodeHome, 'logs', canonicalId);
    fs.mkdirSync(logDir, { recursive: true });

    const stateFile = path.join(lcodeGlobalStorage, '_lcode_state.json');
    let persistedGlobal = {};
    try { if (fs.existsSync(stateFile)) persistedGlobal = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (_) {}
    const savePersisted = () => {
      try {
        fs.mkdirSync(lcodeGlobalStorage, { recursive: true });
        fs.writeFileSync(stateFile, JSON.stringify(persistedGlobal));
      } catch (_) {}
    };

    const wsState = {};
    let extObj = allExtensionsById.get(lowId);
    if (!extObj) {
      extObj = {
        id: canonicalId,
        extensionUri: Uri.file(actualDir),
        extensionPath: actualDir,
        isActive: false,
        packageJSON: pkgJson,
        extensionKind: 1,
        exports: undefined,
        activate: async () => extObj.exports
      };
      allExtensionsById.set(lowId, extObj);
    }

    const ctx = {
      subscriptions: [],
      extensionPath: actualDir,
      extensionUri: Uri.file(actualDir),
      extensionMode: 1,
      storageUri: Uri.file(storageDir),
      storagePath: storageDir,
      globalStorageUri: Uri.file(storageDir),
      globalStoragePath: storageDir,
      logUri: Uri.file(logDir),
      logPath: logDir,
      extension: extObj,
      secrets: {
        get: async (k) => persistedGlobal['__sec_' + k],
        store: async (k, v) => { persistedGlobal['__sec_' + k] = v; savePersisted(); },
        delete: async (k) => { delete persistedGlobal['__sec_' + k]; savePersisted(); },
        onDidChange: new EventEmitter().event
      },
      workspaceState: {
        get: (k, d) => (wsState[k] !== undefined ? wsState[k] : d),
        update: async (k, v) => { wsState[k] = v; },
        keys: () => Object.keys(wsState)
      },
      globalState: {
        get: (k, d) => (persistedGlobal[k] !== undefined ? persistedGlobal[k] : d),
        update: async (k, v) => { persistedGlobal[k] = v; savePersisted(); },
        keys: () => Object.keys(persistedGlobal),
        setKeysForSync() {}
      },
      environmentVariableCollection: {
        persistent: true, description: '',
        replace() {}, append() {}, prepend() {}, get() { return undefined; },
        forEach() {}, delete() {}, clear() {}, getScoped() { return this; },
        [Symbol.iterator]: function* () {}
      },
      asAbsolutePath: (rel) => path.join(actualDir, rel)
    };

    const mod = await loadExtensionModule(actualDir, actualMain, pkgJson);
    const actFn = (mod && typeof mod.activate === 'function')
      ? mod.activate
      : (mod && mod.default && typeof mod.default.activate === 'function' ? mod.default.activate : null);
    extObj.isActive = true;
    if (actFn) {
      extObj.exports = await actFn(ctx);
    }
    const rec = { mod, ctx };
    activatedExts.set(lowId, rec);
    return rec;
  })();

  activatingPromises.set(lowId, p);
  try {
    return await p;
  } finally {
    activatingPromises.delete(lowId);
  }
}

function resolveUriArg(uriOrPath) {
  if (uriOrPath instanceof Uri) return uriOrPath;
  if (typeof uriOrPath === 'string') {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(uriOrPath)) return Uri.parse(uriOrPath);
    return Uri.file(path.isAbsolute(uriOrPath) ? uriOrPath : path.join(workspaceRoot, uriOrPath));
  }
  if (uriOrPath && typeof uriOrPath === 'object') {
    if (typeof uriOrPath.fsPath === 'string' || typeof uriOrPath.path === 'string') {
      return Uri.from(uriOrPath);
    }
    if (uriOrPath.content !== undefined) {
      return Uri.file(path.join(workspaceRoot, 'Untitled'));
    }
  }
  return Uri.file(String(uriOrPath || ''));
}

function languageIdForPath(fsPath) {
  const ext = path.extname(String(fsPath || '')).toLowerCase();
  const map = {
    '.lube': 'lube', '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
    '.jsx': 'javascriptreact', '.ts': 'typescript', '.tsx': 'typescriptreact',
    '.json': 'json', '.md': 'markdown', '.py': 'python', '.c': 'c', '.h': 'c',
    '.cpp': 'cpp', '.hpp': 'cpp', '.rs': 'rust', '.css': 'css', '.html': 'html',
    '.sh': 'shellscript', '.yaml': 'yaml', '.yml': 'yaml', '.toml': 'toml', '.xml': 'xml'
  };
  return map[ext] || 'plaintext';
}

function parseFragmentLineCol(fragment) {
  const m = /^L?(\d+)(?:[:,](\d+))?(?:-L?\d+(?:[:,]\d+)?)?$/i.exec(String(fragment || '').trim());
  if (!m) return null;
  return {
    line: Math.max(1, Number(m[1]) || 1),
    col: m[2] ? Math.max(1, Number(m[2]) || 1) : 1
  };
}

function createTextEditor(doc, opts = {}) {
  const maxLine = Math.max(0, (doc.lineCount || 1) - 1);
  let sel = new Selection(0, 0, 0, 0);
  if (opts.selection && opts.selection.start) {
    const s = opts.selection.start;
    const e = opts.selection.end || s;
    const sl = Math.max(0, Math.min(maxLine, Number(s.line) || 0));
    const sc = Math.max(0, Number(s.character) || 0);
    const el = Math.max(0, Math.min(maxLine, Number(e.line) || 0));
    const ec = Math.max(0, Number(e.character) || 0);
    sel = new Selection(sl, sc, el, ec);
  }
  const startVis = Math.max(0, sel.start.line - 10);
  const endVis = Math.min(doc.lineCount || 1, startVis + 40);
  return {
    document: doc,
    selection: sel,
    selections: [sel],
    visibleRanges: [new Range(startVis, 0, endVis, 0)],
    options: { tabSize: 2, insertSpaces: true },
    viewColumn: opts.viewColumn || 1,
    edit: async () => true,
    insertSnippet: async () => true,
    setDecorations() {},
    revealRange() {}
  };
}

function setActiveTextEditor(editor) {
  vscodeApi.window.activeTextEditor = editor;
  const prev = Array.isArray(vscodeApi.window.visibleTextEditors) ? vscodeApi.window.visibleTextEditors : [];
  const others = prev.filter(e => e && e.viewColumn !== editor.viewColumn);
  vscodeApi.window.visibleTextEditors = [editor, ...others];
  didChangeActiveEditor.fire(editor);
  didChangeVisibleEditors.fire(vscodeApi.window.visibleTextEditors);
}

function docKeyForUri(u) {
  if (!u) return '';
  return (u.scheme === 'file' && !u.query) ? u.fsPath : u.toString();
}

function filePathFromUri(u) {
  if (!u) return '';
  if (u.scheme === 'file' || !u.scheme) return u.fsPath;
  let p = String(u.path || '');
  if (/^\/?file:\/\//.test(p)) p = p.replace(/^\/?file:\/\/\/?/, '/');
  return p || u.fsPath;
}

async function readUriText(u) {
  if (!u) return '';
  if (u.scheme && textDocContentProviders.has(u.scheme)) {
    const prov = textDocContentProviders.get(u.scheme);
    if (prov && typeof prov.provideTextDocumentContent === 'function') {
      try {
        const content = await Promise.resolve(prov.provideTextDocumentContent(u, tokenDummy));
        if (content !== undefined && content !== null) return String(content);
      } catch (_) {}
    }
  }
  if (u.scheme && fileSystemProviders.has(u.scheme)) {
    const entry = fileSystemProviders.get(u.scheme);
    if (entry && entry.provider && typeof entry.provider.readFile === 'function') {
      try {
        const bytes = await Promise.resolve(entry.provider.readFile(u));
        if (bytes) return Buffer.from(bytes).toString('utf8');
      } catch (_) {}
    }
  }
  if (u.scheme === 'file' || !u.scheme) {
    try {
      if (fs.existsSync(u.fsPath) && !fs.statSync(u.fsPath).isDirectory()) {
        return fs.readFileSync(u.fsPath, 'utf8');
      }
    } catch (_) {}
  }
  const cached = documents.get(docKeyForUri(u));
  return cached ? cached.getText() : '';
}

function tabInputKey(inp) {
  if (!inp) return '';
  if (inp instanceof TabInputTextDiff) {
    return `diff:${inp.original ? inp.original.toString() : ''}<->${inp.modified ? inp.modified.toString() : ''}`;
  }
  if (inp.uri) return `text:${inp.uri.toString()}`;
  return '';
}

function upsertTabInTabGroups({ label, viewColumn, isPreview, input }) {
  const col = Math.max(1, Number(viewColumn) || 1);
  let targetGroup = tabGroupsState.find(g => g.viewColumn === col);
  let groupCreated = false;
  if (!targetGroup) {
    targetGroup = { tabs: [], activeTab: undefined, isActive: true, viewColumn: col };
    tabGroupsState.push(targetGroup);
    groupCreated = true;
  }
  for (const g of tabGroupsState) {
    g.isActive = (g === targetGroup);
    for (const t of g.tabs) t.isActive = false;
  }
  const key = tabInputKey(input);
  let tab = targetGroup.tabs.find(t => tabInputKey(t.input) === key);
  const closed = [];
  if (tab) {
    tab.label = label || tab.label;
    tab.isPreview = !!isPreview;
    tab.isActive = true;
    targetGroup.activeTab = tab;
    didChangeTabs.fire({ opened: [], closed: [], changed: [tab] });
  } else {
    tab = {
      label: label || 'Untitled',
      group: targetGroup,
      isActive: true,
      isDirty: false,
      isPinned: false,
      isPreview: !!isPreview,
      input
    };
    const prevIdx = isPreview ? targetGroup.tabs.findIndex(t => t.isPreview && !t.isDirty) : -1;
    if (prevIdx >= 0) {
      closed.push(targetGroup.tabs[prevIdx]);
      targetGroup.tabs[prevIdx] = tab;
    } else {
      targetGroup.tabs.push(tab);
    }
    targetGroup.activeTab = tab;
    didChangeTabs.fire({ opened: [tab], closed, changed: [] });
  }
  if (groupCreated) didChangeTabGroups.fire({ opened: [targetGroup], closed: [], changed: [] });
  return tab;
}

function parseShowOptions(columnOrOptions, preserveFocus, fallbackFragment = '') {
  let viewColumn;
  let opts = {};
  if (typeof columnOrOptions === 'number') {
    viewColumn = columnOrOptions;
    opts = { preserveFocus: !!preserveFocus };
  } else if (columnOrOptions && typeof columnOrOptions === 'object') {
    viewColumn = columnOrOptions.viewColumn;
    opts = columnOrOptions;
    if (opts.preserveFocus === undefined && preserveFocus !== undefined) {
      opts = Object.assign({}, opts, { preserveFocus: !!preserveFocus });
    }
  } else {
    opts = { preserveFocus: !!preserveFocus };
  }

  const activeCol = (vscodeApi.window.activeTextEditor && vscodeApi.window.activeTextEditor.viewColumn) || 1;
  const editorCol = viewColumn === -2
    ? activeCol + 1
    : (typeof viewColumn === 'number' && viewColumn >= 1 ? viewColumn : activeCol);

  let selection = opts.selection;
  let line1 = 0;
  let col1 = 0;
  if (selection && selection.start) {
    line1 = Math.max(1, (Number(selection.start.line) || 0) + 1);
    col1 = Math.max(1, (Number(selection.start.character) || 0) + 1);
  } else if (fallbackFragment) {
    const parsed = parseFragmentLineCol(fallbackFragment);
    if (parsed) {
      line1 = parsed.line;
      col1 = parsed.col;
      selection = new Selection(parsed.line - 1, parsed.col - 1, parsed.line - 1, parsed.col - 1);
    }
  }

  return {
    rawViewColumn: typeof viewColumn === 'number' ? viewColumn : 0,
    editorCol,
    selection,
    line1,
    col1,
    preview: opts.preview === true,
    preserveFocus: !!opts.preserveFocus
  };
}

async function openDiffImpl(leftUri, rightUri, title, showArg) {
  const [original, modified] = await Promise.all([readUriText(leftUri), readUriText(rightUri)]);
  const displayFile = (rightUri.scheme === 'file' || !rightUri.scheme)
    ? rightUri.fsPath
    : ((leftUri.scheme === 'file' || !leftUri.scheme)
      ? leftUri.fsPath
      : (filePathFromUri(rightUri) || filePathFromUri(leftUri)));
  const parsed = parseShowOptions(showArg, undefined, rightUri.fragment || '');
  const tabLabel = title || `${path.basename(displayFile || 'Diff')} (Diff)`;

  upsertTabInTabGroups({
    label: tabLabel,
    viewColumn: parsed.editorCol,
    isPreview: parsed.preview,
    input: new TabInputTextDiff(leftUri, rightUri)
  });

  if (rightUri.scheme === 'file' || !rightUri.scheme) {
    try {
      const modDoc = await vscodeApi.workspace.openTextDocument(rightUri);
      setActiveTextEditor(createTextEditor(modDoc, { viewColumn: parsed.editorCol, selection: parsed.selection }));
    } catch (_) {}
  }

  emitToLube({
    event: 'open_diff',
    leftUri: leftUri.toString(),
    rightUri: rightUri.toString(),
    file: displayFile,
    title: tabLabel,
    original,
    modified,
    viewColumn: parsed.rawViewColumn,
    line: parsed.line1,
    col: parsed.col1,
    preview: parsed.preview,
    preserveFocus: parsed.preserveFocus
  });
}

async function showTextDocumentImpl(docOrUri, columnOrOptions, preserveFocus, forceText = true) {
  let doc;
  let fragment = '';
  if (docOrUri && typeof docOrUri.getText === 'function' && docOrUri.uri) {
    doc = docOrUri;
    fragment = doc.uri.fragment || '';
    const k = docKeyForUri(doc.uri);
    if (k && !documents.has(k)) documents.set(k, doc);
  } else {
    const u = resolveUriArg(docOrUri);
    fragment = u.fragment || '';
    doc = await vscodeApi.workspace.openTextDocument(u);
  }

  const parsed = parseShowOptions(columnOrOptions, preserveFocus, fragment);
  const editor = createTextEditor(doc, { viewColumn: parsed.editorCol, selection: parsed.selection });
  setActiveTextEditor(editor);
  upsertTabInTabGroups({
    label: path.basename(doc.fileName || filePathFromUri(doc.uri) || 'Untitled'),
    viewColumn: parsed.editorCol,
    isPreview: parsed.preview,
    input: new TabInputText(doc.uri)
  });

  emitToLube({
    event: 'open_file',
    file: doc.fileName,
    viewColumn: parsed.rawViewColumn,
    line: parsed.line1,
    col: parsed.col1,
    preview: parsed.preview,
    preserveFocus: parsed.preserveFocus,
    forceText: !!forceText
  });

  return editor;
}

function ensureDoc(filePath, langId, content) {
  const abs = path.isAbsolute(filePath) ? filePath : path.join(workspaceRoot, filePath);
  let doc = documents.get(abs);
  if (!doc) {
    doc = new TextDocument(Uri.file(abs), langId, content);
    documents.set(abs, doc);
    setActiveTextEditor(createTextEditor(doc, { viewColumn: 1 }));
    didOpenDoc.fire(doc);
  } else if (content != null && content !== doc._text) {
    doc._update(content);
    doc.version++;
    didChangeDoc.fire({ document: doc, contentChanges: [{ text: content }], reason: undefined });
  }
  return doc;
}

function mdToStr(c) {
  if (!c) return '';
  if (typeof c === 'string') return c;
  if (c instanceof MarkdownString || typeof c.value === 'string') return c.value;
  return String(c);
}

async function resolveExtensionWebview(params) {
  const { extId, dir, main, viewId, force = false, isDark = true, themeColors = {} } = params;
  currentThemeMeta = { isDark, colors: themeColors };

  if (extId) {
    await ensureActivated(extId, dir, main);
  }

  let waited = 0;
  while (!webviewProviders.has(viewId) && waited < 2500) {
    await new Promise(r => setTimeout(r, 40));
    waited += 40;
  }

  if (!webviewProviders.has(viewId)) {
    return { ok: false, error: `No WebviewViewProvider registered for '${viewId}'` };
  }

  if (!force && activeWebviews.has(viewId)) {
    const existing = activeWebviews.get(viewId);
    if (existing.rawHtml) {
      const instrumented = instrumentWebviewHtml(viewId, existing.rawHtml, isDark, themeColors);
      emitToLube({ event: 'webview_html', viewId, gen: existing.gen, html: instrumented });
      return { ok: true, reused: true, gen: existing.gen };
    }
  }

  if (force && activeWebviews.has(viewId)) {
    const old = activeWebviews.get(viewId);
    try { old.disposeEmitter.fire(); } catch (_) {}
    activeWebviews.delete(viewId);
  }

  const { provider } = webviewProviders.get(viewId);
  const msgEmitter = new EventEmitter();
  const disposeEmitter = new EventEmitter();
  const visEmitter = new EventEmitter();

  const record = { view: null, msgEmitter, disposeEmitter, visEmitter, gen: 0, rawHtml: '' };
  activeWebviews.set(viewId, record);

  const wvView = {
    viewType: viewId,
    title: params.title || viewId,
    description: '',
    badge: undefined,
    visible: true,
    onDidDispose: disposeEmitter.event,
    onDidChangeVisibility: visEmitter.event,
    show() {},
    webview: createWebviewObject(viewId, record)
  };
  record.view = wvView;

  await provider.resolveWebviewView(wvView, { state: undefined }, tokenDummy);
  return { ok: true, gen: record.gen };
}

function serializeTreeIcon(iconPath) {
  if (!iconPath) return { kind: 'none', value: '' };
  if (iconPath instanceof ThemeIcon || (typeof iconPath === 'object' && typeof iconPath.id === 'string' && !iconPath.fsPath && !iconPath.dark)) {
    return { kind: 'codicon', value: String(iconPath.id || '') };
  }
  let target = iconPath;
  if (typeof iconPath === 'object' && !(iconPath instanceof Uri) && (iconPath.dark || iconPath.light)) {
    target = currentThemeMeta.isDark ? (iconPath.dark || iconPath.light) : (iconPath.light || iconPath.dark);
  }
  const fp = target instanceof Uri ? target.fsPath : (target && target.fsPath ? target.fsPath : String(target || ''));
  if (!fp) return { kind: 'none', value: '' };
  if (fp.toLowerCase().endsWith('.svg') && fs.existsSync(fp)) {
    try {
      const svg = fs.readFileSync(fp, 'utf8');
      if (svg.includes('<svg')) return { kind: 'svg', value: svg };
    } catch (_) {}
  }
  if (fs.existsSync(fp)) {
    return { kind: 'url', value: `/api/ext-webview-file?path=${encodeURIComponent(fp)}` };
  }
  return { kind: 'none', value: '' };
}

async function resolveTreeChildren(params) {
  const { extId, dir, main, viewId, nodeId = '' } = params;
  if (extId) {
    try { await ensureActivated(extId, dir, main); } catch (_) {}
  }

  let waited = 0;
  while (!treeProviders.has(viewId) && waited < 1500) {
    await new Promise(r => setTimeout(r, 40));
    waited += 40;
  }

  const entry = treeProviders.get(viewId);
  if (!entry) {
    return { ok: false, hasProvider: false, items: [] };
  }

  const parentElem = nodeId ? entry.nodesById.get(nodeId) : undefined;
  let children = [];
  try {
    children = (await entry.provider.getChildren(parentElem)) || [];
  } catch (err) {
    return { ok: false, hasProvider: true, error: String(err && err.message ? err.message : err), items: [] };
  }

  if (!nodeId) {
    entry.nodesById.clear();
    entry.seq = 0;
  }

  const items = [];
  for (const el of children.slice(0, 200)) {
    let ti = el;
    if (typeof entry.provider.getTreeItem === 'function') {
      try { ti = await entry.provider.getTreeItem(el); } catch (_) {}
    }
    if (!ti) continue;
    const id = `${viewId}::${++entry.seq}`;
    entry.nodesById.set(id, el);

    const rawLabel = typeof ti.label === 'object' && ti.label !== null
      ? String(ti.label.label || '')
      : (ti.label != null ? String(ti.label) : (ti.resourceUri ? path.basename(ti.resourceUri.fsPath) : 'Item'));
    const desc = typeof ti.description === 'string' ? ti.description : '';
    const tooltip = mdToStr(ti.tooltip) || rawLabel;
    const collapsible = Number(ti.collapsibleState) || 0;

    let cmdId = '';
    let argToken = '';
    if (ti.command && ti.command.command) {
      cmdId = String(ti.command.command);
      const argsArr = Array.isArray(ti.command.arguments) ? ti.command.arguments : [];
      if (argsArr.length > 0) {
        argToken = 'arg_' + (++cmdArgSeq);
        cachedCmdArgs.set(argToken, argsArr);
      }
    } else if (ti.resourceUri && collapsible === 0) {
      cmdId = '__open_resource__';
      argToken = ti.resourceUri.fsPath;
    }

    items.push({
      nodeId: id,
      label: rawLabel,
      description: desc,
      tooltip,
      collapsibleState: collapsible,
      command: cmdId,
      argToken,
      contextValue: ti.contextValue ? String(ti.contextValue) : '',
      icon: serializeTreeIcon(ti.iconPath)
    });
  }

  return { ok: true, hasProvider: true, items };
}

async function openCustomEditorPanel(params) {
  const { extId, dir, main, viewType, filePath, isDark = true, themeColors = {} } = params;
  currentThemeMeta = { isDark, colors: themeColors };
  if (extId) await ensureActivated(extId, dir, main);

  let waited = 0;
  while (!customEditorProviders.has(viewType) && waited < 2000) {
    await new Promise(r => setTimeout(r, 40));
    waited += 40;
  }
  const entry = customEditorProviders.get(viewType);
  if (!entry) return { ok: false, error: `No CustomEditorProvider for '${viewType}'` };

  const abs = path.isAbsolute(filePath) ? filePath : path.join(workspaceRoot, filePath);
  const uri = Uri.file(abs);
  const panel = vscodeApi.window.createWebviewPanel(viewType, path.basename(abs), 1, { enableScripts: true });
  const provider = entry.provider;

  if (typeof provider.resolveCustomTextEditor === 'function') {
    const doc = await vscodeApi.workspace.openTextDocument(uri);
    await provider.resolveCustomTextEditor(doc, panel, tokenDummy);
  } else {
    let customDoc = { uri, dispose() {} };
    if (typeof provider.openCustomDocument === 'function') {
      customDoc = await provider.openCustomDocument(uri, {}, tokenDummy);
    }
    if (typeof provider.resolveCustomEditor === 'function') {
      await provider.resolveCustomEditor(customDoc, panel, tokenDummy);
    }
  }
  return { ok: true };
}

async function handleRpcLine(line) {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch (_) { return; }
  const { id, method, params = {} } = msg;

  try {
    if (method === 'activate') {
      await ensureActivated(params.id, params.dir, params.main);
      emitToLube({ id, result: { ok: true, commands: [...commandMap.keys()] } });
      return;
    }

    if (method === 'resolveWebview') {
      const res = await resolveExtensionWebview(params);
      emitToLube({ id, result: res });
      return;
    }

    if (method === 'webviewMessage') {
      const rec = activeWebviews.get(params.viewId);
      if (rec) rec.msgEmitter.fire(reviveBinaryFromJson(params.payload));
      if (id) emitToLube({ id, result: { ok: !!rec } });
      return;
    }

    if (method === 'treeChildren') {
      const res = await resolveTreeChildren(params);
      emitToLube({ id, result: res });
      return;
    }

    if (method === 'openCustomEditor') {
      const res = await openCustomEditorPanel(params);
      emitToLube({ id, result: res });
      return;
    }

    if (method === 'uiResponse') {
      const p = pendingUiRequests.get(params.reqId);
      if (p) {
        pendingUiRequests.delete(params.reqId);
        p.resolve(params.value);
      }
      if (id) emitToLube({ id, result: { ok: true } });
      return;
    }

    if (method === 'themeChanged') {
      currentThemeMeta = { isDark: params.isDark !== false, colors: params.colors || {} };
      didChangeColorTheme.fire({ kind: currentThemeMeta.isDark ? 2 : 1 });
      emitToLube({ id, result: { ok: true } });
      return;
    }

    if (method === 'settings') {
      settingsStore = Object.assign(settingsStore, params.settings || {});
      didChangeCfg.fire({ affectsConfiguration: () => true });
      emitToLube({ id, result: { ok: true } });
      return;
    }

    if (method === 'docOpen' || method === 'docChange' || method === 'docSave') {
      if (params.activateExts && Array.isArray(params.activateExts)) {
        for (const ex of params.activateExts) {
          ensureActivated(ex.id, ex.dir, ex.main).catch(() => {});
        }
      }
      const doc = ensureDoc(params.file, params.langId, params.content);
      if (method === 'docSave') didSaveDoc.fire(doc);
      emitToLube({ id, result: { ok: true } });
      return;
    }

    if (method === 'syncSelection') {
      if (params.file) {
        const doc = ensureDoc(params.file, params.langId, params.content);
        const sel = new Selection(
          (params.startLine || 1) - 1,
          (params.startCol || 1) - 1,
          (params.endLine || params.startLine || 1) - 1,
          (params.endCol || params.startCol || 1) - 1
        );
        const ed = vscodeApi.window.activeTextEditor && vscodeApi.window.activeTextEditor.document === doc
          ? vscodeApi.window.activeTextEditor
          : createTextEditor(doc, { viewColumn: 1, selection: sel });
        ed.selection = sel;
        ed.selections = [sel];
        vscodeApi.window.activeTextEditor = ed;
        didChangeEditorSelection.fire({ textEditor: ed, selections: [sel], kind: 1 });
      }
      if (id) emitToLube({ id, result: { ok: true } });
      return;
    }

    if (method === 'syncDiagnostics') {
      if (params.file) {
        const abs = path.isAbsolute(params.file) ? params.file : path.join(workspaceRoot, params.file);
        const list = Array.isArray(params.items) ? params.items : [];
        const mapped = list.map(d => {
          const ln = Math.max(0, (Number(d.line) || 1) - 1);
          const col = Math.max(0, (Number(d.col) || 1) - 1);
          const sev = d.severity === 'warning' ? 1 : 0;
          const diag = new Diagnostic(new Range(ln, col, ln, col + 80), String(d.message || ''), sev);
          diag.source = d.source || 'lube';
          return diag;
        });
        if (mapped.length > 0) externalDiagnostics.set(abs, mapped);
        else externalDiagnostics.delete(abs);
        didChangeDiagnostics.fire({ uris: [Uri.file(abs)] });
      }
      if (id) emitToLube({ id, result: { ok: true } });
      return;
    }

    if (method === 'codeActions') {
      const doc = ensureDoc(params.file, params.langId, params.content);
      const sel = new Selection(
        (params.startLine || 1) - 1,
        (params.startCol || 1) - 1,
        (params.endLine || params.startLine || 1) - 1,
        (params.endCol || params.startCol || 1) - 1
      );
      if (Array.isArray(params.diagnostics)) {
        const mapped = params.diagnostics.map(d => {
          const ln = Math.max(0, (Number(d.line) || 1) - 1);
          const col = Math.max(0, (Number(d.col) || 1) - 1);
          const diag = new Diagnostic(new Range(ln, col, ln, col + 80), String(d.message || ''), d.severity === 'warning' ? 1 : 0);
          diag.source = d.source || 'lube';
          return diag;
        });
        if (mapped.length > 0) externalDiagnostics.set(doc.fileName, mapped);
        else externalDiagnostics.delete(doc.fileName);
      }
      const allDiags = vscodeApi.languages.getDiagnostics(doc.uri);
      const matchingDiags = allDiags.filter(d => {
        if (!d || !d.range) return false;
        if (d.range.intersection(sel)) return true;
        return d.range.start.line <= sel.end.line && d.range.end.line >= sel.start.line;
      });
      const actionsOut = [];
      for (const { sel: selector, provider } of codeActionProviders) {
        if (!matchesSelector(selector, doc) || typeof provider.provideCodeActions !== 'function') continue;
        try {
          const res = await Promise.resolve(provider.provideCodeActions(
            doc,
            sel,
            { diagnostics: matchingDiags, only: undefined, triggerKind: 1 },
            tokenDummy
          ));
          if (!Array.isArray(res)) continue;
          for (const act of res) {
            if (!act || !act.title) continue;
            const actionId = 'ca_' + (++codeActionSeq);
            if (cachedCodeActions.size > 200) {
              const oldest = cachedCodeActions.keys().next().value;
              cachedCodeActions.delete(oldest);
            }
            cachedCodeActions.set(actionId, { action: act, doc });
            actionsOut.push({
              id: actionId,
              title: String(act.title),
              kind: act.kind ? (typeof act.kind === 'string' ? act.kind : String(act.kind.value || '')) : '',
              isPreferred: !!act.isPreferred,
              hasEdit: !!act.edit,
              commandId: act.command ? (typeof act.command === 'string' ? act.command : String(act.command.command || '')) : (typeof act.command === 'string' ? act.command : '')
            });
          }
        } catch (_) {}
      }
      emitToLube({ id, result: { actions: actionsOut } });
      return;
    }

    if (method === 'applyCodeAction') {
      const rec = cachedCodeActions.get(params.actionId);
      if (!rec) {
        emitToLube({ id, result: { ok: false, error: 'Code action expired' } });
        return;
      }
      const act = rec.action;
      if (act.edit) {
        await vscodeApi.workspace.applyEdit(act.edit);
      }
      const cmdObj = act.command && typeof act.command === 'object' ? act.command : (typeof act.command === 'string' ? { command: act.command, arguments: act.arguments } : null);
      if (cmdObj && cmdObj.command) {
        await vscodeApi.commands.executeCommand(cmdObj.command, ...(Array.isArray(cmdObj.arguments) ? cmdObj.arguments : []));
      }
      emitToLube({ id, result: { ok: true } });
      return;
    }

    if (method === 'hover') {
      const doc = ensureDoc(params.file, params.langId, params.content);
      const pos = new Position((params.line || 1) - 1, (params.col || 1) - 1);
      const texts = [];
      for (const { sel, provider } of hoverProviders) {
        if (!matchesSelector(sel, doc)) continue;
        const h = await provider.provideHover(doc, pos, tokenDummy);
        if (h && h.contents) {
          const arr = Array.isArray(h.contents) ? h.contents : [h.contents];
          for (const item of arr) {
            const s = mdToStr(item).trim();
            if (s) texts.push(s);
          }
        }
      }
      emitToLube({ id, result: { markdown: texts.join('\n\n') } });
      return;
    }

    if (method === 'complete') {
      const doc = ensureDoc(params.file, params.langId, params.content);
      const pos = new Position((params.line || 1) - 1, (params.col || 1) - 1);
      const out = [];
      for (const { sel, provider } of completionProviders) {
        if (!matchesSelector(sel, doc)) continue;
        const res = await provider.provideCompletionItems(doc, pos, tokenDummy, { triggerKind: 0 });
        const list = res instanceof CompletionList ? res.items : Array.isArray(res) ? res : [];
        for (const it of list) {
          out.push({
            label: typeof it.label === 'object' ? it.label.label : String(it.label),
            detail: it.detail || '',
            doc: mdToStr(it.documentation),
            insertText: it.insertText instanceof SnippetString ? it.insertText.value : (it.insertText || '')
          });
        }
      }
      emitToLube({ id, result: out.slice(0, 60) });
      return;
    }

    if (method === 'definition') {
      const doc = ensureDoc(params.file, params.langId, params.content);
      const pos = new Position((params.line || 1) - 1, (params.col || 1) - 1);
      for (const { sel, provider } of definitionProviders) {
        if (!matchesSelector(sel, doc)) continue;
        const res = await provider.provideDefinition(doc, pos, tokenDummy);
        const loc = Array.isArray(res) ? res[0] : res;
        if (loc && (loc.uri || loc.targetUri)) {
          const u = loc.uri || loc.targetUri;
          const r = loc.range || loc.targetSelectionRange || new Range(0, 0, 0, 0);
          emitToLube({ id, result: { found: true, file: u.fsPath, line: r.start.line + 1, col: r.start.character + 1 } });
          return;
        }
      }
      emitToLube({ id, result: { found: false } });
      return;
    }

    if (method === 'execCommand') {
      if (params.extId) {
        await ensureActivated(params.extId, params.dir, params.main);
      }
      let callArgs = params.args || [];
      if (params.argToken && cachedCmdArgs.has(params.argToken)) {
        callArgs = cachedCmdArgs.get(params.argToken);
      }
      if (!commandMap.has(params.command)) {
        for (const [, meta] of extMetaById) {
          const cmds = (meta.pkg && meta.pkg.contributes && meta.pkg.contributes.commands) || [];
          const acts = (meta.pkg && meta.pkg.activationEvents) || [];
          if (cmds.some(c => c && c.command === params.command) || acts.includes('onCommand:' + params.command)) {
            await ensureActivated(meta.id, meta.dir, meta.main);
            break;
          }
        }
      }
      if (commandMap.has(params.command)) {
        const r = await commandMap.get(params.command)(...callArgs);
        emitToLube({ id, result: { ok: true, value: r } });
      } else {
        emitToLube({ id, result: { ok: false, error: 'Command not registered in extension host' } });
      }
      return;
    }

    emitToLube({ id, result: { ok: true } });
  } catch (err) {
    emitToLube({ id, error: String(err && err.message ? err.message : err) });
  }
}

process.on('uncaughtException', (err) => {
  emitToLube({ event: 'output', channel: 'ExtHost', text: '[ExtHost Error] ' + (err && err.message ? err.message : String(err)) });
});
process.on('unhandledRejection', (err) => {
  emitToLube({ event: 'output', channel: 'ExtHost', text: '[ExtHost Rejection] ' + (err && err.message ? err.message : String(err)) });
});

if (serverPort > 0) {
  ipcSock = net.createConnection({ host: '127.0.0.1', port: serverPort }, () => {
    ipcSock.write('GET /exthost HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
    emitToLube({ event: 'ready', pid: process.pid });
  });
  let buf = '';
  ipcSock.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const ln = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      handleRpcLine(ln);
    }
  });
  ipcSock.on('close', () => process.exit(0));
  ipcSock.on('error', () => process.exit(0));
} else {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', handleRpcLine);
  emitToLube({ event: 'ready', pid: process.pid });
}
