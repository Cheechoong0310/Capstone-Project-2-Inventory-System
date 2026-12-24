-- Customers view, enquiries, low stock, monthly report.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;

insert into public.inventory_new (purchase_date, product_name, quantity, shipping_status, inventory_status)
values ('2026-10-01', 'Report Wheel', 2, 'Delivered', 'Ready Stock');
insert into public.orders (customer_number, customer_name, inventory_id, selling_price_rm, deposit_received, balance_rm)
values ('‪60 12‑345 6789‬', 'Ali', (select id from public.inventory_new where product_name = 'Report Wheel'), 2000, 500, 1500),
       ('012-3456789', '', (select id from public.inventory_new where product_name = 'Report Wheel'), 1000, 0, 1000);
insert into public.order_items (order_id, inventory_id, quantity, unit_cost_rm)
select id, inventory_id, 1, 600 from public.orders where customer_name in ('Ali', '');

select is((select order_count::int from public.customer_summary where phone_key = '60123456789'), 1,
          'unicode marks and dashes stripped from phone');
select is((select name from public.customer_summary where phone_key = '60123456789'), 'Ali', 'latest non-empty name used');
select is((select outstanding from public.customer_summary where phone_key = '60123456789'), 1500.00::numeric, 'outstanding balance');

-- Enquiries.
insert into public.enquiries (customer_name, customer_number, product_interest) values ('Lim', '0167778888', 'F10 meter');
select is((select created_by::text from public.enquiries where customer_name = 'Lim'),
          '33333333-3333-3333-3333-333333333333', 'creator recorded');
update public.enquiries set order_id = (select id from public.orders where customer_name = 'Ali') where customer_name = 'Lim';
select is((select status from public.enquiries where customer_name = 'Lim'), 'Converted', 'linking an order converts the enquiry');
select throws_ok($$insert into public.enquiries (customer_number) values ('12')$$, '23514', null, 'invalid phone rejected');
delete from public.enquiries where customer_name = 'Lim';
select is((select count(*)::int from public.enquiries where customer_name = 'Lim'), 1, 'sales cannot delete enquiries');

-- Low stock: Report Wheel sold 2, now 0 available (threshold 1).
select ok(exists (select 1 from public.low_stock_products() where product_name = 'Report Wheel' and available = 0),
          'sold-out fast mover flagged as low stock');

-- Monthly report is owner/admin only.
select throws_ok($$select * from public.monthly_report(current_date - 30, current_date)$$, '42501', null, 'sales cannot run report');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select ok((select revenue from public.monthly_report(current_date - 30, current_date + 1) limit 1) >= 3000, 'owner report includes revenue');

select * from finish();
rollback;
