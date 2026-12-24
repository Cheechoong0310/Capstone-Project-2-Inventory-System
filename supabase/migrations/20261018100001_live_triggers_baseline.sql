-- Baseline: the stock/status triggers that already exist on the live dashboard project
-- (definitions copied from the live database on 2026-10-19). Every object is created only if
-- missing, so on the live project this file changes nothing. Used for local/test databases.

do $baseline$
begin
  if to_regprocedure('public.update_updated_at_column()') is null then
    create function public.update_updated_at_column() returns trigger language plpgsql as $f$
    begin
      new.updated_at = now();
      return new;
    end;
    $f$;
  end if;

  if to_regprocedure('public.update_inventory_status_from_shipping()') is null then
    create function public.update_inventory_status_from_shipping() returns trigger language plpgsql as $f$
    begin
      if new.shipping_status = 'Delivered' or new.shipping_status = 'POD_FILE' then
        new.inventory_status = 'Ready Stock';
      elsif new.shipping_status in ('已装车', 'out warehouse', 'package in storage', 'arrived at hub') then
        new.inventory_status = 'Delivery In Progress';
      elsif new.shipping_status = 'Pending' then
        if old.inventory_status is null then
          new.inventory_status = 'Pending Dispatch';
        end if;
      end if;
      return new;
    end;
    $f$;
  end if;

  if to_regprocedure('public.decrease_inventory_on_order_item()') is null then
    create function public.decrease_inventory_on_order_item() returns trigger language plpgsql as $f$
    begin
      update inventory_new
         set quantity = quantity - new.quantity,
             inventory_status = case when quantity - new.quantity = 0 then 'Sold Out' else inventory_status end,
             updated_at = now()
       where id = new.inventory_id;
      if not found then
        raise exception 'Inventory item with id % not found', new.inventory_id;
      end if;
      if (select quantity from inventory_new where id = new.inventory_id) < 0 then
        raise exception 'Insufficient inventory quantity for item id %. Available: %, Requested: %',
          new.inventory_id, (select quantity + new.quantity from inventory_new where id = new.inventory_id), new.quantity;
      end if;
      return new;
    end;
    $f$;
  end if;

  if to_regprocedure('public.handle_order_item_quantity_change()') is null then
    create function public.handle_order_item_quantity_change() returns trigger language plpgsql as $f$
    declare
      quantity_diff integer;
    begin
      quantity_diff := new.quantity - old.quantity;
      if quantity_diff > 0 then
        update inventory_new
           set quantity = quantity - quantity_diff,
               inventory_status = case when quantity - quantity_diff = 0 then 'Sold Out' else inventory_status end,
               updated_at = now()
         where id = new.inventory_id;
        if (select quantity from inventory_new where id = new.inventory_id) < 0 then
          raise exception 'Insufficient inventory quantity for item id %', new.inventory_id;
        end if;
      elsif quantity_diff < 0 then
        update inventory_new
           set quantity = quantity + abs(quantity_diff),
               inventory_status = case when inventory_status = 'Sold Out' and quantity + abs(quantity_diff) > 0
                                       then 'Ready Stock' else inventory_status end,
               updated_at = now()
         where id = new.inventory_id;
      end if;
      return new;
    end;
    $f$;
  end if;

  if to_regprocedure('public.recalculate_order_totals()') is null then
    create function public.recalculate_order_totals() returns trigger language plpgsql as $f$
    declare
      new_total_cost numeric(10, 2);
    begin
      select coalesce(sum(unit_cost_rm * quantity), 0) into new_total_cost
        from order_items where order_id = coalesce(new.order_id, old.order_id);
      update orders
         set total_cost_rm = new_total_cost,
             profit_rm = selling_price_rm - new_total_cost,
             updated_at = now()
       where id = coalesce(new.order_id, old.order_id);
      return coalesce(new, old);
    end;
    $f$;
  end if;

  if to_regprocedure('public.restore_inventory_status_on_item_removal()') is null then
    create function public.restore_inventory_status_on_item_removal() returns trigger language plpgsql as $f$
    begin
      update inventory_new set inventory_status = 'Ready Stock', updated_at = now() where id = old.inventory_id;
      return old;
    end;
    $f$;
  end if;

  if to_regprocedure('public.restore_inventory_on_order_item_delete()') is null then
    create function public.restore_inventory_on_order_item_delete() returns trigger language plpgsql as $f$
    begin
      update inventory_new
         set quantity = quantity + old.quantity,
             inventory_status = case when inventory_status = 'Sold Out' and quantity + old.quantity > 0
                                     then 'Ready Stock' else inventory_status end,
             updated_at = now()
       where id = old.inventory_id;
      return old;
    end;
    $f$;
  end if;

  if to_regprocedure('public.sync_inventory_status_on_order_item()') is null then
    create function public.sync_inventory_status_on_order_item() returns trigger language plpgsql as $f$
    declare
      v_order_status text;
      v_new_inventory_status text;
    begin
      select order_status into v_order_status from orders where id = new.order_id;
      case v_order_status
        when 'Pending Installation' then v_new_inventory_status := 'Pending Installation';
        when 'Completed' then v_new_inventory_status := 'Sold Out';
        when 'Cancelled' then v_new_inventory_status := 'Ready Stock';
        else v_new_inventory_status := 'Pending Installation';
      end case;
      update inventory_new set inventory_status = v_new_inventory_status, updated_at = now() where id = new.inventory_id;
      return new;
    end;
    $f$;
  end if;

  if to_regprocedure('public.handle_order_status_change()') is null then
    create function public.handle_order_status_change() returns trigger language plpgsql as $f$
    begin
      if new.order_status = 'Cancelled' and old.order_status != 'Cancelled' then
        update inventory_new
           set quantity = quantity + 1,
               inventory_status = case when inventory_status = 'Sold Out' and quantity + 1 > 0 then 'Ready Stock' else inventory_status end,
               updated_at = now()
         where id = new.inventory_id;
      end if;
      if old.order_status = 'Cancelled' and new.order_status != 'Cancelled' then
        update inventory_new
           set quantity = quantity - 1,
               inventory_status = case when quantity - 1 = 0 then 'Sold Out' else inventory_status end,
               updated_at = now()
         where id = new.inventory_id;
        if (select quantity from inventory_new where id = new.inventory_id) < 0 then
          raise exception 'Insufficient inventory quantity for item id %', new.inventory_id;
        end if;
      end if;
      return new;
    end;
    $f$;
  end if;

  if to_regprocedure('public.sync_inventory_status_on_order_update()') is null then
    create function public.sync_inventory_status_on_order_update() returns trigger language plpgsql as $f$
    declare
      v_new_inventory_status text;
    begin
      if old.order_status is distinct from new.order_status then
        case new.order_status
          when 'Pending Installation' then v_new_inventory_status := 'Pending Installation';
          when 'Completed' then v_new_inventory_status := 'Sold Out';
          when 'Cancelled' then v_new_inventory_status := 'Ready Stock';
          else v_new_inventory_status := 'Pending Installation';
        end case;
        update inventory_new set inventory_status = v_new_inventory_status, updated_at = now()
         where id in (select inventory_id from order_items where order_id = new.id);
      end if;
      return new;
    end;
    $f$;
  end if;
end
$baseline$;

-- Triggers (created only when missing).
do $t$
declare
  r record;
begin
  for r in select * from (values
    ('inventory_new', 'trigger_update_inventory_status', 'before insert or update', 'update_inventory_status_from_shipping'),
    ('inventory_new', 'update_inventory_new_updated_at', 'before update', 'update_updated_at_column'),
    ('order_items', 'trigger_decrease_inventory_on_order_item', 'after insert', 'decrease_inventory_on_order_item'),
    ('order_items', 'trigger_handle_order_item_quantity_change', 'after update', 'handle_order_item_quantity_change'),
    ('order_items', 'trigger_recalculate_order_totals_delete', 'after delete', 'recalculate_order_totals'),
    ('order_items', 'trigger_recalculate_order_totals_insert', 'after insert', 'recalculate_order_totals'),
    ('order_items', 'trigger_recalculate_order_totals_update', 'after update', 'recalculate_order_totals'),
    ('order_items', 'trigger_restore_inventory_on_item_removal', 'after delete', 'restore_inventory_status_on_item_removal'),
    ('order_items', 'trigger_restore_inventory_on_order_item_delete', 'after delete', 'restore_inventory_on_order_item_delete'),
    ('order_items', 'trigger_sync_inventory_on_order_item_insert', 'after insert', 'sync_inventory_status_on_order_item'),
    ('order_items', 'update_order_items_updated_at', 'before update', 'update_updated_at_column'),
    ('orders', 'trigger_handle_order_status_change', 'after update', 'handle_order_status_change'),
    ('orders', 'trigger_sync_inventory_on_order_update', 'after update', 'sync_inventory_status_on_order_update'),
    ('orders', 'update_orders_updated_at', 'before update', 'update_updated_at_column'),
    ('appointments', 'update_appointments_updated_at', 'before update', 'update_updated_at_column')
  ) as v(tbl, name, timing, fn) loop
    if not exists (select 1 from pg_trigger where tgname = r.name and tgrelid = ('public.' || r.tbl)::regclass) then
      execute format('create trigger %I %s on public.%I for each row execute function public.%I()', r.name, r.timing, r.tbl, r.fn);
    end if;
  end loop;
end
$t$;
