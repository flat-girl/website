# Flatspace M2 — cloud API and local storefront

**December 22, 2026 · Beta rollout complete · Remaining live checks in [M3](flatspace-m3-plan.md)**

See the [infrastructure diagram](../INFRASTRUCTURE.md) and
[rollout and recovery workflow](../workflows/20261221_FLATSPACE_M2.md).

Submit a photo from the local storefront, review it through the private API,
accept it and see it appear on both pages. Then take it down and check that
its image URL stops working. Repeat with a declined post and verify that it
never appears. Run this against real beta storage from both Nuxt development
and a locally served static build.

The [roadmap](flatspace-integration-plan.md) leaves the admin UI to M3 and
the hosted beta and production releases to M4.

## 1. Use the existing Node.js setup

Use API Gateway and Node.js 24 on ARM64, like the [signup](../../cloud/aws/lib/signup-stack.ts)
and [admin](../../cloud/aws/lib/admin-stack.ts) functions. Store each photo
once in private S3 storage and keep one editable DynamoDB record per post.
Give beta and production separate buckets, tables and permissions.

| Where Flatspace runs | Data it uses |
| --- | --- |
| Nuxt dev, local static preview and hosted beta | `beta`. Local submissions appear in the same review queue as beta submissions. |
| Local with `FLAT_GIRL_FLATSPACE_TARGET=production` | Public production feed and images. Proposed default is read-only to keep test posts out of production. |
| Public site | `production` for reads and submissions. |
| Tests with `FLAT_GIRL_FLATSPACE_TARGET=mock` | M1 samples only. No third database. |

Local defaults to `beta`. Resolve the target at startup. Reject unknown targets
and keep deployed builds tied to their own environment. If the API fails, show
an error instead of substituting sample posts.

Add the two Flatspace stacks to [CDK](../../cloud/aws/bin/app.ts) and the
[project tools](../../tools/aws_common.py). Keep the existing signup, metrics
and product-image permissions separate. The [current build](../../cloud/aws/lib/static-synthesizer.ts)
embeds small functions directly in a template. Package the Node code with
its image library so it can decode JPEG and WebP on [Lambda's Linux ARM64
runtime](https://docs.aws.amazon.com/lambda/latest/dg/nodejs-layers.html).
Check that `npm run check --prefix cloud/aws` still works without AWS credentials
or uploading anything.

## 2. Store one editable record per submission

| Field | Purpose |
| --- | --- |
| `id`, `imageKey` | Look up the post and its private image. |
| `caption`, `iconId`, `score` | Current post content. Editing the caption replaces it in place. |
| `status` | Exactly `pending`, `accepted` or `declined`. |
| `createdAt`, `updatedAt` | Server timestamps in UTC. Sort by upload time and show when the post last changed. |
| `position` | Optional manual placement at the front of the shared feed. |
| `submittedIp` | Source IP at upload time, visible only in authenticated moderator details for abuse reporting. |

A new post is pending. Accepting it makes it public. **Decline is the soft
delete**, including for a previously accepted post. It hides the post, clears
its manual position and keeps the row and image for review. Restore returns
it to pending so it takes an explicit acceptance to republish.

**Hard delete** permanently removes the stored photo and record, including
the IP. Require an explicit permanent-delete action in admin. If someone may
need the photo and upload details for a report, use soft delete while reviewing
it. No edit history, separate draft, decision log or copy of the public feed.

### Where the IP comes from

Record the IP and time on the server when the upload arrives. For the hosted
site use the IP portion of [CloudFront's viewer address](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/adding-cloudfront-headers.html)
after verifying the request [came through our distribution](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/add-origin-custom-headers.html).
For direct beta API tests, use the gateway's observed source address, as
[signup does](../../cloud/aws/lambda/signup.cjs). A local proxy test may
record the proxy's network address. Verify the hosted path separately in M4.

Ignore any IP supplied by the form or untrusted forwarding headers. Test
IPv4 and IPv6. Keep IPs out of list responses, public posts, image URLs and
application logs. An IP can help investigate an upload but does not identify
a person by itself. Before public intake, disclose the collection and agree
how long to retain IPs and declined content.

## 3. Submit the photo and caption in one request

Replace the [M1 mock's three requests](flatspace-m1-plan.md#5-mock-api-integration)
with one `POST /api/flatspace/submissions`. Send the prepared photo,
caption, icon ID, score and Turnstile token together as multipart form data.
Update the [browser client](../../web/app/utils/flatspaceApi.ts), development
mock and [tests](../../web/tests/dev/flatspace.spec.ts) together.

1. Keep the 20 MiB local file limit. Preserve orientation and the [holiday
   photo color correction](../../web/app/utils/flatspacePreview.ts). Prepare
   one WebP or JPEG at most 2,048 px on the long edge and 2 MiB. Use a worker
   where supported and canvas fallback. Preview the prepared image.
2. Limit request size including form overhead. Verify Turnstile on the server
   for the expected hostname and `flatspace_submit`. Use a dedicated
   [local widget](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
   and keep the signup widget for hosted traffic. Only mocks accept dummy tokens.
3. Enforce the [same field rules](../../web/shared/utils/flatspace.ts) on the
   server. Accept one nonblank caption up to 128 visible characters, a picker
   key or one emoji, and an integer score from 1 to 5. Decode the image, check
   its actual size, format and dimensions, and re-encode without location data.
4. Save the image privately and write its pending record. If the database
   write fails, check whether it succeeded before removing any unreferenced
   image. Return `201 { "status": "pending" }` only after both saves succeed.
5. Disable double clicks. Reuse one request ID for a retry of the same form
   after a lost response so it cannot create two posts. Preserve the form
   on error and refresh Turnstile when needed.

Test a full-sized submission through the real gateway, a corrupt image,
oversized data, a reused token, a failed save and a lost response. A failed
submission must never show a success message or a broken queue entry.

## 4. Review posts through the private API

Use the existing [admin authentication](../../cloud/aws/lambda/admin-auth.cjs)
and [request checks](../../cloud/aws/lambda/admin.cjs). Protect the API and
preview images even when called directly. Provide a small authenticated test
client for M2. M3 will use these same routes from the dashboard.

All paths below start with `/api/flatspace-admin/{workspace}`. Check the
workspace against the selected backend on every request.

| Request | Behavior |
| --- | --- |
| `GET /submissions?status=pending` | List posts by status. Default to pending. |
| `GET /submissions/{id}` and `GET /submissions/{id}/preview` | Read private details and inspect the photo in any status. |
| `PATCH /submissions/{id}` | Update the caption, status or manual position. Refresh `updatedAt`. Return the saved post. |
| `DELETE /submissions/{id}` | Hard delete. Hide the post first, remove the image and any stored versions, then delete the row. If removal fails, keep it hidden and allow retry. |

Keep the submitted image, rating and icon unchanged during caption edits.
An edit to an accepted post appears on the next load. The last saved edit
wins. Updating one field leaves unrelated fields alone. Only accepted posts
can receive a manual position. A beta acceptance never moves data to production.

## 5. Load the same feed on both pages

- `GET /api/flatspace/posts` reads accepted posts from the submissions table.
  Return only `{picture, caption, iconId, score}` per post. Order by manual
  position first, then by earliest upload, breaking ties by ID. Apply the
  landing page's `?limit=5` after filtering and sorting. The wall shows all
  accepted posts. Start with one response for this small, curated collection.
- `GET /api/flatspace/images/{id}` checks that the submission is still
  accepted before serving the photo. Return 404 otherwise. Keep the bucket
  private and disable caching initially so a fresh request after deletion
  cannot retrieve the image. Already downloaded copies cannot be recalled.
- Replace the development-only branches in [feed loading](../../web/app/composables/useFlatspaceFeed.ts)
  and the [dialog](../../web/app/components/flatspace/SubmissionDialog.vue).
  Both connected builds fetch live posts and submit through the same paths.
  Keep the authored profile visible when the feed is empty or unavailable.
- Route storefront API calls through a local proxy bound to loopback for
  Nuxt dev and the generated preview. Keep beta credentials on the server.
  Block production writes in local preview. Prepare hosted API routing
  separately from the [static page router](../../cloud/aws/lambda/edge-router.cjs).
  Keep admin routes out of the storefront proxy.

## 6. Verification and M3 handoff

The live beta walkthrough verified submission, queue access, pending privacy,
publication, takedown, restoration and caption editing. Keep the accepted post
for the dashboard. No further CLI walkthrough is required.

Use the following scenarios for M3 dashboard testing against the beta API.
The [rollout record](../workflows/20261221_FLATSPACE_M2.md#evidence) lists
which checks have already passed.

- Submit from each page. Verify private review shows the image, IP and UTC
  upload time. Verify visitors cannot see a pending post or fetch its photo.
- Edit a caption and accept it. Reload both pages and see the saved caption.
  Upload A–F, accept out of order and put F first. Expect F, A, B, C, D on
  the landing page and E next on the wall.
- Decline a pending post and take down an accepted one. Check both old image
  URLs. Restore one to pending, then accept it. Hard-delete a disposable post
  and verify the row, IP and stored image are gone.
- Check that a forged IP is ignored, public responses contain no private data,
  beta access cannot authorize moderation, and production preview blocks writes.
  Confirm the live production feed and hosted IP capture in M4.

### December 21 checks

- AWS typecheck, 67 handler and infrastructure tests and example synthesis passed.
- Web typecheck, 13 development Flatspace tests, 21 commerce tests, 11 signup
  tests, the loopback proxy test and 107 Python tests passed. Two stale commerce
  assertions now match the current loading and checkout labels.
- Static generation passed for mock and beta targets. Browser runs passed
  16 mock-build checks and 12 connected-build checks with fixture responses.
  Both real local servers separately loaded the deployed beta feed.
- The shared widget rejected the local hostnames. See the workflow for the
  pending live checks. The production site and hosted API routing remain M4 work.
