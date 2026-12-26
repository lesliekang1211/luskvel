import { useEffect, useState, useRef } from "react";
import type { Model, Block } from "./model";
import { Code } from "./code";
import { Preview } from "./formula";
import { Action, Icon } from "./ui";
type RecordInfo = {
  ID: string;
  Session: string;
  State: string;
  Environment: string;
  Started: number;
  Elapsed: number;
  Ordinal: number;
  Starred: boolean;
};
export type RunList = { Items: RecordInfo[]; Display: string; Keep: number };
type Item = { Kind: string; Text: string; Rows?: string[][] };
export type Payload = { Code: string; Outputs: Item[] };
const states: Record<string, string> = {
  ok: "成功",
  error: "失败",
  interrupted: "已中断",
  running: "运行中",
  lost: "会话失效",
};
const api = window.notes;
function Figure({ data }: { data: string }) {
  const [url, set] = useState("");
  useEffect(() => {
    try {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      if (
        bytes.length < 24 ||
        new DataView(bytes.buffer).getUint32(0) !== 0x89504e47
      )
        throw Error();
      const view = new DataView(bytes.buffer);
      if (view.getUint32(16) * view.getUint32(20) > 32000000) throw Error();
      const src = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
      set(src);
      return () => URL.revokeObjectURL(src);
    } catch {
      set("");
    }
  }, [data]);
  return url ? (
    <img alt="Python 图像输出" src={url} />
  ) : (
    <small>图像不可用或尺寸过大</small>
  );
}
function Output({ item }: { item: Item }) {
  const { Kind: k, Text: t, Rows } = item;
  const [full, show] = useState(false);
  const long = t.length > 1500 || t.split("\n").length > 15;
  return (
    <section className={"py-item " + k} data-output={k}>
      {k === "plot" || k === "pil" ? (
        <Figure data={t} />
      ) : k === "math" ? (
        <Preview raw={t} />
      ) : k === "table" && Rows ? (
        <table>
          <tbody>
            {Rows.map((row, i) => (
              <tr key={i}>
                {row.map((v, j) =>
                  i === 0 ? <th key={j}>{v}</th> : <td key={j}>{v}</td>,
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <pre>
            {long && !full
              ? t.slice(0, 1500).split("\n").slice(0, 12).join("\n") + "…"
              : t}
          </pre>
          {long && (
            <button onClick={() => show(!full)}>
              {full ? "折叠" : "展开完整输出"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
export function Python({
  model: m,
  b,
  placement,
}: {
  model: Model;
  b: Block;
  placement?: string;
}) {
  const doc = m.doc.id,
    slot = placement || b.id;
  const [list, set] = useState<RunList>({ Items: [], Display: "", Keep: 5 }),
    [payload, load] = useState<Payload>(),
    [key, choose] = useState(""),
    [history, toggle] = useState(false),
    [token, session] = useState(""),
    [message, note] = useState(""),
    [live, progress] = useState(""),
    [busy, wait] = useState(false);
  const [include, enable] = useState(false);
  useEffect(() => {
    if (placement)
      api
        .control(doc, "enabled", slot)
        .then((x) => enable(!!x))
        .catch(() => note("无法读取批量设置"));
  }, [slot, doc]);
  async function batch(op: string) {
    if (!(await m.flush()) || m.doc.id !== doc) return;
    try {
      const result = await api.control(doc, op, slot);
      if (typeof result === "boolean") enable(result);
      else m.report(result);
    } catch {
      m.report("计算未完成，请检查代码版本、会话和环境");
    }
  }
  const order = useRef(0),
    active = useRef("");
  const selected = list.Items.find((x) => x.ID === key);
  async function refresh(op = "list", id?: string, n?: number, pick?: string) {
    if (!slot) return;
    const seq = ++order.current;
    try {
      const [records, status] = await Promise.all([
        api.runs(doc, slot, op, id, n),
        api.session(doc),
      ]);
      if (seq !== order.current) return;
      const pending = records.Items.find((x) => x.State === "running");
      if (pending) {
        active.current = pending.ID;
        wait(true);
      }
      const current = records.Items.find(
        (x) => x.ID === (pick || records.Display),
      );
      const data =
        current && current.State !== "running" && current.Environment
          ? await api.result(doc, slot, current.ID)
          : undefined;
      if (seq !== order.current) return;
      set(records);
      session(status.token);
      load(data);
      choose(current?.ID ?? "");
    } catch {
      note("读取或保存运行记录失败");
    }
  }
  useEffect(() => {
    void refresh();
    const reset = () => void refresh();
    window.addEventListener("session-change", reset);
    const off = api.onRun((e) => {
      if (e.id !== doc) return;
      if (e.slot !== slot) {
        if (e.done)
          void api
            .session(doc)
            .then((x) => session(x.token))
            .catch(() => session(""));
        return;
      }
      if (e.done) {
        if (active.current && active.current !== e.run) return;
        active.current = "";
        progress("");
        wait(false);
        void refresh();
      } else {
        note("");
        active.current = e.run;
        wait(true);
        progress(e.text ?? "");
      }
    });
    return () => {
      off();
      window.removeEventListener("session-change", reset);
      order.current++;
    };
  }, [doc, slot]);
  async function run(next?: string) {
    if (busy) return;
    wait(true);
    note("");
    try {
      if (!(await m.flush()) || m.doc.id !== doc) return;
      const result = await api.run(doc, b.text, b.id, slot);
      if (result === "已取消") {
        note(result);
        return;
      }
      await refresh();
      if (doc !== m.doc.id || placement) return;
      if (next === "new") await m.add("python", b.id);
      if (next === "next") {
        const target = m.doc.blocks
          .slice(m.doc.blocks.indexOf(b) + 1)
          .find((t) => t.kind === "python");
        if (target)
          document
            .getElementById("b-" + target.id)
            ?.querySelector<HTMLElement>(".cm-content")
            ?.focus();
      }
    } catch (e) {
      note(
        String(e).includes("-32006")
          ? "本文档有计算正在执行"
          : String(e).includes("-32001")
            ? "代码已变化，请重新确认"
            : "运行或保存失败，请检查环境和存储。",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="source py-cell" data-slot={slot}>
      <div className="source-title">
        <Icon name="code" />
        Python
        {selected && (
          <span title={new Date(selected.Started).toLocaleString()}>
            [{selected.Ordinal}] · {selected.Environment} · {selected.Elapsed}{" "}
            ms
          </span>
        )}
        <span className="end" />
        {placement ? (
          <button
            className="include"
            disabled={busy}
            aria-pressed={include}
            onClick={() => void batch("include")}
          >
            {include ? "已加入批量" : "加入批量"}
          </button>
        ) : (
          <>
            <button
              className="through"
              disabled={busy}
              onClick={() => void batch("through")}
            >
              运行至此
            </button>
            <button
              className="all"
              disabled={busy}
              onClick={() => void batch("all")}
            >
              运行全部
            </button>
          </>
        )}
        {busy ? (
          <button className="interrupt" onClick={() => void api.interrupt(doc)}>
            中断
          </button>
        ) : (
          <Action
            icon="play"
            className="run"
            label="在本机运行"
            disabled={!b.id}
            onClick={() => void run()}
          >
            在本机运行
          </Action>
        )}
      </div>
      {placement ? (
        <pre className="py-source">{b.text}</pre>
      ) : (
        <Code m={m} b={b} run={run} />
      )}
      <div className="output">
        <div>
          <Icon name="terminal" size={15} />
          运行输出
          <span aria-live="polite">
            {busy
              ? "运行中…"
              : message || (selected ? states[selected.State] : "尚未运行")}
          </span>
          {selected && (
            <>
              <button
                className="end"
                aria-pressed={selected.Starred}
                onClick={() => void refresh("star", key, undefined, key)}
              >
                {selected.Starred ? "取消收藏" : "收藏"}
              </button>
              <button onClick={() => void refresh("clear")}>清空展示</button>
              <button
                onClick={() =>
                  api
                    .exportResult(doc, slot, key)
                    .catch(() => note("另存失败，请选择新文件"))
                }
              >
                另存
              </button>
            </>
          )}
          <button aria-expanded={history} onClick={() => toggle(!history)}>
            历史 {list.Items.length}
          </button>
        </div>
        {history && (
          <section className="py-history">
            <label>
              普通历史保留{" "}
              <select
                value={list.Keep}
                onChange={(e) =>
                  void refresh("keep", undefined, +e.target.value)
                }
              >
                {[1, 5, 10, 20, 50].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>{" "}
              次
            </label>
            {list.Items.map((r) => (
              <div key={r.ID}>
                <button
                  disabled={r.State === "running"}
                  aria-pressed={key === r.ID}
                  onClick={() =>
                    void refresh("list", undefined, undefined, r.ID)
                  }
                >
                  {r.Starred ? "★ " : ""}
                  {new Date(r.Started).toLocaleString()} · {states[r.State]} ·{" "}
                  {r.Elapsed} ms
                </button>
                <button
                  disabled={r.State === "running"}
                  onClick={() => {
                    if (confirm("删除这次运行记录及不再使用的资源？"))
                      void refresh("delete", r.ID);
                  }}
                >
                  删除
                </button>
              </div>
            ))}
            {payload && (
              <details>
                <summary>查看当时的代码</summary>
                <pre>{payload.Code}</pre>
              </details>
            )}
          </section>
        )}
        {payload && selected && (
          <section className="py-meta">
            {new Date(selected.Started).toLocaleString()}{" "}
            {selected.Session !== token && " · 来自上次会话"}{" "}
            {payload.Code !== b.text &&
              " · 代码已修改，结果可能过时，变量可能保留旧值"}
          </section>
        )}
        {busy && live && <section className="py-live">{live}</section>}
        {!payload && <pre>{message}</pre>}
        {payload?.Outputs?.map((item, i) => (
          <Output key={key + i} item={item} />
        ))}
      </div>
    </div>
  );
}
