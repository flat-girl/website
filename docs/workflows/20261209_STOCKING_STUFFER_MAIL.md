# Stocking stuffer Christmas mailing

Start with two demo labels. The store sells the stocking pack as product `15528208531732` (storefront variant `68279777100052`). The sticker pack travels by stamped envelope. The blanket ships separately after Christmas.

## Group stickers for all Drop 2 orders

Run this standalone script from the repository root to preview every visible order tagged `drop_2`. It reads the current Shopify fulfillment orders and considers all outstanding sticker quantities, including orders with several packs. It skips cancelled and test orders. It operates independently of local mailing batches.

```sh
uv run --project tools python print/stocking-mail/scripts/group_drop_2_stickers.py
```

Apply the grouping with the same app access used for live sticker preparation below. For orders older than Shopify’s standard 60-day access window, the app also needs `read_all_orders`.

```sh
uv run --project tools python print/stocking-mail/scripts/group_drop_2_stickers.py --apply
```

A mixed fulfillment order gets a sticker-only split. Sticker lines spread across compatible open fulfillment orders are merged into one. Both operations specify only sticker line IDs and remaining quantities. Each change is verified against the original sticker quantities, routing and parcel contents for all other items. An order already holding all stickers together in a separate fulfillment order is skipped. This step leaves stickers awaiting shipment and sends no shipping confirmation. [Shopify split](https://shopify.dev/docs/api/admin-graphql/latest/mutations/fulfillmentOrderSplit) · [Shopify merge](https://shopify.dev/docs/api/admin-graphql/latest/mutations/fulfillmentOrderMerge)

After an interruption, rerun the preview to see which orders still need grouping. Resolve any orders marked for review in Admin. A completed run followed by a preview should show zero proposed changes for the orders just processed. Live bulk execution is pending.

## Print Drop 2 in six quantity passes

After grouping the stickers in Shopify, run the following from the repository root. The command authenticates once and scans all tagged orders, including refunded and archived orders.

```sh
uv run --project tools python print/stocking-mail/scripts/print.py --drop-2-by-quantity
```

The five mailing passes use exactly 5, 4, 3, 2 and 1 outstanding sticker packs per order, in that order. Each nonempty quantity produces one batch with all its eligible envelopes. This mode reads live grouping, skips orders already reserved in saved batches, and reports any orders that still need grouping. The ordinary print command still defaults to one pack per order and at most 50 envelopes.

The sixth pass writes `print/stocking-mail/output/drop-2-no-sticker-pack.csv` with order numbers, financial statuses and reasons. It includes fully refunded orders and orders with no retained sticker units. Already-shipped stickers by themselves do not qualify. The terminal reports observed counts and highlights any difference from the expected zero four-pack orders and one zero-pack order. The four-pack count includes previously prepared orders still outstanding in Shopify. [Shopify line item quantities](https://shopify.dev/docs/api/admin-graphql/latest/objects/LineItem)

## Each mailing batch

1. **Print.** By default, `print.py` prepares up to 50 orders with exactly one sticker pack remaining. Each selected order gets one open sticker fulfillment order and one envelope. Add `--packs-per-order 2` to select orders with exactly two sticker packs still owed. Open `recipients.pdf` and match each envelope to its row in `packing.csv`.
2. **Fulfill.** When the Drop 2 sticker mailing is ready, use the [store-wide Drop 2 sticker command](#fulfill-drop-2-stickers-with-usps). Send the customer update separately through Messaging.

## Rehearse with two sample envelopes

From the repository root, run the following. The command creates a new private batch directory containing `recipients.pdf`, `packing.csv` and a batch manifest. Each PDF page corresponds to the same numbered row in the packing list. Each demo envelope contains one pack by default.

```sh
uv run --project tools python print/stocking-mail/scripts/print.py --demo --limit 2
```

Load DK-1201 into the QL-1110NWBc. On a Mac, connect the printer by USB to configure **Brother Printer Setting Tool → Advanced → Cut Settings → Cut at End** and apply the setting. Choose **OFF** if you also want to leave the last label attached. Open the PDF in Preview. Choose the Brother printer, **DK-1201 / 29 × 90 mm**, actual size (100%), one copy, all pages in one print job. Make sure any per-job cutter option agrees with the device setting. Verify both labels are upright, legible and on one strip of backing. The PDF sets page geometry. The printer and job settings operate the cutter. [Brother cutter settings for this model](https://support.brother.com/g/b/faqend.aspx?c=us&faqid=faqp00100080_004&lang=en&prod=lpql1110nwbeus) · [Brother DK-1201 dimensions](https://support.brother.com/g/b/colist.aspx?c=ca&cao=roll&lang=en&prod=lpql800eus)

## Generate the return-address PDF

Edit `RETURN_ADDRESS` at the top of [generate_return_address.py](../../print/stocking-mail/scripts/generate_return_address.py). Put the suite on its own line. Run the generator from the repository root.

```sh
uv run --project tools python print/stocking-mail/scripts/generate_return_address.py
```

The script writes 400 labels to `print/stocking-mail/output/return-address.pdf`. Print page 1 as a proof, then print one copy of the full PDF for a fresh roll.

## Prepare an open sticker fulfillment order and print its labels

1. Use the installed app for `tepwtx-zw.myshopify.com` with order, product, location and merchant-managed fulfillment order read access, plus `write_merchant_managed_fulfillment_orders`. The operator needs fulfill-and-ship permission and the app needs access to the mailing name and address. Approve updated scopes if needed. [Shopify split permissions](https://shopify.dev/docs/api/admin-graphql/latest/mutations/fulfillmentOrderSplit) · [Shopify location access](https://shopify.dev/docs/api/admin-graphql/latest/objects/Location)
2. Run the command below from the repository root. Enter the app client ID and secret at the hidden prompts. You can also use a store-issued Admin token with `--admin-access-token`. Add `--limit 1` for a one-envelope batch or `--packs-per-order 2` for orders with exactly two packs.
3. Open the batch’s `recipients.pdf` and `packing.csv`. Match each envelope to its packing row. In Shopify, verify that all outstanding sticker packs for the order occupy one unshipped group and that each blanket box or mailer still contains its original quantities.

```sh
uv run --project tools python print/stocking-mail/scripts/print.py
```

The script scans open, paid orders from the November 24 drop, oldest first. It reuses a sticker-only group, splits stickers out of a mixed group, or merges sticker lines from several compatible groups. Only sticker line IDs and quantities go into the mutation. After a split or merge it rereads Shopify and verifies sticker quantities, shipping destination, location and the grouping of other items. Orders on hold, with incompatible destinations or locations, or with incomplete addresses go to review. Printing leaves the sticker packs open until mail handoff. [Shopify split](https://shopify.dev/docs/api/admin-graphql/latest/mutations/fulfillmentOrderSplit) · [Shopify merge](https://shopify.dev/docs/api/admin-graphql/latest/mutations/fulfillmentOrderMerge)

Keep each new batch directory under `print/stocking-mail/output/` on the mailing workstation until fulfillment is reconciled. The saved manifest reserves its Shopify order IDs across successive print runs on that workstation. Demo batches and manifests created before this change do not reserve orders. Use the saved PDF to reprint labels. If preparation stops before a manifest is published, rerun the command. It checks the current groups and reuses completed splits. Check that multi-pack envelopes have suitable postage.

## Fulfill Drop 2 stickers with USPS

Preview all visible orders tagged `drop_2` directly in Shopify. The command prints the outstanding sticker quantities per order and the total across the drop.

```sh
uv run --project tools python print/stocking-mail/scripts/fulfill_stickers_usps.py
```

Apply the same store-wide selection with this command. The flag authorizes the changes immediately.

```sh
uv run --project tools python print/stocking-mail/scripts/fulfill_stickers_usps.py --apply
```

Each fulfillment specifies only the remaining Stocking Stuffer Pack line IDs and quantities in its Shopify fulfillment order. It requests USPS, leaves the tracking number blank and disables Shopify’s customer notification. It verifies the quantity Shopify created. If Shopify returns no carrier, it reports that and continues. An unexpected carrier, tracking number or quantity stops the run. Send the email separately through Messaging. Test, cancelled and fully refunded orders are skipped, as are orders with no outstanding sticker packs. [Shopify fulfillmentCreate](https://shopify.dev/docs/api/admin-graphql/latest/mutations/fulfillmentCreate) · [Shopify tracking fields](https://shopify.dev/docs/api/admin-graphql/latest/input-objects/FulfillmentTrackingInput)

Order #1922 shows the expected mixed-order result. The Stocking Stuffer Pack appears under **Fulfilled**, the blanket under **Unfulfilled**, and the order under **Partially fulfilled**. If a run stops, inspect the reported order in Shopify and rerun the preview. It reads the current remaining quantities, including any changes made during the previous run.

**Status, December 9, 2026.** Verified the page count, 90 × 29 mm dimensions and address text bounds on the two-page demo and all 400 example return labels. Offline regression tests passed for order selection, pack-only payloads, stale addresses and retry handling. Physical print, confirmed sender, store access, live read-only comparison, template installation, internal email and first customer dispatch were pending at that time.

**December 15 update.** Offline tests cover sticker-only splits and merges, preserving blanket quantities per group, retrying interrupted preparation, and skipping newly prepared orders across print runs. Live Shopify grouping and dispatch verification are pending.

**Silent dispatch, December 15.** The live run created fulfillment `7430183518484` on #1460 before the original carrier check stopped the scan. The remainder of that run was not processed. A rerun checks Shopify for outstanding stickers on each order.
