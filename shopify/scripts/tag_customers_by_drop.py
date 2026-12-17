"""Copy drop_1 and drop_2 from Shopify orders to their customers."""
import argparse
from http.client import HTTPException

from shopify_admin import SHOP, add_auth_arguments, add_tags, iter_orders, shopify_call


DROP_TAGS = {'drop_1', 'drop_2'}
SCOPES = "{ currentAppInstallation { accessScopes { handle } } }"
ORDERS = """query CustomerDropOrders($after: String) {
  orders(first: 100, sortKey: ID, reverse: true, after: $after) {
    nodes { name tags customer { id tags } }
    pageInfo { hasNextPage endCursor }
  }
}"""
ADD_CUSTOMER_TAGS = """mutation AddCustomerDropTags($id: ID!, $tags: [String!]!) {
  tagsAdd(id: $id, tags: $tags) {
    node { id ... on Customer { tags } }
    userErrors { message }
  }
}"""


def drop_tags(record):
    return DROP_TAGS.intersection(tag.casefold() for tag in record['tags'])


def run(call):
    scopes = {scope['handle'] for scope in call(SCOPES)['currentAppInstallation']['accessScopes']}
    if scopes.isdisjoint({'read_orders', 'write_orders'}) or 'write_customers' not in scopes:
        raise RuntimeError('The app needs order access (read_orders or write_orders) and write_customers.')
    coverage = 'all order history' if 'read_all_orders' in scopes else 'last 60 days only'
    print(f'{SHOP} — scanning {coverage}.')

    missing_by_customer = {}
    untagged = unlinked = 0
    for order in iter_orders(call, ORDERS):
        tags = drop_tags(order)
        if not tags:
            untagged += 1
            continue
        customer = order['customer']
        if customer is None:
            print(f"{order['name']}: skipped (no linked customer).")
            unlinked += 1
            continue
        missing = missing_by_customer.setdefault(customer['id'], set())
        missing.update(tags - drop_tags(customer))

    pending = [(customer_id, sorted(tags)) for customer_id, tags in missing_by_customer.items() if tags]
    for customer_id, tags in pending:
        print(f"{customer_id}: add {', '.join(tags)}")
    print(f'{len(pending)} customers to update, {len(missing_by_customer) - len(pending)} already tagged.')
    print(f'{untagged} orders without drop tags, {unlinked} drop-tagged orders without a linked customer.')
    if not pending:
        return
    try:
        answer = input(f'Add the displayed tags to {len(pending)} customers? [y/N] ')
    except EOFError:
        answer = ''
    if answer not in ('y', 'Y'):
        print('Cancelled.')
        return

    for index, (customer_id, tags) in enumerate(pending):
        try:
            add_tags(call, ADD_CUSTOMER_TAGS, customer_id, tags)
        except (RuntimeError, OSError, HTTPException, ValueError, KeyError) as error:
            raise RuntimeError(
                f'Stopped at {customer_id} after {index} confirmed updates. '
                f'Rerun to check current tags and finish. {error}'
            ) from error
        print(f"{customer_id}: confirmed {', '.join(tags)}", flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    add_auth_arguments(parser)
    args = parser.parse_args()
    try:
        run(shopify_call(args.client_credentials))
    except (RuntimeError, OSError, HTTPException, ValueError, KeyError) as error:
        parser.exit(1, f'{error}\n')
