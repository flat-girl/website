"""Check a printed manifest, or fulfill its sticker packs at mail handoff."""
import argparse
import http.client
import json
import os
import sys
from pathlib import Path

from stocking_mail import CREATE, OUTPUT, SHOP, Review, add_auth_arguments, is_mailable_order, mailing, outstanding_orders, read_order, receipt_path, shopify_call


def load_manifest(path):
    path = path.resolve()
    if path.name != 'manifest.json' or path.parent.parent != OUTPUT.resolve():
        raise Review('Choose the manifest.json in the printed batch directory under stocking-mail/output.')
    manifest = json.loads(path.read_text())
    if manifest['demo'] is not False or manifest['shop'] != SHOP or not manifest['orders']:
        raise Review('Fulfillment requires a nonempty live-order manifest for this shop. Demo labels are for printing only.')
    receipts = [receipt_path(row) for row in manifest['orders']]
    if len(set(receipts)) != len(receipts):
        raise Review('The manifest lists an order more than once.')
    return manifest['orders']


def dispatch(call, rows, batch, *, confirm_mailed):
    completed = skipped = 0
    for row in rows:
        # Shared across batches on this workstation. Acquire before sending anything.
        receipt = receipt_path(row)
        if receipt.exists():
            state = json.loads(receipt.read_text())
            if state.get('fulfillment') and state.get('batch') == batch.name:
                skipped += 1
                continue
            raise Review(f"{row['name']}: reconcile existing dispatch record in Shopify before continuing.")
        order = read_order(call, row['id'], eligible=is_mailable_order)
        if order and not order['canNotifyCustomer']:
            raise Review(f"{row['name']}: check the customer notification address before dispatch.")
        fresh = mailing(order)
        if not fresh or fresh != row:
            raise Review(f"{row['name']}: order changed; set envelope aside and regenerate the remaining batch.")
        if not confirm_mailed:
            completed += 1
            continue
        pending = {'batch': batch.name, 'order': row['id']}
        with receipt.open('x') as f:
            json.dump(pending, f)
            f.flush()
            os.fsync(f.fileno())
        result = call(CREATE, {'fulfillment': {'notifyCustomer': True,
                                               'lineItemsByFulfillmentOrder': [fresh['group']]}})['fulfillmentCreate']
        if result['userErrors'] or not result['fulfillment']:
            raise Review(f"{row['name']}: Shopify rejected the fulfillment. Reconcile the dispatch record in Admin.")
        updated = receipt.with_suffix('.tmp')
        updated.write_text(json.dumps({**pending, 'fulfillment': result['fulfillment']['id']}))
        updated.replace(receipt)
        print(f"{row['name']}: sticker fulfillment recorded")
        completed += 1
    action = 'fulfilled' if confirm_mailed else 'ready to fulfill'
    print(f'{batch.name}: {completed} {action}, {skipped} previously fulfilled, {len(rows)} manifest orders.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest', type=Path, help='Exact manifest.json printed by print.py.')
    add_auth_arguments(parser)
    parser.add_argument('--confirm-mailed', action='store_true',
                        help='Create sticker fulfillments and notify customers. Omit to check only.')
    args = parser.parse_args()
    os.umask(0o077)
    path = args.manifest.resolve()
    rows = load_manifest(path)
    call = shopify_call(args.client_credentials)
    before = outstanding_orders(call)
    print(f'Orders left to be fulfilled before this batch: {len(before)}')
    if not args.confirm_mailed:
        dispatch(call, rows, path.parent, confirm_mailed=False)
        return

    in_batch = sum(row['id'] in before for row in rows)
    print(f'{path.parent.name}: {len(rows)} manifest orders, {in_batch} currently outstanding.')
    try:
        answer = input('Fulfill the mailed sticker packs and notify customers? [y/N] ')
    except EOFError:
        answer = ''
    if answer.strip().lower() not in {'y', 'yes'}:
        print('Cancelled before fulfillment.')
        return
    finished = False
    try:
        dispatch(call, rows, path.parent, confirm_mailed=True)
        finished = True
    finally:
        # A stopped run may already have fulfilled part of the manifest.
        try:
            remaining = len(outstanding_orders(call))
        except (ValueError, KeyError, OSError, RuntimeError, http.client.HTTPException) as error:
            print(f'Orders left to be fulfilled after this batch: unavailable ({error})', file=sys.stderr)
            if finished:
                raise
        else:
            print(f'Orders left to be fulfilled after this batch: {remaining}')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, RuntimeError, http.client.HTTPException) as error:
        sys.exit(str(error))
