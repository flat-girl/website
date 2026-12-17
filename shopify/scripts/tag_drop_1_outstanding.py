"""Tag outstanding drop_1 orders and their drop_1 customers. Preview unless --apply is given."""
import argparse
from collections import Counter
from http.client import HTTPException

from shopify_admin import (ADD_ORDER_TAG, SHOP, add_auth_arguments, add_tags,
                           has_order_tag as has_tag, iter_orders, shopify_call)
from tag_customers_by_drop import ADD_CUSTOMER_TAGS, SCOPES


TAG = 'drop_1_outstanding'
CHARGEBACK_STATUSES = ('accepted', 'charge_refunded', 'lost', 'needs_response', 'prevented', 'under_review', 'won')
LINES = 'nodes { currentQuantity unfulfilledQuantity } pageInfo { hasNextPage endCursor }'
# Keep chargeback filters out of the candidate search. A negated wildcard
# excluded ordinary Drop 1 orders before we could inspect their disputes.
ORDERS = """query OutstandingDropOne($after: String, $search: String!) {
  orders(first: 50, after: $after, sortKey: ID, query: $search) {
    nodes {
      id number name tags test cancelledAt displayFulfillmentStatus displayFinancialStatus
      disputes { initiatedAs }
      customer { id tags }
      lineItems(first: 5) { LINES }
    }
    pageInfo { hasNextPage endCursor }
  }
}""".replace('LINES', LINES)
MORE_LINES = """query OutstandingLines($id: ID!, $after: String!) {
  order(id: $id) { lineItems(first: 100, after: $after) { LINES } }
}""".replace('LINES', LINES)


def items_owed(call, order):
    page = order['lineItems']
    after = None
    while True:
        if any(item['currentQuantity'] > 0 and item['unfulfilledQuantity'] > 0 for item in page['nodes']):
            return True
        if not page['pageInfo']['hasNextPage']:
            return False
        cursor = page['pageInfo']['endCursor']
        if not cursor or cursor == after:
            raise RuntimeError(f"{order['name']}: invalid line item cursor.")
        after = cursor
        fresh = call(MORE_LINES, {'id': order['id'], 'after': after})['order']
        if not fresh:
            raise RuntimeError(f"{order['name']}: order disappeared while reading line items.")
        page = fresh['lineItems']


def search_orders(call, search):
    return iter_orders(lambda query, variables: call(query, dict(variables, search=search)), ORDERS)


def has_chargeback(call, order):
    if not order['disputes']:
        return False
    if any(dispute['initiatedAs'] == 'CHARGEBACK' for dispute in order['disputes']):
        return True
    # An inquiry can turn into a chargeback. Check only this order for a concrete status.
    statuses = ' OR '.join(f'chargeback_status:{status}' for status in CHARGEBACK_STATUSES)
    matches = search_orders(call, f"name:{order['number']} ({statuses})")
    return any(match['id'] == order['id'] for match in matches)


def skip_reason(call, order):
    if not has_tag(order, 'drop_1'):
        return 'order missing drop_1'
    if order['test'] or order['cancelledAt']:
        return 'test or cancelled'
    if order['displayFinancialStatus'] == 'REFUNDED':
        return 'fully refunded'
    if has_chargeback(call, order):
        return 'chargeback'
    if order['displayFulfillmentStatus'] in ('FULFILLED', 'RESTOCKED', 'FULFILLMENT_NOT_REQUIRED'):
        return 'nothing outstanding'
    if not items_owed(call, order):
        return 'nothing outstanding'
    if not order['customer']:
        return 'no linked customer'
    if not has_tag(order['customer'], 'drop_1'):
        return 'customer missing drop_1'
    return None


def explain_order(order, reason):
    customer = order['customer']
    print(f"{order['name']}: {reason or 'eligible'}. "
          f"Fulfillment: {order['displayFulfillmentStatus']}. Payment: {order['displayFinancialStatus']}. "
          f"Order drop_1: {has_tag(order, 'drop_1')}. "
          f"Customer drop_1: {has_tag(customer, 'drop_1') if customer else 'no customer'}.")


def run(call, *, apply=False, explain=None):
    if apply and explain is not None:
        raise ValueError('--explain is preview only.')
    scopes = {s['handle'] for s in call(SCOPES)['currentAppInstallation']['accessScopes']}
    for resource in ('orders', 'customers'):
        if f'write_{resource}' not in scopes and (apply or f'read_{resource}' not in scopes):
            needed = 'write' if apply else 'read'
            raise RuntimeError(f'Grant the installed app {needed}_{resource} access and rerun.')
    coverage = 'all order history' if 'read_all_orders' in scopes else 'last 60 days only'
    print(f"{SHOP} — {'APPLY' if apply else 'PREVIEW'}, {coverage}.")

    skipped = Counter()
    customers = set()
    pending = []
    matched = order_adds = 0
    explanation = None
    for order in search_orders(call, 'tag:drop_1'):
        reason = skip_reason(call, order)
        if explain is not None and order['number'] == explain:
            explanation = (order, reason)
        if reason:
            skipped[reason] += 1
            if reason != 'nothing outstanding':
                print(f"{order['name']}: skipped ({reason}).")
            continue
        matched += 1
        customer = order['customer']
        if not has_tag(order, TAG):
            pending.append((ADD_ORDER_TAG, order['id'], order['name']))
            order_adds += 1
        if customer['id'] not in customers:
            customers.add(customer['id'])
            if not has_tag(customer, TAG):
                pending.append((ADD_CUSTOMER_TAGS, customer['id'], customer['id']))

    print(f'Orders returned by the drop_1 search: {matched + sum(skipped.values())}.')
    for reason, count in skipped.items():
        print(f'Skipped {count} — {reason}.')
    for _, _, label in pending:
        print(f'{label}: add {TAG}')
    print(f'Orders matched: {matched}. Customers matched: {len(customers)}.')
    print(f'Orders to tag: {order_adds}. Customers to tag: {len(pending) - order_adds}.')
    if explanation:
        explain_order(*explanation)
    elif explain is not None:
        print(f'#{explain} was missing from the drop_1 search. Checking by order number separately.')
        for order in search_orders(call, f'name:{explain}'):
            if order['number'] == explain:
                explain_order(order, skip_reason(call, order))
                break
        else:
            print(f'#{explain} was also missing from the order number search.')
    if not apply:
        print('Preview only. Use --apply to add missing tags.')
        return

    for index, (mutation, resource_id, label) in enumerate(pending):
        try:
            add_tags(call, mutation, resource_id, [TAG])
        except (RuntimeError, OSError, HTTPException, KeyError, ValueError) as error:
            raise RuntimeError(f'Stopped at {label} after {index} confirmed updates. '
                               f'Rerun to finish missing tags. {error}') from error
        print(f'{label}: confirmed {TAG}', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    add_auth_arguments(parser)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--apply', action='store_true', help='Add and verify missing tags.')
    mode.add_argument('--explain', type=int, metavar='NUMBER',
                      help='Explain one order during the full preview, even if the drop search misses it.')
    args = parser.parse_args()
    try:
        run(shopify_call(args.client_credentials), apply=args.apply, explain=args.explain)
    except (RuntimeError, OSError, HTTPException, KeyError, ValueError) as error:
        parser.exit(1, f'{error}\n')
