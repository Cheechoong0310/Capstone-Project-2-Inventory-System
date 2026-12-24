-- Stock history (every change to inventory_new.quantity / inventory_status is logged with who,
-- why and which order), reserved/available view, and fixes to the existing stock triggers:
--  * cancelling an order restored only 1 unit of orders.inventory_id instead of every order item;
--  * deleting an already-cancelled order restored its items a second time.
-- Meaning of inventory_new.quantity is unchanged: it is the AVAILABLE quantity (the existing
-- triggers subtract units when they are put on an order).

create table if not exists public.stock_movements (
  id bigint generated always as identity primary key,
  inventory_id bigint not null references public.inventory_new (id) on delete cascade,
  change_type text not null check (change_type in (
    'created', 'manual_edit', 'shipping_update', 'order_item_added', 'order_item_changed',
    'order_item_removed', 'order_cancelled', 'order_reactivated', 'order_status')),
  qty_before integer,
  qty_after integer,
  qty_change integer not null default 0,
  status_before text,
  status_after text,
  order_id bigint,
  order_item_id bigint,
  note text not null default '',
  changed_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_inventory_idx on public.stock_movements (inventory_id, created_at desc);
create index if not exists stock_movements_order_idx on public.stock_movements (order_id);

alter table public.stock_movements enable row level security;
drop policy if exists "Staff read stock movements" on public.stock_movements;
create policy "Staff read stock movements" on public.stock_movements
  for select to authenticated using (public.is_staff());
-- Rows are written only by the trigger below; nobody edits history.
revoke insert, update, delete, truncate on public.stock_movements from anon, authenticated;

-- Context: order triggers say WHY the inventory row is about to change ----------------------------

create or replace function public.set_stock_context()
returns trigger language plpgsql as $$
declare
  ctx jsonb;
begin
  if tg_table_name = 'order_items' then
    ctx := jsonb_build_object(
      'type', case tg_op when 'INSERT' then 'order_item_added' when 'UPDATE' then 'order_item_changed'
                         else 'order_item_removed' end,
      'order_id', coalesce(new.order_id, old.order_id),
      'order_item_id', coalesce(new.id, old.id));
  elsif tg_table_name = 'orders' then
    ctx := jsonb_build_object(
      'type', case
                when new.order_status = 'Cancelled' and old.order_status <> 'Cancelled' then 'order_cancelled'
                when old.order_status = 'Cancelled' and new.order_status <> 'Cancelled' then 'order_reactivated'
                else 'order_status' end,
      'order_id', new.id,
      'note', old.order_status || ' → ' || new.order_status);
  end if;
  perform set_config('app.stock_ctx', ctx::text, true);
  return coalesce(new, old);
end $$;

create or replace function public.clear_stock_context()
returns trigger language plpgsql as $$
begin
  perform set_config('app.stock_ctx', '', true);
  return null;
end $$;

-- "aa_" / "zz_" prefixes: Postgres fires a row's AFTER triggers in name order, so for each row the
-- context is set before the existing trigger_* functions change inventory, and cleared after them
-- (AFTER, not BEFORE, so multi-row inserts get the right item per row).
drop trigger if exists aa_stock_context on public.order_items;
create trigger aa_stock_context after insert or update or delete on public.order_items
  for each row execute function public.set_stock_context();
drop trigger if exists zz_clear_stock_context on public.order_items;
create trigger zz_clear_stock_context after insert or update or delete on public.order_items
  for each row execute function public.clear_stock_context();

drop trigger if exists aa_stock_context on public.orders;
create trigger aa_stock_context after update of order_status on public.orders
  for each row when (old.order_status is distinct from new.order_status)
  execute function public.set_stock_context();
drop trigger if exists zz_clear_stock_context on public.orders;
create trigger zz_clear_stock_context after update of order_status on public.orders
  for each row when (old.order_status is distinct from new.order_status)
  execute function public.clear_stock_context();

-- The logger ------------------------------------------------------------------------------

create or replace function public.log_stock_movement()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  ctx jsonb := nullif(current_setting('app.stock_ctx', true), '')::jsonb;
  v_type text;
begin
  if tg_op = 'INSERT' then
    insert into public.stock_movements (inventory_id, change_type, qty_before, qty_after, qty_change,
                                        status_before, status_after, changed_by)
    values (new.id, 'created', null, new.quantity, new.quantity, null, new.inventory_status, auth.uid());
    return null;
  end if;
  if new.quantity is not distinct from old.quantity and new.inventory_status is not distinct from old.inventory_status then
    return null;
  end if;
  v_type := coalesce(ctx->>'type',
                     case when new.shipping_status is distinct from old.shipping_status
                               and new.quantity = old.quantity then 'shipping_update' else 'manual_edit' end);
  insert into public.stock_movements (inventory_id, change_type, qty_before, qty_after, qty_change,
                                      status_before, status_after, order_id, order_item_id, note, changed_by)
  values (new.id, v_type, old.quantity, new.quantity, new.quantity - old.quantity,
          old.inventory_status, new.inventory_status,
          (ctx->>'order_id')::bigint, (ctx->>'order_item_id')::bigint, coalesce(ctx->>'note', ''), auth.uid());
  return null;
end $$;

drop trigger if exists zz_log_stock_movement on public.inventory_new;
create trigger zz_log_stock_movement after insert or update on public.inventory_new
  for each row execute function public.log_stock_movement();

-- Fix: cancelling / reactivating restores or re-takes EVERY item on the order ---------------------

create or replace function public.handle_order_status_change()
returns trigger language plpgsql as $$
declare
  has_items boolean := exists (select 1 from order_items where order_id = new.id);
begin
  if new.order_status = 'Cancelled' and old.order_status <> 'Cancelled' then
    if has_items then
      update inventory_new i
         set quantity = i.quantity + oi.qty,
             inventory_status = case when i.inventory_status = 'Sold Out' and i.quantity + oi.qty > 0
                                     then 'Ready Stock' else i.inventory_status end,
             updated_at = now()
        from (select inventory_id, sum(quantity) as qty from order_items where order_id = new.id group by inventory_id) oi
       where i.id = oi.inventory_id;
    else
      -- Legacy single-item orders without order_items rows.
      update inventory_new
         set quantity = quantity + 1,
             inventory_status = case when inventory_status = 'Sold Out' and quantity + 1 > 0 then 'Ready Stock' else inventory_status end,
             updated_at = now()
       where id = new.inventory_id;
    end if;
  end if;

  if old.order_status = 'Cancelled' and new.order_status <> 'Cancelled' then
    if has_items then
      update inventory_new i
         set quantity = i.quantity - oi.qty,
             inventory_status = case when i.quantity - oi.qty = 0 then 'Sold Out' else i.inventory_status end,
             updated_at = now()
        from (select inventory_id, sum(quantity) as qty from order_items where order_id = new.id group by inventory_id) oi
       where i.id = oi.inventory_id;
      if exists (select 1 from inventory_new i join order_items oi on oi.inventory_id = i.id
                  where oi.order_id = new.id and i.quantity < 0) then
        raise exception 'Not enough stock to reactivate this order';
      end if;
    else
      update inventory_new
         set quantity = quantity - 1,
             inventory_status = case when quantity - 1 = 0 then 'Sold Out' else inventory_status end,
             updated_at = now()
       where id = new.inventory_id;
      if (select quantity from inventory_new where id = new.inventory_id) < 0 then
        raise exception 'Insufficient inventory quantity for item id %', new.inventory_id;
      end if;
    end if;
  end if;
  return new;
end $$;

-- Fix: items of a cancelled order were already returned to stock when it was cancelled; do not
-- return them again when the order (or the item) is deleted afterwards.
create or replace function public.restore_inventory_on_order_item_delete()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.deleting_cancelled_order', true), '') = old.order_id::text
     or exists (select 1 from orders where id = old.order_id and order_status = 'Cancelled') then
    return old;
  end if;
  update inventory_new
     set quantity = quantity + old.quantity,
         inventory_status = case when inventory_status = 'Sold Out' and quantity + old.quantity > 0
                                 then 'Ready Stock' else inventory_status end,
         updated_at = now()
   where id = old.inventory_id;
  return old;
end $$;

create or replace function public.mark_cancelled_order_delete()
returns trigger language plpgsql as $$
begin
  if old.order_status = 'Cancelled' then
    perform set_config('app.deleting_cancelled_order', old.id::text, true);
  end if;
  return old;
end $$;

drop trigger if exists aa_mark_cancelled_order_delete on public.orders;
create trigger aa_mark_cancelled_order_delete before delete on public.orders
  for each row execute function public.mark_cancelled_order_delete();

-- Reserved / physical per inventory row ---------------------------------------------------------
-- quantity = available (not on an open order); reserved = units on open orders; physical = both.
create or replace view public.inventory_stock_levels with (security_invoker = true) as
select i.id as inventory_id,
       i.quantity as available_qty,
       coalesce(r.reserved, 0)::integer as reserved_qty,
       (i.quantity + coalesce(r.reserved, 0))::integer as physical_qty
  from public.inventory_new i
  left join (
    select oi.inventory_id, sum(oi.quantity) as reserved
      from public.order_items oi join public.orders o on o.id = oi.order_id
     where o.order_status not in ('Completed', 'Cancelled')
     group by oi.inventory_id
  ) r on r.inventory_id = i.id;

revoke all on public.inventory_stock_levels from anon;

revoke execute on function public.set_stock_context(), public.clear_stock_context(), public.log_stock_movement(),
  public.mark_cancelled_order_delete() from public, anon, authenticated;
