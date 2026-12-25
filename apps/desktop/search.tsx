import { useRef, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { TextSelection } from "@tiptap/pm/state";
import { tagIndex } from "./library";
import { views } from "./rich";
import { Action } from "./ui";
import type { Model, Edge } from "./model";
export type Query = {
  term: string;
  doc: string;
  type: string;
  regex: boolean;
  exact: boolean;
  since: number;
  until: number;
  rebuild: boolean;
  targets?: string[];
};
type Hit = {
  Doc: string;
  Block: string;
  Kind: string;
  Start: number;
  End: number;
  Before: string;
  After: string;
  Match: string;
  Rev: number;
};
export type Results = { Hits: Hit[]; More: boolean };
const types: Record<string, string> = {
  title: "标题",
  paragraph: "正文",
  heading: "章节",
  formula: "LaTeX",
  python: "Python",
  file: "附件",
};
function range(id: string, start: number, end: number) {
  const v = [...views].find(
    ([v, b]) => b.id === id && v.dom.closest(".primary"),
  )?.[0];
  if (!v) return;
  let offset = 0,
    first = true,
    from = 0,
    to = 0;
  v.state.doc.descendants((node, pos) => {
    if (node.isTextblock) {
      if (!first) offset++;
      first = false;
    }
    if (node.isText || node.isLeaf) {
      const math = node.type.name === "inlineMath";
      const len = node.isText
        ? node.text!.length
        : math
          ? node.attrs.rawLatex.length + 2
          : 1;
      if (math) {
        if (start < offset + len && end > offset) {
          from = pos;
          to = pos + 1;
        }
        offset += len;
        return;
      }
      if (start >= offset && start < offset + len) from = pos + start - offset;
      if (end > offset && end <= offset + len) to = pos + end - offset;
      offset += len;
    }
  });
  if (from && to) return { v, from, to };
}
export async function locate(m: Model, id: string, block: string, h?: Hit) {
  if (id !== m.doc.id) await m.open(id);
  if (id !== m.doc.id) return;
  requestAnimationFrame(() => {
    if (h && m.doc.rev !== h.Rev) {
      m.report("内容已更新，请重新查找");
      return;
    }
    const el = block
      ? document.getElementById("b-" + block)
      : document.querySelector<HTMLElement>(".title");
    if (!el) {
      m.report("定位目标已移动或删除");
      return;
    }
    if (el.hidden) {
      window.dispatchEvent(new Event("reveal-block"));
    }
    requestAnimationFrame(() => {
      el.scrollIntoView({ block: "center" });
      el.classList.add("located");
      setTimeout(() => el.classList.remove("located"), 2500);
      if (!h || h.Kind === "file") return;
      const r = range(block, h.Start, h.End);
      if (r) {
        r.v.dispatch(
          r.v.state.tr
            .setSelection(TextSelection.create(r.v.state.doc, r.from, r.to))
            .scrollIntoView(),
        );
        r.v.focus();
      } else {
        const input = block
          ? el.querySelector("textarea")
          : (el as HTMLInputElement);
        input?.setSelectionRange(h.Start, h.End);
        input?.focus();
        input?.setSelectionRange(h.Start, h.End);
      }
    });
  });
}
function replace(m: Model, hits: Hit[], replacement: string) {
  const jobs: (() => void)[] = [];
  for (const id of new Set(hits.map((h) => h.Block))) {
    const selected = hits.filter((h) => h.Block === id).reverse();
    const block = m.doc.blocks.find((b) => b.id === id);
    const view = [...views].find(
      ([v, b]) => b.id === id && v.dom.closest(".primary"),
    )?.[0];
    const tr = view?.state.tr;
    let text = block?.text ?? m.doc.title;
    for (const h of selected) {
      if (
        h.Rev !== m.doc.rev ||
        h.Doc !== m.doc.id ||
        h.Kind === "file" ||
        (!block && id)
      )
        throw Error();
      if (tr) {
        const r = range(id, h.Start, h.End);
        if (
          !r ||
          tr.doc.nodeAt(r.from)?.type.name === "inlineMath" ||
          !tr.doc.resolve(r.from).sameParent(tr.doc.resolve(r.to))
        )
          throw Error();
        tr.insertText(replacement, r.from, r.to);
      }
      text = text.slice(0, h.Start) + replacement + text.slice(h.End);
    }
    if ((!block && (!text.trim() || text.length > 200)) || text.length > 200000)
      throw Error();
    if (view && tr) jobs.push(() => view.dispatch(tr));
    else jobs.push(() => (block ? m.edit(block, text) : m.rename(text)));
  }
  jobs.forEach((f) => f());
}
export function SearchButton({ m }: { m: Model }) {
  const [open, set] = useState<"doc" | "all">();
  function start(local: boolean) {
    void m.structure(async () => set(local ? "doc" : "all"));
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.isComposing ||
        document.querySelector("dialog[open]") ||
        !e.ctrlKey ||
        !["f", "h"].includes(e.key.toLowerCase())
      )
        return;
      e.preventDefault();
      start(!e.shiftKey);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [m]);
  return (
    <>
      <Action
        id="search"
        icon="search"
        label="全文搜索 · Ctrl+Shift+F"
        size={19}
        onClick={() => start(false)}
      />
      {open &&
        createPortal(
          <Panel m={m} local={open === "doc"} close={() => set(undefined)} />,
          document.body,
        )}
    </>
  );
}
function Panel({
  m,
  local,
  close,
}: {
  m: Model;
  local: boolean;
  close: () => void;
}) {
  const [term, input] = useState(""),
    [doc, scope] = useState(local ? m.doc.id : ""),
    [type, kind] = useState(""),
    [regex, pattern] = useState(false),
    [exact, match] = useState(false),
    [day, date] = useState(""),
    [value, edit] = useState(""),
    [data, set] = useState<Results>(),
    [busy, wait] = useState(false),
    [message, say] = useState(""),
    [links, back] = useState<Edge[]>(),
    [tag, choose] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const seq = useRef(0);
  useEffect(() => {
    ref.current?.showModal();
    return () => {
      seq.current++;
      void window.notes.cancelSearch();
    };
  }, []);
  useEffect(() => {
    set(undefined);
    say("");
  }, [term, doc, type, regex, exact, day, tag]);
  const [tags, assign] = useState<Record<string, string[]>>({});
  useEffect(() => {
    window.notes
      .library("list")
      .then((x) => assign(tagIndex(x.Items)))
      .catch(() => say("标签读取失败"));
  }, []);
  const title = (id: string) => m.docs.find((d) => d.id === id)?.title;
  async function search(rebuild = false) {
    const token = ++seq.current;
    back(undefined);
    wait(true);
    say("");
    set(undefined);
    const date = new Date(day + "T00:00:00");
    try {
      const data = await window.notes.search({
        term,
        doc,
        type,
        regex,
        exact,
        since: day ? date.getTime() : 0,
        until: day ? date.setDate(date.getDate() + 1) : 0,
        rebuild,
        targets: tag ? tags[tag] : undefined,
      });
      if (token === seq.current) {
        set(data);
        say(
          (rebuild ? "索引已重建　" : "") +
            (term
              ? data.More
                ? "前 500 处，请缩小范围"
                : data.Hits.length + " 处命中"
              : ""),
        );
      }
    } catch {
      if (token === seq.current) say("查询失败，请检查正则表达式或缩小范围。");
    } finally {
      if (token === seq.current) wait(false);
    }
  }
  async function apply(hits: Hit[]) {
    if (!hits.length || !confirm("在当前文档替换 " + hits.length + " 处？"))
      return;
    try {
      replace(m, hits, value);
      if (await m.flush()) await search();
      else say("保存失败，请检查文档状态");
    } catch {
      say("无法替换，请检查版本、跨段范围或内容长度。");
    }
  }
  const editable =
    data?.Hits.filter((h) => h.Doc === m.doc.id && h.Kind !== "file") ?? [];
  return (
    <dialog
      className="journal results"
      aria-label="检索与替换"
      ref={ref}
      onClose={close}
    >
      <div className="jrow">
        <strong>检索与替换</strong>
        <button
          disabled={busy}
          onClick={async () => {
            const edges = await window.notes.edges(m.doc.id);
            back(edges.filter((e) => e.targetDoc === m.doc.id));
            say("");
          }}
        >
          当前文档反向链接
        </button>
        <button disabled={busy} onClick={() => search(true)}>
          重建索引
        </button>
        <Action className="end" label="关闭检索" icon="x" onClick={close} />
      </div>
      <fieldset disabled={busy}>
        <form
          className="jrow"
          onSubmit={(e) => {
            e.preventDefault();
            if (term) void search();
          }}
        >
          <input
            autoFocus
            aria-label="搜索内容"
            placeholder="查找标题、正文、代码、公式或附件名"
            maxLength={256}
            value={term}
            onChange={(e) => input(e.target.value)}
          />
          <label>
            <input
              type="checkbox"
              checked={regex}
              onChange={(e) => pattern(e.target.checked)}
            />{" "}
            正则
          </label>
          <label>
            <input
              type="checkbox"
              checked={exact}
              onChange={(e) => match(e.target.checked)}
            />{" "}
            区分大小写
          </label>
          <button className="commit" disabled={!term}>
            查找
          </button>
        </form>
        <div className="jrow">
          <select
            aria-label="查找范围"
            value={doc}
            onChange={(e) => scope(e.target.value)}
          >
            <option value="">全部本地笔记</option>
            {m.docs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
          <select
            aria-label="块类型"
            value={type}
            onChange={(e) => kind(e.target.value)}
          >
            <option value="">所有类型</option>
            {Object.entries(types).map(([id, v]) => (
              <option key={id} value={id}>
                {v}
              </option>
            ))}
          </select>
          {Object.keys(tags).length > 0 && (
            <select
              aria-label="标签"
              value={tag}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">所有标签</option>
              {Object.keys(tags).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          )}
          <label>
            文档创建日{" "}
            <input
              aria-label="文档创建日"
              type="date"
              min="1970-01-01"
              value={day}
              onChange={(e) => date(e.target.value)}
            />
          </label>
        </div>
        {doc === m.doc.id && (
          <div className="jrow">
            <input
              placeholder="替换为"
              aria-label="替换为"
              value={value}
              onChange={(e) => edit(e.target.value)}
            />
            <button
              disabled={!editable.length || data?.More}
              onClick={() => apply(editable)}
            >
              全部替换
            </button>
          </div>
        )}
      </fieldset>
      {busy ? (
        <button
          onClick={() => {
            seq.current++;
            wait(false);
            say("已取消");
            void window.notes.cancelSearch();
          }}
        >
          取消查询
        </button>
      ) : (
        <span role="status">{message}</span>
      )}
      <div className="hits">
        {links
          ? links.length
            ? links.map((e) => (
                <button
                  key={e.slot}
                  onClick={() => {
                    close();
                    void locate(m, e.sourceDoc, e.src);
                  }}
                >
                  {title(e.sourceDoc)} · {e.kind === "embed" ? "嵌入" : "引用"}
                </button>
              ))
            : "暂无反向链接"
          : data?.Hits.map((h, i) => (
              <div key={i} className="hit">
                <button
                  onClick={() => {
                    close();
                    void locate(m, h.Doc, h.Block, h);
                  }}
                >
                  <small>
                    {title(h.Doc)}　·　{types[h.Kind]}
                  </small>
                  <span>
                    {h.Before.replace(/\s+/g, " ").trimStart()}
                    <mark>{h.Match}</mark>
                    {h.After.replace(/\s+/g, " ").trimEnd()}
                  </span>
                </button>
                {doc === m.doc.id && h.Kind !== "file" && (
                  <button onClick={() => apply([h])}>替换</button>
                )}
              </div>
            ))}
      </div>
    </dialog>
  );
}
