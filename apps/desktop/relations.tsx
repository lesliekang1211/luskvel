import { Python } from "./python";
import { Preview } from "./formula";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Action, Icon } from "./ui";
import type { Block, Edge, Model, Note } from "./model";
import { Files, type Asset } from "./timeline";
type Graph = {
  m: Model;
  edges: Edge[];
  docs: Map<string, Note>;
  failed: boolean;
  assets?: Asset[];
};
const context = createContext<Graph | null>(null);
export function Relations({ m, children }: { m: Model; children: ReactNode }) {
  const [data, set] = useState<Graph>({
    m,
    edges: [],
    docs: new Map(),
    failed: false,
  });
  useEffect(() => {
    let disposed = false;
    async function load() {
      const edges = new Map<string, Edge>(),
        docs = new Map([[m.doc.id, m.doc]]);
      const queue = [m.doc.id];
      // Share reads for repeated targets. Bound wide or deeply nested graphs.
      for (let i = 0; i < queue.length && i < 64 && !disposed; i++) {
        const id = queue[i];
        if (i) docs.set(id, await window.notes.read(id));
        for (const edge of await window.notes.edges(id)) {
          edges.set(edge.slot, edge);
          if (
            edge.sourceDoc === id &&
            edge.targetDoc &&
            !queue.includes(edge.targetDoc)
          )
            queue.push(edge.targetDoc);
        }
      }
      if (!disposed) {
        const assets =
          (await window.notes.journal({ op: "list", id: m.doc.id }))
            .Attachments ?? [];
        if (!disposed)
          set({ m, edges: [...edges.values()], docs, assets, failed: false });
      }
    }
    load().catch(() => {
      if (!disposed) set({ m, edges: [], docs: new Map(), failed: true });
    });
    return () => {
      disposed = true;
    };
  }, [m.docs, m.doc]);
  return (
    <context.Provider value={data}>
      {children}
      {data.failed && (
        <div className="graph-error" role="alert">
          引用读取失败，请重新打开文档
        </div>
      )}
    </context.Provider>
  );
}
export function CopyDocument({ m }: { m: Model }) {
  return (
    <Action
      icon="layers"
      label="复制整篇文档"
      onClick={(e) => {
        e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
        copy(m, []);
      }}
    >
      复制整篇文档
    </Action>
  );
}
function copy(m: Model, selected: string[]) {
  void m.structure(async () => {
    const { id, rev } = m.doc;
    const result = await window.notes.copy({
      id,
      rev,
      target: "",
      targetRev: 0,
      selected,
    });
    await m.load(result.id);
  });
}
export function LinkTools({ m, b }: { m: Model; b: Block }) {
  const [mode, choose] = useState(""),
    [doc, pick] = useState(""),
    [items, set] = useState<Block[]>([]),
    [target, select] = useState(""),
    [last, end] = useState(b.id);
  const index = m.doc.blocks.indexOf(b);
  useEffect(() => {
    let live = true;
    set([]);
    select("");
    if (doc)
      window.notes
        .read(doc)
        .then((d) => {
          if (live) set(d.blocks);
        })
        .catch(() => m.report("来源读取失败"));
    return () => {
      live = false;
    };
  }, [doc]);
  return (
    <>
      <div className="insert">
        {[
          ["ref", "引用"],
          ["embed", "嵌入"],
          ["copy", "复制"],
        ].map(([key, label]) => (
          <Action
            key={key}
            icon={key === "copy" ? "layers" : "link"}
            label={label}
            aria-pressed={mode === key}
            onClick={() => choose(key === mode ? "" : key)}
          >
            {label}
          </Action>
        ))}
      </div>
      {mode && (
        <div className="link-choice">
          {mode === "copy" ? (
            <label>
              复制至新文档，截止到
              <select value={last} onChange={(e) => end(e.target.value)}>
                {m.doc.blocks.slice(index).map((x, i) => (
                  <option key={x.id} value={x.id}>
                    {i + index + 1} · {x.text.slice(0, 36)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label>
                来源文档
                <select value={doc} onChange={(e) => pick(e.target.value)}>
                  <option value="">选择文档</option>
                  {m.docs.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                原块
                <select value={target} onChange={(e) => select(e.target.value)}>
                  <option value="">选择内容</option>
                  {items.map((x, i) => (
                    <option key={x.id} value={x.id}>
                      {i + 1} · {x.text.slice(0, 40)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <Action
            icon="check"
            label="确认关联操作"
            disabled={mode !== "copy" && !target}
            onClick={(e) => {
              e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
              if (mode === "copy")
                copy(
                  m,
                  m.doc.blocks
                    .slice(
                      index,
                      m.doc.blocks.findIndex((x) => x.id === last) + 1,
                    )
                    .map((x) => x.id),
                );
              else
                void m.structure(async () => {
                  const { id, rev } = m.doc;
                  await window.notes.link({
                    id,
                    rev,
                    block: b.id,
                    target,
                    kind: mode === "ref" ? "ref" : "embed",
                  });
                  await m.load(id);
                });
              choose("");
            }}
          >
            确认
          </Action>
        </div>
      )}
    </>
  );
}
function jump(m: Model, id: string, block: string) {
  void m.structure(async () => {
    if (id !== m.doc.id) await m.load(id);
    m.pendingFocus = () => {
      const el = document.getElementById("b-" + block);
      el?.scrollIntoView({ block: "center" });
      el?.querySelector<HTMLElement>(
        ".ProseMirror, textarea, .handle button",
      )?.focus({ preventScroll: true });
    };
  });
}
export function Links({ b }: { b: Block }) {
  const { m, edges, assets } = useContext(context)!;
  const incoming = edges.filter((e) => e.target === b.id);
  return (
    <>
      <Files assets={assets?.filter((x) => x.Block === b.id) ?? []} />
      {edges
        .filter((e) => e.src === b.id)
        .map((e) => (
          <Related key={e.slot} edge={e} path={[b.id]} />
        ))}
      {incoming.length > 0 && (
        <details className="incoming">
          <summary>反向链接 · {incoming.length}</summary>
          {incoming.map((e) => (
            <button key={e.slot} onClick={() => jump(m, e.sourceDoc, e.src)}>
              <Icon name="link" />
              {m.docs.find((d) => d.id === e.sourceDoc)?.title} ·{" "}
              {e.kind === "ref" ? "引用" : "嵌入"}
            </button>
          ))}
        </details>
      )}
    </>
  );
}
function Related({ edge: e, path }: { edge: Edge; path: string[] }) {
  const { m, edges, docs } = useContext(context)!;
  const doc = docs.get(e.targetDoc),
    b = doc?.blocks.find((x) => x.id === e.target);
  const [draft, set] = useState<{ value: string; rev: number }>();
  const cycle = path.includes(e.target),
    limit = path.length >= 6;
  const embed = e.kind === "embed";
  const unlink = (detach: boolean) =>
    void m.structure(async () => {
      const { id, rev } = m.doc;
      await window.notes.unlink({ id, rev, block: e.slot }, detach);
      await m.load(id);
    });
  const title = m.docs.find((d) => d.id === e.targetDoc)?.title;
  return (
    <div className={"related " + (embed ? "embed" : "")}>
      <div>
        <button
          className="jump"
          disabled={!e.targetDoc}
          onClick={() => jump(m, e.targetDoc, e.target)}
        >
          <Icon name="link" />
          {embed ? "嵌入" : "引用"} ·{" "}
          {title ||
            (e.state === "gone"
              ? "原块已永久删除"
              : e.state === "trash"
                ? "原块在回收站"
                : "原块不可用")}
          {cycle ? " · 循环，跳转查看" : limit ? " · 展开上限" : ""}
        </button>
        {path.length === 1 && (
          <>
            {embed && b && !cycle && !b.rich && (
              <>
                <Action
                  icon="pen"
                  label="编辑原块"
                  onClick={() => set({ value: b.text, rev: doc!.rev })}
                >
                  编辑原块
                </Action>
                <Action
                  icon="layers"
                  label="转为副本"
                  onClick={() => unlink(true)}
                >
                  转为副本
                </Action>
              </>
            )}
            <Action icon="x" label="移除关联" onClick={() => unlink(false)} />
          </>
        )}
      </div>
      {b && !cycle && !limit && (
        <>
          {draft ? (
            <div className="origin-edit">
              修改来源会影响{" "}
              {
                edges.filter((x) => x.target === b.id && x.kind === "embed")
                  .length
              }{" "}
              处嵌入
              <textarea
                aria-label="编辑原块内容"
                value={draft.value}
                onChange={(event) =>
                  set({ ...draft, value: event.target.value })
                }
              />
              <button onClick={() => set(undefined)}>取消</button>
              <button
                onClick={() =>
                  void m.structure(async () => {
                    const origin = await window.notes.read(doc!.id);
                    if (origin.rev !== draft.rev) throw Error("-32001");
                    const target = origin.blocks.find((x) => x.id === b.id);
                    if (!target) throw Error("-32001");
                    target.text = draft.value;
                    await window.notes.save(origin);
                    if (origin.id === m.doc.id) {
                      m.generation++;
                      await m.load(origin.id);
                    }
                    set(undefined);
                    await m.refresh();
                  })
                }
              >
                保存到来源
              </button>
            </div>
          ) : embed && path.length === 1 && b.kind === "python" ? (
            <Python model={m} b={b} placement={e.slot} />
          ) : b.kind === "formula" ? (
            <Preview raw={b.text} />
          ) : (
            <p>{embed ? b.text : b.text.slice(0, 90)}</p>
          )}
          {embed &&
            edges
              .filter((x) => x.src === b.id)
              .slice(0, 4)
              .map((next) => (
                <Related key={next.slot} edge={next} path={[...path, b.id]} />
              ))}
        </>
      )}
    </div>
  );
}
