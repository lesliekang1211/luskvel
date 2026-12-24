const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const suite = process.env.LUSKVEL_TEST_SUITE;
if (!suite) throw Error("Use p4-run.cjs");
const init = process.argv.includes("--manual-test");
const dir = path.resolve("docs/p4");
fs.mkdirSync(dir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const samples = [
  "  E   = mc^2  % 注释\r\n  + h\\nu  ",
  "\\myLab{a} +  x",
  "\\frac{1}{",
  "\\int_0^1 x^2\\,dx = \\frac{1}{3}",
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
      if (init) {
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
        for (let i = 2; i <= 5; i++) {
          const s = ".primary section:nth-of-type(" + i + ")";
          await visual(s);
          await toggle(2);
          if (i === 3)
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
        // STRUCTURES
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
