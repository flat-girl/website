# Flatspace M3 — admin panel and moderation

**December 22, 2026 · Implemented locally · Beta update and walkthrough pending**

A moderator should be able to open **Flatspace** in the dashboard, review a
photo, edit its caption, rating, icon or photo, accept it and see where it lands on both storefront
pages. They can also take it down, restore it for another review or permanently
delete it. The walkthrough should require no moderator CLI commands.

[M1](flatspace-m1-plan.md) built the storefront. [M2](flatspace-m2-plan.md)
deployed the beta API and left an accepted post for us to inspect. Preserve
that post. Use new disposable entries for changes. The [M2 evidence](../workflows/20261221_FLATSPACE_M2.md#evidence)
records what passed and which live checks remain.

M3 connects **local admin** to the same beta data as the local storefront.
The [pending beta update](#beta-service-update)
extends PATCH using the existing storage and permissions. The [integration plan](flatspace-integration-plan.md)
reserves hosted admin routing, hosted storefronts and production for M4.

## 1. Add Flatspace alongside Analytics

Use [admin/app/app.vue](../../admin/app/app.vue) as a shared shell with
**Analytics** at `/` and **Flatspace** at `/flatspace/`. Generate both pages.
Keep hosted [admin edge routing](../../cloud/aws/lambda/admin-auth.cjs) for M4.
Support reload, Back and Forward. Keep submission IDs and private details out
of the URL.

- Move the existing dashboard into an Analytics component. Preserve its
  environment, date range, counting mode, cache and refresh behavior when
  returning. Pause [metrics polling](../../admin/app/composables/useMetrics.ts)
  while away. Never let a metrics error block moderation or vice versa.
- Use a single environment selector in the admin header. Remember the
  selection per tab across navigation and reloads. Default to Beta in
  development and Production in the generated site. Show the demo or live
  label on the Beta queue and in confirmations. Keep moderation unavailable
  in Production until M4. Resolve unsaved changes before switching environments.
- Reuse the [dashboard styles](../../admin/app/assets/css/main.css). On desktop,
  put a compact queue on the left and the selected photo and actions on the
  right. On a phone, open the review in place of the list. **Back to queue**
  returns focus and scroll position to the selected row.

## 2. Connect local admin to the beta service

| Mode | Flatspace | Analytics |
| --- | --- | --- |
| Normal admin development | Resettable in-memory sample queue, clearly labeled Demo | Existing demo metrics |
| Opt-in connected admin development | Real beta reads and writes, clearly labeled **Beta · live changes** | Existing demo metrics |
| Generated admin in browser tests | Same-origin API requests intercepted by Playwright | Existing dashboard fixtures |

The switch for [admin development](../../admin/nuxt.config.ts) is
`FLAT_GIRL_ADMIN_FLATSPACE_TARGET=beta`. Default to `mock`. Reject unknown
targets and local production access. A failed beta request stays an error.
Never substitute demo records. Keep fixtures and proxy code out of static
output. Fetch moderation data only after the moderator enters Flatspace.

Add a development-only handler under `admin/server/` for the routes in
section 3. Follow the [storefront proxy's loopback checks](../../web/scripts/flatspace-proxy.ts)
but keep the two proxies separate. The storefront must continue to reject
all admin paths.

1. Bind to loopback. Check the peer, local Host, browser request origin and
   fetch metadata. Allow only the exact beta paths, methods, IDs and query
   values below. Reject cross-origin requests and redirects.
2. Use the browser's native Basic Auth prompt for the moderator routes.
   Challenge missing or rejected credentials with a distinct local admin
   realm. Forward the admin authorization only to the fixed M2 beta API.
   Keep passwords out of Vue, URLs, logs, public config and generated files.
   The storefront beta login cannot authorize moderation.
3. Require the exact local Origin and JSON or a photo PATCH for writes. Only after those checks,
   set the upstream Origin to `https://admin.flatgirl.net`, as the
   [M2 client](../../tools/flatspace.py) does. Keep the
   [Lambda's checks](../../cloud/aws/lambda/flatspace.cjs) intact. Limit JSON
   bodies to 16 KiB and multipart to 2 MiB plus 16 KiB, bound request time and preserve HTTP status, WebP bytes
   and `no-store` on responses.

Test the login and list through this path before adding writes. Update
the [infrastructure diagram](../INFRASTRUCTURE.md) with
the local admin data flow when implemented. Keep hosted connections marked
pending.

## 3. Load the queue and inspect a submission

Put response types and ordering helpers in `admin/shared/`, same-origin
requests in `admin/app/utils/flatspaceApi.ts` and selection, loading and
mutation state in `useFlatspaceModeration`. Use the deployed
[handler](../../cloud/aws/lambda/flatspace.cjs) as the contract. All routes
below start at `/api/flatspace-admin/{workspace}/submissions`.

| Request | Response and use |
| --- | --- |
| `GET ?status=pending`, `accepted` or `declined` | `{workspace, submissions}`. Each row has ID, caption, icon, score, status, timestamps and optional position. No IP. |
| `GET /{id}` | One flat record including workspace, `submittedIp` and possible `deleting` flag. No storage key. |
| `GET /{id}/preview` | Authenticated WebP for any status. Use this route even for accepted posts. |
| `PATCH /{id}` | Send only changed fields. The saved row includes workspace but omits IP. |
| `DELETE /{id}` | Send JSON `{}`. Expect `{workspace, deleted: true}`. |

Open **Pending** first. Load one status at a time with a visible Refresh
action. Sort pending oldest first, declined by most recent update and
accepted in storefront order. The API's list order is unspecified. Show a
caption excerpt, rating, status and time on each row. Distinguish loading,
an empty queue, a failed request and a stale list after a failed refresh.

Load detail and preview for the selection only. Show the entire uncropped
photo, caption, rating, current status and last update. Match
[M1 ratings](../../web/app/components/flatspace/Rating.vue), including the
admin's Sarah artwork and joined emoji. Give the rating one accessible label.
Keep the upload time in UTC, ID and IP in a collapsed **Private details**
section. Clear them when leaving the post. Never persist them in browser
storage, diagnostics, screenshots or test reports.

Check workspace and ID wherever returned. Cancel superseded reads, ignore late
results and clear the previous photo before showing another record. A failed
preview gets a retry and blocks acceptance. Keep takedown available. After a
decision, refresh the affected list, announce the result and focus the next
row or empty state. Never apply an action to the next post automatically.

## 4. Edit posts and make decisions

Use plain text and match the [shared validator](../../web/shared/utils/flatspace.ts).
Require nonblank text, show a live count of 1–128 visible characters and
preserve a long paste for correction. Show the proposed caption beneath the
photo. Allow a whole score from 1 to 5, a preset or single emoji, and one
replacement photo. Reuse storefront preparation and the server decoder.
Keep IP and upload time read-only. Saved edits replace the previous version.

Send JSON for text, rating and placement. With a new photo, send a multipart
PATCH with the JSON `changes` and prepared `picture` together. Stage the
private WebP and conditionally update the row before removing the prior photo.
Version the image URL to refresh the preview and public display.

| Current state | Action | Write and visible result |
| --- | --- | --- |
| Pending | Save changes | Patch edited fields. The post stays private. |
| Pending | Accept | Send `status: "accepted"` and all edits in one PATCH. Check the result against the preview. |
| Pending | Decline | Send `status: "declined"`. Keep the record and photo private. |
| Accepted | Save changes | Patch edited fields. Warn that the next public load shows this edit. |
| Accepted | Take down | Send `status: "declined"`. The service clears placement and denies public image access. |
| Declined | Restore for review | Send `status: "pending"`. Acceptance requires a separate review. |
| Declined | Delete permanently | Confirm the irreversible deletion described below. |

Offer Save, Discard and Cancel when unsaved edits would be lost. Disable
duplicate or conflicting actions during a write. Keep edits on validation
failure. Show a sign-in message on 401, explain rejected access on 403 and
refresh missing or conflicting records on 404/409. On timeout or service
failure, reread before retrying. If a write succeeded but refreshing failed,
show both facts. Recheck before accepting. Send the reviewed `updatedAt` in
`If-Match`. The updated service also checks status, time and image key during
the database write. If the post changed, require review again.

**Permanent deletion** is a separate action in Declined. Identify the post
and workspace in a keyboard-accessible confirmation dialog. Explain that the
photo, caption and upload details including IP will be lost. Focus Cancel
first. Escape cancels. Recheck detail before deletion and stop if the record
changed. This is a UI safeguard. The API itself accepts DELETE in any status.

If deletion was interrupted, detail may show `deleting: true` even though
the list only shows Declined. Disable restore and edits. Offer a confirmed
retry even if the image is already gone. If the response was lost, check
detail and list membership before reporting the outcome. Clear the preview
and private fields after removal.

## 5. Arrange the shared feed

Make **Accepted** double as the ordering view. Show the actual display
number, mark the first five as **Landing page**, and distinguish manual
placement from automatic upload order. Every accepted post appears on the
wall. There is no separate featured list.

Start with a **Manual priority** number and **Return to upload order**.
Use positive whole numbers in the UI, storing one less as `position` so
priority 1 sends `0`. Clearing it sends `null`. Explain that smaller numbers
come first and gaps are fine. Show the resulting order before saving.

Match the [public feed](../../cloud/aws/lambda/flatspace.cjs) exactly. Sort
numbered posts first by ascending position, then break ties by `createdAt`
and ID. Unnumbered posts follow by the same timestamp and ID. Highlight tied
priorities. Save one row at a time and reload accepted posts. This avoids
partially saved multi-post moves. Approval time and caption edits never
change the automatic order.

## 6. Verify locally and close the M2 handoff

### Repeatable checks without AWS

- Extend [admin tests](../../admin/tests/browser/dashboard.spec.ts) with phone,
  desktop and keyboard coverage. Exercise demo and generated builds, reload,
  navigation, analytics filters and refresh, private preview, edit and cancel,
  all transitions, confirmation, failed deletion and recovery. The existing
  [Playwright configuration](../../admin/playwright.config.ts) serves static
  files. Add a separate dev run on a free port for the demo and proxy tests.
- Test the proxy with a stub upstream and the browser's native login. Cover
  rejected origins, credentials, paths and workspaces, invalid JSON, late
  responses, conflicts and a lost write response. Inspect generated assets
  for fixture content and secrets. Use synthetic IPs and photos in fixtures.
- Test blank, 128- and 129-character captions, combined emoji, markup as text,
  broken photos and equal priorities. With only A–F uploaded in that order,
  accept in reverse and put F first. Expect **F A B C D** on the landing page
  and **F A B C D E** on the wall. Clear F's priority and expect **A–F**.
- Retain the [M2 service tests](../../cloud/aws/test/flatspace.test.ts). Check
  that client-supplied IP fields are rejected, untrusted forwarding headers
  are ignored and local production storefront preview still blocks writes.

Run from the repository root with [local prerequisites](../DEVELOPMENT.md).

```sh
npm run typecheck --prefix admin
npm test --prefix admin
npm run test:dev --prefix admin
npm run generate --prefix admin
npm run test:e2e --prefix admin
node --test web/scripts/flatspace-proxy.test.mjs
npm run check --prefix cloud/aws
uv run --locked --project tools python -m unittest discover -s tools/tests
git diff --check
```

### Beta service update

**Pending.** The Linux ARM64 package passed local checks. Deploy only
`flatspace-beta` using the service deployment commands in step 3 of the
[M2 rollout record](../workflows/20261221_FLATSPACE_M2.md#first-rollout-record).
Skip initial access and secret setup. Pause beta edits and record the previous
revision and CodePackage. Review the handler separately from the template diff
and verify the deployed package matches the reviewed ZIP. Restart the local
proxies and rebuild the static preview for versioned photo URLs.

If recovery is needed, check the saved post and finish any outstanding private
photo cleanup before redeploying the previous package. Reverting the Lambda
cannot undo edits or recover replaced photos.

### Live beta walkthrough

**Pending.** Use [connected admin](../ADMIN.md#flatspace-moderation) and
[local storefront development and static preview](../DEVELOPMENT.md#flatspace)
with the dedicated local Turnstile widget. Use the connected admin dashboard
for every moderation action. Record results without credentials, IPs or
private images.

1. Inspect the existing M2 post and note the baseline feed order. Leave all
   existing records untouched. Confirm the private preview, IP and UTC time.
   The local IP may belong to the proxy. Hosted viewer IP verification is M4.
2. Submit disposable A–F in order, covering both submission buttons and both
   builds. Verify pending detail, private image access and public image 404s.
   Confirm the beta storefront login cannot open moderator details or previews.
3. On a pending post, change the caption, score, emoji and photo. Undo the
   replacement once, then save all four changes. Reopen it and verify the edits,
   original upload time and IP. Accept out of order and move F ahead of the other
   test posts. Compare the **entire** accepted order including the baseline with
   the wall and its first five with the carousel in both builds. Clear the
   priority, verify upload order, then assign a priority again for the
   takedown test. Check the public fields are only `picture`, `caption`, `iconId`
   and `score`. Replace an accepted photo and switch to the Flat Girl icon.
   Check that placement stays fixed, the image URL changes, the original bytes
   are inaccessible and stale edits fail.
4. Decline a separate pending post. Take down an accepted, manually placed
   post. Verify both feeds exclude them and requests for both image URLs return
   404 with `no-store`. Restore to pending, verify continued privacy, then
   accept and confirm automatic placement and image access.
5. Cancel permanent deletion once, then confirm on a disposable declined
   entry. Check list absence and 404s for detail, preview and public image.
   These checks establish loss of API access. Test removal of the row, IP and
   photo with the in-memory store, including a failure between image and row
   deletion. Record direct verification of the live storage separately if
   available. Clean up only this run's test entries and
   confirm the original feed and Analytics still work.

## Review and handoff

**M3 is ready when** a moderator completes the beta walkthrough from the
dashboard, both local storefront builds agree with the accepted order and
visibility, and the Analytics regression checks pass. Mark any outstanding
checks pending and distinguish fixture results from live evidence.

### December 22 implementation

- Added the [moderation page](../../admin/app/pages/flatspace.vue) at
  `/flatspace/` alongside [Analytics](../../admin/app/pages/index.vue) at
  `/`. Analytics keeps its filters and pauses polling while away. The static
  build includes both pages and their payloads.
- The [development proxy](../../admin/server/dev/moderation.ts) defaults to
  local samples and supports explicit beta access. See [admin setup](../ADMIN.md#flatspace-moderation)
  and the [infrastructure diagram](../INFRASTRUCTURE.md). The deployed API,
  data, permissions and hosting have not changed.
- Admin typecheck, static generation, seven unit tests, one development
  browser walkthrough and ten generated-site browser tests passed. Inspected
  desktop and phone screenshots with sample data. The generated assets
  contained no sample captions, sample IPs or beta gateway hostname.
- The storefront proxy test, 71 AWS tests, example synthesis and 107 Python
  tests passed. The in-memory service test confirmed that a failed row
  deletion after photo removal can be retried.
- The local beta proxy challenged an unauthenticated list request. The live
  beta service rejected storefront credentials through the proxy with 401.
  No admin login was available for successful live access. The live walkthrough
  above remains pending, including private preview, IP, real uploads, ordering,
  moderation and deletion. No existing beta posts were changed.

- Expanded moderation to ratings, emoji and photo replacement. The demo
  browser test covered invalid files, undo, discard, combined approval and
  reopening the edited post. All 13 storefront Flatspace dev tests passed.

**Next handoff** — Deploy the [beta service update](#beta-service-update),
complete the [live walkthrough](#live-beta-walkthrough) and record results here.
M4 owns hosted page and payload routing, admin API routing to each workspace
and production access. The current hosted admin supports Analytics only.
