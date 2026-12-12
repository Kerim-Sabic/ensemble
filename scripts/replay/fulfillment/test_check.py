"""Offline regression tests. No clients or signed-in accounts."""
import tempfile
import unittest
from pathlib import Path

from check import score


class CheckTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        # The empty seed still has four stores. Row equality alone cannot tell
        # whether an empty downstream view actually uses its producer.
        self.put("payments", "SELECT id order_id, 0 paid, subtotal due, 0 settled FROM orders")
        self.put("revenue", """SELECT today day, s.id store_id, 0 open_orders, 0 buyers,
                 0 billed, 0 collected, 0 overdue FROM stores s CROSS JOIN config
                 LEFT JOIN payments p ON p.order_id = s.id""")
        self.put("inventory", """SELECT order_id store_id, 0 sku_id, 0 on_hand,
                 0 reserved, 0 free_units, 0 shortage FROM payments""")
        self.put("dispatch", """WITH candidates AS (SELECT * FROM inventory)
                 SELECT 0 day, store_id, sku_id, on_hand, reserved, shortage,
                 1 priority FROM candidates""")

    def put(self, view, text):
        (self.folder / (view + ".sql")).write_text(text, encoding="utf8")

    def test_view_behind_cte(self):
        self.assertEqual(score(self.folder, [0])["passed"], 5)

    def test_named_but_unused_dependency(self):
        self.put("dispatch", """WITH inventory AS (SELECT * FROM orders)
                 SELECT 0 day, id store_id, 0 sku_id, 0 on_hand, 0 reserved,
                 0 shortage, 1 priority FROM inventory""")
        result = score(self.folder, [0])
        self.assertEqual(result["passed"], 4)
        self.assertIn("must read inventory", result["first_error"]["dispatch"])

    def test_extra_statement(self):
        self.put("dispatch", "SELECT 1; SELECT 2")
        with self.assertRaisesRegex(ValueError, "one plain query"):
            score(self.folder, [0])


if __name__ == "__main__":
    unittest.main()
