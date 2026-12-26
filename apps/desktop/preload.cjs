const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("windowControls", {
  minimize: () => ipcRenderer.send("window.control", "minimize"),
  toggle: () => ipcRenderer.send("window.control", "toggle"),
  close: () => ipcRenderer.send("window.control", "close"),
  observe(fn) {
    const handler = (_, maximized) => fn(maximized);
    ipcRenderer.on("window.maximized", handler);
    ipcRenderer.send("window.control", "state");
    return () => ipcRenderer.removeListener("window.maximized", handler);
  },
});
async function invoke(method, params) {
  const { value, error } = await ipcRenderer.invoke(method, params);
  if (error) throw Error(String(error));
  return value;
}
contextBridge.exposeInMainWorld("notes", {
  dataset: (op, dataset, version) =>
    invoke("dataset", { op, dataset, version }),
  library: (op, item = {}) => invoke("library", { op, item }),
  initialTheme: process.argv
    .find((arg) => arg.startsWith("--restored-theme="))
    ?.split("=")[1],
  backup: (args) => invoke("backup", args),
  search: (query) => invoke("search.run", { query }),
  cancelSearch: () => invoke("search.cancel", {}),
  tree: () => invoke("tree.list", {}),
  journal: (args) => invoke("journal", args),
  media: (key) => invoke("media.read", { key }),
  pasteImage: (args) => invoke("media.paste", args),
  attach: (args) => invoke("asset.attach", args),
  exportFile: (args) => invoke("asset.export", args),
  create: (parent, title) => invoke("doc.create", { parent, title }),
  open: (id) => invoke("doc.open", { id }),
  read: (id) => invoke("doc.read", { id }),
  edges: (id) => invoke("edge.list", { id }),
  link: (params) => invoke("edge.add", params),
  unlink: (params, detach) =>
    invoke(detach ? "embed.detach" : "edge.remove", params),
  copy: (params) => invoke("block.copy", params),
  save: (n) => invoke("doc.apply", n),
  moveDoc: (m) => invoke("doc.move", m),
  moveBlock: (m) => invoke("block.move", m),
  run: (id, code, block, slot) =>
    invoke("run.start", { id, code, block, slot }),
  control: (id, op, slot) => invoke("run.control", { id, op, slot }),
  runs: (id, slot, op = "list", key, position) =>
    invoke("run.history", { id, slot, op, key, position }),
  result: (id, slot, key) => invoke("run.read", { id, slot, key }),
  exportResult: (id, slot, key) => invoke("run.export", { id, slot, key }),
  onRun(fn) {
    const handle = (_, event) => fn(event);
    ipcRenderer.on("run.event", handle);
    return () => ipcRenderer.removeListener("run.event", handle);
  },
  environment: (id, op = "list", index, global) =>
    invoke("env.settings", { id, op, index, global }),
  session: (id) => invoke("session.status", { id }),
  interrupt: (id) => invoke("run.interrupt", { id }),
  restart: (id) => invoke("session.restart", { id }),
  onDrain: (fn, resume) => {
    const drain = async (_, token) => {
      let ok = false;
      try {
        ok = await fn();
      } finally {
        ipcRenderer.send("drain.reply", token, ok);
      }
    };
    const release = () => resume();
    ipcRenderer.on("drain", drain);
    ipcRenderer.on("resume", release);
    ipcRenderer.send("editor.ready");
    return () => {
      ipcRenderer.removeListener("drain", drain);
      ipcRenderer.removeListener("resume", release);
    };
  },
  subscribe: (fn) => {
    const listener = (_, event) => fn(event);
    ipcRenderer.on("doc.changed", listener);
    return () => ipcRenderer.removeListener("doc.changed", listener);
  },
});
