"""One adapter process per active document. stdout is framed RPC only."""
import json
import struct
import subprocess
import sys
import threading
import time
import re
from html.parser import HTMLParser
from queue import Empty
from jupyter_client import KernelManager

lock = threading.Lock()


def reply(request_id: str, result: object) -> None:
    body = json.dumps(dict(jsonrpc="2.0", id=request_id, result=result),
                      ensure_ascii=False).encode()
    with lock:
        sys.stdout.buffer.write(struct.pack(">I", len(body)) + body)
        sys.stdout.buffer.flush()



class Table(HTMLParser):
    """Keep plain cells only, never forward notebook HTML to Electron."""
    def __init__(self):
        super().__init__()
        self.rows = []
        self.cell = False

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.rows.append([])
        if tag in ("td", "th") and self.rows:
            self.rows[-1].append("")
            self.cell = True

    def handle_endtag(self, tag):
        if tag in ("td", "th"):
            self.cell = False

    def handle_data(self, data):
        if self.cell:
            self.rows[-1][-1] += data


def clean(text):
    return re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", str(text))


def display(data):
    plain = clean(data.get("text/plain", ""))
    if "image/png" in data:
        return dict(Kind="pil" if "PIL." in plain else "plot",
                    Text=data["image/png"].replace("\n", ""))
    if "text/latex" in data:
        return dict(Kind="math", Text=data["text/latex"].strip().strip("$"))
    if "<table" in data.get("text/html", ""):
        table = Table()
        table.feed(data["text/html"])
        if table.rows:
            return dict(Kind="table", Text=plain, Rows=table.rows)
    return dict(Kind="value", Text=plain)


def main() -> None:
    km = KernelManager()
    km.kernel_spec.argv = [sys.executable, "-m", "ipykernel_launcher", "-f", "{connection_file}"]
    km.start_kernel(stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    client = km.client()
    worker = None

    def execute(uid, code, rich):
        items, displays = [], {}
        state, last, clear, limited = "ok", 0, False, False
        size = 0

        def finish(status):
            if limited:
                items.append(dict(Kind="error", Text="输出不完整，已达到单次记录上限。"))
            if rich:
                reply(uid, dict(State=status, Outputs=items, Version=sys.version.split()[0]))
            else:
                reply(uid, "".join(i["Text"] for i in items)[:50000])

        try:
            mid = client.execute(code, allow_stdin=False)
            while True:
                try:
                    msg = client.get_iopub_msg(timeout=0.25)
                except Empty:
                    if not km.is_alive():
                        raise RuntimeError("kernel lost")
                    continue
                if msg["parent_header"].get("msg_id") != mid:
                    continue
                data, kind = msg["content"], msg["msg_type"]
                if kind == "status" and data["execution_state"] == "idle":
                    result = client.get_shell_msg(timeout=5)
                    while result["parent_header"].get("msg_id") != mid:
                        result = client.get_shell_msg(timeout=5)
                    if result["content"]["status"] != "ok" and state == "ok":
                        state = "error"
                    finish(state)
                    return
                if kind == "clear_output":
                    clear = True
                    if data.get("wait"):
                        continue
                if clear:
                    items.clear()
                    displays.clear()
                    size, clear, limited = 0, False, False
                slot = data.get("transient", {}).get("display_id")
                if kind == "stream":
                    text = clean(data["text"])
                    if "\r" in text:
                        item = dict(Kind="progress", Text=text.rstrip("\r\n").split("\r")[-1])
                        slot = "stream-" + data["name"]
                    else:
                        item = dict(Kind=data["name"], Text=text)
                elif kind in ("execute_result", "display_data", "update_display_data"):
                    item = display(data["data"])
                elif kind == "error":
                    state = "interrupted" if data["ename"] == "KeyboardInterrupt" else "error"
                    item = dict(Kind="error", Text=clean("\n".join(data["traceback"]) or data["ename"]+": "+data["evalue"]))
                else:
                    continue
                if limited:
                    continue
                length = len(json.dumps(item, ensure_ascii=False).encode())
                previous = displays.get(slot)
                if previous is not None:
                    size -= previous[1]
                if size + length > 2400000 or len(items) >= 2000:
                    limited = True
                    continue
                size += length
                idx = previous[0] if previous else len(items)
                if previous:
                    items[idx] = item
                else:
                    items.append(item)
                if slot:
                    displays[slot] = (idx, length)
                if rich and item["Kind"] in ("progress", "stdout", "stderr") and time.monotonic()-last >= 0.12:
                    last = time.monotonic()
                    reply("event-"+uid, item["Text"][-500:])
        except Exception:
            if rich:
                finish("lost")
            else:
                reply(uid, "会话异常，请重启会话")

    try:
        client.start_channels()
        client.wait_for_ready(timeout=10)
        probe = client.execute("pass", silent=True, store_history=False, allow_stdin=False,
                               user_expressions={"same": "__import__('sys').executable == " + repr(sys.executable)})
        answer = client.get_shell_msg(timeout=10)
        while answer["parent_header"].get("msg_id") != probe:
            answer = client.get_shell_msg(timeout=10)
        if answer["content"]["user_expressions"]["same"]["data"]["text/plain"] != "True":
            raise RuntimeError("unexpected kernel interpreter")
        while header := sys.stdin.buffer.read(4):
            size, = struct.unpack(">I", header)
            if not 0 < size <= 8 << 20:
                break
            req = json.loads(sys.stdin.buffer.read(size))
            uid, method = req["id"], req["method"]
            if method == "kernel.execute" and worker:
                worker.join(timeout=0.15)
            if method == "kernel.execute" and not (worker and worker.is_alive()):
                worker = threading.Thread(target=execute, args=(uid, req["params"]["code"], req["params"].get("rich", False)), daemon=True)
                worker.start()
            elif method == "kernel.interrupt":
                km.interrupt_kernel()
                reply(uid, True)
            elif method == "kernel.shutdown":
                reply(uid, True)
                break
            else:
                reply(uid, "请求无效或会话忙")
    finally:
        km.shutdown_kernel(now=True)
        if worker:
            worker.join(timeout=1)
        client.stop_channels()


if __name__ == "__main__":
    main()
