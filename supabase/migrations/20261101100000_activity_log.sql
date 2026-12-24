-- Activity log: who changed what, and when, across the dashboard's tables.
-- One row per inserted / updated / deleted record, written by triggers so it cannot be skipped
-- or edited from the app. Owners and admins can read it; nobody can change or delete it from the app.
-- `automatic` marks changes made by another trigger (e.g. stock adjusted because an order item was added).
-- Additive only: new table, function, triggers and policies; nothing existing is altered.

create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid,
  actor_name text not null default '',
  table_name text not null,
  record_id text not null default '',
  record_label text not null default '',
  action text not null check (action in ('insert', 'update', 'delete')),
  automatic boolean not null default false,
  changes jsonb not null default '{}'::jsonb
);
create index if not exists activity_log_time_idx on public.activity_log (occurred_at desc, id desc);
create index if not exists activity_log_actor_idx on public.activity_log (actor_id, occurred_at desc);

create or replace function public.log_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changes jsonb := '{}'::jsonb;
  v_key text;
  v_label text;
  v_actor uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    -- Only the fields that actually changed (timestamps excluded).
    for v_key in select jsonb_object_keys(v_new) loop
      if v_key not in ('updated_at', 'created_at')
         and (v_new -> v_key) is distinct from (v_old -> v_key) then
        v_changes := v_changes || jsonb_build_object(v_key, jsonb_build_object('from', v_old -> v_key, 'to', v_new -> v_key));
      end if;
    end loop;
    if v_changes = '{}'::jsonb then
      return null;
    end if;
  elsif tg_op = 'INSERT' then
    v_changes := v_new - 'created_at' - 'updated_at';
  else
    v_changes := v_old - 'created_at' - 'updated_at';
  end if;

  v_label := case tg_table_name
    when 'inventory_new' then v_row ->> 'product_name'
    when 'orders' then concat_ws(' · ', nullif(v_row ->> 'customer_name', ''), nullif(v_row ->> 'customer_number', ''),
                                 nullif(v_row ->> 'car_plate', ''))
    when 'order_items' then 'Order #' || (v_row ->> 'order_id')
    when 'technicians' then v_row ->> 'name'
    when 'staff_profiles' then coalesce(nullif(v_row ->> 'full_name', ''), v_row ->> 'email')
    when 'invoices' then '#' || (v_row ->> 'invoice_number')
    when 'enquiries' then v_row ->> 'customer_name'
    when 'app_settings' then 'Business settings'
    else ''
  end;

  -- Logging must never block the change itself: on any failure, warn and let the write go through.
  begin
    insert into activity_log (actor_id, actor_name, table_name, record_id, record_label, action, automatic, changes)
    values (
      v_actor,
      coalesce((select coalesce(nullif(full_name, ''), email) from staff_profiles where id = v_actor),
               case when v_actor is null then 'System' else '' end),
      tg_table_name,
      coalesce(v_row ->> 'id', ''),
      coalesce(v_label, ''),
      lower(tg_op),
      pg_trigger_depth() > 1,
      v_changes
    );
  exception when others then
    raise warning 'log_activity failed on %: %', tg_table_name, sqlerrm;
  end;
  return null;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['inventory_new', 'orders', 'order_items', 'technicians', 'staff_profiles',
                           'invoices', 'enquiries', 'app_settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists zz_log_activity on public.%I', t);
      execute format('create trigger zz_log_activity after insert or update or delete on public.%I
                        for each row execute function public.log_activity()', t);
    end if;
  end loop;
end $$;

alter table public.activity_log enable row level security;
drop policy if exists "Managers read activity" on public.activity_log;
create policy "Managers read activity" on public.activity_log for select to authenticated using (public.is_manager());
revoke all on public.activity_log from anon, authenticated;
grant select on public.activity_log to authenticated;
revoke execute on function public.log_activity() from public, anon, authenticated;
