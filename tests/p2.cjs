// Real application and Go kernel, isolated data. Run via project Electron.
const { app, dialog } = require("electron");
const assert = require("node:assert/strict");
const path = require("node:path"),
  fs = require("node:fs");
const dir = path.resolve("docs/p2");
fs.mkdirSync(dir, { recursive: true });
process.argv.push("--manual-test");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
app.once("browser-window-created", (_, w) => {
  const wc = w.webContents,
    js = (s) => wc.executeJavaScript(s);
  const errors = [];
  wc.on("console-message", (e) => {
    if (e.level === "error") errors.push(e.message);
  });
  const click = (selector) =>
    js("document.querySelector(" + JSON.stringify(selector) + ").click()");
  const wait = async (expr) => {
    for (let i = 0; i < 160; i++) {
      if (
        await js("!document.querySelector('.layout')?.inert&&!!(" + expr + ")")
      )
        return;
      await sleep(65);
    }
    throw Error(expr + " " + (await js("document.body.innerText.slice(-340)")));
  };
  const shot = async (name) => {
    await sleep(300);
    const image = await wc.capturePage();
    fs.writeFileSync(path.join(dir, name + ".png"), image.toPNG());
    assert(
      await js(
        "document.querySelector('.scroll').scrollWidth<=document.querySelector('.scroll').clientWidth+1",
      ),
    );
  };
  wc.once("did-finish-load", async () => {
    try {
      await wait("document.querySelector('.ProseMirror')");
      await click("#theme");
      await click("#appearance [aria-label=浅色]");
      const source = await js(`(async()=>{
 const id=await notes.create("","波动光学 · 公式索引")
 const n=await notes.open(id)
 n.blocks[0].text="中心亮纹的位置"
 await notes.save(n)
 return id
})()`);
      await wait(`document.querySelector('[data-doc="${source}"]')`);
      await click(".paragraph .handle>button");
      await click(".paragraph [aria-label=嵌入]");
      const select = async (selector, value) =>
        js(
          `(()=>{const input=document.querySelector(${JSON.stringify(selector)});input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('change',{bubbles:true}))})()`,
        );
      await select(".link-choice select", source);
      await wait(
        "document.querySelector('.link-choice label:last-of-type select').options.length===2",
      );
      const target = await js(
        "document.querySelector('.link-choice label:last-of-type select').options[1].value",
      );
      await select(".link-choice label:last-of-type select", target);
      await click(".link-choice button");
      await wait(
        "document.querySelector('.embed p')?.innerText.includes('中心亮纹')",
      );
      await click("[aria-label=编辑原块]");
      await js("document.querySelector('.origin-edit textarea').select()");
      await wc.insertText("光程差为零时，两束光在中心相长干涉。");
      await click(".origin-edit button:last-child");
      await wait(
        "document.querySelector('.embed p')?.innerText.includes('相长干涉')",
      );
      await shot("embed");
      await click(".jump");
      await wait("document.querySelector('.incoming')");
      await js("document.querySelector('.incoming summary').click()");
      await click(".incoming button");
      await wait("document.querySelector('.embed')");
      await js(`(async()=>{
 const id=(await notes.tree()).active,n=await notes.read(id),other=await notes.read("${source}")
 await notes.link({id:other.id,rev:other.rev,block:other.blocks[0].id,target:n.blocks[0].id,kind:'embed'})
})()`);
      await wait("document.body.innerText.includes('循环')");
      await click("[aria-label=转为副本]");
      await wait("document.querySelectorAll('section.paragraph').length===2");
      await click("#organize");
      await click("[aria-label=复制整篇文档]");
      await wait("document.querySelector('.title').value.includes('副本')");
      console.log(
        "PASS P2.1 embeds, edit, jump, backlink, cycle, detach and copy",
      );
      // HISTORY
      // BACKUP
      assert.deepEqual(errors, []);
      w.close();
    } catch (e) {
      console.error(e, errors);
      app.exit(1);
    }
  });
});
require("../apps/desktop/main.cjs");
