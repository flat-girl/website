# Flatspace integration plan

**Updated December 22, 2026 · [M1](flatspace-m1-plan.md) complete · [M2](flatspace-m2-plan.md) beta backend deployed · [M3](flatspace-m3-plan.md) implemented locally, live checks pending**

Flatspace is a curated wall of funny Flat Girl photos. Each post pairs one image
with a caption of up to 128 characters and a playful rating out of five.
We won't calculate an average, rank posts by rating, or add product review
summaries or review structured data to the storefront.

Implement and verify one milestone at a time. Record the outcome in its
detailed plan before planning the next milestone.

## What people experience

- **On the landing page**, the lowercase **flatspace** logo and “a place for
  flat girl” sit above a carousel below purchase or signup. Visitors browse the
  first five posts one at a time and can open the full wall or submit a photo.
- **At `/flatspace/`**, visitors land on Flat Girl's old-school Myspace profile.
  Picture a profile photo and mood, an About Me blurb, a fictional Top 8 and
  absurd bulletins beside a wall of real submissions. The team writes the
  profile and jokes. That part of the page works even before the first post
  arrives. Keep the fictional material distinct from visitor submissions.
- **In the submission modal**, visitors preview one image, add a caption,
  choose a rating icon and score, and see how the team may edit and publish
  their entry. Cloudflare Turnstile checks for spam before upload. A receipt
  confirms the moderators received the entry. Publication is never automatic.
- **In admin**, a moderator checks the image, can edit the caption, rating, emoji or photo
  and accepts or declines the post. They can reorder the feed, take a post
  down, restore it for review or permanently delete it.

## Ratings and placement

Visitors choose 👑 🐕 🐈 🛋 🌬️ 🥦 🌿 🍃, the existing
[Flat Girl icon](../../images/manifest.json) or any single emoji entered in the
**+** field. A score of four with 🛋 displays **🛋🛋🛋🛋**. Store the preset
key or the custom emoji in `iconId` and the score separately. Preset keys
let us replace artwork later. No separate label is needed.

Both pages use **one ordered feed**. Show manually arranged posts first,
then all remaining accepted posts in upload order, earliest first. The
landing page shows up to five posts. Flatspace shows the full feed. The API
excludes pending and declined posts before sorting and applying the limit.

If A through F arrive in order and a moderator puts F first, the landing
page shows **F, A, B, C, D**. The wall also shows **E**. Removing F from
the manual order restores upload order. Approval time has no effect.

## Milestones

| Milestone | What we can demonstrate at the end | Where we verify it |
| --- | --- | --- |
| [M1 · Build the storefront experience](flatspace-m1-plan.md) | Follow the landing row to the profile and try the modal with sample posts | Nuxt development and generated site |
| [M2 · Cloud API and local storefront](flatspace-m2-plan.md) | Submit locally, review via API, accept, reorder, soft-delete and hard-delete posts | Nuxt dev and locally served static build against the beta service |
| [M3 · Admin panel](flatspace-m3-plan.md) | Complete the same review and ordering tasks in the dashboard | Local admin and storefront against the same beta data |
| M4 · Beta and production release | Verify the hosted experience in beta, then release and check production | Password-protected beta, then public site |

### M1 · Build the storefront experience

Completed in [M1](flatspace-m1-plan.md). The row, profile, submission dialog,
Turnstile widget and post components work with a development mock and a static
preview. Retain those modes for offline tests. Neither demonstrates a durable
submission or a request to the cloud API.

### M2 · Cloud API and local storefront

Build the service in [M2](flatspace-m2-plan.md). Send one photo and its
details together. Store one private image and one editable record with the
current caption, rating, upload time, last update, manual position and status.
Keep the uploader's IP in private moderator details for abuse reporting.

Posts start `pending`. Only `accepted` posts and images appear publicly.
Declining a post sets it to `declined` and soft-deletes it. A moderator can
restore it to pending or permanently delete the record, IP and image.

Track exactly two workspaces with the same schema. Local development and the
beta site share `beta`. The public site uses `production`. A local configuration
variable can select the production public API. Approval changes visibility
inside one workspace. No posts or test images move between them.

**Ready when** a photo submitted through the locally running storefront can
be reviewed through the authenticated API, published on both pages in the
correct order and taken down. Prove this with the deployed beta backend in
both development and a locally served generated build. The dashboard and
hosted storefront releases can follow independently.

### M3 · Admin panel and integration

Add a Flatspace view to the [admin dashboard](../ADMIN.md) using M2's
authenticated endpoints. Keep the selected workspace visible. Show the photo,
editable caption, rating and icon, current status and last update. Keep the IP and upload time
available in private details. Support acceptance, decline, restoration and
manual ordering. Clearly distinguish permanent deletion from taking a post
down and confirm it before removing the image and record.

**Ready when** a moderator can complete the M2 test from the dashboard without
a script, confirm the result on both storefront pages, and verify that the
metrics dashboard still works.

### M4 · Beta testing and production release

Release the integrated storefront and admin experience to beta first. Test
the complete visitor and moderator loop on phones and desktop, including real
Turnstile verification, uploader IP capture, direct image access, ordering
and both forms of deletion. Verify checkout, signup, metrics and workspace
isolation.

After beta passes, release to production with its own storage and settings.
Confirm that local production preview and the public site show the same
approved feed. Check moderation access, public visibility and submissions.
Agree who monitors the queue and handles removal requests.

**Ready when** beta and production results are recorded, production contains
only intended content and private details stay private.

## Integration points to carry into detailed plans

| Existing behavior | Implication for Flatspace |
| --- | --- |
| [Nuxt](../../web/nuxt.config.ts) generates static pages with link crawling off. The [edge router](../../cloud/aws/lambda/edge-router.cjs) and [release tooling](../../tools/deploy_site.py) limit public paths. | M1 added the profile route. M2 adds runtime API routing and verifies that live builds contain no sample feed. |
| The [image library](../IMAGES.md) prepares public product variants from a repository manifest. | Keep visitor images in private storage. Serve a photo publicly only while its post is accepted. |
| The [admin dashboard](../ADMIN.md) uses authenticated same-origin requests. Its metrics service has narrowly scoped write access. | Reuse the dashboard and authentication. Give a separate moderation handler permission to change Flatspace records and media. Keep metrics permissions intact. |
| [Hosting](../HOSTING.md) separates beta and production sites but shares public product images. | Isolate Flatspace posts, media and access by environment. Verify beta protection on the API and images as well as the page. |

## Contributor and editorial rules

- **M1** requires no account, email or public name.
- **M2** explains permission to share the image, editorial changes, public
  display, IP collection for abuse reporting and how to request removal.
  Agree how long to keep IPs and declined content before public submissions.
- **M3** extends M2's caption edits to the score, emoji and photo. Preserve
  the upload time and IP. The [beta service update](flatspace-m3-plan.md#beta-service-update)
  is pending.

**Next handoff** — Complete the [M3 beta walkthrough](flatspace-m3-plan.md#live-beta-walkthrough)
with an admin login. Preserve the existing beta post during dashboard testing.
The [M2 rollout record](../workflows/20261221_FLATSPACE_M2.md) distinguishes
verified behavior from the live checks pending for M3.
