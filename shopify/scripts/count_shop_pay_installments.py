"""Count Flat Girl orders paid using Shop Pay Installments."""

import argparse
import http.client

from shopify_admin import access_token, add_auth_arguments, graphql

SCOPES = "{ currentAppInstallation { accessScopes { handle } } }"
ORDERS = """
query InstallmentsReport($filter: String) {
  orders(first: 50, sortKey: ID, reverse: true, query: $filter) {
    nodes {
      legacyResourceId
      test
      transactions {
        kind
        status
        test
        gateway
        paymentDetails { __typename }
        parentTransaction { gateway paymentDetails { __typename } }
      }
    }
    pageInfo { hasNextPage }
  }
}
"""


def is_installments(transaction):
    details = transaction["paymentDetails"] or {}
    return (details.get("__typename") == "ShopPayInstallmentsPaymentDetails"
            or transaction["gateway"] == "shopify_installments")


def paid_with_installments(transaction):
    if transaction["test"] or transaction["status"] != "SUCCESS":
        return False
    if transaction["kind"] not in {"SALE", "CAPTURE"}:
        return False
    # A capture can carry the payment details on its original authorization.
    parent = transaction["parentTransaction"]
    return is_installments(transaction) or (
        transaction["kind"] == "CAPTURE" and parent is not None and is_installments(parent)
    )


def report(token):
    installation = graphql(token, SCOPES)["currentAppInstallation"]
    scopes = {scope["handle"] for scope in installation["accessScopes"]}
    if scopes.isdisjoint({"read_orders", "write_orders"}):
        raise RuntimeError("Grant the installed app read_orders access and rerun.")
    coverage = ("All available order history" if "read_all_orders" in scopes else
                "Last 60 days only (app lacks read_all_orders)")

    total = matches = 0
    before_id = None
    while True:
        # Start a new ID range per page so the API's connection depth limit
        # doesn't truncate large shops. Descending IDs also exclude new arrivals.
        order_filter = f"id:<{before_id}" if before_id is not None else None
        page = graphql(token, ORDERS, {"filter": order_filter})["orders"]
        for order in page["nodes"]:
            order_id = int(order["legacyResourceId"])
            if before_id is not None and order_id >= before_id:
                raise RuntimeError("Shopify returned orders outside the requested ID range.")
            before_id = order_id
            if not order["test"]:
                total += 1
                matches += any(paid_with_installments(t) for t in order["transactions"])
        if not page["pageInfo"]["hasNextPage"]:
            break
        if not page["nodes"]:
            raise RuntimeError("Shopify returned an empty page with more orders pending.")

    print(f"Coverage: {coverage}")
    print(f"Shop Pay Installments orders: {matches:,} of {total:,} non-test orders")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    add_auth_arguments(parser)
    args = parser.parse_args()
    try:
        report(access_token(args.client_credentials))
    except (RuntimeError, OSError, http.client.HTTPException, ValueError, KeyError) as error:
        parser.exit(1, f"Report failed: {error}\n")


if __name__ == "__main__":
    main()
