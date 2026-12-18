# Flatspace integration plan

**Approved December 17, 2026 · [M1](flatspace-m1-plan.md) steps 1–3 implemented locally**

Flatspace is a curated wall of funny Flat Girl photos. Each post pairs one image
with a caption of up to 128 characters and a playful rating out of five.
We won't calculate an average, rank posts by rating, or add product review
summaries or review structured data to the storefront.

Implement and verify one milestone at a time. Record the outcome in its
detailed plan before planning the next milestone.

## What people experience

- **On the landing page**, the lowercase **flatspace** logo and “a place for
  flat girl” sit above a carousel below purchase or signup. Visitors browse the
  first N posts one at a time and can open the full wall or submit a photo.
- **At `/flatspace/`**, visitors land on Flat Girl's old-school Myspace profile.
  Picture a profile photo and mood, an About Me blurb, a fictional Top 8 and
  absurd bulletins beside a wall of real submissions. The team writes the
  profile and jokes. That part of the page works even before the first post
  arrives. Keep the fictional material distinct from visitor submissions.
- **In the submission modal**, visitors preview one image, add a caption,
  choose a rating icon and score, and see how the team may edit and publish
  their entry. Cloudflare Turnstile checks for spam before upload. A receipt
  confirms the moderators received the entry. Publication is never automatic.
- **In admin**, a moderator checks the image and original text, previews any
  edits, then publishes or declines. They can reorder the feed and take a
  post down later.

## Ratings and placement

Visitors pick one icon from **👑 🐈 🛋 ♛ 🌬️ 🥦 🌿 🍃** or the existing
[Flat Girl icon](../../images/manifest.json) (`sarah-icon`), then choose a
score from 1 to 5. For example, a four-couch rating displays **🛋🛋🛋🛋**
with an accessible label of “4 out of 5 couches.” Save the icon identifier and
score separately so custom sprites can replace the emoji on existing posts.

Both pages use **one ordered feed**. Show manually arranged posts first,
then all remaining published posts in upload order, earliest first. The
landing page takes the first N posts. Flatspace shows the full feed. The API
excludes soft-deleted posts before ordering or pagination.

For example, if A, B and C arrive in that order and a moderator puts C first,
the wall shows **C, A, B**. With N = 2 the landing page shows **C, A**.
Removing C from the manual order restores **A, B, C**. Approval time has no
effect on ordering.

## Milestones

| Milestone | What we can demonstrate at the end | Where we verify it |
| --- | --- | --- |
| [M1 · Build the storefront experience](flatspace-m1-plan.md) | Follow the landing row to the profile and try the modal with sample posts | Nuxt development and generated site |
| M2 · Submit privately | Send a real entry from the modal into private review storage | Internal testing |
| M3 · Moderate and publish | Edit and approve one entry, soft-delete another and arrange the feed | Admin with test data |
| M4 · Browse the live feed | Verify placement, ordering and removal against the real API on both pages | Password-protected beta before production |
| M5 · Open participation | Rehearse the full loop and decide separately when to show posts and accept uploads | Final beta check, then production |

### M1 · Build the storefront experience

Gather test photos and prepare the WordArt heading. Integrate the landing
row directly into the storefront and build `/flatspace/` as a normal Nuxt
page. Share the post card and Turnstile-enabled submission dialog between them.
Try portrait and landscape posts, every rating icon and the 128-character
boundary. Include emoji in the caption counter tests and a one-couch favorite
at the top of the wall. Give the team a simple place in the storefront
source to author the fictional profile content.

The [M1 plan](flatspace-m1-plan.md) uses sample data and simulated submissions
until the services are ready. A post has four fields — picture, caption,
icon ID and integer score.

**Ready when** we can review the humor, placement and phone layout, use the
dialog by keyboard, and see the empty and unavailable states without disrupting
purchase or signup.

### M2 · Submit privately

Connect the modal to an upload authorization endpoint, private image storage
and a submission endpoint. Before granting upload access, verify the Turnstile
token server-side using the [signup verification pattern](../../cloud/aws/lambda/signup.cjs).
Require success, the expected hostname and the `flatspace_submit` action.
Reject expired or reused tokens and tokens issued for email signup.
Enforce one image, the 128-character caption limit, an allowed icon and
a whole-number score from 1 to 5 on the server as well as in the modal.

**Image limits** combine local resizing with a hard upload cap. Verify image
quality, memory use and processing time on phones during M2.

| Stage | Behavior |
| --- | --- |
| Select | Allow a source photo up to 20 MiB on the device. Check pixel dimensions before a full decode to avoid exhausting memory on unusually large photos. |
| Prepare | Preserve orientation and aspect ratio. Honor the source color profile and tone-map HDR to SDR sRGB before stripping metadata. Shrink the longest edge to at most 2,048 px without enlarging smaller images. Encode as WebP or JPEG and preview the result. |
| Upload | Send only the prepared image. Enforce a 2 MiB maximum at upload time. If necessary, reduce quality or dimensions locally before sending. |
| Validate | Independently check bytes, actual file type and decoded dimensions on the server. Re-encode previews and public variants without location metadata. Bind approval to the exact validated image. |

Use a Web Worker where supported to keep the modal responsive while
[resizing](https://developer.mozilla.org/en-US/docs/Web/API/WorkerGlobalScope/createImageBitmap)
and [encoding](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas/convertToBlob).
Fall back to a regular canvas. If preparation fails, keep the caption and rating
and explain how to choose a compatible image. Never silently upload the original.

Only a complete entry becomes `pending`. Handle interrupted uploads, retries
and abandoned files. Keep uploads closed to the public while the moderation
workflow is under construction.

**Ready when** a retry creates one pending entry, invalid or incomplete uploads
stay out of the queue, and a visitor cannot fetch a pending image even with its
storage path. Test a large phone photo, the browser fallback and an oversized
upload that bypasses the modal. The modal distinguishes a failed upload from receipt.

### M3 · Moderate and publish

Add a Flatspace queue and detail view to the existing admin dashboard. Provide
authenticated endpoints for listing pending entries, viewing private previews,
saving edits, recording decisions and managing placement. Show the selected
environment and the exact version that will appear publicly. Keep originals
and decision history private. Reject stale decisions from a second tab.

| Moderator action | Result |
| --- | --- |
| Save edits | The entry stays `pending`. Edits remain private until approval. |
| Approve and publish | Once the image variants are ready, the approved version becomes `published`. |
| Decline | The entry becomes `declined` with a deletion timestamp. It leaves the queue and remains private as a soft-deleted record. |
| Arrange posts | Set the manual order at the front of the shared feed or return a post to its upload position. |
| Take down | Mark the post `withdrawn`, remove it from both pages and revoke access to its display images. |

Here `published` means approved for display **within the current environment**.
Approving a beta post never copies it to production.

**Ready when** a moderator can compare original and edited copy, publish one
entry and decline another. A failed image conversion or conflicting decision
cannot expose a partial post. Unauthorized requests fail even when sent
directly to the API.

### M4 · Browse the live feed

Connect both pages to the deployed feed in the existing password-protected
beta environment. This is an internal test before production. The read endpoint
returns only published, non-deleted posts in the shared order. Each post contains
only the picture, caption, icon ID and integer score. Apply limits and pagination
after ordering. Load posts at runtime so editorial changes need no storefront build.

Hide an empty landing-page selection. Keep the profile, team jokes and a
retry option available if the wall fails. Agree on a maximum delay for a
takedown and test it against cached pages, feed responses and direct image URLs.

**Ready when** the landing row matches the first N wall entries, including
after a reorder or deletion. Pagination preserves the order without duplicates.
Withdrawal removes the post from both pages and stops new image requests within
the agreed window. The feed API never returns declined or soft-deleted posts.

### M5 · Open participation

Rehearse the complete loop in beta with real devices and a moderator. Include
a rejected upload, a declined post, a corrected caption and an urgent takedown.
Check that beta data stays isolated and existing checkout, signup and admin
metrics still work. Confirm who checks the queue and handles removal requests.

Make public viewing and new submissions independent decisions. The team can
open the profile with its own material and a small approved selection, then
invite submissions when moderation is staffed. Pausing intake must block new
submissions at the service while leaving the wall and moderation available.

**Ready when** the team has verified those controls and recorded separate
decisions for viewing and intake. Deployment, verification and recovery steps
belong in a [dated workflow](../workflows/README.md) linked here when the first
rollout is prepared. No rollout has been scheduled or executed.

## Integration points to carry into detailed plans

| Existing behavior | Implication for Flatspace |
| --- | --- |
| [Nuxt](../../web/nuxt.config.ts) generates static pages with link crawling off. The [edge router](../../cloud/aws/lambda/edge-router.cjs) and [release tooling](../../tools/deploy_site.py) limit public paths. | Include the profile route and its generated files in all three places during M1. |
| The [image library](../IMAGES.md) prepares public product variants from a repository manifest. | Keep visitor uploads and moderation previews separate. Only the approved display versions can be served publicly. Design for removal from the start. |
| The [admin dashboard](../ADMIN.md) uses authenticated same-origin requests. Its metrics service has narrowly scoped write access. | Reuse the dashboard and authentication. Give a separate moderation handler permission to change Flatspace records and media. Keep metrics permissions intact. |
| [Hosting](../HOSTING.md) separates beta and production sites but shares public product images. | Isolate Flatspace posts, media and access by environment. Verify beta protection on the API and images as well as the page. |

## Contributor and editorial rules

- **M1** requires no account, email or public name.
- **M2** explains permission to share the image, editorial changes, public
  display and how to request removal. Set retention periods for submitted
  images, abandoned uploads and declined posts before collecting real entries.
- **M3** allows moderators to edit captions while preserving the submitted
  picture, score and icon.

**Next handoff** — Extend the shared photo preview into the
[submission dialog](flatspace-m1-plan.md#4-build-one-submission-dialog)
with captions, ratings, Turnstile and simulated submission.
