"""One adapter process per active document. stdout is framed RPC only."""
import json
import struct
import subprocess
import sys
import threading
import time
from queue import Empty
from jupyter_client import KernelManager

lock = threading.Lock()


def reply(request_id: str, result: object) -> None:
    body = json.dumps(dict(jsonrpc="2.0", id=request_id, result=result),
                      ensure_ascii=False).encode()
    with lock:
        sys.stdout.buffer.write(struct.pack(">I", len(body)) + body)
        sys.stdout.buffer.flush()


def main() -> None:
    km = KernelManager()
    km.kernel_spec.argv = [sys.executable, "-m", "ipykernel_launcher", "-f", "{connection_file}"]
    km.start_kernel(stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    client = km.client()
    worker = None

    def execute(uid: str, code: str) -> None:
        try:
            mid = client.execute(code, allow_stdin=False)
            output = ""
            while True:
                try:
                    msg = client.get_iopub_msg(timeout=0.3)
                except Empty:
                    if not km.is_alive():
                        raise RuntimeError("kernel lost")
                    continue
                if msg["parent_header"].get("msg_id") != mid:
                    continue
                data = msg["content"]
                kind = msg["msg_type"]
                if kind == "status" and data["execution_state"] == "idle":
                    result = client.get_shell_msg(timeout=2)
                    while result["parent_header"].get("msg_id") != mid:
                        result = client.get_shell_msg(timeout=2)
                    reply(uid, output)
                    return
                if kind == "stream":
                    output += data["text"]
                elif kind in ("execute_result", "display_data"):
                    output += data["data"].get("text/plain", "")
                elif kind == "error":
                    output += data["ename"] + ": " + data["evalue"]
                output = output[:50000]
        except Exception:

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
            if method == "kernel.execute" and not (worker and worker.is_alive()):
                worker = threading.Thread(target=execute, args=(uid, req["params"]["code"]), daemon=True)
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
