.DEFAULT_GOAL := help

UV ?= uv
PYTHON = $(UV) run --locked --project tools python
DRY_RUN ?= 0
BOOTSTRAP ?= 0

# Quote values as shell arguments; require an explicit AWS profile/destination.
quote = '$(subst ','"'"',$(1))'
required = $(if $(strip $($(1))),$(call quote,$($(1))),$(error Set $(1); see make help))
profile = --profile $(call required,PROFILE)
site_env = --env $(call required,SITE_ENV)
dry_run = $(if $(filter 1,$(DRY_RUN)),--dry-run,$(if $(filter 0,$(DRY_RUN)),,$(error DRY_RUN must be 0 or 1)))
bootstrap = $(if $(filter 1,$(BOOTSTRAP)),--bootstrap,$(if $(filter 0,$(BOOTSTRAP)),,$(error BOOTSTRAP must be 0 or 1)))
release = $(if $(strip $(RELEASE)),--release $(call quote,$(RELEASE)))
no_dry_run = $(if $(filter 0,$(DRY_RUN)),,$(error This target does not support DRY_RUN; use cloud-diff for infrastructure previews))

.PHONY: help server server-down admin-server admin-server-down cloud-preflight cloud-diff cloud-deploy beta-auth beta-auth-migrate beta-enabled \
        sources-import sources-pull image-crop images-prepare images-ensure images-check \
        site-build site-publish site-verify site-rollback signup-secrets signup-preflight signup-status signup-enabled

help:
	@printf '%s\n' \
	  'Run from the repository root. AWS targets require PROFILE explicitly.' \
	  '' \
	  '  make server             (run the storefront on localhost and the LAN)' \
	  '  make server-down        (stop this checkout’s storefront dev server)' \
	  '  make admin-server       (run admin on 127.0.0.1:3010 with demo data)' \
	  '  make admin-server FLAT_GIRL_ADMIN_FLATSPACE_TARGET=beta  (live beta moderation)' \
	  '  make admin-server-down  (stop this checkout’s admin dev server)' \
	  '  make wordart      (rebuild both storefront titles)' \
	  '  make cloud-preflight PROFILE=default' \
	  '  make cloud-diff PROFILE=default STACK=access' \
	  '  make cloud-deploy PROFILE=default STACK=access BOOTSTRAP=1' \
	  '  make cloud-deploy PROFILE=flat-girl STACK=certificates' \
	  '  make beta-auth PROFILE=flat-girl' \
	  '  make beta-enabled PROFILE=flat-girl ENABLED=false' \
	  '  make images-prepare  (sync raw additions/removals, refresh manifest and render locally)' \
	  '  make image-crop  (overwrite raw Sarah icon using constants in tools/crop_icon.py)' \
	  '  make sources-import PROFILE=flat-girl DRY_RUN=1' \
	  '  make sources-pull PROFILE=flat-girl' \
	  '  make images-ensure PROFILE=flat-girl DRY_RUN=1' \
	  '  make images-check PROFILE=flat-girl' \
	  '  make site-build PROFILE=flat-girl-beta SITE_ENV=beta' \
	  '  make site-publish PROFILE=flat-girl-beta SITE_ENV=beta DRY_RUN=1' \
	  '  make site-verify PROFILE=flat-girl-beta SITE_ENV=beta' \
	  '  make site-rollback PROFILE=flat-girl-beta SITE_ENV=beta RELEASE=release-id' \
	  '  make signup-secrets PROFILE=flat-girl [KEY=turnstile|brevo]  (shared keys)' \
	  '  make signup-preflight PROFILE=flat-girl SITE_ENV=beta' \
	  '  make signup-status PROFILE=flat-girl SITE_ENV=beta' \
	  '  make signup-enabled PROFILE=flat-girl SITE_ENV=beta ENABLED=false DRY_RUN=1' \
	  '  make signup-notifications PROFILE=flat-girl SITE_ENV=production ACTION=status|seed|enable|test|disable' \
	  '  make shopify-check  (read product only; private token prompt)' \
	  '  make shopify-test  (create one-unit cart and open checkout; private token prompt)' \
	  '' \
	  'DRY_RUN=1 previews supported operations; omit it to perform them.' \
	  'site-publish uses the latest local build for SITE_ENV.' \
	  'site-verify optionally accepts RELEASE; site-rollback requires it.' \
	  'Meta: make meta-secrets/meta-config/meta-status/meta-test; see docs/META.md.' \
	  'Admin: make admin-build/admin-auth/admin-preflight/admin-publish/admin-verify/admin-rollback; see docs/ADMIN.md.' \
	  'See docs/ACCESS.md and docs/DEPLOYMENT.md for rollout order.'

# npm invokes Nuxt through this checkout's bin path, including when started manually.
server server-down: dev_server_dir = web
admin-server admin-server-down: dev_server_dir = admin
dev_server_pids = ps -Ao pid=,command= | awk -v cli=$(call quote,$(CURDIR)/$(dev_server_dir)/node_modules/.bin/nuxt) \
  '{ pid = $$1; if (sub(/^[[:space:]]*[0-9]+[[:space:]]+([^[:space:]]*\/)?node[[:space:]]+/, "") && index($$0 " ", cli " dev ") == 1) print pid }'

server admin-server:
	@if [ -n "$$($(dev_server_pids))" ]; then echo 'Dev server is already running.'; \
	else cd $(dev_server_dir) && exec npm run dev; fi

server-down admin-server-down:
	@pids="$$($(dev_server_pids))"; \
	if [ -n "$$pids" ]; then kill -TERM $$pids; \
	else echo 'Dev server is already stopped.'; fi

.PHONY: wordart
wordart:
	$(PYTHON) print/editor/wordart/build_title.py

cloud-preflight:
	$(PYTHON) tools/cloud.py preflight $(profile) --read-only

.PHONY: shopify-check shopify-test
shopify-check:
	$(PYTHON) tools/shopify.py --read-only

shopify-test:
	$(no_dry_run)$(PYTHON) tools/shopify.py $(if $(strip $(VARIANT)),--variant $(call quote,$(VARIANT)))

cloud-diff:
	$(PYTHON) tools/cloud.py diff $(profile) --stack $(call required,STACK)

cloud-deploy:
	$(no_dry_run)$(PYTHON) tools/cloud.py deploy $(profile) --stack $(call required,STACK) $(bootstrap)

beta-auth:
	$(no_dry_run)$(PYTHON) tools/cloud.py auth set $(profile)

beta-auth-migrate:
	$(no_dry_run)$(PYTHON) tools/cloud.py auth migrate $(profile)

beta-enabled:
	$(no_dry_run)$(PYTHON) tools/cloud.py beta-enabled $(profile) --value $(call required,ENABLED)

image-crop:
	$(PYTHON) tools/crop_icon.py

images-prepare:
	$(if $(filter 0,$(DRY_RUN)),,$(error images-prepare does not support DRY_RUN; it updates the local manifest and outputs))$(PYTHON) tools/prepare_images.py --refresh-manifest

sources-import:
	$(PYTHON) tools/remote_images.py sources import $(profile) $(dry_run)

sources-pull:
	$(PYTHON) tools/remote_images.py sources pull $(profile) $(dry_run)

images-ensure:
	$(PYTHON) tools/remote_images.py variants ensure $(profile) $(dry_run)

images-check:
	$(PYTHON) tools/remote_images.py variants check $(profile)

site-build:
	$(PYTHON) tools/deploy_site.py build $(profile) $(site_env)

site-publish:
	$(if $(filter command line,$(origin RELEASE)),$(error Unexpected make variable RELEASE for $@))
	$(PYTHON) tools/deploy_site.py publish $(profile) $(site_env) $(dry_run)

site-verify:
	$(PYTHON) tools/deploy_site.py verify $(profile) $(site_env) $(release)

site-rollback:
	$(PYTHON) tools/deploy_site.py rollback $(profile) $(site_env) --release $(call required,RELEASE) $(dry_run)

signup-secrets:
	$(no_dry_run)$(PYTHON) tools/signup.py secrets $(profile) $(if $(strip $(KEY)),--key $(call quote,$(KEY)))

signup-preflight:
	$(PYTHON) tools/signup.py preflight $(profile) $(site_env)

signup-status:
	$(PYTHON) tools/signup.py status $(profile) $(site_env)

.PHONY: signup-notifications
signup-notifications:
	$(no_dry_run)$(PYTHON) tools/notifications.py $(call required,ACTION) $(profile) $(site_env)

signup-enabled:
	$(PYTHON) tools/signup.py enabled $(profile) $(site_env) --value $(call required,ENABLED) $(dry_run)

.PHONY: meta-secrets meta-config meta-status meta-test
meta-secrets:
	$(no_dry_run)$(PYTHON) tools/meta.py secrets $(profile) $(site_env)

meta-config:
	$(PYTHON) tools/meta.py configure $(profile) $(site_env) $(if $(strip $(MODE)),--mode $(call quote,$(MODE))) $(if $(strip $(GRAPH_VERSION)),--version $(call quote,$(GRAPH_VERSION))) $(if $(filter false,$(VIEW_ENABLED)),--no-view) $(if $(filter false,$(LEAD_ENABLED)),--no-lead) $(dry_run)

meta-status:
	$(PYTHON) tools/meta.py status $(profile) $(site_env)

meta-test:
	$(no_dry_run)$(PYTHON) tools/meta.py test $(profile) $(site_env) --event $(call required,EVENT)

.PHONY: admin-build admin-auth admin-preflight admin-publish admin-verify admin-rollback
admin-build:
	$(PYTHON) tools/admin.py build

admin-auth:
	$(no_dry_run)$(PYTHON) tools/admin.py auth $(profile)

admin-preflight:
	$(PYTHON) tools/admin.py preflight $(profile)

admin-publish:
	$(PYTHON) tools/admin.py publish $(profile) $(release) $(dry_run)

admin-verify:
	$(PYTHON) tools/admin.py verify $(profile) $(release) $(if $(filter 1,$(ROLLUPS)),--rollups)

admin-rollback:
	$(PYTHON) tools/admin.py rollback $(profile) --release $(call required,RELEASE) $(dry_run)
