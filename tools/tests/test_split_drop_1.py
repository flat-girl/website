"""Regression tests for one-blanket fulfillment orders and the #1409 pilot."""
import io
import sys
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'shopify' / 'scripts'))
import split_drop_1 as split


def page(items, cursor=None):
    return dict(nodes=items, pageInfo=dict(hasNextPage=bool(cursor), endCursor=cursor))


def group(group_id, lines, status='OPEN', can_split=True):
    return dict(id=group_id, status=status, supportedActions=[{'action': 'SPLIT'}] if can_split else [],
                lineItems=page([dict(id=f'{group_id}-{key}', remainingQuantity=count, lineItem={'id': key})
                                for key, count in lines]))


def order(lines, groups):
    return dict(tags=['drop_1'], cancelledAt=None, fulfillmentOrders=page(groups),
                lineItems=page([dict(id=key, unfulfilledQuantity=count) for key, count in lines]))


class BlanketSplitTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.receipt = Path(tmp.name) / 'receipt.json'
        self.summary = dict(id='order', number=1409, name='#1409', tags=['drop_1'],
                            displayFulfillmentStatus='UNFULFILLED', cancelledAt=None)
        self.states = []
        self.mutations = []

    def call(self, query, variables=None):
        if query == split.SCOPES:
            return {'currentAppInstallation': {'accessScopes': [{'handle': 'read_all_orders'}]}}
        if query == split.ORDERS:
            return {'orders': page([self.summary])}
        if query == split.DETAIL:
            return {'order': self.states[0]}
        self.assertEqual(query, split.SPLIT)
        self.mutations.extend(variables['splits'])
        self.states.pop(0)
        return {'fulfillmentOrderSplit': {'fulfillmentOrderSplits': [{'remainingFulfillmentOrder': {'id': 'new'}}],
                                          'userErrors': []}}

    def run_script(self, apply=False, bulk=False):
        with redirect_stdout(io.StringIO()):
            split.run(self.call, bulk, apply, self.receipt)

    def test_three_units_refresh_ids_and_rerun(self):
        lines = [('red', 2), ('blue', 1)]
        self.states = [
            order(lines, [group('orig', lines)]),
            order(lines, [group('one', [('red', 1)]), group('replacement', [('blue', 1), ('red', 1)])]),
            order(lines, [group('one', [('red', 1)]), group('two', [('blue', 1)]), group('three', [('red', 1)])]),
        ]
        self.run_script()
        self.assertFalse(self.receipt.exists())
        with self.assertRaisesRegex(RuntimeError, 'pilot'):
            self.run_script(bulk=True, apply=True)
        self.assertEqual(self.mutations, [])
        self.run_script(apply=True)
        self.run_script(bulk=True, apply=True)
        self.assertTrue(self.receipt.exists())
        self.assertEqual(self.mutations, [
            {'fulfillmentOrderId': 'orig', 'fulfillmentOrderLineItems': [{'id': 'orig-red', 'quantity': 1}]},
            {'fulfillmentOrderId': 'replacement',
             'fulfillmentOrderLineItems': [{'id': 'replacement-blue', 'quantity': 1}]},
        ])

    def test_one_line_quantity_three_and_partial_fulfillment(self):
        lines = [('blanket', 3)]
        closed = group('shipped', [('blanket', 0)], status='CLOSED')
        self.states = [order(lines, [closed] + [group(f'g{i}', [('blanket', n)]) for i, n in enumerate(sizes)])
                       for sizes in ([3], [1, 2], [1, 1, 1])]
        self.run_script(apply=True)
        self.assertEqual(len(self.mutations), 2)

    def test_bulk_preview_filters_by_ordered_units_and_counts_remaining_splits(self):
        candidate = dict(self.summary, id='already-split')
        lines = [('blanket', 2)]
        call = Mock(side_effect=[
            {'currentAppInstallation': {'accessScopes': []}},
            {'orders': page([self.summary, candidate])},
            {'order': order(lines, [group('pair', lines)])},
            {'order': order(lines, [group('one', [('blanket', 1)]), group('two', [('blanket', 1)])])},
        ])
        with redirect_stdout(io.StringIO()) as output:
            split.run(call, True, False)
        call.assert_any_call(split.ORDERS, {'after': None, 'search': 'tag:drop_1 subtotal_line_items_quantity:>=2'})
        self.assertIn('Orders needing splits: 1.', output.getvalue())

    def test_pilot_checks_tag_count_access_and_supported_action(self):
        self.states = [order([('a', 2)], [group('blocked', [('a', 2)], can_split=False)])]
        with self.assertRaisesRegex(RuntimeError, 'need review'):
            self.run_script(apply=True)
        self.states = [order([('a', 2)], [group('partial', [('a', 1)])])]
        with self.assertRaisesRegex(RuntimeError, 'need review'):
            self.run_script(apply=True)
        self.states = [order([('a', 1)], [group('one', [('a', 1)])])]
        with self.assertRaisesRegex(RuntimeError, 'need review'):
            self.run_script(apply=True)
        self.summary['tags'] = ['drop_2']
        with self.assertRaisesRegex(RuntimeError, 'exactly one'):
            self.run_script(apply=True)
        self.assertEqual(self.mutations, [])
        self.assertFalse(self.receipt.exists())

    def test_missing_progress_stops_after_one_mutation(self):
        lines = [('a', 3)]
        before = order(lines, [group('original', lines)])
        self.states = [before, before]
        with self.assertRaisesRegex(RuntimeError, 'Unexpected quantities or group count'):
            self.run_script(apply=True)
        self.assertFalse(self.receipt.exists())
        self.assertEqual(len(self.mutations), 1)

    def test_target_1398_requires_four_units_and_preserves_pilot_receipt(self):
        self.summary.update(number=1398, name='#1398')
        self.receipt.write_text('existing pilot receipt')
        lines = [('blanket', 4)]
        self.states = [order(lines, [group(str(i), [('blanket', n)]) for i, n in enumerate(sizes)])
                       for sizes in ([4], [3, 1], [2, 1, 1], [1, 1, 1, 1])]
        call = Mock(side_effect=self.call)
        with redirect_stdout(io.StringIO()):
            with self.assertRaisesRegex(RuntimeError, 'need review'):
                split.run(call, False, True, self.receipt, order_number=1398, expected_units=5)
            self.assertEqual(self.mutations, [])
            split.run(call, False, True, self.receipt, order_number=1398, expected_units=4)
            split.run(call, False, True, self.receipt, order_number=1398, expected_units=4)
        call.assert_any_call(split.ORDERS, {'after': None, 'search': 'name:1398'})
        self.assertEqual(len(self.mutations), 3)
        self.assertEqual(self.receipt.read_text(), 'existing pilot receipt')

    def test_nested_pagination(self):
        first = group('first', [('a', 1)])
        first['lineItems']['pageInfo'] = dict(hasNextPage=True, endCursor='lines')
        initial = order([('a', 1)], [first])
        initial['lineItems']['pageInfo'] = dict(hasNextPage=True, endCursor='orderlines')
        initial['fulfillmentOrders']['pageInfo'] = dict(hasNextPage=True, endCursor='groups')
        more = group('second', [('b', 1)])
        call = Mock(side_effect=[
            {'order': initial}, {'order': {'lineItems': page([dict(id='b', unfulfilledQuantity=2)])}},
            {'fulfillmentOrder': {'lineItems': more['lineItems']}},
            {'order': {'fulfillmentOrders': page([more])}},
        ])
        plan = split.inspect_order(call, 'order')
        self.assertEqual((plan.units, plan.groups, plan.splits), (3, 2, 1))


if __name__ == '__main__':
    unittest.main()
