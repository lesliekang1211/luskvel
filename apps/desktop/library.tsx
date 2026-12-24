import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Model, Block } from "./model";
import { Action } from "./ui";
import { locate } from "./search";
export type Item = {
  Key: string;
  Kind: string;
  Doc: string;
  Block: string;
  Label: string;
  Offset: number;
  Created: number;
};
export function tagIndex(items: Item[]) {
  const result: Record<string, string[]> = Object.create(null);
  for (const x of items.filter((x) => x.Kind === "tag" && x.Doc)) {
    const path = x.Label.split("/");
    for (let n = 1; n <= path.length; n++) {
      const key = path.slice(0, n).join("/");
      (result[key] ??= []).push(x.Block || x.Doc);
    }
  }
  return result;
}
export function Statistics({ blocks }: { blocks: Block[] }) {
  const text = blocks.map((b) => b.text).join("\n");
  const cn = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const en = text.match(/[a-z]+(?:['-][a-z]+)*/gi)?.length ?? 0;
  const mins = Math.ceil(cn / 400 + en / 200);
  return (
    <span
      className="end reading"
      title={"中文每分钟 400 字，英文每分钟 200 词，含代码与公式源码"}
    >
      {cn} 字 · {en} 词 · 约 {mins} 分钟
    </span>
  );
}
function visibleBlock() {
  const scroll = document.querySelector(".primary")!;
  const top = scroll.getBoundingClientRect().top;
  const item = [
    ...scroll.querySelectorAll<HTMLElement>("section[data-block]"),
  ].find((el) => el.getBoundingClientRect().bottom > top);
  return {
    Block: item?.dataset.block ?? "",
    Offset: item
      ? Math.max(0, Math.round(top - item.getBoundingClientRect().top))
      : 0,
  };
}
export function Library({ m }: { m: Model }) {
  const [open, set] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || e.isComposing || document.querySelector("dialog[open]"))
        return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        void m.navigate(e.key === "ArrowLeft");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [m]);
  return (
    <>
      <Action
        id="library"
        icon="star"
        label="收藏、标签与日记"
        size={19}
        onClick={() => void m.structure(async () => set(true))}
      />
      {open &&
        createPortal(<Panel m={m} close={() => set(false)} />, document.body)}
    </>
  );
}
function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
const sections = {
  star: "收藏",
  tag: "标签",
  bookmark: "书签",
  recent: "最近",
  day: "日记",
  template: "模板",
};
type Kind = keyof typeof sections;
function Panel({ m, close }: { m: Model; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, list] = useState<Item[]>([]),
    [tab, show] = useState<Kind>("star"),
    [label, input] = useState(""),
    [block, target] = useState(""),
    [day, date] = useState(today()),
    [warning, warn] = useState(""),
    [busy, lock] = useState(false),
    [path, filter] = useState("");
  const d = m.doc,
    anchor = visibleBlock();
  const blockName = (b: Block) => b.text.trim().slice(0, 36) || "空白块";
  const scope = block
    ? blockName(d.blocks.find((b) => b.id === block)!)
    : d.title;
  const tags = tagIndex(items);
  async function refresh() {
    list((await window.notes.library("list")).Items);
  }
  useEffect(() => {
    ref.current?.showModal();
    void refresh().catch(() => warn("读取失败"));
  }, []);
  async function act(op: string, args: Partial<Item>) {
    if (busy) return;
    warn("");
    lock(true);
    try {
      const r = await window.notes.library(op, args);
      if (r.Active) {
        await m.structure(async () => {
          await m.refresh();
          await m.load(r.Active);
          close();
        });
      } else {
        input("");
        await refresh();
      }
    } catch (e) {
      warn(
        String(e).includes("-32001")
          ? "此日日记仍在回收站，请先恢复。"
          : "操作失败，请检查名称、目标和可用空间。",
      );
    } finally {
      lock(false);
    }
  }
  function jump(x: Item) {
    close();
    void locate(m, x.Doc, x.Block).then(() => {
      if (x.Kind === "bookmark")
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const el = document.getElementById("b-" + x.Block),
              s = document.querySelector(".primary");
            if (el && s)
              s.scrollTop +=
                el.getBoundingClientRect().top -
                s.getBoundingClientRect().top +
                x.Offset;
          }),
        );
    });
  }
  const rows = items.filter(
    (x) =>
      x.Kind === tab &&
      (tab !== "tag" ||
        !path ||
        x.Label === path ||
        x.Label.startsWith(path + "/")),
  );
  return (
    <dialog
      ref={ref}
      className="journal results collection"
      aria-label="整理与导航"
      onClose={close}
    >
      <div className="jrow">
        <strong>整理与导航</strong>
        <Action label="关闭整理" className="end" icon="x" onClick={close} />
      </div>
      <fieldset disabled={busy}>
        <div className="jrow">
          {(Object.keys(sections) as Kind[]).map((k) => (
            <button
              key={k}
              data-kind={k}
              aria-pressed={k === tab}
              onClick={() => {
                show(k);
                input("");
                warn("");
              }}
            >
              {sections[k]}
            </button>
          ))}
        </div>
        {(tab === "star" || tab === "tag") && (
          <div className="jrow">
            <select
              aria-label="关联对象"
              value={block}
              onChange={(e) => target(e.target.value)}
            >
              <option value="">整篇 · {d.title}</option>
              {d.blocks.map((b, i) => (
                <option key={b.id} value={b.id}>
                  {i + 1} · {blockName(b)}
                </option>
              ))}
            </select>
            {tab === "tag" && (
              <input
                list="known-tags"
                aria-label="标签路径"
                placeholder="例如 物理/光学/干涉"
                maxLength={180}
                value={label}
                onChange={(e) => input(e.target.value)}
              />
            )}
            <button
              className="commit"
              disabled={tab === "tag" && !label.trim()}
              onClick={() =>
                act(tab, {
                  Doc: d.id,
                  Block: block,
                  Label: tab === "tag" ? label : scope.slice(0, 150),
                })
              }
            >
              {tab === "tag" ? "加入标签" : block ? "收藏此块" : "收藏文档"}
            </button>
          </div>
        )}
        {tab === "tag" && (
          <>
            <datalist id="known-tags">
              {Object.keys(tags).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </datalist>
            <div className="tagpaths">
              {["", ...Object.keys(tags).sort()].map((t) => (
                <button
                  key={t}
                  aria-pressed={path === t}
                  onClick={() => filter(t)}
                >
                  {t || "全部"}
                </button>
              ))}
            </div>
          </>
        )}
        {tab === "day" && (
          <div className="jrow">
            <input
              type="date"
              aria-label="日记日期"
              value={day}
              onChange={(e) => date(e.target.value)}
            />
            <button onClick={() => date(today())}>今天</button>
            <button
              className="commit"
              disabled={!day}
              onClick={() => act("day", { Label: day })}
            >
              打开日记
            </button>
          </div>
        )}
        {tab === "template" && (
          <>
            <div className="jrow">
              <input
                aria-label="模板名称"
                placeholder="模板名称"
                value={label}
                maxLength={160}
                onChange={(e) => input(e.target.value)}
              />
              <button
                className="commit"
                disabled={!label.trim()}
                onClick={() => act("template", { Doc: d.id, Label: label })}
              >
                将当前文档存为模板
              </button>
            </div>
            <p>
              复制排版、文本、公式和代码。附件与引用单独管理，代码不会自动执行。
            </p>
          </>
        )}
        {tab === "bookmark" && (
          <div className="jrow">
            <input
              aria-label="书签名称"
              placeholder="为当前阅读位置命名"
              maxLength={160}
              value={label}
              onChange={(e) => input(e.target.value)}
            />
            <button
              className="commit"
              disabled={!anchor.Block}
              onClick={() =>
                act("bookmark", {
                  Doc: d.id,
                  ...anchor,
                  Label: label || d.title.slice(0, 150),
                })
              }
            >
              保存阅读位置
            </button>
          </div>
        )}
        {warning && <p role="alert">{warning}</p>}
        <div className="hits">
          {rows.map((x) => (
            <div className="hit" key={x.Key}>
              <button
                disabled={!x.Doc && tab !== "template"}
                onClick={() =>
                  tab === "template"
                    ? act("apply", { Key: x.Key, Label: x.Label + " · 副本" })
                    : jump(x)
                }
              >
                <small>
                  {tab === "template"
                    ? "从模板新建"
                    : x.Block
                      ? "内容块"
                      : "文档"}
                  　·　{new Date(x.Created).toLocaleDateString()}
                </small>
                <span>
                  {tab === "template"
                    ? x.Label
                    : (m.docs.find((v) => v.id === x.Doc)?.title ??
                        "目标不可用") +
                      (x.Label && tab !== "day" && (tab !== "star" || x.Block)
                        ? "　·　" + x.Label
                        : "")}
                </span>
              </button>
              {tab !== "recent" && tab !== "day" && (
                <button
                  onClick={() => {
                    if (
                      tab !== "template" ||
                      confirm("删除此模板？已创建的文档仍保留。")
                    )
                      void act("remove", { Key: x.Key });
                  }}
                >
                  移除
                </button>
              )}
            </div>
          ))}
          {!rows.length && <p>暂无{sections[tab]}记录</p>}
        </div>
      </fieldset>
    </dialog>
  );
}
