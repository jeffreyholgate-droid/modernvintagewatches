import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

// Offline only. No environment, credentials, network client, database URL or persistent data directory.
// Both the backdrop and Oak migrations replace the same trigger function. Oak must run last.
const migrations = [
  '20261122_orders.sql',
  '20261122_retail_pricing.sql',
  '20261124_order_operations.sql',
  '20261124_watch_photos.sql',
  '20261124_watch_backdrops.sql',
  '20261124_oak_study_gallery.sql',
  '20261205_matte_portraits.sql',
  '20261206_espresso_preview.sql',
];

async function legacyDatabase(db: PGlite) {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema storage;
    create table storage.buckets (
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
    );
    -- Recreate Supabase's permissive defaults, including the server's pre-existing
    -- TRUNCATE, REFERENCES and TRIGGER privileges on the legacy tables.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  await db.exec(await readFile('db/schema.sql', 'utf8'));
  // A synthetic reconstruction of the aggregate November audit. No customer or seller data.
  await db.exec(`
    insert into public.items(id, ebay_item_id, url, title_raw, price_gbp,
      seller_name, seller_feedback_percent, seller_feedback_score, category, location_country,
      image_urls, status, last_seen_at, first_seen_at, publish_state, score)
    select 'fixture-' || n, 'source-' || n,
      case when n <= 76 then 'https://example.invalid/' || n else 'https://example.invalid/mock' end,
      'Fixture ' || n, 100, 'test', 100, 10,
      case when n <= 181 then 'WATCH' when n <= 286 then 'HANDBAG' else 'JEWELLERY' end,
      'GB', '["https://example.invalid/image.png"]'::jsonb,
      case when n between 41 and 76 then 'ENDED' else 'ACTIVE' end, now(), now(),
      case when n <= 8 then 'PUBLISHED' else 'UNPUBLISHED' end, 0
    from generate_series(1, 391) n;
    insert into public.logs(ts, level, message)
      select now(), 'INFO', 'Fixture ' || n from generate_series(1, 122) n;
    insert into public.settings(id, data) values
      ('default', '{"marginPercent":{"WATCH":20,"HANDBAG":20,"JEWELLERY":20}}');
    revoke all on public.items, public.settings, public.logs from public, anon, authenticated;
    grant all on sequence public.logs_id_seq to service_role;
  `);
  for (const table of ['items', 'settings', 'logs']) {
    await db.exec(`
      alter table public.${table} enable row level security;
      create policy mvw_server_access on public.${table} for all to service_role using(true) with check(true);
    `);
  }
}

async function snapshot(db: PGlite) {
  // Compare every existing field for every row, including timestamps, while permitting additive columns.
  return (await db.query(`
    select
      (select md5(jsonb_agg(to_jsonb(i) - array['photo_review','oak_photo_review','espresso_preview_cover']
        order by id)::text) from public.items i) as items,
      (select md5(jsonb_agg(to_jsonb(s) order by id)::text) from public.settings s) as settings,
      (select md5(jsonb_agg(to_jsonb(l) order by id)::text) from public.logs l) as logs,
      (select last_value from public.logs_id_seq) as log_sequence
  `)).rows[0];
}

test('offline upgrade from the existing production inventory schema', async t => {
  // Never auto-apply unreviewed SQL or files from db/preview.
  const files = (await readdir('db/migrations')).filter(name => name.endsWith('.sql'));
  assert.deepEqual(files.sort(), [...migrations].sort(), 'Review new migrations and their order before rehearsal');
  const db = new PGlite({ extensions: { pgcrypto } });
  t.after(() => db.close());
  await legacyDatabase(db);
  const before = await snapshot(db);
  for (const name of migrations) {
    await db.exec(await readFile('db/migrations/' + name, 'utf8'));
    assert.deepEqual(await snapshot(db), before, name + ' changed existing catalogue, settings or logs');
  }

  await t.test('all existing publications survive, with no implied approvals or imported orders', async () => {
    assert.deepEqual((await db.query(`
      select count(*)::int as items, count(*) filter (where publish_state='PUBLISHED')::int as published,
        count(*) filter (where status='ENDED')::int as ended,
        count(*) filter (where url='https://example.invalid/mock' and publish_state='UNPUBLISHED')::int as mocks,
        count(*) filter (where photo_review is not null or oak_photo_review is distinct from '[]'::jsonb
          or espresso_preview_cover is not null)::int as reviewed
      from public.items
    `)).rows, [{ items: 391, published: 8, ended: 36, mocks: 315, reviewed: 0 }]);
    for (const table of ['orders', 'order_lines', 'order_operations', 'inventory_reservations', 'stripe_events']) {
      assert.deepEqual((await db.query('select * from public.' + table + ' limit 1')).rows, []);
    }
    assert.deepEqual((await db.query(`
      select id, public, file_size_limit::int as bytes, allowed_mime_types as formats
      from storage.buckets order by id
    `)).rows, [
      { id: 'mvw-espresso-covers', public: false, bytes: 4300000, formats: ['image/webp'] },
      { id: 'mvw-matte-portraits', public: false, bytes: 4300000, formats: ['image/png', 'application/json'] },
      { id: 'mvw-oak-study', public: false, bytes: 4300000, formats: ['image/png'] },
    ]);
  });

  await t.test('RLS, effective browser restrictions and service-only order access survive', async () => {
    const tables = ['items','logs','settings','orders','order_lines','inventory_reservations','stripe_events','order_operations'];
    for (const table of tables) {
      const editable = ['items', 'settings', 'logs'].includes(table);
      assert.deepEqual((await db.query(`
        select relrowsecurity as rls, has_table_privilege('service_role', oid, 'select') as readable,
          has_table_privilege('service_role', oid, 'insert') as insertable,
          has_table_privilege('service_role', oid, 'update') as updatable,
          has_table_privilege('service_role', oid, 'delete') as deletable
        from pg_class where oid=$1::regclass
      `, ['public.' + table])).rows, [{ rls: true, readable: table !== 'order_operations',
        insertable: editable, updatable: editable, deletable: editable }], table);
      if (!editable) {
        assert.deepEqual((await db.query(`
          select has_table_privilege('service_role',$1::regclass,'truncate,references,trigger') as elevated
        `, ['public.' + table])).rows, [{ elevated: false }], table);
      }
    }
    for (const role of ['anon', 'authenticated']) {
      assert.deepEqual((await db.query(`
        select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' and (
          has_table_privilege($1::name, oid, 'select,insert,update,delete,truncate,references,trigger')
          or has_any_column_privilege($1::name, oid, 'select,insert,update,references'))
      `, [role])).rows, [], role);
      assert.deepEqual((await db.query(`
        select proname from pg_proc where pronamespace='public'::regnamespace and proname like 'mvw_%'
          and has_function_privilege($1::name, oid, 'execute')
      `, [role])).rows, [], role);
      assert.deepEqual((await db.query(`
        select has_sequence_privilege($1::name,'public.logs_id_seq','usage,select,update') as accessible
      `, [role])).rows, [{ accessible: false }]);
    }
    const grants = await db.query<{name:string}>(`
      select proname as name from pg_proc where pronamespace='public'::regnamespace and proname like 'mvw_%'
        and has_function_privilege('service_role', oid, 'execute')
    `);
    assert.deepEqual(grants.rows.map(row => row.name).sort(), [
      'mvw_apply_stripe_event','mvw_attach_checkout_session','mvw_get_order_by_checkout_key',
      'mvw_get_order_by_id','mvw_list_recent_orders','mvw_order_json','mvw_order_operations',
      'mvw_pricing_quote','mvw_record_order_operation','mvw_reserve_order','mvw_valid_watch_mask',
    ].sort());
  });

  await db.exec('set role service_role');
  await t.test('server health reads work and the existing margin produces a non-VAT pricing snapshot', async () => {
    await db.query('select id, photo_review, oak_photo_review, espresso_preview_cover from public.items limit 1');
    await db.query('select id, ts, level, message from public.logs limit 1');
    await db.query('select pricing_snapshot from public.order_lines limit 1');
    assert.deepEqual((await db.query('select public.mvw_list_recent_orders(1) as orders')).rows, [{ orders: [] }]);
    assert.deepEqual((await db.query('select * from public.mvw_order_operations(array[]::uuid[])')).rows, []);
    assert.deepEqual((await db.query(`
      select q->>'vatMode' as vat, (q->>'marginBps')::int as margin
      from (select public.mvw_pricing_quote(100,0,'WATCH',data) as q from settings where id='default') s
    `)).rows, [{ vat: 'NOT_REGISTERED', margin: 2000 }]);
  });

  await t.test('the Oak guard still rejects unreviewed publication and source changes clear approvals', async () => {
    const oak = { itemId: 'fixture-9', sourceSha256: 'a'.repeat(64), outputSha256: 'b'.repeat(64) };
    const review = JSON.stringify([{ url:'https://example.invalid/image.png', tone:'original', oak }]);
    await assert.rejects(db.query(`
      update public.items set publish_state='PUBLISHED', photo_review=$1 where id='fixture-9'
    `, [review]), /OAK_STUDIO_REVIEW_REQUIRED/);
    await db.query(`
      update public.items set publish_state='PUBLISHED', photo_review=$1, oak_photo_review=$1,
        espresso_preview_cover='{}' where id='fixture-9'
    `, [review]);
    await db.query(`update public.items set image_urls='["https://example.invalid/changed.png"]' where id='fixture-9'`);
    assert.deepEqual((await db.query(`
      select publish_state, photo_review, oak_photo_review, espresso_preview_cover
      from public.items where id='fixture-9'
    `)).rows, [{ publish_state:'DRAFT', photo_review:null, oak_photo_review:[], espresso_preview_cover:null }]);
  });

  await t.test('test-only Stripe functions reject live sessions and events', async () => {
    await assert.rejects(db.query("select public.mvw_attach_checkout_session(gen_random_uuid(), 'cs_live_fixture')"),
      /INVALID_ORDER/);
    await assert.rejects(db.query(`
      select public.mvw_apply_stripe_event('evt_fixture','checkout.session.completed',
        gen_random_uuid(),'cs_test_fixture',100,'gbp','paid',true)
    `), /INVALID_EVENT/);
  });
});
