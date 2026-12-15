-- Rename default site label Main Factory → HK TP2 (user-facing: live, kiosk, history, export).
update public.sites
set name = 'HK TP2'
where name = 'Main Factory'
   or id = '00000000-0000-4000-8000-000000000001';
