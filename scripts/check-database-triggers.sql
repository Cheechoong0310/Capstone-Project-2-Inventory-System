-- =====================================================
-- CHECK DATABASE FOR TRIGGERS AND FUNCTIONS
-- Run this in Supabase SQL Editor to see all triggers
-- =====================================================

-- 1. Check all triggers on inventory_new table
SELECT 
    trigger_name,
    event_manipulation,
    event_object_table,
    action_statement,
    action_timing,
    action_orientation
FROM information_schema.triggers
WHERE event_object_table = 'inventory_new'
ORDER BY trigger_name;

-- 2. Check all functions that might update inventory_status
SELECT 
    routine_name,
    routine_type,
    routine_definition
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND (
    routine_definition ILIKE '%inventory_status%' 
    OR routine_definition ILIKE '%Ready Stock%'
    OR routine_name ILIKE '%inventory%'
  )
ORDER BY routine_name;

-- 3. Check all triggers on orders table
SELECT 
    trigger_name,
    event_manipulation,
    event_object_table,
    action_statement,
    action_timing,
    action_orientation
FROM information_schema.triggers
WHERE event_object_table = 'orders'
ORDER BY trigger_name;

-- 4. Check all triggers on order_items table
SELECT 
    trigger_name,
    event_manipulation,
    event_object_table,
    action_statement,
    action_timing,
    action_orientation
FROM information_schema.triggers
WHERE event_object_table = 'order_items'
ORDER BY trigger_name;

-- 5. List all custom functions (excluding system functions)
SELECT 
    routine_name,
    routine_type,
    data_type as return_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_type = 'FUNCTION'
ORDER BY routine_name;
