"""Mutation checks for the baseline audit, independent of the public download."""
import unittest

from baselines import pairs, sql_check


def sample():
    rows=[]
    for study, label, solo, sampled, score in (
            ("r","x",.4,.5,.5), ("r","y",.4,.5,.45), ("s","x",.4,.3,.35)):
        for c,value in [("A",solo), ("B",sampled)]:
            rows.append(dict(study=study,category=c,key=study+"|test|same|"+label,
                             n=100,p_base=value,p_mas=score,d=score-value))
    return rows


class TestBaseline(unittest.TestCase):
    def test_reversal_and_weights(self):
        rows=sample()
        r=pairs(rows)
        sql_check(rows,r)
        self.assertEqual((r["cells"],r["contrasts"],r["positives"],r["flips"],r["opposite_flips"]),(2,3,2,2,1))
        self.assertAlmostEqual(r["study_weighted"],0)
        self.assertAlmostEqual(r["omitted"]["s"],-.1)

    def test_corrupt_effect(self):
        rows=sample()
        rows[1]["d"]=.002
        with self.assertRaises(AssertionError):
            pairs(rows)

    def test_confounding(self):
        rows=sample()
        rows[1]["n"]=99
        with self.assertRaises(AssertionError):
            pairs(rows)

    def test_hidden_duplicate(self):
        rows=sample()
        with self.assertRaises(ValueError):
            pairs(rows+[rows[0]])
        rows[0].update(p_base=.5,d=0)
        with self.assertRaises(ValueError):
            pairs(rows)

    def test_second_path_detects_tampering(self):
        r=pairs(sample())
        r["flips"]+=1
        with self.assertRaises(AssertionError):
            sql_check(sample(),r)


if __name__=="__main__":
    unittest.main()
