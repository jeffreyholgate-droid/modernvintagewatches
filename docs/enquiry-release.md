# Preparing a watch enquiry release

The private shop still supports the studio, sourcing tools and sandbox orders. The separate enquiry build contains the customer pages, a reviewed collection and local photographs. It takes no orders. Visitors can compare a pre-owned example against its original photo or open an email draft about a model. The reference catalogue makes no live stock or price claim.

## Build from a reviewed collection

1. Use Node 24 and the locked dependencies. Run the normal tests, type check and sandbox build.
2. Prepare a folder outside Git with `index.json`, original seller photographs, the corresponding reviewed portraits, and stock images for the exact model references. Keep the review record separate. Do not copy private storage links, preview approval flags, supplier details, order records or pricing. Filenames must be lowercase SHA-256 digests of the image bytes followed by their extensions.
3. The index contains `examples` with `id`, `titleBoutique`, `description`, `original` and `portrait`, and `models` with `brand`, `model`, `reference`, `note` and `stockImage`. All paths start with `/collection/`. Compare condition copy with originals, check usage rights, and record the hash of the reviewed index.
4. Set `VITE_MVW_SUPPORT_EMAIL` and optionally `VITE_MVW_PRIVACY_EMAIL`. For a sole trader use `VITE_MVW_SELLER_TYPE=sole-trader`. Add the public legal name in `VITE_MVW_SELLER_NAME` and the public address in `VITE_MVW_BUSINESS_ADDRESS` together. The enquiry package excludes returns addresses. Keep the original trading configuration separate.
   Run `node scripts/build-enquiries.mjs <review-folder> <reviewed-index-sha256>`. The build pins the exact index, verifies all assets, matches stock images to brand and reference, bundles licensed local fonts, and rejects private API dependencies. It preserves stock and original photograph files. PNG portraits may be delivered as smaller lossless WebP files after a decoded pixel comparison. This changes the output index and portrait filenames. Check the finished package against its own manifest.
5. Deploy the contents of `dist-enquiries` as a protected **preview**. It contains a minimal Node 24 package declaration, Vercel settings and a `site` output directory. No dependency installation or server build is required. Configure the deployment as static, with no framework override to Vite. Keep the existing payment rehearsal alias on the full sandbox.
6. Check access without authentication, then browse with an authorised Vercel session. Confirm all files match their expected hashes, the catalogue renders with photos, the email draft targets support and includes the reference, and no staff, order or test payment routes are exposed. Inspect both desktop and mobile views.

## Release and rollback

The homepage photograph is illustrative and has no stock record, price or product link. It shows a red and blue GMT-Master II, photographed by [sum sum on Pexels](https://www.pexels.com/photo/close-up-of-luxury-stainless-steel-gmt-watch-38796259/) under the [Pexels licence](https://www.pexels.com/license/). The two JPEGs in `pages/editorial` are the 800 and 1600 pixel downloads from the photographer’s image host. They stay separate from the collection. The build checks both file digests. Preserve the caption and avoid implying endorsement, availability or a dealer relationship.

Use the [offline verification procedure](enquiry-preflight.md) before switching domains. The package command is `pnpm check:enquiries`. Keep the customer review link private until the owner approves the exact checked release.

Build the final customer package with `VERCEL_ENV=production` in the local build process to enforce complete seller details. This flag validates the local build only. A review without an identity has a noindex header and must stay protected. Keep deployment authority separate. Do not treat the absence of a noindex header as authorisation to publish.

Confirm the desktop, tablet and phone layouts with all external font requests blocked. Test reference searches with punctuation removed and accents omitted. Check the photo captions after switching to the original and verify the decoded email subject. Compare hosted file hashes with the Vercel preview toolbar excluded from the request. The toolbar can append a script to the HTML on a preview. The static site itself requires no remote scripts.

Confirm commercial hosting, public contact information, the privacy notice, the monitored mailbox and owner approval before promoting the reviewed output. Record the previous production deployment, check the UK homepage and both redirects, and rerun the public smoke tests. If a rollback is required, use the recorded prior deployment only after checking that its old catalogue and order paths are appropriate.

The enquiry site is a fixed selection. Supply or pricing changes in the private shop do not synchronise with it. Build a new reviewed selection to change the displayed watches. The production database restoration is independent of this release. Database migrations, live Stripe configuration and fulfilment checks belong to a separately approved trading release.
