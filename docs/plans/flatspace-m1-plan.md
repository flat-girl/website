# Flatspace M1 — storefront and submission dialog

**December 17, 2026 · Steps 1–5 implemented locally · Step 6 next**

M1 adds Flatspace directly to the storefront. Start on the product page,
scroll through up to five posts, visit Flat Girl's profile and try submitting
a photo from either page. The profile should be funny enough to visit with an empty wall.
The [integration plan](flatspace-integration-plan.md) defines the five
milestones and the editorial rules.

The page, landing section and dialog ship in the normal Nuxt build. Development uses
a local Nuxt API. Generated pages use sample posts and browser-only submission
previews. M2 adds private storage and server verification, M3 adds moderation and M4 connects the live feed.

## 0. Gather the assets

The three supplied sample posts are listed in feed order. The originals were
copied from `~/Downloads/` to `.local/flatspace/posts/` on December 17, 2026.
All three decoded successfully and matched the source files byte for byte.
This folder is ignored by Git. The [web copies](../../web/app/assets/flatspace/)
are 720 × 960 WebP files without embedded metadata.

| Picture | Dimensions | Caption | Icon ID | Score |
| --- | --- | --- | --- | --- |
| `couch_time.jpg` | 3024 × 4032 | She's part of the family now | `dog` 🐕 | 4 out of 5 dogs |
| `flat_girl_holiday.jpg` | 3024 × 4032 | Queen ready for the holidays | `christmas-tree` 🎄 | 5 out of 5 Christmas trees |
| `black_cat_approved.jpg` | 720 × 960 | Black cat approved | `black-cat` 🐈‍⬛ | 5 out of 5 black cats |

The holiday JPEG and the earlier PNG both carry a Display P3/PQ profile.
The web copy uses the JPEG converted to sRGB with ColorSync before WebP
encoding. Stripping the profile first made the photo look dark and gray.
The [dialog preview](../../web/app/utils/flatspacePreview.ts) uses the embedded
Apple Display P3/PQ adaptive gain curve to create a local sRGB preview up to
960 px on its longest edge. The original file stays intact. The development
suite compares the holiday PNG against the wall copy when the original is
available in `.local/flatspace/posts/`.

Support these three icons on sample cards. Keep the nine shortcuts and a custom emoji
field in the submission picker. All supplied photos are portrait. Use separate test
cases for landscape layout, the one-couch rating and the 128-character boundary.

The profile uses `sarah-icon` and a [Top 8 sprite sheet](../../web/app/assets/flatspace/top-eight.webp).
The [flatspace heading](../../web/app/assets/images/flatspace-title.svg)
uses the print editor's [Red Blue preset](../../print/editor/wordart/on_demand.py)
and [existing renderer](../../print/editor/wordart/render-wordart.cjs). It
embeds a transparent lossless WebP in an SVG, matching the
[existing storefront title](../../web/app/assets/images/plush-blanket-title.svg).

## 1. Wire in the page and landing section

The [landing section](../../web/app/components/FlatspaceRow.vue) sits between
commerce and the parody note. Its heading and link lead to the
[profile](../../web/app/pages/flatspace.vue). [Nuxt](../../web/nuxt.config.ts)
generates `/flatspace/` and its payload. The [edge router](../../cloud/aws/lambda/edge-router.cjs)
and [release tooling](../../tools/deploy_site.py) support both files.

Local checks passed for typechecking, generation, the standard and isolated CDN
browser suites, signup, AWS checks and Python tests. The [route tests](../../web/tests/flatspace.spec.ts)
save phone and desktop screenshots under `web/test-results/flatspace-*/`.
Six of seven commerce checks passed. The no-JavaScript checkout explanation
test failed here and on an isolated build of the unchanged revision `f128a47`.
Both builds include the message in their generated HTML.

## 2. Define the post and sample feed

Each post has exactly four fields.

| Field | Value |
| --- | --- |
| `picture` | One image |
| `caption` | Plain text, 1–128 characters |
| `iconId` | Preset key or one emoji. The picker offers 👑 🐕 🐈 🛋 🌬️ 🥦 🌿 🍃 and the Flat Girl icon, followed by a **+** field for a custom emoji. |
| `score` | Integer from 1 to 5 |

The [shared validator](../../web/shared/utils/flatspace.ts) accepts a preset key or
a single emoji, including flags and joined sequences. Both pages use the
[same sample feed](../../web/shared/flatspaceSamples.ts) and [post component](../../web/app/components/flatspace/Post.vue).
The landing carousel shows up to five posts from the start of the wall.
Manually arranged posts come first, followed by the rest in upload order,
earliest first. The API excludes soft-deleted posts before applying the limit.

## 3. Build the two reading experiences

Use shared components under `web/app/components/flatspace/` for the post card,
rating display and submission dialog. Keep layout decisions in each parent.

**Post card** — Show the full image without cropping the joke, followed by the
caption and the chosen icon repeated for the score. Reserve image space,
lazy-load below the fold and wrap long strings. Give the rating one accessible
label such as “4 out of 5 🛋” and hide decorative repetitions from screen
readers. A failed photo keeps its caption, rating and a readable fallback.

**Landing page** — Center the lowercase **flatspace** logo in “Red Blue” WordArt
with “a place for flat girl” underneath. Place the logo
directly above the carousel in the existing 40rem product column. Show one
post at a time at every screen width, with keyboard-operable arrows and
horizontal swiping. Pair a silver and blue “Visit Flatspace” link with the
gold “Post a photo” button.
The first purchase or signup action stays above the section and works while
posts load. Hide the selection when empty or unavailable.

**Profile** — Put editable team content in `web/app/content/flatspace.ts`.
Use a compact blue masthead, underlined links, square panel borders and
contrasting section headers. Give Flat Girl a profile photo, mood and a
fictional social life. For example, her mood could be “horizontal” and her
latest bulletin “Please stop tagging me in standing desks.”

| Desktop layout | Contents |
| --- | --- |
| Narrow profile column | Portrait, mood, a few profile facts and a Top 8 of fictional friends with names and thumbnails. |
| Wide wall column | About Me, a bulletin, the submission action and a clearly titled visitor wall. |

On phones, show a compact profile and submission action early, with a link to
jump to the wall past the fictional sections. Keep all eight friends accessible.
Use actual links for navigation, including a return to the shop. Keep fictional
details as content so visitors never encounter dead message or friend buttons.

The generated site and isolated CDN fixture passed the desktop and phone
checks. The [development tests](../../web/tests/dev/flatspace.spec.ts) cover
slow, empty and failed feeds, retry and preserving signup input. Both pages
use the same [Post a photo button](../../web/app/components/flatspace/PostPhoto.vue).

## 4. Build one submission dialog

The [submission dialog](../../web/app/components/flatspace/SubmissionDialog.vue)
uses the native dialog and focus restoration patterns in
[PhotoViewer.vue](../../web/app/components/PhotoViewer.vue) and
[SarahCarousel.vue](../../web/app/components/SarahCarousel.vue). Both entry
points open the same form. Keep focus inside it, allow Escape and an explicit
close button, restore body scrolling and return focus to the opener without
moving the page. Let the dialog scroll on short screens.

1. **Choose one image.** Use a single file input. Preview a decodable photo,
   allow replacement or removal and explain unsupported, unreadable or over
   20 MiB files inline. Preserve the other fields on error. Release temporary
   object URLs on replacement, removal, close and unmount.
2. **Write a caption.** Require nonblank text. Count user-visible characters
   with grapheme segmentation so a combined emoji counts once. Show a live
   counter, accept 128 and flag 129 without silently truncating a paste.
3. **Rate the photo.** Choose a preset or enter one emoji with the device keyboard
   or clipboard. Choose a whole score from 1 to 5. Show the chosen icon in the score control and preview.
   Changing the icon keeps the score. Expose selection to keyboard and screen
   reader users without relying on color.
4. **Explain moderation.** Say the team may edit the caption and choose what
   appears publicly. Explain where the photo goes for the current build. Do not ask for contact details.
5. **Check for spam.** Use the [signup form](../../web/app/components/SignupForm.vue)
   pattern and [shared Turnstile loader](../../web/app/utils/turnstile.ts).
   On open, render a separate widget with action `flatspace_submit`. Require
   a fresh token on submit. On expiry, timeout or failure, offer retry without
   losing the form. Remove the widget on close. The email signup widget and
   token stay independent. M2 verifies the token before granting upload access.
6. **Submit for review.** Focus the first invalid field. For a valid entry,
   prevent duplicate submits while waiting. On failure, preserve all inputs
   and offer retry. Confirm a pending entry in development and show the
   finished post on the generated site. Close and reopen with a clean form.
   Cancel outstanding work on close so a late result cannot affect a new form.

The dialog and email signup use [separate instances of the Turnstile composable](../../web/app/composables/useTurnstile.ts).
The crown is selected initially. Visitors choose a score explicitly.
The [development scenarios](../DEVELOPMENT.md#flatspace) include a failed
submission and retry. M2 adds server verification and private storage.

## 5. Mock API integration

The [storefront client](../../web/app/utils/flatspaceApi.ts) calls the
[Nuxt development routes](../../web/server/dev/api/flatspace/) over HTTP. Static
builds render the same sample posts and make no Flatspace API calls.

| Request | Behavior |
| --- | --- |
| `GET /api/flatspace/posts` | Return published posts in display order. The landing page requests `?limit=5`. |
| `POST /api/flatspace/uploads` | Check the test Turnstile token, content type and byte count. Return an upload ID and a temporary PUT URL. |
| `PUT {uploadUrl}` | Accept one prepared image for that ID. Reject missing, mismatched and repeated uploads. |
| `POST /api/flatspace/submissions` | Check the uploaded image, caption, preset key or emoji, and whole score. Consume the upload once and return a pending receipt. |

The client encodes the preview pixels as WebP or JPEG, capped at 2,048 px
and 2 MiB. The mock checks the declared size and file signature. It accepts
the same dummy token as local signup. The [temporary store](../../web/server/dev/flatspace-mock.ts)
holds the latest 32 uploads for up to 15 minutes. Pending entries have no
public read route. M2 still needs independent image decoding, server-side
Turnstile verification, upload authorization and persistent storage.

The [development tests](../../web/tests/dev/flatspace.spec.ts) cover the
[local scenarios](../DEVELOPMENT.md#flatspace), request order, payloads,
validation, failure recovery, fresh verification and cancellation.

## 6. Verification

Use the tests already added with each step. Fill gaps found during the final
walkthrough and record remaining issues here.

- Check the landing page, profile and dialog on desktop and phone. Confirm
  that both signup states preserve typed email and available stock preserves quantity.
- Run the storefront regression suites below. Confirm direct profile refresh,
  generated assets and browser-only submission on the static site.
- Review the mock contract and carry outstanding upload decisions into M2.

Run from the repository root with the [local prerequisites](../DEVELOPMENT.md#run-locally).
Use local commerce for the development tests and a separate port for the
generated preview.

```sh
npm run typecheck --prefix web
FLAT_GIRL_COMMERCE_SOURCE=local npm run test:flatspace:dev --prefix web
FLAT_GIRL_COMMERCE_SOURCE=local npm run test:commerce:dev --prefix web
FLAT_GIRL_COMMERCE_SOURCE=local npm run test:signup:dev --prefix web
npm run generate --prefix web
FLAT_GIRL_TEST_PORT=3001 npm run test:e2e --prefix web
npm run check --prefix cloud/aws
uv run --locked --project tools python -m unittest discover -s tools/tests
git diff --check
```

## Completion and handoff

M1 is complete when both pages work in the generated site, the row matches the
wall, the dialog checks Turnstile and the storefront regressions pass. Record
the commands, results, screenshot locations
and any remaining issues here. Update the [integration plan](flatspace-integration-plan.md)
with M1 status and carry the tested form behavior into the detailed M2 plan.
