"""Put each drop_2 order's outstanding sticker packs in one open fulfillment order."""
import argparse
from collections import Counter
from http.client import HTTPException

from stocking_mail import (Review, add_auth_arguments, apply_sticker_groups, inspect_sticker_groups,
                           read_order, shopify_call, verified_sticker_groups)
from shopify_admin import has_order_tag, iter_orders


ORDERS = '''query DropTwoStickerOrders($after: String) {
  orders(first: 100, after: $after, sortKey: ID, query: "tag:drop_2") {
    nodes { id name tags test cancelledAt }
    pageInfo { hasNextPage endCursor }
  }
}'''


def eligible(order):
    return not order['test'] and not order['cancelledAt'] and has_order_tag(order, 'drop_2')


def routing(source):
    return source['assignedLocation']['location'], source['destination'], source['deliveryMethod']


def process(call, order_id, *, apply):
    order = read_order(call, order_id, eligible=eligible)
    if not order:
        return 'out of scope'
    layout = inspect_sticker_groups(order)
    if not layout:
        return 'no outstanding stickers'
    if layout.separate:
        return 'already separate'

    action = 'SPLIT' if len(layout.groups) == 1 else 'MERGE'
    route = routing(layout.sources[0])
    for source in layout.sources:
        if (source['status'] != 'OPEN' or source['requestStatus'] != 'UNSUBMITTED'
                or action not in {item['action'] for item in source['supportedActions']}):
            raise Review(f"Shopify fulfillment order {source['id']} is unavailable for {action.lower()}")
        if routing(source) != route:
            raise Review('sticker packs have different locations, destinations or delivery methods')
    if not apply:
        return 'would ' + action.lower()

    apply_sticker_groups(call, layout)
    updated = read_order(call, order_id, eligible=eligible)
    after = inspect_sticker_groups(updated) if updated else None
    if (not verified_sticker_groups(layout, after) or after.sources[0]['status'] != 'OPEN'
            or routing(after.sources[0]) != route):
        raise RuntimeError('Unexpected grouping after the Shopify update. Check the order in Admin.')
    return 'grouped'


def run(call, *, apply):
    counts = Counter()
    print('Applying sticker grouping.' if apply else 'Previewing sticker grouping.')
    for order in iter_orders(call, ORDERS):
        if not eligible(order):
            continue
        try:
            result = process(call, order['id'], apply=apply)
        except Review as error:
            result = 'needs review'
            print(f"{order['name']}: {error}", flush=True)
        except (RuntimeError, OSError, HTTPException) as error:
            raise RuntimeError(f"Stopped at {order['name']}. Rerun to inspect the current grouping. {error}") from error
        else:
            print(f"{order['name']}: {result}", flush=True)
        counts[result] += 1
    print(f"{sum(counts.values())} orders checked. " + ', '.join(f'{n} {key}' for key, n in counts.items()))
    if counts['needs review']:
        raise Review(f"{counts['needs review']} order(s) need review in Shopify.")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    add_auth_arguments(parser)
    parser.add_argument('--apply', action='store_true', help='Apply and verify grouping. Default is a preview.')
    args = parser.parse_args()
    try:
        run(shopify_call(args.client_credentials), apply=args.apply)
    except (RuntimeError, ValueError, OSError, HTTPException, KeyError) as error:
        parser.exit(1, f'{error}\n')
