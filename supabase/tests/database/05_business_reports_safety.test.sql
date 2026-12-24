-- Package B completion: reports, quantity rules, website enquiry entry point.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

reset role;
insert into public.technicians (name) values ('Report Tech');
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;

insert into public.inventory_new (purchase_date, product_name, quantity, shipping_status, inventory_status)
values ('2026-10-01', 'Safety Wheel', 1, 'Delivered', 'Ready Stock');
select throws_ok($$update public.inventory_new set quantity = -1 where product_name = 'Safety Wheel'$$,
                 'P0001', 'Not enough stock for "Safety Wheel": only 1 available', 'quantity cannot go negative (readable message)');
insert into public.orders (customer_number, customer_name, inventory_id, order_date, installation_time, technician_id)
values ('6012000111', 'Workload', (select id from public.inventory_new where product_name = 'Safety Wheel'),
        to_char(current_date + 1, 'DD/MM/YYYY'), '10:00', (select id from public.technicians where name = 'Report Tech'));
select throws_ok($$insert into public.order_items (order_id, inventory_id, quantity)
                   values ((select id from public.orders where customer_name = 'Workload'),
                           (select id from public.inventory_new where product_name = 'Safety Wheel'), 0)$$,
                 '23514', null, 'order item quantity must be positive');
insert into public.order_items (order_id, inventory_id, quantity)
values ((select id from public.orders where customer_name = 'Workload'),
        (select id from public.inventory_new where product_name = 'Safety Wheel'), 1);

-- Reports are owner/admin only.
select throws_ok($$select * from public.stock_movement_report(current_date - 1, current_date + 1)$$, '42501', null,
                 'sales cannot run stock movement report');
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select is((select units_out from public.stock_movement_report(current_date - 1, current_date + 1)
            where product_name = 'Safety Wheel' and change_type = 'order_item_added'), 1, 'stock report counts units out');
select is((select upcoming from public.technician_workload_report(current_date - 1, current_date + 7)
            where technician = 'Report Tech'), 1, 'workload report counts upcoming booking');
select is((select booked_hours from public.technician_workload_report(current_date - 1, current_date + 7)
            where technician = 'Report Tech'), 2.0::numeric, 'workload report sums booked hours');

-- Website enquiries: only the server key may call it.
select throws_ok($$select public.submit_website_enquiry('Web', '0123456789', 'hi', 'F10 meter', '', 'iphash')$$,
                 '42501', null, 'signed-in staff cannot call the website entry point');
reset role;
set local role anon;
select throws_ok($$select public.submit_website_enquiry('Web', '0123456789', 'hi', 'F10 meter', '', 'iphash')$$,
                 '42501', null, 'anonymous visitors cannot call it directly');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select lives_ok($$select public.submit_website_enquiry('Web Visitor', '0123456789', 'hi', 'F10 meter', '', 'iphash')$$,
                'website server can submit');
select throws_ok($$select public.submit_website_enquiry('Web Visitor', '0123456789', 'a', '', '', 'iphash');
                   select public.submit_website_enquiry('Web Visitor', '0123456789', 'b', '', '', 'iphash');
                   select public.submit_website_enquiry('Web Visitor', '0123456789', 'c', '', '', 'iphash')$$,
                 'P0429', null, 'rate limited per phone');

select * from finish();
rollback;
