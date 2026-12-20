"""Materialize public challenge inputs outside the tree. Never look in an app data folder."""
from assets import lab, fetch, obtain
from cases import cases, canonical
import json
import csv
import unicodedata

PUBLIC = lab() / "public"
f = PUBLIC / "clinc150.json"
fetch("https://raw.githubusercontent.com/clinc/oos-eval/828f8093932c8fe6ca7936c3d2e52903b1c523de/data/data_full.json", f,
      2495390, "36923c3705a59e08fe9c3883d8bc2dd966ef93e22cb78ac41171782a698d56e0")
obtain("inputs")
c = json.loads(f.read_text("utf8"))
assert len(c["test"]) == 4500 and len(c["oos_test"]) == 1000
data = dict(clinc=c["test"], oos=c["oos_test"], bfcl=[[r["question"], r["family"]] for r in cases("replication")])
# Round two excludes every seen public utterance, punctuation and case aside.
def key(text):
    return "".join(x for x in unicodedata.normalize("NFKC", text.casefold()) if x.isalnum())


seen = {key(text) for group in data.values() for text, _ in group}
bank = PUBLIC / "banking77-test.csv"
fetch("https://raw.githubusercontent.com/PolyAI-LDN/task-specific-datasets/57ec275d8078af65b7731c2a98be812d844a6d6b/banking_data/test.csv",
      bank, 239961, "d12d6e3bc4c3103966ae786dc435913c0c563dfa328f5a3646d0e62cfeeb474d")
with bank.open("r", encoding="utf8", newline="") as fp:
    reader = csv.reader(fp)
    next(reader)
    rows = list(reader)
    assert len(rows) == 3080
for label, collection in (("clinc-extra", c["val"]), ("banking77", rows)):
    data[label] = []
    for text, intent in collection:
        if key(text) and key(text) not in seen:
            seen.add(key(text))
            data[label].append([text,intent])
(PUBLIC / "pace-holdout.json").write_text(canonical(data), "utf8")
