import { useState } from "react";
import type { Row, Field } from "./dataset";

// Only copy the selected display strings. Never carry record metadata,
// attachments, local links or computed values into the static result.
export function Snapshot({
  fields,
  rows,
  close,
}: {
  fields: Field[];
  rows: Row[];
  close: () => void;
}) {
  const allowed = fields.filter((f) =>
    [
      "text",
      "number",
      "bool",
      "select",
      "multi",
      "status",
      "date",
      "time",
      "tags",
    ].includes(f.Kind),
  );
  const [snapshot, show] = useState<string[][]>(),
    [error, warn] = useState("");
  return (
    <div className="ds-config">
      <div className="ds-line">
        <strong>公开预览 · 仅在本机生成</strong>
        <button className="end" onClick={close}>
          关闭预览
        </button>
      </div>
      {snapshot ? (
        <>
          <div className="ds-scroll" data-snapshot>
            <table>
              <thead>
                <tr>
                  {snapshot[0].map((x, i) => (
                    <th key={i}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {snapshot.slice(1).map((r, i) => (
                  <tr key={i}>
                    {r.map((x, j) => (
                      <td key={j}>{x}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button onClick={() => show(undefined)}>重新选择</button>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const selected = allowed.filter((x) => form.has("field-" + x.ID)),
              title = form.has("title");
            const chosen = rows.filter((x) => form.has("record-" + x.ID));
            if (!chosen.length || (!selected.length && !title)) {
              warn("至少选择一行和一列。");
              return;
            }
            show([
              [...(title ? ["记录名称"] : []), ...selected.map((f) => f.Name)],
              ...chosen.map((r) => [
                ...(title ? [r.Title] : []),
                ...selected.map((f) => {
                  const v = r.Values[f.ID] ?? "";
                  return f.Kind === "bool" && v
                    ? v === "true"
                      ? "是"
                      : "否"
                    : v;
                }),
              ]),
            ]);
          }}
        >
          <p>
            请核对要展示的内容。隐藏列、详情、关联、附件、网址与公式不会加入快照。
          </p>
          <div className="ds-line">
            列
            <label className="tick">
              <input type="checkbox" name="title" />
              记录名称
            </label>
            {allowed.map((f) => (
              <label key={f.ID} className="tick">
                <input type="checkbox" name={"field-" + f.ID} />
                {f.Name}
              </label>
            ))}
          </div>
          <div className="ds-line">
            行
            {rows.map((r) => (
              <label key={r.ID} className="tick">
                <input type="checkbox" name={"record-" + r.ID} />
                {r.Title}
              </label>
            ))}
          </div>
          {error && <p role="alert">{error}</p>}
          <button className="ds-primary">生成静态预览</button>
        </form>
      )}
    </div>
  );
}
