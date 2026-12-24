-- Order history and technician double-booking.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

reset role;
insert into public.technicians (name) values ('Ah Keong'), ('Muthu');
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;

insert into public.orders (customer_number, customer_name, order_date, installation_time, technician_id)
values ('601', 'Appt A', '25/10/2026', '10:00', (select id from public.technicians where name = 'Ah Keong'));
select is((select change_type from public.order_history h join public.orders o on o.id = h.order_id
            where o.customer_name = 'Appt A'), 'created', 'creation logged');

select is((select count(*)::int from public.installation_conflicts((select id from public.technicians where name = 'Ah Keong'),
            '25/10/2026', '11:00', 60)), 1, 'overlap detected for warning');

select throws_ok($$insert into public.orders (customer_number, customer_name, order_date, installation_time, technician_id)
                   values ('602', 'Appt B', '25/10/2026', '11:00', (select id from public.technicians where name = 'Ah Keong'))$$,
                 '23P01', null, 'same technician double booking blocked');
select lives_ok($$insert into public.orders (customer_number, customer_name, order_date, installation_time, technician_id)
                  values ('603', 'Appt C', '25/10/2026', '11:00', (select id from public.technicians where name = 'Muthu'))$$,
                'other technician can take the slot');
select lives_ok($$insert into public.orders (customer_number, customer_name, order_date, installation_time, technician_id)
                  values ('604', 'Appt D', '25/10/2026', '12:00', (select id from public.technicians where name = 'Ah Keong'))$$,
                'back-to-back booking allowed');

update public.orders set order_date = '26/10/2026', installation_time = '14:00' where customer_name = 'Appt A';
select is((select to_value from public.order_history h join public.orders o on o.id = h.order_id
            where o.customer_name = 'Appt A' and change_type = 'rescheduled'), '26/10/2026 14:00', 'reschedule logged');
update public.orders set order_status = 'Completed', payment_clear = true where customer_name = 'Appt A';
select is((select count(*)::int from public.order_history h join public.orders o on o.id = h.order_id
            where o.customer_name = 'Appt A' and change_type in ('status', 'payment')), 2, 'status and payment logged');

-- Sales cannot manage technicians.
insert into public.technicians (name) select 'Nope' where false;
select throws_ok($$insert into public.technicians (name) values ('Sneaky')$$, '42501', null, 'sales cannot add technicians');

select * from finish();
rollback;
