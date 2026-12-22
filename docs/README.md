# Documentation

All project documentation lives here. Commands in these guides run from the
repository root, even when the guide is inside `docs/workflows/`.

## Development and operations

| Guide | Use it for |
| --- | --- |
| [Development](DEVELOPMENT.md) | Local setup, frontend checks, images, and previews |
| [Infrastructure diagram](INFRASTRUCTURE.md) | Mermaid overview of services, storage and access paths |
| [AWS hosting](HOSTING.md) | Infrastructure layout and AWS tooling |
| [Access](ACCESS.md) | Profiles, permissions, and operator setup |
| [Deployment](DEPLOYMENT.md) | Publishing, verification, and rollback |
| [Images](IMAGES.md) | Image imports, variants, and source recovery |
| [Signup](SIGNUP.md) | Turnstile, Brevo, and signup operations |
| [Shopify](SHOPIFY.md) | Local product/cart proof and manual test checkout |
| [Meta](META.md) | Event delivery, credentials, checks, and queue recovery |
| [Notifications](NOTIFICATIONS.md) | Subscriber owner alerts and failure handling |
| [Admin](ADMIN.md) | Dashboard, aggregate cache, and admin deployment |

## Manual workflows

Use the [workflow index](workflows/README.md) for tasks that require the
owner to enter secrets, change settings in external accounts, or perform
other hands-on steps.

## Plans and implementation history

Start with the [plans index](plans/README.md) and
[implementation roadmap](plans/IMPLEMENTATION-PLAN.md). Detailed plans and
historical evidence live together in `docs/plans/`.
These preserve decisions as recorded at the time; use the operational guides
for current behavior.

## Where new documentation belongs

- Keep reusable setup, commands, architecture, deployment and recovery guidance
  in the relevant operational guide.
- Keep implementation plans, rollout dependencies, pending checks and evidence
  in the relevant plan or handoff under `docs/plans/`. Routine deployments and
  deferred changes do not need their own workflow files.
- Create a [manual workflow](workflows/README.md) only when the owner must
  perform steps that existing documentation does not cover.
- Keep the repository-root README as a navigation entry point. Keep source and
  configuration in their existing directories.
