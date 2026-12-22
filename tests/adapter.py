import json
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path
import psutil


def send(proc, uid, code="", method="kernel.execute"):
    body = json.dumps(dict(jsonrpc="2.0", id=uid, method=method, params=dict(code=code))).encode()
    proc.stdin.write(struct.pack(">I", len(body)) + body)
    proc.stdin.flush()


def read(proc):
    size, = struct.unpack(">I", proc.stdout.read(4))
    msg = json.loads(proc.stdout.read(size))
    return msg["id"], msg["result"]


with tempfile.TemporaryDirectory(prefix="文档 环境 ") as folder:
    adapter = shutil.copy("python/adapter/main.py", folder)
    subprocess.run([sys.executable, "-m", "venv", "--without-pip", "--system-site-packages", folder], check=True)
    exe = Path(folder) / "Scripts/python.exe"
    processes = [subprocess.Popen([exe, adapter], stdin=-1, stdout=-1) for _ in range(2)]
    a, b = processes
    try:
        for i, p in enumerate(processes):
            send(p, "init", f"import os,sys; x={i}; print(os.getpid()); print(sys.executable)")
        kernels = []
        for p in processes:
            pid, path = read(p)[1].splitlines()
            assert Path(path) == exe, path
            kernels.append(psutil.Process(int(pid)))
        send(a, "long", "while True: pass")
        time.sleep(0.6)
        send(a, "stop", method="kernel.interrupt")
        results = dict([read(a), read(a)])
        assert results["stop"] and "KeyboardInterrupt" in results["long"], results
        for i, p in enumerate(processes):
            send(p, "value", "print('中文', x)")
            assert read(p) == ("value", f"中文 {i}\n")
        send(b, "busy", "import time; time.sleep(120)")
        time.sleep(0.3)
    finally:
        for p in processes:
            p.stdin.close()
            assert p.wait(timeout=15) == 0
    assert not any(k.is_running() for k in kernels)
    print("PASS Unicode interpreter, isolated variables, interruption, busy EOF, kernel PID cleanup")


