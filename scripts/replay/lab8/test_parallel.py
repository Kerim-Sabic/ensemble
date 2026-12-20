"""Exercise scheduling and crash rules using fake outputs, never a model."""
import json
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from parallel import ARMS, LIMIT, panel, locked, ledger, once, order, trial

CASE = dict(task="synthetic", question="Choose the test function",
            tools=[dict(name="example", parameters={"properties": {}, "required": []})])


def reply(good=True):
    return dict(text='[{"example":{}}]' if good else 'oops', finish='stop', prompt=150, decode=20, wall=.001)


class Timing(unittest.TestCase):
    def test_manifest(self):
        self.assertEqual(len(panel()), 128)
        self.assertEqual(set(order("key")),set(ARMS))
        self.assertEqual(json.loads(locked())["budget"], LIMIT)
        self.assertEqual(len({x["task"] for x in panel()}),128)

    def test_decision(self):
        with ThreadPoolExecutor(4) as pool:
            calls = []
            def work(msg, cap, seed):
                calls.append(seed)
                return reply(len(calls) == 3)
            for arm, expect in [("one",1),("solo",2),("adaptive",3),("serial",4)]:
                calls.clear()
                row = trial(CASE, arm, work, pool)
                self.assertEqual(len(calls),expect)
                self.assertEqual(row["spent"],170*expect)
                if expect >= 3:
                    self.assertEqual(row["choice"],row["order"][2])
            row = trial(CASE, "adaptive", lambda *a: reply(False), pool)
            self.assertEqual(len(row["order"]), 5)

    def test_simultaneous(self):
        with ThreadPoolExecutor(4) as pool:
            for n, arm in ((2,"two"),(3,"three"),(4,"four"),(4,"samples")):
                gate = threading.Barrier(n, timeout=3)
                def simultaneous(*args):
                    gate.wait()
                    return reply()
                row = trial(CASE, arm, simultaneous, pool)
                self.assertEqual(row["choice"], "initial")
                self.assertEqual(len(row["workers"]),n)
                self.assertGreaterEqual(row["elapsed"],max(x["returned"] for x in row["workers"].values()))

    def test_crash(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "trial.sqlite"
            db = ledger(p, "test")
            done = []
            self.assertTrue(once(db,"a","one",lambda:done.append(1)))
            self.assertFalse(once(db,"a","one",lambda:done.append(2)))
            with self.assertRaises(ZeroDivisionError):
                once(db,"b","one",lambda:1/0)
            with self.assertRaises(RuntimeError):
                once(db,"b","one",lambda:done.append(3))
            db.close()
            self.assertEqual(done,[1])
            with sqlite3.connect(p) as other:
                rows = other.execute("SELECT task FROM trial WHERE payload IS NULL").fetchall()
                self.assertEqual(rows,[("b",)])
            other.close()


if __name__ == "__main__":
    unittest.main()
