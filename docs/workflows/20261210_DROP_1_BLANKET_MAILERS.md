# Split Drop 1 blanket orders for individual mailers

**Live status, December 10, 2026.** The local pilot receipt records two verified
one-blanket fulfillment orders for #1409. The four-blanket check on #1398 and
the bulk run are pending.

The packing team uses one soft mailer per blanket. Every outstanding unit on
a `drop_1` order is a blanket. The script splits Shopify fulfillment orders so
each outstanding unit can be shipped separately. Shipping labels, dispatch and
customer notifications are separate packing steps.

## Access

Run from the repository root. Use the store's Shopify app credentials at the
hidden prompts, or append `--admin-access-token` to use an Admin API token.
The app needs order read access and `write_merchant_managed_fulfillment_orders`
for merchant-managed locations (or `write_third_party_fulfillment_orders` for
third-party locations). The user needs permission to fulfill and ship orders.
The preview prints the app's history coverage. Include `read_all_orders` if
Drop 1 includes orders older than 60 days.
[Shopify split API](https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/fulfillmentOrderSplit)

## Run and verify

1. Preview **#1409 only** with `python3 shopify/scripts/split_drop_1.py`. Check
   its outstanding blanket count against Shopify Admin.
2. Apply the pilot with `python3 shopify/scripts/split_drop_1.py --apply`.
   Open #1409 in Shopify Admin and confirm one outstanding blanket per
   fulfillment order. The script records its verified count in
   `shopify/.local/split-drop-1-1409.json`. If #1409 has fewer than two
   outstanding blankets, the script reports it for review.
3. Run `python3 shopify/scripts/split_drop_1.py --order 1398 --expect-units 4 --apply`
   for #1398 only. The script checks for four outstanding blankets before the
   first split and verifies four one-blanket fulfillment orders on completion.
4. Preview the rest with `python3 shopify/scripts/split_drop_1.py --all-drop-1`.
   Check the scope and any orders flagged for review.
5. Run `python3 shopify/scripts/split_drop_1.py --all-drop-1 --apply` from
   the checkout containing the pilot receipt. Run the bulk preview again.
   Each eligible order should show zero splits needed. Resolve any orders
   flagged for review before recording completion.

## Recovery

If interrupted, repeat the preview. The script reads current quantities and
group IDs after every split. A rerun completes the outstanding splits and
skips groups already holding one blanket. If Shopify reports inaccessible
quantities or an unsupported split, inspect that order's location, quantities
and available fulfillment actions in Admin.
