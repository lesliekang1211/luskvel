import { lazy, Suspense, useRef, useState, useEffect } from "react";
import { Action, Icon } from "./ui";
import type { Model, Block } from "./model";
import "./formula.css";

export type DraftProps = {
  separate?: () => void;
  m: Model;
  raw: string;
  inline: boolean;
  mode: "visual" | "source";
  finish: (value: string | null, focus: boolean) => void;
};
const Draft = lazy(() => import("./math-draft"));
export function FormulaEditor(props: DraftProps) {
  return (
    <Suspense
      fallback={
        <div className="math-wait">
          正在加载本地公式编辑器…{" "}
          <button onClick={() => props.finish(null, true)}>取消</button>
        </div>
      }
    >
      <Draft {...props} />
    </Suspense>
  );
}

const draws = new WeakMap<HTMLElement, symbol>();
function draw(el: HTMLElement, raw: string, displayMode: boolean) {
  const token = Symbol();
  draws.set(el, token);
  el.textContent = raw || "双击输入公式";
  if (!raw) return;
  void import("./math-render")
    .then(({ renderMath }) => {
      if (draws.get(el) === token)
        el.replaceChildren(renderMath(raw, displayMode));
    })
    .catch(() => {
      if (draws.get(el) !== token) return;
      el.classList.add("math-fallback");
      el.title = "暂时无法排版，已保留原始 LaTeX";
    });
}
export function Preview({ raw }: { raw: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.classList.remove("math-fallback");
    el.removeAttribute("title");
    draw(el, raw, true);
  }, [raw]);
  return <div className="math" ref={ref} aria-label={raw || "空公式"} />;
}
export function inlineDOM(raw: string) {
  const span = document.createElement("span");
  span.className = "inline-equation";
  span.setAttribute("aria-label", "行内公式 " + raw);
  span.setAttribute("role", "math");
  span.dataset.latex = raw;
  draw(span, raw, false);
  return span;
}
const histories = new WeakMap<Block, { past: string[]; future: string[] }>();
export function Equation({ model: m, b }: { model: Model; b: Block }) {
  const [editor, set] = useState<"visual" | "source" | "quick">();
  const box = useRef<HTMLDivElement>(null);
  const undo = histories.get(b) ?? { past: [], future: [] };
  histories.set(b, undo);
  function restore(back: boolean) {
    const src = back ? undo.past : undo.future,
      dst = back ? undo.future : undo.past;
    if (!src.length) return;
    dst.push(b.text);
    m.edit(b, src.pop()!);
    void m.flush();
  }
  function finish(raw: string | null, focus: boolean) {
    if (raw !== null && raw !== b.text) {
      undo.past.push(b.text);
      if (undo.past.length > 80) undo.past.shift();
      undo.future = [];
      m.edit(b, raw);
      void m.flush();
    }
    set(undefined);
    if (focus)
      requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
  }
  function convert() {
    if (
      !confirm(
        "把独立公式转为行内公式？新段落沿用当前块 ID，已有引用仍指向这个段落。",
      )
    )
      return;
    const rawLatex = b.text;
    void m.convertFormula(b, {
      kind: "paragraph",
      text: "$" + rawLatex + "$",
      rich: JSON.stringify({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "inlineMath", attrs: { rawLatex } }],
          },
        ],
      }),
    });
  }
  return (
    <div
      className={"source equation" + (editor === "quick" ? "" : " preview")}
      ref={box}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target !== box.current || editor) return;
        if (e.ctrlKey && ["z", "y"].includes(e.key.toLowerCase())) {
          e.preventDefault();
          restore(e.key.toLowerCase() === "z" && !e.shiftKey);
        }
        if (e.key === "Enter") {
          e.preventDefault();
          set("visual");
        }
      }}
    >
      <div className="source-title">
        <Icon name="math" />
        LaTeX
        {!editor && (
          <>
            <span className="end" />
            {undo.past.length > 0 && (
              <button onClick={() => restore(true)}>撤销</button>
            )}
            {undo.future.length > 0 && (
              <button onClick={() => restore(false)}>重做</button>
            )}
            <button onClick={convert}>转行内</button>
            <button onClick={() => set("source")}>源码</button>
            <Action icon="pen" label="编辑公式" onClick={() => set("visual")}>
              编辑公式
            </Action>
          </>
        )}
        {editor === "quick" && (
          <button
            className="end"
            onClick={() => {
              set(undefined);
              void m.flush();
            }}
          >
            收起源码
          </button>
        )}
      </div>
      <textarea
        tabIndex={-1}
        rows={1}
        aria-label="LaTeX"
        spellCheck={false}
        value={b.text}
        onChange={(e) => m.edit(b, e.target.value)}
        onFocus={() => set("quick")}
      />
      {editor && editor !== "quick" ? (
        <FormulaEditor
          m={m}
          inline={false}
          mode={editor}
          raw={b.text}
          finish={finish}
        />
      ) : (
        <div onDoubleClick={() => set("visual")}>
          <Preview raw={b.text} />
        </div>
      )}
    </div>
  );
}
