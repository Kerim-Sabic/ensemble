"""Small constructed tests, independent of all development and confirmation responses."""
from copy import deepcopy
import unittest
from unittest.mock import Mock
from cases import canonical, request, LANES, IDS, BUDGET, WINDOW
from policy import Policy, Proposal, decode, conforms, run, SINGLE, OPTIONS
from score import correct
from statistics8 import compare, exact_lower

TOOLS = [dict(name="box.send", parameters=dict(type="dict", required=["n"],
             properties=dict(n=dict(type="integer"), kind=dict(type="string",enum=["x","y"]))))]
CASE = dict(task="invented", family="simple_python", question="Send 3", tools=TOOLS)
GOLD = [{"box.send":{"n":[3],"kind":[""]}}]


def row(answer):
    return {"text":canonical(answer), "finish":"stop", "prompt":110,"decode":30}


def one(value):
    return {"box.send":{"n":value}}


class Protocol(unittest.TestCase):
    def test_input_boundary(self):
        self.assertFalse(conforms(TOOLS,[one(True)]))
        self.assertTrue(conforms(TOOLS,[one(3)]))
        self.assertTrue(conforms(TOOLS,[one(9)]))
        self.assertFalse(conforms(TOOLS,[{"box.send":{"kind":"x"}}]))
        self.assertFalse(conforms(TOOLS,[{"box.send":{"n":2,"kind":"z"}}]))
        for text in ['[{"x":{},"x":{}}]','[{"x":{"n":NaN}}]','[{"x":{"n":1e999}}]',
                     '{}','[]','[{"x":0}]','__import__("os")','[{"y":{},"x":{}}]','text [{"x":{}}]']:
            self.assertIsNone(decode({"text":text,"finish":"stop"}))
        self.assertIsNone(decode({**row([one(3)]), "finish":"length"}))

    def test_exact_checker_and_controls(self):
        case, gold = deepcopy(CASE), deepcopy(GOLD)
        for fam in ("simple_python","multiple","parallel","parallel_multiple"):
            c = dict(case,family=fam)
            self.assertTrue(correct(c,row([one(3)]),gold))
            self.assertFalse(correct(c,row([one(4)]),gold))
            self.assertFalse(correct(c,row([one(3),one(3)]),gold))
        two = [*gold,{"box.send":{"n":[5],"kind":[""]}}]
        self.assertTrue(correct(dict(case,family="parallel"),row([one(5),one(3)]),two))
        self.assertFalse(correct(dict(case,family="parallel"),row([one(3),one(3)]),two))
        self.assertEqual((CASE,GOLD),(case,gold))

    def test_no_future_lane_or_reference(self):
        source = Mock(return_value=Proposal("x",True,300))
        p = Policy("roles",5,"schema")
        self.assertEqual(("initial",["initial"]),run(p,TOOLS,source))
        source.assert_called_once_with("initial")
        for opt in OPTIONS:
            self.assertNotIn("gold",request(CASE,LANES[opt.pool][0])[0][0])
            source = Mock(return_value=Proposal("x",True,3100))
            selected,used = run(opt,TOOLS,source)
            self.assertEqual((selected,used),("initial",["initial"]))
            source.assert_called_once()
        self.assertEqual(len({request(CASE,k)[1] for k in IDS}),10)

    def test_equal_cap_and_stable_tie(self):
        p = Policy("roles",5)
        for cost, n in [(3072,2),(3073,1),(1536,3),(400,5)]:
            source = Mock(side_effect=[Proposal(str(i), True, cost) for i in range(5)])
            selected,used = run(p,TOOLS,source)
            self.assertLessEqual(n*cost,BUDGET)
            self.assertEqual((selected,source.call_count),("initial",n))
            self.assertEqual(used,list(LANES["roles"][:n]))
        with self.assertRaises(ValueError):
            run(SINGLE,TOOLS,lambda _:Proposal("x",True,WINDOW+1))

    def test_minority_can_be_right(self):
        answers = dict(initial=3,coverage=4,contracts=4)
        chosen,_ = run(Policy("roles",3),TOOLS,lambda k:Proposal(str(answers[k]),True,300))
        self.assertFalse(correct(CASE,row([one(answers[chosen])]),GOLD))
        self.assertTrue(correct(CASE,row([one(answers["initial"])]),GOLD))

    def test_uncertainty(self):
        one_set = [dict(id=i, family="a",ok=False,cost=100) for i in range(8)]
        two_set = [dict(r,ok=True,cost=80) for r in one_set]
        a = compare(two_set,one_set)
        self.assertEqual((a["p"],a["wins"],a["losses"]),(2/256,8,0))
        self.assertFalse(compare(two_set,two_set)["no_material_harm"])
        self.assertLess(exact_lower(0,0,80,4),-.05)
        with self.assertRaises(ValueError):
            compare(one_set,list(reversed(two_set)))


if __name__ == "__main__":
    unittest.main()
