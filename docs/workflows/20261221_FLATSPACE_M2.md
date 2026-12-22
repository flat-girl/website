# Flatspace M2 — first beta service rollout

**December 22, 2026 · Beta rollout complete · No further commands required**

Steps 1–5 record the completed setup in us-east-1. No need to redeploy,
reset the Turnstile secret or repeat the CLI walkthrough. Keep the accepted
beta post for M3 dashboard testing. The hosted storefront and admin
distributions are unchanged. Hosted routes and production deployment belong to M4.

## Prerequisites

Use Node 24, npm, uv, AWS CLI v2 and the ignored project settings in
[access setup](../ACCESS.md). Check the account and role before changes.
The administrator handles only the separate Flatspace access stack. The
project operator handles packaging and the beta service. Existing project
roles, source bucket, beta and admin auth verifiers must be present.

## First rollout record

1. Check the package and both templates. The package command downloads the
   locked Linux ARM64 binaries and writes an ignored ZIP under `.deploy/flatspace/`.

   ```sh
   npm ci --prefix cloud/aws
   npm run check --prefix cloud/aws
   uv run --locked --project tools python tools/flatspace.py package
   make cloud-diff PROFILE=default STACK=flatspace-access
   ```

2. Review the two workspace Lambda roles and the scoped policies attached to
   the project operator and CloudFormation execution roles. Apply only the
   access changes with the administrator session.

   ```sh
   make cloud-deploy PROFILE=default STACK=flatspace-access BOOTSTRAP=1
   ```

3. Review and deploy the beta service. The deploy tool packages the handler,
   stores it under a SHA-256 key in the private source bucket and passes
   `CodeKey` to CloudFormation. Review package changes separately because
   the template diff does not show code-only changes.

   ```sh
   make cloud-diff PROFILE=flat-girl STACK=flatspace-beta
   make cloud-deploy PROFILE=flat-girl STACK=flatspace-beta
   aws cloudformation describe-stacks --profile flat-girl --region us-east-1 --stack-name FlatGirlBetaFlatspace --query 'Stacks[0].[StackStatus,Outputs]'
   ```

4. Match the beta API origin in [the local proxy](../../web/scripts/flatspace-proxy.ts)
   to the stack output. Verify both unauthenticated requests return 401.
   Never put Basic credentials in shell arguments.

   ```sh
   curl -i https://uc47q57oka.execute-api.us-east-1.amazonaws.com/api/flatspace/posts
   curl -i https://uc47q57oka.execute-api.us-east-1.amazonaws.com/api/flatspace-admin/beta/submissions
   ```

5. Configure the existing beta login per [local setup](../DEVELOPMENT.md#flatspace).
   **Completed December 22.** Use the dedicated local Turnstile widget for
   localhost. Keep the signup widget restricted to hosted names. The command
   below prompts for the local widget secret and overwrites only
   `/flat-girl/flatspace/beta/local-turnstile`. Set the public key per
   the local setup guide, then restart Nuxt and rebuild the static preview.

   ```sh
   uv run --locked --project tools python tools/flatspace.py local-turnstile
   ```

6. **Core walkthrough verified.** A live upload reached the private queue.
   Both local builds reflected approval, takedown, restoration and the edited
   caption after reapproval. The [remaining live checks](../plans/flatspace-m2-plan.md#6-verification-and-m3-handoff)
   are pending for M3 dashboard testing.

## Recovery

If provisioning fails, inspect stack events as the corresponding operator.
Correct the failed permission or package and review the diff before retrying.
Do not delete retained buckets or tables to retry a failed stack. For a bad
code update, use the last verified source and lockfile to rebuild the previous
ZIP and redeploy the beta service. Verify its CodePackage output and repeat
the access checks. There was no earlier Flatspace backend at first launch.
The local fallback is explicit mock mode. Leave the hosted sites unchanged.
A soft-deleted post can return to pending. A hard-deleted photo cannot be
recovered through this service.

## Evidence

- December 21 — `FlatGirlFlatspaceAccess` and `FlatGirlBetaFlatspace` created
  successfully. Both deployment commands enabled stack termination protection.
  Initial package SHA-256 was `7dec63a2feb9e1bae702a86cb39ab68a60e0fc1720371459a12bae5bde2bf9cb`.
- Both unauthenticated GETs returned 401 with `Cache-Control: no-store`.
  Both local servers then returned HTTP 200 and an empty real beta feed using
  beta credentials. A cross-origin development request returned 403.
- Updated the beta Lambda to reuse signup Turnstile by default. No signup
  settings or credentials were changed. The current ZIP key ends in
  `7e128a5a620d065862509bd508be2bf8171ce3e1d5bf09133819eef1c47ea834.zip`.
- Both local proxies returned 403 for an invalid Turnstile token. The real
  widget returned [110200](https://developers.cloudflare.com/turnstile/troubleshooting/client-side-errors/error-codes/)
  on both localhost and 127.0.0.1 with the shared widget.
- December 22 — Both local builds loaded the dedicated widget on localhost
  and reached the interactive check. Both returned 403 for invalid tokens.
  The moderator API rejected the beta storefront login with HTTP 401.
- A manual local upload appeared in the authenticated beta queue as pending.
  Both local builds omitted the post from the wall and landing feeds. Each
  returned HTTP 404 with `Cache-Control: no-store` for the direct photo URL.
- After moderator acceptance in beta, Chrome rendered the photo, caption
  and four matching rating icons on the landing page and wall in both builds.
  The same photo URL returned HTTP 200 with `image/webp` and `no-store`.
  Both feeds exposed only `picture`, `caption`, `iconId` and `score` on the post.
- After the moderator declined the accepted post, both builds omitted it
  from the landing and wall feeds. Chrome loaded all four pages without
  rendering the post or requesting its image. The previously working photo
  URL returned HTTP 404 with `Cache-Control: no-store` on both servers.
- The moderator restored the post to pending with an edited caption, then
  accepted it again. The original upload timestamp stayed unchanged. Both
  builds showed the new caption and unchanged rating on the landing page
  and wall. The same photo URL returned HTTP 200 and Chrome decoded the WebP.
- Pending for M3 are private preview, IP verification, additional uploads,
  ordering, decline from pending and permanent deletion of a disposable post.
- Hosted releases and the production service remain pending M4.
