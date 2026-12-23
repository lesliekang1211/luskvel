// Plot the recorded NumPy samples. No text in the editor is ever executed.
const source = String.raw`I(x)/I_0 = \mathrm{sinc}^2(\frac{a x}{\lambda L})\,\cos^2(\frac{\pi d x}{\lambda L})`;
function formula() {
  return `<details class="equation" id="eq"><summary title="显示或隐藏原始 LaTeX"><math display="block" aria-label="归一化双缝光强">
 <mfrac><mrow><mi>I</mi><mo>(</mo><mi>x</mi><mo>)</mo></mrow><msub><mi>I</mi><mn>0</mn></msub></mfrac><mo>=</mo>
 <msup><mi mathvariant="normal">sinc</mi><mn>2</mn></msup><mo>(</mo><mfrac><mrow><mi>a</mi><mi>x</mi></mrow><mrow><mi>λ</mi><mi>L</mi></mrow></mfrac><mo>)</mo>
 <mspace width=".3em"/><msup><mi>cos</mi><mn>2</mn></msup><mo>(</mo><mfrac><mrow><mi>π</mi><mi>d</mi><mi>x</mi></mrow><mrow><mi>λ</mi><mi>L</mi></mrow></mfrac><mo>)</mo></math><span>(1)</span></summary>
 <code>${source}</code></details>`;
}
function code() {
  const g = cases[pending].gap.toFixed(2);
  return `import numpy as np
lam, L, a, d = 532e-6, 1200, 0.05, ${g}
x = np.linspace(-16, 16, 801)
u = x / (lam * L)
I = np.sinc(a*u)**2 * np.cos(np.pi*d*u)**2
print(f"Δx = {lam*L/d:.4f} mm")`;
}
function cell() {
  const syntax = code()
    .split("\n")
    .map(
      (s, i) =>
        `<div><i>${i + 1}</i>${s.replace(/".*"|\b(import|as)\b|\b(np|print|linspace|sinc|cos)\b|\b\d+(?:\.\d+)?(?:e-6)?/g, (v, kw, fn) => `<span class="${kw ? "kw" : fn ? "fn" : v.startsWith('"') ? "str" : "val"}">${v}</span>`)}</div>`,
    )
    .join("");
  return `<section id="cell"><div class="cell-head">${icon("code")} Python <span>·</span> <span>NumPy</span><div class="push"></div>${button("copy", "copy", "复制源代码")}${button("run", "play", "回放 Python 结果 · Ctrl+Enter", "运行", "play")}</div><pre aria-label="Python 源代码">${syntax}</pre></section>`;
}
function resultText() {
  return `<div class="result">${icon("check", 16)}<code>Δx = ${cases[current].pitch.toFixed(4)} mm</code><span class="push"></span>${pending === current ? "已计算 · 801 点" : "参数已修改，显示上次结果"}</div>`;
}
function parameter() {
  return `<label class="parameter">缝间距 <i>d</i><select aria-label="缝间距" id="gap">${cases.map((item, i) => `<option value="${i}" ${i === pending ? "selected" : ""}>${item.gap.toFixed(2)} mm</option>`).join("")}</select></label>`;
}
function chart() {
  const { intensity, gap } = cases[current];
  return `<figure id="plot">
 <figcaption><strong>${A ? "<em>图 1</em>" : " "}归一化光强</strong><span class="push"></span><span class="key">光强</span><button class="key dashed" aria-pressed="${env}" data-do="envelope" title="切换衍射包络">包络</button></figcaption>
 <div class="strip" role="img" aria-label="模拟光屏上的双缝干涉条纹，颜色随主题变化"><span style="background:linear-gradient(90deg,${intensity.map((y) => "rgba(var(--beam)," + Math.pow(y, 0.56).toFixed(3) + ")").join(",")})"></span></div>
 <div class="plot" role="img" aria-label="缝间距 ${gap} 毫米时的光强曲线。中心峰值为 1，两侧对称。"></div>
 <div class="plot-footer"><button data-do="table">${icon("table", 14)}采样表</button><span>屏上位置 <i>x</i> / mm</span><button data-do="csv" title="导出当前数据">${icon("export", 14)}CSV</button></div></figure>`;
}
function draw(el) {
  if (!el || !el.clientWidth) return;
  const w = el.clientWidth,
    h = el.clientHeight;
  const l = 31,
    r = w - 13,
    t = 12,
    b = h - 23;
  const { intensity, envelope } = cases[current];
  const pts = (arr) =>
    arr
      .map(
        (v, i) =>
          (((r - l) * i) / 800 + l).toFixed(2) +
          "," +
          (b - (b - t) * v).toFixed(2),
      )
      .join(" ");
  let grid = "";
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    const y = b - (b - t) * v;
    grid += `<path d="M${l} ${y}H${r}" stroke="var(--grid)"/><text x="${l - 6}" y="${y + 4}" text-anchor="end">${v}</text>`;
  }
  for (let v = -16; v <= 16; v += w < 330 ? 8 : 4) {
    const x = l + ((r - l) * (v + 16)) / 32;
    grid += `<path d="M${x} ${t}V${b}" stroke="var(--grid)"/><text x="${x}" y="${b + 17}" text-anchor="middle">${v}</text>`;
  }
  el.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="area" x2="0" y2="1"><stop stop-color="var(--trace)" stop-opacity=".32"/><stop offset="1" stop-color="var(--trace)" stop-opacity=".035"/></linearGradient></defs>${grid}
 <polygon points="${l},${b} ${pts(intensity)} ${r},${b}" fill="url(#area)"/>
 <polyline points="${pts(intensity)}" fill="none" stroke="var(--trace)" stroke-width="2" stroke-linejoin="round"/>
 <polyline points="${pts(envelope)}" fill="none" opacity="${env ? 1 : 0}" stroke="var(--envelope)" stroke-width="1.6" stroke-dasharray="5 4"/>
 <g id="cursor" visibility="hidden"><path stroke="var(--muted)" d="M0 ${t}V${b}"/><circle r="4" fill="var(--trace)" stroke="var(--paper)"/></g></svg><output hidden></output>`;
  const cursor = el.querySelector("g"),
    tip = el.querySelector("output");
  el.onpointermove = (e) => {
    const i = Math.min(
      800,
      Math.max(
        0,
        Math.round(
          ((e.clientX - el.getBoundingClientRect().left - l) * 800) / (r - l),
        ),
      ),
    );
    const x = l + (i * (r - l)) / 800;
    cursor.setAttribute("visibility", "visible");
    cursor.setAttribute("transform", "translate(" + x + " 0)");
    cursor.lastChild.setAttribute("cy", b - (b - t) * intensity[i]);
    tip.innerText = `${(i / 25 - 16).toFixed(2)} mm · ${intensity[i].toFixed(4)}`;
    tip.hidden = false;
    tip.style.left = Math.max(0, Math.min(x + 8, w - tip.offsetWidth)) + "px";
  };
  el.onpointerleave = () => {
    cursor.setAttribute("visibility", "hidden");
    tip.hidden = true;
  };
}
function points() {
  const { intensity, envelope } = cases[current];
  return intensity.map((v, i) => [
    (i / 25 - 16).toFixed(2),
    v.toFixed(6),
    envelope[i].toFixed(6),
  ]);
}
function download() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [
        ["x_mm,intensity,envelope", ...points().map((r) => r.join(","))].join(
          "\n",
        ),
      ],
      { type: "text/csv" },
    ),
  );
  a.download = "double-slit-" + cases[current].gap + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 500);
}
