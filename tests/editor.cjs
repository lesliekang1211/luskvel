const assert = require("node:assert/strict");
module.exports = async function smoke(w, killAndRestart) {
  const js = (s) => w.webContents.executeJavaScript(s);
  const wait = async (s) => {
    for (let i = 0; i < 100; i++) {
      if (await js(s)) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw Error("timeout " + s);
  };
  await wait("document.querySelectorAll('.ProseMirror').length===2");
  await js("document.querySelector('.ProseMirror').focus()");
  await w.webContents.insertText("实验");
  await wait(
    "document.querySelectorAll('.ProseMirror')[1].innerText.includes('实验')",
  );
  const selection = "getSelection().anchorOffset";
  const before = await js(selection);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await js(selection), before);
  w.webContents.sendInputEvent({
    type: "keyDown",
    keyCode: "Z",
    modifiers: ["control"],
  });
  await wait(
    "!document.querySelector('.ProseMirror').innerText.includes('实验')",
  );
  await js("document.querySelectorAll('.ProseMirror')[1].focus()");
  const cdp = w.webContents.debugger;
  cdp.attach();
  await cdp.sendCommand("Input.imeSetComposition", {
    text: "chongkai",
    selectionStart: 8,
    selectionEnd: 8,
  });
  await wait(
    "document.querySelectorAll('.ProseMirror')[1].innerText.includes('chongkai')",
  );
  await new Promise((r) => setTimeout(r, 200));
  await cdp.sendCommand("Input.insertText", { text: "重开" });
  cdp.detach();
  await wait(
    "Array.from(document.querySelectorAll('.ProseMirror')).every(p=>p.innerText.includes('重开')&&!p.innerText.includes('chongkai'))",
  );
  await js("document.querySelectorAll('textarea')[1].focus()");
  await w.webContents.insertText("  % raw");
  const raw = await js("document.querySelectorAll('textarea')[1].value");
  assert(raw.includes("% raw"));
  await js("document.querySelector('button').click()");
  await wait("document.body.innerText.includes('已保存')");
  await killAndRestart();
  await w.loadFile(
    require("node:path").resolve("apps/desktop/dist/index.html"),
  );
  await wait(
    "document.querySelector('.ProseMirror')?.innerText.includes('重开')",
  );
  assert.equal(await js("document.querySelectorAll('textarea')[1].value"), raw);
  console.log(
    "PASS input, mirrored text, selection, undo, raw LaTeX, save, kernel kill and reload",
  );
};
