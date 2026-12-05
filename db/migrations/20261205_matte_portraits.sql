begin;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mvw-matte-portraits', 'mvw-matte-portraits', false, 4300000,
        array['image/png', 'application/json'])
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1 from storage.buckets
    where id = 'mvw-matte-portraits' and public = false and file_size_limit = 4300000
      and allowed_mime_types @> array['image/png', 'application/json']::text[]
  ) then raise exception 'Matte portrait storage configuration mismatch'; end if;
end;
$$;
commit;
