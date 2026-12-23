const root = document.documentElement,
  view = root.dataset.view,
  A = view === "a",
  B = view === "b",
  C = view === "c";
const $ = (s) => document.querySelector(s);
const app = $("#app"),
  dialog = $("dialog");
const esc = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const tree = [
  ["波动光学", [1, 0, 2, 3, 4]],
  ["实验与数据", [5, 6, 7]],
  ["论文研读", [8, 9]],
  ["研究日志", [10, 11]],
];
const docs = [
  [
    "双缝干涉的光强分布",
    "增大缝间距，干涉条纹会变密。若单缝宽度、波长与屏距不变，衍射包络也会变窄吗？",
    "wave",
  ],
  [
    "惠更斯原理",
    "将波面上各点视作次级波源。两条等宽狭缝在相同照明下产生相干次波，观察面上的振幅由两路贡献叠加。",
    "file",
  ],
  [
    "单缝衍射",
    "单缝宽度 a 决定主瓣宽度。取 a = 0.05 mm，代入 x₁ = λL/a，第一暗纹距中心 12.768 mm。",
    "chart",
  ],
  [
    "夫琅禾费近似",
    "在远场、小角度条件下用 x/L 近似 sin θ。将同一近似用于双缝相位差和单缝衍射因子。",
    "math",
  ],
  [
    "条纹可见度",
    "采用 (Imax − Imin)/(Imax + Imin) 度量条纹可见度。实际测量时应先扣除背景，再比较同一区间内的极值。",
    "file",
  ],
  [
    "参数扫描记录",
    "扫描 d = 0.15 至 0.35 mm，每次增加 0.05 mm。双缝干涉的载波周期从 4.2560 mm 缩至 1.8240 mm。",
    "table",
  ],
  [
    "光路与标定",
    "记录波长 532 nm，屏距 1200 mm。模拟观察屏覆盖 −16 至 16 mm，801 点等距采样，间隔 0.04 mm。",
    "flask",
  ],
  [
    "强度归一化",
    "以中心强度为 1，对称点成对检查。若中心偏离零坐标，先校正原点，再比较两个方向的极小值。",
    "code",
  ],
  [
    "傅里叶光学",
    "单个矩形孔径的远场振幅呈 sinc 形。将孔径平移并叠加，相位因子会在光强中产生余弦平方项。",
    "book",
  ],
  [
    "相干光与偏振",
    "两束光的偏振方向也影响干涉项。当前数值模型限定两路振幅相等、同向偏振且完全相干。",
    "book",
  ],
  [
    "采样误差分析",
    "对照解析周期与离散样本，注意衍射包络会使局部峰位偏离理想等间距位置。不要用单个峰位直接估计缝间距。",
    "file",
  ],
  [
    "下一轮实验",
    "保持缝间距不变，只改变单缝宽度。预测中央衍射峰宽度，记录缺级位置，再与双缝光强曲线对照。",
    "file",
  ],
];
const labels = ["理论模型", "数值计算", "光强分布", "结果讨论"];
const initial = docs.map((d) => d[1]);
let active = 0,
  current = 2,
  pending = 2,
  env = true,
  mode = "plot";
let collapsed = new Set([2, 3]),
  saved = new Set([0, 5]),
  back = [],
  forward = [];
let hideNav = false,
  hideSide = false,
  focus = false;
let peek = false,
  reveal = false;
const small = matchMedia("(max-width:1099px)"),
  tiny = matchMedia("(max-width:740px)");
const sideVisible = () =>
  !(B && active) && !hideSide && !focus && (!small.matches || peek);
const historyRuns = [2];
root.dataset.theme = location.hash === "#dark" ? "dark" : "light";
const button = (act, ico, name, label = "", cls = "") =>
  `<button class="${cls}" data-do="${act}" title="${name}" aria-label="${name}">${ico ? icon(ico) : ""}${label}</button>`;
const link = (i, cls = "", name = docs[i][0]) =>
  `<button data-do="doc:${i}" title="${docs[i][0]}" class="doc ${cls}" ${active === i ? 'aria-current="page"' : ""}>${icon(docs[i][2], 16)}<span>${name}</span></button>`;
const mark = () => `<div class="brand">${logo}Luskvel</div>`;
const group = () => tree.find(([_, ids]) => ids.includes(active))[0];
function themeButton() {
  const dark = root.dataset.theme === "dark";
  return button(
    "theme",
    dark ? "sun" : "moon",
    dark ? "切换浅色模式" : "切换深色模式",
  );
}
function nav() {
  return `<nav aria-label="文档树">
 ${tree
   .map(
     ([name, ids], i) => `<div class="group">
 <button data-do="fold:${i}" aria-expanded="${!collapsed.has(i)}">${icon(collapsed.has(i) ? "right" : "down", 14)}${icon(i === 0 ? "book" : i === 2 ? "layers" : "folder", 17)}${name}${C ? "<small>" + ids.length + "</small>" : ""}</button>
 ${collapsed.has(i) ? "" : `<div class="branch">${ids.map((id) => link(id)).join("")}</div>`}
 </div>`,
   )
   .join("")}</nav>`;
}
function rail() {
  return `<div class="rail">${logo}${button("nav", "book", "笔记本", "", hideNav ? "" : "on")}${button("search", "search", "搜索笔记")}${button("favorites", "bookmark", "收藏的笔记")}${button("history", "clock", "运行记录")}<div class="push"></div>${button("info", "settings", "外观与快捷键")}</div>`;
}
function sidebar() {
  const fast = `<button class="search" data-do="search">${icon("search")}快速查找 <kbd>Ctrl P</kbd></button>`;
  return `<aside>${C ? '<div class="pane-title">' + icon("layers") + '文档管理<span class="push"></span>' + button("search", "search", "快速查找") + "</div>" : mark()}
 ${C ? "" : fast}
 ${A ? button("favorites", "star", "收藏的笔记", "我的收藏", "wide") : ""}
 <div class="treehead">${C ? "本地笔记本" : "笔记本"}${button("foldAll", "layers", "展开或折叠全部")}</div>
 ${nav()}
 ${C ? `<div class="outline"><div class="pane-title">${icon("outline")}文档大纲</div>${active === 0 ? labels.map((n, i) => button("jump:" + i, ["math", "code", "chart", "file"][i], n, n)).join("") : link(active)}</div>` : ""}
 <div class="spacer"></div>
 ${A ? button("info", "settings", "外观与快捷键", "阅读设置", "wide") : `<div class="local">${icon("lock", 15)} 仅本地工作空间</div>`}
 </aside>`;
}
function tools() {
  return `<div class="toolbar">
 ${button("nav", "panel", "显示或隐藏文档树")}
 <button aria-label="后退" title="后退" data-do="back" ${back.length ? "" : "disabled"}>${icon("left")}</button>
 <button aria-label="前进" title="前进" data-do="forward" ${forward.length ? "" : "disabled"}>${icon("right")}</button>
 <span class="divider"></span>
 <div class="crumb">${group()}${icon("right", 13)}<span>${docs[active][0]}</span></div>
 <span class="push"></span>
 ${button("favorite", "star", saved.has(active) ? "取消收藏" : "收藏笔记", "", saved.has(active) ? "starred" : "")}
 ${button("focus", "focus", "切换专注模式 · F8", "", focus ? "on" : "")}
 ${A ? button("search", "search", "查找笔记") : button("side", "inspectors", B ? (active ? "返回双缝干涉实验" : "切换实验面板") : "切换关联面板", "", sideVisible() ? "on" : "")}
 ${C ? "" : themeButton()}</div>`;
}
function tabs() {
  return `<div class="tabs">${[active, ...[0, 2, 5].filter((i) => i !== active)]
    .slice(0, 3)
    .map((id) => link(id))
    .join("")}${button("search", "plus", "打开笔记")}</div>`;
}
function status() {
  return `<footer><a href="index.html" title="返回方案对照">${icon("grid", 14)}方案 ${view.toUpperCase()}</a><span class="divider"></span><span id="state" role="status">${icon("check", 14)}示例副本</span><span class="push"></span>
 <span id="count">${docs[active][1].length} 字正文</span><span class="divider"></span>
 <button data-do="history">${icon("terminal", 14)}Python · 结果回放</button>
 ${C ? '<span class="divider"></span>UTF-8' : ""}${button("info", "settings", "外观与快捷键")}</footer>`;
}
function output() {
  if (mode === "table") return table();
  if (mode === "history") return runs();
  return chart();
}
function table() {
  return `<div class="dataTable"><table><thead><tr><th>x / mm</th><th>I / I₀</th><th>包络</th></tr></thead><tbody>${points()
    .map(
      (row) => "<tr>" + row.map((v) => "<td>" + v + "</td>").join("") + "</tr>",
    )
    .join("")}</tbody></table></div>`;
}
function runs() {
  return `<div class="runs">${historyRuns.map((n, i) => `<button data-do="case:${n}">${icon("check")}[${historyRuns.length - i}]　d = ${cases[n].gap.toFixed(2)} mm<span>Δx = ${cases[n].pitch.toFixed(4)} mm</span></button>`).join("")}</div>`;
}
function lab() {
  return `<section class="lab">
 <div class="pane-title">${icon("flask", 19)}实验面板<span class="push"></span>${button("side", "x", "收起实验面板")}</div>
 <div class="switch">${["光强图", "采样表", "运行记录"].map((s, i) => button("mode:" + i, "", s, s, ["plot", "table", "history"][i] === mode ? "selected" : "")).join("")}</div>
 <div class="labin"><div class="instruments">${pending !== current ? '<small role="status">仍显示上次结果 · d = ' + cases[current].gap.toFixed(2) + " mm</small>" : ""}${output()}</div>
 <div class="readout"><div>载波周期 Δx<strong>${cases[current].pitch.toFixed(4)} <small>mm</small></strong></div><div>首个零点 x₁<strong>${cases[current].zero.toFixed(3)} <small>mm</small></strong></div></div>
 <div class="conditions"><div class="pane-title">${icon("settings")}实验参数<span class="push"></span>${button("reset", "reset", "恢复默认值")}</div>
 ${parameter()}<label>波长 λ<span>532 nm</span></label><label>单缝宽度 a<span>0.05 mm</span></label><label>屏距 L<span>1200 mm</span></label></div>
 ${button("run", "play", "回放当前参数的计算结果", pending === current ? "重新运行" : "应用参数并运行", "primary")}
 </div></section>`;
}
function map() {
  const pts = [
    [132, 99],
    [55, 48],
    [201, 43],
    [223, 136],
    [95, 164],
    [37, 120],
    [147, 23],
    [158, 178],
    [69, 86],
    [204, 93],
    [116, 53],
    [191, 157],
  ];
  const palette = ["var(--accent)", "var(--purple)", "var(--clay)"];
  const edges = pts
    .flatMap(([x, y], i) =>
      pts
        .slice(i + 1)
        .map(([a, b]) =>
          Math.hypot(x - a, y - b) < 86 || i === 0
            ? `<path d="M${x} ${y}L${a} ${b}"/>`
            : "",
        ),
    )
    .join("");
  return `<svg class="map" viewBox="0 0 260 205" aria-label="局部关联图，选中节点打开笔记">
 <g stroke="var(--edges)" stroke-width="1">${edges}</g>
 ${pts.map(([x, y], i) => `<g tabindex="0" role="button" aria-label="${docs[i][0]}" data-do="doc:${i}" transform="translate(${x} ${y})"><title>${docs[i][0]}</title><circle r="13" fill="transparent"/>${active === i ? '<circle r="14" fill="var(--accent)" opacity=".2"/>' : ""}<circle r="${i === active ? 8 : 5}" fill="${i === active ? "var(--accent)" : palette[i % 3]}"/>${i < 6 ? `<text y="${i === 0 ? 24 : i === 1 || i === 2 ? -11 : 18}">${["双缝干涉", "惠更斯", "单缝衍射", "远场", "可见度", "参数扫描"][i]}</text>` : ""}</g>`).join("")}</svg>`;
}
function relations() {
  return `<section class="relations">
 <div class="pane-title">${icon("graph")}局部关系图<span class="push"></span>${button("side", "x", "隐藏关联面板")}</div>${map()}
 <div class="pane-title">${icon("link")}相关笔记 <small>3</small></div>
 ${(active === 0 ? [2, 5, 10] : [0, 3, 6, 9].filter((i) => i !== active).slice(0, 3)).map((i) => `<button data-do="doc:${i}" class="ref"><strong>${icon(docs[i][2], 15)}${docs[i][0]}</strong><span>${docs[i][1]}</span></button>`).join("")}
 <div class="pane-title">${icon("tag")}文档属性</div>
 <dl><dt>位置</dt><dd>${group()}</dd><dt>类型</dt><dd>${active === 0 ? "数值实验" : "研究笔记"}</dd><dt>访问</dt><dd>${icon("lock", 13)}仅本地</dd></dl>
 </section>`;
}
function article() {
  const pitch = cases[current].pitch.toFixed(4);
  const head = `<h1>${docs[active][0]}</h1>
 <div class="byline">${icon("book", 15)}${group()}<span>·</span>2026 年 12 月 22 日 ${A ? "" : "<span>·</span>" + icon("tag", 14) + "物理光学"}</div>
 <p class="prose" role="textbox" aria-label="编辑示例正文" contenteditable="plaintext-only" spellcheck="false">${esc(docs[active][1])}</p>`;
  if (active !== 0)
    return (
      head +
      `<h2>关联实验</h2>${link(0, "related")}<p>${initial[0]}</p>${formula()}${chart()}`
    );
  const model = `<h2 id="theory">理论模型</h2><p>在远场小角度近似下，两条等宽狭缝的归一化光强为</p>${formula()}<p class="def">其中 <i>a</i> 为单缝宽度，<i>d</i> 为缝间距，sinc 采用归一化定义。</p>`;
  const setup = `<div class="setup"><h2>数值计算</h2>${B && sideVisible() ? "" : parameter()}</div>`;
  const inline = `<div class="inlineOut">${chart()}</div>`;
  const discussion = `<h2 id="discussion">结果讨论</h2><p>当缝间距为 ${cases[current].gap.toFixed(2)} mm 时，干涉载波周期为 <strong>${pitch} mm</strong>。首个包络零点仍位于 ±12.768 mm，符合预期。</p>`;
  if (A)
    return head + model + setup + cell() + resultText() + inline + discussion;
  if (C)
    return (
      head +
      model +
      setup +
      cell() +
      `<div class="dock"><div class="pane-title">${icon("terminal")}运行输出 <span class="push"></span>${button("history", "clock", "运行记录", "历史")}</div>${resultText()}${inline}</div>` +
      discussion
    );
  return (
    head +
    model +
    setup +
    cell() +
    resultText() +
    (sideVisible() ? "" : `<div class="inlineB">${chart()}</div>`) +
    discussion
  );
}
function render(keep = true) {
  const old = $("article")?.scrollTop || 0,
    side = $("aside")?.scrollTop || 0,
    labTop = $(".labin")?.scrollTop || 0;
  const wasOpen = $("#eq")?.open,
    relationTop = $(".relations")?.scrollTop || 0;
  root.classList.toggle("peek", peek);
  root.classList.toggle("reveal", reveal);
  root.classList.toggle("no-nav", hideNav);
  root.classList.toggle("no-side", hideSide);
  root.classList.toggle("focus", focus);
  root.classList.toggle("reference", active !== 0);
  app.innerHTML = `${C ? `<header>${mark()}${button("search", "search", "快速查找", "搜索标题与正文 <kbd>Ctrl P</kbd>", "search")}<div>${button("favorites", "star", "收藏夹")}${button("history", "clock", "运行记录")}${themeButton()}</div></header>` : ""}
 <div class="workspace">${B ? rail() : ""}${sidebar()}<div class="center">${A ? "" : tabs()}${tools()}<article><div class="page">${article()}</div></article></div>${sideVisible() ? (C ? relations() : B ? lab() : "") : ""}</div>${status()}`;
  if (keep) {
    $("article").scrollTop = old;
    $("aside").scrollTop = side;
    if ($(".labin")) $(".labin").scrollTop = labTop;
    if ($(".relations")) $(".relations").scrollTop = relationTop;
    if (wasOpen) $("#eq").open = true;
  }
  observer.disconnect();
  document.querySelectorAll(".plot").forEach((el) => observer.observe(el));
  drawAll();
  state();
}
const observer = new ResizeObserver(() => drawAll());
function drawAll() {
  document.querySelectorAll(".plot").forEach(draw);
}
function state() {
  $("#state").innerHTML =
    icon("check", 14) +
    (docs[active][1] === initial[active] ? "示例副本" : "已暂存 · 本次预览");
  $("#count").innerText = docs[active][1].length + " 字正文";
}
let timer;
function toast(msg) {
  const el = $("#notice");
  el.textContent = msg;
  clearTimeout(timer);
  timer = setTimeout(() => (el.textContent = ""), 2400);
}
function modal(title, body) {
  dialog.innerHTML = `<div class="pane-title">${title}<span class="push"></span>${button("close", "x", "关闭")}</div><div class="modal-body">${body}</div>`;
  if (!dialog.open) dialog.showModal();
}
function navigate(id, push = true) {
  if (dialog.open) dialog.close();
  if (push && id !== active) {
    back.push(active);
    forward = [];
  }
  reveal = peek = false;
  active = id;
  collapsed.delete(tree.findIndex(([_, ids]) => ids.includes(active)));
  render(false);
}
function find() {
  modal(
    "快速查找",
    `<input type="search" aria-label="搜索文档" placeholder="输入标题或正文关键词"><div class="hits"></div>`,
  );
  const field = dialog.querySelector("input");
  field.oninput = () => {
    const hit = docs
      .map((d, i) =>
        d
          .slice(0, 2)
          .join(" ")
          .toLowerCase()
          .includes(field.value.trim().toLowerCase())
          ? link(i)
          : "",
      )
      .join("");
    $(".hits").innerHTML = hit || "<p>未找到笔记，请缩短关键词。</p>";
  };
  field.onkeydown = (e) => {
    if (!e.isComposing && e.key === "Enter") $(".hits button")?.click();
  };
  field.oninput();
  field.focus();
}
function run() {
  if (active !== 0) return;
  modal(
    "运行双缝干涉计算",
    `<p>缝间距 <strong>${cases[pending].gap.toFixed(2)} mm</strong>，波长 532 nm。此原型回放本机 NumPy 生成的 801 个样本，不会执行任意代码。</p><pre>${code()}</pre><div class="actions">${button("close", "", "取消", "取消")}${button("confirm", "play", "载入结果", "载入结果", "primary")}</div>`,
  );
}
function act(key) {
  const [name, n] = key.split(":"),
    i = Number(n);
  switch (name) {
    case "doc":
      return navigate(i);
    case "close":
      return dialog.close();
    case "theme":
      root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
      history.replaceState(null, "", "#" + root.dataset.theme);
      break;
    case "nav":
      if (tiny.matches) {
        focus = hideNav = peek = false;
        reveal = !reveal;
      } else if (focus) {
        focus = false;
        hideNav = false;
      } else hideNav = !hideNav;
      break;
    case "side":
      if (B && active) {
        navigate(0);
        hideSide = focus = false;
        peek = small.matches;
      } else if (small.matches) {
        focus = hideSide = reveal = false;
        peek = !peek;
      } else if (focus) {
        focus = false;
        hideSide = false;
      } else hideSide = !hideSide;
      break;
    case "focus":
      peek = reveal = false;
      focus = !focus;
      break;
    case "fold":
      if (collapsed.has(i)) collapsed.delete(i);
      else collapsed.add(i);
      break;
    case "foldAll":
      collapsed = collapsed.size ? new Set() : new Set(tree.keys());
      break;
    case "search":
      return find();
    case "favorite":
      if (saved.has(active)) saved.delete(active);
      else saved.add(active);
      break;
    case "favorites":
      return modal(
        "收藏的笔记",
        Array.from(saved)
          .map((id) => link(id))
          .join("") || "<p>点击工具栏的星标添加收藏。</p>",
      );
    case "back":
      if (back.length) {
        forward.push(active);
        navigate(back.pop(), false);
      }
      return;
    case "forward":
      if (forward.length) {
        back.push(active);
        navigate(forward.pop(), false);
      }
      return;
    case "jump":
      if (reveal) {
        reveal = false;
        render();
      }
      return $(["#theory", "#cell", "#plot", "#discussion"][i])?.scrollIntoView(
        { block: "start" },
      );
    case "copy":
      return (
        navigator.clipboard
          ?.writeText(code())
          .then(() => toast("已复制 Python 源码"))
          .catch(() => modal("复制源代码", "<pre>" + code() + "</pre>")) ??
        modal("复制源代码", "<pre>" + code() + "</pre>")
      );
    case "run":
      return run();
    case "confirm":
      dialog.close();
      current = pending;
      historyRuns.unshift(current);
      mode = "plot";
      toast("已载入 801 个采样点");
      break;
    case "mode":
      mode = ["plot", "table", "history"][i];
      break;
    case "reset":
      pending = 2;
      mode = "plot";
      break;
    case "table":
      return modal("采样表 · 801 点", table());
    case "history":
      return modal("运行记录 · 双缝干涉", runs());
    case "case":
      current = pending = i;
      mode = "plot";
      return navigate(0);
    case "envelope":
      env = !env;
      break;
    case "csv":
      return download();
    case "info":
      return modal(
        "阅读与操作",
        `<p>演示副本仅在本页暂存，刷新后重置。图表使用预先计算的 Python 数据。</p>
 <p>Ctrl + P　查找文档<br>F8　切换专注模式<br>Ctrl + Enter　回放结果<br>Esc　关闭对话框或退出专注</p>
 <p>点击公式查看原始 LaTeX。移动指针读取曲线值，点击包络图例切换显示。</p>
 <div class="actions">${button("theme", "moon", "切换主题", "切换主题")}${button("focus", "focus", "专注模式", "专注模式")}</div>`,
      );
  }
  if (dialog.open) dialog.close();
  render();
}
document.addEventListener("click", (e) => {
  const target = e.target.closest("[data-do]");
  if (!target) {
    if (
      !dialog.open &&
      ((reveal && !e.target.closest("aside")) ||
        (peek && !e.target.closest(".lab,.relations")))
    ) {
      reveal = peek = false;
      render();
    }
    return;
  }
  const key = target.dataset.do;
  act(key);
  if (e.detail === 0 && !dialog.open)
    $('[data-do="' + key + '"]')?.focus({ preventScroll: true });
});
document.addEventListener("change", (e) => {
  if (e.target.id === "gap") {
    pending = Number(e.target.value);
    render();
    Array.from(document.querySelectorAll(".parameter select"))
      .find((el) => el.offsetWidth)
      ?.focus({ preventScroll: true });
  }
});
document.addEventListener("input", (e) => {
  if (e.target.matches(".prose")) {
    docs[active][1] = e.target.innerText;
    state();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.isComposing || dialog.open) return;
  if (e.key === "Escape" && (peek || reveal)) {
    peek = reveal = false;
    render();
    return;
  }
  if (e.ctrlKey && e.key.toLowerCase() === "p") {
    e.preventDefault();
    find();
  }
  if (e.ctrlKey && e.key === "Enter") {
    e.preventDefault();
    run();
  }
  if (e.key === "F8" || (e.key === "Escape" && focus)) {
    e.preventDefault();
    act("focus");
  }
  if (e.target.matches("g[role=button]") && ["Enter", " "].includes(e.key)) {
    e.preventDefault();
    act(e.target.dataset.do);
  }
});
for (const media of [small, tiny])
  media.onchange = () => {
    peek = reveal = false;
    render();
  };
render();
