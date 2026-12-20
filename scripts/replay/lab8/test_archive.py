"""Historical checker challenge tests, using invented candidate data only."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import unittest
import threading
from archive import ARMS, checker, panel, parse_answer, run, prompt, WINDOW
from archive_score import check, paired, totals, wallet

CASE = dict(id="synthetic", question="Test the synthetic counter.", group="fiction")


def answer(payload='{"input":"abc","expected":5}'):
    return dict(text=payload, finish="stop", prompt=342, decode=40, wall=.01, think=False,
                prefill_ms=2,decode_ms=8)


class Archive(unittest.TestCase):
    def test_membership(self):
        with checker() as (cards,grade):
            dev, test = panel(cards,"dev"), panel(cards,"test")
            self.assertEqual([len(dev),len(test)],[8,23])
            self.assertFalse({c["group"] for c in test}&{c["group"] for c in dev})
            self.assertEqual(len({c["id"] for c in cards}),31)
            for c in cards:
                self.assertEqual(grade(c,None),"shape")
                self.assertEqual(grade(c,{"input":"\x00","expected":0}),"shape")
                self.assertEqual(grade(c,{"input":"?"*129,"expected":"test"}),"shape")
                self.assertEqual(grade(c,{"input":"?","expected":{} }),"shape")
                self.assertEqual(grade(c,{"input":"test","expected":"?","extra":0}),"shape")
                self.assertIn(grade(c,{"input":"../tmp","expected":0}),{"domain","prediction"})
                msg,seed = prompt(c,"adaptive",0,[])
                self.assertEqual(msg[1]["content"],c["question"])
                self.assertNotIn("sample",c)
                self.assertGreaterEqual(seed,0)

    def test_candidate_shape(self):
        self.assertEqual(parse_answer(answer()),{"input":"abc","expected":5})
        self.assertIsNone(parse_answer(dict(answer(),finish="length")))
        for raw in ['0','{}','{"input":"x","input":"y","expected":5}',
                    '{"input":"x","expected":NaN}','{"input":"x","expected":"\\ud800"}',
                    '{"input":1,"expected":"x"}','{"input":"x","expected":null}','[]']:
            self.assertIsNone(parse_answer(answer(raw)))

    def test_stop(self):
        with ThreadPoolExecutor(4) as pool:
            for a in ARMS:
                result=run(CASE,a,lambda *args:answer(),pool,lambda *_:"pass")
                self.assertEqual(len(result["records"]),ARMS[a][0])
                self.assertEqual(result["loaded"],382*ARMS[a][0])
                self.assertEqual(min(x["checked"] for x in result["records"]),result["records"][result["choice"]]["checked"])
                if a=="repair":
                    result=run(CASE,a,lambda *args:answer(),pool,lambda *_:"prediction")
                    self.assertEqual(len(result["records"]),4)
                    self.assertIsNone(result["choice"])
            grade=iter(["unchanged","pass","contract","pass"])
            t=run(CASE,"adaptive",lambda *args:answer(),pool,lambda *_:next(grade))
            self.assertEqual(len(t["records"]),3)
            self.assertEqual(t["records"][t["choice"]]["result"],"pass")
            with self.assertRaises(ValueError):
                run(CASE,"pair",lambda *a:dict(answer(),prompt=WINDOW),pool,lambda *_:"pass")

    def test_blind(self):
        prev=[dict(result="prediction",raw=answer())]
        p,seed=prompt(CASE,"repair",1,prev)
        self.assertIn("abc",p[2]["content"])
        self.assertIn("wrong",p[3]["content"])
        for a in set(ARMS)-{"repair"}:
            q,s=prompt(CASE,a,1,prev)
            self.assertEqual(s,seed)
            self.assertEqual(len(q),2)
        self.assertEqual(prompt(CASE,"copies",1,[]),prompt(CASE,"repeat",1,[]))
        self.assertEqual(prompt(CASE,"roles",1,[]),prompt(CASE,"focused",1,[]))

    def test_recount(self):
        with ThreadPoolExecutor(4) as pool:
            def no(*_):
                return "prediction"
            out=run(CASE,"adaptive",lambda *_:dict(answer(),wall=.000001),pool,no)
            item=check(CASE,"adaptive",out,no)
            self.assertEqual(item["redundant"],3)
            self.assertEqual(item["cost"],1528)
            self.assertEqual(totals([item])["ok"],0)
            # 5120 admits one worker. The remaining 4738 cannot reserve a pair.
            self.assertEqual(wallet([item],5120),
                dict(ok=0,served=1,unserved=0,cost=382,attempts=1,left=4738))
            for key,value in (("choice",0),("loaded",1),("elapsed",0)):
                with self.assertRaises(ValueError):
                    check(CASE,"adaptive",dict(out,**{key:value}),no)
            for key,value in (("index",1),("result","pass"),("request","bad"),("seed",0)):
                wrong=deepcopy(out)
                wrong["records"][0][key]=value
                with self.assertRaises(ValueError):
                    check(CASE,"adaptive",wrong,no)
            other=dict(item,group="other",id="second")
            stats=paired([item,other],[item,dict(other,ok=1)])
            self.assertEqual(stats["losses"],1)
            self.assertEqual(stats["group_ties"],1)
            self.assertEqual(stats["delta"]["drop_one"],[-1.,0.])

    def test_concurrent(self):
        with ThreadPoolExecutor(4) as pool:
            for arm in ("roles","copies","pair"):
                gate=threading.Barrier(ARMS[arm][0],timeout=3)
                def ask(*args):
                    gate.wait()
                    return answer()
                row=run(CASE,arm,ask,pool,lambda *_:"pass")
                self.assertEqual(row["loaded"],ARMS[arm][0]*382)


if __name__ == "__main__":
    unittest.main()
