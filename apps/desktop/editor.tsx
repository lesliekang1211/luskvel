import { useEffect, useMemo, useState, useRef, useContext } from "react";
import { createRoot } from "react-dom/client";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorView } from "@tiptap/pm/view";
import { EditorState } from "@tiptap/pm/state";
import { history, undo, redo } from "@tiptap/pm/history";
import { keymap } from "@tiptap/pm/keymap";
import katex from "katex";
import "katex/dist/katex.min.css";
import "./tokens.css";
import "./style.css";
import { Action, Icon, Logo, WindowControls } from "./ui";
import { directory, Workspace, names, glyphs, SplitMode } from "./workspace";
import { Model, type Block, type Kind } from "./model";
import { Relations, LinkTools, Links } from "./relations";
import "./reliability.css";
import { BlockActions } from "./timeline";
const schema = getSchema([StarterKit]);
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
  const split = useContext(SplitMode);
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
        attributes: {
          tabindex: views.length ? "-1" : "0",
          "aria-label":
            names[block.kind] + (views.length ? " · 同步栏" : " · 主栏"),
          role: "textbox",
          "aria-multiline": "true",
          "data-placeholder":
            block.kind === "heading" ? "输入标题" : "开始写作…",
        },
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
  useEffect(() => {
    const second = panes.current?.querySelector<HTMLElement>(
      ".mirror .ProseMirror",
    );
    if (second) second.tabIndex = split ? 0 : -1;
  }, [split, block.id]);
  return (
    <div ref={panes} className="panes">
      <div />
      <div className="mirror" aria-hidden={!split} />
    </div>
  );
}
function Source({ model: m, b }: { model: Model; b: Block }) {
  const math = useRef<HTMLDivElement>(null);
  const source = useRef<HTMLTextAreaElement>(null);
  const [expanded, expand] = useState(!b.text);
  const [result, show] = useState<{ text: string; code: string }>();
  const [running, busy] = useState(false);
  const [message, notify] = useState("");
  const python = b.kind === "python";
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
    if (running) return;
    const id = m.doc.id,
      code = b.text;
    busy(true);
    notify("");
    try {
      if (!(await m.flush()) || m.doc.id !== id) return;
      const text = await window.notes.run(id, code);
      if (text === "已取消" && result) notify("已取消，保留上次输出");
      else show({ text, code });
      if (m.doc.id === id) await m.flush();
    } catch {
      notify("运行失败，请检查 Python 环境或会话");
    } finally {
      busy(false);
    }
  }
  return (
    <div className={"source" + (!python && !expanded ? " preview" : "")}>
      <div className="source-title">
        <Icon name={glyphs[b.kind]} />
        {names[b.kind]}
        {!python && (
          <Action
            label={expanded ? "收起源码" : "编辑公式"}
            className="end"
            icon={expanded ? "up" : "pen"}
            aria-expanded={expanded}
            onClick={() => {
              if (!expanded) source.current?.focus({ preventScroll: true });
              expand(!expanded);
            }}
          >
            {expanded ? "收起源码" : "编辑公式"}
          </Action>
        )}
        {python && (
          <Action
            icon="play"
            label="在本机运行"
            className="run end"
            disabled={running}
            onClick={run}
          >
            {running ? "运行中…" : "在本机运行"}
          </Action>
        )}
      </div>
      <textarea
        ref={source}
        tabIndex={python || expanded ? 0 : -1}
        onFocus={() => {
          if (!python) expand(true);
        }}
        aria-label={names[b.kind]}
        rows={python ? 2 : 1}
        placeholder={python ? "输入 Python 代码" : "输入 LaTeX 公式"}
        spellCheck={false}
        value={b.text}
        onChange={(e) => m.edit(b, e.target.value)}
      />
      {python ? (
        <div className="output" aria-live="polite">
          <div>
            <Icon name="terminal" size={15} />
            运行输出
            <span>
              {running
                ? "等待本机结果"
                : message ||
                  (result?.text === "已取消"
                    ? ""
                    : result?.code !== undefined && result.code !== b.text
                      ? "代码已修改，显示上次结果"
                      : result
                        ? result.text
                          ? ""
                          : "无输出"
                        : "尚未运行")}
            </span>
          </div>
          <pre>{result?.text}</pre>
        </div>
      ) : (
        <div
          className="math"
          ref={math}
          onDoubleClick={() => source.current?.focus({ preventScroll: true })}
        />
      )}
    </div>
  );
}
function Handle({
  m,
  b,
  i,
  index,
}: {
  m: Model;
  b: Block;
  i: number;
  index: ReturnType<typeof directory>;
}) {
  const [shown, toggle] = useState(false);
  const id = "handle-" + b.id;
  return (
    <div className="handle">
      <Action
        icon="more"
        label={names[b.kind] + "块操作"}
        popoverTarget={id}
        aria-expanded={shown}
      />
      <div
        className="popup"
        id={id}
        popover="auto"
        onToggle={(e) => toggle(e.newState === "open")}
      >
        <strong>
          {names[b.kind]} · 第 {i + 1} 块
        </strong>
        <Action
          icon="up"
          label="块上移"
          disabled={!i}
          onClick={(e) => {
            e.currentTarget.parentElement?.hidePopover();
            void m.shift(i, -1);
          }}
        >
          块上移
        </Action>
        <Action
          icon="down"
          label="块下移"
          disabled={i === m.doc.blocks.length - 1}
          onClick={(e) => {
            e.currentTarget.parentElement?.hidePopover();
            void m.shift(i, 1);
          }}
        >
          块下移
        </Action>
        <label>
          移动到其他文档
          <select
            aria-label="移动块"
            value=""
            disabled={m.docs.length < 2}
            onChange={(e) => {
              e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
              void m.moveBlock(b, e.target.value);
            }}
          >
            <option disabled value="">
              {m.docs.length < 2 ? "暂无其他文档" : "选择目标文档"}
            </option>
            {(shown || m.docs.length <= 8) &&
              m.docs
                .filter((d) => d.id !== m.doc.id)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {index.label(d)}
                  </option>
                ))}
          </select>
        </label>
        <BlockActions m={m} b={b} />
        <strong>关联与复制</strong>
        <LinkTools m={m} b={b} />
        <strong>在下方插入</strong>
        <div className="insert">
          {(Object.keys(names) as Kind[]).map((kind) => (
            <Action
              key={kind}
              icon={glyphs[kind]}
              label={"在下方插入" + names[kind]}
              onClick={(e) => {
                e.currentTarget
                  .closest<HTMLElement>("[popover]")
                  ?.hidePopover();
                void m.add(kind, b.id);
              }}
            >
              {names[kind]}
            </Action>
          ))}
        </div>
      </div>
    </div>
  );
}
function Editor({ model: m }: { model: Model }) {
  const [, render] = useState(0);
  // Wait for React to remove inert and mount the new ProseMirror views.
  const focus = m.locked ? undefined : m.pendingFocus;
  useEffect(() => {
    if (!focus || focus !== m.pendingFocus) return;
    m.pendingFocus = undefined;
    focus();
  }, [m, focus]);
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
  const index = useMemo(() => directory(m.docs), [m.docs]);
  return (
    <Relations m={m}>
      <Workspace m={m} index={index}>
        {d.blocks.map((b, i) => (
          <section
            className={b.kind}
            key={b.id + ":" + m.generation}
            data-block={b.id}
            id={"b-" + b.id}
          >
            <Handle m={m} b={b} i={i} index={index} />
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
            <Links b={b} />
          </section>
        ))}
      </Workspace>
    </Relations>
  );
}
const root = createRoot(document.getElementById("root")!);
function Launch({ message }: { message: string }) {
  return (
    <>
      <header className="top">
        <div className="brand">
          <Logo />
          Luskvel
        </div>
        <div className="title-actions">
          <WindowControls />
        </div>
      </header>
      <article role="status">{message}</article>
    </>
  );
}
root.render(<Launch message="正在打开工作空间…" />);
Model.start()
  .then((model) => root.render(<Editor model={model} />))
  .catch(() =>
    root.render(
      <Launch message="打开失败，请检查工作空间是否被占用或原库能否读取。" />,
    ),
  );
