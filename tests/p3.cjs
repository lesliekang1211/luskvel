const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const suite = process.env.LUSKVEL_TEST_SUITE;
if (!suite) throw Error("Use p3-run.cjs");
const init = process.argv.includes("--manual-test");
const dir = process.env.LUSKVEL_P3_SHOTS || path.resolve("docs/p3");
fs.mkdirSync(dir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.once("browser-window-created", (_, w) => {
  const wc = w.webContents,
    js = (s) => wc.executeJavaScript(s),
    errors = [];
  wc.on("console-message", (e) => {
    if (e.level === "error") errors.push(e.message);
  });
  const click = (s) =>
    js("document.querySelector(" + JSON.stringify(s) + ").click()");
  const wait = async (s) => {
    for (let i = 0; i < 180; i++) {
      if (await js("!document.querySelector('.layout')?.inert&&!!(" + s + ")"))
        return;
      await sleep(50);
    }
    throw Error(s + " " + (await js("document.body.innerText.slice(-180)")));
  };
  const shot = async (name) => {
    await sleep(250);
    const img = await wc.capturePage();
    fs.writeFileSync(path.join(dir, name + ".png"), img.toPNG());
  };
  const type = async (s, v) => {
    await js("document.querySelector(" + JSON.stringify(s) + ").focus()");
    await wc.insertText(v);
  };
  const key = (keyCode, modifiers = []) => {
    wc.sendInputEvent({ type: "keyDown", keyCode, modifiers });
    wc.sendInputEvent({ type: "keyUp", keyCode, modifiers });
  };
  wc.once("did-finish-load", async () => {
    try {
      await wait("document.querySelector('.primary .ProseMirror')");
      if (init) {
        fs.writeFileSync(path.join(suite, "root"), app.getPath("userData"));
        await click("#theme");
        await click("#appearance [aria-label=浅色]");
        const source = await js(`(async()=>{
 const id=await notes.create("","量子光学 · 干涉对照")
 const doc=await notes.read(id)
 doc.blocks[0].text="光学与光谱分析 · Optical interference"
 for(let i=0;i<24;i++)doc.blocks.push({id:"",kind:i%6===0?"heading":"paragraph",text:i%6===0?"实验记录 "+(1+i/6):"光程差与相位差的关系，测量点 "+i})
 await notes.save(doc)
 return id})()`);
        await wait(`document.querySelector('[data-doc="${source}"]')`);
        await click(`[data-doc="${source}"]`);
        await wait("document.querySelectorAll('.primary section').length===25");
        await click("#split");
        await js(
          "document.querySelector('.mirror .ProseMirror').focus();getSelection().collapse(document.querySelector('.mirror .ProseMirror p').firstChild,3)",
        );
        await type(".primary .ProseMirror", "实验");
        await wait(
          "document.querySelector('.mirror .ProseMirror').textContent.startsWith('实验')",
        );
        await js("document.querySelector('.mirror .ProseMirror').focus()");
        assert.equal(await js("getSelection().anchorOffset"), 5);
        key("Z", ["control"]);
        await wait(
          "document.querySelector('.primary .ProseMirror').textContent.startsWith('光学')",
        );
        await js(
          "const node=document.querySelector('.primary .ProseMirror p').firstChild;document.querySelector('.primary .ProseMirror').focus();getSelection().setBaseAndExtent(node,0,node,2)",
        );
        await sleep(80);
        await click(".formatbar [aria-label=加粗]");
        await wait(
          "document.querySelector('.mirror strong')?.textContent==='光学'",
        );
        await click(".primary section:nth-of-type(3) .ProseMirror");
        await js(
          "document.querySelector('.primary section:nth-of-type(3) .ProseMirror').focus()",
        );
        await click(".formatbar [aria-label=表格]");
        await wait("document.querySelector('.mirror table')");
        await click("#save");
        await wait("document.body.innerText.includes('已保存')");
        await js("document.querySelector('.mirror').scrollTop=365");
        await sleep(150);
        assert.equal(
          await js("document.querySelector('.primary').scrollTop"),
          0,
        );
        assert(await js("document.querySelector('.mirror').scrollTop>300"));
        await shot("split");
        await js(
          "document.querySelector('.tab').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))",
        );
        await wait(
          "document.querySelectorAll('.tab:first-child button').length===1",
        );
        console.log(
          "PASS mapped selections, shared undo, independent scroll, rich text and table",
        );
      } else {
        await wait("document.querySelector('.dual .primary table')");
        assert(
          await js(
            "document.querySelectorAll('.tab:first-child button').length===1",
          ),
        );
        await wait("document.querySelector('.mirror').scrollTop>300");
        assert.equal(
          await js(
            "document.querySelector('.primary .ProseMirror strong')?.textContent",
          ),
          "光学",
        );
        assert.equal(await js("document.querySelectorAll('.tab').length"), 2);
        await click("#theme");
        await click("#appearance [aria-label=深色]");
        w.setSize(840, 660);
        await js(
          "document.querySelector('#split').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))",
        );
        await wait("document.querySelector('.stacked')");
        await shot("stacked");
        await click("#split");
        console.log(
          "PASS restored tabs, rich block, anchor and stacked layout",
        );
        await js(`(async()=>{const target=document.querySelector('.primary .ProseMirror');const canvas=document.createElement("canvas");canvas.width=72;canvas.height=48;const ctx=canvas.getContext('2d');ctx.fillStyle='#007acc';ctx.fillRect(0,0,72,48);
 const image=await new Promise(ok=>canvas.toBlob(ok));const dt=new DataTransfer();dt.items.add(new File([image],"sample.png",{type:"image/png"}));target.focus();target.dispatchEvent(new ClipboardEvent("paste",{clipboardData:dt,bubbles:true}))})()`);
        await wait("document.querySelector('.file-link')");
        await click(".file-link+button");
        await wait(
          "document.querySelector('img.preview-asset')?.naturalWidth===72",
        );
        console.log("PASS pasted PNG and verified local preview");
        // SEARCH
        key("F", ["control", "shift"]);
        await wait("document.querySelector('.results')");
        await type(".results form input", "光程差");
        await click(".results .commit");
        await wait("document.querySelectorAll('.hit').length===20");
        await shot("search");
        await click(".hit button");
        await wait("getSelection().toString()==='光程差'");
        for (let i = 1; i < 20; i++) {
          await click("#search");
          await wait("document.querySelector('.results')");
          await type(".results form input", "光程差");
          await click(".results .commit");
          await wait("document.querySelectorAll('.hit').length===20");
          await js(
            "document.querySelectorAll('.hit button')[" + i + "].click()",
          );
          await wait(
            "getSelection().toString()==='光程差'&&getSelection().anchorNode.parentElement.closest('section').innerText.includes('测量点 " +
              (i + 1 + Math.floor(i / 5)) +
              "')",
          );
        }
        key("F", ["control"]);
        await wait("document.querySelector('[aria-label=替换为]')");
        await type(".results form input", "光学");
        await click(".results .commit");
        await wait("document.querySelectorAll('.hit').length===2");
        await type("[aria-label=替换为]", "波动光学");
        await js("window.confirm=()=>true;void 0");
        await js(
          "document.querySelectorAll('.hit')[1].lastElementChild.click()",
        );
        await wait(
          "document.querySelector('.primary .ProseMirror strong')?.textContent==='波动光学'",
        );
        await wait("!document.querySelector('.results fieldset')?.disabled");
        await click("[aria-label=关闭检索]");
        console.log(
          "PASS F07 20 matches, exact selection and in-place formatted replacement",
        );
        // LIBRARY
        const panel = async (tab) => {
          if (!(await js("!!document.querySelector('.collection')")))
            await click("#library");
          await wait("document.querySelector('.collection')");
          await click('[data-kind="' + tab + '"]');
        };
        await panel("star");
        await click(".collection .commit");
        await wait("document.querySelector('.collection .hit')");
        await panel("tag");
        await type("[aria-label=标签路径]", "物理/波动光学");
        await click(".collection .commit");
        await wait("document.querySelectorAll('.tagpaths button').length===3");
        await type("[aria-label=标签路径]", "实验/干涉");
        await click(".collection .commit");
        await wait("document.querySelectorAll('.collection .hit').length===2");
        await shot("tags");
        await panel("bookmark");
        await type("[aria-label=书签名称]", "干涉对照");
        await click(".collection .commit");
        await wait("document.querySelector('.collection .hit')");
        await panel("template");
        await type("[aria-label=模板名称]", "光学实验");
        await click(".collection .commit");
        await wait("document.querySelector('.collection .hit')");
        await click(".collection .hit button");
        await wait(
          "document.querySelector('.title').value==='光学实验 · 副本'&&document.querySelector('.primary table')",
        );
        await panel("day");
        await click(".collection .commit");
        await wait("/^\\d{4}-/.test(document.querySelector('.title').value)");
        await click(".history-arrow");
        await wait(
          "document.querySelector('.title').value==='光学实验 · 副本'",
        );
        await click(".history-arrow+.history-arrow");
        await wait("/^\\d{4}-/.test(document.querySelector('.title').value)");
        await panel("recent");
        await wait("document.querySelectorAll('.collection .hit').length>=3");
        await panel("bookmark");
        await wait("document.querySelector('.collection .hit')");
        await click(".collection .hit button");
        await wait(
          "document.querySelector('.title').value.includes('干涉对照')",
        );
        await click("#search");
        await wait("document.querySelector('.results [aria-label=标签]')");
        await js(
          "const tags=document.querySelector('.results [aria-label=标签]');tags.value='物理';tags.dispatchEvent(new Event('change',{bubbles:true}))",
        );
        await type(".results form input", "光程差");
        await click(".results .commit");
        await wait("document.querySelectorAll('.hit').length===20");
        await click("[aria-label=关闭检索]");
        await click(".outline button");
        await wait("document.activeElement.closest('.heading')");
        assert(
          await js(
            "document.querySelector('.reading').textContent.includes('词')",
          ),
        );
        console.log(
          "PASS tags and parent filter, bookmark, favorite, template, diary, back, outline and reading counts",
        );
        await js(
          "for(const h of [...document.querySelectorAll('.primary .paragraph .handle button:first-child')].filter(b=>b.parentElement.matches('.handle')).slice(-2))h.dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true,cancelable:true}))",
        );
        await wait(
          "document.querySelectorAll('section[data-chosen=true]').length===2",
        );
        await click(".formatbar [aria-label=斜体]");
        await wait(
          "document.querySelectorAll('section[data-chosen=true] .ProseMirror em').length===2",
        );
        await js(
          "[...document.querySelectorAll('.formatbar button')].find(b=>b.textContent.includes('取消多选')).click()",
        );
        await click(".fold-block");
        await wait("document.querySelector('.primary section[hidden]')");
        await click(".fold-block");
        await wait("!document.querySelector('.primary section[hidden]')");
        console.log(
          "PASS pin, 20/20 positions, recent, forward, multi-format and fold",
        );
      }
      assert.deepEqual(errors, []);
      w.close();
    } catch (e) {
      console.error(e, errors);
      app.exit(1);
    }
  });
});
require("../apps/desktop/main.cjs");
