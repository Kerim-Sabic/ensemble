"""Input selection. The inference process has no access to scoring APIs."""
from __future__ import annotations
import hashlib
import json
from pathlib import Path
from assets import bfcl_path, digest, FAMILIES, MODELS

SALT = "ensemble-v8/bfcl/1|"


def hash_string(s):
    return hashlib.sha256(s.encode("utf8")).hexdigest()


def canonical(x):
    return json.dumps(x, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def cases(split):
    out = []
    pins = json.loads(Path(__file__).with_name("bfcl-pins.json").read_text("utf8"))
    for family in FAMILIES:
        path = bfcl_path(family)
        if digest(path) != pins["data/" + path.name][1]:
            raise ValueError("Benchmark input changed")
        rows = [json.loads(s) for s in path.read_text("utf8").splitlines() if s.strip()]
        rows.sort(key=lambda r: hash_string(SALT + r['id']))
        if len(rows) < 100 or len(set(r["id"] for r in rows)) != len(rows):
            raise ValueError("Incorrect task count or duplicate ids")
        for r in rows[{"dev":slice(20), "test":slice(20,100), "replication":slice(100,None)}[split]]:
            if len(r["question"]) != 1 or len(r["question"][0]) != 1 or r["question"][0][0]["role"] != "user":
                raise ValueError("Requires a single user message")
            out.append(dict(family=family, task=r["id"], question=r["question"][0][0]["content"], tools=r["function"]))
    assert len({r["task"] for r in out}) == len(out)
    return sorted(out, key=lambda c: hash_string("interleave|" + c["task"]))


BASE = """Propose the exact API calls required to carry out the request. The available functions and their parameter schemas follow. Use only these functions, names and arguments. Supply every requested call and every required parameter. Use the exact values and units required by the request and schemas. Omit optional parameters when unspecified. Return only a valid JSON array, even for one call. Each item has exactly one key, the function name, with the named arguments as its value. Shape only: [{"function.name":{"arg":42}}]. No markdown, prose or tool execution."""
ROLES = {
    "coverage": "First inventory the independent operations in the request. Ensure the list covers them all without redundant calls.",
    "contracts": "First match the required names, types and argument constraints against each function definition. Choose only compatible functions.",
    "grounding": "First identify the supplied entities, dates, quantities and units. Verify conversions against the request and avoid inventing optional values.",
    "counter": "Consider the most plausible wrong answer, including a missed call or a similar but wrong tool. Independently produce the best complete answer.",
}
IDS = ("initial", "sample1", "sample2", "sample3", "sample4", *ROLES.keys(), "revision")
LANES = {"samples": IDS[:5], "roles": ("initial", *ROLES.keys()), "repair": ("initial", "revision")}
CAP = 3072
WINDOW = 5120
BUDGET = 8192


def request(case, lane, previous=""):
    instruction = BASE + ("\n" + ROLES[lane] if lane in ROLES else "")
    msg = [{"role":"system", "content":instruction},
           {"role":"user", "content":"Available functions:\n" + canonical(case['tools']) + "\nRequest:\n" + case['question']}]
    if lane == "revision":
        msg += [{"role":"assistant", "content": previous[:1700] or "[]"},
                {"role":"user", "content":"Review your attempt against the original request and schemas. Fix any wrong tool, missing operation, name, type, unit, or value. Preserve correct calls. Give only the final complete JSON array."}]
    seed = int(hash_string("seed1|" + case["task"] + "|" + lane)[:7],16)
    return msg, seed


def manifest(variant, split):
    rows = cases(split)
    return {"protocol": "bfcl-1", "model": MODELS[variant], "split": split, "ids": list(IDS),
            "cases": hash_string(canonical(rows)), "generator": digest(Path(__file__)),
            "runtime": digest(Path(__file__).with_name("runtime.py")),
            "collector": digest(Path(__file__).with_name("collect.py"))}
