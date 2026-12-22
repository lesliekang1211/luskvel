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
type Note = { rev: number; blocks: string[] };
declare global {
  interface Window {
    notes: {
      open(): Promise<Note>;
      save(n: Note): Promise<number>;
      run(code: string): Promise<string>;
    };
  }
}
const schema = getSchema([StarterKit]);
function Progress() {
  const [tick, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((x) => (x + 1) % 100), 50);
    return () => clearInterval(id);
  }, []);
  return (
    <label>
      模拟进度 <progress value={tick} max={100} />
    </label>
  );
}
function Editor({ note }: { note: Note }) {
  const [status, statusTo] = useState("已打开");
  const [output, show] = useState("");
  const [code, setCode] = useState(note.blocks[1]),
    [tex, setTex] = useState(note.blocks[2]);
  const panes = useRef<HTMLDivElement>(null),
    math = useRef<HTMLDivElement>(null);
  const version = useRef(0),
    busy = useRef(false);
  function edit(i: number, value: string) {
    note.blocks[i] = value;
    version.current++;
    statusTo("未保存");
  }
  async function save() {
    if (busy.current) return;
    busy.current = true;
    const v = version.current;
    try {
      note.rev = await window.notes.save(note);
      if (v === version.current) statusTo("已保存 · " + note.rev);
    } catch {
      statusTo("保存失败，请保留本页并检查版本");
    } finally {
      busy.current = false;
    }
  }
  useEffect(() => {
    katex.render(tex, math.current!, {
      throwOnError: false,
      displayMode: true,
      trust: false,
      maxSize: 10,
    });
  }, [tex]);
  useEffect(() => {
    const views: EditorView[] = [];
    const p = schema.node(
      "paragraph",
      null,
      note.blocks[0] ? [schema.text(note.blocks[0])] : [],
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
          Enter: () => true,
        }),
      ],
    });
    for (const el of panes.current!.children) {
      const view: EditorView = new EditorView(el, {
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
          if (tr.docChanged) edit(0, next.doc.textContent);
        },
      });
      views.push(view);
    }
    return () => views.forEach((v) => v.destroy());
  }, [note]);
  return (
    <main>
      <header>
        <strong>Luskvel</strong>
        <Progress />
        <span>{status}</span>
        <button onClick={save}>保存</button>
      </header>
      <h1>光与能量</h1>
      <div ref={panes} className="panes">
        <section>正文 · 左</section>
        <section>正文 · 右</section>
      </div>
      <section>
        Python{" "}
        <button
          onClick={async () => {
            show("运行中…");
            try {
              show(await window.notes.run(code));
            } catch {
              show("运行失败，请检查 Python 环境");
            }
          }}
        >
          在本机运行
        </button>
        <textarea
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            edit(1, e.target.value);
          }}
        />
        <pre>{output}</pre>
      </section>
      <section>
        LaTeX
        <textarea
          value={tex}
          onChange={(e) => {
            setTex(e.target.value);
            edit(2, e.target.value);
          }}
        />
        <div ref={math} />
      </section>
    </main>
  );
}
const root = createRoot(document.getElementById("root")!);
window.notes
  .open()
  .then((note) => root.render(<Editor note={note} />))
  .catch(() => root.render("打开失败，原库已保留。"));
