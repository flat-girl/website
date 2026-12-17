"""Split outstanding drop_1 blankets into one fulfillment order per mailer."""
import argparse
from collections import Counter
from dataclasses import dataclass
from functools import partial
from http.client import HTTPException
import json
from pathlib import Path

from shopify_admin import SHOP, add_auth_arguments, has_order_tag, iter_orders, shopify_call


PILOT = 1409
RECEIPT = Path(__file__).resolve().parents[1] / '.local' / 'split-drop-1-1409.json'
ORDERS = """query BlanketOrders($after: String, $search: String!) {
  orders(first: 100, sortKey: ID, after: $after, query: $search) {
    nodes { id name number tags cancelledAt displayFulfillmentStatus }
    pageInfo { hasNextPage endCursor }
  }
}"""
SCOPES = "{ currentAppInstallation { accessScopes { handle } } }"
ORDER_LINES = 'nodes { id unfulfilledQuantity } pageInfo { hasNextPage endCursor }'
GROUP_LINES = 'nodes { id lineItem { id } remainingQuantity } pageInfo { hasNextPage endCursor }'
GROUPS = '''nodes {
  id status supportedActions { action }
  lineItems(first: 10) { GROUP_LINES }
} pageInfo { hasNextPage endCursor }'''.replace('GROUP_LINES', GROUP_LINES)
DETAIL = '''query BlanketOrder($id: ID!) {
  order(id: $id) {
    tags cancelledAt
    lineItems(first: 50) { ORDER_LINES }
    fulfillmentOrders(first: 10, displayable: true) { GROUPS }
  }
}'''.replace('ORDER_LINES', ORDER_LINES).replace('GROUPS', GROUPS)
MORE_ORDER_LINES = '''query OrderLines($id: ID!, $after: String!) {
  order(id: $id) { lineItems(first: 100, after: $after) { ORDER_LINES } }
}'''.replace('ORDER_LINES', ORDER_LINES)
MORE_GROUPS = '''query BlanketGroups($id: ID!, $after: String!) {
  order(id: $id) { fulfillmentOrders(first: 10, after: $after, displayable: true) { GROUPS } }
}'''.replace('GROUPS', GROUPS)
MORE_GROUP_LINES = '''query GroupLines($id: ID!, $after: String!) {
  fulfillmentOrder(id: $id) { lineItems(first: 100, after: $after) { GROUP_LINES } }
}'''.replace('GROUP_LINES', GROUP_LINES)
SPLIT = """mutation SplitBlanket($splits: [FulfillmentOrderSplitInput!]!) {
  fulfillmentOrderSplit(fulfillmentOrderSplits: $splits) {
    fulfillmentOrderSplits { remainingFulfillmentOrder { id } }
    userErrors { message }
  }
}"""


class Review(ValueError):
    """A specific order needs review in Shopify Admin."""


def connection_nodes(call, connection, query, resource, field, resource_id):
    after = None
    while True:
        yield from connection['nodes']
        info = connection['pageInfo']
        if not info['hasNextPage']:
            return
        cursor = info['endCursor']
        if not cursor or cursor == after:
            raise RuntimeError('Invalid Shopify pagination cursor.')
        after = cursor
        parent = call(query, {'id': resource_id, 'after': after})[resource]
        if not parent:
            raise Review('Order or fulfillment order disappeared during pagination.')
        connection = parent[field]


@dataclass
class Plan:
    quantities: Counter
    groups: int
    next_split: dict

    @property
    def units(self):
        return sum(self.quantities.values())

    @property
    def splits(self):
        return self.units - self.groups


def inspect_order(call, order_id):
    order = call(DETAIL, {'id': order_id})['order']
    if not order or order['cancelledAt'] or not has_order_tag(order, 'drop_1'):
        raise Review('Order is missing, cancelled, or no longer tagged drop_1.')
    nodes = partial(connection_nodes, call)
    ordered = {line['id']: line['unfulfilledQuantity'] for line in
               nodes(order['lineItems'], MORE_ORDER_LINES, 'order', 'lineItems', order_id)
               if line['unfulfilledQuantity'] > 0}
    quantities = Counter()
    group_count = 0
    next_split = {}
    for group in nodes(order['fulfillmentOrders'], MORE_GROUPS, 'order', 'fulfillmentOrders', order_id):
        if group['status'] in ('CLOSED', 'CANCELLED'):
            continue
        lines = [line for line in nodes(group['lineItems'], MORE_GROUP_LINES,
                                        'fulfillmentOrder', 'lineItems', group['id'])
                 if line['remainingQuantity'] > 0]
        if not lines:
            continue
        group_count += 1
        for line in lines:
            quantities[line['lineItem']['id']] += line['remainingQuantity']
        if sum(line['remainingQuantity'] for line in lines) > 1:
            if not any(action['action'] == 'SPLIT' for action in group['supportedActions']):
                raise Review(f"Shopify does not offer Split for {group['id']} ({group['status']}).")
            if not next_split:
                next_split = {'fulfillmentOrderId': group['id'], 'fulfillmentOrderLineItems': [
                    {'id': lines[0]['id'], 'quantity': 1}]}
    if dict(quantities) != ordered:
        raise Review('Visible fulfillment quantities differ from outstanding order quantities.')
    return Plan(quantities, group_count, next_split)


def process(call, order, apply, expected_units=None):
    plan = inspect_order(call, order['id'])
    print(f"{order['name']}: {plan.units} outstanding blankets in {plan.groups} groups, "
          f"{plan.splits} splits needed.", flush=True)
    if expected_units is not None and plan.units != expected_units:
        raise Review(f'Expected {expected_units} outstanding blankets, found {plan.units}.')
    while apply and plan.splits:
        result = call(SPLIT, {'splits': [plan.next_split]})['fulfillmentOrderSplit']
        if result['userErrors']:
            raise Review(' / '.join(error['message'] for error in result['userErrors']))
        if len(result['fulfillmentOrderSplits'] or []) != 1:
            raise RuntimeError('Shopify did not confirm the split. Rerun the preview.')
        fresh = inspect_order(call, order['id'])
        if fresh.quantities != plan.quantities or fresh.groups != plan.groups + 1:
            raise RuntimeError('Unexpected quantities or group count after splitting. Recheck in Admin.')
        plan = fresh
    return plan


def run(call, bulk, apply, receipt=RECEIPT, *, order_number=PILOT, expected_units=None):
    if bulk and apply:
        if not receipt.exists():
            raise RuntimeError('Run the #1409 pilot with --apply and verify it in Admin first.')
        proof = json.loads(receipt.read_text())
        if (proof['shop'] != SHOP or proof['order_number'] != PILOT
                or proof['verified_single_unit_groups'] < 2):
            raise RuntimeError('Invalid #1409 pilot receipt. Recheck the pilot.')
    scopes = {s['handle'] for s in call(SCOPES)['currentAppInstallation']['accessScopes']}
    print(f"{SHOP} — {'APPLY' if apply else 'PREVIEW'}, "
          f"{'all order history' if 'read_all_orders' in scopes else 'last 60 days of orders only'}.")
    search = 'tag:drop_1 subtotal_line_items_quantity:>=2' if bulk else f'name:{order_number}'
    orders = [order for order in iter_orders(lambda q, v: call(q, dict(v, search=search)), ORDERS)
              if has_order_tag(order, 'drop_1') and (bulk or order['number'] == order_number)]
    if not bulk and len(orders) != 1:
        raise RuntimeError(f'Expected exactly one visible drop_1 order numbered {order_number}.')
    reviewed = 0
    orders_to_split = 0
    for order in orders:
        if bulk and (order['cancelledAt'] or order['displayFulfillmentStatus'] == 'FULFILLED'):
            continue
        try:
            plan = process(call, order, apply, expected_units)
            if not bulk and order_number == PILOT and plan.units < 2:
                raise Review('The pilot needs at least two outstanding blankets to verify a split.')
        except Review as error:
            print(f"{order['name']}: review in Shopify Admin — {error}", flush=True)
            reviewed += 1
            continue
        except (RuntimeError, OSError, HTTPException, KeyError, ValueError) as error:
            raise RuntimeError(f"Stopped at {order['name']}. Rerun the preview. {error}") from error
        if bulk and not apply and plan.splits:
            orders_to_split += 1
        if apply and plan.units > 1:
            print(f"{order['name']}: verified {plan.groups} one-blanket fulfillment orders.", flush=True)
            if not bulk and order_number == PILOT:
                receipt.parent.mkdir(parents=True, exist_ok=True)
                receipt.write_text(json.dumps({'shop': SHOP, 'order_number': PILOT,
                                               'verified_single_unit_groups': plan.groups}) + '\n')
    if bulk and not apply:
        print(f'Orders needing splits: {orders_to_split}. Orders needing separate review: {reviewed}.')
    if reviewed:
        raise RuntimeError(f'{reviewed} order(s) need review. Rerun after resolving them.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    add_auth_arguments(parser)
    target = parser.add_mutually_exclusive_group()
    target.add_argument('--order', type=int, default=PILOT, help='Select one drop_1 order by number (default: 1409).')
    target.add_argument('--all-drop-1', action='store_true', help='Select all visible drop_1 orders.')
    parser.add_argument('--expect-units', type=int, help='Require this many outstanding blankets on the selected order.')
    parser.add_argument('--apply', action='store_true', help='Apply and verify splits (default: preview).')
    args = parser.parse_args()
    if args.expect_units is not None and (args.all_drop_1 or args.expect_units < 1):
        parser.error('--expect-units requires a single order and a positive blanket count.')
    try:
        run(shopify_call(args.client_credentials), args.all_drop_1, args.apply,
            order_number=args.order, expected_units=args.expect_units)
    except (RuntimeError, OSError, HTTPException, KeyError, ValueError) as error:
        parser.exit(1, f'{error}\n')
