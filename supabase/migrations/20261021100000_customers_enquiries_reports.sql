-- Steps 5–7: customers (derived from existing orders), enquiries, low-stock, monthly report.
-- Additive only; existing tables and data are unchanged.

-- Phone key: digits only (live data mixes spaces, dashes, unicode direction marks).
create or replace function public.phone_key(p text)
returns text language sql immutable as $$
  select regexp_replace(coalesce(p, ''), '\D', '', 'g')
$$;

-- Customers: one row per phone, built from orders (no separate data entry needed).
create or replace view public.customer_summary with (security_invoker = true) as
select public.phone_key(o.customer_number) as phone_key,
       (array_agg(o.customer_number order by o.created_at desc))[1] as phone,
       coalesce((array_agg(nullif(trim(o.customer_name), '') order by o.created_at desc)
                 filter (where nullif(trim(o.customer_name), '') is not null))[1], '') as name,
       count(*) as order_count,
       count(*) filter (where o.order_status not in ('Completed', 'Cancelled')) as open_orders,
       coalesce(sum(o.selling_price_rm) filter (where o.order_status <> 'Cancelled'), 0) as total_spent,
       coalesce(sum(case when o.order_status <> 'Cancelled' and not o.payment_clear
                         then greatest(o.balance_rm, 0) else 0 end), 0) as outstanding,
       array_remove(array_agg(distinct nullif(trim(o.car_model), '')), null) as car_models,
       array_remove(array_agg(distinct nullif(upper(trim(o.car_plate)), '')), null) as car_plates,
       max(o.created_at) as last_order_at,
       min(o.created_at) as first_order_at
  from public.orders o
 where public.phone_key(o.customer_number) <> ''
 group by public.phone_key(o.customer_number);

revoke all on public.customer_summary from anon;

-- Enquiries (entered by staff for now; the website can feed this table later).
create table if not exists public.enquiries (
  id bigint generated always as identity primary key,
  customer_name text not null default '',
  customer_number text not null check (length(public.phone_key(customer_number)) between 8 and 15),
  car_model text not null default '',
  product_interest text not null default '',
  message text not null default '',
  source text not null default 'whatsapp' check (source in ('whatsapp', 'walk_in', 'phone', 'website', 'other')),
  status text not null default 'New' check (status in ('New', 'Contacted', 'Converted', 'Closed')),
  order_id bigint references public.orders (id) on delete set null,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists enquiries_status_idx on public.enquiries (status, created_at desc);
create index if not exists enquiries_phone_idx on public.enquiries (public.phone_key(customer_number));

drop trigger if exists enquiries_updated_at on public.enquiries;
create trigger enquiries_updated_at before update on public.enquiries
  for each row execute function public.update_updated_at_column();

create or replace function public.enquiries_set_creator()
returns trigger language plpgsql as $$
begin
  new.created_by := coalesce(new.created_by, auth.uid());
  -- Linking an order marks the enquiry as converted.
  if new.order_id is not null and new.status in ('New', 'Contacted') then
    new.status := 'Converted';
  end if;
  return new;
end $$;
drop trigger if exists enquiries_set_creator on public.enquiries;
create trigger enquiries_set_creator before insert or update on public.enquiries
  for each row execute function public.enquiries_set_creator();

alter table public.enquiries enable row level security;
drop policy if exists "Staff read enquiries" on public.enquiries;
create policy "Staff read enquiries" on public.enquiries for select to authenticated using (public.is_staff());
drop policy if exists "Staff insert enquiries" on public.enquiries;
create policy "Staff insert enquiries" on public.enquiries for insert to authenticated with check (public.is_staff());
drop policy if exists "Staff update enquiries" on public.enquiries;
create policy "Staff update enquiries" on public.enquiries for update to authenticated
  using (public.is_staff()) with check (public.is_staff());
drop policy if exists "Managers delete enquiries" on public.enquiries;
create policy "Managers delete enquiries" on public.enquiries for delete to authenticated using (public.is_manager());
revoke all on public.enquiries from anon;

-- Low stock: products that sold in the last 90 days and are down to the threshold or below.
create or replace function public.low_stock_products()
returns table (product_name text, available integer, sold_90d integer)
language sql stable security definer set search_path = public as $$
  with sold as (
    select i.product_name, sum(oi.quantity)::integer as qty
      from order_items oi
      join orders o on o.id = oi.order_id
      join inventory_new i on i.id = oi.inventory_id
     where o.order_status <> 'Cancelled' and o.created_at > now() - interval '90 days'
     group by i.product_name
  ), avail as (
    select product_name, sum(quantity)::integer as qty from inventory_new group by product_name
  )
  select s.product_name, coalesce(a.qty, 0), s.qty
    from sold s left join avail a on a.product_name = s.product_name
   where public.is_staff()
     and coalesce(a.qty, 0) <= (select low_stock_threshold from app_settings where id = 1)
   order by coalesce(a.qty, 0), s.qty desc
$$;

-- Monthly report (owner/admin): revenue, cost, profit, collected, outstanding per month.
create or replace function public.monthly_report(p_from date, p_to date)
returns table (month text, orders integer, revenue numeric, cost numeric, profit numeric,
               deposits numeric, outstanding numeric, cancelled integer)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_manager();
  return query
  select to_char(date_trunc('month', o.created_at at time zone 'Asia/Kuala_Lumpur'), 'YYYY-MM'),
         (count(*) filter (where o.order_status <> 'Cancelled'))::integer,
         coalesce(sum(o.selling_price_rm) filter (where o.order_status <> 'Cancelled'), 0),
         coalesce(sum(o.total_cost_rm) filter (where o.order_status <> 'Cancelled'), 0),
         coalesce(sum(o.profit_rm) filter (where o.order_status <> 'Cancelled'), 0),
         coalesce(sum(o.deposit_received) filter (where o.order_status <> 'Cancelled'), 0),
         coalesce(sum(case when o.order_status <> 'Cancelled' and not o.payment_clear
                           then greatest(o.balance_rm, 0) else 0 end), 0),
         (count(*) filter (where o.order_status = 'Cancelled'))::integer
    from orders o
   where (o.created_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to
   group by 1
   order by 1 desc;
end $$;

-- Tighten: history tables were readable-but-empty for anonymous callers; refuse outright.
revoke all on public.stock_movements, public.order_history from anon;

revoke execute on function public.low_stock_products(), public.monthly_report(date, date),
  public.enquiries_set_creator() from public, anon;
grant execute on function public.low_stock_products(), public.monthly_report(date, date) to authenticated;
grant execute on function public.phone_key(text) to authenticated;
