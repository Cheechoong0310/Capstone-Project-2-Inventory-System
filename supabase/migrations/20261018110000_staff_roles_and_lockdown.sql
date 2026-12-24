-- Staff roles (owner / admin / sales), account change log, and lockdown of the existing tables:
-- only signed-in, active staff can read or change inventory, orders, items and appointments.
-- BEFORE APPLYING on the live project: see docs/DATABASE-ROLLOUT.md (create the owner profile in
-- the same transaction, or nobody will be able to read data).

create type public.staff_role as enum ('owner', 'admin', 'sales');

create table public.staff_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role public.staff_role not null default 'sales',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index staff_profiles_email_key on public.staff_profiles (lower(email));

-- Generic updated_at maintenance.
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger staff_profiles_updated_at before update on public.staff_profiles
  for each row execute function public.set_updated_at();

-- Access helpers. SECURITY DEFINER so they can read staff_profiles under RLS.
create or replace function public.current_staff_role()
returns public.staff_role
language sql stable security definer set search_path = public as $$
  select role from public.staff_profiles where id = auth.uid() and is_active
$$;

create or replace function public.is_staff()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff_profiles where id = auth.uid() and is_active)
$$;

create or replace function public.is_manager()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff_profiles
    where id = auth.uid() and is_active and role in ('owner', 'admin')
  )
$$;

create or replace function public.require_staff()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then
    raise exception 'Not authorised: active staff account required' using errcode = '42501';
  end if;
end $$;

create or replace function public.require_manager()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_manager() then
    raise exception 'Not authorised: owner or administrator role required' using errcode = '42501';
  end if;
end $$;

alter table public.staff_profiles enable row level security;

create policy "Staff read own profile" on public.staff_profiles
  for select to authenticated using (id = auth.uid());
create policy "Managers read all profiles" on public.staff_profiles
  for select to authenticated using (public.is_manager());
create policy "Staff read active colleagues" on public.staff_profiles
  for select to authenticated using (public.is_staff());
create policy "Managers insert profiles" on public.staff_profiles
  for insert to authenticated with check (public.is_manager());
create policy "Managers update profiles" on public.staff_profiles
  for update to authenticated using (public.is_manager()) with check (public.is_manager());

-- Only an owner may grant or remove the owner role, and nobody may lock out the last owner.
create or replace function public.guard_staff_profile_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  actor_role public.staff_role := public.current_staff_role();
begin
  -- Service-role / SQL-editor changes (no JWT) are trusted.
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.id is distinct from old.id then
    raise exception 'Staff profile id cannot change';
  end if;
  if tg_op = 'UPDATE' and old.role = 'owner' and actor_role is distinct from 'owner' then
    raise exception 'Only an owner can change an owner account' using errcode = '42501';
  end if;
  if (tg_op = 'INSERT' and new.role = 'owner') or
     (tg_op = 'UPDATE' and (new.role = 'owner' or old.role = 'owner') and new.role is distinct from old.role) then
    if actor_role is distinct from 'owner' then
      raise exception 'Only an owner can grant or remove the owner role' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.role = 'owner' and old.is_active
     and (new.role <> 'owner' or not new.is_active)
     and (select count(*) from public.staff_profiles where role = 'owner' and is_active and id <> old.id) = 0 then
    raise exception 'Cannot remove the last active owner';
  end if;
  if tg_op = 'UPDATE' and new.id = auth.uid() and not new.is_active then
    raise exception 'You cannot deactivate your own account';
  end if;
  return new;
end $$;

create trigger staff_profiles_guard before insert or update on public.staff_profiles
  for each row execute function public.guard_staff_profile_change();

-- Account change log (Package B).
create type public.staff_account_event_type as enum
  ('created', 'invited', 'role_changed', 'deactivated', 'reactivated', 'password_reset_sent', 'profile_updated');

create table public.staff_account_events (
  id bigint generated always as identity primary key,
  staff_id uuid not null references public.staff_profiles (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  event public.staff_account_event_type not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index staff_account_events_staff_idx on public.staff_account_events (staff_id, created_at desc);

alter table public.staff_account_events enable row level security;
create policy "Managers read account events" on public.staff_account_events
  for select to authenticated using (public.is_manager());
create policy "Managers add account events" on public.staff_account_events
  for insert to authenticated with check (public.is_manager());

create or replace function public.log_staff_profile_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.staff_account_events (staff_id, actor_id, event, detail)
    values (new.id, auth.uid(), 'created', jsonb_build_object('role', new.role, 'email', new.email));
    return new;
  end if;
  if new.role is distinct from old.role then
    insert into public.staff_account_events (staff_id, actor_id, event, detail)
    values (new.id, auth.uid(), 'role_changed', jsonb_build_object('from', old.role, 'to', new.role));
  end if;
  if new.is_active is distinct from old.is_active then
    insert into public.staff_account_events (staff_id, actor_id, event)
    values (new.id, auth.uid(), (case when new.is_active then 'reactivated' else 'deactivated' end)::public.staff_account_event_type);
  end if;
  if new.full_name is distinct from old.full_name or new.email is distinct from old.email then
    insert into public.staff_account_events (staff_id, actor_id, event, detail)
    values (new.id, auth.uid(), 'profile_updated',
            jsonb_build_object('full_name', new.full_name, 'email', new.email));
  end if;
  return new;
end $$;

create trigger staff_profiles_log after insert or update on public.staff_profiles
  for each row execute function public.log_staff_profile_change();


-- Lockdown of existing tables ---------------------------------------------------------------
-- Replace whatever policies exist (the live project allowed anonymous access) with staff-only ones.
do $$
declare
  t text;
  p record;
begin
  foreach t in array array['inventory_new', 'orders', 'order_items', 'favorite_products', 'appointments'] loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('create policy "Staff read %1$s" on public.%1$I for select to authenticated using (public.is_staff())', t);
    execute format('create policy "Staff insert %1$s" on public.%1$I for insert to authenticated with check (public.is_staff())', t);
    execute format('create policy "Staff update %1$s" on public.%1$I for update to authenticated using (public.is_staff()) with check (public.is_staff())', t);
    execute format('create policy "Staff delete %1$s" on public.%1$I for delete to authenticated using (public.is_staff())', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- The joined view must respect the table policies above instead of its owner's rights.
alter view public.orders_with_inventory set (security_invoker = true);
revoke all on public.orders_with_inventory from anon;

-- Function execution: helpers for signed-in users only.
revoke execute on function public.current_staff_role(), public.is_staff(), public.is_manager(),
  public.require_staff(), public.require_manager() from public, anon;
grant execute on function public.current_staff_role(), public.is_staff(), public.is_manager(),
  public.require_staff(), public.require_manager() to authenticated;
revoke all on public.staff_profiles, public.staff_account_events from anon;
