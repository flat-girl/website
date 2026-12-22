# Plans and implementation history

Start with the [implementation roadmap](IMPLEMENTATION-PLAN.md).

The [Flatspace integration plan](flatspace-integration-plan.md) covers four
milestones. [M1 — storefront and submission dialog](flatspace-m1-plan.md) is
complete. [M2 — cloud API and local storefront](flatspace-m2-plan.md)
is deployed to beta. [M3 — admin panel and moderation](flatspace-m3-plan.md)
is implemented locally. The beta service update and authenticated walkthrough are pending.
M4 covers hosted beta and production release.

For ecommerce work, use the [Shopify integration plan](shopify-integration-plan.md).
Its next session is local storefront UI with mocks, followed by separately scoped
backend, signup, beta verification, domains, attribution, and launch sessions.

| Plan | Scope |
| --- | --- |
| [Meta sales dataset](meta-sales-dataset-plan.md) | Move website events to the active ads' dataset; add admin view sources; verify Shopify attribution and preserve waitlist tracking |
| [Milestone 1](milestone-1-plan.md) | Static site and image carousel |
| [Milestone 2](milestone-2-plan.md) | AWS hosting and deployment |
| [Milestone 3](milestone-3-plan.md) | Turnstile and Brevo signup |
| [Milestone 4](milestone-4-plan.md) | Meta Conversions API |
| [Admin](admin-plan.md) | Dashboard and persistent rollups |
| [Shopify integration](shopify-integration-plan.md) | Local UI first, commerce API, sold-out Brevo list, beta, domains, attribution, and launch |

Plans preserve decisions and evidence as recorded at the time. Use the
[operational guides](../README.md) for current behavior and
[manual workflows](../workflows/README.md) for steps that require the owner.

New project plans belong in this directory. Commands run from the repository root.
