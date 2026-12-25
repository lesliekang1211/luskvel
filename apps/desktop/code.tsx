import { useLayoutEffect, useRef } from "react";
import { Annotation, Transaction } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import {
  history,
  historyKeymap,
  defaultKeymap,
  indentWithTab,
  toggleComment,
} from "@codemirror/commands";
import { python } from "@codemirror/lang-python";
import {
  autocompletion,
  acceptCompletion,
  completionKeymap,
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
import {
  syntaxHighlighting,
  defaultHighlightStyle,
  bracketMatching,
} from "@codemirror/language";
import type { Block, Model } from "./model";
const peers = new WeakMap<Block, Set<EditorView>>();
const incoming = Annotation.define<boolean>();
export function Code({
  m,
  b,
  run,
}: {
  m: Model;
  b: Block;
  run: (next?: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    self = useRef<EditorView | null>(null),
    action = useRef(run);
  action.current = run;
  useLayoutEffect(() => {
    const group = peers.get(b) ?? new Set<EditorView>();
    peers.set(b, group);
    const v: EditorView = new EditorView({
      parent: host.current!,
      doc: b.text,
      extensions: [
        python(),
        lineNumbers(),
        bracketMatching(),
        history(),
        syntaxHighlighting(defaultHighlightStyle),
        closeBrackets(),
        autocompletion({ defaultKeymap: false }),
        EditorView.contentAttributes.of({
          "aria-label": "Python 代码",
          spellcheck: "false",
        }),
        keymap.of([
          ...completionKeymap,
          {
            key: "Ctrl-Enter",
            run: () => {
              action.current();
              return true;
            },
          },
          {
            key: "Shift-Enter",
            run: () => {
              action.current("next");
              return true;
            },
          },
          {
            key: "Alt-Enter",
            run: () => {
              action.current("new");
              return true;
            },
          },
          {
            key: "Escape",
            run: () => {
              host.current
                ?.closest(".source")
                ?.querySelector<HTMLButtonElement>(".run")
                ?.focus();
              return true;
            },
          },
          { key: "Ctrl-/", run: toggleComment },
          { key: "Tab", run: acceptCompletion },
          indentWithTab,
          ...historyKeymap,
          ...closeBracketsKeymap,
          ...defaultKeymap,
        ]),
        EditorView.domEventHandlers({
          paste() {
            if (b.id)
              void window.notes
                .control(m.doc.id, "paste", b.id)
                .catch(() => m.report("粘贴来源标记未保存"));
          },
          compositionstart() {
            m.composition(true);
          },
          compositionend() {
            m.composition(false);
          },
        }),
        EditorView.updateListener.of((change) => {
          if (
            !change.docChanged ||
            change.transactions.some((t) => t.annotation(incoming))
          )
            return;
          m.edit(b, change.state.doc.toString());
          for (const peer of group)
            if (peer !== v)
              peer.dispatch({
                changes: change.changes,
                annotations: incoming.of(true),
              });
        }),
      ],
    });
    group.add(v);
    self.current = v;
    return () => {
      group.delete(v);
      v.destroy();
      self.current = null;
    };
  }, [b, m]);
  useLayoutEffect(() => {
    const v = self.current;
    if (!v || v.state.doc.toString() === b.text) return;
    v.dispatch({
      changes: { from: 0, to: v.state.doc.length, insert: b.text },
      annotations: [incoming.of(true), Transaction.addToHistory.of(false)],
    });
  }, [b.text]);
  return (
    <>
      <textarea
        className="py-anchor"
        aria-label="Python"
        tabIndex={-1}
        value={b.text}
        readOnly
        onFocus={(e) => {
          const v = self.current;
          if (!v) return;
          const { selectionStart: anchor, selectionEnd: head } = e.target;
          v.dispatch({ selection: { anchor, head }, scrollIntoView: true });
          v.focus();
        }}
      />
      <div className="py-code" ref={host} />
    </>
  );
}
