-- Telegram agent: lets linked staff check stock / customers / orders and create orders from Telegram.
--
-- Safety model:
--   * The agent service (agent/) calls ONLY the agent_* functions below, with the service key.
--     Every function takes the caller's Telegram user id and resolves it to a linked, active staff
--     login; unlinked users are refused. The function then acts as that staff member, so the
--     activity log records their name (with source = 'telegram').
--   * Functions never return cost or profit, so sales staff cannot see them through the bot.
--   * The model can only create an order DRAFT. The order is saved only when the staff member taps
--     "Create" in Telegram, which calls agent_confirm_order_draft from the bot code, not the model.
--   * agent_log keeps every message, tool call, reply and confirmation for later review.
-- Additive only: new tables/functions, one new column on activity_log, and log_activity() redefined
-- to fill that column (its behaviour is otherwise unchanged).

-- Which Telegram account belongs to which staff login. Managed by owners/admins.
create table if not exists public.telegram_links (
  telegram_user_id bigint primary key,
  staff_id uuid not null references public.staff_profiles (id) on delete cascade,
  telegram_username text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists telegram_links_staff_idx on public.telegram_links (staff_id);

-- Orders the agent has prepared but the staff member has not confirmed yet.
create table if not exists public.agent_order_drafts (
  id uuid primary key default gen_random_uuid(),
  telegram_user_id bigint not null,
  staff_id uuid not null references public.staff_profiles (id) on delete cascade,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'cancelled')),
  order_id bigint references public.orders (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  decided_at timestamptz
);

-- Everything the agent saw and did.
create table if not exists public.agent_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  telegram_user_id bigint,
  telegram_username text not null default '',
  staff_id uuid,
  chat_id bigint,
  kind text not null check (kind in ('message', 'tool', 'reply', 'confirm', 'cancel', 'invoice', 'denied', 'error')),
  tool_name text not null default '',
  input jsonb not null default '{}'::jsonb,
  output jsonb not null default '{}'::jsonb,
  model text not null default '',
  duration_ms integer,
  input_tokens integer,
  output_tokens integer
);
create index if not exists agent_log_time_idx on public.agent_log (occurred_at desc, id desc);
create index if not exists agent_log_staff_idx on public.agent_log (staff_id, occurred_at desc);

-- Activity log: where a change came from ('app' or 'telegram').
alter table public.activity_log add column if not exists source text not null default 'app';

-- Same as 20261101100000_activity_log.sql, plus the `source` column.
create or replace function public.log_activity()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changes jsonb := '{}'::jsonb;
  v_key text;
  v_label text;
  v_actor uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    for v_key in select jsonb_object_keys(v_new) loop
      if v_key not in ('updated_at', 'created_at')
         and (v_new -> v_key) is distinct from (v_old -> v_key) then
        v_changes := v_changes || jsonb_build_object(v_key, jsonb_build_object('from', v_old -> v_key, 'to', v_new -> v_key));
      end if;
    end loop;
    if v_changes = '{}'::jsonb then
      return null;
    end if;
  elsif tg_op = 'INSERT' then
    v_changes := v_new - 'created_at' - 'updated_at';
  else
    v_changes := v_old - 'created_at' - 'updated_at';
  end if;

  v_label := case tg_table_name
    when 'inventory_new' then v_row ->> 'product_name'
    when 'orders' then concat_ws(' · ', nullif(v_row ->> 'customer_name', ''), nullif(v_row ->> 'customer_number', ''),
                                 nullif(v_row ->> 'car_plate', ''))
    when 'order_items' then 'Order #' || (v_row ->> 'order_id')
    when 'technicians' then v_row ->> 'name'
    when 'staff_profiles' then coalesce(nullif(v_row ->> 'full_name', ''), v_row ->> 'email')
    when 'invoices' then '#' || (v_row ->> 'invoice_number')
    when 'enquiries' then v_row ->> 'customer_name'
    when 'app_settings' then 'Business settings'
    when 'telegram_links' then 'Telegram ' || coalesce(nullif(v_row ->> 'telegram_username', ''), v_row ->> 'telegram_user_id')
    else ''
  end;

  begin
    insert into activity_log (actor_id, actor_name, table_name, record_id, record_label, action, automatic, changes, source)
    values (
      v_actor,
      coalesce((select coalesce(nullif(full_name, ''), email) from staff_profiles where id = v_actor),
               case when v_actor is null then 'System' else '' end),
      tg_table_name,
      coalesce(v_row ->> 'id', v_row ->> 'telegram_user_id', ''),
      coalesce(v_label, ''),
      lower(tg_op),
      pg_trigger_depth() > 1,
      v_changes,
      case when current_setting('app.via_agent', true) = 'on' then 'telegram' else 'app' end
    );
  exception when others then
    raise warning 'log_activity failed on %: %', tg_table_name, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists zz_log_activity on public.telegram_links;
create trigger zz_log_activity after insert or update or delete on public.telegram_links
  for each row execute function public.log_activity();

-- Escape LIKE wildcards in user text so "%" or "_" match literally.
create or replace function public.agent_like_escape(p text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select replace(replace(replace(coalesce(p, ''), '\', '\\'), '%', '\%'), '_', '\_')
$$;

-- Owners/admins may link Telegram accounts, but only an owner may link one to an owner login
-- (otherwise an admin could link their own Telegram to the owner and act as them).
create or replace function public.can_link_staff(p_staff_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_manager()
     and (exists (select 1 from staff_profiles where id = auth.uid() and role = 'owner' and is_active)
          or not exists (select 1 from staff_profiles where id = p_staff_id and role = 'owner'))
$$;

-- Resolve a Telegram user to their staff login and act as them for the rest of the call.
create or replace function public.agent_act_as(p_telegram_user_id bigint)
returns public.staff_profiles
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_staff staff_profiles;
begin
  select s.* into v_staff
    from telegram_links l join staff_profiles s on s.id = l.staff_id
   where l.telegram_user_id = p_telegram_user_id and s.is_active;
  if v_staff.id is null then
    raise exception 'This Telegram account is not linked to an active staff login' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff.id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_staff.id::text, true);
  perform set_config('app.via_agent', 'on', true);
  return v_staff;
end $$;

-- Who am I? (null when not linked) Used by the bot before every message.
create or replace function public.agent_whoami(p_telegram_user_id bigint)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
  declare v jsonb;
begin
  select jsonb_build_object('staff_id', s.id, 'name', coalesce(nullif(s.full_name, ''), s.email), 'role', s.role)
    into v
    from telegram_links l join staff_profiles s on s.id = l.staff_id
   where l.telegram_user_id = p_telegram_user_id and s.is_active;
  return v;
end $$;

-- Stock lookup by product name words. No costs.
create or replace function public.agent_search_stock(p_telegram_user_id bigint, p_query text)
returns table (inventory_id bigint, product_name text, location text, available_qty integer, reserved_qty integer,
               inventory_status text, shipping_status text, tracking_number text, purchase_date text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_words text[] := array(select w from unnest(regexp_split_to_array(lower(trim(coalesce(p_query, ''))), '\s+')) w where w <> '');
begin
  perform public.agent_act_as(p_telegram_user_id);
  return query
  select i.id, i.product_name, i.location, i.quantity, coalesce(l.reserved_qty, 0),
         i.inventory_status, coalesce(i.shipping_status, ''), coalesce(i.tracking_number, ''), i.purchase_date::text
    from inventory_new i
    left join inventory_stock_levels l on l.inventory_id = i.id
   where cardinality(v_words) > 0
     and not exists (select 1 from unnest(v_words) w where lower(i.product_name) not like '%' || public.agent_like_escape(w) || '%')
   order by (i.quantity > 0) desc, i.purchase_date desc nulls last, i.id desc
   limit 20;
end $$;

-- Customer lookup by phone digits, car plate or name.
create or replace function public.agent_find_customer(p_telegram_user_id bigint, p_query text)
returns table (phone text, name text, car_models text[], car_plates text[], order_count integer, open_orders integer,
               outstanding numeric, last_order_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_q text := lower(trim(coalesce(p_query, '')));
  v_digits text := regexp_replace(v_q, '\D', '', 'g');
  v_plate text := regexp_replace(v_q, '[^a-z0-9]', '', 'g');
begin
  perform public.agent_act_as(p_telegram_user_id);
  if length(v_q) < 2 then return; end if;
  return query
  select c.phone, c.name, c.car_models, c.car_plates, c.order_count::integer, c.open_orders::integer,
         c.outstanding, c.last_order_at
    from customer_summary c
   where (length(v_digits) >= 6 and c.phone_key like '%' || v_digits || '%')
      or (length(v_plate) >= 2 and exists (select 1 from unnest(c.car_plates) p
                                            where regexp_replace(lower(p), '[^a-z0-9]', '', 'g') like '%' || v_plate || '%'))
      or (length(v_q) >= 3 and lower(c.name) like '%' || public.agent_like_escape(v_q) || '%')
   order by c.last_order_at desc nulls last
   limit 5;
end $$;

-- Order lookup by order number, phone digits or car plate. No costs or profit.
create or replace function public.agent_find_orders(p_telegram_user_id bigint, p_query text)
returns table (order_id bigint, created_at timestamptz, customer_name text, customer_number text, car_model text,
               car_plate text, order_status text, items text, selling_price_rm numeric, deposit_received numeric,
               balance_rm numeric, installation_date text, installation_time text, installation_location text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_q text := lower(trim(coalesce(p_query, '')));
  v_digits text := regexp_replace(v_q, '\D', '', 'g');
  v_plate text := regexp_replace(v_q, '[^a-z0-9]', '', 'g');
begin
  perform public.agent_act_as(p_telegram_user_id);
  if length(v_q) < 2 then return; end if;
  return query
  select o.id, o.created_at, o.customer_name, o.customer_number, o.car_model, o.car_plate, o.order_status,
         (select string_agg(i.product_name || ' x' || oi.quantity, ', ' order by oi.id)
            from order_items oi join inventory_new i on i.id = oi.inventory_id where oi.order_id = o.id),
         o.selling_price_rm, o.deposit_received, o.balance_rm, o.order_date, o.installation_time, o.installation_location
    from orders o
   where (v_q ~ '^#?\d{1,7}$' and o.id = nullif(v_digits, '')::bigint)
      or (length(v_digits) >= 6 and public.phone_key(o.customer_number) like '%' || v_digits || '%')
      or (length(v_plate) >= 2 and v_plate ~ '[a-z]'
          and regexp_replace(lower(coalesce(o.car_plate, '')), '[^a-z0-9]', '', 'g') like '%' || v_plate || '%')
   order by o.created_at desc
   limit 10;
end $$;

-- Prepare an order for the staff member to confirm. Validates everything the app's form would.
-- p_order: {customer_number, customer_name?, car_model?, car_plate?, installation_date? (DD/MM/YYYY),
--           installation_time? (HH:MM), installation_location? (KL|JB), deposit_rm?, remarks?,
--           items: [{inventory_id, quantity, selling_price_rm}]}
create or replace function public.agent_create_order_draft(p_telegram_user_id bigint, p_order jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_staff staff_profiles := public.agent_act_as(p_telegram_user_id);
  v_items jsonb := coalesce(p_order -> 'items', '[]'::jsonb);
  v_item jsonb;
  v_inv inventory_new;
  v_lines jsonb := '[]'::jsonb;
  v_qty integer;
  v_price numeric;
  v_total numeric := 0;
  v_deposit numeric;
  v_phone text := trim(coalesce(p_order ->> 'customer_number', ''));
  v_date text := trim(coalesce(p_order ->> 'installation_date', ''));
  v_time text := trim(coalesce(p_order ->> 'installation_time', ''));
  v_loc text := upper(trim(coalesce(p_order ->> 'installation_location', '')));
  v_status text := 'Pending Installation';
  v_rank integer := 0;
  v_draft_id uuid;
  v_payload jsonb;
begin
  if (select count(*) from agent_order_drafts
       where staff_id = v_staff.id and status = 'pending' and expires_at > now()) >= 5 then
    raise exception 'You have 5 drafts waiting. Create or cancel them before preparing more.' using errcode = 'P0429';
  end if;
  if length(public.phone_key(v_phone)) not between 8 and 15 then
    raise exception 'Customer phone number is missing or invalid' using errcode = '22023';
  end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'An order needs at least one item' using errcode = '22023';
  end if;
  if jsonb_array_length(v_items) > 20 then
    raise exception 'Too many items in one order (max 20)' using errcode = '22023';
  end if;
  if v_date <> '' then
    begin
      if v_date !~ '^\d{2}/\d{2}/\d{4}$' or to_char(to_date(v_date, 'DD/MM/YYYY'), 'DD/MM/YYYY') <> v_date then
        raise exception using errcode = '22008';
      end if;
    exception when others then
      raise exception 'Installation date must be a real date in DD/MM/YYYY' using errcode = '22023';
    end;
  end if;
  if v_time <> '' and v_time !~ '^([01]\d|2[0-3]):[0-5]\d$' then
    raise exception 'Installation time must be HH:MM (24-hour)' using errcode = '22023';
  end if;
  if v_loc <> '' and v_loc not in ('KL', 'JB') then
    raise exception 'Installation location must be KL or JB' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(v_items) loop
    select * into v_inv from inventory_new where id = (v_item ->> 'inventory_id')::bigint;
    if v_inv.id is null then
      raise exception 'Stock item % does not exist', v_item ->> 'inventory_id' using errcode = '22023';
    end if;
    v_qty := coalesce((v_item ->> 'quantity')::integer, 1);
    v_price := coalesce((v_item ->> 'selling_price_rm')::numeric, -1);
    if v_qty < 1 then
      raise exception 'Quantity for "%" must be at least 1', v_inv.product_name using errcode = '22023';
    end if;
    if v_price < 0 then
      raise exception 'Selling price for "%" is missing', v_inv.product_name using errcode = '22023';
    end if;
    if v_qty > v_inv.quantity - coalesce((select sum((x ->> 'quantity')::integer) from jsonb_array_elements(v_lines) x
                                            where (x ->> 'inventory_id')::bigint = v_inv.id), 0) then
      raise exception 'Not enough stock for "%": only % available', v_inv.product_name, v_inv.quantity using errcode = 'P0001';
    end if;
    -- The order follows its least-arrived item, matching how staff set it in the app.
    if v_inv.inventory_status = 'Pending Dispatch' and v_rank < 3 then v_status := 'Pending Dispatch'; v_rank := 3;
    elsif v_inv.inventory_status = 'Pending Delivery' and v_rank < 2 then v_status := 'Pending Delivery'; v_rank := 2;
    elsif v_inv.inventory_status = 'Delivery In Progress' and v_rank < 1 then v_status := 'Delivery In Progress'; v_rank := 1;
    end if;
    if v_loc = '' then v_loc := v_inv.location; end if;
    v_total := v_total + v_qty * v_price;
    v_lines := v_lines || jsonb_build_object('inventory_id', v_inv.id, 'product_name', v_inv.product_name,
                                             'quantity', v_qty, 'selling_price_rm', v_price,
                                             'inventory_status', v_inv.inventory_status);
  end loop;

  v_deposit := coalesce((p_order ->> 'deposit_rm')::numeric, 0);
  if v_deposit < 0 or v_deposit > v_total then
    raise exception 'Deposit must be between 0 and the order total (RM %)', v_total using errcode = '22023';
  end if;

  v_payload := jsonb_build_object(
    'customer_number', v_phone,
    'customer_name', left(trim(coalesce(p_order ->> 'customer_name', '')), 120),
    'car_model', left(trim(coalesce(p_order ->> 'car_model', '')), 120),
    'car_plate', upper(left(trim(coalesce(p_order ->> 'car_plate', '')), 20)),
    'installation_date', v_date,
    'installation_time', v_time,
    'installation_location', coalesce(nullif(v_loc, ''), 'JB'),
    'remarks', left(trim(coalesce(p_order ->> 'remarks', '')), 1000),
    'order_status', v_status,
    'items', v_lines,
    'total_rm', v_total,
    'deposit_rm', v_deposit,
    'balance_rm', v_total - v_deposit);

  insert into agent_order_drafts (telegram_user_id, staff_id, payload)
  values (p_telegram_user_id, v_staff.id, v_payload)
  returning id into v_draft_id;
  return v_payload || jsonb_build_object('draft_id', v_draft_id);
end $$;

-- Read a draft back (the bot shows this, not the model's text, on the confirm card).
create or replace function public.agent_get_order_draft(p_telegram_user_id bigint, p_draft_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_staff staff_profiles := public.agent_act_as(p_telegram_user_id);
  v jsonb;
begin
  select payload || jsonb_build_object('draft_id', id, 'status', status, 'order_id', order_id, 'expires_at', expires_at)
    into v from agent_order_drafts where id = p_draft_id and staff_id = v_staff.id;
  return v;
end $$;

-- Save the drafted order. Called by the bot when the staff member taps "Create", never by the model.
create or replace function public.agent_confirm_order_draft(p_telegram_user_id bigint, p_draft_id uuid)
returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_staff staff_profiles := public.agent_act_as(p_telegram_user_id);
  v_draft agent_order_drafts;
  v_p jsonb;
  v_item jsonb;
  v_order_id bigint;
  v_cost numeric := 0;
begin
  select * into v_draft from agent_order_drafts
   where id = p_draft_id and staff_id = v_staff.id and telegram_user_id = p_telegram_user_id
   for update;
  if v_draft.id is null then
    raise exception 'Draft not found' using errcode = '22023';
  end if;
  if v_draft.status <> 'pending' then
    raise exception 'This draft was already %', v_draft.status using errcode = '22023';
  end if;
  if v_draft.expires_at < now() then
    raise exception 'This draft has expired. Please send the order details again.' using errcode = '22023';
  end if;
  v_p := v_draft.payload;

  select coalesce(sum(i.cost_rm * (x ->> 'quantity')::integer), 0) into v_cost
    from jsonb_array_elements(v_p -> 'items') x join inventory_new i on i.id = (x ->> 'inventory_id')::bigint;

  -- Same fields the Orders page writes (src/pages/Orders.tsx handleCreateOrder).
  insert into orders (order_date, customer_number, customer_name, car_model, car_plate, inventory_id,
                      total_cost_rm, selling_price_rm, deposit_received, balance_rm, profit_rm, order_status,
                      payment_clear, installation_time, installation_location, remarks)
  values (v_p ->> 'installation_date', v_p ->> 'customer_number', v_p ->> 'customer_name', v_p ->> 'car_model',
          v_p ->> 'car_plate', null, v_cost, (v_p ->> 'total_rm')::numeric, (v_p ->> 'deposit_rm')::numeric,
          (v_p ->> 'balance_rm')::numeric, (v_p ->> 'total_rm')::numeric - v_cost, v_p ->> 'order_status',
          false, v_p ->> 'installation_time', v_p ->> 'installation_location', v_p ->> 'remarks')
  returning id into v_order_id;

  -- Existing triggers take the stock, log stock movements and recalculate totals.
  insert into order_items (order_id, inventory_id, quantity, unit_cost_rm, selling_price_rm)
  select v_order_id, (x ->> 'inventory_id')::bigint, (x ->> 'quantity')::integer, i.cost_rm,
         (x ->> 'selling_price_rm')::numeric
    from jsonb_array_elements(v_p -> 'items') x join inventory_new i on i.id = (x ->> 'inventory_id')::bigint;

  update agent_order_drafts set status = 'confirmed', order_id = v_order_id, decided_at = now() where id = v_draft.id;
  return v_order_id;
end $$;

create or replace function public.agent_cancel_order_draft(p_telegram_user_id bigint, p_draft_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_staff staff_profiles := public.agent_act_as(p_telegram_user_id);
begin
  update agent_order_drafts set status = 'cancelled', decided_at = now()
   where id = p_draft_id and staff_id = v_staff.id and status = 'pending';
end $$;

-- Issue an invoice for an order and save it to Past Invoices, exactly as the Orders page's "Download invoice"
-- does (src/pages/Orders.tsx handleDownloadInvoicePdf). Returns the TemplateInvoiceData for the PDF renderer.
create or replace function public.agent_issue_invoice(p_telegram_user_id bigint, p_order_id bigint)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_staff staff_profiles := public.agent_act_as(p_telegram_user_id);
  v_order orders;
  v_items jsonb;
  v_now timestamptz := now();
  v_location text;
  v_phone text;
  v_balance numeric;
  v_data jsonb;
begin
  select * into v_order from orders where id = p_order_id;
  if v_order.id is null then
    raise exception 'Order #% not found', p_order_id using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', v_order.id || '-' || oi.id, 'name', i.product_name,
                                               'price', coalesce(oi.selling_price_rm, 0), 'quantity', oi.quantity)
                            order by oi.id), '[]'::jsonb)
    into v_items
    from order_items oi join inventory_new i on i.id = oi.inventory_id
   where oi.order_id = v_order.id;
  if jsonb_array_length(v_items) = 0 then
    raise exception 'Order #% has no items to invoice', p_order_id using errcode = '22023';
  end if;
  v_location := case when lower(coalesce(v_order.installation_location, '')) ~ '(jb|johor)' then 'JB' else 'KL' end;
  v_phone := coalesce(v_order.customer_number, '');
  v_balance := case when v_order.payment_clear then 0
                    else greatest(0, coalesce(v_order.balance_rm, v_order.selling_price_rm - v_order.deposit_received)) end;
  v_data := jsonb_build_object(
    'invoiceNumber', to_char(v_now at time zone 'Asia/Kuala_Lumpur', 'YYYYMMDD-HH24MI'),
    'issuedAt', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'location', v_location,
    'customerName', '',
    'countryCode', case when v_phone like '0%' then '+60' else '' end,
    'phoneNumber', v_phone,
    'carModel', coalesce(v_order.car_model, ''),
    'carPlate', coalesce(v_order.car_plate, ''),
    'remarks', coalesce(v_order.remarks, ''),
    'items', v_items,
    'depositReceived', round(coalesce(v_order.deposit_received, 0), 2),
    'balanceDue', round(v_balance, 2));

  insert into invoices (invoice_number, issued_at, order_ids, customer_number, car_model, car_plate, location,
                        item_count, total_rm, deposit_rm, balance_rm, data)
  values (v_data ->> 'invoiceNumber', v_now, array[v_order.id], v_phone, v_data ->> 'carModel', v_data ->> 'carPlate',
          v_location, (select sum((x ->> 'quantity')::integer) from jsonb_array_elements(v_items) x),
          (select round(sum((x ->> 'price')::numeric * (x ->> 'quantity')::integer), 2) from jsonb_array_elements(v_items) x),
          (v_data ->> 'depositReceived')::numeric, (v_data ->> 'balanceDue')::numeric, v_data);
  return v_data;
end $$;

-- Access: tables readable by owners/admins only; functions callable by the agent's service key only.
alter table public.telegram_links enable row level security;
alter table public.agent_order_drafts enable row level security;
alter table public.agent_log enable row level security;
drop policy if exists "Managers read telegram links" on public.telegram_links;
create policy "Managers read telegram links" on public.telegram_links for select to authenticated using (public.is_manager());
drop policy if exists "Managers manage telegram links" on public.telegram_links;
create policy "Managers manage telegram links" on public.telegram_links for all to authenticated
  using (public.can_link_staff(staff_id)) with check (public.can_link_staff(staff_id));
drop policy if exists "Managers read agent drafts" on public.agent_order_drafts;
create policy "Managers read agent drafts" on public.agent_order_drafts for select to authenticated using (public.is_manager());
drop policy if exists "Managers read agent log" on public.agent_log;
create policy "Managers read agent log" on public.agent_log for select to authenticated using (public.is_manager());

revoke all on public.telegram_links, public.agent_order_drafts, public.agent_log from anon, authenticated;
grant select, insert, update, delete on public.telegram_links to authenticated;
grant select on public.agent_order_drafts, public.agent_log to authenticated;
grant all on public.telegram_links, public.agent_order_drafts, public.agent_log to service_role;

revoke execute on function public.can_link_staff(uuid) from public, anon;
revoke execute on function public.agent_like_escape(text) from public, anon, authenticated;
revoke execute on function
  public.agent_act_as(bigint), public.agent_whoami(bigint), public.agent_search_stock(bigint, text),
  public.agent_find_customer(bigint, text), public.agent_find_orders(bigint, text),
  public.agent_create_order_draft(bigint, jsonb), public.agent_get_order_draft(bigint, uuid),
  public.agent_confirm_order_draft(bigint, uuid), public.agent_cancel_order_draft(bigint, uuid),
  public.agent_issue_invoice(bigint, bigint)
  from public, anon, authenticated;
grant execute on function
  public.agent_whoami(bigint), public.agent_search_stock(bigint, text),
  public.agent_find_customer(bigint, text), public.agent_find_orders(bigint, text),
  public.agent_create_order_draft(bigint, jsonb), public.agent_get_order_draft(bigint, uuid),
  public.agent_confirm_order_draft(bigint, uuid), public.agent_cancel_order_draft(bigint, uuid),
  public.agent_issue_invoice(bigint, bigint)
  to service_role;
