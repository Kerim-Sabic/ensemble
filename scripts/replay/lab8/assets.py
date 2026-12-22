"""Fetch only pinned public resources. No hub SDK, tokens, account or uploads."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import time
import urllib.error
import urllib.request


def lab() -> Path:
    root = Path(os.environ["ENS_LAB"]).expanduser().resolve()
    if not root.is_absolute() or Path(__file__).resolve().parents[3] in (root, *root.parents):
        raise ValueError("Set ENS_LAB to a separate directory outside the checkout")
    root.mkdir(parents=True, exist_ok=True)
    return root


MODELS = {
    "4b": ("unsloth/Qwen3-4B-Instruct-2507-GGUF", "a06e946bb6b655725eafa393f4a9745d460374c9",
           "Qwen3-4B-Instruct-2507-Q6_K.gguf", 3306261600, "cd7b21b38b3e71400587c184b6a9b04d3beb4d13fdae6464d4075dee4f1bc5ad"),
    "8b": ("Qwen/Qwen3-8B-GGUF", "7c41481f57cb95916b40956ab2f0b139b296d974",
           "Qwen3-8B-Q6_K.gguf", 6725899040, "cb042ccd76795a8830d6be6bd4165245847cc68e41797b13bd61aed4c2cfbce6"),
}
BFCL_REV = "6ea57973c7a6097fd7c5915698c54c17c5b1b6c8"
BFCL = "https://raw.githubusercontent.com/ShishirPatil/gorilla/" + BFCL_REV + "/berkeley-function-call-leaderboard/bfcl_eval/"
FAMILIES = ("simple_python", "multiple", "parallel", "parallel_multiple")
CHECKER = "eval_checker/ast_eval/ast_checker.py"


def digest(p: Path) -> str:
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def fetch(url: str, target: Path, size: int, expected: str):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        if target.stat().st_size == size and digest(target) == expected:
            print("verified", target.name, flush=True)
            return
        raise ValueError("Unexpected existing file " + target.name)
    if shutil.disk_usage(target.parent).free < size + 8_000_000_000:
        raise RuntimeError("Insufficient room to leave 8 GB free")
    part = target.with_name(target.name + ".part")
    for attempt in range(4):
        offset = part.stat().st_size if part.exists() else 0
        if offset == size:
            break
        if not 0 <= offset < size:
            raise ValueError("Check the partial download " + part.name)
        req = urllib.request.Request(url, headers={"Range": f"bytes={offset}-"} if offset else {})
        try:
            with urllib.request.urlopen(req, timeout=60) as response:
                if not response.url.startswith("https://"):
                    raise RuntimeError("Insecure redirect")
                if offset and (response.status != 206 or not response.headers.get("Content-Range", "").startswith(f"bytes {offset}-")):
                    raise RuntimeError("Unexpected response to resume. Leave the partial file for inspection.")
                with part.open("ab" if offset else "xb") as out:
                    while chunk := response.read(1024 * 1024):
                        if out.tell() + len(chunk) > size:
                            raise ValueError("Unexpected content length")
                        out.write(chunk)
            print("read", target.name, part.stat().st_size, flush=True)
        except (OSError, urllib.error.URLError) as e:
            print("transfer interrupted", type(e).__name__, flush=True)
            if attempt == 3:
                raise RuntimeError("Transfer failed") from None
            time.sleep(2**attempt)
    if part.stat().st_size != size or digest(part) != expected:
        raise ValueError("Did not match pinned bytes for " + target.name)
    part.rename(target)
    print("verified", target.name, flush=True)


def model_path(key: str) -> Path:
    return lab() / "public" / MODELS[key][2]


def bfcl_path(family: str, answers=False) -> Path:
    assert family in FAMILIES
    return lab() / "public" / "bfcl" / ("answers" if answers else "inputs") / f"BFCL_v4_{family}.json"


def obtain(key: str):
    if key in MODELS:
        model, rev, file, size, sha = MODELS[key]
        fetch(f"https://huggingface.co/{model}/resolve/{rev}/{file}", model_path(key), size, sha)
        return
    pins = json.loads(Path(__file__).with_name("bfcl-pins.json").read_text("utf8"))
    if key == "scorer":
        size, sha = pins[CHECKER]
        fetch(BFCL + CHECKER, lab() / "public" / "bfcl" / "ast_checker.py", size, sha)
    for family in FAMILIES:
        answers = key == "scorer"
        p = bfcl_path(family, answers)
        rel = "data/" + ("possible_answer/" if answers else "") + p.name
        fetch(BFCL + rel, p, *pins[rel])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("assets", choices=["inputs", "scorer", *MODELS], nargs="+")
    for asset in parser.parse_args().assets:
        obtain(asset)
