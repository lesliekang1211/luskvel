import { Diagrams } from "./diagrams";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Schema, type Node as PMNode } from "@tiptap/pm/model";
import { EditorView } from "@tiptap/pm/view";
import { EditorState, TextSelection, type Command } from "@tiptap/pm/state";
import { history, undo, redo } from "@tiptap/pm/history";
import { keymap } from "@tiptap/pm/keymap";
import {
  baseKeymap,
  setBlockType,
  toggleMark,
  wrapIn,
  chainCommands,
  lift,
} from "@tiptap/pm/commands";
import {
  wrapInList,
  sinkListItem,
  liftListItem,
  splitListItem,
} from "@tiptap/pm/schema-list";
import {
  inputRules,
  wrappingInputRule,
  textblockTypeInputRule,
} from "@tiptap/pm/inputrules";
import {
  tableNodes,
  tableEditing,
  columnResizing,
  addColumnAfter,
  addRowAfter,
  mergeCells,
  splitCell,
  deleteTable,
  goToNextCell,
} from "@tiptap/pm/tables";
import type { Block, Model } from "./model";
import { FormulaEditor, inlineDOM } from "./formula";
import { closeHistory } from "@tiptap/pm/history";
import { NodeSelection } from "@tiptap/pm/state";
const base = getSchema([StarterKit]);
const extra = tableNodes({
  tableGroup: "block",
  cellContent: "paragraph+",
  cellAttributes: {},
});
const para = base.spec.nodes.get("paragraph")!;
const schema = new Schema({
  nodes: base.spec.nodes
    .update("codeBlock", {
      ...base.spec.nodes.get("codeBlock")!,
      toDOM: (node) =>
        node.attrs.language === "mermaid"
          ? ["pre", { class: "mermaid-source" }, 0]
          : base.spec.nodes.get("codeBlock")!.toDOM!(node),
    })
    .update("paragraph", {
      ...para,
      attrs: { align: { default: "left" } },
      toDOM: (v) => ["p", { class: "align-" + v.attrs.align }, 0],
    })
    .append(extra)
    .append({
      inlineMath: {
        group: "inline",
        inline: true,
        atom: true,
        selectable: true,
        attrs: { rawLatex: { validate: "string" } },
        toDOM: (node) => inlineDOM(node.attrs.rawLatex),
        leafText: (node) => "$" + node.attrs.rawLatex + "$",
      },
      columns: {
        group: "block",
        content: "column column",
        toDOM: () => ["div", { class: "columns" }, 0],
      },
      column: { content: "paragraph+", toDOM: () => ["div", {}, 0] },
      todo: {
        group: "block",
        content: "inline*",
        attrs: { done: { default: false } },
        toDOM: (n) => [
          "p",
          { class: "todo", "data-done": String(n.attrs.done) },
          0,
        ],
      },
    }),
  marks: base.spec.marks.append({
    highlight: { toDOM: () => ["mark", 0] },
    paint: {
      attrs: { tone: { default: "blue" } },
      toDOM: (m) => ["span", { class: "ink-" + m.attrs.tone }, 0],
    },
    font: {
      attrs: { family: { default: "serif" } },
      toDOM: (m) => ["span", { class: "type-" + m.attrs.family }, 0],
    },
    size: {
      attrs: { size: { default: "large" } },
      toDOM: (m) => ["span", { class: "type-" + m.attrs.size }, 0],
    },
  }),
});
const n = schema.nodes;
export const textOf = (d: PMNode) =>
  d.textBetween(0, d.content.size, "\n", (node) =>
    node.type === n.inlineMath ? "$" + node.attrs.rawLatex + "$" : "\n",
  );
function fromBlock(b: Block) {
  if (b.rich) {
    const d = schema.nodeFromJSON(JSON.parse(b.rich));
    d.check();
    return d;
  }
  return n.doc.create(
    null,
    n.paragraph.create(null, b.text ? schema.text(b.text) : undefined),
  );
}
const columns = () => n.columns.createAndFill()!;
const table = () =>
  n.table.create(
    null,
    Array.from({ length: 3 }, () =>
      n.table_row.create(
        null,
        Array.from({ length: 3 }, () => n.table_cell.createAndFill()!),
      ),
    ),
  );
const insert =
  (make: () => PMNode): Command =>
  (s, d) => {
    d?.(s.tr.replaceSelectionWith(make()).scrollIntoView());
    return true;
  };
const commands: Record<string, Command> = {
  左对齐: setBlockType(n.paragraph, { align: "left" }),
  居中: setBlockType(n.paragraph, { align: "center" }),
  右对齐: setBlockType(n.paragraph, { align: "right" }),
  撤销: undo,
  重做: redo,
  正文: setBlockType(n.paragraph),
  无序列表: wrapInList(n.bulletList),
  编号列表: wrapInList(n.orderedList),
  待办: setBlockType(n.todo),
  引用: wrapIn(n.blockquote),
  取消嵌套: lift,
  代码段: setBlockType(n.codeBlock),
  Mermaid: setBlockType(n.codeBlock, { language: "mermaid" }),
  分割线: insert(() => n.horizontalRule.create()),
  双栏: insert(columns),
  表格: insert(table),
  插入行: addRowAfter,
  插入列: addColumnAfter,
  合并单元格: mergeCells,
  拆分单元格: splitCell,
  删除表格: deleteTable,
  加粗: toggleMark(schema.marks.bold),
  斜体: toggleMark(schema.marks.italic),
  下划线: toggleMark(schema.marks.underline),
  删除线: toggleMark(schema.marks.strike),
  高亮: toggleMark(schema.marks.highlight),
  行内代码: toggleMark(schema.marks.code),
};
for (let level = 1; level <= 6; level++)
  commands["H" + level] = setBlockType(n.heading, { level });
for (const [label, mark, attrs] of [
  ["蓝色", "paint", { tone: "blue" }],
  ["绿色", "paint", { tone: "green" }],
  ["红色", "paint", { tone: "red" }],
  ["衬线", "font", { family: "serif" }],
  ["等宽", "font", { family: "mono" }],
  ["大号", "size", { size: "large" }],
  ["小号", "size", { size: "small" }],
] as const)
  commands[label] = toggleMark(schema.marks[mark], attrs);
const groups = new WeakMap<Block, Set<EditorView>>();
export const views = new Map<EditorView, Block>();
let current: EditorView | undefined;
function active() {
  return current && views.has(current) ? current : views.keys().next().value;
}
function run(label: string, m: Model) {
  const v = active();
  if (!v) return;
  const block = views.get(v)!;
  if (label === "行内公式") {
    v.dom.dispatchEvent(new Event("inline-math"));
    return;
  }
  const targets = m.chosen.size
    ? [...views]
        .filter(
          ([view, b]) => m.chosen.has(b.id) && !view.dom.closest(".mirror"),
        )
        .map(([view]) => view)
    : [v];
  if (label === "附件") {
    void m.structure(async () => {
      if (
        await window.notes.attach({
          id: m.doc.id,
          rev: m.doc.rev,
          block: block.id,
        })
      )
        await m.load(m.doc.id);
    });
    return;
  }
  if (label === "Python" || label === "公式") {
    void m.add(label === "Python" ? "python" : "formula", block.id);
    return;
  }
  let cmd = commands[label];
  if (label === "链接") {
    const url = window.prompt("输入 https 地址");
    if (!url || !/^https:\/\//i.test(url)) return;
    cmd = toggleMark(schema.marks.link, { href: url });
  }
  if (!cmd) return;
  for (const item of targets) {
    if (m.chosen.size)
      item.dispatch(
        item.state.tr.setSelection(
          TextSelection.between(
            item.state.doc.resolve(0),
            item.state.doc.resolve(item.state.doc.content.size),
          ),
        ),
      );
    if (!cmd(item.state, item.dispatch, item))
      m.report("请先选择适用的内容或表格单元格");
  }
  v.focus();
}
export function Rich({
  b,
  m,
  mirror = false,
  enabled = true,
}: {
  b: Block;
  m: Model;
  mirror?: boolean;
  enabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [draft, open] = useState<{
    view: EditorView;
    from: number;
    to: number;
    raw: string;
    doc: PMNode;
    exists: boolean;
  }>();
  function start(
    view: EditorView,
    from = view.state.selection.from,
    to = view.state.selection.to,
  ) {
    const doc = view.state.doc,
      node = doc.nodeAt(from);
    if (
      !doc.resolve(from).sameParent(doc.resolve(to)) ||
      doc.resolve(from).parent.type.spec.code
    )
      return;
    const exists =
      node?.type === n.inlineMath && (to === from + 1 || to === from);
    if (!exists && doc.slice(from, to).content.content.some((c) => !c.isText))
      return;
    open({
      view,
      from,
      to: exists ? from + 1 : to,
      raw: exists ? node!.attrs.rawLatex : doc.textBetween(from, to),
      doc,
      exists,
    });
  }
  function finish(value: string | null, focus: boolean) {
    if (!draft) return;
    const { view, from, to, raw, doc, exists } = draft;
    open(undefined);
    if (view.isDestroyed) return;
    if (
      value !== null &&
      (!exists || raw !== value) &&
      view.state.doc === doc &&
      (value || exists)
    ) {
      const tr = closeHistory(view.state.tr);
      if (value)
        tr.replaceWith(from, to, n.inlineMath.create({ rawLatex: value }));
      else tr.delete(from, to);
      tr.setSelection(TextSelection.create(tr.doc, from + (value ? 1 : 0)));
      view.dispatch(tr);
      view.dispatch(closeHistory(view.state.tr));
      void m.flush();
    }
    if (focus)
      requestAnimationFrame(() => {
        if (!view.isDestroyed) view.focus();
      });
  }
  function separate() {
    if (!draft || draft.view.state.doc !== draft.doc) return;
    const { from, to, raw, doc } = draft;
    const encode = (node: PMNode) => ({
      kind: b.kind,
      text: textOf(node),
      rich: JSON.stringify(node.toJSON()),
    });
    if (doc.childCount === 1 && doc.firstChild?.content.size === 1) {
      if (!confirm("将整段转为独立公式？已有引用会继续使用原块 ID。")) return;
      void m.convertFormula(b, { kind: "formula", text: raw });
      return;
    }
    const left = doc.cut(0, from),
      right = doc.cut(to);
    if (
      !confirm(
        "在此处拆分段落？前段保留原 ID，独立公式和剩余文字分别获得新的块 ID。",
      )
    )
      return;
    const rest: Omit<Block, "id">[] = [{ kind: "formula", text: raw }];
    if (right.firstChild?.content.size || right.childCount > 1)
      rest.push({ ...encode(right), kind: "paragraph" });
    void m.convertFormula(b, encode(left), rest);
  }
  useLayoutEffect(() => {
    const peers = groups.get(b) ?? new Set<EditorView>();
    groups.set(b, peers);
    const state =
      peers.values().next().value?.state ??
      EditorState.create({
        doc: fromBlock(b),
        plugins: [
          history(),
          columnResizing(),
          inputRules({
            rules: [
              wrappingInputRule(/^\s*([-+*])\s$/, n.bulletList),
              wrappingInputRule(/^\s*1\.\s$/, n.orderedList),
              wrappingInputRule(/^>\s$/, n.blockquote),
              textblockTypeInputRule(/^(#{1,6})\s$/, n.heading, (match) => ({
                level: match[1].length,
              })),
              textblockTypeInputRule(/^\[ \] $/, n.todo),
              textblockTypeInputRule(/^``` $/, n.codeBlock),
            ],
          }),
          keymap({
            "Mod-z": undo,
            "Mod-y": redo,
            "Mod-Shift-z": redo,
            "Mod-b": commands.加粗,
            "Mod-i": commands.斜体,
            "Mod-u": commands.下划线,
            Tab: chainCommands(goToNextCell(1), sinkListItem(n.listItem)),
            "Shift-Tab": chainCommands(
              goToNextCell(-1),
              liftListItem(n.listItem),
            ),
            Enter: chainCommands(splitListItem(n.listItem), (state) => {
              if (
                state.doc.childCount > 1 ||
                !["paragraph", "heading"].includes(
                  state.doc.firstChild?.type.name ?? "",
                )
              )
                return false;
              void m.add("paragraph", b.id);
              return true;
            }),
          }),
          keymap(baseKeymap),
          tableEditing(),
        ],
      });
    const view: EditorView = new EditorView(ref.current!, {
      state,
      attributes: {
        role: "textbox",
        "aria-label":
          (b.kind === "paragraph" ? "正文" : "标题") +
          (mirror ? " · 同步栏" : " · 主栏"),
        "data-placeholder": b.kind === "heading" ? "输入标题" : "开始写作…",
      },
      handleDOMEvents: {
        focus: () => {
          current = view;
          return false;
        },
      },
      handleClickOn: (v, pos, node, at, event) => {
        if (
          node.type === n.todo &&
          event.clientX - v.coordsAtPos(at + 1).left < 0
        ) {
          v.dispatch(
            v.state.tr.setNodeMarkup(at, undefined, { done: !node.attrs.done }),
          );
          return true;
        }
        return false;
      },
      handlePaste(v, event) {
        const file = event.clipboardData?.files[0];
        if (file?.type === "image/png") {
          void m.structure(async () => {
            await window.notes.pasteImage({
              id: m.doc.id,
              rev: m.doc.rev,
              block: b.id,
              bytes: new Uint8Array(await file.arrayBuffer()),
            });
            await m.load(m.doc.id);
          });
          return true;
        }
        const plain = event.clipboardData?.getData("text/plain");
        if (plain) v.dispatch(v.state.tr.insertText(plain));
        return true;
      },
      handleKeyDown(v, e) {
        if (
          !e.isComposing &&
          e.key === "Enter" &&
          v.state.selection instanceof NodeSelection &&
          v.state.selection.node.type === n.inlineMath
        ) {
          start(v);
          return true;
        }
        if (
          !e.isComposing &&
          e.key === "/" &&
          v.state.selection.$from.parent.content.size === 0
        ) {
          current = v;
          window.dispatchEvent(new Event("insert-menu"));
          return true;
        }
        return false;
      },
      handleTextInput(v, from, to, text) {
        if (
          v.composing ||
          v.state.selection.$from.parent.type.spec.code ||
          !text.endsWith("$")
        )
          return false;
        const p = v.state.doc.resolve(from),
          prefix = p.parent.textBetween(0, p.parentOffset, "", "\uFFFC") + text;
        if (prefix === "$$") {
          v.dispatch(v.state.tr.delete(p.start(), to));
          void m.add("formula", b.id);
          return true;
        }
        const found = prefix.match(/(?<!\\)\$([^$\n\uFFFC]+)\$$/);
        if (!found) return false;
        const begin = from + text.length - found[0].length;
        const tr = closeHistory(v.state.tr);
        if (begin > from) tr.insertText(text.slice(0, begin - from), from, to);
        tr.replaceWith(
          begin,
          Math.max(begin, to),
          n.inlineMath.create({ rawLatex: found[1] }),
        );
        v.dispatch(tr);
        return true;
      },
      dispatchTransaction(tr) {
        const applied = view.state.applyTransaction(tr),
          next = applied.state;
        view.updateState(next);
        if (applied.transactions.some((x) => x.docChanged)) {
          for (const other of peers)
            if (other !== view) {
              let selection = other.state.selection;
              for (const step of applied.transactions)
                selection = selection.map(step.doc, step.mapping);
              other.updateState(next.apply(next.tr.setSelection(selection)));
            }
          const first = next.doc.firstChild;
          b.rich =
            next.doc.childCount === 1 &&
            first?.type === n.paragraph &&
            first.attrs.align === "left" &&
            first.content.content.every((x) => x.isText && !x.marks.length)
              ? undefined
              : JSON.stringify(next.doc.toJSON());
          if (first?.type === n.heading) b.kind = "heading";
          else if (tr.before.firstChild?.type === n.heading)
            b.kind = "paragraph";
          m.edit(b, textOf(next.doc));
        }
      },
    });
    peers.add(view);
    views.set(view, b);
    view.dom.addEventListener("inline-math", () => start(view));
    view.dom.addEventListener("dblclick", (event) => {
      const el = (event.target as Element).closest(".inline-equation");
      if (!el) return;
      const parent = el.parentNode!;
      const at = view.posAtDOM(
        parent,
        Array.from(parent.childNodes).indexOf(el),
      );
      start(view, at, at + 1);
    });
    return () => {
      peers.delete(view);
      views.delete(view);
      view.destroy();
    };
  }, [b, b.id, m]);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(".ProseMirror");
    if (el) el.tabIndex = enabled ? 0 : -1;
  }, [enabled, b.id]);
  return (
    <>
      <div className="panes">
        <div ref={ref} />
      </div>
      {enabled && b.rich?.includes('"mermaid"') && <Diagrams source={b.rich} />}
      {draft && (
        <div className="inline-draft">
          <FormulaEditor
            m={m}
            raw={draft.raw}
            inline
            mode="visual"
            finish={finish}
            separate={
              draft.exists &&
              draft.doc.firstChild?.isTextblock &&
              draft.doc.childCount === 1
                ? separate
                : undefined
            }
          />
        </div>
      )}
    </>
  );
}
export function Tools({ m }: { m: Model }) {
  const [bindings, bind] = useState<Record<string, string>>(() =>
    JSON.parse(localStorage.getItem("shortcuts") ?? "{}"),
  );
  const [custom, choose] = useState("高亮");
  const [warning, warn] = useState("");
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        !e.ctrlKey ||
        !e.altKey ||
        e.shiftKey ||
        !document.activeElement?.closest(".ProseMirror")
      )
        return;
      const label = bindings[e.code];
      if (label) {
        e.preventDefault();
        run(label, m);
      }
    };
    window.addEventListener("keydown", handle, true);
    return () => window.removeEventListener("keydown", handle, true);
  }, [bindings, m]);
  const [menu, show] = useState(false),
    [query, filter] = useState(""),
    [float, pos] = useState<number[]>(),
    [hide, setHide] = useState(localStorage.getItem("hideTools") === "1"),
    [bubble, setBubble] = useState(localStorage.getItem("hideBubble") !== "1");
  useEffect(() => {
    const insert = () => {
      filter("");
      show(true);
    };
    const select = () => {
      const s = getSelection();
      const r = s?.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null;
      pos(
        s &&
          !s.isCollapsed &&
          s.anchorNode?.parentElement?.closest(".ProseMirror") &&
          r
          ? [
              Math.min(innerWidth - 273, Math.max(8, r.left)),
              Math.max(5, r.top - 42),
            ]
          : undefined,
      );
    };
    window.addEventListener("insert-menu", insert);
    document.addEventListener("selectionchange", select);
    return () => {
      window.removeEventListener("insert-menu", insert);
      document.removeEventListener("selectionchange", select);
    };
  }, []);
  const button = (label: string, value = label) => (
    <button
      key={label}
      aria-label={label}
      title={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        show(false);
        run(label, m);
      }}
    >
      {value}
    </button>
  );
  const options = [
    "行内公式",
    ...Object.keys(commands),
    "链接",
    "公式",
    "Python",
    "附件",
  ].filter((x) => x.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <div className="formatbar">
        <button
          aria-label="切换编辑栏"
          title="切换编辑栏"
          onClick={() => {
            localStorage.setItem("hideTools", hide ? "0" : "1");
            setHide(!hide);
          }}
        >
          {hide ? "显示编辑栏" : "Aa"}
        </button>
        {!hide && (
          <>
            {button("撤销", "↶")}
            {button("重做", "↷")}
            <select
              aria-label="段落格式"
              value=""
              onChange={(e) => run(e.target.value, m)}
            >
              <option value="" disabled>
                段落
              </option>
              {[
                "正文",
                "H1",
                "H2",
                "H3",
                "H4",
                "H5",
                "H6",
                "引用",
                "代码段",
                "Mermaid",
                "分割线",
                "双栏",
              ].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            {button("加粗", "B")}
            {button("斜体", "I")}
            {button("下划线", "U")}
            {button("高亮")}
            <select
              aria-label="字体和颜色"
              value=""
              onChange={(e) => run(e.target.value, m)}
            >
              <option value="" disabled>
                样式
              </option>
              {[
                "等宽",
                "衬线",
                "大号",
                "小号",
                "蓝色",
                "绿色",
                "红色",
                "行内代码",
                "删除线",
                "链接",
              ].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            {button("无序列表", "列表")}
            {button("待办")}
            {button("表格")}
            {button("公式")}
            {button("行内公式", "$x$")}
            {button("Python")}
            {button("附件")}
            <button
              onClick={() => {
                filter("");
                show(true);
              }}
            >
              更多 /
            </button>
            <button
              aria-pressed={bubble}
              onClick={() => {
                localStorage.setItem("hideBubble", bubble ? "1" : "0");
                setBubble(!bubble);
              }}
            >
              浮栏
            </button>
          </>
        )}
        {m.chosen.size > 0 && (
          <button
            onClick={() => {
              m.chosen.clear();
              m.render();
            }}
          >
            取消多选 · {m.chosen.size}
          </button>
        )}
      </div>
      {menu && (
        <div
          className="tool-menu popup"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              show(false);
              active()?.focus();
            }
            if (e.key === "Enter" && options[0]) {
              show(false);
              run(options[0], m);
            }
          }}
        >
          <input
            autoFocus
            placeholder="搜索编辑命令"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          <button
            onClick={() => {
              show(false);
              active()?.focus();
            }}
          >
            关闭
          </button>
          <details>
            <summary>自定义快捷键</summary>
            <select
              aria-label="快捷键命令"
              value={custom}
              onChange={(e) => {
                choose(e.target.value);
                warn("");
              }}
            >
              {Object.keys(commands).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <input
              aria-label="设置快捷键"
              placeholder="按 Ctrl + Alt + 字母"
              readOnly
              value={
                Object.entries(bindings)
                  .find(([, v]) => v === custom)?.[0]
                  .replace("Key", "Ctrl + Alt + ") ?? ""
              }
              onKeyDown={(e) => {
                if (e.key === "Tab" || e.key === "Escape") return;
                e.preventDefault();
                e.stopPropagation();
                if (!e.code.startsWith("Key") && e.key !== "Backspace") return;
                if (
                  e.key !== "Backspace" &&
                  (!e.ctrlKey || !e.altKey || e.shiftKey || e.metaKey)
                ) {
                  warn("请按 Ctrl + Alt + 字母，退格清除");
                  return;
                }
                if (bindings[e.code] && bindings[e.code] !== custom) {
                  warn("快捷键已分配给" + bindings[e.code]);
                  return;
                }
                const next = Object.fromEntries(
                  Object.entries(bindings).filter(([, v]) => v !== custom),
                );
                if (e.key !== "Backspace") next[e.code] = custom;
                bind(next);
                localStorage.setItem("shortcuts", JSON.stringify(next));
                warn("");
              }}
            />
            <span role="alert">{warning}</span>
          </details>
          {options.map((k) => button(k))}
        </div>
      )}
      {float && bubble && (
        <div className="bubble" style={{ left: float[0], top: float[1] }}>
          {button("加粗", "B")}
          {button("斜体", "I")}
          {button("下划线", "U")}
          {button("删除线", "S")}
          {button("高亮")}
          {button("链接")}
          {button("行内代码", "<>")}
          {button("行内公式", "$x$")}
        </div>
      )}
    </>
  );
}
