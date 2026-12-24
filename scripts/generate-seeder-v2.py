#!/usr/bin/env python3
import csv
import re
from decimal import Decimal
from collections import defaultdict

def clean_currency(value):
    if not value or value == '-': return Decimal('0.00')
    cleaned = re.sub(r'[¥RM,\"\']', '', str(value))
    try: return Decimal(cleaned)
    except: return Decimal('0.00')

def clean_string(value):
    if not value or value == '-': return ''
    return str(value).replace("'", "''")

def map_order_status(status):
    status_lower = status.lower().strip()
    if status_lower == 'closed': return 'Completed'
    elif status_lower == '待安装': return 'Pending Installation'
    elif status_lower == '运输中': return 'Delivery In Progress'
    elif status_lower == '待发货': return 'Pending Dispatch'
    elif status_lower == '待运输': return 'Pending Delivery'
    elif status_lower == 'ready stock': return 'Completed'
    return 'Pending Installation'

def map_inventory_status(order_status):
    status_lower = order_status.lower().strip()
    if status_lower == 'closed': return 'Sold Out'
    elif status_lower == '待安装': return 'Pending Installation'
    elif status_lower == '运输中': return 'Delivery In Progress'
    elif status_lower == '待发货': return 'Pending Dispatch'
    elif status_lower == '待运输': return 'Pending Delivery'
    elif status_lower == 'ready stock': return 'Ready Stock'
    return 'Pending Dispatch'

def map_shipping_status(order_status):
    status_lower = order_status.lower().strip()
    if status_lower in ['closed', '待安装']: return 'Delivered'
    elif status_lower == '运输中': return '运输中'
    elif status_lower in ['待发货', '待运输']: return 'Pending'
    elif status_lower == 'ready stock': return 'Delivered'
    return 'Pending'

def parse_date(date_str):
    date_str = date_str.strip()
    if not date_str: return '2026-01-01'
    try:
        parts = date_str.split('/')
        if len(parts) == 3: return f"{parts[2]}-{parts[1].zfill(2)}-{parts[0].zfill(2)}"
    except: pass
    return date_str

def generate_seeder():
    sql_parts = []
    sql_parts.append("""-- =====================================================
-- SEEDER SQL
-- =====================================================
TRUNCATE TABLE order_items CASCADE;
TRUNCATE TABLE orders CASCADE;
TRUNCATE TABLE inventory_new CASCADE;

-- CRITICAL: Disable ALL custom triggers (like the one forcing Ready Stock)
ALTER TABLE inventory_new DISABLE TRIGGER USER;
ALTER TABLE orders DISABLE TRIGGER USER;
ALTER TABLE order_items DISABLE TRIGGER USER;

""")
    
    inventory_only = []
    inventory_with_orders = []
    
    with open('steermaster.csv', 'r', encoding='utf-8') as f:
        next(f); next(f)
        for row in csv.DictReader(f):
            date = row.get('Date', '').strip()
            customer = row.get('Customer Number', '').strip()
            product = row.get('Product Name', '').strip()
            tracking = row.get('Tracking Number', '').strip()
            location = row.get('Location', '').strip() or 'JB'
            cost_rmb = clean_currency(row.get('Cost (RMB)', '0'))
            delivery_fee = clean_currency(row.get('Delivery Fee (RMB)', '0'))
            order_status = row.get('Order Status', '').strip()
            payment_clear = row.get('Payment Clear', '').strip().upper() == 'TRUE'
            remarks = clean_string(row.get('Remarks', ''))
            selling_price = clean_currency(row.get('Seling Price (RM)', '0'))
            cost_rm = clean_currency(row.get('Cost (RM)', '0'))
            profit = clean_currency(row.get('Profit(RM)', '0'))
            
            if not product or product == 'Product Name': continue
            if cost_rm == 0 and cost_rmb > 0: cost_rm = (cost_rmb + delivery_fee) * Decimal('0.6')
            
            has_order = bool(date and customer and customer not in ['-', ''])
            purchase_date = parse_date(date) if date else '2026-01-01'
            
            if has_order:
                inventory_with_orders.append({
                    'date': purchase_date, 'customer': customer, 'product': product,
                    'tracking': tracking or '-', 'location': location, 'cost_rmb': cost_rmb,
                    'cost_rm': cost_rm, 'delivery_fee': delivery_fee,
                    'inventory_status': map_inventory_status(order_status),
                    'shipping_status': map_shipping_status(order_status),
                    'payment_clear': payment_clear, 'remarks': remarks,
                    'selling_price': selling_price, 'profit': profit,
                    'order_status': map_order_status(order_status)
                })
            else:
                inventory_only.append({
                    'date': purchase_date, 'product': product, 'tracking': tracking or '-',
                    'location': location, 'cost_rmb': cost_rmb, 'cost_rm': cost_rm,
                    'delivery_fee': delivery_fee, 'inventory_status': map_inventory_status(order_status),
                    'shipping_status': map_shipping_status(order_status), 'payment_clear': payment_clear,
                    'remarks': remarks
                })
    
    order_groups = defaultdict(list)
    for item in inventory_with_orders:
        order_groups[(item['customer'], item['date'])].append(item)
    
    for item in inventory_only:
        sql = f"INSERT INTO inventory_new (purchase_date, product_name, tracking_number, location, cost_rmb, cost_rm, delivery_fee_rmb, quantity, inventory_status, shipping_status, cost_payment_clear, remarks) VALUES ('{item['date']}', '{clean_string(item['product'])}', '{clean_string(item['tracking'])}', '{item['location']}', {item['cost_rmb']}, {item['cost_rm']}, {item['delivery_fee']}, 1, '{item['inventory_status']}', '{item['shipping_status']}', {str(item['payment_clear']).lower()}, '{item['remarks']}');\n"
        sql_parts.append(sql)
    
    for (customer, order_date), items in order_groups.items():
        total_selling = sum(item['selling_price'] for item in items)
        total_cost = sum(item['cost_rm'] for item in items)
        total_profit = sum(item['profit'] for item in items)
        payment_clear = items[0]['payment_clear']
        
        statuses = [item['order_status'] for item in items]
        if 'Delivery In Progress' in statuses: combined_order_status = 'Delivery In Progress'
        elif 'Pending Dispatch' in statuses: combined_order_status = 'Pending Dispatch'
        elif 'Pending Delivery' in statuses: combined_order_status = 'Pending Delivery'
        elif 'Pending Installation' in statuses: combined_order_status = 'Pending Installation'
        else: combined_order_status = 'Completed'
        
        inv_insert_blocks, order_item_blocks, inv_var_list = [], [], []
        
        for item in items:
            inv_var = f"inv_id_{len(inv_insert_blocks) + 1}"
            inv_var_list.append(inv_var)
            inv_insert_blocks.append(f"    INSERT INTO inventory_new (purchase_date, product_name, tracking_number, location, cost_rmb, cost_rm, delivery_fee_rmb, quantity, inventory_status, shipping_status, cost_payment_clear, remarks) VALUES ('{item['date']}', '{clean_string(item['product'])}', '{clean_string(item['tracking'])}', '{item['location']}', {item['cost_rmb']}, {item['cost_rm']}, {item['delivery_fee']}, 0, '{item['inventory_status']}', '{item['shipping_status']}', {str(item['payment_clear']).lower()}, '{item['remarks']}') RETURNING id INTO {inv_var};\n")
            order_item_blocks.append(f"    INSERT INTO order_items (order_id, inventory_id, quantity, unit_cost_rm) VALUES (order_id_var, {inv_var}, 1, {item['selling_price']});\n")
        
        declare_vars = "    order_id_var BIGINT;\n" + "".join(f"    {v} BIGINT;\n" for v in inv_var_list)
        
        sql = f"""DO $$
DECLARE
{declare_vars}BEGIN
{''.join(inv_insert_blocks)}
    INSERT INTO orders (created_at, customer_number, inventory_id, total_cost_rm, selling_price_rm, deposit_received, balance_rm, profit_rm, order_status, payment_clear)
    VALUES ('{order_date}', '{clean_string(customer)}', {inv_var_list[0]}, {total_cost}, {total_selling}, 0.00, {total_selling}, {total_profit}, '{combined_order_status}', {str(payment_clear).lower()})
    RETURNING id INTO order_id_var;
{''.join(order_item_blocks)}
END $$;
"""
        sql_parts.append(sql)
    
    sql_parts.append("""
-- Re-enable custom triggers
ALTER TABLE inventory_new ENABLE TRIGGER USER;
ALTER TABLE orders ENABLE TRIGGER USER;
ALTER TABLE order_items ENABLE TRIGGER USER;
""")
    return ''.join(sql_parts)

if __name__ == '__main__':
    with open('scripts/seed-data-v2.sql', 'w') as f: f.write(generate_seeder())
    print("Generated scripts/seed-data-v2.sql")
