-- Newer Supabase projects do not grant table privileges to the API roles by
-- default. Owners (role "authenticated") need explicit grants; row level
-- security still limits every row to its owner.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.forms to authenticated;
grant select, insert, update, delete on public.form_keys to authenticated;
grant select, delete on public.responses to authenticated;
