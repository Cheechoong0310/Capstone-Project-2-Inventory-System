-- Telegram agent functions: linked staff only, no costs, drafts need explicit confirmation,
-- confirmed orders behave exactly like app-created ones, and the activity log says "telegram".
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

reset role;
insert into public.telegram_links (telegram_user_id, staff_id, telegram_username) values
  (1001, '33333333-3333-3333-3333-333333333333', 'sales_tg'),
  (1002, '11111111-1111-1111-1111-111111111111', 'owner_tg');
insert into public.inventory_new (purchase_date, product_name, quantity, shipping_status, inventory_status, location, cost_rm)
values ('2026-10-30', 'Agent Test Meter', 2, 'Delivered', 'Ready Stock', 'KL', 500),
       ('2026-10-31', 'Agent Test Steering', 1, 'Pending', 'Pending Dispatch', 'JB', 800);

-- Only the agent's service key may call the functions.
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.agent_search_stock(1001, 'meter')$$, '42501', null, 'signed-in app users cannot call agent functions');
select is((select count(*)::int from public.agent_log), 0, 'sales staff cannot read the agent log');
reset role;
set local role anon;
select throws_ok($$select public.agent_whoami(1001)$$, '42501', null, 'anonymous cannot call agent functions');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

select is(public.agent_whoami(9999), null, 'unlinked Telegram user is not recognised');
select is(public.agent_whoami(1001) ->> 'role', 'sales', 'linked user resolves to their staff role');
select throws_ok($$select * from public.agent_search_stock(9999, 'meter')$$, '42501', null, 'unlinked user is refused');

-- Stock search: matches all words, no cost columns.
select is((select count(*)::int from public.agent_search_stock(1001, 'agent meter')), 1, 'search matches every word');
select is((select available_qty from public.agent_search_stock(1001, 'agent test meter')), 2, 'search returns available quantity');
select ok(not exists (select 1 from pg_proc p, unnest(p.proargnames) n
                       where p.proname in ('agent_search_stock', 'agent_find_orders', 'agent_find_customer')
                         and (n like '%cost%' or n like '%profit%')), 'lookups return no cost or profit columns');

-- Drafts are validated.
select throws_ok($$select public.agent_create_order_draft(1001, '{"customer_number":"12","items":[]}')$$,
                 '22023', null, 'bad phone is rejected');
select throws_ok(format($$select public.agent_create_order_draft(1001, '{"customer_number":"0123456789","items":[{"inventory_id":%s,"quantity":3,"selling_price_rm":900}]}')$$,
                        (select id from public.inventory_new where product_name = 'Agent Test Meter')),
                 'P0001', null, 'cannot draft more than available stock');
select throws_ok(format($$select public.agent_create_order_draft(1001, '{"customer_number":"0123456789","installation_date":"31/02/2026","items":[{"inventory_id":%s,"quantity":1,"selling_price_rm":900}]}')$$,
                        (select id from public.inventory_new where product_name = 'Agent Test Meter')),
                 '22023', null, 'impossible date is rejected');

-- A valid draft does not touch stock until confirmed.
create temp table d on commit drop as
select public.agent_create_order_draft(1001, jsonb_build_object(
  'customer_number', '012-345 6789', 'customer_name', 'Agent Customer', 'car_plate', 'wxy 1234', 'car_model', 'BMW F30',
  'installation_date', to_char(current_date + 5, 'DD/MM/YYYY'), 'installation_time', '14:00', 'deposit_rm', 300,
  'items', jsonb_build_array(
    jsonb_build_object('inventory_id', (select id from public.inventory_new where product_name = 'Agent Test Meter'), 'quantity', 1, 'selling_price_rm', 1200),
    jsonb_build_object('inventory_id', (select id from public.inventory_new where product_name = 'Agent Test Steering'), 'quantity', 1, 'selling_price_rm', 1800)))) as p;
select is((select (p ->> 'balance_rm')::numeric from d), 2700::numeric, 'draft works out the balance');
select is((select p ->> 'order_status' from d), 'Pending Dispatch', 'order follows its least-arrived item');
select is((select quantity from public.inventory_new where product_name = 'Agent Test Meter'), 2, 'drafting does not take stock');

-- Another staff member cannot confirm someone else's draft.
select throws_ok(format($$select public.agent_confirm_order_draft(1002, %L)$$, (select p ->> 'draft_id' from d)),
                 '22023', null, 'only the drafting staff member can confirm');

-- Confirm: order saved like the app does, stock taken, logged as telegram under the staff name.
create temp table o on commit drop as
select public.agent_confirm_order_draft(1001, (select (p ->> 'draft_id')::uuid from d)) as id;
select is((select total_cost_rm from public.orders where id = (select id from o)), 1300::numeric, 'cost comes from inventory, as in the app');
select is((select quantity from public.inventory_new where product_name = 'Agent Test Meter'), 1, 'confirming takes the stock');
select throws_ok(format($$select public.agent_confirm_order_draft(1001, %L)$$, (select p ->> 'draft_id' from d)),
                 '22023', null, 'a draft cannot be confirmed twice');
select is((select actor_name || '/' || source from public.activity_log where table_name = 'orders' and action = 'insert'
            and record_id = (select id::text from o)), 'Sales (test)/telegram', 'activity log shows the staff member via Telegram');

-- Invoice: built like the Orders page and saved to Past Invoices under the staff member.
create temp table inv on commit drop as select public.agent_issue_invoice(1001, (select id from o)) as d;
select is((select (d ->> 'balanceDue')::numeric from inv), 2700::numeric, 'invoice balance matches the order');
select is((select d ->> 'countryCode' from inv), '+60', 'local phone numbers get +60 like the app');
select is((select created_by::text from public.invoices where order_ids = array[(select id from o)]),
          '33333333-3333-3333-3333-333333333333', 'saved invoice is credited to the staff member');

-- "%" is matched literally, not as "everything".
select is((select count(*)::int from public.agent_search_stock(1001, '%')), 0, 'LIKE wildcards are escaped');

-- At most 5 drafts waiting per staff member.
select public.agent_create_order_draft(1001, format('{"customer_number":"0123456789","items":[{"inventory_id":%s,"quantity":1,"selling_price_rm":1}]}',
         (select id from public.inventory_new where product_name = 'Agent Test Meter'))::jsonb)
  from generate_series(1, 5);
select throws_ok(format($$select public.agent_create_order_draft(1001, '{"customer_number":"0123456789","items":[{"inventory_id":%s,"quantity":1,"selling_price_rm":1}]}')$$,
                        (select id from public.inventory_new where product_name = 'Agent Test Meter')),
                 'P0429', null, 'pending drafts are capped at 5');

-- An admin cannot link a Telegram account to the owner login; the owner can.
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$insert into public.telegram_links (telegram_user_id, staff_id) values (2002, '11111111-1111-1111-1111-111111111111')$$,
                 '42501', null, 'admin cannot link a Telegram account to the owner');
reset role;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$insert into public.telegram_links (telegram_user_id, staff_id) values (2003, '11111111-1111-1111-1111-111111111111')$$,
                'owner can link to an owner login');

select * from finish();
rollback;
