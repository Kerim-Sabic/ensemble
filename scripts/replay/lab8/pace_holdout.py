"""Materialize public challenge inputs outside the tree. Never look in an app data folder."""
from assets import lab, fetch, obtain
from cases import cases, canonical
import json

PUBLIC = lab() / "public"
f = PUBLIC / "clinc150.json"
fetch("https://raw.githubusercontent.com/clinc/oos-eval/828f8093932c8fe6ca7936c3d2e52903b1c523de/data/data_full.json", f,
      2495390, "36923c3705a59e08fe9c3883d8bc2dd966ef93e22cb78ac41171782a698d56e0")
obtain("inputs")
c = json.loads(f.read_text("utf8"))
assert len(c["test"]) == 4500 and len(c["oos_test"]) == 1000
data = dict(clinc=c["test"], oos=c["oos_test"], bfcl=[[r["question"], r["family"]] for r in cases("replication")])
(PUBLIC / "pace-holdout.json").write_text(canonical(data), "utf8")
