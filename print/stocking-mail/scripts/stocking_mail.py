"""Shared order eligibility and receipt paths for the stocking stuffer mailing."""
from collections import Counter
from dataclasses import dataclass
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'shopify' / 'scripts'))
from shopify_admin import SHOP, add_auth_arguments, has_order_tag, shopify_call

MAIL_DIR = Path(__file__).resolve().parents[1]
OUTPUT = MAIL_DIR / 'output'
PACK = 'gid://shopify/Product/15528208531732'
BLANKET = 'gid://shopify/Product/15491665297684'
# Counts need only product IDs and outstanding quantities, never mailing addresses.
PACK_LINES = 'nodes { product { id } unfulfilledQuantity } pageInfo { hasNextPage endCursor }'
LIST = """query Candidates($after: String) {
  orders(first: 25, after: $after, sortKey: CREATED_AT,
         query: "created_at:>=2026-11-24 financial_status:paid status:open") {
    nodes { id test closed cancelledAt displayFinancialStatus lineItems(first: 5) { PACK_LINES } }
    pageInfo { hasNextPage endCursor }
  }
}""".replace('PACK_LINES', PACK_LINES)
MORE_LINES = """query OutstandingLines($id: ID!, $after: String!) {
  order(id: $id) { lineItems(first: 100, after: $after) { PACK_LINES } }
}""".replace('PACK_LINES', PACK_LINES)
ORDER_ITEMS = 'nodes { id product { id } currentQuantity unfulfilledQuantity } pageInfo { hasNextPage endCursor }'
GROUP_ITEMS = 'nodes { id remainingQuantity lineItem { id } } pageInfo { hasNextPage endCursor }'
GROUP_FIELDS = '''nodes { id status requestStatus supportedActions { action } deliveryMethod { methodType }
  assignedLocation { name location { id } }
  destination { firstName lastName company address1 address2 city province zip countryCode }
  lineItems(first: 40) { GROUP_ITEMS }
} pageInfo { hasNextPage endCursor }'''.replace('GROUP_ITEMS', GROUP_ITEMS)
DETAIL = '''query MailingOrder($id: ID!) {
  order(id: $id) {
    id name tags test closed cancelledAt displayFinancialStatus canNotifyCustomer
    lineItems(first: 40) { ORDER_ITEMS }
    fulfillmentOrders(first: 5) { GROUP_FIELDS }
  }
}'''.replace('ORDER_ITEMS', ORDER_ITEMS).replace('GROUP_FIELDS', GROUP_FIELDS)
MORE_ORDER_ITEMS = '''query MailingItems($id: ID!, $after: String!) {
  order(id: $id) { lineItems(first: 100, after: $after) { ORDER_ITEMS } }
}'''.replace('ORDER_ITEMS', ORDER_ITEMS)
MORE_GROUPS = '''query MailingGroups($id: ID!, $after: String!) {
  order(id: $id) { fulfillmentOrders(first: 5, after: $after) { GROUP_FIELDS } }
}'''.replace('GROUP_FIELDS', GROUP_FIELDS)
MORE_GROUP_ITEMS = '''query MailingGroupItems($id: ID!, $after: String!) {
  fulfillmentOrder(id: $id) { lineItems(first: 100, after: $after) { GROUP_ITEMS } }
}'''.replace('GROUP_ITEMS', GROUP_ITEMS)
CREATE = '''mutation MailPack($fulfillment: FulfillmentInput!) {
  fulfillmentCreate(fulfillment: $fulfillment) {
    fulfillment { id totalQuantity trackingInfo { company number } }
    userErrors { field message }
  }
}'''
SPLIT = '''mutation SeparateStickers($splits: [FulfillmentOrderSplitInput!]!) {
  fulfillmentOrderSplit(fulfillmentOrderSplits: $splits) {
    fulfillmentOrderSplits { fulfillmentOrder { id } } userErrors { message }
  }
}'''
MERGE = '''mutation CombineStickers($inputs: [FulfillmentOrderMergeInput!]!) {
  fulfillmentOrderMerge(fulfillmentOrderMergeInputs: $inputs) {
    fulfillmentOrderMerges { fulfillmentOrder { id } } userErrors { message }
  }
}'''


class Review(ValueError):
    """Order needs individual attention before mailing."""


def complete(connection):
    if connection['pageInfo']['hasNextPage']:
        raise Review('large or split order; inspect all lines in Admin')
    return connection['nodes']


def address_lines(address):
    a = {k: ' '.join((v or '').split()) for k, v in (address or {}).items()}
    if a.get('countryCode') != 'US':
        raise Review('missing or non-US destination')
    name = ' '.join(filter(None, (a['firstName'], a['lastName'])))
    if not ((name or a['company']) and a['address1'] and a['city'] and a['province']
            and re.fullmatch(r'[0-9]{5}(-[0-9]{4})?', a['zip'])):
        raise Review('incomplete mailing address')
    return list(filter(None, [name, a['company'], a['address1'], a['address2'],
                              f"{a['city']}, {a['province']} {a['zip']}"]))


def next_cursor(connection, previous):
    info = connection['pageInfo']
    if not info['hasNextPage']:
        return None
    cursor = info['endCursor']
    if not cursor or cursor == previous:
        raise RuntimeError('Shopify returned an invalid page cursor.')
    return cursor


def is_open_paid_order(order):
    return (order and not order['test'] and not order['closed'] and not order['cancelledAt']
            and order['displayFinancialStatus'] == 'PAID')


def is_mailable_order(order):
    if is_open_paid_order(order):
        return True
    return (order and not order['test'] and not order['closed'] and not order['cancelledAt']
            and order['displayFinancialStatus'] == 'PARTIALLY_REFUNDED' and has_order_tag(order, 'drop_2'))


def outstanding_orders(call):
    """Map each outstanding sticker order to its remaining pack count, oldest first."""
    outstanding = {}
    after = None
    while True:
        page = call(LIST, {'after': after})['orders']
        for order in page['nodes']:
            if not is_open_paid_order(order):
                continue
            lines = order['lineItems']
            line_cursor = None
            quantity = 0
            while True:
                quantity += sum(i['unfulfilledQuantity'] for i in lines['nodes']
                                if (i['product'] or {}).get('id') == PACK)
                line_cursor = next_cursor(lines, line_cursor)
                if line_cursor is None:
                    break
                current = call(MORE_LINES, {'id': order['id'], 'after': line_cursor})['order']
                if not current:
                    quantity = 0
                    break
                lines = current['lineItems']
            if quantity:
                outstanding[order['id']] = quantity
        after = next_cursor(page, after)
        if after is None:
            return outstanding


def read_order(call, order_id, *, eligible=is_open_paid_order):
    order = call(DETAIL, {'id': order_id})['order']
    if not order or not eligible(order):
        return None

    def read_pages(parent, field, query, resource):
        connection = parent[field]
        after = None
        while (after := next_cursor(connection, after)) is not None:
            page = call(query, {'id': parent['id'], 'after': after})[resource]
            if not page:
                raise Review('Order changed during pagination. Check it in Shopify.')
            connection = page[field]
            parent[field]['nodes'].extend(connection['nodes'])
        parent[field]['pageInfo'] = connection['pageInfo']

    read_pages(order, 'lineItems', MORE_ORDER_ITEMS, 'order')
    read_pages(order, 'fulfillmentOrders', MORE_GROUPS, 'order')
    for group in order['fulfillmentOrders']['nodes']:
        read_pages(group, 'lineItems', MORE_GROUP_ITEMS, 'fulfillmentOrder')
    return order


@dataclass
class StickerGroups:
    sources: list
    groups: list
    sticker_quantities: dict
    other_groups: list
    mixed: bool

    @property
    def separate(self):
        return len(self.groups) == 1 and not self.mixed


def inspect_sticker_groups(order):
    """Account for remaining stickers by order line and all other items by parcel."""
    packs = {i['id']: i['unfulfilledQuantity'] for i in complete(order['lineItems'])
             if (i['product'] or {}).get('id') == PACK and i['unfulfilledQuantity'] > 0}
    if not packs:
        return None
    visible = Counter()
    groups = []
    other_groups = []
    mixed = False
    sources = []
    for fo in complete(order['fulfillmentOrders']):
        if fo['status'] in {'CLOSED', 'CANCELLED'}:
            continue
        lines = []
        others = Counter()
        for line in complete(fo['lineItems']):
            item_id = line['lineItem']['id']
            quantity = line['remainingQuantity']
            if quantity <= 0:
                continue
            if item_id in packs:
                visible[item_id] += quantity
                lines.append({'id': line['id'], 'quantity': quantity})
            else:
                others[item_id] += quantity
        if others:
            other_groups.append(sorted(others.items()))
        if not lines:
            continue
        sources.append(fo)
        groups.append({'fulfillmentOrderId': fo['id'], 'fulfillmentOrderLineItems': lines})
        mixed |= bool(others)
    if visible != packs:
        raise Review('visible sticker quantities disagree with the order')
    return StickerGroups(sources, groups, packs, sorted(other_groups), mixed)


@dataclass
class StickerPlan:
    envelope: dict
    layout: StickerGroups
    location_id: str

    def row(self):
        if len(self.layout.groups) != 1:
            raise Review('Prepare this order to combine its sticker packs before dispatch.')
        return {**self.envelope, 'group': self.layout.groups[0]}


def sticker_plan(order, *, for_print=False):
    if not is_mailable_order(order):
        return None
    layout = inspect_sticker_groups(order)
    if not layout:
        return None
    address = location = location_id = None
    for fo in layout.sources:
        if for_print and fo['status'] == 'IN_PROGRESS':
            raise Review('work has already started on this sticker fulfillment order')
        if (fo['status'] not in {'OPEN', 'IN_PROGRESS'} or fo['requestStatus'] != 'UNSUBMITTED'
                or (fo['deliveryMethod'] or {}).get('methodType') != 'SHIPPING'):
            raise Review('check fulfillment hold, assignment or delivery method')
        destination = address_lines(fo['destination'])
        assigned = fo['assignedLocation']
        if not assigned['location']:
            raise Review('sticker fulfillment location is unavailable')
        assigned_id = assigned['location']['id']
        if location_id is not None and (location_id != assigned_id or address != destination):
            raise Review('sticker packs have different shipping locations or destinations')
        address, location, location_id = destination, assigned['name'], assigned_id
    envelope = {'id': order['id'], 'name': order['name'], 'quantity': sum(layout.sticker_quantities.values()),
                'address': address, 'location': location}
    return StickerPlan(envelope, layout, location_id)


def mailing(order):
    plan = sticker_plan(order)
    return plan.row() if plan else None


def apply_sticker_groups(call, layout):
    if layout.separate:
        return
    if len(layout.groups) == 1:
        result = call(SPLIT, {'splits': layout.groups})['fulfillmentOrderSplit']
    else:
        result = call(MERGE, {'inputs': [{'mergeIntents': layout.groups}]})['fulfillmentOrderMerge']
    if result['userErrors']:
        raise Review('Shopify could not group stickers: '
                     + ' / '.join(error['message'] for error in result['userErrors']))


def verified_sticker_groups(before, after):
    return (after is not None and after.separate and after.sticker_quantities == before.sticker_quantities
            and after.other_groups == before.other_groups)


def group_stickers(call, plan):
    if plan.layout.separate:
        return plan.row()
    apply_sticker_groups(call, plan.layout)
    name = plan.envelope['name']
    fresh = sticker_plan(read_order(call, plan.envelope['id']), for_print=True)
    if (not fresh or not verified_sticker_groups(plan.layout, fresh.layout) or fresh.envelope != plan.envelope
            or fresh.location_id != plan.location_id):
        raise RuntimeError(f'{name}: unexpected grouping after Shopify update. Inspect the order before mailing.')
    return fresh.row()


def receipt_path(row):
    match = re.fullmatch(r'gid://shopify/Order/([0-9]+)', row['id'])
    if not match:
        raise ValueError('Invalid order ID in batch.')
    return OUTPUT / f'dispatch-{match[1]}.json'


if __name__ == '__main__':
    raise SystemExit('Run print.py to generate a batch, fulfill.py with its manifest to fulfill it, '
                     'or generate_return_address.py for return labels.')
