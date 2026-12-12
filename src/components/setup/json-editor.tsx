import { useEffect, useRef } from "react";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const theme = EditorView.theme({
  "&": {
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-md)",
    color: "var(--foreground)",
    background: "var(--background)",
    fontSize: "12px",
  },
  "&.cm-focused": { outline: "2px solid var(--ring)", outlineOffset: "1px" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", maxHeight: "16rem" },
  ".cm-content, .cm-gutter": { minHeight: "8rem", paddingBlock: "8px" },
  ".cm-gutters": {
    background: "var(--surface)",
    color: "var(--muted-foreground)",
    borderRight: "1px solid var(--border)",
  },
  ".cm-json-key": { color: "var(--vox-violet)" },
  ".cm-json-string": { color: "var(--vox-teal)" },
  ".cm-json-literal": { color: "var(--vox-sky)" },
  ".cm-json-punctuation": { color: "var(--muted-foreground)" },
});

const highlighting = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.propertyName, class: "cm-json-key" },
    { tag: tags.string, class: "cm-json-string" },
    { tag: [tags.bool, tags.number, tags.null], class: "cm-json-literal" },
    { tag: tags.punctuation, class: "cm-json-punctuation" },
  ]),
);

export function JsonEditor({
  initialValue,
  label,
  invalid,
  describedBy,
  onChange,
}: {
  initialValue: string;
  label: string;
  invalid: boolean;
  describedBy: string;
  onChange: (value: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  const change = useRef(onChange);

  useEffect(() => {
    change.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const view = new EditorView({
      doc: initialValue,
      parent,
      extensions: [
        json(),
        highlighting,
        theme,
        lineNumbers(),
        history(),
        indentOnInput(),
        bracketMatching(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorState.tabSize.of(2),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          "aria-label": label,
          "aria-describedby": describedBy,
          spellcheck: "false",
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) change.current(update.state.doc.toString());
        }),
      ],
    });
    editor.current = view;
    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [initialValue, label, describedBy]);

  useEffect(() => {
    editor.current?.contentDOM.setAttribute("aria-invalid", String(invalid));
  }, [invalid, initialValue, label, describedBy]);

  return <div ref={host} className="min-w-0" />;
}
