import { Snapshot } from "./snapshot";
import { useState } from "react";
import {
  kinds,
  newView,
  stats,
  type Field,
  type Data,
  type Row,
  type View,
} from "./dataset";
import { Icon } from "./ui";

type Props = {
  data: Data;
  save: (d: Data) => void;
  edit: (r: Row) => void;
  format: (r: Row, f: Field) => string;
};
export function Views({ data: d, edit, save, format }: Props) {
  const [active, choose] = useState(""),
    [panel, toggle] = useState(""),
    [target, over] = useState<string>();
  const v = d.Views.find((x) => x.ID === active) ?? d.Views[0];
  if (!v)
    return (
      <button
        onClick={() => save({ ...d, Views: [newView("table", "全部记录")] })}
      >
        添加表格视图
      </button>
    );
  const fields = d.Fields.filter((f) => !v.Hidden.includes(f.ID));
  const groups = d.Fields.filter((f) => ["status", "select"].includes(f.Kind));
  const group = groups.find((f) => f.ID === v.Group),
    filter = d.Fields.find((f) => f.ID === v.Filter),
    order = d.Fields.find((f) => f.ID === v.Sort);
  const rows = d.Rows.filter(
    (r) =>
      !v.Query ||
      (filter ? format(r, filter) : r.Title)
        .toLowerCase()
        .includes(v.Query.toLowerCase()),
  );
  if (order)
    rows.sort((a, b) => {
      const x = format(a, order),
        y = format(b, order);
      return (
        (v.Desc ? -1 : 1) *
        (["number", "formula"].includes(order.Kind) &&
        Number.isFinite(+x) &&
        Number.isFinite(+y)
          ? +x - +y
          : x.localeCompare(y, "zh", { numeric: true }))
      );
    });
  const lanes = new Map<string, Row[]>();
  if (group) for (const value of group.Config.split(",")) lanes.set(value, []);
  for (const r of rows) {
    const value = group ? r.Values[group.ID] || "" : "";
    if (!lanes.has(value)) lanes.set(value, []);
    lanes.get(value)!.push(r);
  }
  function move(id: string, lane: string) {
    if (!group) return;
    const row = d.Rows.find((r) => r.ID === id);
    if (!row || (row.Values[group.ID] || "") === lane) return;
    save({
      ...d,
      Rows: d.Rows.map((x) =>
        x === row ? { ...x, Values: { ...x.Values, [group.ID]: lane } } : x,
      ),
    });
  }
  const controls = (items: Field[]) =>
    items.map((f) => (
      <option key={f.ID} value={f.ID}>
        {f.Name}
      </option>
    ));
  function change(Views: View[], next = v.ID) {
    save({ ...d, Views });
    choose(next);
    toggle("");
  }
  const board = v.Kind === "board";
  return (
    <>
      <div className="ds-line view-tabs">
        {d.Views.map((x) => (
          <button
            key={x.ID}
            aria-pressed={x === v}
            onClick={() => {
              choose(x.ID);
              toggle("");
            }}
          >
            <Icon name={x.Kind === "table" ? "dataset" : "panel"} />
            {x.Name}
          </button>
        ))}
        <button onClick={() => toggle(panel === "add" ? "" : "add")}>
          ＋ 视图
        </button>
        <button className="end" onClick={() => toggle("snapshot")}>
          公开预览
        </button>
        <button
          aria-expanded={panel === "settings"}
          onClick={() => toggle(panel === "settings" ? "" : "settings")}
        >
          筛选与视图设置
        </button>
      </div>
      {panel === "snapshot" && (
        <Snapshot
          key={d.Rev}
          rows={rows}
          fields={fields}
          close={() => toggle("")}
        />
      )}
      {panel === "add" && (
        <form
          className="ds-line"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const kind = form.get("type") === "board" ? "board" : "table";
            const next = newView(
              kind,
              String(form.get("view")).trim(),
              kind === "board" ? groups[0].ID : "",
            );
            change([...d.Views, next], next.ID);
          }}
        >
          <input
            placeholder="视图名称"
            aria-label="视图名称"
            name="view"
            required
            maxLength={120}
          />
          <select name="type" aria-label="视图类型">
            <option value="table">表格</option>
            <option value="board" disabled={!groups.length}>
              看板
            </option>
          </select>
          <button className="ds-primary">创建视图</button>
        </form>
      )}
      {panel === "settings" && (
        <form
          className="ds-config"
          key={v.ID}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const value = (key: string) => String(form.get(key) ?? "");
            const next = {
              ...v,
              Filter: value("filter"),
              Query: value("query").trim(),
              Group: value("group"),
              Sort: value("sort"),
              Desc: form.has("desc"),
              Hidden: form.getAll("hidden").map(String),
            };
            change(d.Views.map((x) => (x === v ? next : x)));
          }}
        >
          <div className="ds-line">
            <label>
              筛选字段
              <select name="filter" defaultValue={v.Filter}>
                <option value="">记录名称</option>
                {controls(d.Fields)}
              </select>
            </label>
            <label>
              包含
              <input name="query" maxLength={300} defaultValue={v.Query} />
            </label>
            <label>
              分组
              <select name="group" defaultValue={v.Group}>
                {!board && <option value="">不分组</option>}
                {controls(groups)}
              </select>
            </label>
            <label>
              排序
              <select name="sort" defaultValue={v.Sort}>
                <option value="">创建顺序</option>
                {controls(d.Fields)}
              </select>
            </label>
            <label className="tick">
              <input type="checkbox" name="desc" defaultChecked={v.Desc} />
              降序
            </label>
          </div>
          <div className="ds-line">
            隐藏列
            {d.Fields.map((f) => (
              <label key={f.ID} className="tick">
                <input
                  type="checkbox"
                  name="hidden"
                  defaultChecked={v.Hidden.includes(f.ID)}
                  value={f.ID}
                />
                {f.Name}
              </label>
            ))}
          </div>
          <div className="ds-line">
            <button className="ds-primary">应用设置</button>
            <button
              type="button"
              className="end"
              disabled={d.Views.length === 1}
              onClick={() => {
                const rest = d.Views.filter((x) => x !== v);
                change(rest, rest[0].ID);
              }}
            >
              删除视图并保留记录
            </button>
          </div>
        </form>
      )}
      {panel !== "snapshot" && (
        <>
          {" "}
          {v.Query && (
            <div className="ds-line">
              <small>
                {filter?.Name ?? "记录名称"} 包含「{v.Query}」 · {rows.length}{" "}
                条
              </small>
              <button
                onClick={() =>
                  change(
                    d.Views.map((x) => (x === v ? { ...v, Query: "" } : x)),
                  )
                }
              >
                清除筛选
              </button>
            </div>
          )}
          {board && group ? (
            <div className="ds-board">
              {[...lanes].map(([lane, items]) => (
                <section
                  key={lane}
                  data-lane={lane}
                  className={lane === target ? "drop" : ""}
                  onDragOver={(e) => {
                    if (
                      e.dataTransfer.types.includes("application/x-luskvel-row")
                    ) {
                      e.preventDefault();
                      over(lane);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node))
                      over(undefined);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    over(undefined);
                    move(
                      e.dataTransfer.getData("application/x-luskvel-row"),
                      lane,
                    );
                  }}
                >
                  <h3>
                    {lane || "未设置"} <small>{items.length}</small>
                  </h3>
                  {items.map((r) => (
                    <button
                      className="ds-card"
                      key={r.ID}
                      draggable
                      onClick={() => edit(r)}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          "application/x-luskvel-row",
                          r.ID,
                        );
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={() => over(undefined)}
                    >
                      <strong>{r.Title}</strong>
                      {fields
                        .filter((f) => f !== group)
                        .map((f) => (
                          <span key={f.ID}>
                            <small>{f.Name}</small> {format(r, f)}
                          </span>
                        ))}
                    </button>
                  ))}
                </section>
              ))}
            </div>
          ) : (
            <div className="ds-scroll">
              <table>
                <thead>
                  <tr>
                    <th>记录名称</th>
                    {fields.map((f) => (
                      <th key={f.ID} title={f.Config}>
                        {f.Name}
                        {kinds[f.Kind] !== f.Name && (
                          <small>　{kinds[f.Kind]}</small>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                {[...lanes].map(([lane, items]) => (
                  <tbody key={lane}>
                    {group && (
                      <tr>
                        <th colSpan={fields.length + 1}>
                          {lane || "未设置"} · {items.length}
                        </th>
                      </tr>
                    )}
                    {items.map((r) => (
                      <tr key={r.ID}>
                        <td>
                          <button onClick={() => edit(r)}>{r.Title}</button>
                        </td>
                        {fields.map((f) => (
                          <td key={f.ID}>{format(r, f)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                ))}
                <tfoot>
                  <tr>
                    <td>{rows.length} 条记录</td>
                    {fields.map((f) => (
                      <td key={f.ID}>
                        {["number", "formula"].includes(f.Kind) &&
                          stats(rows, d.Fields, f)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
