/**
 * Migration Script: Import Mock Data to Supabase
 * 
 * This script helps you migrate your existing mock data to Supabase.
 * 
 * Usage:
 * 1. Ensure your .env file has Supabase credentials
 * 2. Run: npx tsx scripts/migrate-to-supabase.ts
 */

import { createClient } from '@supabase/supabase-js';
import { mockInventory, mockAppointments } from '../src/lib/mock-data';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('❌ Error: Supabase credentials not found in .env file');
  console.log('\nPlease add the following to your .env file:');
  console.log('VITE_SUPABASE_URL=your_supabase_url');
  console.log('VITE_SUPABASE_ANON_KEY=your_supabase_anon_key');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

// Convert camelCase to snake_case
function toSnakeCase(obj: any): any {
  if (Array.isArray(obj)) {
    return obj.map(toSnakeCase);
  }
  if (obj !== null && typeof obj === 'object') {
    return Object.keys(obj).reduce((acc, key) => {
      const snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
      acc[snakeKey] = toSnakeCase(obj[key]);
      return acc;
    }, {} as any);
  }
  return obj;
}

async function migrateInventory() {
  console.log('\n📦 Migrating Inventory Data...');
  console.log(`Found ${mockInventory.length} items to migrate`);

  // Convert to snake_case and remove id (let Supabase generate)
  const inventoryData = mockInventory.map(item => {
    const { id, ...rest } = toSnakeCase(item);
    return rest;
  });

  const { data, error } = await supabase
    .from('inventory')
    .insert(inventoryData)
    .select();

  if (error) {
    console.error('❌ Error migrating inventory:', error.message);
    return false;
  }

  console.log(`✅ Successfully migrated ${data?.length || 0} inventory items`);
  return true;
}

async function migrateAppointments() {
  console.log('\n📅 Migrating Appointments Data...');
  console.log(`Found ${mockAppointments.length} appointments to migrate`);

  // Convert to snake_case and remove id
  const appointmentsData = mockAppointments.map(appt => {
    const { id, ...rest } = toSnakeCase(appt);
    return rest;
  });

  const { data, error } = await supabase
    .from('appointments')
    .insert(appointmentsData)
    .select();

  if (error) {
    console.error('❌ Error migrating appointments:', error.message);
    return false;
  }

  console.log(`✅ Successfully migrated ${data?.length || 0} appointments`);
  return true;
}

async function checkExistingData() {
  console.log('\n🔍 Checking for existing data...');

  const { count: inventoryCount } = await supabase
    .from('inventory')
    .select('*', { count: 'exact', head: true });

  const { count: appointmentsCount } = await supabase
    .from('appointments')
    .select('*', { count: 'exact', head: true });

  console.log(`Current inventory items: ${inventoryCount || 0}`);
  console.log(`Current appointments: ${appointmentsCount || 0}`);

  if ((inventoryCount || 0) > 0 || (appointmentsCount || 0) > 0) {
    console.log('\n⚠️  Warning: Tables already contain data!');
    console.log('This script will ADD to existing data, not replace it.');
    console.log('To start fresh, delete existing data in Supabase dashboard first.');
    
    // In a real script, you might want to prompt for confirmation here
    return true;
  }

  return true;
}

async function main() {
  console.log('🚀 Supabase Migration Script');
  console.log('================================');

  try {
    // Check connection
    const { data, error } = await supabase.from('inventory').select('count').limit(1);
    if (error) {
      console.error('❌ Failed to connect to Supabase:', error.message);
      console.log('\nPlease verify:');
      console.log('1. Your Supabase credentials are correct');
      console.log('2. The tables have been created (run supabase-schema.sql)');
      console.log('3. Your internet connection is working');
      process.exit(1);
    }
    console.log('✅ Connected to Supabase successfully');

    // Check existing data
    await checkExistingData();

    // Migrate data
    const inventorySuccess = await migrateInventory();
    const appointmentsSuccess = await migrateAppointments();

    // Summary
    console.log('\n================================');
    console.log('📊 Migration Summary:');
    console.log(`Inventory: ${inventorySuccess ? '✅ Success' : '❌ Failed'}`);
    console.log(`Appointments: ${appointmentsSuccess ? '✅ Success' : '❌ Failed'}`);

    if (inventorySuccess && appointmentsSuccess) {
      console.log('\n🎉 Migration completed successfully!');
      console.log('\nNext steps:');
      console.log('1. Check your Supabase dashboard to verify the data');
      console.log('2. Test your application with the migrated data');
      console.log('3. Consider removing mock data from your app (optional)');
    } else {
      console.log('\n⚠️  Migration completed with errors');
      console.log('Check the error messages above for details');
    }

  } catch (error) {
    console.error('\n❌ Unexpected error:', error);
    process.exit(1);
  }
}

// Run the migration
main();
