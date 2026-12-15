-- Isolated MVW preview only. Apply via the guarded staging script.
-- Keep deployment and scheduling separate until a single-use ticket succeeds.
begin;
do $guard$
begin
  if not exists (select 1 from public.settings where id='storefront-preview:new-watches:v1')
    or not exists (select 1 from public.settings where id='retail-watch:v1:john-lewis')
    or to_regclass('public.mvw_retail_ticks') is not null
    or exists(select 1 from vault.secrets where name='mvw_retail_preview_public') then
      raise exception 'Unrecognised preview or scheduler already configured';
  end if;
end $guard$;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
revoke usage on schema cron from public,anon,authenticated;
create schema mvw_retail_private;
revoke all on schema mvw_retail_private from public, anon, authenticated;
create table public.mvw_retail_ticks (
  source_id text primary key,
  ticket_hash text not null unique,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '2 minutes',
  finished_at timestamptz,
  request_id bigint,
  state text not null check (state in ('issued','running','fresh','checked','error'))
);
alter table public.mvw_retail_ticks enable row level security;
revoke all on table public.mvw_retail_ticks from public,anon,authenticated,service_role;
grant select,update(state,finished_at) on table public.mvw_retail_ticks to service_role;
do $vault$
begin
  perform vault.create_secret('__PREVIEW_PUBLIC_JWT__','mvw_retail_preview_public','Only the preview public anon key. No admin or service keys.');
end $vault$;

create function mvw_retail_private.queue_one(smoke boolean default false)
returns text language plpgsql security invoker set search_path='' as $body$
declare
  target text;
  nonce text;
  public_token text;
  new_request bigint;
begin
  if not pg_try_advisory_xact_lock(733619128538) then return 'busy';end if;
  if not exists(select 1 from public.settings where id='storefront-preview:new-watches:v1') then return 'disabled';end if;
  if smoke then
    target:='john-lewis';
  else
    -- Only a server-owned shortlist of fixed adapter IDs can be dispatched.
    with watches as (
      select id, case when id='manual' then s.data->'productCheck'->>'checkedAt'
                        else s.data->>'checkedAt' end as stamp
      from unnest(array[__SOURCE_IDS__]::text[]) as batch(id)
      left join lateral (select st.data from public.settings st where st.id='retail-watch:v1:'||batch.id) s on true
    )
    select w.id into target from watches w
    left join public.mvw_retail_ticks t on t.source_id=w.id
    where (w.stamp is null or w.stamp::timestamptz<=now()-interval '12 hours')
      and (t.issued_at is null or t.issued_at<now()-interval '4 hours')
    order by (w.id='manual') desc,w.stamp asc nulls first,w.id limit 1;
  end if;
  if target is null then return 'fresh';end if;
  select decrypted_secret into strict public_token from vault.decrypted_secrets where name='mvw_retail_preview_public';
  nonce:=encode(extensions.gen_random_bytes(32),'hex');
  select net.http_post(url:='https://aognusoolndwhmcprter.supabase.co/functions/v1/mvw-retail-scan',
    body:='{}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||public_token,'X-MVW-Ticket',nonce),
    timeout_milliseconds:=90000) into new_request;
  insert into public.mvw_retail_ticks(source_id,ticket_hash,request_id,state)
  values(target,encode(extensions.digest(nonce,'sha256'),'hex'),new_request,'issued')
  on conflict(source_id) do update set ticket_hash=excluded.ticket_hash,request_id=excluded.request_id,
    issued_at=excluded.issued_at,expires_at=excluded.expires_at,state='issued',finished_at=null;
  return target;
end $body$;
revoke execute on function mvw_retail_private.queue_one(boolean) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
