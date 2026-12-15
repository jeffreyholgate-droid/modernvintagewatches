# MVW retail refresh worker

This one-shot Node 24 script runs without a browser. It requires no checkout build, local dependencies, database access or running app. It always connects to the [protected preview](https://mvw-studio-preview.vercel.app/#/admin/retail). It cannot target another deployment or enable a feed. This utility is a fallback. The [preview schedule](retail-background.md) runs independently. Avoid scheduling a duplicate.

## Run a check

Use the existing private preview credential loader or a scheduler secret store to supply these variables to the Node process. The historic names are easy to confuse.

| Variable | Required value |
| --- | --- |
| `MVW_PREVIEW_USER` | The MVW preview **admin password** used by the login endpoint |
| `MVW_PREVIEW_PASS` | The preview **Vercel protection bypass** value for automation |

Do not enter credentials as command arguments, save them in the repository or print them to task logs. These are privileged credentials. Use a trusted account and keep the process and its environment private.

From the repository root, print usage instructions with no network access.

```sh
node scripts/retail-worker.mjs --help
```

Read current coverage without starting a scan. This signs in and reads the protected queue.

```sh
node scripts/retail-worker.mjs --status
```

Run a single due-only refresh and wait for the JSON report.

```sh
node scripts/retail-worker.mjs
```

The script processes connected scans and configured feeds that have not been checked in the last 12 hours. It prioritises selected product pages. Every scan uses the server's automatic due check as well. An admin page or concurrent run may already have checked a source. Import-only entries are never scraped by this script. The worker neither buys nor lists new watches. Refreshes can hide selections whose evidence has lapsed or changed, or restore reviewed selections once the same terms are confirmed.

## Optional external schedule

Use a trusted existing runner with Node 24 and access to the two preview secrets. An hourly trigger is sufficient to check which sources are due. Configure one instance at a time, a 20-minute job timeout and no immediate retries. The worker allows 15 minutes in total, with up to 70 seconds per scan. If a job ends unexpectedly, run `--status` first. A request can have completed on the server even if its response was lost.

On Windows, a task can call the full path to `node.exe` with the absolute script path as its only argument. If credentials are available only through a private loader, use a wrapper that supplies the two variables for the child process and returns its exit code. Do not paste secrets into Task Scheduler. On a Unix host with secrets already injected by its runner, the equivalent hourly cron command is shown below. Replace the two example paths and use the runner’s single-instance option.

```cron
15 * * * * /usr/bin/node /srv/mvw/scripts/retail-worker.mjs
```

The worker writes one JSON line to standard output. Retain reports in private job logs. There are no tokens, listing URLs, watch names, sale prices or raw server diagnostics in that report.

## Interpret the result

| Exit | Status | Meaning |
| --- | --- | --- |
| 0 | `ok` | No failed checks or outstanding coverage warnings detected |
| 0 | `review` | Check incomplete coverage, manual work, hidden selections or approaching expiry in the admin queue |
| 1 | `error` | Authentication, request, verification or scan failure. Review the affected source before retrying |
| 2 | `error` or CLI usage message | Invalid configuration or arguments. Correct the runner setup |

- `dueAtStart` counts connected sources at the beginning. `results` records attempted scans. `already_checked` means the server returned up-to-date coverage without running a new scan.
- `manualSources` counts directory entries in import mode. `sources` reports the latest connected checks, including partial results. Where available, `manualOnly` counts selected offers that still require human verification. `pending` counts supported pages deferred to a later pass. The counts are from the latest batch.
- `selections` gives visibility and changes since the start of this run. Hidden watches are grouped by unavailable source record, stale evidence, or further approval review. `firstExpiryAt` and `expiringWithinTwoHours` use the current 24-hour age limit for visible offers. Recheck [the queue](https://mvw-studio-preview.vercel.app/#/admin/retail) before expiry.
- Some catalogue scans are partial by design. Review warnings separately from transport errors. A successful run does not prove commercial eligibility, guarantee stock or enable checkout.

The worker refuses redirects, missing preview markers and unfamiliar source IDs. When adding a new provider, update the worker's reviewed ID list and rerun the offline tests in `tests/retail-worker.test.ts` with `pnpm test`. The [retail sourcing guide](retail-sourcing.md) explains the individual evidence checks.
