import { mockOrders, mockInventory, mockAppointments, mockRevenueData, mockLocationRevenue } from '../lib/mock-data';
import { Order, InventoryItem, Appointment, RevenueData, LocationRevenue, FavoriteProduct } from '../types';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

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
  orders: {
    getAll: async (): Promise<Order[]> => {
      await delay(300);
      return [...mockOrders];
    },
    getRecent: async (limit: number = 5): Promise<Order[]> => {
      await delay(200);
      return [...mockOrders].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, limit);
    }
  },
  inventory: {
    getAll: async (): Promise<InventoryItem[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('inventory')
            .select('*')
            .order('created_at', { ascending: false });
          
          if (error) throw error;
          return toCamelCase(data || []);
        } catch (error) {
          console.error('Error fetching inventory from Supabase:', error);
          // Fallback to mock data
          await delay(300);
          return [...mockInventory];
        }
      }
      await delay(300);
      return [...mockInventory];
    },
    
    create: async (item: Omit<InventoryItem, 'id'>): Promise<InventoryItem> => {
      if (isSupabaseConfigured()) {
        try {
          const snakeItem = toSnakeCase(item);
          const { data, error } = await supabase!
            .from('inventory')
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
      // Mock implementation
      await delay(200);
      const newItem = { ...item, id: `INV-${Date.now()}` };
      mockInventory.unshift(newItem as InventoryItem);
      return newItem as InventoryItem;
    },
    
    update: async (id: string, updates: Partial<InventoryItem>): Promise<InventoryItem> => {
      if (isSupabaseConfigured()) {
        try {
          const snakeUpdates = toSnakeCase(updates);
          const { data, error } = await supabase!
            .from('inventory')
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
      // Mock implementation
      await delay(200);
      const index = mockInventory.findIndex(i => i.id === id);
      if (index !== -1) {
        mockInventory[index] = { ...mockInventory[index], ...updates };
        return mockInventory[index];
      }
      throw new Error('Item not found');
    },
    
    delete: async (id: string): Promise<void> => {
      if (isSupabaseConfigured()) {
        try {
          const { error } = await supabase!
            .from('inventory')
            .delete()
            .eq('id', id);
          
          if (error) throw error;
        } catch (error) {
          console.error('Error deleting inventory item:', error);
          throw error;
        }
      } else {
        // Mock implementation
        await delay(200);
        const index = mockInventory.findIndex(i => i.id === id);
        if (index !== -1) {
          mockInventory.splice(index, 1);
        }
      }
    },
    
    getLowStock: async (): Promise<InventoryItem[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('inventory')
            .select('*')
            .eq('payment_clear', false)
            .order('created_at', { ascending: false });
          
          if (error) throw error;
          return toCamelCase(data || []);
        } catch (error) {
          console.error('Error fetching low stock:', error);
          await delay(200);
          return mockInventory.filter(item => !item.paymentClear);
        }
      }
      await delay(200);
      return mockInventory.filter(item => !item.paymentClear);
    }
  },
  appointments: {
    getAll: async (): Promise<Appointment[]> => {
      if (isSupabaseConfigured()) {
        try {
          const { data, error } = await supabase!
            .from('appointments')
            .select('*')
            .order('date', { ascending: true });
          
          if (error) throw error;
          return toCamelCase(data || []);
        } catch (error) {
          console.error('Error fetching appointments from Supabase:', error);
          await delay(300);
          return [...mockAppointments];
        }
      }
      await delay(300);
      return [...mockAppointments];
    },
    
    create: async (appointment: Omit<Appointment, 'id'>): Promise<Appointment> => {
      if (isSupabaseConfigured()) {
        try {
          const snakeAppointment = toSnakeCase(appointment);
          const { data, error } = await supabase!
            .from('appointments')
            .insert([snakeAppointment])
            .select()
            .single();
          
          if (error) throw error;
          return toCamelCase(data);
        } catch (error) {
          console.error('Error creating appointment:', error);
          throw error;
        }
      }
      // Mock implementation
      await delay(200);
      const newAppointment = { ...appointment, id: `APT-${Date.now()}` };
      mockAppointments.push(newAppointment as Appointment);
      return newAppointment as Appointment;
    },
    
    update: async (id: string, updates: Partial<Appointment>): Promise<Appointment> => {
      if (isSupabaseConfigured()) {
        try {
          const snakeUpdates = toSnakeCase(updates);
          const { data, error } = await supabase!
            .from('appointments')
            .update(snakeUpdates)
            .eq('id', id)
            .select()
            .single();
          
          if (error) throw error;
          return toCamelCase(data);
        } catch (error) {
          console.error('Error updating appointment:', error);
          throw error;
        }
      }
      // Mock implementation
      await delay(200);
      const index = mockAppointments.findIndex(a => a.id === id);
      if (index !== -1) {
        mockAppointments[index] = { ...mockAppointments[index], ...updates };
        return mockAppointments[index];
      }
      throw new Error('Appointment not found');
    },
    
    delete: async (id: string): Promise<void> => {
      if (isSupabaseConfigured()) {
        try {
          const { error } = await supabase!
            .from('appointments')
            .delete()
            .eq('id', id);
          
          if (error) throw error;
        } catch (error) {
          console.error('Error deleting appointment:', error);
          throw error;
        }
      } else {
        // Mock implementation
        await delay(200);
        const index = mockAppointments.findIndex(a => a.id === id);
        if (index !== -1) {
          mockAppointments.splice(index, 1);
        }
      }
    },
    
    getUpcoming: async (limit: number = 5): Promise<Appointment[]> => {
      if (isSupabaseConfigured()) {
        try {
          const today = new Date().toISOString().split('T')[0];
          const { data, error } = await supabase!
            .from('appointments')
            .select('*')
            .in('status', ['Scheduled', 'Confirmed'])
            .gte('date', today)
            .order('date', { ascending: true })
            .limit(limit);
          
          if (error) throw error;
          return toCamelCase(data || []);
        } catch (error) {
          console.error('Error fetching upcoming appointments:', error);
          await delay(200);
          return mockAppointments
            .filter(apt => apt.status === 'Scheduled' || apt.status === 'Confirmed')
            .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
            .slice(0, limit);
        }
      }
      await delay(200);
      return mockAppointments
        .filter(apt => apt.status === 'Scheduled' || apt.status === 'Confirmed')
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
        .slice(0, limit);
    }
  },
  analytics: {
    getRevenueTrend: async (): Promise<RevenueData[]> => {
      await delay(300);
      return [...mockRevenueData];
    },
    getLocationRevenue: async (): Promise<LocationRevenue[]> => {
      await delay(300);
      return [...mockLocationRevenue];
    },
    getSummary: async () => {
      await delay(300);
      const totalOrders = mockOrders.length;
      const totalRevenue = mockOrders.filter(o => o.orderStatus !== 'Cancelled').reduce((sum, o) => sum + o.sellingPriceRm, 0);
      const totalProfit = mockOrders.filter(o => o.orderStatus !== 'Cancelled').reduce((sum, o) => sum + o.profitRm, 0);
      const pendingPayments = mockOrders.filter(o => !o.paymentClear && o.orderStatus !== 'Cancelled').reduce((sum, o) => sum + o.sellingPriceRm, 0);
      const activeAppointments = mockAppointments.filter(a => a.status === 'Scheduled' || a.status === 'Confirmed').length;
      const unpaidItems = mockInventory.filter(i => !i.paymentClear).length;

      return {
        totalOrders,
        totalRevenue,
        totalProfit,
        pendingPayments,
        activeAppointments,
        lowStockItems: unpaidItems
      };
    }
  },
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
  }
};
