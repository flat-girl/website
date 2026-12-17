"""Preview and confirm the first_batch tag on the selected Shopify orders."""
import argparse
from collections import Counter, defaultdict
from http.client import HTTPException
import sys

from shopify_admin import SHOP, add_auth_arguments, add_order_tag, has_order_tag, shopify_call


TAG = 'first_batch'
ORDER_NUMBERS = (
    1166, 1056, 1029, 1257, 1214, 1289, 1063, 1039, 1005,
    1150, 1165, 1199, 1111, 1060, 1409, 1040, 1116, 1262,
    1098, 1101, 1199, 1270, 1369, 1379, 1031, 1056, 1151,
)
ORDERS = """query FirstBatchOrders($search: String!, $after: String) {
  orders(first: 50, query: $search, after: $after) {
    nodes { id number name tags }
    pageInfo { hasNextPage endCursor }
  }
}"""


def lookup(call, counts):
    search = ' OR '.join(f'name:{number}' for number in counts)
    matches = defaultdict(dict)
    after = None
    while True:
        page = call(ORDERS, {'search': search, 'after': after})['orders']
        for order in page['nodes']:
            number = order['number']
            if number in counts:
                matches[number][order['id']] = order
        if not page['pageInfo']['hasNextPage']:
            return matches
        after = page['pageInfo']['endCursor']


def run(call):
    counts = Counter(ORDER_NUMBERS)
    print(f'{SHOP} — {len(ORDER_NUMBERS)} entries, {len(counts)} unique order numbers.')
    matches = lookup(call, counts)
    pending = []
    already = unresolved = 0
    for number, count in counts.items():
        orders = matches[number]
        if len(orders) != 1:
            status = f'{len(orders)} matching orders'
            unresolved += 1
        else:
            order = next(iter(orders.values()))
            if has_order_tag(order, TAG):
                status = f'already tagged {TAG}'
                already += 1
            else:
                status = f'add {TAG}'
                pending.append(order)
        repeated = f' (listed {count} times)' if count > 1 else ''
        print(f'#{number}{repeated}: {status}')

    print(f'{already} already tagged, {len(pending)} to tag, {unresolved} unresolved.')
    if unresolved:
        raise RuntimeError('Stopped before tagging. Check the order numbers and app access.')
    if not pending:
        return
    try:
        answer = input(f'Add {TAG} to {len(pending)} orders? [y/N] ')
    except EOFError:
        answer = ''
    if answer not in ('Y', 'y'):
        print('Cancelled.')
        return

    for index, order in enumerate(pending):
        try:
            add_order_tag(call, order, TAG)
        except (RuntimeError, OSError, HTTPException, ValueError, KeyError) as error:
            raise RuntimeError(
                f"Stopped at {order['name']} after {index} confirmed additions. "
                f"Rerun to check current tags and finish. {error}"
            ) from error
        print(f"{order['name']}: confirmed {TAG}", flush=True)
    print(f'{len(counts)} orders tagged {TAG} ({already} already tagged, {len(pending)} applied).')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, epilog='Requires Shopify write_orders access.')
    add_auth_arguments(parser)
    args = parser.parse_args()
    try:
        run(shopify_call(args.client_credentials))
    except (RuntimeError, OSError, HTTPException, ValueError, KeyError) as error:
        sys.exit(str(error))
