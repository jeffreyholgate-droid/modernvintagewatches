# Preparing a watch enquiry release

The private shop still supports the studio, sourcing tools and sandbox orders. The separate enquiry build contains the customer pages, a reviewed collection and local photographs. It takes no orders. Visitors can compare a pre-owned example against its original photo or open an email draft about a model. The reference catalogue makes no live stock or price claim.

## Build from a reviewed collection

1. Use Node 24 and the locked dependencies. Run the normal tests, type check and sandbox build.
2. Prepare a folder outside Git with `index.json`, original seller photographs, the corresponding reviewed portraits, and stock images for the exact model references. Keep the review record separate. Do not copy private storage links, preview approval flags, supplier details, order records or pricing. Filenames must be lowercase SHA-256 digests of the image bytes followed by their extensions.
3. The index contains `examples` with `id`, `titleBoutique`, `description`, `original` and `portrait`, and `models` with `brand`, `model`, `reference`, `note` and `stockImage`. All paths start with `/collection/`. Compare condition copy with originals, check usage rights, and record the hash of the reviewed index.
4. Set the public email variables and approved business profile fields in the build environment. Run `node scripts/build-enquiries.mjs <review-folder> <reviewed-index-sha256>`. The build pins the exact index, checks the field list, verifies all assets, matches stock images to their brand and reference and excludes private studio files. Only the explicit customer information fields are read from the build environment.
5. Deploy the contents of `dist-enquiries` as a protected **preview**. It contains a minimal Node 24 package declaration, Vercel settings and a `site` output directory. No dependency installation or server build is required. Configure the deployment as static, with no framework override to Vite. Keep the existing payment rehearsal alias on the full sandbox.
6. Check access without authentication, then browse with an authorised Vercel session. Confirm all files match their expected hashes, the catalogue renders with photos, the email draft targets support and includes the reference, and no staff, order or test payment routes are exposed. Inspect both desktop and mobile views.

## Release and rollback

Confirm commercial hosting, public contact information, the privacy notice, the monitored mailbox and owner approval before promoting the reviewed output. Record the previous production deployment, check the UK homepage and both redirects, and rerun the public smoke tests. If a rollback is required, use the recorded prior deployment only after checking that its old catalogue and order paths are appropriate.

The enquiry site is a fixed selection. Supply or pricing changes in the private shop do not synchronise with it. Build a new reviewed selection to change the displayed watches. The production database restoration is independent of this release. Database migrations, live Stripe configuration and fulfilment checks belong to a separately approved trading release.
