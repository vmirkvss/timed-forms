-- Shared access: the owner of a form can give full access to other people by
-- email. A person with access can do everything the owner can (edit, publish,
-- see and delete responses, share further) except delete the form itself.
-- Access works once the person signs in with that email AND the email is
-- confirmed, so nobody can claim access just by typing someone else's address.

create table if not exists public.form_members (
  form_id     uuid not null references public.forms(id) on delete cascade,
  email       text not null check (
    email = lower(btrim(email))
    and char_length(email) <= 320
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  added_by    uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (form_id, email)
);
create index if not exists form_members_email_idx on public.form_members (email);

-- Confirmed email of the signed-in user (null if not confirmed).
create or replace function public.current_email() returns text
language sql stable security definer set search_path = public
as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
$$;

create or replace function public.is_form_member(p_form uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.form_members m
     where m.form_id = p_form and m.email = public.current_email()
  );
$$;

create or replace function public.can_manage_form(p_form uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.forms f where f.id = p_form and f.owner_id = auth.uid())
      or public.is_form_member(p_form);
$$;

revoke all on function public.current_email() from public;
revoke all on function public.is_form_member(uuid) from public;
revoke all on function public.can_manage_form(uuid) from public;
grant execute on function public.current_email() to authenticated;
grant execute on function public.is_form_member(uuid) to authenticated;
grant execute on function public.can_manage_form(uuid) to authenticated;

-- Nobody can change who owns a form.
create or replace function public.forms_keep_owner() returns trigger
language plpgsql as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'owner_change_not_allowed' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists forms_keep_owner on public.forms;
create trigger forms_keep_owner before update on public.forms
  for each row execute function public.forms_keep_owner();

-- forms -----------------------------------------------------------------------
drop policy if exists forms_owner_all on public.forms;
drop policy if exists forms_select on public.forms;
drop policy if exists forms_insert on public.forms;
drop policy if exists forms_update on public.forms;
drop policy if exists forms_delete on public.forms;

-- The owner check is written inline (not through can_manage_form) so that
-- INSERT ... RETURNING can see the row it has just created.
create policy forms_select on public.forms for select to authenticated
  using (owner_id = auth.uid() or public.is_form_member(id));
create policy forms_insert on public.forms for insert to authenticated
  with check (owner_id = auth.uid());
create policy forms_update on public.forms for update to authenticated
  using (owner_id = auth.uid() or public.is_form_member(id))
  with check (owner_id = auth.uid() or public.is_form_member(id));
create policy forms_delete on public.forms for delete to authenticated
  using (owner_id = auth.uid());

-- form_keys -------------------------------------------------------------------
drop policy if exists form_keys_owner_all on public.form_keys;
drop policy if exists form_keys_manage on public.form_keys;
create policy form_keys_manage on public.form_keys for all to authenticated
  using (public.can_manage_form(form_id))
  with check (public.can_manage_form(form_id));

-- responses -------------------------------------------------------------------
drop policy if exists responses_owner_read on public.responses;
drop policy if exists responses_owner_delete on public.responses;
drop policy if exists responses_manage_read on public.responses;
drop policy if exists responses_manage_delete on public.responses;
create policy responses_manage_read on public.responses for select to authenticated
  using (public.can_manage_form(form_id));
create policy responses_manage_delete on public.responses for delete to authenticated
  using (public.can_manage_form(form_id));

-- form_members ----------------------------------------------------------------
alter table public.form_members enable row level security;
revoke all on public.form_members from anon;
grant select, insert, delete on public.form_members to authenticated;

drop policy if exists members_select on public.form_members;
drop policy if exists members_insert on public.form_members;
drop policy if exists members_delete on public.form_members;
create policy members_select on public.form_members for select to authenticated
  using (public.can_manage_form(form_id));
create policy members_insert on public.form_members for insert to authenticated
  with check (public.can_manage_form(form_id) and added_by = auth.uid());
create policy members_delete on public.form_members for delete to authenticated
  using (public.can_manage_form(form_id));

-- Who has access to a form: owner's email and the list of people added.
create or replace function public.form_access(p_form uuid) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.can_manage_form(p_form) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'owner_email', (
      select lower(u.email) from public.forms f join auth.users u on u.id = f.owner_id where f.id = p_form
    ),
    'members', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'email', m.email,
                 'created_at', m.created_at,
                 'registered', exists (
                   select 1 from auth.users u where lower(u.email) = m.email and u.email_confirmed_at is not null
                 )
               ) order by m.created_at)
        from public.form_members m
       where m.form_id = p_form
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.form_access(uuid) from public;
grant execute on function public.form_access(uuid) to authenticated;
