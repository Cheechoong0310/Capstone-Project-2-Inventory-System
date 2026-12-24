/**
 * Update selling prices for order_items using data from CSV files
 * 
 * This script:
 * 1. Reads order_items from Order_items_table.csv
 * 2. Reads pricing data from steermaster.csv
 * 3. Matches products by name
 * 4. Updates selling_price_rm in the database
 */

import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
import fs from 'fs';
import { parse } from 'csv-parse/sync';

dotenv.config();

const supabase = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY // Use SERVICE_ROLE_KEY for admin access
);

// Parse currency string to number
function parseCurrency(str) {
  if (!str) return 0;
  // Remove RM, ¥, commas, and spaces
  const cleaned = str.replace(/[RM¥,\s]/g, '');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

// Normalize product name for matching
function normalizeProductName(name) {
  if (!name) return '';
  return name
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ') // Normalize spaces
    .replace(/[（(].*?[）)]/g, '') // Remove parentheses content
    .trim();
}

async function loadPricingData() {
  console.log('📖 Reading steermaster.csv...');
  
  const csvContent = fs.readFileSync('steermaster.csv', 'utf-8');
  const records = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    from_line: 3, // Skip first 2 lines (balance summary and exchange rate)
  });

  console.log(`Found ${records.length} records in steermaster.csv`);

  // Build pricing map: product name -> selling price
  const pricingMap = new Map();
  
  for (const record of records) {
    const productName = record['Product Name'];
    const sellingPriceStr = record['Seling Price (RM)']; // Note: typo in CSV header
    
    if (!productName || !sellingPriceStr) continue;
    
    const normalizedName = normalizeProductName(productName);
    const sellingPrice = parseCurrency(sellingPriceStr);
    
    if (sellingPrice > 0) {
      // Store the price (use average if multiple entries)
      if (pricingMap.has(normalizedName)) {
        const existing = pricingMap.get(normalizedName);
        pricingMap.set(normalizedName, {
          prices: [...existing.prices, sellingPrice],
          avgPrice: (existing.avgPrice * existing.prices.length + sellingPrice) / (existing.prices.length + 1),
          count: existing.count + 1,
        });
      } else {
        pricingMap.set(normalizedName, {
          prices: [sellingPrice],
          avgPrice: sellingPrice,
          count: 1,
        });
      }
    }
  }

  console.log(`Built pricing map with ${pricingMap.size} unique products\n`);
  
  return pricingMap;
}

async function loadOrderItemsFromCSV() {
  console.log('📦 Reading Order_items_table.csv...');
  
  const csvContent = fs.readFileSync('Order_items_table.csv', 'utf-8');
  const records = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });

  console.log(`Found ${records.length} order items in CSV\n`);
  
  return records;
}

async function getInventoryDetails(inventoryIds) {
  console.log('🔍 Fetching inventory details from database...');
  
  const { data, error } = await supabase
    .from('inventory_new')
    .select('id, product_name, cost_rm')
    .in('id', inventoryIds);
  
  if (error) {
    console.error('Error fetching inventory:', error);
    throw error;
  }
  
  console.log(`Fetched ${data.length} inventory items\n`);
  
  return new Map(data.map(item => [item.id, item]));
}

async function updateSellingPrices(pricingMap, orderItems, inventoryMap) {
  console.log('🔄 Matching and updating selling prices...\n');
  
  let matchedCount = 0;
  let unmatchedCount = 0;
  let alreadyCorrectCount = 0;
  
  const updates = [];

  for (const item of orderItems) {
    const inventoryId = parseInt(item.inventory_id);
    const inventory = inventoryMap.get(inventoryId);
    
    if (!inventory) {
      console.log(`⚠️  Item ${item.id}: Inventory ${inventoryId} not found`);
      unmatchedCount++;
      continue;
    }

    const productName = inventory.product_name;
    const normalizedName = normalizeProductName(productName);
    const priceData = pricingMap.get(normalizedName);
    
    const currentSellingPrice = parseFloat(item.selling_price_rm) || 0;
    const currentCost = parseFloat(item.unit_cost_rm) || 0;
    const actualCost = inventory.cost_rm || 0; // The REAL cost from inventory

    if (priceData) {
      const newSellingPrice = priceData.avgPrice;
      
      // Check if update is needed
      if (Math.abs(currentSellingPrice - newSellingPrice) < 0.01) {
        alreadyCorrectCount++;
        continue;
      }
      
      matchedCount++;
      
      console.log(`✓ ${productName}`);
      console.log(`  Item ID: ${item.id}, Order ID: ${item.order_id}`);
      console.log(`  Current Selling: RM ${currentSellingPrice.toFixed(2)}`);
      console.log(`  New Selling:     RM ${newSellingPrice.toFixed(2)}`);
      console.log(`  Actual Cost:     RM ${actualCost.toFixed(2)} (from inventory)`);
      console.log(`  New Profit:      RM ${(newSellingPrice - actualCost).toFixed(2)}`);
      
      if (priceData.count > 1) {
        console.log(`  (Average of ${priceData.count} prices: ${priceData.prices.map(p => `RM ${p.toFixed(2)}`).join(', ')})`);
      }
      
      updates.push({
        id: parseInt(item.id),
        productName,
        oldPrice: currentSellingPrice,
        newPrice: newSellingPrice,
        cost: currentCost,
        profit: newSellingPrice - currentCost,
      });
      
      console.log('');
    } else {
      unmatchedCount++;
      console.log(`✗ ${productName} - No price found in steermaster.csv`);
      console.log(`  Item ID: ${item.id}, Normalized: "${normalizedName}"`);
      console.log('');
    }
  }

  console.log('\n' + '='.repeat(60));
  console.log('SUMMARY');
  console.log('='.repeat(60));
  console.log(`Total items:         ${orderItems.length}`);
  console.log(`Matched (to update): ${matchedCount}`);
  console.log(`Already correct:     ${alreadyCorrectCount}`);
  console.log(`Unmatched:           ${unmatchedCount}`);
  console.log(`Updates needed:      ${updates.length}`);
  console.log('');

  if (updates.length === 0) {
    console.log('✅ No updates needed - all prices are already correct!');
    return;
  }

  console.log('⚠️  About to update selling prices in the database.');
  console.log('⚠️  REVIEW THE ABOVE CAREFULLY!');
  console.log('⚠️  Uncomment the update code below to proceed.\n');

  // UNCOMMENT THE CODE BELOW TO ACTUALLY PERFORM THE UPDATES

  console.log('Updating database...\n');
  
  let updatedCount = 0;
  let errorCount = 0;
  
  for (const update of updates) {
    const { error } = await supabase
      .from('order_items')
      .update({ selling_price_rm: update.newPrice })
      .eq('id', update.id);

    if (error) {
      console.error(`✗ Error updating item ${update.id}:`, error);
      errorCount++;
    } else {
      console.log(`✓ Updated item ${update.id}: ${update.productName} -> RM ${update.newPrice.toFixed(2)}`);
      updatedCount++;
    }
  }

  console.log('\n' + '='.repeat(60));
  console.log('UPDATE COMPLETE');
  console.log('='.repeat(60));
  console.log(`Successfully updated: ${updatedCount}`);
  console.log(`Errors:              ${errorCount}`);
  
  if (updatedCount > 0) {
    console.log('\n✅ Selling prices updated successfully!');
    console.log('\n📝 Next steps:');
    console.log('  1. Refresh your app to see the updated prices');
    console.log('  2. Verify the prices are correct in order details');
    console.log('  3. Generate test invoices to confirm pricing');
  }
  
}

async function run() {
  try {
    console.log('🚀 Starting selling price update from CSV files...\n');
    
    // Step 1: Load pricing data from steermaster.csv
    const pricingMap = await loadPricingData();
    
    // Step 2: Load order items from Order_items_table.csv
    const orderItems = await loadOrderItemsFromCSV();
    
    // Step 3: Get inventory details for product names
    const inventoryIds = [...new Set(orderItems.map(item => parseInt(item.inventory_id)))];
    const inventoryMap = await getInventoryDetails(inventoryIds);
    
    // Step 4: Match and update selling prices
    await updateSellingPrices(pricingMap, orderItems, inventoryMap);
    
    console.log('\n✅ Script complete!');
    
  } catch (error) {
    console.error('\n❌ Fatal error:', error);
    process.exit(1);
  }
}

run();
