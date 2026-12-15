# Protected preview refresh

The private [sourcing queue](https://mvw-studio-preview.vercel.app/#/admin/retail) remains the source of truth. Checked on 15 December 2026. Browser checks and the one-pass Node utility are fallbacks. The preview now also has a background schedule. Keep production separate.

## Operation

The only target is Supabase project `aognusoolndwhmcprter`, named mvw-recovery-preview. Supabase calls its main branch production. This project is the isolated MVW test environment. The live store uses a different project. The local CLI's implicit link must never be used for these scripts.

[Supabase Cron](https://supabase.com/docs/guides/cron) runs the private function `mvw_retail_private.queue_one()` every five minutes. When all sources are current nothing leaves the database. Each tick chooses at most one due source, with selected product rechecks first, using existing 12-hour due and 24-hour offer expiry rules. A failed invocation has a four-hour cooldown. An incomplete or blocked supplier result records an attempt and waits the usual 12 hours. With all 32 due at once, the last scan should start within 160 minutes while the project is healthy. The daily nominal volume is at most two passes per source. No model or payment API participates.

[Scheduled function invocation](https://supabase.com/docs/guides/functions/schedule-functions) uses pg_net, a public preview JWT in Vault and a separate one-use ticket. The ticket is a random value whose digest, issuing time, source ID and state are stored in a table with row-level security. Tokens expire in two minutes. Only the edge function's own service identity can claim one. Requests cannot select a merchant, URL, action or credentials. Do not put a service key, Vercel bypass, administrative password or payment key in cron. No extra key was issued to an external service.

The managed network extension retains its platform defaults. Its queue schema is outside the public Data API. Keep net, vault, cron and mvw_retail_private outside exposed schemas. The ticket table has no browser permissions. Do not grant direct database roles to customers. The edge function returns only a result word. Failed runs retain previous evidence until the normal eligibility gates hide it.

The deployed edge entry point executes only the server's due-only scan action. It has no merchant-feed secrets. If switching a merchant to an authorised feed, configure it in both execution environments or remove that website ID from the schedule first. Do not leave competing sources for the same channel.

## Inspect and pause

Run the following read-only queries in the preview SQL editor with a privileged operator account. They return no keys or tickets.

```sql
select j.jobname,j.active,j.schedule,d.start_time,d.status
from cron.job j left join cron.job_run_details d on d.jobid=j.jobid
where j.jobname='mvw-preview-retail-refresh'
order by d.start_time desc limit 8;

select source_id,state,issued_at,finished_at
from public.mvw_retail_ticks order by issued_at desc;
```

A successful cron tick only proves the timer ran. Check the individual supplier evidence and the private queue. The state `fresh` means an unnecessary scan was skipped. A row stuck in issued or running for more than five minutes needs attention. Check the function logs and HTTP response status without copying request headers. The table retains one record per source.

To pause, use the Supabase Cron dashboard for this project and disable only `mvw-preview-retail-refresh`. To resume, enable the same job. To remove only the timer run `select cron.unschedule('mvw-preview-retail-refresh');`. This leaves offer snapshots and the manual tools intact. Production has no dependency on this schedule.

## Rebuild

Run `node scripts/build-retail-preview.mjs ../mvw-autoscan/edge` from the repository root. Check the staging directory, project ID, JWT enforcement, type check, regression results and approved retailer IDs. Deploy only mvw-retail-scan to the explicit preview project using the staging folder. The compiled script is generated outside Git and contains no customer records or keys. No generated folder contains a production link.

The setup SQL is a one-time template. Supply the preview public anon JWT only after verifying its role and project, and the list of single-quoted adapter IDs from the protected queue. Never record expanded SQL in Git. The template refuses a repeat install. Start the scheduler only after a positive and negative smoke test. Calling `select mvw_retail_private.queue_one(true);` requests the John Lewis control check. When it reports fresh or checked, the start script can register the timer. The already-installed timer requires no rerun.

## Limits

These checks cover selected catalogue pages, not entire websites. Review [department stores and national jewellers](extra-group.md), [specialists](extra-special.md) and [Shopify retailers](extra-shop.md). John Lewis reductions can enter the private price history list. Chisholm Hunter and First Class Watches both returned access denials during the December checks. Their restricted access remains a commercial dependency. An authorised feed takes precedence on the Vercel preview. No condition, RRP, resale permissions or image rights are inferred from a headline discount. A price drop cannot change the storefront until independently verified and reviewed.
