"""Options available at decision time. No access to scores, case IDs or future draws."""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
import json
import math
import re

from cases import canonical, LANES, WINDOW, BUDGET


def distinct(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate key in a proposed call")
    return obj


def decode(row):
    if row["finish"] != "stop" or not isinstance(row["text"], str):
        return None
    text = row["text"].strip()
    code = re.fullmatch(r"\x60{3}(?:json)?\s*(.*?)\s*\x60{3}", text, flags=re.S | re.I)
    try:
        out = json.loads(code[1] if code else text, object_pairs_hook=distinct)
        if not isinstance(out, list) or not out or any(
                not isinstance(c, dict) or len(c) != 1 or
                not isinstance(next(iter(c.values())), dict) for c in out):
            return None
        canonical(out).encode("utf8")  # reject non-finite numbers and unpaired surrogates
        return out
    except (ValueError, RecursionError, OverflowError):
        return None


def fits(value, prop):
    kind = prop.get("type")
    if "enum" in prop and value not in prop["enum"]:
        return False
    if kind in ("float", "number"):
        return type(value) in (float, int)
    if kind == "integer":
        return type(value) is int
    if kind == "string":
        return type(value) is str
    if kind == "boolean":
        return type(value) is bool
    if kind in ("array", "tuple"):
        return isinstance(value, list) and all(fits(x, prop.get("items", {})) for x in value)
    if kind in ("object", "dict"):
        return isinstance(value, dict)
    return True  # Unspecified intent cannot be inferred from the schema.


def conforms(tools, calls):
    if not calls:
        return False
    descriptions = {t["name"]: t["parameters"] for t in tools}
    for call in calls:
        key, args = next(iter(call.items()))
        if key not in descriptions:
            return False
        spec = descriptions[key]
        allowed = spec.get("properties", {})
        if not set(spec.get("required", ())) <= args.keys() <= allowed.keys():
            return False
        if not all(fits(x, allowed[k]) for k, x in args.items()):
            return False
    return True


@dataclass(frozen=True)
class Proposal:
    key: str
    schema: bool
    cost: int


def proposal(tools, row):
    calls = decode(row)
    # Independent, unordered operations, with duplicates still counted.
    key = canonical(sorted(map(canonical, calls))) if calls else ""
    return Proposal(key, conforms(tools, calls), row["prompt"] + row["decode"])


@dataclass(frozen=True)
class Policy:
    pool: str
    size: int
    stop: str = "fixed"
    chooser: str = "agreement"

    @property
    def name(self):
        return "-".join((self.pool, str(self.size), self.stop, self.chooser))


SINGLE = Policy("samples", 1)
REWRITE = Policy("repair", 2, chooser="latest")
PRESERVE = Policy("repair", 2, chooser="valid-last")
REPAIR_INVALID = Policy("repair", 2, "schema")
SMALL = Policy("roles", 3)
OPTIONS = [SINGLE, REWRITE, PRESERVE, REPAIR_INVALID] + [
    Policy(pool, n, stop) for pool in ("roles", "samples")
    for n in range(2, 6) for stop in ("fixed", "schema", "pair", "uncertain")]
SOLOS = [p for p in OPTIONS if p.pool != "roles"]
ADAPTIVE = [p for p in OPTIONS if p.pool == "roles" and p.stop != "fixed"]


def select(policy, seen):
    """First valid proposal owns a tie. Never select empty text over a parsed proposal."""
    if policy.chooser == "latest":
        return len(seen)-1
    if policy.chooser == "valid-last":
        return max(range(len(seen)), key=lambda i: (seen[i].schema, bool(seen[i].key), i))
    counts = Counter(p.key for p in seen)
    return max(range(len(seen)), key=lambda i: (seen[i].schema, bool(seen[i].key), counts[seen[i].key]))


def enough(policy, seen, tools):
    if not seen:
        return False
    if policy.stop == "schema":
        return any(p.schema for p in seen)
    if policy.stop in ("pair", "uncertain"):
        if policy.stop == "uncertain" and len(tools) == 1 and seen[0].schema:
            return True
        return any(k >= 2 for k in Counter(p.key for p in seen if p.schema).values())
    return False


def run(policy, tools, get, budget=BUDGET):
    """Sequential accounting. Call get only for a fully reserved attempt."""
    seen, used = [], []
    remaining = budget
    for lane in LANES[policy.pool][:policy.size]:
        if remaining < WINDOW or enough(policy, seen, tools):
            break
        candidate = get(lane)
        if type(candidate.cost) is not int or not 0 < candidate.cost <= WINDOW:
            raise ValueError("Out-of-contract token count")
        remaining -= candidate.cost
        seen.append(candidate)
        used.append(lane)
    if not seen:
        raise ValueError("Cannot fit any attempt")
    return used[select(policy, seen)], used
