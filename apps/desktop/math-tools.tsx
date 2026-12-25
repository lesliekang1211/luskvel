import { useState } from "react";
import type { MathfieldElement } from "mathlive";

const palette: Record<string, string[][]> = {
  常用: [
    ["分式", "a⁄b", "\\frac{#?}{#?}", "frac"],
    ["根式", "√", "\\sqrt{#?}", "sqrt"],
    ["上标", "xⁿ", "^{#?}"],
    ["下标", "xₙ", "_{#?}"],
    ["向量", "a⃗", "\\vec{#?}", "vec"],
    ["范数", "‖x‖", "\\lVert #? \\rVert", "norm"],
    ["帽子", "â", "\\hat{#?}", "hat"],
    ["平均", "ā", "\\bar{#?}", "bar"],
    ["时间导数", "ẋ", "\\dot{#?}", "dot"],
  ],
  微积分: [
    ["积分", "∫", "\\int_{#?}^{#?} #? \\,\\mathrm{d}#?", "int"],
    ["偏导", "∂", "\\frac{\\partial #?}{\\partial #?}", "partial"],
    ["求和", "∑", "\\sum_{#?}^{#?} #?", "sum"],
    ["连乘", "∏", "\\prod_{#?}^{#?} #?", "prod"],
    ["极限", "lim", "\\lim_{#?\\to #?} #?", "lim"],
    ["无穷", "∞", "\\infty", "infty"],
    ["梯度", "∇", "\\nabla", "nabla"],
  ],
  希腊字母:
    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega"
      .split(" ")
      .map((name, i) => [
        name,
        Array.from("αβγδεζηθικλμνξοπρστυφχψωΓΔΘΛΞΠΣΥΦΨΩ")[i],
        name === "omicron" ? "o" : "\\" + name,
        name,
      ]),
  概率统计: [
    ["概率", "P(A)", "P\\left(#?\\right)", "prob"],
    ["条件概率", "P(A|B)", "P\\left(#?\\mid #?\\right)", "cond"],
    ["期望", "𝔼", "\\mathbb{E}\\left[#?\\right]", "expect"],
    ["方差", "Var", "\\operatorname{Var}\\left(#?\\right)", "var"],
    ["正态分布", "𝒩", "\\mathcal{N}\\left(#?,#?\\right)", "normal"],
  ],
  集合逻辑: [
    ["属于", "∈", "\\in"],
    ["子集", "⊆", "\\subseteq"],
    ["交集", "∩", "\\cap"],
    ["并集", "∪", "\\cup"],
    ["空集", "∅", "\\emptyset"],
    ["任意", "∀", "\\forall", "forall"],
    ["存在", "∃", "\\exists", "exists"],
    ["且", "∧", "\\land"],
    ["或", "∨", "\\lor"],
    ["推出", "⇒", "\\Rightarrow"],
    ["等价", "⇔", "\\iff"],
  ],
};
const abbreviations = new Map(
  Object.values(palette)
    .flat()
    .filter((x) => x[3])
    .map((x) => [x[3], x[2]]),
);
type Template = { name: string; latex: string };
const storage = "math.templates.v1";
function saved(): Template[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storage) ?? "[]");
    if (Array.isArray(data))
      return data.filter(
        (t) => typeof t?.name === "string" && typeof t?.latex === "string",
      );
  } catch {}
  return [];
}

export function insert(mf: MathfieldElement, latex: string) {
  mf.focus();
  mf.insert(latex, {
    format: "latex",
    selectionMode: latex.includes("#?") ? "placeholder" : "after",
  });
}
export function expand(mf: MathfieldElement) {
  if (!mf.selectionIsCollapsed || mf.mode !== "math") return false;
  const end = mf.position;
  const token = mf
    .getValue(0, end, "latex")
    .match(/(?:^|[^a-zA-Z\\])([A-Za-z]+)$/)?.[1];
  if (!token || end < token.length) return false;
  const latex =
    abbreviations.get(token) ?? saved().find((t) => t.name === token)?.latex;
  if (!latex || mf.getValue(end - token.length, end, "latex") !== token)
    return false;
  // A selection command ends MathLive's typing group before replacing the word.
  mf.executeCommand("extendSelectionBackward");
  mf.selection = { ranges: [[end - token.length, end]] };
  insert(mf, latex);
  return true;
}

function Templates({
  put,
  raw,
}: {
  put: (latex: string) => void;
  raw: string;
}) {
  const [items, set] = useState(saved);
  const [name, rename] = useState(""),
    [latex, edit] = useState(""),
    [error, warn] = useState("");
  function store(data: Template[]) {
    try {
      localStorage.setItem(storage, JSON.stringify(data));
      set(data);
      warn("");
      return true;
    } catch {
      warn("无法写入本机设置，请检查可用空间。");
      return false;
    }
  }
  function save() {
    if (
      !/^[a-zA-Z]{1,24}$/.test(name) ||
      abbreviations.has(name) ||
      !latex.trim()
    ) {
      warn("请用 1–24 个英文字母，避开内置缩写，并填写 LaTeX。");
      return;
    }
    if (items.some((t) => t.name === name) && !confirm("覆盖同名公式模板？"))
      return;
    if (store([...items.filter((t) => t.name !== name), { name, latex }])) {
      rename("");
      edit("");
    }
  }
  return (
    <>
      <div className="math-row">
        <input
          aria-label="模板缩写"
          placeholder="英文缩写"
          value={name}
          maxLength={24}
          onChange={(e) => rename(e.target.value)}
        />
        <input
          aria-label="模板源码"
          placeholder="LaTeX，#? 表示占位符"
          value={latex}
          maxLength={4096}
          onChange={(e) => edit(e.target.value)}
        />
        <button disabled={!raw || raw.length > 4096} onClick={() => edit(raw)}>
          取当前式
        </button>
        <button onClick={save}>保存模板</button>
      </div>
      <div className="math-row">
        {items.map((t) => (
          <span key={t.name}>
            <button title={t.latex} onClick={() => put(t.latex)}>
              {t.name}
            </button>
            <button
              aria-label={"删除模板 " + t.name}
              onClick={() => {
                if (confirm("删除本机模板 " + t.name + "？"))
                  store(items.filter((x) => x !== t));
              }}
            >
              ×
            </button>
          </span>
        ))}
        <small>保存在本机。输入完整缩写后按空格。</small>
      </div>
      {error && <div role="alert">{error}</div>}
    </>
  );
}

const brackets = {
  pmatrix: "圆括号",
  bmatrix: "方括号",
  Bmatrix: "花括号",
  vmatrix: "单竖线",
  Vmatrix: "双竖线",
  matrix: "无括号",
};
const operations = [
  ["加行", "addRowAfter"],
  ["删行", "removeRow"],
  ["加列", "addColumnAfter"],
  ["删列", "removeColumn"],
] as const;
function grid(kind: string, lines: string[]) {
  return "\\begin{" + kind + "}" + lines.join(" \\\\ ") + "\\end{" + kind + "}";
}
function aligned(line: string) {
  if (/(?<!\\)&/.test(line)) return line;
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\") {
      i++;
      continue;
    }
    if (line[i] === "{") depth++;
    if (line[i] === "}") depth--;
    if (!depth && line[i] === "=")
      return line.slice(0, i) + "&" + line.slice(i);
  }
  return line;
}
export function MathTools({
  field,
  raw,
}: {
  field: React.RefObject<MathfieldElement | null>;
  raw: string;
}) {
  const [group, choose] = useState("常用"),
    [kind, bracket] = useState("pmatrix");
  const [rows, height] = useState(2),
    [cols, width] = useState(2),
    [lines, write] = useState("");
  const put = (latex: string) => {
    if (field.current) insert(field.current, latex);
  };
  function size(label: string, n: number, set: (x: number) => void) {
    return (
      <label>
        {label}
        <select
          aria-label={"矩阵" + label}
          value={n}
          onChange={(e) => set(+e.target.value)}
        >
          {Array.from({ length: 9 }, (_, i) => (
            <option key={i}>{i + 1}</option>
          ))}
        </select>
      </label>
    );
  }
  const cases = group === "分段";
  const matrix = group === "矩阵";
  return (
    <div
      className="math-tools"
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest("button")) e.preventDefault();
      }}
    >
      <div className="math-row">
        <select
          aria-label="公式结构"
          value={group}
          onChange={(e) => choose(e.target.value)}
        >
          {[
            ...Object.keys(palette),
            "矩阵",
            "分段",
            "多行对齐",
            "我的模板",
          ].map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        {palette[group]?.map(([label, glyph, latex, name]) => (
          <button
            key={label}
            className="symbol"
            aria-label={label}
            title={label + (name ? " · " + name + " + 空格" : "")}
            onClick={() => put(latex)}
          >
            {glyph}
          </button>
        ))}
        {matrix && (
          <>
            {size("行", rows, height)}
            {size("列", cols, width)}
            <select
              aria-label="矩阵括号"
              value={kind}
              onChange={(e) => bracket(e.target.value)}
            >
              {Object.entries(brackets).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </>
        )}
        {(matrix || cases) && (
          <button
            onClick={() =>
              put(
                grid(
                  cases ? "cases" : kind,
                  Array(rows).fill(
                    Array(cases ? 2 : cols)
                      .fill("#?")
                      .join(" & "),
                  ),
                ),
              )
            }
          >
            {cases ? "插入分段" : "插入矩阵"}
          </button>
        )}
        {cases && <small>每行左侧填表达式，右侧填条件。</small>}
        {group === "多行对齐" && (
          <small>每行一式，按首个等号对齐，或用 &amp; 指定位置。</small>
        )}
        {group === "我的模板" && <small>可视化输入专用</small>}
      </div>
      {(matrix || cases) && (
        <div className="math-row">
          <small>光标所在处</small>
          {operations.slice(0, cases ? 2 : 4).map(([label, cmd]) => (
            <button
              key={cmd}
              onClick={() => {
                field.current?.focus();
                field.current?.executeCommand(cmd);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {group === "多行对齐" && (
        <div className="math-row">
          <textarea
            aria-label="多行公式"
            rows={2}
            placeholder={"x = a + b\ny &= c"}
            value={lines}
            onChange={(e) => write(e.target.value)}
          />
          <button
            disabled={!lines.trim()}
            onClick={() =>
              put(
                grid(
                  "aligned",
                  lines
                    .split("\n")
                    .filter((s) => s.trim())
                    .map(aligned),
                ),
              )
            }
          >
            插入对齐
          </button>
        </div>
      )}
      {group === "我的模板" && <Templates put={put} raw={raw} />}
    </div>
  );
}
