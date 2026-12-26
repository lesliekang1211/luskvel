const max = 8 << 20;
function frame(msg) {
  const body = Buffer.from(JSON.stringify(msg));
  if (body.length > max) throw Error("frame limit");
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  return Buffer.concat([head, body]);
}
function connect(child, notify = () => {}, progress = () => {}) {
  let buf = Buffer.alloc(0),
    seq = 0,
    closed = false;
  const pending = new Map();
  function stop() {
    if (closed) return;
    closed = true;
    for (const { reject } of pending.values())
      reject(Error("kernel disconnected"));
    pending.clear();
    child.kill();
  }
  child.once("error", stop).once("exit", stop);
  child.stdin.on("error", stop);
  child.stdout
    .on("end", () => {
      if (pending.size) stop();
    })
    .on("data", (chunk) => {
      try {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 4) {
          const size = buf.readUInt32BE();
          if (!size || size > max) return stop();
          if (buf.length < 4 + size) return;
          const msg = JSON.parse(
            new TextDecoder("utf8", { fatal: true }).decode(
              buf.subarray(4, size + 4),
            ),
          );
          buf = buf.subarray(size + 4);
          if (msg.jsonrpc !== "2.0") return stop();
          if (msg.method === "doc.changed" && msg.id === undefined) {
            notify(msg.params);
            continue;
          }
          if (msg.method === "run.event" && msg.id === undefined) {
            progress(msg.params);
            continue;
          }
          const item = pending.get(msg.id);
          if (!item) continue;
          pending.delete(msg.id);
          if (msg.error)
            item.reject(
              Object.assign(Error(msg.error.message), { code: msg.error.code }),
            );
          else item.resolve(msg.result);
        }
      } catch {
        stop();
      }
    });
  return (method, params) =>
    new Promise((resolve, reject) => {
      if (closed || pending.size >= 64)
        return reject(Error("kernel unavailable"));
      const id = String(++seq);
      const body = frame({ jsonrpc: "2.0", method, id, params });
      const timer = ["run.start", "system.shutdown"].includes(method)
        ? undefined
        : setTimeout(() => {
            pending.delete(id);
            reject(Error("timeout"));
          }, 30000);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      child.stdin.write(body);
    });
}
module.exports = { frame, connect };
