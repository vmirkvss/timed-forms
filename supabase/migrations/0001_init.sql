-- Timed Forms: schema, row level security and the public RPC for participants.
-- Safe to run once on a fresh Supabase project (SQL Editor -> paste -> Run).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.forms (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title       text not null default 'Новая форма' check (char_length(title) <= 300),
  content     jsonb not null default '{}'::jsonb check (jsonb_typeof(content) = 'object'),
  published   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint forms_content_size check (pg_column_size(content) < 1000000)
);
create index if not exists forms_owner_idx on public.forms (owner_id, updated_at desc);

-- Answer keys live apart from the form so anonymous participants can never read them.
create table if not exists public.form_keys (
  form_id  uuid primary key references public.forms(id) on delete cascade,
  keys     jsonb not null default '{}'::jsonb check (jsonb_typeof(keys) = 'object')
);

create table if not exists public.responses (
  id                uuid primary key,
  form_id           uuid not null references public.forms(id) on delete cascade,
  participant_code  text not null check (char_length(participant_code) between 1 and 32),
  status            text not null check (status in ('in_progress', 'completed', 'declined')),
  answers           jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  timings           jsonb not null default '{}'::jsonb check (jsonb_typeof(timings) = 'object'),
  meta              jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object'),
  last_page         int not null default 0 check (last_page >= 0),
  seq               int not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint responses_size check (
    pg_column_size(answers) + pg_column_size(timings) + pg_column_size(meta) < 300000
  )
);
create index if not exists responses_form_idx on public.responses (form_id, created_at);

-- ---------------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists forms_touch on public.forms;
create trigger forms_touch before update on public.forms
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.forms     enable row level security;
alter table public.form_keys enable row level security;
alter table public.responses enable row level security;

-- Anonymous visitors never touch keys or responses directly.
revoke all on public.form_keys from anon;
revoke all on public.responses from anon;
revoke all on public.forms from anon;
-- Signed-in users may not write responses directly either: only through save_response().
revoke insert, update on public.responses from authenticated;

drop policy if exists forms_owner_all on public.forms;
create policy forms_owner_all on public.forms
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- Published forms are NOT listable. Participants fetch one form by its id
-- through get_public_form(), so nobody can enumerate other people's forms.
drop policy if exists forms_public_read on public.forms;

drop policy if exists form_keys_owner_all on public.form_keys;
create policy form_keys_owner_all on public.form_keys
  for all to authenticated
  using (exists (select 1 from public.forms f where f.id = form_id and f.owner_id = auth.uid()))
  with check (exists (select 1 from public.forms f where f.id = form_id and f.owner_id = auth.uid()));

drop policy if exists responses_owner_read on public.responses;
create policy responses_owner_read on public.responses
  for select to authenticated
  using (exists (select 1 from public.forms f where f.id = form_id and f.owner_id = auth.uid()));

drop policy if exists responses_owner_delete on public.responses;
create policy responses_owner_delete on public.responses
  for delete to authenticated
  using (exists (select 1 from public.forms f where f.id = form_id and f.owner_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- Participant RPC: insert or update one's own in-progress response.
-- The response id is a random UUID generated in the participant's browser
-- and doubles as the idempotency key. Once a response is completed or
-- declined it can no longer be changed; older (lower seq) saves are ignored.
-- ---------------------------------------------------------------------------

create or replace function public.save_response(
  p_id uuid,
  p_form_id uuid,
  p_code text,
  p_status text,
  p_answers jsonb,
  p_timings jsonb,
  p_meta jsonb,
  p_last_page int,
  p_seq int
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.responses%rowtype;
begin
  if not exists (select 1 from public.forms where id = p_form_id and published) then
    raise exception 'form_not_available' using errcode = 'P0001';
  end if;
  if p_status not in ('in_progress', 'completed', 'declined') then
    raise exception 'bad_status' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_answers) <> 'object' or jsonb_typeof(p_timings) <> 'object' or jsonb_typeof(p_meta) <> 'object' then
    raise exception 'bad_payload' using errcode = 'P0001';
  end if;

  select * into v_existing from public.responses where id = p_id for update;

  if not found then
    insert into public.responses (id, form_id, participant_code, status, answers, timings, meta, last_page, seq)
    values (p_id, p_form_id, left(p_code, 32), p_status, p_answers, p_timings, p_meta, greatest(p_last_page, 0), p_seq);
    return 'inserted';
  end if;

  if v_existing.form_id <> p_form_id then
    raise exception 'id_conflict' using errcode = 'P0001';
  end if;
  if v_existing.status <> 'in_progress' then
    return 'already_final';
  end if;
  if v_existing.seq >= p_seq then
    return 'stale';
  end if;

  update public.responses
     set status = p_status,
         answers = p_answers,
         timings = p_timings,
         meta = p_meta,
         last_page = greatest(p_last_page, 0),
         seq = p_seq,
         updated_at = now()
   where id = p_id;
  return 'updated';
end $$;

revoke all on function public.save_response(uuid, uuid, text, text, jsonb, jsonb, jsonb, int, int) from public;
grant execute on function public.save_response(uuid, uuid, text, text, jsonb, jsonb, jsonb, int, int) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Participant RPC: read one published form by id (no answer keys).
-- ---------------------------------------------------------------------------

create or replace function public.get_public_form(p_id uuid) returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('id', f.id, 'title', f.title, 'content', f.content)
    from public.forms f
   where f.id = p_id and f.published;
$$;

revoke all on function public.get_public_form(uuid) from public;
grant execute on function public.get_public_form(uuid) to anon, authenticated;
