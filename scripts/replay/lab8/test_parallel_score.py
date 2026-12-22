"""Adversarial tests of the timing analysis. Only synthetic proposals."""
from copy import deepcopy
from contextlib import closing
import sqlite3
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
import os

from assets import FAMILIES
from cases import WINDOW, LANES, canonical, request
from parallel import ARMS, LIMIT, order, ledger, once
from parallel_score import Observation, read_rows, report, wallet
from test_parallel import CASE, reply


def answer(good, wall=.25):
    return dict(reply(good), wall=wall, think=False, prefill_ms=1, decode_ms=100)


def sample(task, arm, passes=(True,), seconds=1.):
    policy = ARMS[arm]
    workers = {}
    lanes = LANES[policy.pool][:len(passes)]
    for i, key in enumerate(lanes):
        workers[key] = dict(answer(passes[i]), returned=.35+.5*i, seed=request(task, key)[1])
    row = dict(workers=workers, order=list(lanes), choice=lanes[next((i for i,v in enumerate(passes) if v), 0)],
               elapsed=max(seconds, .5*len(lanes)), spent=len(lanes)*170)
    return Observation(task, arm, row, {}, dict(zip(lanes, passes)))


class TrialScore(unittest.TestCase):
    def setUp(self):
        self.task = dict(CASE, family="multiple")

    def test_clock_options(self):
        trial = sample(self.task,"one")
        raw = trial.raw["workers"]["initial"]
        raw["wall"] = .365
        with patch.dict(os.environ, {"ENS_LAB_TICKCOUNT64":"0"}):
            with self.assertRaisesRegex(ValueError, "Inconsistent call"):
                trial.validate()
        with patch.dict(os.environ, {"ENS_LAB_TICKCOUNT64":"1"}):
            trial.validate()
            for wall in (.35001, .367, 1.):
                raw["wall"]=wall
                with self.assertRaises(ValueError):
                    trial.validate()
            raw["wall"]=.350
            trial.raw["elapsed"]=.349999
            with self.assertRaises(ValueError):
                trial.validate()

    def test_malformed(self):
        base = sample(self.task, "serial", [False, True, True, True]).validate()
        for key, value in (("spent", 300), ("choice", "initial"), ("order", ["initial"]),
                           ("elapsed", .47), ("elapsed", float("nan")), ("workers", [])):
            trial = deepcopy(base)
            trial.raw[key] = value
            with self.assertRaises(ValueError):
                trial.validate()
        for key, value in (("seed", 2), ("prompt", -1), ("decode", 300_000),
                           ("returned", .5), ("wall", 20), ("think", "no"), ("extra", True)):
            trial = deepcopy(base)
            trial.raw["workers"]["sample1"][key] = value
            with self.assertRaises(ValueError):
                trial.validate()
        with self.assertRaises(ValueError):
            sample(self.task,"solo",[True,True]).validate()
        with self.assertRaises(ValueError):
            sample(self.task,"three",[True,True]).validate()

    def test_restarted_ledger(self):
        with tempfile.TemporaryDirectory() as tmp:
            with closing(ledger(Path(tmp)/"sample","trial")) as db:
                once(db,"warm","0",lambda:answer(False))
                for i, k in enumerate(order(self.task["task"])):
                    if i in [2,7]:
                        once(db,"warm","1" if i==2 else "2",lambda:answer(False))
                    once(db,self.task["task"],k,lambda: {"fake":"payload"})
                rows,warm=read_rows(db,[self.task],"trial",[2,7])
                self.assertEqual(len(rows),8)
                self.assertEqual(warm["seconds"],.75)
                self.assertEqual([w["after"] for w in warm["runs"]],[0,2,7])
                for starts in [[],[2],[1,7],[7,2],[2,2],[0,7],[2,8]]:
                    with self.assertRaises(ValueError):
                        read_rows(db,[self.task],"trial",starts)
                db.execute("UPDATE trial SET payload=NULL WHERE task='warm' AND arm='1'")
                with self.assertRaises(ValueError):
                    read_rows(db,[self.task],"trial",[2,7])

    def test_incomplete_ledger(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"observed"
            db = ledger(path,"trial1")
            try:
                once(db,"warm","0",lambda:answer(False))
                for k in order(self.task["task"]):
                    once(db,self.task["task"],k,lambda: {"fake":"payload"})
                self.assertEqual(len(read_rows(db,[self.task],"trial1")[0]),8)
                with self.assertRaises(ValueError):
                    read_rows(db,[self.task],"trial2")
                db.execute("UPDATE trial SET payload=NULL WHERE arm='serial'")
                with self.assertRaises(ValueError):
                    read_rows(db,[self.task],"trial1")
                db.execute("UPDATE trial SET payload='{\"a\":1,\"a\":2}' WHERE arm='serial'")
                with self.assertRaises(ValueError):
                    read_rows(db,[self.task],"trial1")
                db.execute("DELETE FROM trial WHERE arm='serial'")
                with self.assertRaises(ValueError):
                    read_rows(db,[self.task],"trial1")
            finally:
                db.close()

    def test_wallet(self):
        serial = sample(self.task, "serial", [False, True, True, True]).validate()
        parallel = sample(self.task, "four", [False, True, True, True]).validate()
        self.assertEqual(serial.prefix(WINDOW-1),None)
        self.assertEqual(parallel.prefix(LIMIT-1),None)
        self.assertEqual(parallel.prefix(LIMIT),dict(attempts=4,cost=680,partial=0,ok=1))
        self.assertEqual(serial.prefix(WINDOW),dict(attempts=1,cost=170,partial=1,ok=0))
        self.assertEqual(serial.prefix(WINDOW+170),dict(attempts=2,cost=340,partial=1,ok=1))
        self.assertEqual(wallet([serial]*5,1280),
            dict(ok=2,partial=0,attempts=8,cost=1360,served=2,available=6400,left=5040,unserved=3))

    def test_results(self):
        data = {k:[] for k in ARMS}
        for f in FAMILIES:
            for arm,p in ARMS.items():
                flags = {"one":[True],"solo":[False,True],"adaptive":[False]*5}.get(arm,[True]*p.size)
                sample_case = dict(self.task, family=f, task=f+"_0")
                data[arm].append(sample(sample_case,arm,flags,121. if arm=="two" else 2.7).validate())
        out = report(data)
        self.assertEqual(out["arms"]["two"]["ok"],0)
        self.assertEqual(out["arms"]["two"]["timeout"],4)
        self.assertEqual(out["arms"]["samples"]["repeats"],12)
        self.assertEqual(out["arms"]["samples"]["repeat_tokens"],2040)
        self.assertEqual(out["arms"]["adaptive"]["no_hit"],4)
        self.assertEqual(out["comparisons"]["adaptive-vs-solo"]["losses"],4)
        self.assertAlmostEqual(out["comparisons"]["adaptive-vs-solo"]["penalty_saved"]["seconds"],-117.3)
        self.assertEqual(out["agreement"]["exact"],16)
        self.assertNotIn("example",canonical(out))
        self.assertNotIn("example",canonical(data["one"][0].certificate()))
        data["serial"][0].labels["initial"] = False
        self.assertEqual(data["serial"][0].metrics()["missed"],1)
        self.assertEqual(data["serial"][0].metrics()["discarded"],3)


if __name__ == "__main__":
    unittest.main()
