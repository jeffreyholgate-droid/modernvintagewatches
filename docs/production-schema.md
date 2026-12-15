# Rehearse the production schema upgrade

Run `node --test tests/production-schema.test.ts` from the repository root on Node 24 with the development dependencies installed. The same test runs in the main regression suite. It builds a disposable in-memory PostgreSQL database using PGlite and synthetic data. It accepts no connection string and reads no credentials.

The starting shape reflects the 22 November inventory audit with 391 listings, eight published, one settings record and 122 log entries. The test compares all pre-existing row fields after each migration. It checks role grants, row security, private bucket settings, photo approval and invalidation, order reads, pricing and rejection of live payment data. It models the Supabase bucket table locally. Actual Storage access, object contents, hosted API permissions, service availability and real inventory still need separate verification.

## Dependencies

The rehearsal creates its empty fixture using `db/schema.sql`. A restored production project already has its base tables. Check its current schema and migration history before choosing any changes. The test uses this explicit order under `db/migrations`.

1. `20261122_orders.sql`
2. `20261122_retail_pricing.sql`
3. `20261124_order_operations.sql`
4. `20261124_watch_photos.sql`
5. `20261124_watch_backdrops.sql`
6. `20261124_oak_study_gallery.sql`
7. `20261205_matte_portraits.sql`
8. `20261206_espresso_preview.sql`

Alphabetical execution would put the Oak migration before the backdrop migration and replace the stronger publication guard. Order operations creates a table and functions unconditionally. Replaying that migration on an upgraded database fails. Keep `db/preview`, sandbox orders, preview jobs, sample images and preview approvals out of production.

## Before a production change

- Confirm the target project matches the production environment. Record a read-only inventory, publication, grants and schema baseline. Include order operations, photo columns, triggers and storage buckets alongside `db/inspect.sql`. The November audit recorded elevated server privileges on the three original tables, including `TRUNCATE`. Review those grants separately. These migrations restrict the new order tables and leave those older server grants in place.
- Take an encrypted backup and verify restoration on an isolated clone. Include storage objects separately. Rehearse only the missing migrations on that clone and compare row contents, roles and policies. A successful synthetic test cannot verify the hosted backup.
- Check the server health endpoint and real public catalogue responses. Selection decisions live in settings and depend on the exact source gallery. A published flag alone does not qualify a watch for display. Recheck current availability, cost and cover approvals before release.
- Keep payments disabled. The tested order functions reject live Stripe sessions and events. A separate reviewed payment implementation and rollout are needed before real transactions.
