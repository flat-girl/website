"""Fulfill outstanding drop_2 sticker packs with USPS, no tracking number and no customer notification."""
import argparse
from collections import Counter
from http.client import HTTPException

from group_drop_2_stickers import ORDERS, eligible
from stocking_mail import CREATE, Review, add_auth_arguments, inspect_sticker_groups, read_order, shopify_call
from shopify_admin import iter_orders


def process(call, order_id, *, apply):
    order = read_order(call, order_id, eligible=eligible)
    if not order or order['displayFinancialStatus'] == 'REFUNDED':
        return 'out of scope', 0
    layout = inspect_sticker_groups(order)
    if not layout:
        return 'no outstanding stickers', 0
    for source in layout.sources:
        actions = {item['action'] for item in source['supportedActions']}
        if ('CREATE_FULFILLMENT' not in actions or source['status'] not in {'OPEN', 'IN_PROGRESS'}
                or (source['deliveryMethod'] or {}).get('methodType') != 'SHIPPING'):
            raise Review(f"Check availability and shipping method for {source['id']}.")

    quantity = sum(layout.sticker_quantities.values())
    if not apply:
        return 'would fulfill', quantity

    for group in layout.groups:
        result = call(CREATE, {'fulfillment': {
            'lineItemsByFulfillmentOrder': [group],
            'trackingInfo': {'company': 'USPS'},
            'notifyCustomer': False,
        }})['fulfillmentCreate']
        if result['userErrors']:
            raise RuntimeError(' / '.join(error['message'] for error in result['userErrors']))
        shipment = result['fulfillment']
        if not shipment:
            raise RuntimeError('Shopify returned no fulfillment.')
        expected = sum(line['quantity'] for line in group['fulfillmentOrderLineItems'])
        if shipment['totalQuantity'] != expected:
            raise RuntimeError(f"Fulfillment {shipment['id']} was created for {shipment['totalQuantity']} items. "
                               f"Expected {expected} sticker pack(s).")
        tracking = shipment['trackingInfo']
        for entry in tracking:
            if entry['number'] or entry['company'] not in (None, '', 'USPS'):
                raise RuntimeError(f"Fulfillment {shipment['id']} was created. Shopify returned "
                                   f"carrier {entry['company']!r} and tracking number {entry['number']!r}.")
        if not any(entry['company'] == 'USPS' for entry in tracking):
            print(f"{order['name']}: USPS requested. Shopify returned no carrier for {shipment['id']}.", flush=True)
    return 'fulfilled', quantity


def run(call, *, apply):
    counts = Counter()
    packs = 0
    for order in iter_orders(call, ORDERS):
        if not eligible(order):
            continue
        try:
            status, quantity = process(call, order['id'], apply=apply)
        except Review as error:
            counts['needs review'] += 1
            print(f"{order['name']}: needs review. {error}", flush=True)
            continue
        except (RuntimeError, OSError, HTTPException) as error:
            raise RuntimeError(f"Stopped at {order['name']}. Check the order in Shopify. {error}") from error
        counts[status] += 1
        packs += quantity
        detail = f' {quantity} sticker pack(s)' if quantity else ''
        print(f"{order['name']}: {status}{detail}", flush=True)
    print(f"{sum(counts.values())} orders checked, {packs} sticker packs {'fulfilled' if apply else 'ready'}.")
    if counts['needs review']:
        raise Review(f"{counts['needs review']} order(s) need review in Shopify.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true', help='Create the fulfillments. Default is a read-only preview.')
    add_auth_arguments(parser)
    args = parser.parse_args()
    run(shopify_call(args.client_credentials), apply=args.apply)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, RuntimeError, HTTPException) as error:
        raise SystemExit(str(error)) from error
