import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY);

async function main() {
     const { data: testData, error: testErr } = await supabase
       .from('inventory_new')
       .insert([{
         purchase_date: '2025-10-29',
         product_name: 'TEST F10 Digital Meter 3',
         tracking_number: 'TEST_TRACK',
         location: 'JB',
         cost_rmb: 1380.00,
         cost_rm: 882.90,
         delivery_fee_rmb: 91.50,
         quantity: 0,
         inventory_status: 'Pending Dispatch',
         shipping_status: 'Delivered',
         cost_payment_clear: true,
         remarks: ''
       }])
       .select();
       
     console.log("Insert result:", testData);
     
     if (testData && testData.length > 0) {
       const id = testData[0].id;
       const { data: updateData, error: updateErr } = await supabase
         .from('inventory_new')
         .update({ inventory_status: 'Sold Out' })
         .eq('id', id)
         .select();
       console.log("Update result:", updateData);
       if (updateErr) console.error("Update error:", updateErr);
       
       await supabase.from('inventory_new').delete().eq('id', id);
     }
}

main();
