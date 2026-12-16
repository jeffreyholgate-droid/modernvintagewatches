# Check the enquiry package before promotion

The release check runs offline with Node 24 and installed, locked dependencies. Use a trusted checkout of the exact source revision from the review. The check builds a temporary reference site from the reviewed input, then compares its complete file tree with the unpacked release. It never executes the candidate or writes to the shared build directory.

The reference build expects one application script and one application stylesheet before the local font sheet is added. It checks the script, stylesheet, HTML and catalogue for known staff and payment markers and unexpected literal email addresses. The script must contain the exact configured support and privacy mailboxes. These checks catch common mistakes. Confirm each visible address and the recipient of the actual enquiry draft during the protected review.

## Review the candidate

1. Use the public contact variables in [the enquiry build instructions](enquiry-release.md). A production candidate requires the legal seller identity, public address and monitored contact email. Keep returns-only addresses, payment credentials and deployment keys out of this step.
2. Use the SHA-256 of the reviewed input folder’s `index.json`. If the deployment is stored as a ZIP, verify the separate archive checksum before unpacking into a clean folder. The checker expects the directory containing `site`, `package.json` and `vercel.json`.
3. Run the following command from the repository root.

```sh
node scripts/check-enquiry-release.mjs <unpacked-release> <review-folder> <reviewed-index-sha256>
```

A matching rebuild prints a package SHA-256 and exits **2**, indicating review only. The digest covers sorted relative file paths and each file’s SHA-256. It differs from the archive checksum and the input index digest. Record it with the reviewed deployment. Confirm the visible seller details, privacy information, collection and contact links on the protected preview.

## Check the exact approved package

Use the digest recorded during that review after the owner has approved the release. Keep the approval record outside the candidate folder. Never substitute a newly computed digest for the approved one.

```sh
node scripts/check-enquiry-release.mjs <unpacked-release> <review-folder> <reviewed-index-sha256> <approved-package-sha256>
```

Only exit **0** passes the technical check. Exit **1** means the release must stay on hold. Check the profile, preview headers, input digest, dependency versions and candidate files. Rebuild and review any intentional changes. Do not remove a preview marker by hand.

This check does not grant approval, verify a hosting plan, test mailbox delivery, check stock, enable payments or publish. Deploy only the verified files without another server-side build and confirm their hashes after deployment.
