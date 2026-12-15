do $verify$
begin
 if not exists(select 1 from public.mvw_retail_ticks where source_id='john-lewis' and state in ('fresh','checked') and finished_at>now()-interval '20 minutes') then
   raise exception 'A valid end-to-end ticket is required before scheduling';
 end if;
 perform cron.schedule('mvw-preview-retail-refresh','*/5 * * * *','select mvw_retail_private.queue_one();');
end $verify$;