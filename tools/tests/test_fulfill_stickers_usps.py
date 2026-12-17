"""Exercise the direct Drop 2 USPS command against simulated Shopify orders."""
import sys
import unittest
from copy import deepcopy
from unittest.mock import Mock, patch

from test_stocking_mail import connection, mail, order
import fulfill_stickers_usps as usps


class FulfillDropTwoTests(unittest.TestCase):
    def setUp(self):
        self.order = order()
        self.order.update(tags=['drop_2'], canNotifyCustomer=False)
        self.group = self.order['fulfillmentOrders']['nodes'][0]
        self.group['supportedActions'] = [{'action': 'CREATE_FULFILLMENT'}]
        self.page = {'orders': connection(self.order)}
        self.detail = {'order': self.order}
        self.created = {'fulfillmentCreate': {'userErrors': [], 'fulfillment': {
            'id': 'fulfilled', 'totalQuantity': 2, 'trackingInfo': [{'company': 'USPS', 'number': None}]}}}

    def cli(self, call, *args):
        with (patch.object(sys, 'argv', ['fulfill_stickers_usps.py', *args]),
              patch.object(usps, 'shopify_call', return_value=call),
              patch('builtins.input', side_effect=AssertionError('Unexpected confirmation prompt'))):
            usps.main()

    def test_preview_apply_and_replay_targets_only_stickers(self):
        done = deepcopy(self.order)
        done['lineItems']['nodes'][0]['unfulfilledQuantity'] = 0
        done['fulfillmentOrders']['nodes'][0]['lineItems']['nodes'][0]['remainingQuantity'] = 0
        call = Mock(side_effect=[self.page, self.detail, self.page, self.detail, self.created,
                                 self.page, {'order': done}])
        self.cli(call)
        self.cli(call, '--apply')
        self.cli(call, '--apply')
        self.assertEqual([c.args[0] for c in call.call_args_list],
                         [usps.ORDERS, mail.DETAIL, usps.ORDERS, mail.DETAIL,
                          mail.CREATE, usps.ORDERS, mail.DETAIL])
        self.assertEqual(call.call_args_list[4].args[1], {'fulfillment': {
            'trackingInfo': {'company': 'USPS'}, 'notifyCustomer': False,
            'lineItemsByFulfillmentOrder': [{'fulfillmentOrderId': 'fo',
                'fulfillmentOrderLineItems': [{'id': 'fo-pack', 'quantity': 2}]}]}})

    def test_pagination_and_live_tag_recheck(self):
        other = dict(self.order, tags=['drop_1'])
        page = connection(other, dict(self.order, test=True), dict(self.order, cancelledAt='2026-12-15'))
        page['pageInfo'] = {'hasNextPage': True, 'endCursor': 'next'}
        call = Mock(side_effect=[{'orders': page}, self.page, {'order': other}])
        self.cli(call, '--apply')
        self.assertIn('tag:drop_2', usps.ORDERS)
        self.assertEqual([c.args for c in call.call_args_list], [
            (usps.ORDERS, {'after': None}), (usps.ORDERS, {'after': 'next'}),
            (mail.DETAIL, {'id': self.order['id']})])

    def test_blanket_only_refunded_or_held_order_never_mutates(self):
        blanket = deepcopy(self.order)
        blanket['lineItems']['nodes'].pop(0)
        blanket['fulfillmentOrders']['nodes'][0]['lineItems']['nodes'].pop(0)
        self.group['status'] = 'ON_HOLD'
        for item in [blanket, dict(self.order, displayFinancialStatus='REFUNDED'), self.order]:
            with self.subTest(item=item['displayFinancialStatus'], group=self.group['status']):
                call = Mock(side_effect=[self.page, {'order': item}])
                if item is self.order:
                    with self.assertRaises(mail.Review):
                        self.cli(call, '--apply')
                else:
                    self.cli(call, '--apply')
                self.assertEqual(call.call_count, 2)

    def test_missing_carrier_continues_to_next_order(self):
        second = dict(self.order, id='gid://shopify/Order/456', name='#456')
        for tracking in [[], [{'company': None, 'number': None}]]:
            with self.subTest(tracking=tracking):
                response = deepcopy(self.created)
                response['fulfillmentCreate']['fulfillment']['trackingInfo'] = tracking
                call = Mock(side_effect=[{'orders': connection(self.order, second)}, self.detail, response,
                                         {'order': second}, self.created])
                self.cli(call, '--apply')
                self.assertEqual([c.args[0] for c in call.call_args_list],
                                 [usps.ORDERS, mail.DETAIL, mail.CREATE, mail.DETAIL, mail.CREATE])

    def test_actual_tracking_conflict_or_wrong_quantity_stops_bulk_run(self):
        for fields in [{'trackingInfo': [{'company': 'UPS', 'number': None}]},
                       {'trackingInfo': [{'company': 'USPS', 'number': '12345'}]}, {'totalQuantity': 3}]:
            with self.subTest(fields=fields):
                response = deepcopy(self.created)
                response['fulfillmentCreate']['fulfillment'].update(fields)
                call = Mock(side_effect=[{'orders': connection(self.order, self.order)}, self.detail, response])
                with self.assertRaisesRegex(RuntimeError, 'Stopped at #123.*was created'):
                    self.cli(call, '--apply')
                self.assertEqual(call.call_count, 3)

    def test_split_across_two_fulfillment_orders(self):
        self.group['lineItems']['nodes'][0]['remainingQuantity'] = 1
        second = deepcopy(self.group)
        second['id'] = 'other'
        second['lineItems']['nodes'][0]['id'] = 'other-pack'
        self.order['fulfillmentOrders']['nodes'].append(second)
        self.created['fulfillmentCreate']['fulfillment']['totalQuantity'] = 1
        call = Mock(side_effect=[self.page, self.detail, self.created, self.created])
        self.cli(call, '--apply')
        self.assertEqual([c.args[1]['fulfillment']['lineItemsByFulfillmentOrder']
                          for c in call.call_args_list[2:]], [
            [{'fulfillmentOrderId': 'fo', 'fulfillmentOrderLineItems': [{'id': 'fo-pack', 'quantity': 1}]}],
            [{'fulfillmentOrderId': 'other', 'fulfillmentOrderLineItems': [{'id': 'other-pack', 'quantity': 1}]}]])
