"""Group stickers into open Shopify fulfillment orders and generate one mailing batch."""
DEFAULT_PACKS_PER_ORDER = 1
DEFAULT_LIMIT = 50

import argparse
import csv
import fcntl
import http.client
import json
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from address_labels import label_pdf
from group_drop_2_stickers import ORDERS as DROP_TWO_ORDERS
from stocking_mail import (OUTPUT, PACK, SHOP, Review, add_auth_arguments, group_stickers, is_mailable_order,
                           outstanding_orders, read_order, receipt_path, shopify_call, sticker_plan)
from shopify_admin import has_order_tag, iter_orders


def prepared_order_ids():
    prepared = set()
    for path in OUTPUT.glob('batch-*/manifest.json'):
        manifest = json.loads(path.read_text())
        if manifest.get('stickers_grouped') and manifest['shop'] == SHOP and manifest['demo'] is False:
            prepared.update(row['id'] for row in manifest['orders'])
    return prepared


def select_batch(call, outstanding, limit=DEFAULT_LIMIT, packs_per_order=DEFAULT_PACKS_PER_ORDER, *, prepared=()):
    rows = []
    for order_id, quantity in outstanding.items():
        if order_id in prepared:
            continue
        if packs_per_order is not None and quantity != packs_per_order:
            continue
        if receipt_path({'id': order_id}).exists():
            print(f"Review {order_id}: reconcile prior dispatch before printing.", file=sys.stderr)
            continue
        try:
            plan = sticker_plan(read_order(call, order_id), for_print=True)
            if not plan or (packs_per_order is not None and plan.envelope['quantity'] != packs_per_order):
                continue
            row = group_stickers(call, plan)
        except Review as error:
            print(f"Review {order_id}: {error}", file=sys.stderr)
            continue
        rows.append(row)
        if len(rows) == limit:
            break
    return rows


def demo_rows(limit):
    return [{'name': f'DEMO-{i}', 'quantity': 1 if i % 2 else 2,
             'address': [f'Print Test {i}', '123 Example Street', 'Sample City, TX 00000']}
            for i in range(1, limit + 1)]


def batch_name(rows):
    first = rows[0]['name'].removeprefix('#')
    last = rows[-1]['name'].removeprefix('#')
    if not (first.isascii() and first.isdecimal() and last.isascii() and last.isdecimal()):
        raise Review('Expected numeric Shopify order numbers on the first and last packing rows.')
    quantities = sorted({row['quantity'] for row in rows})
    packs_per_order = '+'.join(str(quantity) for quantity in quantities)
    return f'batch-{packs_per_order}-{first}-{last}'


def prepare(rows, demo):
    if not rows:
        print('0 eligible orders. No batch created.')
        return
    folder = OUTPUT / (f'demo-{uuid4().hex[:12]}' if demo else batch_name(rows))
    if folder.exists():
        raise Review(f'{folder.name} already exists. Check its packing list before preparing another batch.')
    with TemporaryDirectory(dir=OUTPUT) as stage:
        path = Path(stage)
        with label_pdf(path / 'recipients.pdf') as labels:
            for row in rows:
                try:
                    labels.add(row['address'])
                except ValueError as error:
                    raise Review(f"{row['name']}: {error}") from error
        with (path / 'packing.csv').open('w', newline='') as f:
            writer = csv.writer(f)
            writer.writerow(['label page', 'order', 'packs'])
            writer.writerows((n, r['name'], r['quantity']) for n, r in enumerate(rows, 1))
        (path / 'manifest.json').write_text(json.dumps({
            'shop': SHOP, 'demo': demo, 'stickers_grouped': not demo, 'orders': rows}, indent=2))
        path.rename(folder)
    print(f"{len(rows)} envelopes, {sum(r['quantity'] for r in rows)} packs: {folder}")
    print(f"Manifest: {folder / 'manifest.json'}")


def print_drop_two(call):
    prepared = prepared_order_ids()
    quantities = range(5, 0, -1)
    batches = {qty: [] for qty in quantities}
    outstanding = dict.fromkeys(quantities, 0)
    zero = []
    reviews = 0
    seen = set()
    for listed in iter_orders(call, DROP_TWO_ORDERS):
        if listed['test'] or not has_order_tag(listed, 'drop_2') or listed['id'] in seen:
            continue
        seen.add(listed['id'])
        try:
            # Refunded orders can be cancelled or archived and still belong on the checklist.
            order = read_order(call, listed['id'], eligible=lambda o: not o['test'] and has_order_tag(o, 'drop_2'))
            if not order:
                continue
            lines = [i for i in order['lineItems']['nodes'] if (i['product'] or {}).get('id') == PACK]
            retained = sum(i['currentQuantity'] for i in lines)
            qty = sum(i['unfulfilledQuantity'] for i in lines)
            status = order['displayFinancialStatus']
            if not retained or status == 'REFUNDED':
                reason = 'Fully refunded order' if status == 'REFUNDED' else (
                    'Sticker packs refunded or removed' if lines else 'No sticker pack on order')
                zero.append((order['name'], status, reason))
                continue
            if not qty or order['cancelledAt']:
                continue
            if qty not in batches or any(i['unfulfilledQuantity'] > i['currentQuantity'] for i in lines):
                raise Review(f'check outstanding quantity {qty} before mailing')
            outstanding[qty] += 1
            if order['id'] in prepared:
                continue
            if receipt_path(order).exists() or not is_mailable_order(order):
                raise Review('check payment, order status and prior dispatch')
            plan = sticker_plan(order, for_print=True)
            if not plan or not plan.layout.separate:
                raise Review('run Drop 2 sticker grouping before printing this order')
            batches[qty].append(plan.row())
        except Review as error:
            reviews += 1
            print(f"Review {listed['name']}: {error}", file=sys.stderr)

    for qty in quantities:
        rows = batches[qty]
        print(f'{qty} packs: {outstanding[qty]} outstanding orders, {len(rows)} new labels.')
        if rows:
            prepare(rows, False)
    report = OUTPUT / 'drop-2-no-sticker-pack.csv'
    with TemporaryDirectory(dir=OUTPUT) as stage:
        staged = Path(stage) / report.name
        with staged.open('w', newline='') as f:
            writer = csv.writer(f)
            writer.writerow(['order', 'financial status', 'reason'])
            writer.writerows(zero)
        staged.replace(report)
    print(f'0 packs: {len(zero)} reconciliation rows. {report}')
    if outstanding[4] or len(zero) != 1:
        print(f'Count mismatch: expected 0 four-pack and 1 zero-pack orders, '
              f'found {outstanding[4]} and {len(zero)}.', file=sys.stderr)
    if reviews:
        raise Review(f'{reviews} order(s) need review. See the order numbers above.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--limit', type=int, help=f'Maximum number of envelopes (default: {DEFAULT_LIMIT}).')
    parser.add_argument('--packs-per-order', type=int,
                        help=f'Select orders with exactly this many remaining sticker packs (default: {DEFAULT_PACKS_PER_ORDER}).')
    parser.add_argument('--demo', action='store_true', help='Generate sample envelopes offline.')
    parser.add_argument('--drop-2-by-quantity', action='store_true',
                        help='Print all prepared sticker groups by quantity (5 to 1) and write a zero-pack checklist.')
    add_auth_arguments(parser)
    args = parser.parse_args()
    if args.drop_2_by_quantity and (args.demo or args.limit is not None or args.packs_per_order is not None):
        parser.error('--drop-2-by-quantity covers all five live quantities without an envelope limit.')
    if args.limit is None:
        args.limit = DEFAULT_LIMIT
    if args.packs_per_order is None:
        args.packs_per_order = DEFAULT_PACKS_PER_ORDER
    if args.limit < 1:
        parser.error('Choose a positive order count.')
    if args.packs_per_order is not None and args.packs_per_order < 1:
        parser.error('--packs-per-order must be a positive integer.')
    os.umask(0o077)
    OUTPUT.mkdir(mode=0o700, parents=True, exist_ok=True)
    if args.demo:
        sample = demo_rows(max(50, args.limit))
        total = len(sample)
        rows = [row for row in sample if args.packs_per_order in (None, row['quantity'])][:args.limit]
        prepare(rows, True)
    else:
        call = shopify_call(args.client_credentials)
        # Keep selection and publication together across concurrent print runs.
        with (OUTPUT / '.print.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if args.drop_2_by_quantity:
                print_drop_two(call)
                return
            prepared = prepared_order_ids()
            outstanding = outstanding_orders(call)
            total = len(outstanding)
            rows = select_batch(call, outstanding, args.limit, args.packs_per_order, prepared=prepared)
            prepare(rows, False)
            print(f'Previously prepared orders still outstanding in Shopify: {len(prepared.intersection(outstanding))}')
    scope = 'demo projection' if args.demo else 'projected'
    print(f'Number of unfulfilled orders after this batch ({scope}): {total - len(rows)} '
          f'({total} outstanding, {len(rows)} in this batch)')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, RuntimeError, http.client.HTTPException) as error:
        sys.exit(str(error))
