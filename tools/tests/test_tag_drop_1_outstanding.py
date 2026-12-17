"""Offline checks for the Drop 1 outstanding tag on orders and customers."""
from contextlib import redirect_stdout
import io
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'shopify' / 'scripts'))
import tag_drop_1_outstanding as script


def page(nodes, cursor=None):
    return dict(nodes=nodes, pageInfo=dict(hasNextPage=bool(cursor), endCursor=cursor))


def order(number, **changes):
    record = dict(id=f'order-{number}', name=f'#{number}', number=number, tags=['DROP_1'], test=False,
                  cancelledAt=None, displayFinancialStatus='PAID', displayFulfillmentStatus='UNFULFILLED',
                  disputes=[], customer=dict(id='customer', tags=['drop_1', 'drop_2']),
                  lineItems=page([dict(currentQuantity=1, unfulfilledQuantity=1)]))
    record.update(changes)
    return record


class OutstandingTests(unittest.TestCase):
    def setUp(self):
        self.scopes = ['write_customers', 'write_orders']
        self.pages = {None: page([order(1)])}
        self.lookups = {}
        self.writes = []

    def call(self, query, variables=None):
        if query == script.SCOPES:
            return {'currentAppInstallation': {'accessScopes': [{'handle': s} for s in self.scopes]}}
        if query == script.ORDERS:
            self.assertIn('query: $search', query)
            if variables['search'] != 'tag:drop_1':
                return {'orders': page(self.lookups[variables['search']])}
            return {'orders': self.pages[variables['after']]}
        if query == script.MORE_LINES:
            self.assertEqual(variables, {'id': 'order-2', 'after': 'more-lines'})
            return {'order': {'lineItems': page([dict(currentQuantity=2, unfulfilledQuantity=1)])}}
        target = variables['id']
        self.assertEqual(query, script.ADD_ORDER_TAG if target.startswith('order-') else script.ADD_CUSTOMER_TAGS)
        self.assertEqual(variables['tags'], ['drop_1_outstanding'])
        self.writes.append(target)
        return {'tagsAdd': {'node': dict(id=target, tags=['drop_1', script.TAG]), 'userErrors': []}}

    def run_script(self, **kwargs):
        with redirect_stdout(io.StringIO()) as output:
            script.run(self.call, **kwargs)
        return output.getvalue()

    def test_tag_only_search_includes_1456_alongside_cancelled_1333(self):
        self.pages[None] = page([order(1333, cancelledAt='2026-12-15'), order(1456)])
        preview = self.run_script(explain=1456)
        self.assertIn('Orders returned by the drop_1 search: 2.', preview)
        self.assertIn('#1456: eligible.', preview)
        self.assertIn('#1456: add drop_1_outstanding', preview)
        self.assertIn('Orders to tag: 1. Customers to tag: 1.', preview)
        self.assertEqual(self.writes, [])

    def test_explain_missing_order_uses_exact_number_without_changing_preview(self):
        self.pages[None] = page([order(1333, test=True)])
        self.lookups['name:1456'] = [order(14560), order(1456, tags=['drop_2'])]
        preview = self.run_script(explain=1456)
        self.assertIn('#1456 was missing from the drop_1 search', preview)
        self.assertIn('#1456: order missing drop_1.', preview)
        self.assertIn('Orders matched: 0.', preview)
        with self.assertRaisesRegex(ValueError, 'preview only'):
            self.run_script(explain=1456, apply=True)
        self.assertEqual(self.writes, [])

    def test_inquiry_checks_explicit_chargeback_status_only_for_that_order(self):
        inquiry = order(1, disputes=[{'initiatedAs': 'INQUIRY'}])
        self.pages[None] = page([inquiry, order(2)])
        statuses = ' OR '.join(f'chargeback_status:{status}' for status in script.CHARGEBACK_STATUSES)
        self.lookups[f'name:1 ({statuses})'] = [inquiry]
        preview = self.run_script()
        self.assertIn('#1: skipped (chargeback)', preview)
        self.assertIn('#2: add drop_1_outstanding', preview)

    def test_default_preview_accepts_read_scopes_and_apply_requires_both_write_scopes(self):
        self.scopes = ['read_orders', 'read_customers']
        preview = self.run_script()
        self.assertIn('last 60 days only', preview)
        self.assertIn('Orders to tag: 1. Customers to tag: 1.', preview)
        with self.assertRaisesRegex(RuntimeError, 'write_orders'):
            self.run_script(apply=True)
        self.scopes.append('write_orders')
        with self.assertRaisesRegex(RuntimeError, 'write_customers'):
            self.run_script(apply=True)
        self.assertEqual(self.writes, [])

    def test_partial_orders_across_pages_share_one_customer(self):
        self.pages = {
            None: page([order(1, displayFinancialStatus='PARTIALLY_REFUNDED')], 'next'),
            'next': page([order(2, displayFulfillmentStatus='PARTIALLY_FULFILLED',
                                lineItems=page([dict(currentQuantity=1, unfulfilledQuantity=0)], 'more-lines')),
                          order(3, displayFinancialStatus='REFUNDED')]),
        }
        self.run_script(apply=True)
        self.assertCountEqual(self.writes, ['order-1', 'order-2', 'customer'])

    def test_ineligible_orders_never_tag_either_record(self):
        self.pages[None] = page([
            order(1, tags=['drop_10']), order(2, customer=None),
            order(3, customer=dict(id='other', tags=['drop_2'])),
            order(4, cancelledAt='2026-12-15'), order(5, test=True),
            order(6, displayFinancialStatus='REFUNDED'), order(7, displayFulfillmentStatus='FULFILLED'),
            order(8, disputes=[{'initiatedAs': 'INQUIRY'}, {'initiatedAs': 'CHARGEBACK'}]),
            order(9, displayFulfillmentStatus='PARTIALLY_FULFILLED',
                  lineItems=page([dict(currentQuantity=1, unfulfilledQuantity=0),
                                  dict(currentQuantity=0, unfulfilledQuantity=1)])),
        ])
        self.run_script(apply=True)
        self.assertEqual(self.writes, [])

    def test_rerun_repairs_either_missing_tag_and_skips_complete_pairs(self):
        tagged = ['drop_1', script.TAG.upper()]
        self.pages[None] = page([order(1, tags=tagged), order(2, customer=dict(id='second', tags=tagged)),
                                 order(3, tags=tagged, customer=dict(id='third', tags=tagged))])
        self.run_script(apply=True)
        self.assertEqual(self.writes, ['customer', 'order-2'])

    def test_unconfirmed_customer_write_reports_partial_progress(self):
        def call(query, variables=None):
            if query == script.ADD_CUSTOMER_TAGS:
                return {'tagsAdd': {'node': dict(id='customer', tags=['drop_1']), 'userErrors': []}}
            return self.call(query, variables)

        with redirect_stdout(io.StringIO()), self.assertRaisesRegex(RuntimeError, 'customer after 1 confirmed'):
            script.run(call, apply=True)
        self.assertEqual(self.writes, ['order-1'])
