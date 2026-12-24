import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Model } from "./model";
import { Action } from "./ui";
const labels = {
  interval: "间隔小时",
  Hours: "全部保留小时",
  Days: "按日保留天数",
  Weeks: "按周保留周数",
  Months: "按月保留月数",
};
type Policy = Record<keyof typeof labels, number>;
type Op =
  | "tick"
  | "status"
  | "init"
  | "policy"
  | "save"
  | "stop"
  | "export"
  | "list"
  | "restore"
  | "import";
export type Request = {
  op: Op;
  password?: string;
  recovery?: string;
  theme?: string;
  point?: string;
  policy?: Policy;
};
export type Report = {
  dir?: string;
  last?: number;
  policy?: Policy;
  encrypted?: boolean;
  points?: string[];
  source?: string;
  restored?: string;
  key?: string;
  skipped?: boolean;
  canceled?: boolean;
};
function theme() {
  return (
    localStorage.getItem("luskvel.appearance") ??
    window.notes.initialTheme ??
    "system"
  );
}
export function Backups({ m }: { m: Model }) {
  const [open, set] = useState(false);
  useEffect(() => {
    async function tick() {
      try {
        await window.notes.backup({ op: "tick", theme: theme() });
      } catch {
        m.report("备份失败，请检查备份盘、空间和权限。连接后自动重试。");
      }
    }
    void tick();
    const timer = setInterval(tick, 60000);
    return () => clearInterval(timer);
  }, [m]);
  return (
    <>
      <Action
        icon="archive"
        label="备份与迁移"
        id="backup"
        size={18}
        onClick={() => void m.structure(async () => set(true))}
      />
      {open && createPortal(<Panel close={() => set(false)} />, document.body)}
    </>
  );
}
function Panel({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [report, set] = useState<Report>({}),
    [policy, change] = useState<Policy>(),
    [tab, switchTab] = useState(0),
    [mode, choose] = useState("password"),
    [secret, edit] = useState(""),
    [key, reveal] = useState(""),
    [points, list] = useState<string[]>([]),
    [point, select] = useState(""),
    [source, from] = useState(""),
    [restored, to] = useState(""),
    [busy, lock] = useState(false),
    [message, say] = useState(""),
    [error, warn] = useState("");
  const valid = mode === "plain" || !!secret.trim();
  const allowed =
    policy &&
    Object.values(policy).every(
      (n) => Number.isInteger(n) && n > 0 && n <= 8760,
    );
  async function run(op: Op) {
    if (busy) return;
    if (
      op === "stop" &&
      !confirm("停止此目录的定时备份？原有恢复点将完整保留。")
    )
      return;
    lock(true);
    warn("");
    say("");
    try {
      const result = await window.notes.backup({
        op,
        theme: theme(),
        password: mode === "password" ? secret : "",
        recovery: mode === "recovery" ? secret.trim() : "",
        point: point || undefined,
        policy: op === "policy" || op === "init" ? policy : undefined,
      });
      if (result.canceled) return;
      if (result.policy) {
        set(result);
        change(result.policy);
      }
      if (result.points) {
        list(result.points);
        select(result.points[0] ?? "");
        from(result.source ?? "");
      }
      if (result.restored) to(result.restored);
      if (op !== "list" && op !== "status") edit("");
      if (result.key) reveal(result.key);
      say(
        result.skipped
          ? "没有变化，已跳过本次备份。"
          : {
              status: "",
              init: "首次备份完成，定时备份已开启。",
              save: "已备份并校验。",
              export: "已导出独立完整包并校验。",
              import: "恢复完成。",
              restore: "恢复完成。",
              policy: "计划已更新。",
              stop: "已停止自动备份。",
              list: result.points?.length
                ? "选择要恢复的时间。"
                : "未找到恢复点。",
              tick: "",
            }[op],
      );
    } catch {
      warn(
        tab === 2
          ? "恢复未完成。请检查解锁方式、备份完整性，并选择可写的空目录。"
          : "操作未完成。请检查备份盘、空间、权限和文件完整性，导出时请选择新文件。",
      );
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    ref.current?.showModal();
    void run("status");
  }, []);
  const fields = (
    <div className="jrow">
      <select
        aria-label="加密方式"
        value={mode}
        onChange={(e) => {
          choose(e.target.value);
          edit("");
        }}
      >
        <option value="password">{tab === 2 ? "备份密码" : "密码加密"}</option>
        {tab === 2 && <option value="recovery">恢复密钥</option>}
        <option value="plain">未加密</option>
      </select>
      {mode !== "plain" && (
        <input
          type="password"
          aria-label="解锁凭据"
          autoComplete="off"
          value={secret}
          maxLength={mode === "recovery" ? 128 : 1024}
          onChange={(e) => edit(e.target.value)}
          placeholder={
            mode === "recovery"
              ? "输入离线恢复密钥"
              : tab === 2
                ? "输入备份密码"
                : "设置独立的备份密码"
          }
        />
      )}
    </div>
  );
  return (
    <dialog
      aria-label="备份与迁移"
      className="journal backups"
      ref={ref}
      onCancel={(e) => {
        if (busy || key) e.preventDefault();
      }}
      onClose={close}
    >
      <div className="jrow">
        <strong>备份与迁移</strong>
        <Action
          icon="x"
          className="end"
          label="关闭备份"
          disabled={busy || !!key}
          onClick={close}
        />
      </div>
      {key ? (
        <>
          <strong>请单独保管恢复密钥</strong>
          <p>仅显示一次。请复制并离线保存，避免与备份放在一起。</p>
          <div className="jrow">
            <input
              readOnly
              aria-label="恢复密钥"
              value={key}
              onFocus={(e) => e.target.select()}
            />
            <button className="commit" onClick={() => reveal("")}>
              已保存密钥
            </button>
          </div>
        </>
      ) : (
        <fieldset disabled={busy}>
          <div className="jrow">
            {["自动备份", "导出完整包", "离线恢复"].map((t, i) => (
              <button
                key={t}
                aria-pressed={tab === i}
                onClick={() => {
                  switchTab(i);
                  say("");
                  warn("");
                  edit("");
                  choose("password");
                  to("");
                  list([]);
                  select("");
                  from("");
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {tab === 0 && report.dir ? (
            <>
              <p>
                上次检查　{new Date(report.last!).toLocaleString()}　
                {report.encrypted ? "已加密" : "未加密"}
              </p>
              <p className="path">{report.dir}</p>
              <div className="jrow">
                <button className="commit" onClick={() => run("save")}>
                  立即备份
                </button>
                <button onClick={() => run("stop")}>停止自动备份</button>
              </div>
            </>
          ) : (
            <>
              <p>
                {tab === 2
                  ? "从独立包或自动备份目录恢复到空目录，保留当前工作空间。"
                  : "包含仅本地笔记、历史、回收站和附件。云盘可能自动上传这些内容。"}
              </p>
              {fields}
              {tab !== 2 && mode === "password" && (
                <p>若密码和恢复密钥均遗失，原设备又不可用，将无法恢复。</p>
              )}
              {tab === 1 && (
                <button
                  className="commit"
                  disabled={!valid}
                  onClick={() => run("export")}
                >
                  导出到新文件
                </button>
              )}
              {tab === 2 && (
                <>
                  <div className="jrow">
                    <button disabled={!valid} onClick={() => run("import")}>
                      从完整包恢复
                    </button>
                    <button disabled={!valid} onClick={() => run("list")}>
                      选择自动备份目录
                    </button>
                  </div>
                  {source && <p className="path">{source}</p>}
                  {points.length > 0 && (
                    <div className="jrow">
                      <select
                        aria-label="恢复时间"
                        value={point}
                        onChange={(e) => select(e.target.value)}
                      >
                        {points.map((p) => (
                          <option key={p} value={p}>
                            {new Date(Number(p.split(".")[0])).toLocaleString()}
                          </option>
                        ))}
                      </select>
                      <button disabled={!valid} onClick={() => run("restore")}>
                        恢复到空目录
                      </button>
                    </div>
                  )}
                  {restored && (
                    <>
                      <p>
                        退出后使用以下参数打开。Python 环境需在本机重新配置。
                      </p>
                      <div className="path">--profile="{restored}"</div>
                    </>
                  )}
                </>
              )}
            </>
          )}
          {tab === 0 && policy && (
            <>
              <div className="plan">
                {(Object.keys(labels) as (keyof Policy)[]).map((k) => (
                  <label key={k}>
                    {labels[k]}
                    <input
                      type="number"
                      min={1}
                      max={8760}
                      value={policy[k]}
                      onChange={(e) =>
                        change({ ...policy, [k]: Number(e.target.value) })
                      }
                    />
                  </label>
                ))}
              </div>
              <p>
                每天、每周、每月各留一份，合并保留。新备份校验后才清理过期恢复点。
              </p>
              <button
                className="commit"
                disabled={!allowed || (!report.dir && !valid)}
                onClick={() => run(report.dir ? "policy" : "init")}
              >
                {report.dir ? "更新计划" : "选择目录并首次备份"}
              </button>
            </>
          )}
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
      <div role="status">{busy ? "处理中…" : message}</div>
    </dialog>
  );
}
