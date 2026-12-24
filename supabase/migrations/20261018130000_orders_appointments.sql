-- Order history + business settings (step 3) and appointment upgrades (step 4).
-- Additive only. Installation appointments stay on the orders row as today
-- (order_date = installation date 'DD/MM/YYYY', installation_time 'HH:MM').

-- Settings (singleton) ---------------------------------------------------------------------
create table if not exists public.app_settings (
  id smallint primary key default 1 check (id = 1),
  business_name text not null default 'Steermaster Automotive',
  business_address text not null default '',
  business_phone text not null default '',
  overdue_days integer not null default 14 check (overdue_days >= 0),
  low_stock_threshold integer not null default 1 check (low_stock_threshold >= 0),
  updated_at timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict do nothing;

alter table public.app_settings enable row level security;
drop policy if exists "Staff read settings" on public.app_settings;
create policy "Staff read settings" on public.app_settings for select to authenticated using (public.is_staff());
drop policy if exists "Managers update settings" on public.app_settings;
create policy "Managers update settings" on public.app_settings for update to authenticated
  using (public.is_manager()) with check (public.is_manager());
revoke all on public.app_settings from anon;

-- Technicians ----------------------------------------------------------------------------
create table if not exists public.technicians (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) > 0),
  phone text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.technicians enable row level security;
drop policy if exists "Staff read technicians" on public.technicians;
create policy "Staff read technicians" on public.technicians for select to authenticated using (public.is_staff());
drop policy if exists "Managers manage technicians" on public.technicians;
create policy "Managers manage technicians" on public.technicians for all to authenticated
  using (public.is_manager()) with check (public.is_manager());
revoke all on public.technicians from anon;

-- Appointment fields on orders -------------------------------------------------------------
alter table public.orders
  add column if not exists technician_id bigint references public.technicians (id) on delete set null,
  add column if not exists installation_duration_minutes integer not null default 120
    check (installation_duration_minutes between 15 and 720),
  add column if not exists appointment_status text not null default 'Scheduled'
    check (appointment_status in ('Scheduled', 'Confirmed', 'Completed', 'Cancelled')),
  add column if not exists due_date date;

-- Parse the existing text date/time into a start timestamp (Malaysia time). NULL when not set.
create or replace function public.installation_start(p_date text, p_time text)
returns timestamptz language plpgsql stable as $$
begin
  if coalesce(p_date, '') !~ '^\d{1,2}/\d{1,2}/\d{4}$' then
    return null;
  end if;
  return (to_date(p_date, 'DD/MM/YYYY')
          + coalesce(nullif(p_time, '')::time, time '09:00')) at time zone 'Asia/Kuala_Lumpur';
exception when others then
  return null;
end $$;

-- Overlapping bookings for a technician (used by the UI to warn, and by the guard below).
create or replace function public.installation_conflicts(
  p_technician_id bigint, p_date text, p_time text, p_duration integer, p_exclude_order_id bigint default null)
returns table (order_id bigint, customer_name text, order_date text, installation_time text, duration integer)
language sql stable security definer set search_path = public as $$
  select o.id, o.customer_name, o.order_date, o.installation_time, o.installation_duration_minutes
    from public.orders o
   where public.is_staff()
     and p_technician_id is not null
     and o.technician_id = p_technician_id
     and (p_exclude_order_id is null or o.id <> p_exclude_order_id)
     and o.order_status <> 'Cancelled'
     and o.appointment_status <> 'Cancelled'
     and public.installation_start(o.order_date, o.installation_time) is not null
     and public.installation_start(p_date, p_time) is not null
     and tstzrange(public.installation_start(o.order_date, o.installation_time),
                   public.installation_start(o.order_date, o.installation_time) + make_interval(mins => o.installation_duration_minutes), '[)')
      && tstzrange(public.installation_start(p_date, p_time),
                   public.installation_start(p_date, p_time) + make_interval(mins => coalesce(p_duration, 120)), '[)')
   order by 3, 4
$$;

-- Block double-booking the same technician (the UI warns first).
create or replace function public.guard_installation_conflict()
returns trigger language plpgsql as $$
declare
  clash record;
begin
  if new.technician_id is null or new.order_status = 'Cancelled' or new.appointment_status = 'Cancelled' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.technician_id is not distinct from old.technician_id
     and new.order_date is not distinct from old.order_date
     and new.installation_time is not distinct from old.installation_time
     and new.installation_duration_minutes = old.installation_duration_minutes
     and new.appointment_status is not distinct from old.appointment_status
     and new.order_status is not distinct from old.order_status then
    return new;
  end if;
  select * into clash from public.installation_conflicts(new.technician_id, new.order_date, new.installation_time,
                                                          new.installation_duration_minutes, new.id) limit 1;
  if found then
    raise exception 'Technician already booked on % at % (order #%, %)',
      clash.order_date, clash.installation_time, clash.order_id, clash.customer_name
      using errcode = '23P01';
  end if;
  return new;
end $$;

drop trigger if exists guard_installation_conflict on public.orders;
create trigger guard_installation_conflict before insert or update on public.orders
  for each row execute function public.guard_installation_conflict();

-- Order history (status, payment, installation changes) --------------------------------------
create table if not exists public.order_history (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders (id) on delete cascade,
  change_type text not null check (change_type in
    ('created', 'status', 'payment', 'rescheduled', 'technician', 'appointment_status')),
  from_value text,
  to_value text,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index if not exists order_history_order_idx on public.order_history (order_id, changed_at);

alter table public.order_history enable row level security;
drop policy if exists "Staff read order history" on public.order_history;
create policy "Staff read order history" on public.order_history for select to authenticated using (public.is_staff());
revoke insert, update, delete, truncate on public.order_history from anon, authenticated;

create or replace function public.log_order_history()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_history (order_id, change_type, to_value, changed_by)
    values (new.id, 'created', new.order_status, auth.uid());
    return null;
  end if;
  if new.order_status is distinct from old.order_status then
    insert into public.order_history (order_id, change_type, from_value, to_value, changed_by)
    values (new.id, 'status', old.order_status, new.order_status, auth.uid());
  end if;
  if new.payment_clear is distinct from old.payment_clear or new.deposit_received is distinct from old.deposit_received then
    insert into public.order_history (order_id, change_type, from_value, to_value, changed_by)
    values (new.id, 'payment',
            format('deposit %s, %s', old.deposit_received, case when old.payment_clear then 'paid' else 'unpaid' end),
            format('deposit %s, %s', new.deposit_received, case when new.payment_clear then 'paid' else 'unpaid' end),
            auth.uid());
  end if;
  if new.order_date is distinct from old.order_date or new.installation_time is distinct from old.installation_time then
    insert into public.order_history (order_id, change_type, from_value, to_value, changed_by)
    values (new.id, 'rescheduled',
            nullif(trim(coalesce(old.order_date, '') || ' ' || coalesce(old.installation_time, '')), ''),
            nullif(trim(coalesce(new.order_date, '') || ' ' || coalesce(new.installation_time, '')), ''),
            auth.uid());
  end if;
  if new.technician_id is distinct from old.technician_id then
    insert into public.order_history (order_id, change_type, from_value, to_value, changed_by)
    values (new.id, 'technician',
            (select name from public.technicians where id = old.technician_id),
            (select name from public.technicians where id = new.technician_id), auth.uid());
  end if;
  if new.appointment_status is distinct from old.appointment_status then
    insert into public.order_history (order_id, change_type, from_value, to_value, changed_by)
    values (new.id, 'appointment_status', old.appointment_status, new.appointment_status, auth.uid());
  end if;
  return null;
end $$;

drop trigger if exists zz_log_order_history on public.orders;
create trigger zz_log_order_history after insert or update on public.orders
  for each row execute function public.log_order_history();

-- Privileges ---------------------------------------------------------------------------------
revoke execute on function public.installation_conflicts(bigint, text, text, integer, bigint) from public, anon;
grant execute on function public.installation_conflicts(bigint, text, text, integer, bigint) to authenticated;
revoke execute on function public.guard_installation_conflict(), public.log_order_history() from public, anon, authenticated;
