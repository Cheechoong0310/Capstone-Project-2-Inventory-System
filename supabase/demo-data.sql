-- Fictional demo data for local or test databases ONLY. No real customers or prices.
-- Dates are relative to today, so the calendar and dashboard always have something to show.
do $$
declare
  t1 bigint; t2 bigint;
  r record;
  v_order bigint;
  v_inv record;
begin
  if exists (select 1 from public.inventory_new) or exists (select 1 from public.orders) then
    raise exception 'Demo data is for an empty database only: inventory or orders already exist';
  end if;

  insert into public.technicians (name, phone) values ('Demo Technician A', '012-000 1001') returning id into t1;
  insert into public.technicians (name, phone) values ('Demo Technician B', '012-000 1002') returning id into t2;

  insert into public.inventory_new
    (purchase_date, product_name, tracking_number, shipping_status, inventory_status, location, quantity,
     cost_rmb, delivery_fee_rmb, cost_rm, cost_payment_clear, remarks)
  select to_char(current_date - days, 'DD/MM/YYYY'), name, tracking, ship, status, loc, qty,
         rmb, fee, (rmb + fee) * 0.6, paid, 'Demo item'
    from (values
      (40, 'F30 CS Style Steering Wheel (Demo)',   'DEMO0001', 'Delivered',    'Ready Stock',          'JB', 4, 1200, 50, true),
      (35, 'G20 Alcantara Steering Wheel (Demo)',  'DEMO0002', 'Delivered',    'Ready Stock',          'KL', 3, 1500, 60, true),
      (30, 'F10 HF Digital Meter (Demo)',          'DEMO0003', 'Delivered',    'Ready Stock',          'JB', 2, 1800, 80, true),
      (25, 'Crystal Gear Knob (Demo)',             'DEMO0004', 'Delivered',    'Ready Stock',          'KL', 5,  400, 30, false),
      (20, 'Carbon Paddle Shifters (Demo)',        'DEMO0005', 'Delivered',    'Ready Stock',          'JB', 6,  150, 20, true),
      ( 5, '12.8-inch Android Player (Demo)',      'DEMO0006', 'out warehouse','Delivery In Progress', 'JB', 2, 1600, 90, false),
      ( 2, 'G30 Flat Bottom Steering Wheel (Demo)','DEMO0007', 'Pending',      'Pending Dispatch',     'KL', 1, 1300, 50, false)
    ) as v(days, name, tracking, ship, status, loc, qty, rmb, fee, paid);

  -- Each order takes one unit of one item; the existing triggers update stock, cost and profit.
  for r in select * from (values
      ('Demo Customer 1', '012-000 0001', 'BMW F30', 'DEMO 1', 'DEMO0001', 1800, 1800, true,  'Completed',            -10, '10:00', t1, 'Completed'),
      ('Demo Customer 2', '012-000 0002', 'BMW G20', 'DEMO 2', 'DEMO0002', 2200,  500, false, 'Pending Installation',   2, '10:00', t1, 'Confirmed'),
      ('Demo Customer 3', '012-000 0003', 'BMW F10', 'DEMO 3', 'DEMO0003', 2600, 1000, false, 'Pending Installation',   2, '14:00', t2, 'Scheduled'),
      ('Demo Customer 4', '012-000 0004', 'BMW F30', 'DEMO 4', 'DEMO0004',  700,  200, false, 'Pending Installation',   6, '11:00', t2, 'Scheduled'),
      ('Demo Customer 5', '012-000 0005', 'BMW G20', 'DEMO 5', 'DEMO0005',  350,    0, false, 'Cancelled',              4, '15:00', t1, 'Cancelled')
    ) as v(name, phone, car, plate, item, price, deposit, paid, status, days, at_time, tech, appt)
  loop
    select id, cost_rm, location into v_inv from public.inventory_new where tracking_number = r.item;
    insert into public.orders
      (order_date, customer_name, customer_number, car_model, car_plate, selling_price_rm, deposit_received,
       balance_rm, payment_clear, installation_time, installation_location, technician_id, appointment_status, remarks)
    values (to_char(current_date + r.days, 'DD/MM/YYYY'), r.name, r.phone, r.car, r.plate, r.price, r.deposit,
            r.price - r.deposit, r.paid, r.at_time, v_inv.location, r.tech, r.appt, 'Demo order')
    returning id into v_order;
    insert into public.order_items (order_id, inventory_id, quantity, unit_cost_rm, selling_price_rm)
    values (v_order, v_inv.id, 1, v_inv.cost_rm, r.price);
    if r.status <> 'Pending Installation' then
      update public.orders set order_status = r.status where id = v_order;
    end if;
  end loop;

  -- The status triggers mark an item by its latest order; units still on the shelf are ready stock.
  update public.inventory_new set inventory_status = 'Ready Stock'
   where shipping_status = 'Delivered' and quantity > 0;
end
$$;
