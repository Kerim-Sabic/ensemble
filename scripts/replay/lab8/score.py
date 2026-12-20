"""Pinned Python-only BFCL judge. Never execute a model's proposed tool or code."""
from __future__ import annotations

import ast
from copy import deepcopy
from enum import Enum
from functools import cache
import json
from pathlib import Path
import re
import sqlite3
from types import SimpleNamespace

from assets import bfcl_path, lab, CHECKER, digest, FAMILIES
from cases import cases, manifest, request, canonical, IDS, CAP, WINDOW
from collect import database
from policy import decode, proposal

HERE = Path(__file__).resolve().parent
PINS = json.loads((HERE / "bfcl-pins.json").read_text("utf8"))
FROZEN = HERE / "frozen.json"


class Language(Enum):
    PYTHON = "Python"
    JAVA = "Java"
    JAVASCRIPT = "JavaScript"


def verified(path, key):
    if [path.stat().st_size, digest(path)] != PINS[key]:
        raise ValueError("Changed reference material")
    return path.read_text("utf8")


@cache
def python_checker():
    path = lab() / "public" / "bfcl" / "ast_checker.py"
    module = ast.parse(verified(path, CHECKER))
    # Keep all function bodies and mappings identical. Supply only the Python
    # enum, regex module and function-name behavior used by this text adapter.
    module.body = [n for n in module.body if not isinstance(n, (ast.ImportFrom, ast.Import))]
    if not all(isinstance(n, (ast.Assign, ast.FunctionDef)) for n in module.body):
        raise ValueError("Unsupported checker")
    scope = dict(re=re, Language=Language, MODEL_CONFIG_MAPPING={"local": SimpleNamespace(underscore_to_dot=False)})
    exec(compile(module, str(path), "exec"), scope)
    return scope["ast_checker"]


def results_for(inputs):
    ids = {r["task"] for r in inputs}
    result = {}
    for family in FAMILIES:
        p = bfcl_path(family, True)
        for text in verified(p, "data/possible_answer/" + p.name).splitlines():
            if not text:
                continue
            row = json.loads(text)
            key = row["id"]
            if key not in ids:
                continue
            if key in result:
                raise ValueError("Duplicate reference")
            result[key] = row["ground_truth"]
    if result.keys() != ids:
        raise ValueError("Incomplete references")
    return result


def correct(case, response, gold):
    calls = decode(response)
    if not calls:
        return False
    ok = python_checker()(deepcopy(case["tools"]), calls, deepcopy(gold), Language.PYTHON, case["family"], "local")
    if type(ok.get("valid")) is not bool:
        raise ValueError("Missing checker result")
    return ok["valid"]


def load_database(model, split):
    path = database(model, split)
    with sqlite3.connect(path.as_uri()+"?mode=ro", uri=True) as db:
        if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise ValueError("Damaged response cache")
        if db.execute("SELECT id,manifest FROM settings").fetchall() != [(1, canonical(manifest(model, split)))]:
            raise ValueError("Response manifest mismatch")
        responses = {(t,lane): json.loads(s) for t,lane,s in db.execute("SELECT task,lane,row FROM response")}
    inputs = cases(split)
    if set(responses) != {(c["task"], lane) for c in inputs for lane in IDS}:
        raise ValueError("Missing or unexpected observations")
    for case in inputs:
        seeds = set()
        for lane in IDS:
            x = responses[case["task"], lane]
            expected = request(case, lane)[1]
            if x["seed"] != expected or x["seed"] in seeds:
                raise ValueError("Invalid seed")
            seeds.add(x["seed"])
            if not (type(x["prompt"]) is int and type(x["decode"]) is int and
                    0 < x["prompt"] <= WINDOW and 0 <= x["decode"] <= CAP and
                    x["prompt"] + x["decode"] <= WINDOW and 0 < x["wall"] < 10000):
                raise ValueError("Out-of-contract timing or token count")
    return inputs, responses


def observations(model, split):
    if split != "dev":
        read_freeze()
    inputs, responses = load_database(model, split)
    gold = results_for(inputs)
    for c in inputs:
        task = c["task"]
        raw = {k: responses[task, k] for k in IDS}
        blind = {k: proposal(c["tools"], raw[k]) for k in IDS}
        labels = {k: correct(c, raw[k], gold[task]) for k in IDS}
        yield c, raw, blind, labels


def frozen_hashes():
    files = ["policy.py", "score.py", "cases.py", "assets.py", "collect.py", "runtime.py", "bfcl-pins.json",
             "analyze.py", "statistics8.py"]
    return {f: digest(HERE / f) for f in files}


def read_freeze():
    spec = json.loads(FROZEN.read_text("utf8"))
    if frozen_hashes() != spec["sha256"]:
        raise ValueError("Frozen analysis changed. Run the committed version.")
    return spec
