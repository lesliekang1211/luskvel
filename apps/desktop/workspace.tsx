import { Datasets } from "./datasets";
import { Pages, type Page } from "./pages";
import "./pages.css";
import { Environment } from "./environment";
import {
  createContext,
  useState,
  useEffect,
  useRef,
  useLayoutEffect,
  type ReactNode,
} from "react";
import type { Model, Entry, Kind } from "./model";
import { CopyDocument } from "./relations";
import { Tools } from "./rich";
import { Library, Statistics } from "./library";
import { SearchButton } from "./search";
import { Timeline } from "./timeline";
import { Backups } from "./backup";
import {
  Action,
  Icon,
  Logo,
  WindowControls,
  useTheme,
  themes,
  type Glyph,
} from "./ui";

export const SplitMode = createContext(false);
export const names = {
  paragraph: "正文",
  heading: "标题",
  python: "Python",
  formula: "LaTeX",
};
export const glyphs: Record<Kind, Glyph> = {
  paragraph: "paragraph",
  heading: "hash",
  python: "code",
  formula: "math",
};

export function directory(docs: Entry[]) {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const children = new Map<string, Entry[]>();
  for (const d of docs) {
    if (!children.has(d.parent)) children.set(d.parent, []);
    children.get(d.parent)!.push(d);
  }
  const parents = (id: string) => {
    const path: Entry[] = [];
    let item = byId.get(id);
    while (item?.parent) {
      item = byId.get(item.parent);
      if (item) path.unshift(item);
    }
    return path;
  };
  const label = (d: Entry) =>
    [...parents(d.id), d].map((x) => x.title).join(" / ");
  return { byId, children, parents, label };
}
type Directory = ReturnType<typeof directory>;
function Tree({
  m,
  index,
  open,
}: {
  m: Model;
  index: Directory;
  open: (id: string) => void;
}) {
  const [fold, setFold] = useState(new Set<string>());
  useEffect(() => {
    const path = index.parents(m.doc.id);
    if (path.some((d) => fold.has(d.id)))
      setFold(
        (s) => new Set([...s].filter((k) => !path.some((d) => d.id === k))),
      );
  }, [m.doc.id, m.doc.parent]);
  function branch(p: string): ReactNode {
    return index.children.get(p)?.map((d) => {
      const group = index.children.has(d.id),
        closed = fold.has(d.id);
      const title = d.id === m.doc.id ? m.doc.title : d.title;
      return (
        <div key={d.id}>
          <div className="row">
            <button
              className="node"
              data-doc={d.id}
              aria-current={d.id === m.doc.id}
              title={title}
              onClick={() => open(d.id)}
            >
              <Icon name={group ? "folder" : "file"} />
              <span>{title || "未命名文档"}</span>
            </button>
            {group && (
              <Action
                className="fold"
                size={13}
                label={(closed ? "展开" : "折叠") + title}
                aria-expanded={!closed}
                icon={closed ? "right" : "down"}
                onClick={() => {
                  const next = new Set(fold);
                  if (closed) next.delete(d.id);
                  else next.add(d.id);
                  setFold(next);
                }}
              />
            )}
          </div>
          {group && !closed && <div className="children">{branch(d.id)}</div>}
        </div>
      );
    });
  }
  return <nav aria-label="文档树">{branch("")}</nav>;
}
function Filtered({
  m,
  index,
  open,
  query,
}: {
  m: Model;
  index: Directory;
  open: (id: string) => void;
  query: string;
}) {
  const results = m.docs.filter((doc) =>
    doc.title.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <nav aria-label="筛选结果">
      {results.length ? (
        results.map((doc) => (
          <button
            className="node"
            key={doc.id}
            title={index.label(doc)}
            onClick={() => open(doc.id)}
          >
            <Icon name="file" />
            <span>{doc.title}</span>
          </button>
        ))
      ) : (
        <p>未找到文档</p>
      )}
    </nav>
  );
}
function Outline({ m, dismiss }: { m: Model; dismiss: () => void }) {
  const headings = m.doc.blocks.filter((b) => b.kind !== "paragraph");
  return (
    <div className="outline">
      <h2>
        <Icon name="outline" />
        文档大纲
      </h2>
      {headings.length ? (
        headings.map((b, i) => (
          <button
            key={b.id || "pending-" + i}
            onClick={() => {
              dismiss();
              const el = document.getElementById("b-" + b.id);
              if (el?.hidden) window.dispatchEvent(new Event("reveal-block"));
              requestAnimationFrame(() =>
                el?.scrollIntoView({ block: "center" }),
              );
              el?.querySelector<HTMLElement>(
                ".ProseMirror,.equation,textarea",
              )?.focus({
                preventScroll: true,
              });
            }}
          >
            <Icon name={glyphs[b.kind]} size={15} />
            <span className={b.kind === "heading" ? "" : "fragment"}>
              {b.kind === "heading"
                ? b.text || "空标题"
                : (b.kind === "formula" ? "数学公式" : "Python 代码") +
                  " · " +
                  String(i + 1).padStart(2, "0")}
            </span>
          </button>
        ))
      ) : (
        <p>添加标题、公式或代码后可在此定位。</p>
      )}
    </div>
  );
}
function Inspector({
  m,
  index,
  open,
  close,
}: {
  m: Model;
  index: Directory;
  open: (id: string) => void;
  close: () => void;
}) {
  const d = m.doc,
    parent = index.byId.get(d.parent),
    kids = index.children.get(d.id) ?? [];
  const siblings = (index.children.get(d.parent) ?? []).filter(
    (x) => x.id !== d.id,
  );
  const nearby = [...(parent ? [parent] : []), ...kids, ...siblings];
  const root = parent ?? d;
  const list = parent
    ? [...siblings.slice(0, 1), d, ...siblings.slice(1, 2)]
    : kids.slice(0, 3);
  const nodes = list.map((doc, i) => ({
    doc,
    x: 120 + (i - (list.length - 1) / 2) * 78,
  }));
  const center = nodes.find((n) => n.doc.id === d.id)?.x ?? 120;
  function node(item: Entry, x: number, y: number) {
    return (
      <button
        key={item.id}
        className="vertex"
        aria-current={item.id === d.id}
        title={item.title}
        onClick={() => open(item.id)}
        style={{ left: (x / 240) * 100 + "%", top: y }}
      >
        <i />
        <span>{item.id === d.id ? d.title : item.title}</span>
      </button>
    );
  }
  return (
    <aside className="inspector" aria-label="文档信息">
      <h2>
        <Icon name="graph" />
        文档层级
        <Action className="end" icon="x" label="收起文档信息" onClick={close} />
      </h2>
      <div
        className="diagram"
        style={{ height: parent && kids.length ? 210 : 145 }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 240 210"
          preserveAspectRatio="none"
        >
          {nodes.map((n) => (
            <path key={n.doc.id} d={`M120 30 Q120 58 ${n.x} 92`} />
          ))}
          {parent &&
            kids
              .slice(0, 3)
              .map((k, i) => (
                <path
                  key={k.id}
                  d={`M${center} 92 Q${center} 138 ${120 + (i - (Math.min(3, kids.length) - 1) / 2) * 78} 164`}
                />
              ))}
        </svg>
        {node(root, 120, list.length ? 30 : 53)}
        {nodes.map((n) => node(n.doc, n.x, 92))}
        {parent &&
          kids
            .slice(0, 3)
            .map((k, i) =>
              node(k, 120 + (i - (Math.min(3, kids.length) - 1) / 2) * 78, 164),
            )}
      </div>
      <h2>
        <Icon name="layers" />
        相邻文档<small className="end">{nearby.length}</small>
      </h2>
      <div className="neighbors">
        {nearby.map((item) => (
          <button
            key={item.id}
            title={item.title}
            onClick={() => open(item.id)}
          >
            <Icon name="file" size={15} />
            <span>{item.title}</span>
            <small className="end">
              {item === parent
                ? "上级"
                : item.parent === d.id
                  ? "下级"
                  : "同级"}
            </small>
          </button>
        ))}
        {!nearby.length && <p>创建子文档后可在这里跳转。</p>}
      </div>
      <h2>
        <Icon name="settings" />
        文档属性
      </h2>
      <dl>
        <dt>上级</dt>
        <dd>{parent?.title || "笔记本根目录"}</dd>
        <dt>修订</dt>
        <dd>{d.rev}</dd>
        <dt>内容块</dt>
        <dd>{d.blocks.length}</dd>
        <dt>存储</dt>
        <dd>
          <Icon name="lock" size={13} />
          本机
        </dd>
      </dl>
    </aside>
  );
}
function Finder({
  m,
  index,
  open,
  close,
}: {
  m: Model;
  index: Directory;
  open: (id: string) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [pos, setPos] = useState(0);
  const results = m.docs.filter((d) =>
    d.title.toLowerCase().includes(q.trim().toLowerCase()),
  );
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    ref.current
      ?.querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [pos, q]);
  return (
    <dialog
      ref={ref}
      onClose={close}
      aria-label="快速打开"
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="finder">
        <div>
          <Icon name="search" size={18} />
          <input
            aria-label="搜索文档标题"
            placeholder="搜索文档标题"
            role="combobox"
            aria-controls="matches"
            aria-expanded="true"
            aria-activedescendant={results[pos] ? "match-" + pos : undefined}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPos(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter" && results[pos]) open(results[pos].id);
              if (results.length && ["ArrowUp", "ArrowDown"].includes(e.key)) {
                e.preventDefault();
                setPos(
                  (pos + results.length + (e.key === "ArrowUp" ? -1 : 1)) %
                    results.length,
                );
              }
            }}
          />
          <Action icon="x" label="关闭查找" onClick={close} />
        </div>
        <div id="matches" role="listbox">
          {results.map((d, i) => (
            <button
              key={d.id}
              role="option"
              id={"match-" + i}
              aria-selected={pos === i}
              onClick={() => open(d.id)}
            >
              <Icon name="file" />
              <span>{index.label(d)}</span>
            </button>
          ))}
          {!results.length && <p>未找到匹配的文档</p>}
        </div>
      </div>
    </dialog>
  );
}
export function Workspace({
  m,
  index,
  children,
  mirror,
}: {
  m: Model;
  index: Directory;
  children: ReactNode;
  mirror: (split: boolean) => ReactNode;
}) {
  const { theme, choose } = useTheme();
  const d = m.doc;
  const memory = "layout." + m.workspace;
  const [saved] = useState(() =>
    JSON.parse(localStorage.getItem(memory) ?? "{}"),
  );
  const [horizontal, orient] = useState<boolean>(saved.horizontal ?? false);
  const [pin, pins] = useState<string[]>(saved.pin ?? []);
  const [closed, remember] = useState<string[]>(saved.closed ?? []);
  const [sizes, resizePanels] = useState<number[]>(saved.sizes ?? [224, 258]);
  const right = useRef<HTMLDivElement>(null);
  const drag = useRef("");
  const [hidden, hide] = useState<boolean>(saved.hidden ?? innerWidth < 740),
    [inspecting, inspect] = useState<boolean>(
      saved.inspecting ?? innerWidth >= 1080,
    );
  const [narrow, resize] = useState(innerWidth < 1080);
  const [compact, shrink] = useState(innerWidth < 740);
  const [split, dual] = useState<boolean>(saved.split ?? false),
    [zen, focus] = useState<boolean>(saved.zen ?? false),
    [search, find] = useState(false);
  const [tabs, setTabs] = useState<string[]>(() =>
    Array.from(new Set<string>([...(saved.tabs ?? []), d.id])).filter((id) =>
      index.byId.has(id),
    ),
  );
  useEffect(() => {
    localStorage.setItem(
      memory,
      JSON.stringify({
        tabs,
        hidden,
        inspecting,
        split,
        zen,
        horizontal,
        pin,
        closed,
        sizes,
      }),
    );
  }, [tabs, hidden, inspecting, split, zen, horizontal, pin, closed, sizes]);
  function restoreTab() {
    const id = closed.find((id) => index.byId.has(id) && !tabs.includes(id));
    if (id) {
      remember(closed.filter((k) => k !== id));
      void m.open(id);
    }
  }
  function grip(i: number) {
    return (
      <div
        className="grip"
        role="separator"
        aria-orientation="vertical"
        aria-label={i ? "调整信息栏" : "调整文档树"}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            resizePanels(
              sizes.map((v, k) =>
                i === k
                  ? Math.min(
                      380,
                      Math.max(
                        168,
                        i ? innerWidth - e.clientX : e.clientX - 48,
                      ),
                    )
                  : v,
              ),
            );
        }}
      />
    );
  }
  function storePosition() {
    function anchor(el: HTMLElement | null) {
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      const target = [
        ...el.querySelectorAll<HTMLElement>("[data-block],[data-copy]"),
      ].find((b) => b.getBoundingClientRect().bottom > top);
      return {
        id: target?.dataset.block ?? target?.dataset.copy,
        offset: target ? target.getBoundingClientRect().top - top : 0,
        y: el.scrollTop,
      };
    }
    localStorage.setItem(
      memory + d.id,
      JSON.stringify([anchor(scroll.current), anchor(right.current)]),
    );
  }

  async function closeTab(id: string) {
    if (tabs.length < 2 || pin.includes(id)) return;
    const decision = await window.notes
      .control(id, "close")
      .catch(() => "cancel");
    if (typeof decision !== "string" || decision === "cancel") return;
    if (id === d.id) {
      const at = tabs.indexOf(id);
      const next = tabs[at + 1] ?? tabs[at - 1];
      await m.open(next);
      if (m.doc.id !== next) return;
    }
    await window.notes
      .control(id, decision)
      .catch(() => m.report("会话释放失败"));
    remember((v) => [id, ...v.filter((k) => k !== id)].slice(0, 20));
    setTabs((t) => t.filter((item) => item !== id));
  }
  const [page, selectPage] = useState<Page>("tree");
  const [host, mount] = useState<HTMLElement | null>(null);
  function visit(next: Page) {
    if (host?.querySelector('[data-dirty="true"]')) {
      m.report("请先保存集合编辑或取消编辑");
      return false;
    }
    if (host?.querySelector('[data-guarded="true"]')) {
      m.report("请等待操作完成，如有恢复密钥请先确认保存");
      return false;
    }
    focus(false);
    hide(false);
    if (narrow) inspect(false);
    selectPage(next);
    return true;
  }
  useLayoutEffect(() => {
    if (page !== "tree") host?.focus();
  }, [page, host]);
  const [filter, filterTree] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const parent = index.byId.get(d.parent);
  const siblings = index.children.get(d.parent) ?? [];
  const position = siblings.findIndex((e) => e.id === d.id);
  const top = index.parents(d.id);
  const [organize, organizing] = useState(false);
  function dismiss() {
    if (narrow) inspect(false);
    if (compact) hide(true);
  }
  function open(id: string) {
    if (!visit("tree")) return;
    filterTree("");
    find(false);
    dismiss();
    if (id !== d.id) void m.open(id);
  }
  function toggleNav() {
    if (page !== "tree") {
      visit("tree");
      return;
    }
    if (zen) {
      focus(false);
      hide(false);
    } else hide(!hidden);
    if (narrow) inspect(false);
  }
  function toggleSide() {
    if (page !== "tree") {
      visit("tree");
      inspect(true);
      return;
    }
    if (compact) hide(true);
    if (zen) {
      focus(false);
      inspect(true);
    } else inspect(!inspecting);
  }
  useLayoutEffect(() => {
    const [a, b] = JSON.parse(localStorage.getItem(memory + d.id) ?? "[0,0]");
    function restore(
      el: HTMLElement | null,
      x: { id: string; y: number; offset: number } | number,
    ) {
      if (!el) return;
      if (!x || typeof x === "number") {
        el.scrollTop = x || 0;
        return;
      }
      const item =
        x.id &&
        el.querySelector<HTMLElement>(
          '[data-block="' + x.id + '"],[data-copy="' + x.id + '"]',
        );
      el.scrollTop =
        item && x.y
          ? el.scrollTop +
            item.getBoundingClientRect().top -
            el.getBoundingClientRect().top -
            x.offset
          : x.y;
    }
    restore(scroll.current, a);
    restore(right.current, b);
    setTabs((t) => (t.includes(d.id) ? t : [...t, d.id]));
    dismiss();
  }, [d.id]);
  useEffect(() => {
    document
      .querySelector(".tabs [aria-current=true]")
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [tabs, d.id]);
  useEffect(() => {
    const update = () => {
      const slim = innerWidth < 1080,
        tiny = innerWidth < 740;
      if (slim !== narrow) {
        resize(slim);
        inspect(!slim);
      }
      if (tiny !== compact) {
        shrink(tiny);
        hide(tiny);
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || search || m.locked || m.draining) return;
      if (
        page === "datasets" &&
        e.ctrlKey &&
        ["t", "w"].includes(e.key.toLowerCase())
      )
        return;
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        restoreTab();
      }
      if (e.ctrlKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        void closeTab(d.id);
      }
      if (e.ctrlKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        find(true);
      }
      if (
        e.key === "F8" &&
        page !== "datasets" &&
        !host?.querySelector('[data-guarded="true"]')
      ) {
        e.preventDefault();
        focus((v) => !v);
      }
      if (e.key === "Escape" && !document.querySelector(":popover-open")) {
        if (page !== "tree" && !zen) visit("tree");
        else dismiss();
        focus(false);
      }
    };
    window.addEventListener("resize", update);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("keydown", key);
    };
  }, [narrow, compact, search, page, host, m, closed, tabs, pin, d.id]);
  const bad = /失败|冲突|请检查/.test(m.status);

  const activeTitle = d.title || "未命名文档";
  const currentStatus = m.status.startsWith("已保存")
    ? "已保存到本机"
    : m.status;
  function create(parent: string) {
    filterTree("");
    dismiss();
    void m.create(parent);
  }
  return (
    <div
      className={[
        "layout",
        hidden ? "no-tree" : "",
        inspecting && page === "tree" ? "show-info" : "",
        zen ? "zen" : "",
        split ? "dual" : "",
      ].join(" ")}
      style={
        {
          "--sidebar-width": sizes[0] + "px",
          "--inspector-width": sizes[1] + "px",
        } as React.CSSProperties
      }
      inert={m.locked || m.draining}
      onCompositionStartCapture={() => m.composition(true)}
      onCompositionEndCapture={() => m.composition(false)}
      onFocusCapture={(e) => {
        if (e.target.closest(".mirror")) dual(true);
      }}
    >
      <header className="top">
        <div className="brand">
          <Logo />
          Luskvel
        </div>
        <button className="lookup" onClick={() => find(true)}>
          <Icon name="search" />
          快速打开文档<kbd>Ctrl P</kbd>
        </button>
        <div className="title-actions">
          <div className="appearance">
            <Action
              label="外观"
              icon={
                theme === "system"
                  ? "system"
                  : theme === "light"
                    ? "sun"
                    : "moon"
              }
              popoverTarget="appearance"
              id="theme"
            />
            <div id="appearance" className="popup" popover="auto">
              <strong>外观</strong>
              {(Object.keys(themes) as (keyof typeof themes)[]).map((t) => (
                <Action
                  key={t}
                  label={themes[t]}
                  aria-pressed={theme === t}
                  icon={
                    t === "light" ? "sun" : t === "dark" ? "moon" : "system"
                  }
                  onClick={(e) => {
                    choose(t);
                    e.currentTarget.parentElement?.hidePopover();
                  }}
                >
                  {themes[t]}
                  {theme === t && <Icon name="check" />}
                </Action>
              ))}
            </div>
          </div>
          <WindowControls />
        </div>
      </header>
      <div className="work">
        <Pages.Provider value={{ page, host, visit }}>
          <div role="navigation" className="rail" aria-label="工作区页面">
            <Action
              label="文档树"
              icon="book"
              size={19}
              aria-pressed={page === "tree"}
              onClick={toggleNav}
            />
            <SearchButton m={m} />
            <Library m={m} />
            <Action
              label="文档层级与属性"
              icon="graph"
              size={19}
              id="graph"
              aria-pressed={page === "graph"}
              onClick={() => visit("graph")}
            />
            <Action
              icon="dataset"
              label="数据集合"
              id="datasets"
              size={19}
              aria-pressed={page === "datasets"}
              onClick={() =>
                void m.structure(async () => {
                  visit("datasets");
                })
              }
            />
            <Timeline m={m} />
            <Backups m={m} />
            <Action
              className="bottom"
              label="切换专注模式 · F8"
              icon="focus"
              size={19}
              onClick={() => {
                if (page === "datasets" && !visit("tree")) return;
                if (!host?.querySelector('[data-guarded="true"]')) focus(true);
              }}
            />
          </div>
        </Pages.Provider>
        <div className="page-host" data-page={page} tabIndex={-1} ref={mount}>
          {page === "datasets" && (
            <Datasets m={m} close={() => visit("tree")} />
          )}
          {page === "graph" && (
            <Inspector
              m={m}
              index={index}
              open={open}
              close={() => visit("tree")}
            />
          )}
        </div>
        <aside className="sidebar">
          <div className="library">
            <Icon name="book" size={18} />
            <strong>本地笔记</strong>
            <Action
              id="new"
              className="end"
              label="新建文档"
              icon="plus"
              onClick={() => create("")}
            />
          </div>
          <label className="find">
            <Icon name="search" />
            <input
              type="search"
              aria-label="筛选文档树"
              placeholder="筛选文档树"
              value={filter}
              onChange={(e) => filterTree(e.target.value)}
            />
          </label>
          <h2>
            文档树<small className="end">{m.docs.length}</small>
          </h2>
          {filter.trim() ? (
            <Filtered m={m} index={index} open={open} query={filter.trim()} />
          ) : (
            <Tree m={m} index={index} open={open} />
          )}
          <Outline m={m} dismiss={dismiss} />
        </aside>
        {page === "tree" && !hidden && !compact && !zen && grip(0)}
        <main>
          <div className="tabs" aria-label="本次打开的文档">
            {tabs.map((id) => {
              const title =
                d.id === id ? activeTitle : index.byId.get(id)?.title;
              return (
                title && (
                  <div
                    className="tab"
                    key={id}
                    draggable
                    onDragStart={() => (drag.current = id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      const t = tabs.filter((k) => k !== drag.current);
                      if (tabs.includes(drag.current)) {
                        t.splice(tabs.indexOf(id), 0, drag.current);
                        setTabs(t);
                      }
                      drag.current = "";
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      pins((v) =>
                        v.includes(id) ? v.filter((k) => k !== id) : [...v, id],
                      );
                    }}
                  >
                    <button
                      title={title + " · 右键固定或取消固定"}
                      aria-current={id === d.id}
                      onClick={() => open(id)}
                    >
                      <Icon
                        name={pin.includes(id) ? "lock" : "file"}
                        size={15}
                      />
                      <span>{title}</span>
                    </button>
                    {tabs.length > 1 && !pin.includes(id) && (
                      <Action
                        icon="x"
                        label={"关闭标签 · " + title}
                        size={13}
                        onClick={() => void closeTab(id)}
                      />
                    )}
                  </div>
                )
              );
            })}
            <Action
              icon="plus"
              label="打开其他文档"
              onClick={() => find(true)}
            />
            {closed.length > 0 && (
              <button title="Ctrl+Shift+T" onClick={restoreTab}>
                恢复标签
              </button>
            )}
          </div>
          <div className="toolbar">
            <Action
              label="后退 · Alt+左"
              icon="left"
              className="history-arrow"
              disabled={!m.past.length}
              onClick={() => m.navigate(true)}
            />
            <Action
              label="前进 · Alt+右"
              icon="right"
              className="history-arrow"
              disabled={!m.future.length}
              onClick={() => m.navigate(false)}
            />
            <Action label="切换文档树" icon="panel" onClick={toggleNav} />
            <div
              className="crumb"
              title={[...top.map((t) => t.title), activeTitle].join(" / ")}
            >
              {parent ? (
                <button onClick={() => open(parent.id)}>
                  <span>{parent.title}</span>
                </button>
              ) : (
                <span>本地笔记</span>
              )}
              <Icon name="right" size={12} />
              <span>{activeTitle}</span>
            </div>
            <Action
              id="child"
              className="end"
              label="新建子文档"
              icon="plus"
              onClick={() => create(d.id)}
            >
              <span>子文档</span>
            </Action>
            <Action
              id="organize"
              icon="more"
              label="整理文档"
              popoverTarget="doc-menu"
            />
            <Environment key={d.id} m={m} />
            <div
              popover="auto"
              id="doc-menu"
              className="popup"
              onToggle={(e) => organizing(e.newState === "open")}
            >
              <strong>整理文档</strong>
              <CopyDocument m={m} />
              <Action
                icon="up"
                label="文档上移"
                disabled={position <= 0}
                onClick={() => m.moveDoc(d.parent, position - 1)}
              >
                文档上移
              </Action>
              <Action
                icon="down"
                label="文档下移"
                disabled={position < 0 || position >= siblings.length - 1}
                onClick={() => m.moveDoc(d.parent, position + 1)}
              >
                文档下移
              </Action>
              <label>
                更改上级
                <select
                  aria-label="更改上级"
                  value={d.parent}
                  onChange={(e) => {
                    e.currentTarget
                      .closest<HTMLElement>("[popover]")
                      ?.hidePopover();
                    void m.moveDoc(e.target.value, 0);
                  }}
                >
                  <option value="">笔记本根目录</option>
                  {organize &&
                    m.docs
                      .filter(
                        (x) =>
                          x.id !== d.id &&
                          !index.parents(x.id).some((p) => p.id === d.id),
                      )
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {index.label(x)}
                        </option>
                      ))}
                </select>
              </label>
            </div>
            <i />
            <Action
              id="split"
              onContextMenu={(e) => {
                e.preventDefault();
                orient(!horizontal);
                dual(true);
              }}
              icon="split"
              label="左右同步编辑正文"
              title="切换同步编辑 · 右键切换分屏方向"
              aria-pressed={split}
              onClick={() => dual(!split)}
            />
            <Action
              id="focus"
              label={zen ? "退出专注模式 · F8" : "专注模式 · F8"}
              icon="focus"
              aria-pressed={zen}
              onClick={() => focus(!zen)}
            />
            <Action
              id="inspect"
              label="切换文档信息"
              icon="inspectors"
              aria-pressed={page === "tree" && inspecting && !zen}
              onClick={toggleSide}
            />
            <Action
              label={bad ? "重试保存" : "保存 · Ctrl+S"}
              id="save"
              icon="save"
              onClick={() => m.flush()}
            >
              {bad ? "重试保存" : "保存"}
            </Action>
          </div>
          <Tools m={m} />
          <div className={"sheets" + (horizontal ? " stacked" : "")}>
            <div
              ref={scroll}
              onScroll={storePosition}
              className="scroll primary"
            >
              <article>
                <input
                  className="title"
                  aria-label="文档标题"
                  title={d.title}
                  placeholder="文档标题"
                  maxLength={200}
                  value={d.title}
                  aria-invalid={!d.title.trim()}
                  onChange={(e) => m.rename(e.target.value)}
                />
                {!d.title.trim() && (
                  <div className="invalid">
                    请填写文档标题，当前修改尚未保存。
                  </div>
                )}
                <div className="metadata">
                  <Icon name="folder" size={14} />
                  <span>{parent?.title || "笔记本根目录"}</span>
                  <i /> {d.blocks.length} 个内容块{" "}
                  {split && (
                    <>
                      <i />
                      <button onClick={() => orient(!horizontal)}>
                        {horizontal ? "切换左右分屏" : "切换上下分屏"}
                      </button>
                    </>
                  )}
                </div>
                <SplitMode value={split}>{children}</SplitMode>
                <footer>
                  {(Object.keys(names) as Kind[]).map((kind) => (
                    <Action
                      key={kind}
                      data-add={kind}
                      label={"添加" + names[kind]}
                      icon={glyphs[kind]}
                      onClick={() => m.add(kind)}
                    >
                      {names[kind]}
                    </Action>
                  ))}
                </footer>
              </article>
            </div>
            <div
              className="scroll mirror"
              ref={right}
              onScroll={storePosition}
              aria-hidden={!split}
            >
              <article>
                <h1>{d.title}</h1>
                {mirror(split)}
              </article>
            </div>
          </div>
        </main>
        {page === "tree" && inspecting && !narrow && !zen && grip(1)}
        {!zen &&
          ((compact && !hidden && page === "tree") ||
            (narrow && inspecting)) && (
            <button className="shade" aria-label="收起浮层" onClick={dismiss} />
          )}
        {page !== "graph" && (
          <Inspector
            m={m}
            index={index}
            open={open}
            close={() => inspect(false)}
          />
        )}
      </div>
      <div className={"status" + (bad ? " error" : "")}>
        <span role="status" title={m.status}>
          <Icon
            name={bad ? "alert" : m.status === "未保存" ? "clock" : "check"}
            size={14}
          />
          {currentStatus}
        </span>
        <Statistics blocks={d.blocks} />
        <span>修订 {d.rev}</span>
        <span>
          <Icon name="lock" size={13} />
          仅本地
        </span>
      </div>
      {search && (
        <Finder m={m} index={index} open={open} close={() => find(false)} />
      )}
    </div>
  );
}
