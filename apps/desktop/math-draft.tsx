import { useLayoutEffect, useRef, useState } from "react";
import { MathfieldElement } from "mathlive";
import { issue } from "./math-render";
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
import { MathTools, expand } from "./math-tools";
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
      if (done.current) return true;
      if (composing.current) return false;
      if (draft.current !== raw && issue(draft.current)) {
        m.report("公式暂时无法排版，请先保留源码或取消修改");
        return false;
      }
      end(true, false);
      return true;
    };
    m.finishFormula = leave;
    const outside = (event: PointerEvent) => {
      if (!event.composedPath().includes(panel) && !leave()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const focusOutside = (event: FocusEvent) => {
      if (!event.composedPath().includes(panel) && !leave())
        panel.querySelector<HTMLElement>(".confirm-math")?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", focusOutside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", focusOutside, true);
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
      view.focus();
      return () => {
        view.destroy();
      };
    }
    const mf = new MathfieldElement();
    field.current = mf;
    el.append(mf);
    mf.setAttribute("aria-label", "可视化公式");
    mf.mathVirtualKeyboardPolicy = "manual";
    mf.defaultMode = inline ? "inline-math" : "math";
    mf.inlineShortcuts = {};
    mf.onInlineShortcut = () => "";
    mf.smartMode = false;
    mf.menuItems = [];
    try {
      mf.setValue(draft.current, { silenceNotifications: true });
    } catch {
      change("source");
    }
    const original = draft.current,
      initialVisual = mf.getValue("latex");
    const onInput = () => {
      const latex = mf.getValue("latex");
      update(latex === initialVisual ? original : latex);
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
          (e.target as HTMLElement).closest(".math-tools") ||
          e.target instanceof HTMLButtonElement
        )
          return;
        const mf = field.current;
        if (mf && e.target === mf && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const handled =
            (e.key === " " && expand(mf)) ||
            (e.key === "Tab" &&
              mf.getValue().includes("\\placeholder") &&
              mf.executeCommand(
                e.shiftKey
                  ? "moveToPreviousPlaceholder"
                  : "moveToNextPlaceholder",
              )) ||
            (e.key === "Enter" &&
              e.shiftKey &&
              mf.executeCommand("addRowAfter"));
          if (handled) {
            e.stopPropagation();
            e.preventDefault();
            return;
          }
        }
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
          <button
            disabled={value !== raw}
            title={
              value !== raw
                ? "请先确认修改，再拆出公式"
                : "将行内公式变为独立块"
            }
            onClick={separate}
          >
            转独立公式
          </button>
        )}
        <span className="end">{inline ? "行内" : "独立块"}</span>
      </div>
      {mode === "visual" && <MathTools field={field} raw={value} />}
      <div className="math-input" ref={host} />
      {mode === "source" ? (
        <Preview raw={value} />
      ) : (
        <pre className="math-raw">{value}</pre>
      )}
      {problem && <div role="alert">{problem}</div>}
      {!problem && value.includes("\\placeholder{}") && (
        <div className="math-tip">Tab 切换占位符，Shift + Tab 返回上一处。</div>
      )}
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
