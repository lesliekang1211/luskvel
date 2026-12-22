const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("notes", {
  open: () => ipcRenderer.invoke("doc.open"),
  save: (n) => ipcRenderer.invoke("doc.apply", n),
  run: (code) => ipcRenderer.invoke("run.start", code),
});
