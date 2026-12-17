# Count Shop Pay Installments orders

1. Confirm the app is installed on `tepwtx-zw.myshopify.com` with `read_orders`. Add `read_all_orders` for a lifetime count. With standard order access, the report covers the last 60 days and labels that limit in its output. [Shopify order access scopes](https://shopify.dev/docs/api/usage/access-scopes#orders-permissions)
2. If your organization owns both the store and the app, open **Dev Dashboard → your app → Settings**. From the repository root, run the command below with Python 3.8 or newer. Paste the **Client ID** and **Client secret** at the two hidden prompts. The script exchanges them for a fresh Admin API access token and keeps it in memory. [Shopify client credentials guide](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens/client-credentials-grant)

   ```sh
   python3 shopify/scripts/count_shop_pay_installments.py
   ```

If you already have a current **Admin API access token** for this store, add `--admin-access-token` to the command and paste the token at the hidden prompt. HTTP 401 means Shopify rejected the credential before it could check order access. [Shopify HTTP status codes](https://shopify.dev/docs/api/usage/response-codes#401-unauthorized)

For unattended runs, the client credentials command reads `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET`. The direct-token command reads `SHOPIFY_ADMIN_ACCESS_TOKEN`.

The output gives the number of Shop Pay Installments orders and the total non-test orders scanned. Each order counts once if it had a successful installment sale or capture, even if it was later refunded or partly paid with another method. Authorizations alone, failed payments, and ordinary Shop Pay purchases do not qualify.

The report reads transaction payment details through the GraphQL Admin API. It checks the capture's parent authorization when present and recognizes the legacy `shopify_installments` gateway. [Shopify payment details](https://shopify.dev/docs/api/admin-graphql/2026-10/unions/PaymentDetails)

## Tag first-batch orders

From the repository root, run the following with an app that has `write_orders` access.

```sh
python3 shopify/scripts/tag_first_batch.py
```

The preview reconciles 27 entries to 25 distinct orders. Review the counts and enter
exactly `Y` or `y` to tag the orders missing `first_batch`. Any other answer cancels.

## Tag orders by drop

Run `python3 shopify/scripts/tag_drops.py` from the repository root. The preview
assigns `drop_1` through order #1459 and `drop_2` starting at #1460. Enter `y`
to apply the displayed additions. Existing tags are preserved, and reruns skip
orders that already have their assigned tag.

The app needs `write_orders`. Add `read_all_orders` to include orders older
than 60 days.

## Copy order drop tags to customers

After tagging the orders, run `python3 shopify/scripts/tag_customers_by_drop.py`.
Review the missing tags per customer and enter `y` to apply them. A customer
with orders tagged `drop_1` and `drop_2` receives both. Reruns add only missing
tags. The preview counts untagged orders and identifies drop-tagged orders
without a linked customer by order name.

The app needs `read_orders` or `write_orders`, plus `write_customers`. Include
`read_all_orders` for orders older than 60 days.

## Tag outstanding Drop 1 orders and customers

1. Run `python3 shopify/scripts/tag_drop_1_outstanding.py` from the repository
   root. Enter the Client ID and Client secret at the hidden prompts, or use
   `--admin-access-token`. Review the history coverage and proposed additions.
2. Run `python3 shopify/scripts/tag_drop_1_outstanding.py --apply` to add
   `drop_1_outstanding` to each qualifying order and its customer.

To check one example during the full preview, run
`python3 shopify/scripts/tag_drop_1_outstanding.py --explain 1456`.
If the tag search misses that order, the script looks it up separately
by number and keeps it out of the preview totals. This option is read-only.

Both records must already have `drop_1`. Partially fulfilled and partially
refunded orders count when items are still owed. The script skips test,
cancelled and fully refunded orders, plus orders with a
[chargeback status](https://shopify.dev/docs/api/admin-graphql/2026-10/queries/orders#argument-query-filter-chargeback_status)
or a dispute
[initiated as a chargeback](https://shopify.dev/docs/api/admin-graphql/2026-10/objects/OrderDisputeSummary).
It verifies each addition and skips existing tags on either record. Reruns
can finish interrupted updates. They never remove tags after fulfillment.

Preview requires order and customer read access. Applying requires
`write_orders` and `write_customers`. Include `read_all_orders` for orders
older than 60 days.

## Split Drop 1 blankets for packing

Use the [Drop 1 blanket mailer workflow](../docs/workflows/20261210_DROP_1_BLANKET_MAILERS.md)
to preview and verify the #1409 pilot before splitting the remaining tagged orders.
