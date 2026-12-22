# Migration and recovery workflows

**One-off deployment instructions are migration workflows, including rollouts
prepared during an implementation session but not yet executed.** Keep their
ordered commands here; operational guides and plan handoffs link to them.

One-time procedures live in `YYYYMMDD_NAME.md` files. Dates identify the original
rollout or incident, not the date a document was moved. Commands run from the
repository root. Put one-off scripts in `scripts/YYYYMMDD_name.py` and link them
from the matching dated workflow. Read the recorded status and prerequisites before using a
historical procedure, especially one containing cleanup commands.

| Date | Workflow |
| --- | --- |
| 2026-12-21 | [Flatspace M2 — beta rollout complete, remaining checks in M3](20261221_FLATSPACE_M2.md) |
| 2026-12-10 | [Drop 1 blanket mailers — #1398 check and bulk split pending](20261210_DROP_1_BLANKET_MAILERS.md) |
| 2026-12-09 | [Stocking stuffer mailing and return labels — physical and Shopify rehearsals pending](20261209_STOCKING_STUFFER_MAIL.md) |
| 2026-11-24 | [Stocking Stuffer Pack and Drop 2 launch — shared image privacy update, S3 uploads and beta publication pending](20261124_STOCKING_STUFFER_DROP.md) |
| 2026-11-18 | [View source attribution in admin — implementation and rollout pending](20261118_VIEW_SOURCE_ATTRIBUTION.md) |
| 2026-11-18 | [Meta sales dataset migration — implementation and rollout pending](20261118_META_SALES_DATASET_MIGRATION.md) |
| 2026-11-17 | [Shopify inventory shortcoming documented — custom check required; implementation pending](20261117_SHOPIFY_THEME_DATA_PROOF.md) |
| 2026-11-16 | [Shopify checkout domain — setup reported; compatible publication pending](20261116_SHOPIFY_BRANDED_DOMAINS.md) |
| 2026-11-16 | [Storefront SEO launch — prepared; publication pending](20261116_STOREFRONT_SEO_LAUNCH.md) |
| 2026-11-16 | [Beta Shopify commerce migration — running per owner; verification record pending](20261116_BETA_SHOPIFY_COMMERCE_MIGRATION.md) |
| 2026-11-14 | [KMS usage reduction](20261114_KMS_USAGE_REDUCTION.md) |
| 2026-11-10 | [Subscriber owner-notification cutover](20261110_SUBSCRIBER_NOTIFICATION_CUTOVER.md) |
| 2026-11-08 | [Admin incremental refresh](20261108_ADMIN_INCREMENTAL_REFRESH.md) |
| 2026-11-06 | [Shared beta/production edge migration](20261106_SHARED_EDGE_MIGRATION.md) |
| 2026-11-06 | [Meta delivery fixes](20261106_META_DELIVERY_FIXES.md) |
| 2026-11-06 | [Production routing-version recovery](20261106_PRODUCTION_ROUTING_VERSION_RECOVERY.md) |
| 2026-11-05 | [Initial beta signup tagging recovery](20261105_BETA_SIGNUP_TAGGING_RECOVERY.md) |

Routine deployments, regression tests, secret changes, and troubleshooting stay
in the [operational guides](../README.md). Do not create a dated migration for
each ordinary use of those commands.
