import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('Credentials not found in .env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function main() {
  const { data, error } = await supabase
    .from('inventory_new')
    .select('inventory_status');

  if (error) {
    console.error('Error fetching inventory:', error);
    return;
  }

  const counts = data.reduce((acc, row) => {
    acc[row.inventory_status] = (acc[row.inventory_status] || 0) + 1;
    return acc;
  }, {});

  console.log('--- Current DB inventory_status counts ---');
  for (const [status, count] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(`${status.padEnd(25)}: ${count}`);
  }
}

main();
