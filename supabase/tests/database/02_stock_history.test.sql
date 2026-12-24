-- Stock history, reserved view, and the cancel / delete fixes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;

insert into public.inventory_new (purchase_date, product_name, quantity, shipping_status, inventory_status)
values ('2026-10-18', 'Hist Wheel', 3, 'Delivered', 'Ready Stock'),
       ('2026-10-18', 'Hist Knob', 2, 'Delivered', 'Ready Stock');
create temp table t_ids on commit drop as
  select (select id from public.inventory_new where product_name = 'Hist Wheel') as wheel,
         (select id from public.inventory_new where product_name = 'Hist Knob') as knob;
grant select on t_ids to authenticated;

select is((select change_type || ':' || qty_after from public.stock_movements where inventory_id = (select wheel from t_ids)),
          'created:3', 'creating a row logs a movement');

-- Multi-item order in one request (like the app does).
insert into public.orders (customer_number, customer_name, inventory_id, selling_price_rm)
values ('60123', 'Hist Customer', (select wheel from t_ids), 3000);
insert into public.order_items (order_id, inventory_id, quantity, unit_cost_rm)
select (select id from public.orders where customer_name = 'Hist Customer'), x.inv, x.q, 100
  from (values ((select wheel from t_ids), 2), ((select knob from t_ids), 1)) as x(inv, q);

select is((select quantity from public.inventory_new where id = (select wheel from t_ids)), 1, 'existing trigger takes 2 wheels');
select is((select count(*)::int from public.stock_movements m where m.change_type = 'order_item_added'
            and m.order_item_id is not null and m.order_id = (select id from public.orders where customer_name = 'Hist Customer')), 2,
          'each item logged with its own order item');
select is((select qty_change from public.stock_movements where inventory_id = (select knob from t_ids) and change_type = 'order_item_added'),
          -1, 'knob movement is -1');
select is((select reserved_qty || '/' || physical_qty from public.inventory_stock_levels where inventory_id = (select wheel from t_ids)),
          '2/3', 'reserved and physical computed');

-- Oversell is still blocked by the existing trigger.
select throws_ok($$insert into public.order_items (order_id, inventory_id, quantity)
                   values ((select id from public.orders where customer_name = 'Hist Customer'), (select wheel from t_ids), 5)$$,
                 'P0001', null, 'cannot take more than available');

-- Cancel restores ALL items (bug fix).
update public.orders set order_status = 'Cancelled' where customer_name = 'Hist Customer';
select is((select quantity from public.inventory_new where id = (select wheel from t_ids)), 3, 'cancel restores both wheels');
select is((select quantity from public.inventory_new where id = (select knob from t_ids)), 2, 'cancel restores the knob');
select ok(exists (select 1 from public.stock_movements where change_type = 'order_cancelled' and inventory_id = (select knob from t_ids)),
          'cancel is logged');

-- Deleting the cancelled order must not restore again (bug fix).
delete from public.orders where customer_name = 'Hist Customer';
select is((select quantity from public.inventory_new where id = (select wheel from t_ids)), 3, 'no double restore on delete');

-- Manual edit logged with the user; nobody can write history directly.
update public.inventory_new set quantity = 4 where id = (select wheel from t_ids);
select is((select changed_by::text from public.stock_movements where inventory_id = (select wheel from t_ids)
            and change_type = 'manual_edit'), '33333333-3333-3333-3333-333333333333', 'manual edit logged with user');
select throws_ok($$delete from public.stock_movements$$, '42501', null, 'history cannot be deleted');

select * from finish();
rollback;
