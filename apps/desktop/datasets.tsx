import { locate } from "./search";
import { Views } from "./views";
import { useEffect, useState } from "react";
import {
  type Data,
  type Row,
  type Field,
  type Info,
  dataset,
  uid,
  kinds,
  cell,
} from "./dataset";
import { type Model } from "./model";
import type { Asset } from "./timeline";
import { Action, Icon } from "./ui";
import "./datasets.css";

type Options = Map<string, string>;
function Input({
  f,
  r,
  options,
  files,
}: {
  f: Field;
  r: Row;
  options: Options;
  files: Asset[];
}) {
  const v = r.Values[f.ID] ?? "",
    kind = f.Kind;
  const props = { name: f.ID, "aria-label": f.Name };
  if (
    ["select", "multi", "status", "bool", "link", "file", "image"].includes(
      kind,
    )
  ) {
    const choices =
      kind === "link"
        ? options
        : kind === "file" || kind === "image"
          ? new Map(
              files
                .filter(
                  (a) =>
                    kind === "file" ||
                    /\.(png|jpg|jpeg|webp|gif)$/i.test(a.Name),
                )
                .map((a) => [a.Hash, a.Name]),
            )
          : kind === "bool"
            ? new Map([
                ["true", "是"],
                ["false", "否"],
              ])
            : new Map(f.Config.split(",").map((x) => [x, x]));
    return (
      <select
        {...props}
        multiple={kind === "multi"}
        defaultValue={kind === "multi" ? v.split(",") : v}
      >
        {kind !== "multi" && <option value="">未设置</option>}
        {v && !choices.has(v) && kind !== "multi" && (
          <option value={v}>目标不可用</option>
        )}
        {[...choices].map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <input
      {...props}
      maxLength={8000}
      type={kind === "tags" ? "text" : kind}
      step={kind === "number" ? "any" : undefined}
      defaultValue={v}
    />
  );
}
type Tools = { data: Data; save: (d: Data) => void };
function AddField({ data, save }: Tools) {
  const [kind, choose] = useState<Field["Kind"]>("text");
  const choice = ["select", "multi", "status"].includes(kind);
  return (
    <form
      className="ds-form"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const Name = String(form.get("name")).trim(),
          config = String(form.get("config") ?? "").trim();
        const Config = choice
          ? Array.from(
              new Set(
                config
                  .split(/[,，]/)
                  .map((x) => x.trim())
                  .filter(Boolean),
              ),
            ).join(",")
          : config;
        if (
          !Name ||
          data.Fields.some((f) => f.Name === Name) ||
          ((choice || kind === "formula") && !Config)
        )
          return;
        save({
          ...data,
          Fields: [...data.Fields, { ID: uid(), Name, Kind: kind, Config }],
        });
      }}
    >
      <label>
        属性名称
        <input
          name="name"
          autoFocus
          required
          maxLength={120}
          onChange={(e) =>
            e.target.setCustomValidity(
              data.Fields.some((f) => f.Name === e.target.value.trim())
                ? "名称已存在"
                : "",
            )
          }
        />
      </label>
      <label>
        类型
        <select
          name="kind"
          value={kind}
          onChange={(e) => choose(e.target.value as Field["Kind"])}
        >
          {Object.entries(kinds).map(([k, t]) => (
            <option key={k} value={k}>
              {t}
            </option>
          ))}
        </select>
      </label>
      {(choice || kind === "formula") && (
        <label>
          {choice ? "选项，用逗号分隔" : "公式，支持加减乘除和括号"}
          <input
            key={kind}
            name="config"
            maxLength={512}
            required
            placeholder={choice ? "对照组,实验组" : "[读数] * 2"}
          />
        </label>
      )}
      <button className="ds-primary">添加属性</button>
    </form>
  );
}
function Details({
  data,
  save,
  row,
  options,
  files,
  jump,
}: {
  jump: (v: string) => void;
  row: Row;
  options: Options;
  files: Asset[];
} & Tools) {
  return (
    <form
      className="ds-details"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const Values = Object.fromEntries(
          data.Fields.filter((f) => f.Kind !== "formula").map((f) => [
            f.ID,
            form.getAll(f.ID).join(","),
          ]),
        );
        const next = {
          ...row,
          Values,
          Title: String(form.get("title")).trim(),
          Detail: String(form.get("detail")),
        };
        save({
          ...data,
          Rows: row.Seq
            ? data.Rows.map((r) => (r.ID === row.ID ? next : r))
            : [...data.Rows, next],
        });
      }}
    >
      <div className="ds-form">
        <label>
          记录名称
          <input
            autoFocus
            name="title"
            defaultValue={row.Title}
            maxLength={120}
            required
          />
        </label>
        {data.Fields.map((f) => (
          <label key={f.ID}>
            {f.Name}
            {f.Kind === "formula" ? (
              <output title={f.Config}>
                {cell(data.Fields, row, f) || "保存后计算"}
              </output>
            ) : (
              <Input f={f} r={row} files={files} options={options} />
            )}
          </label>
        ))}
      </div>
      <label>
        记录详情
        <textarea
          name="detail"
          defaultValue={row.Detail}
          rows={3}
          maxLength={40000}
        />
      </label>
      <div className="ds-line">
        {data.Fields.filter((f) => f.Kind === "link" && row.Values[f.ID]).map(
          (f) => (
            <button
              type="button"
              key={f.ID}
              disabled={!options.has(row.Values[f.ID])}
              onClick={() => jump(row.Values[f.ID])}
            >
              打开已保存的{f.Name}
            </button>
          ),
        )}
        <button className="ds-primary">保存记录</button>
        {row.Seq > 0 && (
          <>
            <small>
              #{row.Seq}　创建 {new Date(row.Created).toLocaleString()}　修改{" "}
              {new Date(row.Updated).toLocaleString()}
            </small>
            <button
              type="button"
              className="end"
              onClick={() => {
                if (confirm("删除这条记录？可从集合历史恢复。"))
                  save({
                    ...data,
                    Rows: data.Rows.filter((x) => x.ID !== row.ID),
                  });
              }}
            >
              删除记录
            </button>
          </>
        )}
      </div>
    </form>
  );
}
export function Datasets({ m, close }: { m: Model; close: () => void }) {
  const [list, items] = useState<Info[]>([]),
    [d, set] = useState<Data>(),
    [history, versions] = useState<number[]>([]),
    [busy, wait] = useState(true),
    [error, warn] = useState(""),
    [mode, edit] = useState<"new" | "field" | Row>(),
    [files, assets] = useState<Asset[]>([]);
  const [dirty, changed] = useState(false);
  const [undo, stack] = useState<number[]>([]);
  const api = window.notes.dataset;
  async function run(
    op: Parameters<typeof api>[0],
    input?: Partial<Data>,
    version?: number,
    back = false,
  ) {
    wait(true);
    warn("");
    try {
      let result = await api(op, input, version);
      if (op === "list") {
        items(result.List);
        if (!result.List.length) {
          edit("new");
          return;
        }
        result = await api("get", result.List[0]);
      }
      const data = result.Data!;
      set(data);
      changed(false);
      versions(result.History);
      edit(undefined);
      stack(
        op === "get" || d?.ID !== data.ID
          ? []
          : back
            ? undo.slice(1)
            : [d.Rev, ...undo].filter((v) => result.History.includes(v)),
      );
      items((old) =>
        [
          ...old.filter((x) => x.ID !== data.ID),
          { Name: data.Name, ID: data.ID, Owner: data.Owner, Rev: data.Rev },
        ].sort((a, b) => a.Name.localeCompare(b.Name)),
      );
    } catch {
      warn("操作失败。请检查名称、字段值及关联，或重新载入最新版本。");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void run("list");
    void window.notes
      .journal({ op: "list", id: m.doc.id })
      .then((x) => assets(x.Attachments ?? []))
      .catch(() => warn("附件列表读取失败"));
  }, []);
  const save = (data: Data) => void run("save", data);
  const options = new Map([
    ...m.docs.map((x) => ["doc:" + x.id, "文档 · " + x.title] as const),
    ...m.doc.blocks.map(
      (x) => ["block:" + x.id, "块 · " + x.text.slice(0, 45)] as const,
    ),
    ...(d?.Rows.map((x) => ["row:" + x.ID, "记录 · " + x.Title] as const) ??
      []),
  ]);
  const format = (r: Row, f: Field) => {
    const v = cell(d!.Fields, r, f);
    if (!v) return "—";
    if (f.Kind === "link") return options.get(v) ?? "其他文档的块或已失效";
    if (f.Kind === "file" || f.Kind === "image")
      return files.find((x) => x.Hash === v)?.Name ?? "附件不可用";
    return f.Kind === "bool" ? (v === "true" ? "是" : "否") : v;
  };
  return (
    <div
      className="datasets"
      data-dirty={dirty}
      onChangeCapture={(e) => {
        if (
          (e.target as Element).closest(".ds-details,.ds-create,form.ds-form")
        )
          changed(true);
      }}
      data-guarded={busy}
      data-rev={d?.Rev}
    >
      <aside>
        <div className="ds-line">
          <Icon name="dataset" />
          <strong>数据集合</strong>
          <Action
            className="end"
            icon="plus"
            label="新建集合"
            disabled={busy || dirty}
            onClick={() => edit("new")}
          />
        </div>
        {list.map((x) => (
          <button
            key={x.ID}
            disabled={busy || dirty}
            aria-current={x.ID === d?.ID}
            onClick={() => run("get", x)}
          >
            <Icon name="dataset" />
            {x.Name}
          </button>
        ))}
        <button onClick={close} disabled={busy || dirty}>
          <Icon name="book" />
          返回文档
        </button>
      </aside>
      <div className="ds-content" aria-label="集合工作区">
        {error && <p role="alert">{error}</p>}
        {dirty && <small>编辑中 · 请保存或取消后切换页面</small>}
        <fieldset disabled={busy}>
          {!d && !busy && !mode && (
            <button onClick={() => edit("new")}>新建集合</button>
          )}
          {mode === "new" && (
            <form
              className="ds-create"
              onSubmit={(e) => {
                e.preventDefault();
                save(
                  dataset(
                    m.doc.id,
                    String(new FormData(e.currentTarget).get("name")).trim(),
                  ),
                );
              }}
            >
              <h1>新建集合</h1>
              <p>所属文档　{m.doc.title}</p>
              <label>
                集合名称
                <input
                  name="name"
                  placeholder="例如，双缝干涉测量"
                  required
                  maxLength={120}
                  autoFocus
                />
              </label>
              <div className="ds-line">
                <button className="ds-primary">创建集合</button>
                <button
                  type="button"
                  onClick={() => {
                    changed(false);
                    edit(undefined);
                    warn("");
                  }}
                >
                  取消
                </button>
              </div>
            </form>
          )}
          {d && mode !== "new" && (
            <>
              <div className="ds-line">
                <small>
                  {m.docs.find((x) => x.id === d.Owner)?.title ?? "来源不可用"}
                  　/　仅本地　·　修订 {d.Rev}
                </small>
                <button
                  className="end"
                  disabled={dirty || !undo.length}
                  onClick={() => run("restore", d, undo[0], true)}
                >
                  撤销更改
                </button>
                <select
                  aria-label="集合历史"
                  disabled={dirty}
                  value=""
                  onChange={(e) => run("restore", d, +e.target.value)}
                >
                  <option value="" disabled>
                    恢复历史
                  </option>
                  {history.map((v) => (
                    <option key={v} value={v}>
                      修订 {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ds-line">
                <h1>{d.Name}</h1>
                {mode ? (
                  <button
                    className="end"
                    onClick={() => {
                      changed(false);
                      edit(undefined);
                    }}
                  >
                    取消编辑
                  </button>
                ) : (
                  <>
                    <button className="end" onClick={() => edit("field")}>
                      添加属性
                    </button>
                    <button
                      className="ds-primary"
                      onClick={() =>
                        edit({
                          Title: "",
                          Detail: "",
                          Values: {},
                          Seq: 0,
                          ID: uid(),
                          Created: 0,
                          Updated: 0,
                        })
                      }
                    >
                      <Icon name="plus" />
                      新建记录
                    </button>
                  </>
                )}
              </div>
              {mode === "field" && <AddField data={d} save={save} />}
              {typeof mode === "object" && (
                <Details
                  data={d}
                  jump={(value) => {
                    if (dirty) {
                      warn("请先保存记录或取消编辑");
                      return;
                    }
                    const [kind, id] = value.split(":");
                    if (kind === "row") {
                      edit(d.Rows.find((x) => x.ID === id));
                      return;
                    }
                    close();
                    void locate(
                      m,
                      kind === "doc" ? id : m.doc.id,
                      kind === "block" ? id : "",
                    );
                  }}
                  row={mode}
                  key={mode.ID}
                  save={save}
                  files={files}
                  options={options}
                />
              )}
              <div hidden={!!mode}>
                <Views
                  key={d.ID}
                  data={d}
                  save={save}
                  edit={edit}
                  format={format}
                />
              </div>
            </>
          )}
        </fieldset>
      </div>
    </div>
  );
}
