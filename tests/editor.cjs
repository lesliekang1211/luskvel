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
  const compose = (text) =>
    cdp.sendCommand("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  await compose("quxiao");
  await wait(
    "document.querySelectorAll('.ProseMirror')[1].innerText.includes('quxiao')",
  );
  await compose("");
  await wait("!document.body.innerText.includes('quxiao')");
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
  if (process.env.TEST_PYTHON) {
    const { dialog } = require("electron");
    const original = dialog.showMessageBox;
    try {
      for (const response of [0, 1]) {
        dialog.showMessageBox = async (_, options) => {
          assert.equal(options.detail, "print(sum(range(10)))");
          assert.equal(options.defaultId, 0);
          return { response };
        };
        await js(
          "Array.from(document.querySelectorAll('button')).find(b=>b.innerText==='在本机运行').click()",
        );
        await wait(
          "document.querySelector('pre').innerText.trim()===" +
            JSON.stringify(response ? "45" : "已取消"),
        );
      }
      console.log("PASS synthetic cancel/confirm, Python output");
    } finally {
      dialog.showMessageBox = original;
    }
  }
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
