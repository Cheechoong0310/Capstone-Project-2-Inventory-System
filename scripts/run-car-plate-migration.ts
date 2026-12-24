import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('❌ Missing Supabase credentials in .env file');
  console.error('Required: VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

async function runMigration() {
  console.log('🚀 Running car_plate column migration...\n');

  try {
    // Read the SQL file
    const sqlPath = path.join(process.cwd(), 'supabase', 'add-car-plate-column.sql');
    const sql = fs.readFileSync(sqlPath, 'utf-8');

    console.log('📄 SQL to execute:');
    console.log(sql);
    console.log('\n⏳ Executing migration...\n');

    // Execute the SQL
    const { data, error } = await supabase.rpc('exec_sql', { sql_query: sql });

    if (error) {
      // If exec_sql doesn't exist, try direct execution
      console.log('⚠️  exec_sql function not found, trying direct execution...\n');
      
      // Split SQL into individual statements
      const statements = sql
        .split(';')
        .map(s => s.trim())
        .filter(s => s.length > 0 && !s.startsWith('--'));

      for (const statement of statements) {
        console.log(`Executing: ${statement.substring(0, 50)}...`);
        const { error: stmtError } = await supabase.rpc('exec', { query: statement });
        
        if (stmtError) {
          console.error(`❌ Error executing statement: ${stmtError.message}`);
          throw stmtError;
        }
      }
    }

    console.log('✅ Migration completed successfully!\n');
    console.log('📋 Summary:');
    console.log('  - Added car_plate column to orders table');
    console.log('  - Created index idx_orders_car_plate');
    console.log('\n🎉 You can now use the car plate feature in the Orders page!');

  } catch (err: any) {
    console.error('\n❌ Migration failed:', err.message);
    console.error('\n💡 Alternative: Run the SQL manually in Supabase SQL Editor');
    console.error('   1. Go to: https://supabase.com/dashboard/project/jlgsttockoapawwrvhmi/sql');
    console.error('   2. Copy the SQL from: supabase/add-car-plate-column.sql');
    console.error('   3. Paste and run it in the SQL Editor');
    process.exit(1);
  }
}

runMigration();
