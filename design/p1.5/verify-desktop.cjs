// Use only the manual-test profile. Never approve anything except the fixed arithmetic fixture.
const { app, dialog } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const scaled = process.argv.includes("--scale-test");
if (scaled) app.commandLine.appendSwitch("force-device-scale-factor", "1.5");
const out = path.join(__dirname, scaled ? "dist" : "desktop");
fs.mkdirSync(out, { recursive: true });
process.argv.push("--manual-test");
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const code =
  'lam, L = 532e-6, 1200  # mm\na, d = 0.05, 0.25\npitch = lam * L / d\nprint(f"Δx = {pitch:.4f} mm")';
const blocks = [
  [
    "paragraph",
    "增大缝间距，干涉条纹会变密。若单缝宽度、波长与屏距不变，衍射包络也会变窄吗？",
  ],
  ["heading", "理论模型"],
  ["paragraph", "在远场小角度近似下，两条等宽狭缝产生的归一化光强为"],
  [
    "formula",
    String.raw`\frac{I(x)}{I_0}=\mathrm{sinc}^2\!\left(\frac{ax}{\lambda L}\right)\cos^2\!\left(\frac{\pi dx}{\lambda L}\right)`,
  ],
  ["paragraph", "其中 a 是单缝宽度，d 是缝间距。这里使用归一化 sinc 函数。"],
  ["heading", "数值计算"],
  ["python", code],
  ["heading", "结果讨论"],
  ["paragraph", "载波周期随缝间距增大而缩短。首个包络零点仍位于 ±12.768 mm。"],
].map(([kind, text]) => ({ id: "", kind, text }));
app.once("browser-window-created", (_, w) => {
  const wc = w.webContents;
  const errors = [];
  wc.on("console-message", (e) => {
    if (e.level === "error") errors.push(e.message);
  });
  const js = (s) => wc.executeJavaScript(s);
  async function wait(s) {
    for (let i = 0; i < 150; i++) {
      if (await js("!!(" + s + ")")) return;
      await delay(60);
    }
    throw Error(s + " | " + (await js("document.body.innerText.slice(-240)")));
  }
  const click = (sel) =>
    js("document.querySelector(" + JSON.stringify(sel) + ").click()");
  async function shot(name, keep = true) {
    await js("document.fonts.ready.then(()=>true)");
    await delay(250);
    const image = await wc.capturePage();
    const dist = path.join(__dirname, "dist");
    fs.mkdirSync(dist, { recursive: true });
    fs.writeFileSync(
      path.join(dist, name + ".png"),
      image.resize({ width: Math.min(950, image.getSize().width) }).toPNG(),
    );
    if (keep) fs.writeFileSync(path.join(out, name + ".png"), image.toPNG());
    console.log(
      name,
      await js(
        `[innerWidth,innerHeight,...['.toolbar','.scroll','.layout'].map(s=>{const e=document.querySelector(s);return e.scrollWidth-e.clientWidth})]`,
      ),
    );
  }
  async function theme(t) {
    await click("#theme");
    await delay(100);
    await click(
      '#appearance [aria-label="' + (t === "light" ? "浅色" : "深色") + '"]',
    );
    await wait('document.documentElement.dataset.theme==="' + t + '"');
    const contrast = await js(`(() => {
      const read=key=>getComputedStyle(document.documentElement).getPropertyValue('--'+key).trim()
      const lum=k=>read(k).slice(1).match(read(k).length===4?/./g:/../g).map(p=>parseInt(p.length===1?p+p:p,16)/255)
        .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
        .reduce((s,n,i)=>s+n*[.2126,.7152,.0722][i],.05)
      const ratio=(a,b)=>Math.max(lum(a),lum(b))/Math.min(lum(a),lum(b))
      return Math.min(ratio('status-bg','status-fg'),ratio('selection-fg','selected'),
        ...['fg','muted','accent'].flatMap(a=>['paper','panel','cell'].map(b=>ratio(a,b))))
    })()`);
    console.log(t, "minimum text contrast", contrast.toFixed(2));
    assert(contrast >= 4.5);
    assert(
      await js(`(()=>{
      const bg=s=>getComputedStyle(document.querySelector(s)).backgroundColor;
      return bg('.status')===bg('.top') && bg('.rail')===('${t}'==='light'?'rgb(236, 236, 236)':'rgb(51, 51, 51)')
    })()`),
    );
  }
  wc.once("did-finish-load", async () => {
    try {
      await wait("document.querySelector('.ProseMirror')");
      await theme("light");
      console.log("outer", w.getBounds(), "client", w.getContentBounds());
      // Win32 rounds the outer and client rectangles independently at fractional DPI.
      const outer = w.getBounds(),
        client = w.getContentBounds();
      for (const key of ["x", "y", "width", "height"])
        assert(Math.abs(outer[key] - client[key]) <= (scaled ? 1 : 0), key);
      assert(
        await js(`(() => {
        const region = el => getComputedStyle(el).getPropertyValue("-webkit-app-region");
        return region(document.querySelector(".top")) === "drag" &&
          [...document.querySelectorAll(".top button")].every(el => region(el) === "no-drag")
      })()`),
      );
      await shot("initial");
      const id = await js(`(async()=>{
 const root=await notes.create("","波动光学")
 await notes.create(root,"惠更斯原理")
 const id=await notes.create(root,"双缝干涉的光强分布")
 for(const title of ["单缝衍射","夫琅禾费近似","条纹可见度"])await notes.create(root,title)
 for(const title of ["参数扫描记录","采样误差分析"])await notes.create(id,title)
 for(const title of ["论文研读","研究日志"])await notes.create("",title)
 const doc=await notes.open(id)
 const rows=${JSON.stringify(blocks)}
 rows[0].id=doc.blocks[0].id
 await notes.save({...doc,blocks:rows})
 return id
 })()`);
      const selector = '[data-doc="' + id + '"]';
      await wait("document.querySelector(" + JSON.stringify(selector) + ")");
      await click(selector);
      await wait(
        "document.querySelectorAll('section').length===9&&!document.querySelector('.layout').inert",
      );
      const original = dialog.showMessageBox;
      dialog.showMessageBox = async (_, options) => ({
        response: options.detail === code ? 1 : 0,
      });
      await click(".run");
      await wait("document.querySelector('pre').innerText.includes('2.5536')");
      dialog.showMessageBox = original;
      await shot("default");
      if (scaled) {
        assert.equal(await js("devicePixelRatio"), 1.5);
        await shot("dpi150", false);
        console.log("PASS 150% device scale");
        w.close();
        return;
      }
      w.setContentSize(1440, 960);
      await delay(180);
      await shot("light");
      await click(".formula [aria-label=编辑公式]");
      await wait(
        "document.activeElement.matches('.formula textarea') && document.activeElement.offsetWidth>150",
      );
      await click(".formula [aria-label=收起源码]");
      await wait("document.querySelector('.formula textarea').offsetWidth<5");
      await click("#organize");
      await wait(
        "document.querySelector('#doc-menu:popover-open select').options.length>2",
      );
      assert(
        !(await js(
          "document.querySelector('#doc-menu').innerText.includes('参数扫描记录')",
        )),
      );
      await js("document.querySelector('#doc-menu').hidePopover()");
      await click(".heading .handle>button");
      await delay(100);
      await wait(
        "document.querySelector('.heading :popover-open select').options.length>8",
      );
      await shot("menu", false);
      await js("document.querySelector(':popover-open').hidePopover()");
      await theme("dark");
      await shot("dark");
      await click("#split");
      await wait("document.querySelector('.dual')");
      await shot("split");
      await click("#split");
      await click("#focus");
      await wait(
        "getComputedStyle(document.querySelector('.sidebar')).display==='none'",
      );
      await wait("document.querySelector('.window-close').offsetWidth>0");
      await click("#focus");
      await click(".lookup");
      await wait("document.querySelector('dialog[open]')");
      await wc.insertText("误差");
      await wait("document.querySelectorAll('#matches button').length===1");
      await shot("find", false);
      await click(".finder [aria-label=关闭查找]");
      await js("document.querySelector('textarea[aria-label=Python]').focus()");
      await wc.insertText("# ");
      await wait("document.body.innerText.includes('代码已修改')");
      await wait(
        "document.querySelector('[role=status]').innerText.includes('已保存')",
      );
      w.setContentSize(820, 600);
      for (const t of ["dark", "light"]) {
        await theme(t);
        for (const factor of [1, 1.25, 1.5, 2]) {
          wc.setZoomFactor(factor);
          await delay(200);
          const name = t + "-" + factor;
          await shot(name, name === "light-1" || name === "dark-1.5");
          assert(
            await js(
              `['.layout','.scroll','.toolbar','.top'].every(s=>{const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1})`,
            ),
            name,
          );
        }
        wc.setZoomFactor(1);
        await delay(150);
      }
      await click("#inspect");
      await wait("document.querySelector('.inspector').offsetWidth>0");
      await click(".inspector h2 button");
      await js("document.querySelector('.title').select()");
      wc.sendInputEvent({ type: "keyDown", keyCode: "Backspace" });
      await wait("document.body.innerText.includes('请检查标题')");
      await shot("error");
      await click(".tab [aria-current=true] + button");
      await delay(150);
      await wait(
        "document.querySelector('.title').value==='' && document.querySelectorAll('.tab').length===2",
      );
      await js("document.querySelector('.title').focus()");
      await wc.insertText("实验记录");
      await wait(
        "document.querySelector('[role=status]').innerText.includes('已保存')",
      );
      await click(".tab [aria-current=true] + button");
      await wait(
        "document.querySelectorAll('.tab').length===1&&document.querySelector('.title').value==='光与能量'",
      );
      await js("document.querySelector('.find input').focus()");
      await wc.insertText("实验记录");
      await wait("document.querySelectorAll('nav .node').length===1");
      await click("nav .node");
      await wait(
        "document.querySelector('.title').value==='实验记录'&&!document.querySelector('.layout').inert",
      );
      const realClick = async (sel) => {
        const [x, y] = await js(
          `(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]})()`,
        );
        for (const type of ["mouseDown", "mouseUp"])
          wc.sendInputEvent({ type, x, y, button: "left", clickCount: 1 });
      };
      await realClick("#new");
      await wait(
        "document.activeElement.matches('.title')&&document.activeElement.selectionEnd===document.activeElement.value.length",
      );
      await wc.insertText("验证输入定位");
      await js("document.querySelector('.ProseMirror').focus()");
      await wc.insertText("第一段");
      wc.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
      wc.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
      await wait(
        "document.querySelectorAll('section.paragraph').length===2&&document.activeElement===document.querySelectorAll('section.paragraph')[1].querySelector('.ProseMirror')",
      );
      await wc.insertText("第二段");
      await click("#split");
      await wait("document.querySelector('.layout.dual')");
      await js("document.querySelectorAll('.mirror .ProseMirror')[1].focus()");
      wc.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
      wc.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
      await wait(
        "document.querySelectorAll('.mirror .ProseMirror').length===3&&document.activeElement===document.querySelectorAll('.mirror .ProseMirror')[2]",
      );
      await wc.insertText("第三段");
      await wait(
        "document.querySelector('[role=status]').innerText.includes('已保存')",
      );
      const waitWindow = async (test) => {
        for (let i = 0; i < 100; i++) {
          if (test()) return;
          await delay(50);
        }
        throw new Error("window transition: " + test);
      };
      await realClick("[aria-label=最大化]");
      await waitWindow(() => w.isMaximized());
      await wait("document.querySelector('[aria-label=还原]')");
      await delay(350);
      await realClick("[aria-label=还原]");
      await waitWindow(() => !w.isMaximized());
      await wait("document.querySelector('[aria-label=最大化]')");
      await delay(350);
      await realClick("[aria-label=最小化]");
      await waitWindow(() => w.isMinimized());
      w.restore();
      await waitWindow(() => !w.isMinimized());
      await delay(350);
      assert.deepEqual(errors, []);
      w.once("closed", () => console.log("PASS desktop and window controls"));
      await realClick(".window-close");
      await waitWindow(() => w.isDestroyed());
    } catch (e) {
      console.error(e, errors);
      app.exit(1);
    }
  });
});
require("../../apps/desktop/main.cjs");
