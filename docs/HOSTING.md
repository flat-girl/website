# Flat Girl AWS hosting

Infrastructure and deployment tooling for hosting, signup, Meta event delivery, and the admin dashboard. Hosting and
signup were deployed by the user. Start with [access setup](ACCESS.md), then follow
[deployment](DEPLOYMENT.md). [Signup](SIGNUP.md) covers the live notification
services; [Images](IMAGES.md) describes source recovery and the shared CDN.

Run `make help` to list the operator commands. The root Makefile calls the Python
tools through uv; there are no shell-wrapper scripts. AWS targets require an
explicit `PROFILE`, and site targets also require `SITE_ENV`.

See the [infrastructure diagram](INFRASTRUCTURE.md) and the
[Flatspace M2 workflow](workflows/20261221_FLATSPACE_M2.md). Flatspace adds
an access stack and two service stacks. Only the access and beta service
stacks are deployed. The isolated beta photo bucket is unversioned so
permanent deletion removes the stored photo. The [moderator edit update](plans/flatspace-m3-plan.md#beta-service-update)
is pending for the beta Lambda.

The original architecture uses eight stacks: access, shared certificate, shared images,
beta site, production site, beta signup, production signup, and admin. Five private/versioned S3 buckets hold sources plus
release archives, processed variants, beta, production, and admin. Four CloudFront
distributions expose the two public-site environments, processed images, and admin. Production and
images do not depend on beta. Basic Auth protects beta's site files; shared
images are public. Signup uses separate API/Lambda settings with shared provider
keys. As of November 16, the local signup configuration targets betaSoldOutList 10
and production SoldOutList 9; both list changes still need deployment. Both signup services were previously enabled.

## Local checks

```sh
npm ci --prefix cloud/aws
npm run check --prefix cloud/aws
npm run test:images --prefix web
npm run typecheck --prefix web
npm run generate --prefix web
npm run test:e2e --prefix web
npm run test:cdn --prefix web
```

The CDN test uses an isolated checkout without originals/processed files and
mock image responses in Chrome. It does not contact AWS. Runbooks assume the
repository root, Node 24, uv/Python, AWS CLI v2, and Google Chrome for browser
checks. In the restricted agent environment, use
`UV_CACHE_DIR=/tmp/flat-girl-uv-cache` and permit localhost for browser checks.

Configuration lives in ignored `cloud/aws/project.json`, initialized on this
machine from read-only discovery. `project.example.json` supports offline checks.
Keep credentials out of both. `.deploy/` contains ignored receipts, DNS snapshots,
artifacts, verification records, and operation journals.

CDK synthesizes inline templates without CDK bootstrap or asset publishing.
Local commands execute explicit stacks; certificate must precede the sites.
Templates exceeding the inline size limit fail instead of gaining implicit
asset-upload privileges. The shared certificate is retained on removal.

[Meta CAPI](META.md) adds environment-specific SQS delivery, durable DynamoDB event records, and Lambda@Edge tracking.
Both environments are deployed. See the [Meta implementation history](plans/milestone-4-plan.md).

The independent [admin dashboard](ADMIN.md) adds an admin stack with a private
static site, authenticated metrics API, and writable aggregate cache. Existing
source tables and queues remain read-only to the admin runtime.
