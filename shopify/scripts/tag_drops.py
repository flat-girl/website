"""Preview and apply Shopify drop tags based on order number."""
import argparse
from collections import Counter
from http.client import HTTPException

from shopify_admin import SHOP, add_auth_arguments, add_order_tag, has_order_tag, iter_orders, shopify_call


SCOPES = "{ currentAppInstallation { accessScopes { handle } } }"
ORDERS = """query DropOrders($after: String) {
  orders(first: 100, sortKey: ID, reverse: true, after: $after) {
    nodes { id number name tags }
    pageInfo { hasNextPage endCursor }
  }
}"""


def run(call):
    scopes = {scope['handle'] for scope in call(SCOPES)['currentAppInstallation']['accessScopes']}
    if 'write_orders' not in scopes:
        raise RuntimeError('Grant the installed app write_orders access and rerun.')
    coverage = ('all order history' if 'read_all_orders' in scopes else
                'last 60 days only (grant read_all_orders to include older orders)')
    print(f'{SHOP} — scanning {coverage}.')

    pending = []
    additions = Counter()
    already = Counter()
    for order in iter_orders(call, ORDERS):
        tag = 'drop_1' if order['number'] <= 1459 else 'drop_2'
        if has_order_tag(order, tag):
            already[tag] += 1
        else:
            print(f"{order['name']}: add {tag}")
            pending.append((order, tag))
            additions[tag] += 1

    for tag in ('drop_1', 'drop_2'):
        print(f'{tag}: {additions[tag]} to add, {already[tag]} already tagged.')
    if not pending:
        return
    try:
        answer = input(f'Apply drop tags to {len(pending)} orders? [y/N] ')
    except EOFError:
        answer = ''
    if answer not in ('Y', 'y'):
        print('Cancelled.')
        return

    for index, (order, tag) in enumerate(pending):
        try:
            add_order_tag(call, order, tag)
        except (RuntimeError, OSError, HTTPException, ValueError, KeyError) as error:
            raise RuntimeError(
                f"Stopped at {order['name']} after {index} confirmed additions. "
                f"Rerun to check current tags and finish. {error}"
            ) from error
        print(f"{order['name']}: confirmed {tag}", flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    add_auth_arguments(parser)
    args = parser.parse_args()
    try:
        run(shopify_call(args.client_credentials))
    except (RuntimeError, OSError, HTTPException, ValueError, KeyError) as error:
        parser.exit(1, f'{error}\n')
