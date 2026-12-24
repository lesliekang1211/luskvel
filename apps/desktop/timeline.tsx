import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import type { Block, Model } from "./model";
import { Action } from "./ui";
export type Asset = { Block: string; Name: string; Hash: string };
type Version = {
  Key: string;
  Doc: string;
  Title: string;
  Name: string;
  Reason: string;
  Created: number;
  Count: number;
  Batch: string;
  Block: string;
};
type Result = {
  Active: string;
  Versions: Version[] | null;
  Trash: Version[] | null;
  Preview: Block[] | null;
  Days: number;
  Attachments: Asset[] | null;
};
type Args = {
  selected?: string[];
  op: string;
  id: string;
  key?: string;
  block?: string;
  name?: string;
  days?: number;
  rev?: number;
};

export interface JournalAPI {
  journal: (args: Args) => Promise<Result>;
  attach: (args: {
    id: string;
    block: string;
    rev: number;
  }) => Promise<boolean>;
  exportFile: (args: { key: string; name: string }) => Promise<boolean>;
}
function Media({ a }: { a: Asset }) {
  const ext = a.Name.split(".").pop()?.toLowerCase() ?? "";
  const mime: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    mp4: "video/mp4",
    webm: "video/webm",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    ogg: "audio/ogg",
  };
  const type = mime[ext];
  const [url, set] = useState(""),
    [open, toggle] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true,
      src = "";
    window.notes
      .media(a.Hash)
      .then((bytes) => {
        if (live) {
          src = URL.createObjectURL(
            new Blob([new Uint8Array(bytes)], { type }),
          );
          set(src);
        }
      })
      .catch(() => {
        if (live) set("error");
      });
    return () => {
      live = false;
      if (src) URL.revokeObjectURL(src);
      set("");
    };
  }, [open, a.Hash]);
  if (!type) return null;
  return (
    <>
      <button onClick={() => toggle(!open)}>
        {open ? "收起预览" : "预览"}
      </button>
      {url &&
        (url === "error" ? (
          <span role="alert">附件不可用</span>
        ) : type.startsWith("image") ? (
          <img className="preview-asset" alt={a.Name} src={url} />
        ) : type.startsWith("video") ? (
          <video className="preview-asset" controls src={url} />
        ) : (
          <audio className="preview-asset" controls src={url} />
        ))}
    </>
  );
}
export function Files({ assets }: { assets: Asset[] }) {
  return (
    <>
      {assets.map((a) => (
        <div key={a.Block + a.Hash}>
          <Action
            icon="file"
            label={"另存附件 " + a.Name}
            className="file-link"
            onClick={() =>
              window.notes
                .exportFile({ key: a.Hash, name: a.Name })
                .catch(() =>
                  alert("另存失败，请检查文件完整性并选择不存在的新文件。"),
                )
            }
          >
            {a.Name}
          </Action>
          <Media a={a} />
        </div>
      ))}
    </>
  );
}
export function BlockActions({ m, b }: { m: Model; b: Block }) {
  return (
    <>
      <Action
        label="添加附件"
        icon="file"
        onClick={(e) => {
          e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
          void m.structure(async () => {
            if (
              await window.notes.attach({
                id: m.doc.id,
                rev: m.doc.rev,
                block: b.id,
              })
            )
              await m.load(m.doc.id);
          });
        }}
      >
        添加附件
      </Action>
      <Action
        label="移入回收站"
        icon="x"
        onClick={async (e) => {
          e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
          await m.structure(async () => {
            const count = (await window.notes.edges(m.doc.id)).filter(
              (x) => x.target === b.id,
            ).length;
            if (!confirm("将这个块移入回收站？影响 " + count + " 处关联。"))
              return;
            await window.notes.journal({
              op: "removeBlock",
              id: m.doc.id,
              rev: m.doc.rev,
              block: b.id,
            });
            await m.load(m.doc.id);
          });
        }}
      >
        移入回收站
      </Action>
    </>
  );
}
export function Timeline({ m }: { m: Model }) {
  const [open, set] = useState(false);
  useEffect(() => {
    function tick() {
      window.notes
        .journal({ op: "tick", id: "" })
        .catch(() => m.report("历史维护失败，请检查存储空间"));
    }
    tick();
    const timer = setInterval(tick, 60000);
    return () => clearInterval(timer);
  }, [m]);
  return (
    <>
      <Action
        icon="clock"
        label="历史与回收站"
        id="timeline"
        size={18}
        onClick={() => void m.structure(async () => set(true))}
      />
      {open &&
        createPortal(<Panel m={m} close={() => set(false)} />, document.body)}
    </>
  );
}
function Panel({ m, close }: { m: Model; close: () => void }) {
  const [data, update] = useState<Result>(),
    [preview, show] = useState<Result>(),
    [chosen, select] = useState<Version>(),
    [tab, change] = useState(0),
    [name, rename] = useState(""),
    [days, limit] = useState(30),
    [warning, warn] = useState(""),
    [pending, ask] = useState<{
      label: string;
      op: string;
      key?: string;
      block?: string;
    }>(),
    [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const id = m.doc.id;
  async function refresh() {
    const info = await window.notes.journal({
      op: "list",
      id: tab === 1 ? "" : id,
    });
    update(info);
    limit(info.Days);
  }
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    void refresh().catch(() => warn("历史读取失败"));
  }, [tab]);
  async function act(op: string, key?: string, block?: string) {
    if (busy) return;
    setBusy(true);
    warn("");
    ask(undefined);
    try {
      await m.structure(async () => {
        try {
          const r = await window.notes.journal({
            op,
            id,
            rev: m.doc.rev,
            key,
            block,
            name,
            days,
            selected:
              op === "clearHistory"
                ? versions?.filter((v) => v.Doc === key).map((v) => v.Key)
                : undefined,
          });
          if (
            [
              "name",
              "deleteVersion",
              "purge",
              "retention",
              "clearHistory",
            ].includes(op)
          ) {
            rename("");
            select(undefined);
            show(undefined);
            await refresh();
          } else {
            m.generation++;
            await m.refresh();
            await m.load(r.Active);
            close();
          }
        } catch {
          warn("未完成。请检查修订、可用空间和原文档是否仍在回收站。");
        }
      });
    } finally {
      setBusy(false);
    }
  }
  const versions = tab === 2 ? data?.Trash : data?.Versions;
  const descendants = (d: string): number =>
    m.docs
      .filter((x) => x.parent === d)
      .reduce((n, x) => n + 1 + descendants(x.id), 0);
  async function remove(tree: boolean) {
    const ids = new Set([id]);
    if (tree)
      for (let n = 0; n < m.docs.length; n++)
        for (const d of m.docs) if (ids.has(d.parent)) ids.add(d.id);
    const edges = (
      await Promise.all([...ids].map((id) => window.notes.edges(id)))
    ).flat();
    ask({
      op: tree ? "tree" : "trash",
      label:
        "移入回收站 " +
        ids.size +
        " 篇，涉及 " +
        new Set(edges.filter((e) => ids.has(e.targetDoc)).map((e) => e.slot))
          .size +
        " 处引用或嵌入。" +
        (tree ? "" : "直接子文档将提升一级。"),
    });
  }
  return (
    <dialog
      className="journal"
      ref={ref}
      onClose={close}
      aria-label="历史与回收站"
    >
      <div className="jrow">
        <strong>历史与回收站</strong>
        <Action className="end" icon="x" label="关闭历史" onClick={close} />
      </div>
      <div className="jrow">
        {["当前文档", "全部历史", "回收站"].map((v, i) => (
          <button
            key={v}
            aria-pressed={tab === i}
            onClick={() => {
              change(i);
              select(undefined);
              show(undefined);
              ask(undefined);
            }}
          >
            {v}
          </button>
        ))}
      </div>
      {warning && <p role="alert">{warning}</p>}
      {pending ? (
        <div className="jrow">
          <p>{pending.label}</p>
          <button onClick={() => ask(undefined)}>取消</button>
          <button
            className="commit"
            disabled={busy}
            onClick={() => act(pending.op, pending.key, pending.block)}
          >
            确认操作
          </button>
        </div>
      ) : (
        <>
          {tab === 0 && (
            <>
              <div className="jrow">
                <input
                  aria-label="版本名称"
                  placeholder="版本名称"
                  maxLength={120}
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                />
                <button
                  disabled={!name.trim() || busy}
                  className="commit"
                  onClick={() => act("name")}
                >
                  保存命名版本
                </button>
              </div>
              <details>
                <summary>删除文档 · {descendants(id)} 篇下级文档</summary>
                <div className="jrow">
                  <button onClick={() => remove(false)}>
                    仅删除当前，提升子文档
                  </button>
                  <button onClick={() => remove(true)}>整树移入回收站</button>
                </div>
              </details>
            </>
          )}
          {tab === 2 && (
            <div className="jrow">
              自动历史和回收站保留
              <input
                type="number"
                min={1}
                max={36500}
                aria-label="保留天数"
                value={days}
                onChange={(e) => limit(Number(e.target.value))}
              />
              天
              <button
                disabled={days < 1 || days > 36500 || busy}
                onClick={() =>
                  ask({
                    label:
                      "超过保留期的自动历史和回收项将在维护时被清理。命名版本持续保留。",
                    op: "retention",
                  })
                }
              >
                调整期限
              </button>
            </div>
          )}
          <div className="version-list">
            {versions?.map((v) => (
              <button
                key={v.Key}
                aria-pressed={chosen?.Key === v.Key}
                onClick={async () => {
                  try {
                    const r = await window.notes.journal({
                      op: "preview",
                      id,
                      key: v.Key,
                    });
                    select(v);
                    show(r);
                  } catch {
                    warn("版本无法读取");
                  }
                }}
              >
                <IconTime time={v.Created} />
                <span>
                  {v.Name ||
                    {
                      auto: "自动",
                      safety: "操作前",
                      bin: v.Block ? "块" : "文档 · " + v.Count + " 篇",
                    }[v.Reason]}
                  　{v.Title}
                </span>
              </button>
            ))}
            {!versions?.length && <p>暂无记录</p>}
          </div>
          {chosen && preview && (
            <>
              <div className="jrow">
                {tab === 2 ? (
                  <>
                    <button
                      onClick={() =>
                        ask({
                          op: "recover",
                          key: chosen.Batch,
                          label: "恢复选定的回收项及同批下级文档？",
                        })
                      }
                    >
                      恢复
                    </button>
                    <button
                      onClick={() =>
                        ask({
                          op: "purge",
                          key: chosen.Batch,
                          label: "永久清除此批回收项？独立的历史版本仍保留。",
                        })
                      }
                    >
                      永久清除
                    </button>
                  </>
                ) : (
                  <>
                    {chosen.Doc === id && (
                      <button
                        onClick={() =>
                          ask({
                            op: "restore",
                            key: chosen.Key,
                            label:
                              "整篇恢复会更新原块及其外部嵌入。已移走的内容会创建副本，当前内容将保留在操作前历史。",
                          })
                        }
                      >
                        整篇恢复
                      </button>
                    )}
                    <button onClick={() => act("saveAs", chosen.Key)}>
                      另存为新文档
                    </button>
                    <button
                      onClick={() =>
                        ask({
                          op: "deleteVersion",
                          key: chosen.Key,
                          label: "永久删除此历史版本 " + chosen.Name + "？",
                        })
                      }
                    >
                      删除此版本
                    </button>
                    <button
                      onClick={() => {
                        const all =
                          versions?.filter((v) => v.Doc === chosen.Doc) ?? [];
                        ask({
                          op: "clearHistory",
                          key: chosen.Doc,
                          label:
                            "永久清除《" +
                            chosen.Title +
                            "》的 " +
                            all.length +
                            " 条历史？包含命名版本 " +
                            (all
                              .map((v) => v.Name)
                              .filter(Boolean)
                              .join("、") || "无") +
                            "。回收站和独立备份仍保留。",
                        });
                      }}
                    >
                      清除关联历史
                    </button>
                  </>
                )}
              </div>
              <div className="preview-list">
                {preview.Preview?.map((b) => (
                  <div key={b.id}>
                    <div className="jrow">
                      <small>
                        {
                          {
                            paragraph: "正文",
                            heading: "标题",
                            formula: "公式",
                            python: "Python",
                          }[b.kind]
                        }{" "}
                        ·{" "}
                        {m.doc.blocks.find((x) => x.id === b.id)?.text ===
                        b.text
                          ? "正文相同"
                          : "正文不同或不在当前文档"}
                      </small>
                      {chosen.Doc === id && tab !== 2 && (
                        <button
                          onClick={() =>
                            ask({
                              op: "restore",
                              key: chosen.Key,
                              block: b.id,
                              label:
                                "仅恢复这个块？原块的所有嵌入也将更新。移至其他文档的块会创建副本。",
                            })
                          }
                        >
                          恢复此块
                        </button>
                      )}
                    </div>
                    <pre>{b.text}</pre>
                    <Files
                      assets={
                        preview.Attachments?.filter((a) => a.Block === b.id) ??
                        []
                      }
                    />
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </dialog>
  );
}
function IconTime({ time }: { time: number }) {
  return <small>{new Date(time * 1000).toLocaleString()}</small>;
}
