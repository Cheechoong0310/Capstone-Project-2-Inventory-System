-- Package B completion: stock-movement summary and technician workload reports, quantity safety
-- rules, and a protected entry point for website enquiries. Additive only.

-- Safety: stock can never go below zero and order items need a positive quantity.
-- Stock uses a BEFORE trigger (not a CHECK) so staff get a readable message naming the product,
-- consistent with the existing "Insufficient inventory quantity" errors.
create or replace function public.guard_inventory_quantity()
returns trigger language plpgsql as $$
begin
  if new.quantity < 0 then
    raise exception 'Not enough stock for "%": only % available', new.product_name,
      case when tg_op = 'UPDATE' then old.quantity else 0 end using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists a_guard_inventory_quantity on public.inventory_new;
create trigger a_guard_inventory_quantity before insert or update of quantity on public.inventory_new
  for each row execute function public.guard_inventory_quantity();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_items_quantity_positive') then
    alter table public.order_items add constraint order_items_quantity_positive check (quantity > 0);
  end if;
end $$;

-- Stock-movement summary per product and change type (owner/admin).
create or replace function public.stock_movement_report(p_from date, p_to date)
returns table (product_name text, change_type text, movements integer, units_in integer, units_out integer)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_manager();
  return query
  select i.product_name, m.change_type, count(*)::integer,
         coalesce(sum(m.qty_change) filter (where m.qty_change > 0), 0)::integer,
         coalesce(-sum(m.qty_change) filter (where m.qty_change < 0), 0)::integer
    from stock_movements m
    join inventory_new i on i.id = m.inventory_id
   where (m.created_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to
   group by i.product_name, m.change_type
   order by i.product_name, m.change_type;
end $$;

-- Technician workload from installation appointments on orders (owner/admin).
create or replace function public.technician_workload_report(p_from date, p_to date)
returns table (technician text, appointments integer, completed integer, cancelled integer, upcoming integer,
               booked_hours numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_manager();
  return query
  with appts as (
    select o.*, public.installation_start(o.order_date, o.installation_time) as starts_at
      from orders o
     where public.installation_start(o.order_date, o.installation_time) is not null
  )
  select coalesce(t.name, 'Unassigned'),
         count(*)::integer,
         (count(*) filter (where a.appointment_status = 'Completed' or a.order_status = 'Completed'))::integer,
         (count(*) filter (where a.appointment_status = 'Cancelled' or a.order_status = 'Cancelled'))::integer,
         (count(*) filter (where a.starts_at > now() and a.appointment_status not in ('Completed', 'Cancelled')
                                  and a.order_status not in ('Completed', 'Cancelled')))::integer,
         round(coalesce(sum(a.installation_duration_minutes) filter (
           where a.appointment_status <> 'Cancelled' and a.order_status <> 'Cancelled'), 0) / 60.0, 1)
    from appts a
    left join technicians t on t.id = a.technician_id
   where (a.starts_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to
   group by t.name
   order by 1;
end $$;

-- Website enquiries: callable ONLY with the dashboard project's server key (service role), from the
-- website's server. Validates input and rate-limits per IP hash and per phone.
alter table public.enquiries add column if not exists ip_hash text;
create index if not exists enquiries_ip_idx on public.enquiries (ip_hash, created_at);

create or replace function public.submit_website_enquiry(
  p_customer_name text, p_customer_number text, p_message text default '', p_product_interest text default '',
  p_car_model text default '', p_ip_hash text default null)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_id bigint;
  v_phone text := public.phone_key(p_customer_number);
begin
  if length(trim(coalesce(p_customer_name, ''))) = 0 or length(p_customer_name) > 120 then
    raise exception 'Please enter your name' using errcode = '22023';
  end if;
  if length(v_phone) not between 8 and 15 then
    raise exception 'Please enter a valid phone number' using errcode = '22023';
  end if;
  if length(coalesce(p_message, '')) > 2000 or length(coalesce(p_product_interest, '')) > 300
     or length(coalesce(p_car_model, '')) > 200 then
    raise exception 'Enquiry is too long' using errcode = '22023';
  end if;
  if coalesce(p_ip_hash, '') = '' then
    raise exception 'Missing client fingerprint' using errcode = '22023';
  end if;
  if (select count(*) from enquiries where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 5
     or (select count(*) from enquiries where public.phone_key(customer_number) = v_phone
           and created_at > now() - interval '1 hour') >= 3
     or (select count(*) from enquiries where source = 'website' and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Too many enquiries, please try again later or message us on WhatsApp' using errcode = 'P0429';
  end if;
  insert into enquiries (customer_name, customer_number, message, product_interest, car_model, source, ip_hash)
  values (trim(p_customer_name), trim(p_customer_number), coalesce(trim(p_message), ''),
          coalesce(trim(p_product_interest), ''), coalesce(trim(p_car_model), ''), 'website', p_ip_hash)
  returning id into v_id;
  return v_id;
end $$;

revoke execute on function public.stock_movement_report(date, date), public.technician_workload_report(date, date)
  from public, anon;
revoke execute on function public.guard_inventory_quantity() from public, anon, authenticated;
grant execute on function public.stock_movement_report(date, date), public.technician_workload_report(date, date)
  to authenticated;
revoke execute on function public.submit_website_enquiry(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_website_enquiry(text, text, text, text, text, text) to service_role;
