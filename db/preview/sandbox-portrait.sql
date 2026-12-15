-- Private sandbox only. Apply to the isolated review database, never to production.
-- One named test watch, independently of the rules for publishing complete galleries.
begin;

create or replace function public.mvw_sandbox_portrait()
returns table (item_id text, cover_hash text, source_url text)
language sql stable security definer set search_path = '' as $$
  select i.id, a.data->>'coverHash', s.data->>'sourceUrl'
  from public.settings a
  join public.items i on i.id=a.data->>'itemId'
  join public.settings s on s.id='photo-selection:'||i.id
  where a.id='storefront-preview:sandbox-portrait:v1'
    and i.status='ACTIVE' and i.publish_state='DRAFT' and i.category='WATCH'
    and s.data->>'decision'='suitable' and s.data->>'revision'=a.data->>'revision'
    and s.data->>'sourceUrl'=a.data->>'sourceUrl' and i.image_urls ? (s.data->>'sourceUrl')
    and a.data->>'coverHash' ~ '^[a-f0-9]{64}$'
    and a.data->'listing'=jsonb_build_array(i.ebay_item_id,i.url,i.title_raw,i.title_boutique,i.description,
      i.price_gbp,i.shipping_gbp,i.seller_name,i.image_urls)
    and exists(select 1 from public.settings where id='storefront-preview:new-watches:v1');
$$;

create or replace function public.mvw_reserve_sandbox_portrait(p_checkout_key uuid,p_checkout_origin text,p_lines jsonb,p_cover_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  line jsonb := p_lines->0;
  watch public.items%rowtype;
  prior public.orders%rowtype;
  policy jsonb;
  quote jsonb;
  oid uuid;
  total bigint;
begin
  if p_checkout_key is null or p_checkout_origin is distinct from 'https://mvw-studio-preview.vercel.app'
      or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)<>1
      or jsonb_typeof(line->'itemId') is distinct from 'string'
      or jsonb_typeof(line->'amountPence') is distinct from 'number'
      or p_cover_hash is null or p_cover_hash !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_ORDER'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mvw-checkout:' || p_checkout_key::text,0));
  select * into prior from public.orders where checkout_key=p_checkout_key for update;
  if found then
    if prior.checkout_origin<>p_checkout_origin or
       (select array_agg(item_id) from public.order_lines where order_id=prior.id) is distinct from array[line->>'itemId']
       then raise exception 'CHECKOUT_KEY_REUSED'; end if;
    return public.mvw_order_json(prior.id);
  end if;
  select data into policy from public.settings where id='default' for share;
  if not found then raise exception 'INVALID_PRICING_SETTINGS'; end if;
  select * into watch from public.items where id=line->>'itemId' for update;
  if not found then raise exception 'ITEM_UNAVAILABLE'; end if;
  perform 1 from public.settings where id in ('storefront-preview:sandbox-portrait:v1','photo-selection:'||watch.id) order by id for share;
  if not exists(select 1 from public.mvw_sandbox_portrait() a where a.item_id=watch.id and a.cover_hash=p_cover_hash)
    or exists(select 1 from public.inventory_reservations where item_id=watch.id) then raise exception 'ITEM_UNAVAILABLE'; end if;
  quote := public.mvw_pricing_quote(watch.price_gbp,watch.shipping_gbp,watch.category,policy);
  if line->'pricing' is distinct from quote or line->'amountPence' is distinct from quote->'retailPricePence'
    then raise exception 'PRICE_CHANGED'; end if;
  total := (quote->>'retailPricePence')::bigint;
  insert into public.orders(checkout_key,checkout_origin,total_pence)
    values(p_checkout_key,p_checkout_origin,total) returning id into oid;
  insert into public.order_lines(order_id,item_id,title,amount_pence,source_url,ebay_item_id,pricing_snapshot)
    values(oid,watch.id,coalesce(nullif(btrim(watch.title_boutique),''),watch.title_raw),total,watch.url,watch.ebay_item_id,quote);
  insert into public.inventory_reservations(item_id,order_id) values(watch.id,oid);
  update public.items set status='RESERVED',updated_at=now() where id=watch.id;
  return public.mvw_order_json(oid);
end;
$$;
revoke all on function public.mvw_sandbox_portrait(), public.mvw_reserve_sandbox_portrait(uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.mvw_sandbox_portrait(), public.mvw_reserve_sandbox_portrait(uuid,text,jsonb,text) to service_role;
commit;
