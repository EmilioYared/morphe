"use client";

/**
 * Monaco in the machine: a file to edit, or the open change's diff of it, read-only. Loaded only in
 * the browser (`FileView` imports it with `ssr: false`); the editor itself is `./monaco`, bundled.
 */
import { type RefObject, useEffect, useRef } from "react";

import { languageOf, monaco } from "@/components/machine/monaco";

/** What the file view asks of the editor it does not own: its text, and that it is now saved. */
export interface EditorHandle {
  value(): string;
  markSaved(): void;
}

const OPTIONS: monaco.editor.IStandaloneEditorConstructionOptions = {
  theme: "machine",
  automaticLayout: true,
  fontFamily: '"JetBrains Mono", ui-monospace, Consolas, monospace',
  fontSize: 13,
  lineHeight: 21,
  fontLigatures: false,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  renderLineHighlight: "line",
  stickyScroll: { enabled: true },
  padding: { top: 10, bottom: 40 },
  tabSize: 2,
  smoothScrolling: false,
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
  contextmenu: true,
};

interface EditProps {
  mode: "edit";
  path: string;
  /** The text to start from: the file's, or an unsaved draft of it. */
  text: string;
  /** The file's text as saved, so a draft brought back counts as unsaved. */
  saved: string;
  line?: number;
  readOnly: boolean;
  /** Bumped each time the file is read again: the editor is made anew for it. */
  gen: number;
  handle: RefObject<EditorHandle | null>;
  onDirty(dirty: boolean): void;
  onSave(): void;
  /** The editor is closing with edits unsaved: their text. */
  onLeave(text: string): void;
}

interface DiffProps {
  mode: "diff";
  path: string;
  /** The main checkout's text. */
  original: string;
  /** The change's copy. */
  modified: string;
}

export default function MonacoPane(props: EditProps | DiffProps) {
  const host = useRef<HTMLDivElement>(null);
  // The latest callbacks, so the editor is made once a file and never re-made for a new closure.
  const live = useRef(props);
  live.current = props;
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const hit = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);

  const key = props.mode === "edit" ? `${props.path}\0${props.gen}\0${props.readOnly}` : `${props.path}\0${props.original}\0${props.modified}`;
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const p = live.current;
    const language = languageOf(p.path);
    if (p.mode === "diff") {
      const original = monaco.editor.createModel(p.original, language);
      const modified = monaco.editor.createModel(p.modified, language);
      const diff = monaco.editor.createDiffEditor(el, {
        ...OPTIONS,
        readOnly: true,
        originalEditable: false,
        renderSideBySide: true,
        useInlineViewWhenSpaceIsLimited: true,
        hideUnchangedRegions: { enabled: true, contextLineCount: 4, minimumLineCount: 6, revealLineCount: 20 },
        renderOverviewRuler: false,
      });
      diff.setModel({ original, modified });
      return () => {
        diff.dispose();
        original.dispose();
        modified.dispose();
      };
    }
    const model = monaco.editor.createModel(p.saved, language);
    let clean = model.getAlternativeVersionId();
    if (p.text !== p.saved) model.setValue(p.text);
    const ed = monaco.editor.create(el, { ...OPTIONS, model, readOnly: p.readOnly, readOnlyMessage: { value: "This file cannot be written from the machine." } });
    const dirty = () => model.getAlternativeVersionId() !== clean;
    // `setValue` drops the undo history, so a draft brought back is unsaved by comparing texts.
    let draft = p.text !== p.saved;
    const unsaved = () => (draft ? model.getValue() !== p.saved : dirty());
    const report = () => live.current.mode === "edit" && live.current.onDirty(unsaved());
    report();
    const sub = model.onDidChangeContent(report);
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      if (live.current.mode === "edit") live.current.onSave();
    });
    p.handle.current = {
      value: () => model.getValue(),
      markSaved: () => {
        clean = model.getAlternativeVersionId();
        draft = false;
        report();
      },
    };
    editor.current = ed;
    hit.current = ed.createDecorationsCollection();
    reveal(ed, hit.current, p.line);
    ed.focus();
    return () => {
      sub.dispose();
      const last = live.current;
      if (last.mode === "edit" && unsaved()) last.onLeave(model.getValue());
      p.handle.current = null;
      editor.current = null;
      ed.dispose();
      model.dispose();
    };
  }, [key]);

  // A new line to open at, for the file already open: shown without re-making the editor.
  const line = props.mode === "edit" ? props.line : undefined;
  useEffect(() => {
    if (editor.current && hit.current) reveal(editor.current, hit.current, line);
  }, [line]);

  return <div ref={host} className="mc-ed-host" data-mode={props.mode} />;
}

/** Show `line`, centred, marked, with the cursor on it. */
function reveal(ed: monaco.editor.IStandaloneCodeEditor, hit: monaco.editor.IEditorDecorationsCollection, line: number | undefined) {
  const model = ed.getModel();
  if (!line || !model) return hit.clear();
  const at = Math.min(line, model.getLineCount());
  ed.revealLineInCenter(at);
  ed.setPosition({ lineNumber: at, column: 1 });
  hit.set([{ range: new monaco.Range(at, 1, at, 1), options: { isWholeLine: true, className: "mc-ed-hit", linesDecorationsClassName: "mc-ed-hit-mark" } }]);
}
