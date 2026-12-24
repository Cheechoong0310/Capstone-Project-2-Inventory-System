-- =====================================================
-- DISABLE AUTO STATUS UPDATE TRIGGERS
-- =====================================================
-- This script disables any triggers that automatically
-- update inventory_status to "Ready Stock" or other values
-- 
-- IMPORTANT: Only run this if you find unwanted triggers
-- from check-database-triggers.sql
-- =====================================================

-- Example: If you find a trigger that auto-updates status, disable it like this:
-- ALTER TABLE inventory_new DISABLE TRIGGER trigger_name_here;

-- To re-enable a trigger later:
-- ALTER TABLE inventory_new ENABLE TRIGGER trigger_name_here;

-- To drop a trigger permanently:
-- DROP TRIGGER IF EXISTS trigger_name_here ON inventory_new;

-- =====================================================
-- COMMON TRIGGERS TO CHECK
-- =====================================================

-- Check if there's a trigger forcing Ready Stock on insert
-- (This is just a template - adjust based on what you find)

-- Example: Disable a hypothetical auto_set_ready_stock trigger
-- DROP TRIGGER IF EXISTS auto_set_ready_stock ON inventory_new;

-- Example: Disable a hypothetical update_inventory_status trigger
-- DROP TRIGGER IF EXISTS update_inventory_status ON inventory_new;

-- =====================================================
-- VERIFICATION
-- =====================================================

-- After running this, verify triggers are disabled:
SELECT 
    trigger_name,
    event_object_table,
    action_statement
FROM information_schema.triggers
WHERE event_object_table IN ('inventory_new', 'orders', 'order_items')
ORDER BY event_object_table, trigger_name;
