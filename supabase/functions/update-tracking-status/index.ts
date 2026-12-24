import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface TrackingEvent {
  date: string;
  time: string;
  status: string;
}

async function getTrackingInfo(trackingNumber: string): Promise<{ events: TrackingEvent[], latestStatus: string | null }> {
  console.log(`Fetching tracking for: ${trackingNumber}`);
  
  const formData = new FormData();
  formData.append("keyword", "1"); // Always use domestic (keyword=1)
  formData.append("prid", trackingNumber);
  formData.append("act", "searchs");
  formData.append("lan", "");

  const response = await fetch("https://www.cf-express.cn/mobile/search_post.php", {
    method: "POST",
    body: formData,
  });

  const html = await response.text();

  if (html.includes("查无此单号")) {
    console.log(`Tracking number not found: ${trackingNumber}`);
    return { events: [], latestStatus: null };
  }

  // Parse HTML to extract all tracking events
  const events: TrackingEvent[] = [];
  
  // Match all table rows with tracking information
  // Note: There's a <td class='colstatus'> column between col1 and col2
  const rowMatches = html.matchAll(/<tr[^>]*>[\s\S]*?<td class='col1'>[\s\S]*?<span class='result-date'>([^<]+)<\/span>[\s\S]*?<span class='result-time'>([^<]+)<\/span>[\s\S]*?<\/td>[\s\S]*?<td class='colstatus'>[\s\S]*?<\/td>[\s\S]*?<td class='col2'>([^<]+)<\/td>[\s\S]*?<\/tr>/g);
  
  for (const match of rowMatches) {
    const date = match[1].trim();
    const time = match[2].trim();
    const status = match[3].trim();
    
    if (date && time && status) {
      events.push({ date, time, status });
    }
  }

  const latestStatus = events.length > 0 ? events[events.length - 1].status : null;
  
  console.log(`Found ${events.length} tracking events for ${trackingNumber}`);
  if (latestStatus) {
    console.log(`Latest status: ${latestStatus}`);
  }
  
  return { events, latestStatus };
}

/**
 * Determine the appropriate order status based on all items in the order
 * 
 * Status Priority (from earliest to latest in delivery flow):
 * 1. Pending Dispatch - At least one item is still pending dispatch
 * 2. Pending Delivery - All items dispatched, at least one pending delivery
 * 3. Delivery In Progress - All items in delivery or beyond, at least one in progress
 * 4. Pending Installation - All items delivered and ready for installation
 * 5. Completed/Cancelled - Manual status, not auto-updated
 */
function determineOrderStatus(itemStatuses: string[]): string | null {
  if (itemStatuses.length === 0) return null;
  
  // Count items in each status
  const hasPendingDispatch = itemStatuses.some(s => s === "Pending Dispatch");
  const hasPendingDelivery = itemStatuses.some(s => s === "Pending Delivery");
  const hasDeliveryInProgress = itemStatuses.some(s => s === "Delivery In Progress");
  const allPendingInstallation = itemStatuses.every(s => s === "Pending Installation");
  
  // Status determination logic (earliest status takes precedence)
  if (hasPendingDispatch) {
    return "Pending Dispatch";
  } else if (hasPendingDelivery) {
    return "Pending Delivery";
  } else if (hasDeliveryInProgress) {
    return "Delivery In Progress";
  } else if (allPendingInstallation) {
    return "Pending Installation";
  }
  
  // If items are in final states (Ready Stock, Sold Out), don't change order status
  return null;
}

/**
 * Update order status based on all items in the order
 * Automatically syncs order status with the collective status of all its items
 */
async function updateOrderStatusIfNeeded(inventoryId: number, supabaseClient: any): Promise<void> {
  try {
    console.log(`\n  → Checking if order status needs update for inventory ${inventoryId}...`);
    
    // Find all orders that contain this inventory item
    const { data: orderItems, error: orderItemsError } = await supabaseClient
      .from("order_items")
      .select("order_id")
      .eq("inventory_id", inventoryId);
    
    if (orderItemsError) {
      console.error(`  ✗ Error fetching order_items:`, orderItemsError);
      return;
    }
    
    if (!orderItems || orderItems.length === 0) {
      console.log(`  → No orders found for inventory ${inventoryId}`);
      return;
    }
    
    // Check each order
    for (const orderItem of orderItems) {
      const orderId = orderItem.order_id;
      console.log(`  → Checking order ${orderId}...`);
      
      // Get all items in this order
      const { data: allOrderItems, error: allItemsError } = await supabaseClient
        .from("order_items")
        .select(`
          inventory_id,
          inventory_new!inner(id, inventory_status)
        `)
        .eq("order_id", orderId);
      
      if (allItemsError) {
        console.error(`  ✗ Error fetching all order items for order ${orderId}:`, allItemsError);
        continue;
      }
      
      if (!allOrderItems || allOrderItems.length === 0) {
        console.log(`  → No items found in order ${orderId}`);
        continue;
      }
      
      // Get current order status
      const { data: order, error: orderError } = await supabaseClient
        .from("orders")
        .select("order_status")
        .eq("id", orderId)
        .single();
      
      if (orderError) {
        console.error(`  ✗ Error fetching order ${orderId}:`, orderError);
        continue;
      }
      
      // Don't auto-update if order is already Completed or Cancelled
      if (order.order_status === "Completed" || order.order_status === "Cancelled") {
        console.log(`  → Order ${orderId} is ${order.order_status}, skipping auto-update`);
        continue;
      }
      
      // Collect all item statuses
      const itemStatuses = allOrderItems.map((item: any) => item.inventory_new?.inventory_status);
      console.log(`  → Order ${orderId} has ${allOrderItems.length} items with statuses:`, itemStatuses);
      
      // Determine what the order status should be
      const newOrderStatus = determineOrderStatus(itemStatuses);
      
      if (!newOrderStatus) {
        console.log(`  → Cannot determine order status (items may be in final states)`);
        continue;
      }
      
      if (order.order_status !== newOrderStatus) {
        console.log(`  → Updating order ${orderId} status: "${order.order_status}" → "${newOrderStatus}"`);
        
        const { error: updateError } = await supabaseClient
          .from("orders")
          .update({ order_status: newOrderStatus })
          .eq("id", orderId);
        
        if (updateError) {
          console.error(`  ✗ Error updating order ${orderId} status:`, updateError);
        } else {
          console.log(`  ✓ Successfully updated order ${orderId} status to "${newOrderStatus}"`);
        }
      } else {
        console.log(`  → Order ${orderId} already has correct status "${newOrderStatus}"`);
      }
    }
  } catch (err) {
    console.error(`  ✗ Error in updateOrderStatusIfNeeded:`, err);
  }
}

/**
 * Map CF-Express tracking status to inventory status based on specific business rules
 * 
 * Business Logic:
 * 1. Default status when adding item: Pending Dispatch
 * 2. When "包裹入库Package in storage" detected: Pending Dispatch → Pending Delivery
 * 3. When "包裹付款Package payment" detected: Pending Delivery → Delivery In Progress
 * 4. When "POD_FILE(派送其他状态)" or "Delivery successfully(已签收)" detected:
 *    - Check if item is in any order (order_items table)
 *    - If in order: → Pending Installation
 *    - If not in order: → Ready Stock
 * 5. When "Arrived at Hub/Transit station" detected: 
 *    - Check if item is in any order (order_items table)
 *    - If in order: Delivery In Progress → Pending Installation
 *    - If not in order: Delivery In Progress → Ready Stock
 * 
 * The edge function only updates items that are NOT already "Ready Stock", "Pending Installation", or "Sold Out"
 */
async function mapToInventoryStatus(
  cfExpressStatus: string, 
  currentStatus: string, 
  inventoryId: number,
  supabaseClient: any
): Promise<string> {
  const statusLower = cfExpressStatus.toLowerCase();
  
  // Rule 4: POD_FILE or Delivery successfully → Check if in order (DELIVERY COMPLETED)
  // This indicates package has been delivered successfully
  if (statusLower.includes("pod_file") ||
      statusLower.includes("派送其他状态") ||
      statusLower.includes("delivery successfully") ||
      statusLower.includes("已签收") ||
      statusLower.includes("delivered")) {
    
    // Check if this inventory item is in any order
    const { data: orderItems, error } = await supabaseClient
      .from("order_items")
      .select("id, order_id")
      .eq("inventory_id", inventoryId)
      .limit(1);
      
    if (error) {
      console.error(`Error checking order_items for inventory ${inventoryId}:`, error);
      // If error, default to Ready Stock
      return "Ready Stock";
    }
    
    if (orderItems && orderItems.length > 0) {
      console.log(`  → Item delivered and in order ${orderItems[0].order_id}, setting to Pending Installation`);
      return "Pending Installation";
    } else {
      console.log(`  → Item delivered but not in any order, setting to Ready Stock`);
      return "Ready Stock";
    }
  }
  
  // Rule 5: Arrived at Hub/Transit station → Check if in order
  // This indicates package has arrived at local hub
  if (statusLower.includes("arrived at hub") ||
      statusLower.includes("transit station") ||
      statusLower.includes("交货其他状态")) {
    
    // Check if this inventory item is in any order
    const { data: orderItems, error } = await supabaseClient
      .from("order_items")
      .select("id, order_id")
      .eq("inventory_id", inventoryId)
      .limit(1);
      
    if (error) {
      console.error(`Error checking order_items for inventory ${inventoryId}:`, error);
      // If error, default to Ready Stock
      return "Ready Stock";
    }
    
    if (orderItems && orderItems.length > 0) {
      console.log(`  → Item is in order ${orderItems[0].order_id}, setting to Pending Installation`);
      return "Pending Installation";
    } else {
      console.log(`  → Item is not in any order, setting to Ready Stock`);
      return "Ready Stock";
    }
  }
  
  // Rule 3: Package payment → Delivery In Progress
  // Payment made means package is being processed for delivery
  if (statusLower.includes("包裹付款") ||
      statusLower.includes("package payment")) {
    return "Delivery In Progress";
  }
  
  // Rule 2: Package in storage → Pending Delivery
  // Package received at warehouse means it's ready to be shipped
  if (statusLower.includes("包裹入库") ||
      statusLower.includes("package in storage")) {
    return "Pending Delivery";
  }
  
  // If none of the trigger statuses are found, keep current status
  return currentStatus;
}

serve(async (req) => {
  console.log("=== Edge function invoked ===");
  console.log(`Method: ${req.method}`);
  console.log(`URL: ${req.url}`);

  if (req.method === "OPTIONS") {
    console.log("Handling CORS preflight");
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    console.log("Creating Supabase client...");
    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    console.log("Querying inventory for tracking numbers...");
    
    // Retrieve active tracking numbers that aren't in final states
    // Only process items that are in transit (Pending Dispatch, Pending Delivery, Delivery In Progress)
    // DO NOT update items that are already in order-managed states (Pending Installation, Sold Out, Ready Stock)
    const { data: items, error } = await supabaseClient
      .from("inventory_new")
      .select("id, tracking_number, shipping_status, inventory_status")
      .not("tracking_number", "is", null)
      .neq("tracking_number", "")
      .neq("tracking_number", "-")
      .in("inventory_status", ["Pending Dispatch", "Pending Delivery", "Delivery In Progress"]);

    if (error) {
      console.error("Database query error:", error);
      throw error;
    }

    console.log(`Found ${items?.length || 0} items to process`);

    const updates = [];
    let processedCount = 0;
    let errorCount = 0;

    for (const item of items || []) {
      try {
        processedCount++;
        console.log(`\n[${processedCount}/${items?.length}] Processing: ${item.tracking_number}`);
        
        const { events, latestStatus } = await getTrackingInfo(item.tracking_number);

        if (latestStatus && events.length > 0) {
          // Map the latest status to inventory status based on current status
          const newInventoryStatus = await mapToInventoryStatus(latestStatus, item.inventory_status, item.id, supabaseClient);
          
          // Prepare update object
          const updateData: any = {
            shipping_status: latestStatus, // Store the actual CF-Express status
          };
          
          let hasChanges = false;

          // Update shipping status if changed
          if (latestStatus !== item.shipping_status) {
            hasChanges = true;
            console.log(`Shipping status changed: "${item.shipping_status}" -> "${latestStatus}"`);
          }

          // Update inventory status if changed
          if (newInventoryStatus !== item.inventory_status) {
            updateData.inventory_status = newInventoryStatus;
            hasChanges = true;
            console.log(`Inventory status transition: "${item.inventory_status}" -> "${newInventoryStatus}"`);
          }

          if (hasChanges) {
            console.log(`Updating ${item.tracking_number}:`, updateData);
            
            const { error: updateError } = await supabaseClient
              .from("inventory_new")
              .update(updateData)
              .eq("id", item.id);

            if (updateError) {
              console.error(`Update error for ${item.tracking_number}:`, updateError);
              errorCount++;
            } else {
              updates.push({
                id: item.id,
                trackingNumber: item.tracking_number,
                oldShippingStatus: item.shipping_status,
                newShippingStatus: latestStatus,
                oldInventoryStatus: item.inventory_status,
                newInventoryStatus: newInventoryStatus,
                totalEvents: events.length,
                statusTransition: `${item.inventory_status} → ${newInventoryStatus}`,
              });
              console.log(`✓ Successfully updated ${item.tracking_number}`);
              
              // If inventory status changed, check and update order status
              if (newInventoryStatus !== item.inventory_status) {
                await updateOrderStatusIfNeeded(item.id, supabaseClient);
              }
            }
          } else {
            console.log(`No change needed for ${item.tracking_number}`);
          }
        } else {
          console.log(`No status retrieved for ${item.tracking_number}`);
        }

        // Small delay to prevent rate-limiting
        await new Promise((resolve) => setTimeout(resolve, 1500));
      } catch (err) {
        errorCount++;
        console.error(`Error processing ${item.tracking_number}:`, err);
      }
    }

    const result = {
      success: true,
      timestamp: new Date().toISOString(),
      summary: {
        totalItems: items?.length || 0,
        processed: processedCount,
        updated: updates.length,
        errors: errorCount,
      },
      updates,
    };

    console.log("\n=== Summary ===");
    console.log(JSON.stringify(result.summary, null, 2));
    console.log("===============\n");

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });
  } catch (error) {
    console.error("Fatal error:", error);
    return new Response(
      JSON.stringify({ 
        success: false, 
        error: error.message,
        timestamp: new Date().toISOString(),
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 500,
      }
    );
  }
});
