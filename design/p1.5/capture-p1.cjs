// Run with Electron from the repository root. Never use the real user profile.
const { app, dialog } = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const dir = path.join(__dirname, "p1");
fs.mkdirSync(dir, { recursive: true });
process.argv.push("--manual-test");
const delay = (n) => new Promise((r) => setTimeout(r, n));
app.once("browser-window-created", (_, w) => {
  w.webContents.once("did-finish-load", async () => {
    const wc = w.webContents;
    const js = (s) => wc.executeJavaScript(s);
    const wait = async (s) => {
      for (let i = 0; i < 240; i++) {
        if (await js("!!(" + s + ")")) return;
        await delay(75);
      }
      throw Error(s);
    };
    const shot = async (name) => {
      await delay(350);
      const data = await wc.capturePage();
      fs.writeFileSync(path.join(dir, name + ".png"), data.toPNG());
      console.log(
        name,
        data.getSize(),
        await js(
          `[innerWidth,innerHeight,document.body.scrollWidth,document.querySelectorAll('button,select').length,Math.round(document.querySelector('.ProseMirror').getBoundingClientRect().width)]`,
        ),
      );
    };
    try {
      await wait("document.querySelector('.ProseMirror')");
      await shot("01-editor");
      const original = dialog.showMessageBox;
      dialog.showMessageBox = async (_, options) => ({
        response: options.detail === "print(sum(range(10)))" ? 1 : 0,
      });
      await js("document.querySelector('.run').click()");
      await wait("document.querySelector('pre').textContent.trim()==='45'");
      dialog.showMessageBox = original;
      await js("window.scrollTo(0,document.body.scrollHeight)");
      await shot("02-output");
      await js("document.querySelector('#child').click()");
      await wait(
        "document.querySelector('.children button[aria-current=true]')",
      );
      await js("window.scrollTo(0,0)");
      await shot("03-new");
      await js("document.querySelector('.title').select()");
      await wc.insertText("实验记录 · 双缝干涉与有限缝宽的衍射包络");
      await js("document.querySelector('.ProseMirror').focus()");
      await wc.insertText(
        "固定波长与屏距，逐次改变双缝间距。记录中心附近相邻条纹的间距，并检查一级衍射极小值的位置。",
      );
      await wait("document.body.innerText.includes('已保存')");
      w.setContentSize(820, 600);
      await shot("04-narrow");
      await js("document.querySelector('.title').select()");
      await wc.sendInputEvent({ type: "keyDown", keyCode: "Backspace" });
      await wait("document.body.innerText.includes('请检查标题')");
      await shot("05-error");
      await js("document.querySelector('.title').focus()");
      await wc.insertText("实验记录");
      await wait("document.body.innerText.includes('已保存')");
      w.close();
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  });
});
require("../../apps/desktop/main.cjs");
