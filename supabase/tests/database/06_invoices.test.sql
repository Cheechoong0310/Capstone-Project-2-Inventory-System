-- Past invoices: creator recorded, staff read/insert, no edits, managers-only delete, no anon.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- Sales staff generates an invoice (tries to claim someone else as creator).
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
insert into public.invoices (invoice_number, customer_number, total_rm, data, created_by)
values ('20261027-1015', '0123456789', 1500, '{"items":[]}', '11111111-1111-1111-1111-111111111111');

select is((select created_by::text from public.invoices where invoice_number = '20261027-1015'),
          '33333333-3333-3333-3333-333333333333', 'creator is the signed-in user, not the client value');
select is((select count(*)::int from public.invoices), 1, 'sales can read invoices');
select throws_ok($$update public.invoices set total_rm = 1 where invoice_number = '20261027-1015'$$,
                 '42501', null, 'invoices cannot be edited');
delete from public.invoices where invoice_number = '20261027-1015';
select is((select count(*)::int from public.invoices), 1, 'sales cannot delete invoices');
select throws_ok($$insert into public.invoices (invoice_number, data, location) values ('x', '{}', 'SG')$$,
                 '23514', null, 'location must be KL or JB');

-- Owner can delete.
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
delete from public.invoices where invoice_number = '20261027-1015';
select is((select count(*)::int from public.invoices), 0, 'owner can delete invoices');

-- Anonymous visitors have no access at all.
reset role;
set local role anon;
select throws_ok($$select * from public.invoices$$, '42501', null, 'anon cannot read invoices');

select * from finish();
rollback;
