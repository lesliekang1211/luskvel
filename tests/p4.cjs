const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const suite = process.env.LUSKVEL_TEST_SUITE;
if (!suite) throw Error("Use p4-run.cjs");
const init = process.argv.includes("--manual-test");
const dir = process.env.LUSKVEL_P4_SHOTS || path.resolve("docs/p4");
fs.mkdirSync(dir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const samples = [
  "  \\frac{a}{b}  % 注释\r\n  + h\\nu  ",
  "\\myLab{a} +  x",
  "\\frac{1}{",
  "\\int_0^1 x^2\\,dx = \\frac{1}{3}",
];
const structures = [
  "A=\\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix}",
  "f(x)=\\begin{cases} x^2 & x\\ge 0 \\\\ -x & x<0 \\end{cases}",
  "\\begin{aligned}E&=h\\nu \\\\ &=\\frac{hc}{\\lambda}\\end{aligned}",
  // SymPy 1.14.0 latex(integrate(x**2, x))
  "\\frac{x^{3}}{3}",
];
app.once("browser-window-created", (_, w) => {
  const wc = w.webContents,
    js = (s) => wc.executeJavaScript(s),
    errors = [];
  wc.on("console-message", (e) => {
    if (e.level === "error") errors.push(e.message.slice(0, 230));
  });
  const click = (s) =>
    js("document.querySelector(" + JSON.stringify(s) + ").click()");
  const wait = async (s) => {
    for (let i = 0; i < 180; i++) {
      if (await js("!document.querySelector('.layout')?.inert&&!!(" + s + ")"))
        return;
      await sleep(45);
    }
    throw Error(s + " " + (await js("document.body.innerText.slice(-240)")));
  };
  const shot = async (name) => {
    await sleep(280);
    const img = await wc.capturePage();
    fs.writeFileSync(path.join(dir, name + ".png"), img.toPNG());
  };
  const key = (keyCode, modifiers = []) => {
    wc.sendInputEvent({ type: "keyDown", keyCode, modifiers });
    wc.sendInputEvent({ type: "keyUp", keyCode, modifiers });
  };
  const read = () => js("(async()=>notes.read((await notes.tree()).active))()");
  const close = async () => {
    await click(".confirm-math");
    await wait("!document.querySelector('.math-draft')");
    await sleep(130);
  };
  const visual = async (s) => {
    await click(s + " [aria-label=编辑公式]");
    await wait("document.querySelector('math-field')?.shadowRoot");
  };
  const toggle = async (n) => {
    await click(".math-tabs button:nth-child(" + n + ")");
    await wait(
      n === 2
        ? "document.querySelector('.cm-content')"
        : "document.querySelector('math-field')?.shadowRoot",
    );
  };
  wc.once("did-finish-load", async () => {
    try {
      await wait("document.querySelector('.primary .ProseMirror')");
      if (process.env.LUSKVEL_P4_PHASE === "verify") {
        await wait(
          "document.querySelectorAll('.primary .equation .ML__latex').length===4",
        );
        const d = await read();
        assert.deepEqual(
          d.blocks.slice(1).map((b) => b.text),
          structures,
        );
        await shot("structures");
        for (let i = 2; i <= 5; i++) {
          await visual(".primary section:nth-of-type(" + i + ")");
          await toggle(2);
          await wait("document.querySelector('.math-draft .ML__latex')");
          await close();
        }
        assert.deepEqual(await read(), d);
        await visual(".primary section:nth-of-type(2)");
        await js(
          "(()=>{const s=document.querySelector('.math-tools select');s.value='我的模板';s.dispatchEvent(new Event('change',{bubbles:true}))})()",
        );
        await wait(
          "document.querySelector('.math-tools [aria-label=\"删除模板 photon\"]')",
        );
        await click(".cancel-math");
        console.log(
          "PASS reopened template and intact matrix, cases, derivation and SymPy static + source previews",
        );
      } else if (init) {
        fs.writeFileSync(path.join(suite, "root"), app.getPath("userData"));
        await click("#theme");
        await click("#appearance [aria-label=浅色]");
        const id = await js(`(async()=>{
 const id=await notes.create("","辐射能量与积分")
 let d=await notes.read(id)
 d.blocks[0].text="能量守恒与光子频率"
 for(const text of ${JSON.stringify(samples)})d.blocks.push({id:"",kind:"formula",text})
 d=await notes.save(d)
 await notes.link({id,rev:d.rev,block:d.blocks[0].id,target:d.blocks[4].id,kind:"embed"})
 return id})()`);
        await wait(`document.querySelector('[data-doc="${id}"]')`);
        await click(`[data-doc="${id}"]`);
        await wait(
          "document.querySelectorAll('.primary .equation').length===4",
        );
        const before = await read();
        await wait("document.querySelector('.embed .ML__latex')");
        for (let i = 2; i <= 5; i++) {
          const s = ".primary section:nth-of-type(" + i + ")";
          await visual(s);
          await toggle(2);
          if (i === 3 || i === 4)
            await wait("document.querySelector('.math-draft [role=alert]')");
          await toggle(1);
          await close();
        }
        assert.deepEqual(await read(), before);
        console.log(
          "PASS F05 exact raw preview and mode roundtrip, no revision change",
        );
        const target = ".primary section:nth-of-type(5)";
        await visual(target);
        await js(
          "document.querySelector('math-field').scrollIntoView({block:'center'})",
        );
        await shot("visual");
        await toggle(2);
        await shot("source");
        key("A", ["control"]);
        await sleep(70);
        await wc.insertText("x^2 + y^2");
        await close();
        await wait(
          "document.querySelector('.embed .math')?.getAttribute('aria-label')==='x^2 + y^2'",
        );
        assert.equal((await read()).blocks[4].id, before.blocks[4].id);
        await js("document.querySelector('.primary .ProseMirror').focus()");
        await wc.insertText("$a+b$");
        await wait("document.querySelector('.primary .inline-equation')");
        await js(
          "document.querySelector('.inline-equation').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))",
        );
        await wait("document.querySelector('math-field')");
        await js("document.querySelector('math-field').insert('z')");
        await wait(
          "document.querySelector('.math-raw').textContent.includes('z')",
        );
        await close();
        await wait(
          "document.querySelector('.inline-equation').dataset.latex.includes('z')",
        );
        assert.equal((await read()).blocks[0].id, before.blocks[0].id);
        await click("#save");
        console.log(
          "PASS CodeMirror, live embedded target, inline input and MathLive commit",
        );
      } else {
        await wait("document.querySelector('.inline-equation')");
        const d = await read();
        assert.deepEqual(
          d.blocks.slice(1, 4).map((b) => b.text),
          samples.slice(0, 3),
        );
        assert.equal(d.blocks[4].text, "x^2 + y^2");
        const target = ".primary section:nth-of-type(5)";
        await js("window.confirm=()=>true;void 0");
        await js(
          "document.querySelector('.inline-equation').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))",
        );
        await wait("document.querySelector('.math-tabs button:nth-child(3)')");
        await click(".math-tabs button:nth-child(3)");
        await wait(
          "document.querySelectorAll('.primary .equation').length===5",
        );
        const split = await read();
        assert.equal(split.blocks[0].id, d.blocks[0].id);
        assert(split.blocks[1].text.includes("z"));
        assert.equal(split.blocks[2].text, "能量守恒与光子频率");
        await click(".primary .equation .source-title button");
        await wait(
          "document.querySelectorAll('.primary .equation').length===4",
        );
        assert.equal((await read()).blocks[1].id, split.blocks[1].id);
        await click("#theme");
        await click("#appearance [aria-label=深色]");
        w.setSize(840, 660);
        await shot("inline");
        console.log(
          "PASS durable raw LaTeX, inline extraction and conversion back",
        );
        const fraction = ".primary section:nth-of-type(4)";
        await visual(fraction);
        await js(`(()=>{
          const f=document.querySelector('math-field');
          for(let i=0;i<f.lastOffset;i++)if(f.getValue(i,i+1,'latex')==='b'){
            f.selection={ranges:[[i,i+1]]};
            f.insert('c');
            return;
          }
          throw Error("missing denominator")
        })()`);
        await close();
        assert.match((await read()).blocks[3].text, /\\frac\{a\}\{c\}/);
        key("Z", ["control"]);
        await sleep(200);
        assert.equal((await read()).blocks[3].text, samples[0]);
        console.log(
          "PASS visual denominator edit, exact annotated source undo",
        );
        const last = ".primary section:nth-of-type(7)";
        const raw = () =>
          js("document.querySelector('.math-raw')?.textContent");
        const mf = (expr) => js("document.querySelector('math-field')." + expr);
        const change = async (label, value) => {
          await js(
            `(()=>{const el=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}))})()`,
          );
          await sleep(60);
        };
        const group = (name) => change("公式结构", name);
        const tool = async (label) => {
          await js(
            `Array.from(document.querySelectorAll('.math-tools button')).find(b=>b.textContent===${JSON.stringify(label)}).click()`,
          );
          await sleep(100);
        };
        const clear = async () => {
          await mf("focus()");
          await mf("executeCommand('selectAll')");
          await mf("executeCommand('deleteBackward')");
          await sleep(100);
        };
        const center = async () =>
          js(
            "document.querySelector('.math-draft').scrollIntoView({block:'center'})",
          );
        const cancel = async () => {
          await click(".cancel-math");
          await wait("!document.querySelector('.math-draft')");
          await sleep(90);
        };
        await visual(last);
        await clear();
        await group("矩阵");
        await change("矩阵列", "3");
        await change("矩阵括号", "bmatrix");
        await tool("插入矩阵");
        await center();
        await shot("matrix");
        const grid = await raw();
        await wait(
          "document.querySelector('.math-tip') && !document.querySelector('.math-draft [role=alert]')",
        );
        assert.match(grid, /bmatrix/);
        assert.equal(grid.split("&").length, 5);
        await tool("加行");
        assert.equal((await raw()).split("&").length, 7);
        await tool("删行");
        await tool("加列");
        assert.equal((await raw()).split("&").length, 7);
        await tool("删列");
        assert.equal((await raw()).split("&").length, 5);
        await clear();
        for (const kind of [
          "matrix",
          "pmatrix",
          "Bmatrix",
          "vmatrix",
          "Vmatrix",
        ]) {
          await change("矩阵括号", kind);
          await tool("插入矩阵");
          assert(
            (await raw()).includes("{" + kind + "}"),
            kind + " " + (await raw()),
          );
          assert.equal(
            await js(
              "document.querySelector('.math-draft [role=alert]')?.textContent",
            ),
            undefined,
            kind,
          );
          await clear();
        }
        console.log("PASS six matrix delimiter options");
        await group("分段");
        await tool("插入分段");
        assert.match(await raw(), /cases/);
        key("Enter", ["shift"]);
        await sleep(120);
        assert.equal((await raw()).split("&").length, 4);
        await clear();
        await group("多行对齐");
        await change("多行公式", "E=mc^2\np&=mv");
        await tool("插入对齐");
        assert.match(await raw(), /aligned/);
        assert.equal((await raw()).replaceAll(" ", "").split("&=").length, 3);
        await center();
        await shot("aligned");
        await cancel();
        console.log("PASS matrix add/remove, cases and mixed alignment");
        await visual(last);
        await clear();
        const type = async (text) => {
          for (const ch of text) {
            const keyCode = ch === " " ? "Space" : ch.toUpperCase();
            wc.sendInputEvent({ type: "keyDown", keyCode });
            wc.sendInputEvent({ type: "char", keyCode: ch });
            wc.sendInputEvent({ type: "keyUp", keyCode });
            await sleep(35);
          }
          await sleep(110);
        };
        await type("alpha");
        assert.equal(await raw(), "alpha");
        await type(" ");
        assert.equal(await raw(), "\\alpha");
        key("Z", ["control"]);
        await sleep(120);
        assert.equal(await raw(), "alpha");
        await clear();
        await type("xalpha ");
        assert.doesNotMatch(await raw(), /\\alpha/);
        await clear();
        await type("sqrt ");
        assert.match(await raw(), /\\sqrt/);
        await clear();
        await click(".math-tools [aria-label=分式]");
        await sleep(90);
        const first = await mf("position");
        key("Tab");
        await sleep(100);
        assert.notEqual(await mf("position"), first);
        await clear();
        await group("我的模板");
        await change("模板缩写", "photon");
        await change("模板源码", "h\\nu");
        await tool("保存模板");
        await tool("photon");
        assert.match(await raw(), /nu/);
        key("Escape");
        await wait("!document.querySelector('.math-draft')");
        await sleep(150);
        assert.equal((await read()).blocks[6].text, "x^2 + y^2");
        await visual(last);
        await clear();
        await type("photon ");
        assert.match(await raw(), /nu/);
        console.log("PASS strict expansion, undo, Tab, Esc and local template");
        const confirmed = await raw();
        const expectFormula = async (text) => {
          await wait(
            `document.querySelector('.embed .math')?.getAttribute('aria-label')===${JSON.stringify(text)}`,
          );
          await sleep(170);
          const doc = await read();
          assert.equal(doc.blocks[6].text, text);
          assert.equal(doc.blocks[6].id, d.blocks[4].id);
        };
        key("Enter");
        await expectFormula(confirmed);
        key("Z", ["control"]);
        await expectFormula("x^2 + y^2");
        key("Y", ["control"]);
        await expectFormula(confirmed);
        await visual(last);
        await toggle(2);
        const source = async (text) => {
          key("A", ["control"]);
          await sleep(65);
          await wc.insertText(text);
          await sleep(120);
        };
        await source("alpha ");
        const foreground = await js(`(()=>{
          const title=document.querySelector('.primary .title');
          title.focus();
          if(document.activeElement!==title)throw Error("title did not take focus");
          // Chromium suppresses focusin when another application owns OS focus.
          if(!document.hasFocus())title.dispatchEvent(new FocusEvent("focusin",{bubbles:true}));
          return document.hasFocus()
        })()`);
        console.log(
          "Title focusin",
          foreground ? "native" : "simulated in background",
        );
        await expectFormula("alpha ");
        await visual(last);
        await toggle(2);
        await source("y=\n\\unknown{2}");
        await wait(
          "document.querySelector('.math-draft [role=alert]')?.textContent.includes('第 2 行')",
        );
        await js(
          "document.querySelector('.title').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))",
        );
        await sleep(160);
        assert.equal((await read()).blocks[6].text, "alpha ");
        await center();
        await shot("error");
        await close();
        await expectFormula("y=\n\\unknown{2}");
        key("Z", ["control"]);
        await expectFormula("alpha ");
        console.log(
          "PASS Enter, undo/redo, source blur, error position, explicit raw and linked undo",
        );
        const reopen = async () => {
          await js(
            "document.querySelector('.primary .inline-equation').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))",
          );
          await wait("document.querySelector('math-field')?.shadowRoot");
        };
        const inlineText = () =>
          js(
            "document.querySelector('.primary .inline-equation').dataset.latex",
          );
        const previous = await inlineText();
        await reopen();
        await toggle(2);
        await source("p=mv");
        await close();
        assert.equal(await inlineText(), "p=mv");
        key("Z", ["control"]);
        await sleep(180);
        assert.equal(await inlineText(), previous);
        await reopen();
        await click(".math-tabs button:nth-child(3)");
        await wait(
          "document.querySelectorAll('.primary .equation').length===5",
        );
        assert.equal((await read()).blocks[1].id, split.blocks[1].id);
        await js("document.querySelector('.primary .ProseMirror').focus()");
        await wc.insertText("$$");
        await wait(
          "document.querySelector('.primary section:nth-of-type(2) math-field')?.shadowRoot",
        );
        await wait(
          "document.activeElement===document.querySelector('math-field')",
        );
        await sleep(180);
        await type("alpha");
        assert.equal(await raw(), "alpha");
        await mf(
          "dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))",
        );
        await mf(
          "dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true,isComposing:true}))",
        );
        await mf(
          "dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))",
        );
        await sleep(90);
        assert.equal(await raw(), "alpha");
        await clear();
        for (const [category, label, fragment] of [
          ["微积分", "偏导", "partial"],
          ["希腊字母", "theta", "theta"],
          ["概率统计", "期望", "mathbb"],
          ["集合逻辑", "任意", "forall"],
          ["常用", "范数", "Vert"],
        ]) {
          await group(category);
          await click(".math-tools [aria-label=" + label + "]");
          await sleep(120);
          assert((await raw()).includes(fragment), await raw());
          await clear();
        }
        let tested = 0;
        for (const category of [
          "常用",
          "微积分",
          "希腊字母",
          "概率统计",
          "集合逻辑",
        ]) {
          await group(category);
          const labels = await js(
            "Array.from(document.querySelectorAll('.math-tools .symbol'), button=>button.ariaLabel)",
          );
          for (const label of labels) {
            await click(".math-tools [aria-label=" + label + "]");
            await sleep(55);
            const latex = await raw();
            assert(latex, label);
            assert.equal(
              await js(
                "document.querySelector('.math-draft [role=alert]')?.textContent",
              ),
              undefined,
              label + " " + latex,
            );
            await clear();
            tested++;
          }
        }
        console.log("PASS palette standalone inserts", tested);
        await type("x");
        await js(
          "document.querySelector('.title').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))",
        );
        await wait("!document.querySelector('.math-draft')");
        await sleep(170);
        assert.equal((await read()).blocks[1].text, "x");
        console.log(
          "PASS inline undo, intact ID, $$ insertion, synthetic composition, scientific palette and outside commit",
        );
        const demo = await js(`(async()=>{
          const id=await notes.create("","数学结构与推导");
          const d=await notes.read(id);
          d.blocks[0].text="矩阵、分段函数、光子能量和不定积分";
          for(const text of ${JSON.stringify(structures)})d.blocks.push({id:"",kind:"formula",text});
          await notes.save(d);
          return id})()`);
        await wait(`document.querySelector('[data-doc="${demo}"]')`);
        await click(`[data-doc="${demo}"]`);
        await wait(
          "document.querySelectorAll('.primary .equation .ML__latex').length===4",
        );
      }
      assert.deepEqual(errors, []);
      w.close();
    } catch (e) {
      console.error(e, errors);
      fs.writeFileSync(
        path.join(suite, "failure.png"),
        (await wc.capturePage()).toPNG(),
      );
      console.error(suite);
      app.exit(1);
    }
  });
});
require("../apps/desktop/main.cjs");
