import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorView } from "@tiptap/pm/view";
import { EditorState } from "@tiptap/pm/state";
import { history, undo, redo } from "@tiptap/pm/history";
import { keymap } from "@tiptap/pm/keymap";
import katex from "katex";
import "katex/dist/katex.min.css";
import "./style.css";
import { Model, type Block, type Entry, type Kind } from "./model";
const schema = getSchema([StarterKit]);
const names = {
  paragraph: "正文",
  heading: "标题",
  python: "Python",
  formula: "LaTeX",
};
function TextBlock({
  block,
  change,
  save,
  add,
}: {
  block: Block;
  change: (s: string) => void;
  save: () => void;
  add: () => void;
}) {
  const panes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const views: EditorView[] = [];
    const p = schema.node(
      "paragraph",
      null,
      block.text ? [schema.text(block.text)] : [],
    );
    const state = EditorState.create({
      doc: schema.node("doc", null, [p]),
      plugins: [
        history(),
        keymap({
          "Mod-z": undo,
          "Mod-y": redo,
          "Mod-Shift-z": redo,
          "Mod-s": () => {
            void save();
            return true;
          },
          Enter: () => {
            add();
            return true;
          },
        }),
      ],
    });
    for (const el of panes.current!.children) {
      const view: EditorView = new EditorView(el, {
        handlePaste(view, event) {
          const plain = event.clipboardData?.getData("text/plain");
          if (!plain) return false;
          view.dispatch(view.state.tr.insertText(plain));
          return true;
        },
        state,
        dispatchTransaction(tr) {
          if (
            tr.doc.childCount !== 1 ||
            tr.doc.firstChild?.type.name !== "paragraph" ||
            tr.doc.firstChild.content.content.some(
              (n) => !n.isText || n.marks.length,
            )
          )
            return;
          const next = view.state.apply(tr);
          for (const other of views) {
            if (other === view) other.updateState(next);
            else if (tr.docChanged) {
              const selection = other.state.selection.map(next.doc, tr.mapping);
              other.updateState(next.apply(next.tr.setSelection(selection)));
            }
          }
          if (tr.docChanged) change(next.doc.textContent);
        },
      });
      views.push(view);
    }
    return () => views.forEach((v) => v.destroy());
  }, [block.id]);
  return (
    <div ref={panes} className="panes">
      <div />
      <div />
    </div>
  );
}
function Source({ model: m, b }: { model: Model; b: Block }) {
  const math = useRef<HTMLDivElement>(null);
  const [result, show] = useState("");
  useEffect(() => {
    if (math.current)
      katex.render(b.text, math.current, {
        throwOnError: false,
        displayMode: true,
        trust: false,
        maxSize: 10,
      });
  }, [b.text]);
  async function run() {
    if (!(await m.flush())) return;
    const id = m.doc.id;
    show("运行中…");
    try {
      show(await window.notes.run(id, b.text));
      if (m.doc.id === id) await m.flush();
    } catch {
      show("运行失败，请检查 Python 环境或会话");
    }
  }
  return (
    <>
      {b.kind === "python" && (
        <button className="run" onClick={run}>
          在本机运行
        </button>
      )}
      <textarea
        aria-label={names[b.kind]}
        spellCheck={false}
        value={b.text}
        onChange={(e) => m.edit(b, e.target.value)}
      />
      {b.kind === "python" ? <pre>{result}</pre> : <div ref={math} />}
    </>
  );
}
function Tree({ m }: { m: Model }) {
  const byParent = new Map<string, Entry[]>();
  for (const d of m.docs) {
    if (!byParent.has(d.parent)) byParent.set(d.parent, []);
    byParent.get(d.parent)!.push(d);
  }
  function branch(parent: string): React.ReactNode {
    return byParent.get(parent)?.map((d) => (
      <div key={d.id}>
        <button
          data-doc={d.id}
          aria-current={d.id === m.doc.id}
          onClick={() => m.open(d.id)}
        >
          {d.title}
        </button>
        <div className="children">{branch(d.id)}</div>
      </div>
    ));
  }
  return (
    <aside>
      <strong>Luskvel</strong>
      <p>本地笔记</p>
      <button id="new" onClick={() => m.create("")}>
        ＋ 新建文档
      </button>
      <nav>{branch("")}</nav>
    </aside>
  );
}
function Editor({ model: m }: { model: Model }) {
  const [, render] = useState(0);
  useEffect(() => {
    m.render = () => render((n) => n + 1);
    const drain = window.notes.onDrain(
      () => m.drain(),
      () => m.resume(),
    );
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!e.isComposing) void m.flush();
      }
    };
    window.addEventListener("keydown", key, true);
    const off = window.notes.subscribe(() => void m.refresh());
    return () => {
      off();
      drain();
      window.removeEventListener("keydown", key, true);
      m.render = () => {};
    };
  }, [m]);
  const d = m.doc;
  const siblings = m.docs.filter((x) => x.parent === d.parent);
  const index = siblings.findIndex((x) => x.id === d.id);
  const choices = m.docs
    .filter((x) => x.id !== d.id)
    .map((x) => (
      <option key={x.id} value={x.id}>
        {x.title}
      </option>
    ));
  return (
    <div
      className="layout"
      inert={m.locked || m.draining}
      onCompositionStartCapture={() => m.composition(true)}
      onCompositionEndCapture={() => m.composition(false)}
    >
      <Tree m={m} />
      <main>
        <header>
          <span role="status">{m.status}</span>
          <button className="primary" id="save" onClick={() => m.flush()}>
            {m.status.includes("保存失败") ? "重试保存" : "保存"}
          </button>
        </header>
        <input
          className="title"
          aria-label="文档标题"
          maxLength={200}
          value={d.title}
          onChange={(e) => m.rename(e.target.value)}
        />
        <div className="tools">
          <button id="child" onClick={() => m.create(d.id)}>
            ＋ 子文档
          </button>
          <button
            disabled={index <= 0}
            onClick={() => m.moveDoc(d.parent, index - 1)}
          >
            文档上移
          </button>
          <button
            disabled={index >= siblings.length - 1}
            onClick={() => m.moveDoc(d.parent, index + 1)}
          >
            文档下移
          </button>
          <select
            aria-label="更改上级"
            value={d.parent}
            onChange={(e) => m.moveDoc(e.target.value, 0)}
          >
            <option value="">笔记本根目录</option>
            {choices}
          </select>
        </div>
        <div className="legend">正文左右同步编辑</div>
        {d.blocks.map((b, i) => (
          <section className={b.kind} key={b.id} data-block={b.id}>
            <div className="tools">
              <b>{names[b.kind]}</b>
              <button
                aria-label="块上移"
                disabled={!i}
                onClick={() => m.shift(i, -1)}
              >
                ↑
              </button>
              <button
                aria-label="块下移"
                disabled={i === d.blocks.length - 1}
                onClick={() => m.shift(i, 1)}
              >
                ↓
              </button>
              <select
                aria-label="移动块"
                value=""
                onChange={(e) => m.moveBlock(b, e.target.value)}
              >
                <option value="" disabled>
                  移动到…
                </option>
                {choices}
              </select>
            </div>
            {b.kind === "paragraph" || b.kind === "heading" ? (
              <TextBlock
                block={b}
                change={(v) => m.edit(b, v)}
                save={() => m.flush()}
                add={() => m.add("paragraph", b.id)}
              />
            ) : (
              <Source model={m} b={b} />
            )}
          </section>
        ))}
        <footer>
          {(Object.keys(names) as Kind[]).map((kind) => (
            <button key={kind} data-add={kind} onClick={() => m.add(kind)}>
              ＋ {names[kind]}
            </button>
          ))}
        </footer>
      </main>
    </div>
  );
}
const root = createRoot(document.getElementById("root")!);
Model.start()
  .then((model) => root.render(<Editor model={model} />))
  .catch(() =>
    root.render("打开失败，请检查工作空间是否被占用或原库能否读取。"),
  );
