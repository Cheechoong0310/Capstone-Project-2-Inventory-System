-- Activity log: every change is recorded with who made it; only owners/admins can read; nobody can edit.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

-- Sales staff adds a stock item, edits it, then uses it in an order.
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
insert into public.inventory_new (purchase_date, product_name, quantity, shipping_status, inventory_status)
values ('2026-11-01', 'Audit Meter', 2, 'Pending', 'Pending Dispatch');
update public.inventory_new set remarks = 'checked', updated_at = now() where product_name = 'Audit Meter';
update public.inventory_new set updated_at = now() where product_name = 'Audit Meter';
insert into public.orders (customer_number, customer_name, car_plate, order_date, installation_time)
values ('0123000999', 'Audit Customer', 'WXY 1234', to_char(current_date + 3, 'DD/MM/YYYY'), '10:00');
insert into public.order_items (order_id, inventory_id, quantity)
values ((select id from public.orders where customer_name = 'Audit Customer'),
        (select id from public.inventory_new where product_name = 'Audit Meter'), 1);

select is((select count(*)::int from public.activity_log), 0, 'sales staff cannot read the activity log');
select throws_ok($$insert into public.activity_log (table_name, action) values ('x', 'insert')$$,
                 '42501', null, 'the app cannot write log rows directly');

-- Owner reviews it.
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select is((select actor_name from public.activity_log where table_name = 'inventory_new' and action = 'insert'
            and record_label = 'Audit Meter'), 'Sales (test)', 'insert is recorded with the staff name');
select is((select changes -> 'remarks' ->> 'to' from public.activity_log where table_name = 'inventory_new'
            and action = 'update' and record_label = 'Audit Meter' and not automatic), 'checked', 'update records the changed field');
select is((select count(*)::int from public.activity_log where table_name = 'inventory_new' and action = 'update'
            and record_label = 'Audit Meter' and not automatic), 1, 'a timestamp-only update is not logged');
select is((select record_label from public.activity_log where table_name = 'orders' and action = 'insert'
            and record_label like 'Audit Customer%'), 'Audit Customer · 0123000999 · WXY 1234', 'order label includes car plate');
select ok((select bool_or(automatic) from public.activity_log where table_name = 'inventory_new'
            and record_label = 'Audit Meter' and changes ? 'quantity'), 'stock change caused by the order item is marked automatic');
select throws_ok($$update public.activity_log set actor_name = 'someone else'$$, '42501', null, 'log rows cannot be edited');
select throws_ok($$delete from public.activity_log$$, '42501', null, 'log rows cannot be deleted');

select * from finish();
rollback;
