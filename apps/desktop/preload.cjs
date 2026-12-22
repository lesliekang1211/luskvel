const { contextBridge, ipcRenderer } = require("electron");
async function invoke(method, params) {
  const { value, error } = await ipcRenderer.invoke(method, params);
  if (error) throw Error(String(error));
  return value;
}
contextBridge.exposeInMainWorld("notes", {
  tree: () => invoke("tree.list", {}),
  create: (parent, title) => invoke("doc.create", { parent, title }),
  open: (id) => invoke("doc.open", { id }),
  save: (n) => invoke("doc.apply", n),
  moveDoc: (m) => invoke("doc.move", m),
  moveBlock: (m) => invoke("block.move", m),
  run: (id, code) => invoke("run.start", { id, code }),
  subscribe: (fn) => {
    const listener = (_, event) => fn(event);
    ipcRenderer.on("doc.changed", listener);
    return () => ipcRenderer.removeListener("doc.changed", listener);
  },
});
