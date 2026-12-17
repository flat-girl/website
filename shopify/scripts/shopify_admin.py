"""Shopify Admin API transport for Flat Girl scripts."""
from functools import partial
import getpass
import http.client
import json
import os
import sys
import time
from urllib.parse import urlencode


SHOP = "tepwtx-zw.myshopify.com"
API_PATH = "/admin/api/2026-10/graphql.json"


def credential(variable, label):
    value = os.environ.get(variable, "").strip()
    if not value and sys.stdin.isatty():
        value = getpass.getpass(f"{label} for {SHOP} (hidden): ").strip()
    if not value:
        raise RuntimeError(f"Set {variable} or enter {label} at the terminal prompt.")
    return value


def exchange_credentials():
    body = urlencode({
        "grant_type": "client_credentials",
        "client_id": credential("SHOPIFY_CLIENT_ID", "Client ID"),
        "client_secret": credential("SHOPIFY_CLIENT_SECRET", "Client secret"),
    })
    connection = http.client.HTTPSConnection(SHOP, timeout=45)
    try:
        connection.request("POST", "/admin/oauth/access_token", body,
                           {"Content-Type": "application/x-www-form-urlencoded"})
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError(
                f"Token request returned HTTP {response.status}. Check the Client ID and "
                f"Client secret and confirm the app is installed on {SHOP} and owned "
                "by the store's organization."
            )
        return json.load(response)["access_token"]
    finally:
        connection.close()


def graphql(token, query, variables=None):
    body = json.dumps({"query": query, "variables": variables or {}})
    headers = {"Content-Type": "application/json", "X-Shopify-Access-Token": token}
    for attempt in range(7):
        connection = http.client.HTTPSConnection(SHOP, timeout=45)
        try:
            connection.request("POST", API_PATH, body, headers)
            response = connection.getresponse()
            if response.status == 429:
                delay = float(response.getheader("Retry-After") or 2 ** attempt)
            elif response.status == 401:
                raise RuntimeError(
                    f"HTTP 401: Shopify rejected the Admin API access token for {SHOP}. "
                    "Check that your app is installed on this store and its credentials are current."
                )
            elif response.status != 200:
                raise RuntimeError(f"Shopify returned HTTP {response.status} {response.reason}.")
            else:
                result = json.load(response)
                errors = result.get("errors", [])
                if not errors:
                    return result["data"]
                if any(e.get("extensions", {}).get("code") != "THROTTLED" for e in errors):
                    raise RuntimeError("Shopify: " + " / ".join(e["message"] for e in errors))
                delay = 2 ** attempt
        finally:
            connection.close()
        if attempt < 6:
            time.sleep(max(1, delay))
    raise RuntimeError("Shopify kept throttling the request. Run it again in a minute.")


def add_auth_arguments(parser):
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--client-credentials', action='store_true',
                       help='Exchange the app client ID and secret for a token (default).')
    group.add_argument('--admin-access-token', dest='client_credentials', action='store_false',
                       help='Use SHOPIFY_ADMIN_ACCESS_TOKEN or enter a token at the hidden prompt.')
    parser.set_defaults(client_credentials=True)


def access_token(client_credentials=True):
    if client_credentials:
        return exchange_credentials()
    return credential('SHOPIFY_ADMIN_ACCESS_TOKEN', 'Admin API access token')


def shopify_call(client_credentials=True):
    return partial(graphql, access_token(client_credentials))


def iter_orders(call, query):
    after = None
    while True:
        page = call(query, {'after': after})['orders']
        yield from page['nodes']
        if not page['pageInfo']['hasNextPage']:
            return
        cursor = page['pageInfo']['endCursor']
        if not cursor or cursor == after:
            raise RuntimeError('Shopify returned an invalid pagination cursor.')
        after = cursor


ADD_ORDER_TAG = """mutation AddOrderTag($id: ID!, $tags: [String!]!) {
  tagsAdd(id: $id, tags: $tags) {
    node { id ... on Order { tags } }
    userErrors { message }
  }
}"""


def has_order_tag(order, tag):
    return any(existing.casefold() == tag.casefold() for existing in order['tags'])


def add_order_tag(call, order, tag):
    add_tags(call, ADD_ORDER_TAG, order['id'], [tag])


def add_tags(call, mutation, resource_id, tags):
    result = call(mutation, {'id': resource_id, 'tags': tags})['tagsAdd']
    if result['userErrors']:
        raise RuntimeError(' / '.join(error['message'] for error in result['userErrors']))
    updated = result['node']
    if updated and updated['id'] == resource_id:
        confirmed = {tag.casefold() for tag in updated['tags']}
        if all(tag.casefold() in confirmed for tag in tags):
            return
    raise RuntimeError(f"Shopify did not confirm {', '.join(tags)} on {resource_id}.")
