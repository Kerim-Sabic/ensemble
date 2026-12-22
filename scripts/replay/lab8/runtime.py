"""Start one private loopback llama.cpp worker for *public* tasks. No configurable provider URLs."""
from __future__ import annotations
import concurrent.futures
from contextlib import contextmanager
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

from assets import MODELS, digest, lab, model_path


def windows_job(proc):
    # Close the inference process even when the controlling process crashes.
    if sys.platform != "win32":
        return None
    import win32job
    job = win32job.CreateJobObject(None, "EnsembleLab-" + secrets.token_hex(16))
    key = win32job.JobObjectExtendedLimitInformation
    info = win32job.QueryInformationJobObject(job, key)
    info["BasicLimitInformation"]["LimitFlags"] |= win32job.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    win32job.SetInformationJobObject(job, key, info)
    win32job.AssignProcessToJobObject(job, int(proc._handle))
    return job


def free_mib(index: int) -> int:
    raw = subprocess.check_output(["nvidia-smi", "-i", str(index), "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
                                  timeout=6, text=True)
    return int(raw.strip())


def data(opener, url, key, payload=None, timeout=120):
    body = json.dumps(payload, ensure_ascii=False).encode("utf8") if payload is not None else None
    request = urllib.request.Request(url, body, headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    with opener.open(request, timeout=timeout) as response:
        if response.url != url:
            raise RuntimeError("Unexpected redirect")
        return json.load(response)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


@contextmanager
def server(which, *, slots=4):
    exe = shutil.which("llama-server")
    if not exe:
        raise RuntimeError("Install llama.cpp server first")
    gguf = model_path(which)
    if gguf.stat().st_size != MODELS[which][3] or digest(gguf) != MODELS[which][4]:
        raise ValueError("Unverified weights")
    device = os.environ.get("ENS_LAB_DEVICE", "none")
    if not re.fullmatch(r"none|(?:Vulkan|CUDA)\d+", device) or not 1 <= slots <= 4:
        raise ValueError("One device, 1 to 4 slots")
    monitored = os.environ.get("ENS_LAB_NVIDIA")
    if monitored is not None:
        free = free_mib(int(monitored))
        if free < (11900 if which == '8b' else 8500):
            raise RuntimeError("GPU memory reserve unavailable")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    endpoint = f"http://127.0.0.1:{port}"
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
    key = secrets.token_urlsafe(32)
    with tempfile.TemporaryDirectory(dir=lab()) as tmp:
        keyfile = os.path.join(tmp, "access")
        with open(keyfile, "x", encoding="ascii") as handle:
            handle.write(key)
        args = [exe, "-m", str(gguf), "--alias", "local", "--device", device, "-ngl", "0" if device == "none" else "all",
                "--host", "127.0.0.1", "--port", str(port), "--api-key-file", keyfile, "--no-webui", "--no-slots",
                "--threads", "3", "--threads-batch", "4", "--parallel", str(slots), "--ctx-size", str(5120 * slots),
                "--no-cache-prompt", "--cache-ram", "0", "--jinja", "--no-context-shift", "--reasoning-format", "deepseek",
                "--flash-attn", "auto", "--no-warmup"]
        # Limit inherited options to platform and device discovery. No account/client configuration.
        public = {"PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "LD_LIBRARY_PATH", "CUDA_VISIBLE_DEVICES", "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "COMSPEC", "SYSTEMDRIVE"}
        env = {k: v for k, v in os.environ.items() if k.upper() in public}
        flags = (subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS) if sys.platform == "win32" else 0
        log_path = lab() / ("llama-" + which + ".log")
        with log_path.open("ab") as log:
            proc = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=log, stderr=log, creationflags=flags, env=env)
            job = None
            try:
                job = windows_job(proc)
                end = time.monotonic() + 120
                while proc.poll() is None:
                    if time.monotonic() > end:
                        raise TimeoutError("Server startup timed out")
                    try:
                        if data(opener, endpoint + "/health", key, timeout=2).get("status") == "ok":
                            break
                    except (urllib.error.URLError, TimeoutError, OSError):
                        pass
                    try:
                        proc.wait(timeout=0.25)
                    except subprocess.TimeoutExpired:
                        pass
                if proc.poll() is not None:
                    raise RuntimeError("Local server stopped at startup, inspect the local engine log")

                def call(messages, max_tokens, seed):
                    if proc.poll() is not None:
                        raise RuntimeError("Local server stopped")
                    payload = {"model": "local", "messages": messages, "max_tokens": max_tokens,
                               "temperature": 0.6 if which == "8b" else 0.7, "top_p": 0.95 if which == "8b" else 0.8,
                               "top_k": 20, "min_p": 0, "seed": seed, "cache_prompt": False,
                               "chat_template_kwargs": {"enable_thinking": which == "8b"}}
                    start = time.monotonic()
                    result = data(opener, endpoint + "/v1/chat/completions", key, payload, 300)
                    dt = time.monotonic() - start
                    c = result['choices'][0]
                    u = result['usage']
                    # Count thinking tokens in usage but do not save or display any reasoning.
                    return dict(text=c['message'].get("content") or "", finish=c["finish_reason"],
                                prompt=u["prompt_tokens"], decode=u["completion_tokens"],
                                think=bool(c['message'].get('reasoning_content')), wall=round(dt, 5),
                                prefill_ms=result.get('timings',{}).get('prompt_ms'),
                                decode_ms=result.get('timings',{}).get('predicted_ms'))

                def ready():
                    if monitored is not None and free_mib(int(monitored)) < 2850:
                        raise RuntimeError("GPU reserve lost, checkpoint and stop")
                    if shutil.disk_usage(lab()).free < 5_000_000_000:
                        raise RuntimeError("Insufficient disk reserve")
                    return proc.poll() is None

                ready()
                yield call, ready
            finally:
                if proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=6)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait(timeout=6)
                if job is not None:
                    job.Close()


if __name__ == "__main__":
    which = sys.argv[1]
    msg = [{"role":"user","content":"Return just the JSON list of ten odd integers starting at one."}]
    with server(which) as (call, ready):
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            rows = list(pool.map(lambda i: call(msg, 768, 8674 + i), range(4)))
        for row in rows:
            print({**row, "text": row["text"][:75]})
        print("OK", ready())
