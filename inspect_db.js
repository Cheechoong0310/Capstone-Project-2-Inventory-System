import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY);

async function main() {
  const { data, error } = await supabase.rpc('get_schema_info'); // if this doesn't exist, we fallback
  if (error) {
     console.log("no rpc, let's just do a dummy insert with returning * to see what happens");
     
     // What happens if we insert an item with "Sold Out"?
     const { data: testData, error: testErr } = await supabase
       .from('inventory_new')
       .insert([{
         purchase_date: '2025-10-29',
         product_name: 'TEST F10 Digital Meter',
         tracking_number: 'TEST_TRACK',
         location: 'JB',
         cost_rmb: 1380.00,
         cost_rm: 882.90,
         delivery_fee_rmb: 91.50,
         quantity: 1,
         inventory_status: 'Sold Out',
         shipping_status: 'Delivered',
         cost_payment_clear: true,
         remarks: ''
       }])
       .select();
       
     console.log("Insert result:", testData);
     if (testErr) console.error("Insert error:", testErr);
     
     if (testData && testData.length > 0) {
       await supabase.from('inventory_new').delete().eq('id', testData[0].id);
     }
  }
}

main();
