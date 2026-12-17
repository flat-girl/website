"""Exercise the standalone Drop 2 grouping command with simulated Shopify responses."""
import unittest
from copy import deepcopy
from unittest.mock import Mock

from test_stocking_mail import connection, isolate_stickers, mail, order
import group_drop_2_stickers as bulk


class GroupDropTwoTests(unittest.TestCase):
    def setUp(self):
        self.order = order()
        self.order.update(tags=['drop_2'], displayFinancialStatus='PARTIALLY_PAID')
        self.fo = self.order['fulfillmentOrders']['nodes'][0]
        self.fo.update(supportedActions=[{'action': 'SPLIT'}, {'action': 'MERGE'}])
        self.fo['destination']['countryCode'] = 'CA'
        self.listed = {'orders': connection(self.order)}
        self.detail = {'order': self.order}

    def test_preview_apply_and_apply_again(self):
        after = {'order': isolate_stickers(deepcopy(self.order))}
        call = Mock(side_effect=[self.listed, self.detail, self.listed, self.detail,
                                 {'fulfillmentOrderSplit': {'userErrors': []}}, after, self.listed, after])
        bulk.run(call, apply=False)
        bulk.run(call, apply=True)
        bulk.run(call, apply=True)
        self.assertEqual([c.args[0] for c in call.call_args_list],
                         [bulk.ORDERS, mail.DETAIL, bulk.ORDERS, mail.DETAIL,
                          mail.SPLIT, mail.DETAIL, bulk.ORDERS, mail.DETAIL])
        self.assertEqual(call.call_args_list[4].args[1], {'splits': [
            {'fulfillmentOrderId': 'fo', 'fulfillmentOrderLineItems': [{'id': 'fo-pack', 'quantity': 2}]}]})

    def test_tag_rechecked_after_pagination(self):
        other = dict(self.order, tags=['drop_1'])
        first = connection(other)
        first['pageInfo'] = {'hasNextPage': True, 'endCursor': 'more'}
        call = Mock(side_effect=[{'orders': first}, self.listed, {'order': other}])
        bulk.run(call, apply=True)
        self.assertEqual([c.args for c in call.call_args_list],
                         [(bulk.ORDERS, {'after': None}), (bulk.ORDERS, {'after': 'more'}),
                          (mail.DETAIL, {'id': self.order['id']})])

    def test_multiple_groups_merge_only_stickers(self):
        after = isolate_stickers(deepcopy(self.order))
        self.fo['lineItems']['nodes'][0]['remainingQuantity'] = 1
        second = deepcopy(self.fo)
        second['id'] = 'fo2'
        second['lineItems']['nodes'] = [dict(second['lineItems']['nodes'][0], id='fo2-pack')]
        self.order['fulfillmentOrders']['nodes'].append(second)
        call = Mock(side_effect=[self.detail, {'fulfillmentOrderMerge': {'userErrors': []}}, {'order': after}])
        self.assertEqual(bulk.process(call, self.order['id'], apply=True), 'grouped')
        self.assertEqual(call.call_args_list[1].args, (mail.MERGE, {'inputs': [{'mergeIntents': [
            {'fulfillmentOrderId': 'fo', 'fulfillmentOrderLineItems': [{'id': 'fo-pack', 'quantity': 1}]},
            {'fulfillmentOrderId': 'fo2', 'fulfillmentOrderLineItems': [{'id': 'fo2-pack', 'quantity': 1}]}
        ]}]}))

    def test_blankets_only_no_action(self):
        self.order['lineItems']['nodes'][0]['unfulfilledQuantity'] = 0
        call = Mock(return_value=self.detail)
        self.assertEqual(bulk.process(call, self.order['id'], apply=True), 'no outstanding stickers')
        self.assertEqual(call.call_count, 1)

    def test_held_mixed_group_needs_review_and_separate_held_group_is_skipped(self):
        self.fo['status'] = 'ON_HOLD'
        call = Mock(return_value=self.detail)
        with self.assertRaises(mail.Review):
            bulk.process(call, self.order['id'], apply=True)
        isolate_stickers(self.order)
        self.assertEqual(bulk.process(call, self.order['id'], apply=True), 'already separate')
        self.assertEqual([c.args[0] for c in call.call_args_list], [mail.DETAIL, mail.DETAIL])
