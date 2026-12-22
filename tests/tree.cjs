const assert = require("node:assert/strict");
module.exports = async function tree(w) {
  const js = (s) => w.webContents.executeJavaScript(s);
  const wait = async (s) => {
    for (let i = 0; i < 100; i++) {
      if (
        await js("!document.querySelector('.layout')?.inert && !!(" + s + ")")
      )
        return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw Error("timeout " + s);
  };
  const click = (selector) =>
    js("document.querySelector(" + JSON.stringify(selector) + ").click()");
  const first = await js("document.querySelector('nav button').dataset.doc");
  await click("#child");
  await wait(
    "document.querySelector('nav .children button[aria-current=true]')",
  );
  await js("document.querySelector('.title').select()");
  await w.webContents.insertText("观测数据");
  await click("[data-add=heading]");
  await wait(
    "document.querySelector('section.heading')?.dataset.block && document.querySelector('nav .children button').textContent==='观测数据'",
  );
  const heading = await js("document.querySelector('.heading').dataset.block");
  await js("document.querySelector('.heading .ProseMirror').focus()");
  await w.webContents.insertText("长期观测");
  await click(".heading [aria-label=块上移]");
  await wait("document.querySelector('section').className==='heading'");
  await js(
    "(()=>{const el=document.querySelector('.heading select');el.value='" +
      first +
      "';el.dispatchEvent(new Event('change',{bubbles:true}))})()",
  );
  await wait("!document.querySelector('.heading')");
  await js("document.querySelector('.ProseMirror').focus()");
  await w.webContents.insertText("留在子文档");
  await click("nav button");
  await wait(
    "document.querySelector('.heading')?.innerText.includes('长期观测')",
  );
  assert.equal(
    await js("document.querySelector('.heading').dataset.block"),
    heading,
  );
  await click("nav .children button");
  await wait(
    "document.querySelector('.ProseMirror')?.innerText.includes('留在子文档')",
  );
  console.log(
    "PASS child creation, rename, save on switch, reorder, cross-document identity and post-move edits",
  );
};
