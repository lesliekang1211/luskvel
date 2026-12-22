const { app, ipcMain, Menu, Tray, nativeImage, dialog } = require("electron");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs"),
  path = require("node:path");
function icon() {
  const pixels = Buffer.alloc(32 * 32 * 4);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      const ink =
        (x >= 8 && x < 13 && y >= 6 && y < 25) ||
        (y >= 20 && y < 25 && x >= 8 && x < 25);
      pixels.writeUInt32LE(ink ? 0xffffffff : 0xff146657, 4 * (y * 32 + x));
    }
  return nativeImage.createFromBitmap(pixels, { width: 32, height: 32 });
}
module.exports = function install(w, { trusted, shutdown, running, smoke }) {
  let ready = false,
    exiting = false,
    pending;
  const tray = new Tray(icon());
  const directFile = path.join(app.getPath("userData"), "exit-on-close");
  let direct = fs.existsSync(directFile);
  tray.setToolTip("Luskvel · 本地笔记");
  function restore() {
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
  }
  tray.on("click", restore);
  app.on("second-instance", restore);
  ipcMain.on("editor.ready", (e) => {
    if (trusted(e.senderFrame)) ready = true;
  });
  w.webContents.on("did-start-loading", () => {
    ready = false;
  });
  w.webContents.on("before-input-event", (e, input) => {
    if (
      (input.control && input.key.toLowerCase() === "r") ||
      input.key === "F5"
    )
      e.preventDefault();
  });
  w.webContents.on("render-process-gone", async () => {
    ready = false;
    if (exiting) return;
    await dialog.showMessageBox(w, {
      message: "编辑器已停止。将恢复到最后一次保存，未提交的输入可能丢失。",
    });
    w.reload();
  });
  function drain() {
    if (!ready) return Promise.resolve(true);
    return new Promise((resolve) => {
      const token = randomUUID();
      function finish(ok) {
        clearTimeout(timer);
        ipcMain.removeListener("drain.reply", reply);
        resolve(ok);
      }
      function reply(e, id, ok) {
        if (trusted(e.senderFrame) && id === token) finish(ok === true);
      }
      const timer = setTimeout(() => finish(false), 35000);
      ipcMain.on("drain.reply", reply);
      w.webContents.send("drain", token);
    });
  }
  async function finish(quit) {
    let mode = "wait";
    if (quit && running()) {
      const { response } = await dialog.showMessageBox(w, {
        message: "Python 仍在运行",
        buttons: ["取消退出", "等待完成", "终止会话并退出"],
        defaultId: 0,
        cancelId: 0,
      });
      if (!response) return false;
      if (response === 2) mode = "stop";
    }
    if (!(await drain())) {
      if (ready) w.webContents.send("resume");
      if (!smoke) restore();
      return false;
    }
    if (!quit) {
      w.hide();
      if (ready) w.webContents.send("resume");
      return true;
    }
    await shutdown(mode);
    exiting = true;
    tray.destroy();
    app.quit();
    return true;
  }
  function close(quit) {
    if (!pending)
      pending = finish(quit)
        .catch(async () => {
          if (ready) w.webContents.send("resume");
          if (!smoke)
            await dialog.showMessageBox(w, {
              message: "退出未完成，请检查内核状态。",
            });
          return false;
        })
        .finally(() => {
          pending = undefined;
        });
    return pending;
  }
  w.on("close", (e) => {
    if (!exiting) {
      e.preventDefault();
      void close(direct);
    }
  });
  app.on("before-quit", (e) => {
    if (!exiting) {
      e.preventDefault();
      void close(true);
    }
  });
  const login = {
    path: process.execPath,
    args: app.isPackaged ? [] : [path.resolve(__dirname, "main.cjs")],
  };
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "打开 Luskvel", click: restore },
      {
        label: "关窗时完全退出",
        type: "checkbox",
        checked: direct,
        click: (item) => {
          if (item.checked) fs.writeFileSync(directFile, "1");
          else fs.rmSync(directFile, { force: true });
          direct = item.checked;
        },
      },
      {
        label: "登录 Windows 时启动",
        type: "checkbox",
        enabled: !smoke,
        checked: !smoke && app.getLoginItemSettings(login).openAtLogin,
        click: (item) =>
          app.setLoginItemSettings({ ...login, openAtLogin: item.checked }),
      },
      { type: "separator" },
      { label: "完全退出", click: () => void close(true) },
    ]),
  );
  return { close, restore, tray };
};
