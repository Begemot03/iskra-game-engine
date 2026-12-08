// Script editor: Monaco (from CDN) with Iskra typings; falls back to a textarea offline.
import { S, h, api, toast, sharedSave, on, emit } from "./app.js";
import { openPalette } from "./palette.js";
import { projectSuggestions } from "./script-completions.js";
import { invalidateMeta } from "./scriptmeta.js";
import { section, icon, btn } from "./ui.js";

const MONACO = "https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min";
const open = new Set();
let monacoP = null;

const EXTRA_GLOBALS = `
declare var console: { log(...a: any[]): void; warn(...a: any[]): void; error(...a: any[]): void; info(...a: any[]): void };
declare function setTimeout(fn: () => void, ms?: number): number;
declare function clearTimeout(id: number): void;
declare var document: any; declare var window: any; declare var localStorage: any; declare var navigator: any;
declare function fetch(url: string, init?: any): Promise<any>;
`;

function loadMonaco() {
  if (monacoP) return monacoP;
  monacoP = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), 15000);
    const s = document.createElement("script");
    s.src = MONACO + "/vs/loader.js";
    s.onload = () => {
      window.MonacoEnvironment = {
        getWorkerUrl: () => `data:text/javascript;charset=utf-8,${encodeURIComponent(`self.MonacoEnvironment={baseUrl:'${MONACO}/'};importScripts('${MONACO}/vs/base/worker/workerMain.js');`)}`,
      };
      window.require.config({ paths: { vs: MONACO + "/vs" } });
      window.require(["vs/editor/editor.main"], async () => {
        clearTimeout(t);
        const monaco = window.monaco;
        const ts = monaco.languages.typescript;
        ts.javascriptDefaults.setCompilerOptions({ target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, allowNonTsExtensions: true, allowJs: true, checkJs: false, moduleResolution: ts.ModuleResolutionKind.NodeJs, lib: ["es2020"] });
        ts.javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
        ts.javascriptDefaults.setEagerModelSync(true);
        try { ts.javascriptDefaults.addExtraLib(await (await fetch("/runtime/iskra.d.ts")).text(), "file:///types/iskra.d.ts"); } catch {}
        ts.javascriptDefaults.addExtraLib(EXTRA_GLOBALS, "file:///types/globals.d.ts");
        registerSnippets(monaco);
        on("projectsaved", () => refreshProjectLib());
        await refreshProjectLib();
        on("scriptsaved", (path, text) => {
          const uri = scriptUri(path);
          if (scriptLibs.has(uri)) setLib(uri, text, scriptLibs);
          refreshProjectLib();
        });
        window.addEventListener("focus", () => refreshProjectLib(true));
        monaco.editor.defineTheme("iskra", { base: "vs-dark", inherit: true, rules: [], colors: { "editor.background": "#1a1b1e", "editorGutter.background": "#1a1b1e", "editor.lineHighlightBackground": "#202125", "editor.lineHighlightBorder": "#00000000", "editorWidget.background": "#1f2023", "editorWidget.border": "#36383d", "editorSuggestWidget.background": "#1f2023", "editorSuggestWidget.border": "#36383d", "editorSuggestWidget.selectedBackground": "#263247", "editorLineNumber.foreground": "#4a4e55", "editorLineNumber.activeForeground": "#a0a5ad", "editorIndentGuide.background1": "#26282c" } });
        resolve(monaco);
      }, (e) => { clearTimeout(t); reject(e); });
    };
    s.onerror = () => { clearTimeout(t); reject(new Error("Monaco недоступен")); };
    document.head.append(s);
  });
  return monacoP;
}

const scriptLibs = new Map();
const projectLibs = new Map();
let loadRevision = 0;
const scriptUri = (path) => window.monaco.Uri.file("/" + path).toString();

function setLib(uri, text, libs) {
  if (libs.get(uri)?.text === text) return;
  libs.get(uri)?.handle.dispose();
  const handle = window.monaco.languages.typescript.javascriptDefaults.addExtraLib(text, uri);
  libs.set(uri, { text, handle });
}

async function refreshProjectLib(reread = false) {
  const revision = ++loadRevision;
  try {
    const types = await api.text("types/iskra-project.d.ts");
    if (revision !== loadRevision) return;
    setLib("file:///types/iskra-project.d.ts", types, projectLibs);
    // Include local helpers imported by object scripts and script behaviors.
    const scripts = new Set(S.files.filter(path => path.startsWith("scripts/") && /\.m?js$/i.test(path)));
    for (const object of S.project.objects) {
      for (const path of [object.script, ...(object.behaviors || []).map(b => b.script)]) {
        if (path && S.files.includes(path)) scripts.add(path);
      }
    }
    for (const [uri, lib] of scriptLibs) {
      if (!scripts.has(window.monaco.Uri.parse(uri).path.slice(1))) {
        lib.handle.dispose(); scriptLibs.delete(uri);
      }
    }
    await Promise.all([...scripts].map(async (path) => {
      const uri = scriptUri(path);
      if (scriptLibs.has(uri) && !reread) return;
      const text = await api.text(path);
      if (revision !== loadRevision) return;
      if (scriptLibs.get(uri)?.text !== text) invalidateMeta(path);
      setLib(uri, text, scriptLibs);
    }));
  } catch (e) { toast("Не удалось загрузить проектные подсказки: " + e.message, true); }
}

let lastCode = null;
/** Insert text into the last used script editor (from docs/recipes). */
export function insertIntoEditor(text) {
  if (lastCode && open.has(lastCode)) {
    const t = S.tabs.find((x) => x.ctl === lastCode);
    if (t) import("./app.js").then((m) => { m.activate(t); setTimeout(() => lastCode.insert(text), 30); });
    return;
  }
  navigator.clipboard?.writeText(text);
  toast("Скопировано. Откройте скрипт и вставьте (Ctrl+V)");
}

function events() {
  const tag = S.project.objects.flatMap((o) => o.tags || []).find(Boolean) || S.project.objects[0]?.name || "";
  const collision = "/** @param {Instance} other */\nonCollide(other) {\n  if (other.is(" + JSON.stringify(tag) + ")) {\n    $0\n  }\n}";
  return [
    ["onCreate", "onCreate() {\n  $0\n}", "Объект появился"],
    ["onUpdate", "onUpdate(dt) {\n  $0\n}", "Каждый кадр"],
    ["onCollide", collision, "Начал касаться другого объекта"],
    ["onCollisionExit", "/** @param {Instance} other */\nonCollisionExit(other) {\n  $0\n}", "Перестал касаться другого объекта"],
    ["onClick", "onClick() {\n  $0\n}", "Клик / тап по объекту"],
    ["onDestroy", "onDestroy() {\n  $0\n}", "Перед уничтожением"],
    ["onAnimationEnd", "onAnimationEnd(name) {\n  $0\n}", "Анимация закончилась"],
    ["onLanded", "onLanded() {\n  $0\n}", "Платформер: приземлился"],
    ["onJump", "onJump() {\n  $0\n}", "Платформер: прыгнул"],
    ["onStart", "onStart() {\n  $0\n}", "Сцена началась"],
  ];
}
let snippetsDone = false;
async function registerSnippets(monaco) {
  if (snippetsDone) return;
  snippetsDone = true;
  const { RECIPES } = await import("./docs.js");
  monaco.languages.registerCompletionItemProvider("javascript", {
    triggerCharacters: ['"', "'", "."],
    async provideCompletionItems(model, pos) {
      const line = model.getLineContent(pos.lineNumber);
      const before = line.slice(0, pos.column - 1);
      const strings = await projectSuggestions(S.project, model.uri.path.slice(1), before, S.files,
        () => model.getValueInRange(new monaco.Range(1, 1, pos.lineNumber, pos.column)));
      if (strings) {
        const range = new monaco.Range(pos.lineNumber, pos.column - strings.prefix.length, pos.lineNumber, pos.column);
        return { suggestions: strings.suggestions.map((item) => ({ ...item, range, kind: monaco.languages.CompletionItemKind.Value })) };
      }
      if (/\.[\w$]*$/.test(before)) return { suggestions: [] };
      const w = model.getWordUntilPosition(pos);
      const range = { startLineNumber: pos.lineNumber, endLineNumber: pos.lineNumber, startColumn: w.startColumn, endColumn: w.endColumn };
      const K = monaco.languages.CompletionItemKind, R = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
      return { suggestions: [
        ...events().map(([label, text, doc]) => ({ label, kind: K.Event, insertText: text, insertTextRules: R, documentation: doc, detail: "событие", range, sortText: "0" + label })),
        ...RECIPES.map((r) => ({ label: "рецепт: " + r.title, filterText: "рецепт " + r.id + " " + r.title, kind: K.Snippet, insertText: r.code.replace(/\$/g, "\\$"), insertTextRules: R, documentation: r.d, detail: "рецепт", range })),
      ] };
    },
  });
}

function sidePanel(ctl) {
  const ev = (name, text) => btn(name, () => ctl.insert(text.replace(/\$0|\$\{1:([^}]*)\}/g, (m, a) => a || "")), { cls: "ghost" });
  return h("div", {},
    section("Вставить событие", { key: "code-ev" }, h("div", { class: "ev-grid" }, events().map(([n, t]) => ev(n, t)))),
    section("Справка", { key: "code-help" },
      h("div", { class: "tool-row" }, btn("Открыть справку", () => import("./app.js").then((m) => m.openDocs()), { icon: "list", cls: "ghost", title: "F1 на слове в коде — справка по нему" })),
      h("div", { class: "doc-mini" }, "F1 на слове — справка по нему. Ctrl+Space — подсказки; наберите «рецепт», чтобы вставить готовый пример.")));
}

export function create(el, tab, path) {
  const bar = h("div", { class: "code-bar" }, icon("code", 14), h("span", {}, path), h("span", { class: "grow" }), h("span", {}, "Ctrl+S сохранить · Ctrl+Space подсказки · F5 запуск"));
  const host = h("div", { class: "code-host" });
  el.append(bar, host);
  let editor = null, model = null, ta = null, savedVer = 0, savedText = "", pendingLine = 0, loaded = false;

  const ctl = {
    isDirty() {
      if (model) return model.getAlternativeVersionId() !== savedVer;
      if (ta) return ta.value !== savedText;
      return false;
    },
    text: () => model?.getValue() ?? ta?.value,
    save: sharedSave(async () => {
      if (!loaded || !ctl.isDirty()) return;
      const text = ctl.text();
      const version = model?.getAlternativeVersionId();
      await api.put(path, text);
      invalidateMeta(path);
      emit("scriptsaved", path, text);
      if (!loaded) return;
      savedText = text;
      if (model) savedVer = version;
      if (path.startsWith("scripts/behaviors/") || S.project.objects.some(o => o.behaviors?.some(b => b.script === path))) {
        emit("behaviormeta", path);
      }
      emit("tabchange");
    }),
    reveal(line) {
      pendingLine = line;
      if (editor) { editor.revealLineInCenter(line); editor.setPosition({ lineNumber: line, column: 1 }); editor.focus(); pendingLine = 0; }
      else if (ta) { const lines = ta.value.split("\n"); let pos = 0; for (let i = 0; i < line - 1 && i < lines.length; i++) pos += lines[i].length + 1; ta.focus(); ta.setSelectionRange(pos, pos); }
    },
    async onShow() {
      lastCode = ctl;
      editor?.layout();
      if (loaded && !ctl.isDirty()) {
        // pick up changes made outside (e.g. in VS Code)
        try {
          const previous = savedText;
          const text = await api.text(path);
          if (loaded && !ctl.isDirty() && savedText === previous && text !== savedText) { savedText = text; if (model) { model.setValue(text); savedVer = model.getAlternativeVersionId(); } else if (ta) ta.value = text; }
        } catch {}
      }
    },
    props: () => sidePanel(ctl),
    insert(text) {
      if (editor) {
        const sel = editor.getSelection();
        const line = model.getLineContent(sel.startLineNumber);
        const indent = line.match(/^\s*/)[0];
        const t = text.split("\n").map((l, k) => (k ? indent + l : l)).join("\n");
        editor.executeEdits("docs", [{ range: sel, text: t, forceMoveMarkers: true }]);
        editor.focus();
      } else if (ta) { ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, "end"); ta.focus(); emit("tabchange"); }
    },
    dispose() {
      loaded = false;
      open.delete(ctl);
      editor?.dispose();
      model?.dispose();
    },
  };
  open.add(ctl);

  (async () => {
    let text = "";
    try { text = await api.text(path); } catch (e) { text = ""; toast(`Не удалось открыть ${path}`, true); }
    savedText = text;
    try {
      const monaco = await loadMonaco();
      if (!open.has(ctl)) return;
      const uri = monaco.Uri.file("/" + path);
      model = monaco.editor.getModel(uri) || monaco.editor.createModel(text, "javascript", uri);
      model.setValue(text);
      editor = monaco.editor.create(host, {
        model, theme: "iskra", automaticLayout: true, fontSize: 13.5, fontFamily: "JetBrains Mono, Cascadia Code, Consolas, monospace", renderLineHighlight: "line", guides: { indentation: true }, scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false }, overviewRulerBorder: false, hideCursorInOverviewRuler: true, padding: { top: 6 }, minimap: { enabled: false }, tabSize: 2, scrollBeyondLastLine: false,
        fixedOverflowWidgets: true, quickSuggestions: { other: true, strings: true }, suggestOnTriggerCharacters: true, wordBasedSuggestions: "off",
      });
      savedVer = model.getAlternativeVersionId();
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS", ctrlKey: true })));
      editor.addCommand(monaco.KeyCode.F1, () => {
        const pos = editor.getPosition();
        const word = model.getWordAtPosition(pos);
        const before = word && model.getLineContent(pos.lineNumber).slice(0, word.startColumn - 1);
        const query = word && /\bthis\.$/.test(before) ? "this." + word.word : word?.word;
        import("./app.js").then((m) => m.openDocs(query));
      });
      editor.addCommand(monaco.KeyCode.F5, () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "F5" })));
      model.onDidChangeContent(() => emit("tabchange"));
    } catch (e) {
      if (!open.has(ctl)) return;
      ta = h("textarea", { spellcheck: "false", value: text });
      ta.addEventListener("keydown", async (ev) => {
        if (ev.ctrlKey && ev.code === "Space") {
          const end = ta.selectionStart;
          ev.preventDefault();
          const value = ta.value;
          const strings = await projectSuggestions(S.project, path, value.slice(value.lastIndexOf("\n", end - 1) + 1, end), S.files, () => value.slice(0, end));
          if (ta !== document.activeElement || ta.value !== value || ta.selectionStart !== end) return;
          if (strings) {
            openPalette({ placeholder: "Имена из проекта", query: strings.prefix,
              items: strings.suggestions.sort((a, b) => a.sortText.localeCompare(b.sortText)).map((item) => ({
                label: item.label, detail: item.detail, run: () => {
                  ta.setRangeText(item.insertText, end - strings.prefix.length, end, "end"); ta.focus(); emit("tabchange");
                },
              })),
            });
          }
        }
        if (ev.key === "Tab") { ev.preventDefault(); const s = ta.selectionStart; ta.setRangeText("  ", s, ta.selectionEnd, "end"); emit("tabchange"); }
      });
      ta.addEventListener("input", () => emit("tabchange"));
      host.append(ta);
      bar.append(h("span", { style: "color:var(--warn);margin-left:10px" }, "Офлайн · Ctrl+Space — имена и поведения проекта"));
    }
    loaded = true;
    if (pendingLine) ctl.reveal(pendingLine);
  })();
  return ctl;
}
