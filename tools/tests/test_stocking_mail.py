"""Regression checks for the live partial-fulfillment boundary and dry run."""
import csv
import io
import json
import sys
import unittest
from copy import deepcopy
from contextlib import redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'print' / 'stocking-mail' / 'scripts'))
import fulfill
import print as labels
import stocking_mail as mail


def connection(*items):
    return {'nodes': list(items), 'pageInfo': {'hasNextPage': False}}


def order():
    pack = {'id': 'pack', 'product': {'id': mail.PACK}, 'unfulfilledQuantity': 2}
    blanket = {'id': 'blanket', 'product': {'id': mail.BLANKET}, 'unfulfilledQuantity': 2}
    destination = dict(firstName='Sample', lastName='Buyer', company=None, address1='123 Example St',
                       address2='Unit 2', city='Austin', province='Texas', zip='78702', countryCode='US')
    group = {'id': 'fo', 'status': 'OPEN', 'requestStatus': 'UNSUBMITTED',
             'deliveryMethod': {'methodType': 'SHIPPING'}, 'destination': destination,
             'assignedLocation': {'name': 'Home', 'location': {'id': 'home'}}, 'lineItems': connection(
                 {'id': 'fo-pack', 'lineItem': {'id': 'pack'}, 'remainingQuantity': 2},
                 {'id': 'fo-blanket', 'lineItem': {'id': 'blanket'}, 'remainingQuantity': 2})}
    return {'id': 'gid://shopify/Order/123', 'name': '#123', 'displayFinancialStatus': 'PAID',
            'test': False, 'closed': False, 'cancelledAt': None, 'email': 'staff@example.test',
            'canNotifyCustomer': True, 'lineItems': connection(pack, blanket), 'fulfillmentOrders': connection(group)}


def isolate_stickers(item):
    groups = item['fulfillmentOrders']['nodes']
    source = groups[0]
    sticker, blanket = source['lineItems']['nodes']
    source['lineItems'] = connection(blanket)
    groups.append(dict(source, id='sticker-group', lineItems=connection(dict(sticker, id='new-pack-line'))))
    return item


class StockingMailTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.output = Path(tmp.name)
        for module in (mail, labels, fulfill):
            override = patch.object(module, 'OUTPUT', self.output)
            override.start()
            self.addCleanup(override.stop)
        self.order = order()
        self.row = mail.mailing(self.order)
        self.batch = self.output / 'batch-rehearsal'
        self.batch.mkdir()
        self.manifest = self.batch / 'manifest.json'
        self.manifest.write_text(json.dumps({'shop': mail.SHOP, 'demo': False, 'orders': [self.row]}))

    def dispatch(self, call, *, confirm_mailed=True):
        rows = fulfill.load_manifest(self.manifest)
        fulfill.dispatch(call, rows, self.batch, confirm_mailed=confirm_mailed)

    def test_printed_manifest_checks_every_printed_order_in_packing_order(self):
        second = order()
        second.update(id='gid://shopify/Order/456', name='#456')
        rows = [self.row, mail.mailing(second)]
        labels.prepare(rows, demo=False)
        manifest = next(p for p in self.output.glob('batch-*/manifest.json') if p != self.manifest)
        self.assertEqual(manifest.parent.name, 'batch-2-123-456')
        self.assertTrue((manifest.parent / 'recipients.pdf').is_file())
        self.assertEqual((manifest.parent / 'packing.csv').read_text().splitlines()[1:],
                         ['1,#123,2', '2,#456,2'])
        call = Mock(side_effect=[{'order': self.order}, {'order': second}])
        fulfill.dispatch(call, fulfill.load_manifest(manifest), manifest.parent, confirm_mailed=False)
        self.assertEqual([c.args for c in call.call_args_list],
                         [(mail.DETAIL, {'id': row['id']}) for row in rows])
        self.assertEqual(list(self.output.glob('dispatch-*.json')), [])

    def test_duplicate_order_rejected_before_fulfillment(self):
        self.manifest.write_text(json.dumps({'shop': mail.SHOP, 'demo': False, 'orders': [self.row] * 2}))
        call = Mock()
        with self.assertRaisesRegex(mail.Review, 'more than once'):
            self.dispatch(call)
        call.assert_not_called()

    def test_outstanding_count_scans_all_pages_and_remaining_line_items(self):
        skipped = order()
        skipped['test'] = True
        first = connection(skipped)
        first['pageInfo'] = {'hasNextPage': True, 'endCursor': 'next-order'}
        self.order['lineItems']['pageInfo'] = {'hasNextPage': True, 'endCursor': 'next-line'}
        extra = {'product': {'id': mail.PACK}, 'unfulfilledQuantity': 1}
        second = order()
        second['id'] = 'gid://shopify/Order/456'
        blanket_only = order()
        blanket_only['id'] = 'gid://shopify/Order/789'
        blanket_only['lineItems']['nodes'][0]['unfulfilledQuantity'] = 0
        call = Mock(side_effect=[{'orders': first}, {'orders': connection(self.order, second, blanket_only)},
                                 {'order': {'lineItems': connection(extra)}}])
        self.assertEqual(mail.outstanding_orders(call), {self.order['id']: 3, second['id']: 2})
        self.assertEqual([c.args for c in call.call_args_list],
                         [(mail.LIST, {'after': None}), (mail.LIST, {'after': 'next-order'}),
                          (mail.MORE_LINES, {'id': self.order['id'], 'after': 'next-line'})])

    def test_print_filter_and_limit_project_global_remainder(self):
        orders = []
        for i in range(50):
            item = order()
            item['id'] = f'gid://shopify/Order/{i}'
            quantity = 1 + i % 2
            item['lineItems']['nodes'][0]['unfulfilledQuantity'] = quantity
            item['fulfillmentOrders']['nodes'][0]['lineItems']['nodes'][0]['remainingQuantity'] = quantity
            isolate_stickers(item)
            orders.append(item)
        call = Mock(side_effect=[{'orders': connection(*orders)}] + [{'order': o} for o in orders[1:14:2]])
        with (patch.object(sys, 'argv', ['print.py', '--limit', '7', '--packs-per-order', '2']),
              patch.object(labels, 'shopify_call', return_value=call), redirect_stdout(io.StringIO()) as out):
            labels.main()
        self.assertIn('(projected): 43 (50 outstanding, 7 in this batch)', out.getvalue())
        path = next(p for p in self.output.glob('batch-*/manifest.json') if p != self.manifest)
        rows = fulfill.load_manifest(path)
        self.assertEqual([(r['id'], r['quantity']) for r in rows], [(o['id'], 2) for o in orders[1:14:2]])
        self.assertEqual([c.args[0] for c in call.call_args_list], [mail.LIST] + [mail.DETAIL] * 7)

    def test_default_print_selects_only_single_pack_orders(self):
        single = isolate_stickers(order())
        single.update(id='gid://shopify/Order/456', name='#456')
        single['lineItems']['nodes'][0]['unfulfilledQuantity'] = 1
        single['fulfillmentOrders']['nodes'][1]['lineItems']['nodes'][0]['remainingQuantity'] = 1
        call = Mock(side_effect=[{'orders': connection(self.order, single)}, {'order': single}])
        with (patch.object(sys, 'argv', ['print.py']), patch.object(labels, 'shopify_call', return_value=call)):
            labels.main()
        rows = fulfill.load_manifest(self.output / 'batch-1-456-456' / 'manifest.json')
        self.assertEqual([(r['name'], r['quantity']) for r in rows], [('#456', 1)])
        self.assertEqual([c.args for c in call.call_args_list],
                         [(mail.LIST, {'after': None}), (mail.DETAIL, {'id': single['id']})])

    def test_drop_two_quantity_passes_refund_and_repeat(self):
        orders = {}
        def add(qty, status='PAID'):
            item = isolate_stickers(order())
            num = 2000 + len(orders)
            item.update(id=f'gid://shopify/Order/{num}', name=f'#{num}', tags=['drop_2'],
                        displayFinancialStatus=status)
            item['lineItems']['nodes'][0].update(currentQuantity=qty, unfulfilledQuantity=qty)
            item['fulfillmentOrders']['nodes'][1]['lineItems']['nodes'][0]['remainingQuantity'] = qty
            orders[item['id']] = item
            return item
        for qty in [5, 3, 2] + [1] * 51:
            add(qty)
        refunded = add(0, 'REFUNDED')
        refunded.update(closed=True, cancelledAt='2026-12-10')
        shipped = add(2)
        shipped['lineItems']['nodes'][0]['unfulfilledQuantity'] = 0
        def call(query, variables):
            if query == labels.DROP_TWO_ORDERS:
                return {'orders': connection(*orders.values())}
            self.assertEqual(query, mail.DETAIL)
            return {'order': orders[variables['id']]}
        with (patch.object(sys, 'argv', ['print.py', '--drop-2-by-quantity']),
              patch.object(labels, 'shopify_call', return_value=call), redirect_stdout(io.StringIO()) as out):
            labels.main()
            labels.main()
        self.assertIn('4 packs: 0 outstanding orders, 0 new labels.', out.getvalue())
        self.assertIn('1 packs: 51 outstanding orders, 0 new labels.', out.getvalue())
        saved = [fulfill.load_manifest(p) for p in self.output.glob('batch-*/manifest.json') if p != self.manifest]
        self.assertEqual(sorted((rows[0]['quantity'], len(rows)) for rows in saved), [(1,51),(2,1),(3,1),(5,1)])
        for rows in saved:
            self.assertEqual({r['quantity'] for r in rows}, {rows[0]['quantity']})
        with (self.output / 'drop-2-no-sticker-pack.csv').open(newline='') as stream:
            self.assertEqual(list(csv.DictReader(stream)), [
                {'order': refunded['name'], 'financial status': 'REFUNDED', 'reason': 'Fully refunded order'}])

    def test_live_print_splits_only_stickers_and_reserves_order_before_dispatch(self):
        fresh = isolate_stickers(order())
        page = {'orders': connection(self.order)}
        self.order['canNotifyCustomer'] = False
        call = Mock(side_effect=[page, {'order': self.order}, {'fulfillmentOrderSplit': {'userErrors': []}},
                                 {'order': fresh}, page])
        with (patch.object(sys, 'argv', ['print.py', '--packs-per-order', '2']), patch.object(labels, 'shopify_call', return_value=call)):
            labels.main()
            labels.main()
        files = list(self.output.glob('batch-*/manifest.json'))
        self.assertEqual(len(files), 2)  # Legacy fixture plus one new batch.
        saved = next(p for p in files if p != self.manifest)
        self.assertEqual(saved.parent.name, 'batch-2-123-123')
        rows = fulfill.load_manifest(saved)
        self.assertEqual(rows, [mail.mailing(fresh)])
        self.assertEqual(call.call_args_list[2].args, (mail.SPLIT, {'splits': [self.row['group']]}))
        self.assertEqual([c.args[0] for c in call.call_args_list],
                         [mail.LIST, mail.DETAIL, mail.SPLIT, mail.DETAIL, mail.LIST])
        self.assertEqual(list(self.output.glob('dispatch-*')), [])

    def test_mixed_batch_lists_distinct_pack_counts_in_numeric_order(self):
        rows = [{'name': f'#{100 + i}', 'quantity': qty} for i, qty in enumerate([10, 2, 10, 1])]
        self.assertEqual(labels.batch_name(rows), 'batch-1+2+10-100-103')

    def test_packs_across_groups_merge_only_the_sticker_lines(self):
        first = self.order['fulfillmentOrders']['nodes'][0]
        first['lineItems']['nodes'][0]['remainingQuantity'] = 1
        second = dict(first, id='box', lineItems=connection(
            {'id': 'sticker-in-box', 'lineItem': {'id': 'pack'}, 'remainingQuantity': 1},
            {'id': 'extra-blanket', 'lineItem': {'id': 'blanket'}, 'remainingQuantity': 3}))
        self.order['fulfillmentOrders']['nodes'].append(second)
        self.order['lineItems']['nodes'][1]['unfulfilledQuantity'] = 5
        fresh = deepcopy(self.order)
        first, second = fresh['fulfillmentOrders']['nodes']
        first['lineItems']['nodes'].pop(0)
        pack = second['lineItems']['nodes'].pop(0)
        fresh['fulfillmentOrders']['nodes'].append(dict(first, id='all-stickers', lineItems=connection(
            dict(pack, id='merged-pack', remainingQuantity=2))))
        call = Mock(side_effect=[{'fulfillmentOrderMerge': {'userErrors': []}}, {'order': fresh}])
        row = mail.group_stickers(call, mail.sticker_plan(self.order))
        self.assertEqual(row['group']['fulfillmentOrderId'], 'all-stickers')
        self.assertEqual(call.call_args_list[0].args, (mail.MERGE, {'inputs': [{'mergeIntents': [
            {'fulfillmentOrderId': 'fo', 'fulfillmentOrderLineItems': [{'id': 'fo-pack', 'quantity': 1}]},
            {'fulfillmentOrderId': 'box', 'fulfillmentOrderLineItems': [{'id': 'sticker-in-box', 'quantity': 1}]}
        ]}]}))

    def test_failed_verification_never_publishes_a_manifest(self):
        changed = isolate_stickers(order())
        changed['fulfillmentOrders']['nodes'][0]['lineItems']['nodes'][0]['remainingQuantity'] = 1
        call = Mock(side_effect=[{'orders': connection(self.order)}, {'order': self.order},
                                 {'fulfillmentOrderSplit': {'userErrors': []}}, {'order': changed}])
        with (patch.object(sys, 'argv', ['print.py', '--packs-per-order', '2']), patch.object(labels, 'shopify_call', return_value=call),
              self.assertRaisesRegex(RuntimeError, 'unexpected grouping')):
            labels.main()
        self.assertFalse(labels.prepared_order_ids())

    def test_stickers_at_two_locations_require_review(self):
        first = self.order['fulfillmentOrders']['nodes'][0]
        first['lineItems']['nodes'][0]['remainingQuantity'] = 1
        second = deepcopy(first)
        second['id'] = 'second'
        second['assignedLocation']['location']['id'] = 'other-location'
        self.order['fulfillmentOrders']['nodes'].append(second)
        call = Mock(return_value={'order': self.order})
        self.assertEqual(labels.select_batch(call, {self.row['id']: 2}, packs_per_order=2), [])
        call.assert_called_once_with(mail.DETAIL, {'id': self.row['id']})

    def test_order_detail_collects_all_pages_before_deciding_to_split(self):
        isolated = isolate_stickers(order())
        blankets, stickers = isolated['fulfillmentOrders']['nodes']
        pack, blanket = isolated['lineItems']['nodes']
        sticker_line = stickers['lineItems']['nodes'][0]
        def first_page(*nodes):
            return {'nodes': list(nodes), 'pageInfo': {'hasNextPage': True, 'endCursor': 'next'}}
        isolated['lineItems'] = first_page(blanket)
        isolated['fulfillmentOrders'] = first_page(blankets)
        stickers['lineItems'] = first_page()
        call = Mock(side_effect=[
            {'order': isolated}, {'order': {'lineItems': connection(pack)}},
            {'order': {'fulfillmentOrders': connection(stickers)}},
            {'fulfillmentOrder': {'lineItems': connection(sticker_line)}},
        ])
        rows = labels.select_batch(call, {self.row['id']: 2}, packs_per_order=2)
        self.assertEqual(rows[0]['group']['fulfillmentOrderId'], 'sticker-group')
        self.assertEqual([c.args[0] for c in call.call_args_list], [
            mail.DETAIL, mail.MORE_ORDER_ITEMS, mail.MORE_GROUPS, mail.MORE_GROUP_ITEMS])

    def test_retry_after_interrupted_split_reuses_sticker_group(self):
        page = {'orders': connection(self.order)}
        call = Mock(side_effect=[page, {'order': self.order}, TimeoutError(), page,
                                 {'order': isolate_stickers(order())}])
        with (patch.object(sys, 'argv', ['print.py', '--packs-per-order', '2']), patch.object(labels, 'shopify_call', return_value=call)):
            with self.assertRaises(TimeoutError):
                labels.main()
            self.assertFalse(labels.prepared_order_ids())
            labels.main()
        self.assertEqual(labels.prepared_order_ids(), {self.row['id']})
        self.assertEqual([c.args[0] for c in call.call_args_list].count(mail.SPLIT), 1)

    def test_live_cli_waits_for_confirmation_and_recounts_shopify(self):
        call = Mock(side_effect=[{'orders': connection(self.order)}, {'order': self.order},
                                 {'fulfillmentCreate': {'fulfillment': {'id': 'ok'}, 'userErrors': []}},
                                 {'orders': connection(order(), dict(order(), id='gid://shopify/Order/456'))}])
        with (patch.object(sys, 'argv', ['fulfill.py', str(self.manifest), '--confirm-mailed']),
              patch.object(fulfill, 'shopify_call', return_value=call),
              redirect_stdout(io.StringIO()) as out):
            def confirm(prompt):
                self.assertIn('before this batch: 1', out.getvalue())
                self.assertEqual(call.call_count, 1)
                return 'yes'
            with patch('builtins.input', side_effect=confirm):
                fulfill.main()
        self.assertIn('after this batch: 2', out.getvalue())
        self.assertEqual([c.args[0] for c in call.call_args_list], [mail.LIST, mail.DETAIL, fulfill.CREATE, mail.LIST])

    def test_decline_or_eof_creates_no_fulfillment_or_receipt(self):
        for answer in ['no', '', EOFError()]:
            call = Mock(return_value={'orders': connection(self.order)})
            with (self.subTest(answer=answer), patch('builtins.input', side_effect=[answer]),
                  patch.object(sys, 'argv', ['fulfill.py', str(self.manifest), '--confirm-mailed']),
                  patch.object(fulfill, 'shopify_call', return_value=call)):
                fulfill.main()
            call.assert_called_once_with(mail.LIST, {'after': None})
            self.assertEqual(list(self.output.glob('dispatch-*.json')), [])

    def test_dispatch_only_pack_no_tracking_and_replay_skips(self):
        response = {'fulfillmentCreate': {'fulfillment': {'id': 'fulfillment'}, 'userErrors': []}}
        call = Mock(side_effect=[{'order': self.order}, response])
        self.dispatch(call)
        self.dispatch(call)
        self.assertEqual(call.call_count, 2)
        self.assertEqual(call.call_args.args, (fulfill.CREATE, {'fulfillment': {
            'notifyCustomer': True, 'lineItemsByFulfillmentOrder': [{
                'fulfillmentOrderId': 'fo', 'fulfillmentOrderLineItems': [{'id': 'fo-pack', 'quantity': 2}]}]}}))

    def test_demo_and_stale_address_cannot_dispatch(self):
        self.manifest.write_text(json.dumps({'shop': mail.SHOP, 'demo': True, 'orders': [self.row]}))
        call = Mock(return_value={'order': self.order})
        with self.assertRaises(ValueError):
            self.dispatch(call)
        call.assert_not_called()
        self.manifest.write_text(json.dumps({'shop': mail.SHOP, 'demo': False, 'orders': [self.row]}))
        self.order['fulfillmentOrders']['nodes'][0]['destination']['address2'] = 'Unit 17'
        with self.assertRaises(mail.Review):
            self.dispatch(call)
        call.assert_called_once_with(mail.DETAIL, {'id': self.order['id']})

    def test_uncertain_dispatch_cannot_be_resent(self):
        call = Mock(side_effect=[{'order': self.order}, TimeoutError()])
        with self.assertRaises(TimeoutError):
            self.dispatch(call)
        with self.assertRaises(mail.Review):
            self.dispatch(call)
        self.assertEqual(call.call_count, 2)

    def test_unavailable_quantity_hold_and_truncated_results_need_review(self):
        group = self.order['fulfillmentOrders']['nodes'][0]
        group['lineItems']['nodes'][0]['remainingQuantity'] = 1
        with self.assertRaises(mail.Review):
            mail.mailing(self.order)
        group['lineItems']['nodes'][0]['remainingQuantity'] = 2
        group['status'] = 'ON_HOLD'
        with self.assertRaises(mail.Review):
            mail.mailing(self.order)
        self.order['lineItems']['pageInfo']['hasNextPage'] = True
        with self.assertRaises(mail.Review):
            mail.mailing(self.order)
