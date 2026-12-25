import { useState, useEffect } from "react";
import { Action } from "./ui";
import type { Model } from "./model";
import "./python.css";
const api = window.notes;
export function Environment({ m }: { m: Model }) {
  const id = m.doc.id;
  const [env, set] = useState<Awaited<ReturnType<typeof api.environment>>>(),
    [global, scope] = useState(false),
    [waiting, busy] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    let valid = true;
    api
      .environment(id)
      .then((e) => {
        if (valid) set(e);
      })
      .catch(() => fail("无法读取环境"));
    return () => {
      valid = false;
    };
  }, [id]);
  async function act(op: string, index?: number) {
    fail("");
    busy(true);
    try {
      if (op === "restart") {
        if (
          !confirm(
            "清空本文档的 Python 变量？运行记录将保留，下次运行时启动新会话。",
          )
        )
          return;
        await api.restart(id);
        m.report("已重置会话");
        window.dispatchEvent(new Event("session-change"));
      } else {
        const next = await api.environment(id, op, index, global);
        set(next);
        if (next.message === "环境设置已保存")
          window.dispatchEvent(new Event("session-change"));
      }
    } catch (e) {
      fail(
        String(e).includes("-32006")
          ? "请等待计算完成或先中断"
          : "操作失败，请检查解释器、依赖和网络。",
      );
    } finally {
      busy(false);
    }
  }
  return (
    <>
      <Action
        icon="terminal"
        label="Python 环境"
        popoverTarget="environment"
        title={env?.path || "Python 环境"}
      />
      <div popover="auto" id="environment" className="popup">
        <strong>Python · {env?.custom ? "文档专用" : "全局默认"}</strong>
        <code>{env?.path || "尚未找到解释器"}</code>
        {env && !env.available && (
          <span role="alert">解释器不可用，请重新选择。</span>
        )}
        <fieldset disabled={waiting}>
          <label>
            <input
              type="checkbox"
              checked={global}
              onChange={(e) => scope(e.target.checked)}
            />{" "}
            设置全局默认（保留文档专用设置）
          </label>
          <select
            aria-label="发现的解释器"
            value=""
            onChange={(e) => void act("select", Number(e.target.value))}
          >
            <option disabled value="">
              选择检测到的环境…
            </option>
            {env?.options.map((p, i) => (
              <option key={p} value={i}>
                {p}
              </option>
            ))}
          </select>
          <button onClick={() => act("pick")}>选择 python.exe…</button>
          <button
            disabled={!env?.custom || global}
            onClick={() => act("inherit")}
          >
            恢复跟随全局
          </button>
          <button disabled={!env?.available} onClick={() => act("check")}>
            检查当前依赖
          </button>
          {env?.missing && (
            <button onClick={() => act("install")}>安装缺失依赖…</button>
          )}
          <button onClick={() => act("restart")}>重启本文档会话</button>
        </fieldset>
        {error ? (
          <span role="alert">{error}</span>
        ) : (
          <span aria-live="polite">
            {waiting ? "正在处理…" : env?.message || "仅在运行代码时启动会话"}
          </span>
        )}
      </div>
    </>
  );
}
