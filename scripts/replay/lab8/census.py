"""Second, read-only count of the surviving assignment and provider records.

The output keys are constants. All identifiers and text stay in memory on this
machine. Read no task commands. The cutoff, split and small cell suppression
follow the pre-registration. Keep this reader independent of local-audit.ts.
"""
import collections
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re


def count(folder):
    boundary = int(dt.datetime(2026,12,20,tzinfo=dt.timezone.utc).timestamp()*1000)
    sums = [collections.Counter(),collections.Counter()]
    index = json.loads((folder/"chats.json").read_bytes())
    if not isinstance(index,list) or (folder/"chats").is_symlink():
        raise ValueError()
    for chat in index:
        key = chat["id"]
        if (chat.get("createdAt",0) >= boundary or not re.fullmatch("[A-Za-z0-9_-]+",key)):
            continue
        h = hashlib.sha256(("ensemble-v8/history/1|"+key).encode()).digest()
        d = folder/"chats"/key
        if not d.is_dir() or d.is_symlink() or (hasattr(d,"is_junction") and d.is_junction()):
            continue
        c = sums[h[0]//128]
        c["chats"] += 1
        for f in d.glob("trace*.jsonl"):
            if f.is_symlink() or not re.fullmatch(r"trace(\.\d+)?\.jsonl",f.name):
                continue
            with f.open("rb") as source:
                for b in source:
                    if not (b'"turn-start"' in b or b'"tool"' in b):
                        continue
                    try:
                        r = json.loads(b)
                    except (ValueError,TypeError):
                        continue
                    if r.get("ts",boundary) >= boundary:
                        continue
                    if r.get("t") == "turn-start":
                        c["turns"] += 1
                        c["gemini"] += int(r.get("provider")=="gemini")
                        c["taskStarts"] += int(r.get("kind")=="task")
                    elif r.get("t") == "tool" and r.get("run") and r.get("command"):
                        c["checks"] += 1
                        c["reportedPass"] += bool(r["run"].get("passed"))
        f = d/"tasks.json"
        if f.is_symlink() or not f.is_file():
            continue
        raw = json.loads(f.read_bytes())
        rows = raw if isinstance(raw,list) else raw.get("tasks",[])
        past = [x for x in rows if 0 < x.get("createdAt",boundary) < boundary]
        c["assigned"] += len(past)
        c["done"] += sum(x.get("status")=="done" and
                         (x.get("startedAt") or x["createdAt"]) <= (x.get("finishedAt") or 0) < boundary for x in past)
        periods = [(x["startedAt"],x["finishedAt"],x["to"]) for x in past
                   if x.get("to") and 0 < (x.get("startedAt") or 0) < (x.get("finishedAt") or 0) < boundary]
        c["timed"] += len(periods)
        # Brute-force overlap, independent of the sweep in the other reader.
        c["overlap"] += sum(any(a!=b and max(s,u)<min(t,v) for u,v,b in periods) for s,t,a in periods)
    if min(s["chats"] for s in sums) < 10:
        raise ValueError()
    return [{k:n if n>=10 else "<10" for k,n in c.items()} for c in sums]


if __name__ == "__main__":
    try:
        print(json.dumps(count(Path(os.environ["ENS_AUDIT_ROOT"]))))
    except Exception:
        raise SystemExit("Failed to count safely. No records exported.") from None
