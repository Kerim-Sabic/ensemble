"""Paired historical regression challenge on first-party functions.

Supply one JSON datum. Check real code on each side of a change. The
verifier has no callback to the model process and runs no proposed code.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import contextmanager, closing
import json
from pathlib import Path
import subprocess
import time

from assets import lab, digest, MODELS
from cases import CAP, WINDOW, hash_string, canonical
from parallel import ledger, once, ready_now, LIMIT
from policy import distinct
from runtime import server

HERE = Path(__file__).resolve().parent
RELEASE = "0af96f853f470f446173451d7d977b19efddcddc"
MANIFEST = "2fe9b1436f9bdabc22fb3fbdf5b1508d488461f401520787291d2247f9e19202"
SELECTION = HERE / "archive-frozen.json"
ARMS = dict(one=[1], repeat=[1,1,1,1], repair=[1,1,1,1],
            pair=[2], roles=[4], copies=[4], adaptive=[1,2,1], focused=[1,1,1,1])
SOLO = ("one", "repeat", "repair", "focused")
SPECIAL = ("roles", "adaptive", "focused")
CUTOFF = 120
FORMAT = (
    'Write one executable regression test as data. Answer ONLY with a JSON object with exactly two fields. '
    '"input" is a single printable ASCII string of 1 to 128 characters, even if it looks numeric. '
    '"expected" is its expected result, a JSON string, number, or boolean of the required type. '
    'Give a minimal, ordinary witness that demonstrates the requested behavior. Do not give code or markdown.'
)
ROLES = (
    "",
    "Start with an edge case in the requested domain. Work out the result independently.",
    "Check the literal spelling, spaces, capitalization, delimiters, result type and units before answering.",
    "Consider a different valid example and check that an earlier implementation could plausibly have failed it.",
)
REASONS = {
    "shape":"The answer did not match the required JSON and input shape.",
    "domain":"The test did not satisfy the requested input constraints.",
    "prediction":"The predicted value or type was wrong.",
    "contract":"That input failed to match the new implementation.",
    "unchanged":"The test also passed on the old release. Find a distinguishing case.",
}


def parse_answer(raw):
    if raw["finish"] != "stop" or type(raw["text"]) is not str:
        return None
    try:
        x = json.loads(raw["text"], object_pairs_hook=distinct)
        if (type(x) is not dict or x.keys() != {"input","expected"} or
                type(x["input"]) is not str or not 1 <= len(x["input"]) <= 128 or
                any(not " " <= c <= "~" for c in x["input"]) or
                type(x["expected"]) not in (str, bool, int, float) or
                len(canonical(x).encode("utf8")) > 2048):
            return None
        return x
    except (KeyError, TypeError, ValueError, RecursionError, OverflowError):
        return None


@contextmanager
def checker():
    path = str(HERE / "archive-eval.mjs")
    with subprocess.Popen(["node", path, "--worker"], cwd=HERE.parents[2],
                          stdin=subprocess.PIPE,stdout=subprocess.PIPE,encoding="utf8",
                          creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0)) as proc:
        try:
            first = proc.stdout.readline().strip()
            if hash_string(first) != MANIFEST:
                raise ValueError("Archive contracts, implementations or bundler changed")
            manifest = json.loads(first)
            if manifest["release"] != RELEASE:
                raise ValueError("Wrong repository snapshot")

            def grade(case, answer):
                # Escape arbitrary strings for transport. All validation runs locally.
                line = json.dumps(dict(id=case["id"], answer=answer), allow_nan=False)
                if len(line)>16000:
                    raise ValueError("Unbounded candidate")
                proc.stdin.write(line+"\n")
                proc.stdin.flush()
                value = json.loads(proc.stdout.readline())
                if value["id"] != case["id"] or value["result"] not in {"pass", *REASONS}:
                    raise ValueError("Verifier out of step")
                return value["result"]

            yield manifest["cards"], grade
        finally:
            proc.stdin.close()
            try:
                exit_code = proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=4)
                raise
            if exit_code:
                raise ValueError("Local verifier failed")


def order(case):
    return sorted(ARMS, key=lambda a: hash_string("archive-v8/order/"+case["id"]+"/"+a))


def panel(cards, split):
    return sorted([c for c in cards if c["split"] == split],
                  key=lambda c: hash_string("archive-v8/order/"+c["id"]))


def lock():
    files = ["archive.py","archive-cases.mjs","archive-eval.mjs","parallel.py","policy.py",
             "cases.py","runtime.py","assets.py"]
    return {k:digest(HERE/k) for k in files}


def identity(split):
    if split == "test":
        frozen = json.loads(SELECTION.read_text("utf8"))
        if frozen["files"] != lock() or frozen["solo"] not in SOLO or frozen["manifest"] != MANIFEST:
            raise ValueError("Freeze the discovery comparison before confirmation")
    return canonical(dict(release=RELEASE,manifest=MANIFEST,split=split,weights=MODELS["8b"][4],
                          files=lock(),arms=ARMS,slots=4,window=WINDOW,cap=CAP,limit=LIMIT))


def path_for(split):
    return lab() / ("archive-"+split+".sqlite")


def prompt(case,arm,index,previous):
    strategy = ROLES[index] if arm in SPECIAL else ""
    messages = [dict(role="system", content=(FORMAT+" "+strategy).strip()),
                dict(role="user", content=case["question"])]
    if arm=="repair" and previous:
        last = previous[-1]
        # Bound context and never send reasoning, impl details or a hidden answer.
        # A valid prior response contains exactly the public prediction and input.
        old = parse_answer(last["raw"])
        if old is not None and len(canonical(old).encode("utf8"))<=512:
            messages.append(dict(role="assistant", content=canonical(old)))
            messages.append(dict(role="user", content=REASONS[last["result"]]+" Correct the test."))
        else:
            messages[1]["content"] += "\nLast try failed. "+REASONS[last["result"]]
    seed = int(hash_string("ens/8/archive/"+case["id"]+"/"+str(index))[:7],16)
    return messages, seed


def run(case, arm, call, pool, grade):
    start = time.perf_counter()
    records = []
    spent = 0
    choice = None

    def ask(index):
        messages, seed = prompt(case, arm, index, records)
        begin = time.perf_counter()-start
        raw = call(messages, CAP, seed)
        end = time.perf_counter()-start
        if (type(raw["prompt"]) is not int or type(raw["decode"]) is not int or
                raw["prompt"]<=0 or not 0<=raw["decode"]<=CAP or raw["prompt"]+raw["decode"]>WINDOW):
            raise ValueError("Usage not measured or out of bounds")
        return dict(raw=raw,seed=seed,request=hash_string(canonical(messages)),index=index,
                    start=begin,arrival=end)

    for width in ARMS[arm]:
        if LIMIT-spent<WINDOW*width:
            raise RuntimeError("Could not reserve the whole wave")
        offset = len(records)
        futures = [pool.submit(ask, offset+i) for i in range(width)]
        wave = []
        for f in as_completed(futures):
            record = f.result()
            check_start = time.perf_counter()-start
            record["result"] = grade(case, parse_answer(record["raw"]))
            record["checked"] = time.perf_counter()-start
            record["checking"] = record["checked"]-check_start
            wave.append(record)
            spent += record["raw"]["prompt"]+record["raw"]["decode"]
            if choice is None and record["result"]=="pass":
                choice = record["index"]
        records.extend(sorted(wave,key=lambda r:r["index"]))
        if choice is not None:
            break
    return dict(loaded=spent, records=records, choice=choice, elapsed=time.perf_counter()-start)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("split",choices=["dev","test"])
    split=parser.parse_args().split
    ident=identity(split)
    if not __debug__:
        raise ValueError("Python checks required")
    with checker() as (cards, grade), closing(ledger(path_for(split),ident)) as db:
        tasks=panel(cards,split)
        expected=[(c["id"], arm) for c in tasks for arm in order(c)]
        seen=db.execute("SELECT task,arm FROM trial WHERE task<>'warm' ORDER BY rowid").fetchall()
        if seen==expected:
            print("All",len(seen),"trials already present")
            return
        if seen or db.execute("SELECT count(*) FROM trial").fetchone()[0]:
            raise ValueError("Partial run retained for inspection. Do not silently mix interrupted timing trials.")
        started=time.monotonic()
        with server("8b",slots=4) as (call,ready),ThreadPoolExecutor(4) as pool:
            ready_now(ready)
            once(db,"warm","0",lambda:call([dict(role="user",content="Return an empty array.")],128,992))
            for i,case in enumerate(tasks):
                for name in order(case):
                    ready_now(ready)
                    if not once(db,case["id"],name,lambda:run(case,name,call,pool,grade)):
                        raise RuntimeError("Conflicting writer")
                print(split,i+1,"of",len(tasks),"in",round(time.monotonic()-started,1),"s",flush=True)


if __name__ == "__main__":
    main()
