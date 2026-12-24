#!/usr/bin/env python3
"""
Generate SQL seeder from steer-v2.csv
Handles inventory-only items and items with orders
"""

import csv
import re
from decimal import Decimal

def clean_currency(value):
    """Remove currency symbols and commas, return decimal"""
    if not value or value == '-':
        return Decimal('0.00')
    # Remove ¥, RM, commas, and quotes
    cleaned = re.sub(r'[¥RM,"\']', '', str(value))
    try:
        return Decimal(cleaned)
    except:
        return Decimal('0.00')

def clean_string(value):
    """Escape single quotes for SQL"""
    if not value or value == '-':
        return ''
    return str(value).replace("'", "''")

def map_order_status(status):
    """Map CSV order status to new order status"""
    status_lower = status.lower()
    if status_lower == 'closed':
        return 'Completed'
    elif status_lower == '待安装':
        return 'Pending Installation'
    elif status_lower == '运输中':
        return 'Pending Installation'  # Still in transit, but order exists
    elif status_lower == '待发货':
        return 'Pending Installation'  # Not yet shipped, but order exists
    elif status_lower == '待运输':
        return 'Pending Installation'  # Waiting for transport, but order exists
    return 'Pending Installation'

def map_inventory_status(order_status):
    """Map order status to inventory status
    Note: Inventory can only be: Pending Dispatch, Pending Delivery, Delivery In Progress, Ready Stock
    """
    status_lower = order_status.lower()
    if status_lower == 'closed':
        return 'Ready Stock'  # Completed order = item was in Ready Stock
    elif status_lower == '待安装':
        return 'Ready Stock'  # Pending Installation = item is Ready Stock
    elif status_lower == '运输中':
        return 'Delivery In Progress'  # In transit
    elif status_lower == '待发货':
        return 'Pending Dispatch'  # Waiting to be shipped
    elif status_lower == '待运输':
        return 'Pending Delivery'  # Waiting for transport
    elif status_lower == 'ready stock':
        return 'Ready Stock'
    return 'Pending Dispatch'

def map_shipping_status(order_status):
    """Map order status to shipping status"""
    status_lower = order_status.lower()
    if status_lower in ['closed', '待安装', 'ready stock']:
        return 'Delivered'
    elif status_lower == '运输中':
        return '运输中'
    elif status_lower == '待发货':
        return 'Pending'
    elif status_lower == '待运输':
        return 'Pending'
    return 'Pending'

def generate_seeder():
    """Generate complete seeder SQL"""
    
    sql_parts = []
    sql_parts.append("""-- =====================================================
-- SEEDER SQL FOR NEW DATABASE STRUCTURE
-- Generated from steer-v2.csv
-- =====================================================

-- Disable triggers temporarily
ALTER TABLE orders DISABLE TRIGGER trigger_decrease_inventory;
ALTER TABLE orders DISABLE TRIGGER trigger_restore_inventory;

""")
    
    inventory_only = []
    inventory_with_orders = []
    
    with open('steer-v2.csv', 'r', encoding='utf-8') as f:
        # Skip first 2 rows (balance and exchange rate)
        next(f)
        next(f)
        reader = csv.DictReader(f)
        
        for row in reader:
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
            
            # Skip header rows and empty rows
            if not product or product == 'Product Name':
                continue
            
            # Calculate cost_rm if not provided (RMB * 0.6)
            if cost_rm == 0 and cost_rmb > 0:
                cost_rm = (cost_rmb + delivery_fee) * Decimal('0.6')
            
            # Determine if inventory only or with order
            has_order = bool(date and customer and customer != '-')
            
            # Use date or default date
            purchase_date = date if date else '01/01/2026'
            
            inventory_status = map_inventory_status(order_status)
            shipping_status = map_shipping_status(order_status)
            
            if has_order:
                # Inventory with order
                inventory_with_orders.append({
                    'date': purchase_date,
                    'customer': customer,
                    'product': product,
                    'tracking': tracking or '-',
                    'location': location,
                    'cost_rmb': cost_rmb,
                    'cost_rm': cost_rm,
                    'delivery_fee': delivery_fee,
                    'inventory_status': inventory_status,
                    'shipping_status': shipping_status,
                    'payment_clear': payment_clear,
                    'remarks': remarks,
                    'selling_price': selling_price,
                    'profit': profit,
                    'order_status': map_order_status(order_status)
                })
            else:
                # Inventory only
                inventory_only.append({
                    'date': purchase_date,
                    'product': product,
                    'tracking': tracking or '-',
                    'location': location,
                    'cost_rmb': cost_rmb,
                    'cost_rm': cost_rm,
                    'delivery_fee': delivery_fee,
                    'inventory_status': inventory_status,
                    'shipping_status': shipping_status,
                    'payment_clear': payment_clear,
                    'remarks': remarks
                })
    
    # Generate inventory-only inserts
    sql_parts.append("-- =====================================================\n")
    sql_parts.append("-- INVENTORY ONLY ITEMS (No customer)\n")
    sql_parts.append("-- =====================================================\n\n")
    
    for item in inventory_only:
        sql = f"""INSERT INTO inventory_new (purchase_date, product_name, tracking_number, location, cost_rmb, cost_rm, delivery_fee_rmb, quantity, inventory_status, shipping_status, cost_payment_clear, remarks)
VALUES ('{item['date']}', '{clean_string(item['product'])}', '{clean_string(item['tracking'])}', '{item['location']}', {item['cost_rmb']}, {item['cost_rm']}, {item['delivery_fee']}, 1, '{item['inventory_status']}', '{item['shipping_status']}', {item['payment_clear']}, '{item['remarks']}');

"""
        sql_parts.append(sql)
    
    # Generate inventory + orders
    sql_parts.append("\n-- =====================================================\n")
    sql_parts.append("-- INVENTORY + ORDERS (Items with customers)\n")
    sql_parts.append("-- =====================================================\n\n")
    
    for item in inventory_with_orders:
        balance = item['selling_price'] - Decimal('0.00')  # No deposit in CSV
        total_cost = item['cost_rm']
        
        sql = f"""DO $$
DECLARE
    inv_id BIGINT;
BEGIN
    INSERT INTO inventory_new (purchase_date, product_name, tracking_number, location, cost_rmb, cost_rm, delivery_fee_rmb, quantity, inventory_status, shipping_status, cost_payment_clear, remarks)
    VALUES ('{item['date']}', '{clean_string(item['product'])}', '{clean_string(item['tracking'])}', '{item['location']}', {item['cost_rmb']}, {item['cost_rm']}, {item['delivery_fee']}, 0, '{item['inventory_status']}', '{item['shipping_status']}', {item['payment_clear']}, '{item['remarks']}')
    RETURNING id INTO inv_id;
    
    INSERT INTO orders (order_date, customer_number, inventory_id, total_cost_rm, selling_price_rm, deposit_received, balance_rm, profit_rm, order_status, payment_clear)
    VALUES ('{item['date']}', '{clean_string(item['customer'])}', inv_id, {total_cost}, {item['selling_price']}, 0.00, {balance}, {item['profit']}, '{item['order_status']}', {item['payment_clear']});
END $$;

"""
        sql_parts.append(sql)
    
    # Re-enable triggers and verification
    sql_parts.append("""
-- Re-enable triggers
ALTER TABLE orders ENABLE TRIGGER trigger_decrease_inventory;
ALTER TABLE orders ENABLE TRIGGER trigger_restore_inventory;

-- Verify total unpaid cost (should be ¥40,216.79)
SELECT 
    SUM(cost_rmb + delivery_fee_rmb) as total_unpaid_rmb,
    SUM(cost_rm) as total_unpaid_rm,
    COUNT(*) as unpaid_count
FROM inventory_new
WHERE cost_payment_clear = FALSE;

-- Verify data counts
SELECT 
    (SELECT COUNT(*) FROM inventory_new) as total_inventory,
    (SELECT COUNT(*) FROM orders) as total_orders,
    (SELECT COUNT(*) FROM inventory_new WHERE cost_payment_clear = FALSE) as unpaid_inventory;
""")
    
    return ''.join(sql_parts)

if __name__ == '__main__':
    sql = generate_seeder()
    with open('seed-data-complete.sql', 'w', encoding='utf-8') as f:
        f.write(sql)
    print("Generated seed-data-complete.sql")
    print(f"Total SQL length: {len(sql)} characters")
