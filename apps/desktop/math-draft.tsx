import { useLayoutEffect, useRef, useState } from "react";
import { MathfieldElement } from "mathlive";
import "mathlive/fonts.css";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { history, historyKeymap, defaultKeymap } from "@codemirror/commands";
import {
  StreamLanguage,
  syntaxHighlighting,
  defaultHighlightStyle,
} from "@codemirror/language";
import { stexMath } from "@codemirror/legacy-modes/mode/stex";
import { EditorState } from "@codemirror/state";
import { Preview, type DraftProps } from "./formula";
import katex from "katex";

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

function issue(raw: string) {
  try {
    katex.renderToString(raw, {
      throwOnError: true,
      trust: false,
      maxSize: 10,
      maxExpand: 500,
      strict: "ignore",
    });
    return "";
  } catch (error) {
    const { position } = error as { position?: number };
    const before = raw.slice(0, position ?? 0).split("\n");
    return (
      "第 " +
      before.length +
      " 行，第 " +
      (before.at(-1)!.length + 1) +
      " 列附近无法排版。请检查命令或括号，可保留原始源码。"
    );
  }
}

export default function MathDraft({
  raw,
  mode: initial,
  inline,
  m,
  finish,
  separate,
}: DraftProps) {
  const root = useRef<HTMLDivElement>(null),
    host = useRef<HTMLDivElement>(null);
  const [mode, change] = useState(initial),
    [value, show] = useState(raw);
  const draft = useRef(raw),
    done = useRef(false),
    composing = useRef(false);
  const field = useRef<MathfieldElement | null>(null);
  const code = useRef<EditorView | null>(null);
  function update(text: string) {
    draft.current = text;
    show(text);
  }
  function end(save: boolean, focus = true) {
    if (done.current || composing.current) return;
    done.current = true;
    finish(save ? draft.current : null, focus);
  }
  useLayoutEffect(() => {
    const panel = root.current!;
    const leave = () => {
      if (composing.current) return false;
      end(true, false);
      return true;
    };
    m.finishFormula = leave;
    const outside = (event: PointerEvent) => {
      if (!event.composedPath().includes(panel)) leave();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      if (m.finishFormula === leave) m.finishFormula = undefined;
    };
  }, []);
  useLayoutEffect(() => {
    const el = host.current!;
    if (mode === "source") {
      const view = new EditorView({
        parent: el,
        state: EditorState.create({
          doc: draft.current,
          extensions: [
            EditorState.lineSeparator.of(
              draft.current.includes("\r\n") ? "\r\n" : "\n",
            ),
            EditorView.lineWrapping,
            lineNumbers(),
            history(),
            StreamLanguage.define(stexMath),
            syntaxHighlighting(defaultHighlightStyle),
            EditorView.contentAttributes.of({
              "aria-label": "LaTeX 源码",
              spellcheck: "false",
            }),
            keymap.of([...historyKeymap, ...defaultKeymap]),
            EditorView.updateListener.of((e) => {
              if (e.docChanged) update(e.state.sliceDoc());
            }),
          ],
        }),
      });
      code.current = view;
      view.focus();
      return () => {
        view.destroy();
        code.current = null;
      };
    }
    const mf = new MathfieldElement();
    field.current = mf;
    el.append(mf);
    mf.setAttribute("aria-label", "可视化公式");
    mf.mathVirtualKeyboardPolicy = "manual";
    mf.inlineShortcuts = {};
    mf.smartMode = false;
    mf.menuItems = [];
    try {
      mf.setValue(draft.current, { silenceNotifications: true });
    } catch {
      change("source");
    }
    const onInput = () => {
      update(mf.getValue("latex"));
    };
    mf.addEventListener("input", onInput);
    mf.focus();
    return () => {
      mf.removeEventListener("input", onInput);
      mf.remove();
      field.current = null;
    };
  }, [mode]);
  const problem = issue(value);
  return (
    <div
      className="math-draft"
      ref={root}
      role="group"
      aria-label={inline ? "编辑行内公式" : "编辑独立公式"}
      onCompositionStartCapture={() => (composing.current = true)}
      onCompositionEndCapture={() => (composing.current = false)}
      onKeyDownCapture={(e) => {
        if (
          e.nativeEvent.isComposing ||
          composing.current ||
          e.target instanceof HTMLButtonElement
        )
          return;
        if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
          e.preventDefault();
          e.stopPropagation();
          end(e.key === "Enter");
        }
      }}
    >
      <div className="math-tabs">
        <button
          aria-pressed={mode === "visual"}
          onClick={() => change("visual")}
        >
          可视化
        </button>
        <button
          aria-pressed={mode === "source"}
          onClick={() => change("source")}
        >
          LaTeX 源码
        </button>
        {separate && (
          <button disabled={value !== raw} onClick={separate}>
            转独立公式
          </button>
        )}
        <span className="end">{inline ? "行内" : "独立块"}</span>
      </div>
      <div className="math-input" ref={host} />
      {mode === "source" ? (
        <Preview raw={value} />
      ) : (
        <pre className="math-raw">{value}</pre>
      )}
      {problem && <div role="alert">{problem}</div>}
      <div className="math-actions">
        <small>Enter 确认　Esc 取消</small>
        <button className="end cancel-math" onClick={() => end(false)}>
          取消
        </button>
        <button className="confirm-math" onClick={() => end(true)}>
          {problem ? "保留源码" : "确认"}
        </button>
      </div>
    </div>
  );
}
