-- Roles and lockdown of the existing tables.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- Sample rows (rolled back).
insert into public.inventory_new (purchase_date, product_name, quantity, cost_rmb, cost_rm)
values ('18/10/2026', 'Test Wheel', 2, 1000, 650);
insert into public.orders (order_date, customer_number, customer_name, inventory_id)
values ('20/10/2026', '60123456789', 'Test Customer', (select id from public.inventory_new where product_name = 'Test Wheel'));

-- Anonymous visitor: nothing.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$select * from public.inventory_new$$, '42501', null, 'anon cannot read inventory');
select throws_ok($$select * from public.orders$$, '42501', null, 'anon cannot read orders');
select throws_ok($$select * from public.orders_with_inventory$$, '42501', null, 'anon cannot read the orders view');
select throws_ok($$insert into public.orders (customer_number) values ('1')$$, '42501', null, 'anon cannot insert orders');

-- Signed in but no staff profile: sees nothing, cannot write.
reset role;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.inventory_new), 0, 'non-staff sees no inventory');
select throws_ok($$insert into public.orders (customer_number) values ('1')$$, '42501', null, 'non-staff cannot insert orders');

-- Sales staff: full operational access to existing tables.
reset role;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select ok((select count(*) from public.inventory_new) > 0, 'sales reads inventory');
select ok((select count(*) from public.orders_with_inventory) > 0, 'sales reads orders view');
update public.staff_profiles set role = 'owner' where id = auth.uid();
select is(public.current_staff_role()::text, 'sales', 'sales cannot promote itself');

-- Owner: deactivate / reactivate is logged; admin cannot change owner.
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
update public.staff_profiles set is_active = false where email = 'sales@steermaster.test';
update public.staff_profiles set is_active = true where email = 'sales@steermaster.test';
select is((select count(*)::int from public.staff_account_events e join public.staff_profiles p on p.id = e.staff_id
            where p.email = 'sales@steermaster.test' and e.event in ('deactivated', 'reactivated')), 2, 'deactivate/reactivate logged');
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$update public.staff_profiles set email = 'x@evil.test' where email = 'owner@steermaster.test'$$,
                 '42501', null, 'admin cannot edit owner account');

-- Deactivated staff loses access.
reset role;
update public.staff_profiles set is_active = false where email = 'sales@steermaster.test';
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.orders), 0, 'deactivated staff sees no orders');

select * from finish();
rollback;
