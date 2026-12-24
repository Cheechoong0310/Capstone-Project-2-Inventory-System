import { InventoryItem, Order, OrderWithInventory, FavoriteProduct } from '../types';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { StaffProfile, StaffRole } from '../contexts/AuthContext';

export interface StaffAccountEvent {
  id: number | string;
  staff_id: string;
  actor_id: string | null;
  event: string;
  detail: Record<string, unknown> | null;
  created_at: string;
}

// Simulate network delay for mock data
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Helper to convert snake_case to camelCase
const toCamelCase = (obj: any): any => {
  if (Array.isArray(obj)) {
    return obj.map(toCamelCase);
  }
  if (obj !== null && typeof obj === 'object') {
    return Object.keys(obj).reduce((acc, key) => {
      const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
      acc[camelKey] = toCamelCase(obj[key]);
      return acc;
    }, {} as any);
  }
  return obj;
};

// Helper to convert camelCase to snake_case
const toSnakeCase = (obj: any): any => {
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
};

export const api = {
  // ============================================
  // INVENTORY API (Stock Management)
  // ============================================
  inventory: {
    getAll: async (): Promise<InventoryItem[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('inventory_new')
            .select('*')
            .order('created_at', { ascending: false });
          
          if (error) throw error;
          return toCamelCase(data || []);
        } catch (error) {
          console.error('Error fetching inventory from Supabase:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    getReadyStock: async (): Promise<InventoryItem[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('inventory_new')
            .select('*')
            .eq('inventory_status', 'Ready Stock')
            .gt('quantity', 0)
            .order('created_at', { ascending: false });
          
          if (error) throw error;
          return toCamelCase(data || []);
        } catch (error) {
          console.error('Error fetching ready stock:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    // Get all available items (including items in transit) for order creation
    // Excludes only Sold Out items
    getAvailableForOrder: async (): Promise<InventoryItem[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('inventory_new')
            .select('*')
            .neq('inventory_status', 'Sold Out')
            .gt('quantity', 0)
            .order('inventory_status', { ascending: true }) // Ready Stock first
            .order('created_at', { ascending: false });
          
          if (error) throw error;
          return toCamelCase(data || []);
        } catch (error) {
          console.error('Error fetching available items:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    getById: async (id: number): Promise<InventoryItem> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('inventory_new')
            .select('*')
            .eq('id', id)
            .single();
          
          if (error) throw error;
          return toCamelCase(data);
        } catch (error) {
          console.error('Error fetching inventory item:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    create: async (item: Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'>): Promise<InventoryItem> => {
      if (isSupabaseConfigured()) {
        try {
          const snakeItem = toSnakeCase(item);
          const { data, error } = await supabase!
            .from('inventory_new')
            .insert([snakeItem])
            .select()
            .single();
          
          if (error) throw error;
          return toCamelCase(data);
        } catch (error) {
          console.error('Error creating inventory item:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    update: async (id: number, updates: Partial<InventoryItem>): Promise<InventoryItem> => {
      if (isSupabaseConfigured()) {
        try {
          const snakeUpdates = toSnakeCase(updates);
          const { data, error } = await supabase!
            .from('inventory_new')
            .update(snakeUpdates)
            .eq('id', id)
            .select()
            .single();
          
          if (error) throw error;
          return toCamelCase(data);
        } catch (error) {
          console.error('Error updating inventory item:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    delete: async (id: number): Promise<void> => {
      if (isSupabaseConfigured()) {
        try {
          const { error } = await supabase!
            .from('inventory_new')
            .delete()
            .eq('id', id);
          
          if (error) throw error;
        } catch (error) {
          console.error('Error deleting inventory item:', error);
          throw error;
        }
      }
    },
  },

  // ============================================
  // ORDERS API (Customer Orders)
  // ============================================
  orders: {
    getAll: async (): Promise<Order[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('orders')
            .select('*')
            .order('created_at', { ascending: false });
          
          if (error) throw error;
          return toCamelCase(data || []);
        } catch (error) {
          console.error('Error fetching orders:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    getAllWithInventory: async (): Promise<OrderWithInventory[]> => {
      if (isSupabaseConfigured()) {
        try {
          // Fetch orders with their items
          const { data: ordersData, error: ordersError } = await supabase!
            .from('orders')
            .select(`
              *,
              order_items (
                id,
                inventory_id,
                quantity,
                unit_cost_rm,
                selling_price_rm,
                created_at,
                updated_at,
                inventory:inventory_new!inventory_id (
                  product_name,
                  tracking_number,
                  shipping_status,
                  inventory_status,
                  location,
                  cost_rm,
                  cost_rmb,
                  delivery_fee_rmb
                )
              )
            `)
            .order('created_at', { ascending: false });
          
          if (ordersError) throw ordersError;
          
          // Transform the data
          const transformed = (ordersData || []).map((order: any) => {
            const items = (order.order_items || []).map((item: any) => ({
              id: item.id,
              orderId: order.id,
              inventoryId: item.inventory_id,
              quantity: item.quantity,
              unitCostRm: item.unit_cost_rm, // Actual cost per unit
              sellingPriceRm: item.selling_price_rm || item.unit_cost_rm, // Selling price (fallback to unit_cost_rm for old data)
              actualCostRm: item.inventory?.cost_rm || 0, // This is the actual cost from inventory
              productName: item.inventory?.product_name || '',
              trackingNumber: item.inventory?.tracking_number || '',
              shippingStatus: item.inventory?.shipping_status || '', // CF-Express tracking status
              location: item.inventory?.location || '',
              inventoryStatus: item.inventory?.inventory_status || 'Ready Stock',
              costRmb: item.inventory?.cost_rmb || 0,
              deliveryFeeRmb: item.inventory?.delivery_fee_rmb || 0,
              createdAt: item.created_at,
              updatedAt: item.updated_at,
            }));
            
            // Use first item for backward compatibility
            const firstItem = items[0];
            
            return {
              ...order,
              productName: firstItem?.productName || 'Multiple Items',
              trackingNumber: firstItem?.trackingNumber || '',
              shippingStatus: firstItem?.inventoryStatus || '',
              inventoryStatus: firstItem?.inventoryStatus || 'Ready Stock',
              inventoryLocation: firstItem?.location || '',
              inventoryCostRm: firstItem?.unitCostRm || 0,
              inventoryCostRmb: firstItem?.costRmb || 0,
              deliveryFeeRmb: firstItem?.deliveryFeeRmb || 0,
              items: items,
              order_items: undefined, // Remove nested object
            };
          });
          
          return toCamelCase(transformed);
        } catch (error) {
          console.error('Error fetching orders with inventory:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    getById: async (id: number): Promise<Order> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('orders')
            .select('*')
            .eq('id', id)
            .single();
          
          if (error) throw error;
          return toCamelCase(data);
        } catch (error) {
          console.error('Error fetching order:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    getAppointments: async (): Promise<OrderWithInventory[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('orders')
            .select(`
              *,
              inventory:inventory_new!inventory_id (
                product_name,
                tracking_number,
                shipping_status,
                inventory_status,
                location,
                cost_rm,
                cost_rmb,
                delivery_fee_rmb
              )
            `)
            .not('order_date', 'is', null)
            .order('order_date', { ascending: true });
          
          if (error) throw error;
          
          // Flatten the nested inventory data
          const flattened = (data || []).map((order: any) => ({
            ...order,
            productName: order.inventory?.product_name,
            trackingNumber: order.inventory?.tracking_number,
            shippingStatus: order.inventory?.shipping_status,
            inventoryStatus: order.inventory?.inventory_status,
            inventoryLocation: order.inventory?.location,
            inventoryCostRm: order.inventory?.cost_rm,
            inventoryCostRmb: order.inventory?.cost_rmb,
            deliveryFeeRmb: order.inventory?.delivery_fee_rmb,
            inventory: undefined,
          }));
          
          return toCamelCase(flattened);
        } catch (error) {
          console.error('Error fetching appointments:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    create: async (order: Omit<Order, 'id' | 'createdAt' | 'updatedAt'>, items?: Array<{inventoryId: number, quantity: number, unitCostRm: number, sellingPriceRm?: number}>): Promise<Order> => {
      if (isSupabaseConfigured()) {
        try {
          const snakeOrder = toSnakeCase(order);
          const { data: orderData, error: orderError } = await supabase!
            .from('orders')
            .insert([snakeOrder])
            .select()
            .single();
          
          if (orderError) throw orderError;
          
          // Insert order items if provided
          if (items && items.length > 0) {
            const orderItems = items.map(item => ({
              order_id: orderData.id,
              inventory_id: item.inventoryId,
              quantity: item.quantity,
              unit_cost_rm: item.unitCostRm,
              selling_price_rm: item.sellingPriceRm || item.unitCostRm, // Use selling price if provided, fallback to cost
            }));
            
            const { error: itemsError } = await supabase!
              .from('order_items')
              .insert(orderItems);
            
            if (itemsError) throw itemsError;
          }
          
          return toCamelCase(orderData);
        } catch (error) {
          console.error('Error creating order:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    update: async (id: number, updates: Partial<Order>): Promise<Order> => {
      if (isSupabaseConfigured()) {
        try {
          const snakeUpdates = toSnakeCase(updates);
          const { data, error } = await supabase!
            .from('orders')
            .update(snakeUpdates)
            .eq('id', id)
            .select()
            .single();
          
          if (error) throw error;
          return toCamelCase(data);
        } catch (error) {
          console.error('Error updating order:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    complete: async (id: number): Promise<Order> => {
      return api.orders.update(id, { orderStatus: 'Completed' });
    },
    
    cancel: async (id: number): Promise<Order> => {
      return api.orders.update(id, { orderStatus: 'Cancelled' });
    },
    
    delete: async (id: number): Promise<void> => {
      if (isSupabaseConfigured()) {
        try {
          // Delete order items first (cascade should handle this, but being explicit)
          await supabase!
            .from('order_items')
            .delete()
            .eq('order_id', id);
          
          // Delete the order
          const { error } = await supabase!
            .from('orders')
            .delete()
            .eq('id', id);
          
          if (error) throw error;
        } catch (error) {
          console.error('Error deleting order:', error);
          throw error;
        }
      }
    },
  },

  // ============================================
  // STAFF API (Staff profiles & account change log)
  // ============================================
  staff: {
    getAll: async (): Promise<StaffProfile[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('staff_profiles')
            .select('*')
            .order('created_at', { ascending: true });

          if (error) throw error;
          return (data || []) as StaffProfile[];
        } catch (error) {
          console.error('Error fetching staff profiles:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },

    add: async (profile: { id: string; email: string; full_name: string; role: StaffRole }): Promise<StaffProfile> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await (supabase! as any)
            .from('staff_profiles')
            .insert([{ ...profile, is_active: true }])
            .select()
            .single();

          if (error) throw error;
          return data as StaffProfile;
        } catch (error) {
          console.error('Error adding staff profile:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },

    update: async (id: string, updates: Partial<Pick<StaffProfile, 'full_name' | 'role' | 'is_active'>>): Promise<StaffProfile> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await (supabase! as any)
            .from('staff_profiles')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

          if (error) throw error;
          return data as StaffProfile;
        } catch (error) {
          console.error('Error updating staff profile:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },

    getRecentEvents: async (limit: number = 20): Promise<StaffAccountEvent[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('staff_account_events')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(limit);

          if (error) throw error;
          return (data || []) as StaffAccountEvent[];
        } catch (error) {
          console.error('Error fetching staff account events:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
  },

  // ============================================
  // ORDER ITEMS API
  // ============================================
  orderItems: {
    getByOrderId: async (orderId: number): Promise<OrderItemWithInventory[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('order_items')
            .select(`
              *,
              inventory:inventory_new!inventory_id (
                product_name,
                tracking_number,
                location,
                inventory_status,
                cost_rmb,
                delivery_fee_rmb
              )
            `)
            .eq('order_id', orderId);
          
          if (error) throw error;
          
          const transformed = (data || []).map((item: any) => ({
            id: item.id,
            orderId: item.order_id,
            inventoryId: item.inventory_id,
            quantity: item.quantity,
            unitCostRm: item.unit_cost_rm,
            productName: item.inventory?.product_name || '',
            trackingNumber: item.inventory?.tracking_number || '',
            location: item.inventory?.location || '',
            inventoryStatus: item.inventory?.inventory_status || 'Ready Stock',
            costRmb: item.inventory?.cost_rmb || 0,
            deliveryFeeRmb: item.inventory?.delivery_fee_rmb || 0,
            createdAt: item.created_at,
            updatedAt: item.updated_at,
          }));
          
          return transformed;
        } catch (error) {
          console.error('Error fetching order items:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    add: async (orderId: number, inventoryId: number, quantity: number, unitCostRm: number): Promise<void> => {
      if (isSupabaseConfigured()) {
        try {
          const { error } = await supabase!
            .from('order_items')
            .insert([{
              order_id: orderId,
              inventory_id: inventoryId,
              quantity: quantity,
              unit_cost_rm: unitCostRm,
            }]);
          
          if (error) throw error;
        } catch (error) {
          console.error('Error adding order item:', error);
          throw error;
        }
      }
    },
    
    remove: async (itemId: number): Promise<void> => {
      if (isSupabaseConfigured()) {
        try {
          const { error } = await supabase!
            .from('order_items')
            .delete()
            .eq('id', itemId);
          
          if (error) throw error;
        } catch (error) {
          console.error('Error removing order item:', error);
          throw error;
        }
      }
    },
    
    updateQuantity: async (itemId: number, quantity: number): Promise<void> => {
      if (isSupabaseConfigured()) {
        try {
          const { error } = await supabase!
            .from('order_items')
            .update({ quantity })
            .eq('id', itemId);
          
          if (error) throw error;
        } catch (error) {
          console.error('Error updating order item quantity:', error);
          throw error;
        }
      }
    },
    
    updateSellingPrice: async (itemId: number, sellingPriceRm: number): Promise<void> => {
      if (isSupabaseConfigured()) {
        try {
          const { error } = await supabase!
            .from('order_items')
            .update({ selling_price_rm: sellingPriceRm })
            .eq('id', itemId);
          
          if (error) throw error;
        } catch (error) {
          console.error('Error updating order item selling price:', error);
          throw error;
        }
      }
    },
  },

  // ============================================
  // ORDER STATUS SYNC
  // Recalculates and updates an order's status based on the aggregate
  // inventory statuses of all its items. Call this after any inventory
  // status change that may affect linked orders.
  // ============================================
  syncOrderStatusForInventory: async (inventoryId: number): Promise<void> => {
    if (!isSupabaseConfigured()) return;

    try {
      // 1. Find all order_items rows that reference this inventory item
      const { data: linkedItems, error: linkErr } = await supabase!
        .from('order_items')
        .select('order_id')
        .eq('inventory_id', inventoryId);

      if (linkErr) throw linkErr;
      if (!linkedItems || linkedItems.length === 0) return;

      // Unique order IDs
      const orderIds = [...new Set(linkedItems.map((r: any) => r.order_id as number))];

      for (const orderId of orderIds) {
        // 2. Fetch the current order to check if it's terminal
        const { data: orderRow, error: orderErr } = await supabase!
          .from('orders')
          .select('order_status')
          .eq('id', orderId)
          .single();

        if (orderErr) throw orderErr;

        const currentStatus: string = (orderRow as any).order_status;
        // Don't touch completed or cancelled orders
        if (currentStatus === 'Completed' || currentStatus === 'Cancelled') continue;

        // 3. Fetch all inventory statuses for every item in this order
        const { data: allItems, error: itemsErr } = await supabase!
          .from('order_items')
          .select(`
            inventory:inventory_new!inventory_id (
              inventory_status
            )
          `)
          .eq('order_id', orderId);

        if (itemsErr) throw itemsErr;

        const statuses: string[] = (allItems || []).map(
          (r: any) => r.inventory?.inventory_status as string
        ).filter(Boolean);

        if (statuses.length === 0) continue;

        // 4. Derive the new order status from the aggregate of item statuses
        //    Priority (highest urgency first):
        //      Pending Dispatch > Pending Delivery > Delivery In Progress
        //      > Pending Installation (all items are Ready Stock or Pending Installation)
        let newStatus: string;

        if (statuses.includes('Pending Dispatch')) {
          newStatus = 'Pending Dispatch';
        } else if (statuses.includes('Pending Delivery')) {
          newStatus = 'Pending Delivery';
        } else if (statuses.includes('Delivery In Progress')) {
          newStatus = 'Delivery In Progress';
        } else {
          // All items are Ready Stock or Pending Installation — order is ready
          newStatus = 'Pending Installation';
        }

        // 5. Only write if the status actually changed
        if (newStatus !== currentStatus) {
          const { error: updateErr } = await supabase!
            .from('orders')
            .update({ order_status: newStatus } as any)
            .eq('id', orderId as any);

          if (updateErr) throw updateErr;
        }
      }
    } catch (err) {
      console.error('Error syncing order status for inventory:', err);
      throw err;
    }
  },

  // ============================================
  // FAVORITE PRODUCTS API
  // ============================================
  favoriteProducts: {
    getAll: async (): Promise<FavoriteProduct[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('favorite_products')
            .select('*')
            .order('product_name', { ascending: true });
          
          if (error) throw error;
          return toCamelCase(data || []);
        } catch (error) {
          console.error('Error fetching favorite products:', error);
          return [];
        }
      }
      return [];
    },
    
    create: async (productName: string): Promise<FavoriteProduct> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('favorite_products')
            .insert([{ product_name: productName }])
            .select()
            .single();
          
          if (error) throw error;
          return toCamelCase(data);
        } catch (error) {
          console.error('Error creating favorite product:', error);
          throw error;
        }
      }
      throw new Error('Supabase not configured');
    },
    
    delete: async (id: string): Promise<void> => {
      if (isSupabaseConfigured()) {
        try {
          const { error } = await supabase!
            .from('favorite_products')
            .delete()
            .eq('id', id);
          
          if (error) throw error;
        } catch (error) {
          console.error('Error deleting favorite product:', error);
          throw error;
        }
      }
    },
    
    search: async (query: string): Promise<FavoriteProduct[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('favorite_products')
            .select('*')
            .ilike('product_name', `%${query}%`)
            .order('product_name', { ascending: true })
            .limit(10);
          
          if (error) throw error;
          return toCamelCase(data || []);
        } catch (error) {
          console.error('Error searching favorite products:', error);
          return [];
        }
      }
      return [];
    }
  },

  // ============================================
  // ANALYTICS API
  // ============================================
  analytics: {
    getSummary: async () => {
      if (isSupabaseConfigured()) {
        try {
          // Get inventory stats
          const { data: inventoryData } = await supabase!
            .from('inventory_new')
            .select('cost_rmb, delivery_fee_rmb, cost_payment_clear');
          
          // Get orders stats
          const { data: ordersData } = await supabase!
            .from('orders')
            .select('selling_price_rm, profit_rm, order_status, payment_clear');
          
          const totalInventoryItems = inventoryData?.length || 0;
          const totalOrders = ordersData?.length || 0;
          
          const unpaidInventoryCost = (inventoryData || [])
            .filter(i => !i.cost_payment_clear)
            .reduce((sum, i) => sum + (i.cost_rmb + i.delivery_fee_rmb) * 0.6, 0);
          
          const totalRevenue = (ordersData || [])
            .filter(o => o.order_status !== 'Cancelled')
            .reduce((sum, o) => sum + o.selling_price_rm, 0);
          
          const totalProfit = (ordersData || [])
            .filter(o => o.order_status !== 'Cancelled')
            .reduce((sum, o) => sum + o.profit_rm, 0);
          
          const pendingInstallations = (ordersData || [])
            .filter(o => o.order_status === 'Pending Installation').length;
          
          return {
            totalInventoryItems,
            totalOrders,
            totalRevenue,
            totalProfit,
            unpaidInventoryCost,
            pendingInstallations,
          };
        } catch (error) {
          console.error('Error fetching analytics:', error);
          return {
            totalInventoryItems: 0,
            totalOrders: 0,
            totalRevenue: 0,
            totalProfit: 0,
            unpaidInventoryCost: 0,
            pendingInstallations: 0,
          };
        }
      }
      return {
        totalInventoryItems: 0,
        totalOrders: 0,
        totalRevenue: 0,
        totalProfit: 0,
        unpaidInventoryCost: 0,
        pendingInstallations: 0,
      };
    }
  }
};
