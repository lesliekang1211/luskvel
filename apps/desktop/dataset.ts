export const kinds = {
  text: "文本",
  number: "数字",
  bool: "布尔",
  date: "日期",
  time: "时间",
  select: "单选",
  multi: "多选",
  status: "状态",
  tags: "标签",
  url: "网址",
  link: "关联",
  file: "附件",
  image: "图片",
  formula: "公式",
};
export type Field = {
  ID: string;
  Name: string;
  Kind: keyof typeof kinds;
  Config: string;
};
export type Row = {
  ID: string;
  Title: string;
  Detail: string;
  Seq: number;
  Created: number;
  Updated: number;
  Values: Record<string, string>;
};
export type View = {
  ID: string;
  Name: string;
  Kind: "board" | "table";
  Filter: string;
  Query: string;
  Group: string;
  Sort: string;
  Desc: boolean;
  Hidden: string[];
};
export type Info = { ID: string; Owner: string; Name: string; Rev: number };
export type Data = Info & {
  Rows: Row[];
  Fields: Field[];
  Views: View[];
  High: number;
};
export type DatasetAPI = (
  op: "list" | "get" | "save" | "restore",
  dataset?: Partial<Data>,
  version?: number,
) => Promise<{ List: Info[]; History: number[]; Data: Data | null }>;
export const uid = () => crypto.randomUUID();
export function newView(Kind: View["Kind"], Name: string, Group = ""): View {
  return {
    ID: uid(),
    Name,
    Kind,
    Group,
    Filter: "",
    Sort: "",
    Desc: false,
    Query: "",
    Hidden: [],
  };
}
export function dataset(Owner: string, Name: string): Data {
  const status: Field = {
    ID: uid(),
    Name: "状态",
    Kind: "status",
    Config: "待实验,进行中,已完成",
  };
  return {
    ID: uid(),
    Owner,
    Name,
    Rev: 0,
    High: 0,
    Fields: [status, { ID: uid(), Name: "读数", Kind: "number", Config: "" }],
    Rows: [],
    Views: [
      newView("table", "全部记录"),
      newView("board", "实验进展", status.ID),
    ],
  };
}

// Restricted arithmetic only. A shared budget also limits nested references.
export function cell(fields: Field[], row: Row, f: Field): string {
  if (f.Kind !== "formula") return row.Values[f.ID] ?? "";
  const active = new Set<string>();
  let budget = 512;
  function evaluate(field: Field): number {
    if (active.has(field.ID)) throw Error("循环引用");
    if (field.Kind === "number") {
      const value = row.Values[field.ID];
      if (!value) throw Error("");
      return Number(value);
    }
    if (field.Kind !== "formula") throw Error("需要数字");
    active.add(field.ID);
    const tokens = field.Config.match(/\[[^\]]+\]|\d+(?:\.\d+)?|[^\s]/gu) ?? [];
    let i = 0;
    function atom(): number {
      if (--budget < 0) throw Error("过于复杂");
      const t = tokens[i++];
      if (t === "-") return -atom();
      if (t === "(") {
        const n = sum();
        if (tokens[i++] !== ")") throw Error("缺少右括号");
        return n;
      }
      if (t?.startsWith("[") && t.endsWith("]")) {
        const ref = fields.find((x) => x.Name === t.slice(1, -1));
        if (!ref) throw Error("未知字段");
        return evaluate(ref);
      }
      if (!t || !Number.isFinite(Number(t))) throw Error("表达式错误");
      return Number(t);
    }
    function product() {
      let n = atom();
      while (tokens[i] === "*" || tokens[i] === "/") {
        const op = tokens[i++],
          x = atom();
        if (op === "/" && x === 0) throw Error("除数为零");
        n = op === "*" ? n * x : n / x;
      }
      return n;
    }
    function sum() {
      let n = product();
      while (tokens[i] === "+" || tokens[i] === "-")
        n += (tokens[i++] === "+" ? 1 : -1) * product();
      return n;
    }
    const n = sum();
    if (i !== tokens.length || !Number.isFinite(n)) throw Error("表达式错误");
    active.delete(field.ID);
    return n;
  }
  try {
    return String(Number(evaluate(f).toPrecision(12)));
  } catch (e) {
    return e instanceof Error && e.message ? "#" + e.message : "";
  }
}
export function stats(rows: Row[], fields: Field[], field: Field) {
  const nums = rows
    .map((r) => cell(fields, r, field))
    .filter((v) => v !== "" && Number.isFinite(+v))
    .map(Number);
  const total = nums.reduce((a, b) => a + b, 0);
  return nums.length
    ? "计数 " +
        nums.length +
        "　求和 " +
        Number(total.toPrecision(12)) +
        "　平均 " +
        Number((total / nums.length).toPrecision(12))
    : "计数 0";
}
