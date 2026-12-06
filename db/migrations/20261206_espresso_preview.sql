begin;

alter table public.items add column if not exists espresso_preview_cover jsonb;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mvw-espresso-covers', 'mvw-espresso-covers', false, 4300000, array['image/webp'])
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1 from storage.buckets where id = 'mvw-espresso-covers' and not public
      and file_size_limit = 4300000 and allowed_mime_types = array['image/webp']
  ) then raise exception 'ESPRESSO_STORAGE_MISMATCH'; end if;
end;
$$;

create or replace function public.mvw_clear_espresso_preview_cover()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.image_urls is distinct from old.image_urls then
    new.espresso_preview_cover := null;
  end if;
  return new;
end;
$$;
drop trigger if exists mvw_espresso_source_change on public.items;
create trigger mvw_espresso_source_change before update of image_urls on public.items
for each row execute function public.mvw_clear_espresso_preview_cover();
revoke all on function public.mvw_clear_espresso_preview_cover() from public, anon, authenticated;

commit;
