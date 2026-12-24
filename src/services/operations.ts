// Data access for the features added on top of the original dashboard:
// stock history & levels, order history, technicians, appointment conflicts, business settings.
// Tables come from supabase/migrations/20261018120000_stock_history.sql and 20261018130000_orders_appointments.sql.
import { supabase } from '../lib/supabase';
import type { TemplateInvoiceData } from '../types';

// The generated Database type predates these tables, so this module uses an untyped client view
// and declares its own row types below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase as any;
};

function check<T>(res: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (res.error) {
    if (res.error.code === '42501') throw new Error('You do not have permission to do this.');
    throw new Error(res.error.message);
  }
  return res.data as T;
}

export type StockChangeType =
  | 'created' | 'manual_edit' | 'shipping_update' | 'order_item_added' | 'order_item_changed'
  | 'order_item_removed' | 'order_cancelled' | 'order_reactivated' | 'order_status';

export const stockChangeLabel: Record<StockChangeType, string> = {
  created: 'Item created',
  manual_edit: 'Edited',
  shipping_update: 'Shipping update',
  order_item_added: 'Added to order',
  order_item_changed: 'Order quantity changed',
  order_item_removed: 'Removed from order',
  order_cancelled: 'Order cancelled',
  order_reactivated: 'Order reactivated',
  order_status: 'Order status changed',
};

export interface StockMovement {
  id: number;
  inventory_id: number;
  change_type: StockChangeType;
  qty_before: number | null;
  qty_after: number | null;
  qty_change: number;
  status_before: string | null;
  status_after: string | null;
  order_id: number | null;
  order_item_id: number | null;
  note: string;
  changed_by: string | null;
  created_at: string;
}

export interface StockLevel {
  inventory_id: number;
  available_qty: number;
  reserved_qty: number;
  physical_qty: number;
}

export interface OrderHistoryEntry {
  id: number;
  order_id: number;
  change_type: 'created' | 'status' | 'payment' | 'rescheduled' | 'technician' | 'appointment_status';
  from_value: string | null;
  to_value: string | null;
  changed_by: string | null;
  changed_at: string;
}

export interface Technician {
  id: number;
  name: string;
  phone: string;
  is_active: boolean;
  created_at: string;
}

export interface BusinessSettings {
  id: number;
  business_name: string;
  business_address: string;
  business_phone: string;
  overdue_days: number;
  low_stock_threshold: number;
  updated_at: string;
}

export interface InstallationConflict {
  order_id: number;
  customer_name: string | null;
  order_date: string | null;
  installation_time: string | null;
  duration: number;
}

export type AppointmentStatus = 'Scheduled' | 'Confirmed' | 'Completed' | 'Cancelled';
export const appointmentStatuses: AppointmentStatus[] = ['Scheduled', 'Confirmed', 'Completed', 'Cancelled'];

/** Map of staff user id → display name, for "changed by" columns. Unreadable ids are omitted. */
export async function staffNames(): Promise<Record<string, string>> {
  const rows = check<{ id: string; full_name: string; email: string }[]>(
    await db().from('staff_profiles').select('id, full_name, email'),
  );
  return Object.fromEntries(rows.map((r) => [r.id, r.full_name || r.email.split('@')[0]]));
}


// ---------- Customers, enquiries, reports (supabase/migrations/20261021100000_customers_enquiries_reports.sql) ----------

export interface CustomerSummary {
  phone_key: string;
  phone: string;
  name: string;
  order_count: number;
  open_orders: number;
  total_spent: number;
  outstanding: number;
  car_models: string[];
  car_plates: string[];
  last_order_at: string | null;
  first_order_at: string | null;
}

export interface InvoiceRecord {
  id: number;
  invoice_number: string;
  issued_at: string;
  order_ids: number[];
  customer_number: string;
  car_model: string;
  car_plate: string;
  location: 'KL' | 'JB';
  item_count: number;
  total_rm: number;
  deposit_rm: number;
  balance_rm: number;
  data: TemplateInvoiceData;
  created_by: string | null;
  created_at: string;
}
export type InvoiceInput = Omit<InvoiceRecord, 'id' | 'created_by' | 'created_at'>;

/** True when the invoices migration has not been applied to this database yet. */
export type ActivityAction = 'insert' | 'update' | 'delete';
export interface ActivityEntry {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_name: string;
  table_name: string;
  record_id: string;
  record_label: string;
  action: ActivityAction;
  automatic: boolean;
  changes: Record<string, unknown>;
}

/** Friendly names for the tables recorded in the activity log. */
export const activityTableLabel: Record<string, string> = {
  inventory_new: 'Stock item',
  orders: 'Order',
  order_items: 'Order item',
  technicians: 'Technician',
  staff_profiles: 'Staff account',
  invoices: 'Invoice',
  enquiries: 'Enquiry',
  app_settings: 'Settings',
};

export const isMissingTableError = (e: unknown) =>
  /PGRST205|42P01|Could not find the table|does not exist/i.test((e as { message?: string })?.message ?? '');

export type EnquirySource = 'whatsapp' | 'walk_in' | 'phone' | 'website' | 'other';
export type EnquiryStatus = 'New' | 'Contacted' | 'Converted' | 'Closed';
export const enquirySources: { value: EnquirySource; label: string }[] = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'walk_in', label: 'Walk-in' },
  { value: 'phone', label: 'Phone' },
  { value: 'website', label: 'Website' },
  { value: 'other', label: 'Other' },
];
export const enquiryStatuses: EnquiryStatus[] = ['New', 'Contacted', 'Converted', 'Closed'];

export interface Enquiry {
  id: number;
  customer_name: string;
  customer_number: string;
  car_model: string;
  product_interest: string;
  message: string;
  source: EnquirySource;
  status: EnquiryStatus;
  order_id: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}
export type EnquiryInput = Pick<Enquiry, 'customer_name' | 'customer_number' | 'car_model' | 'product_interest' | 'message' | 'source'>;

export interface LowStockProduct { product_name: string; available: number; sold_90d: number }

export interface StockMovementReportRow { product_name: string; change_type: string; movements: number; units_in: number; units_out: number }
export interface TechnicianWorkloadRow { technician: string; appointments: number; completed: number; cancelled: number; upcoming: number; booked_hours: number }

export interface StockMovementReportRow { product_name: string; change_type: string; movements: number; units_in: number; units_out: number }
export interface TechnicianWorkloadRow { technician: string; appointments: number; completed: number; cancelled: number; upcoming: number; booked_hours: number }

export interface MonthlyReportRow {
  month: string; // YYYY-MM
  orders: number;
  revenue: number;
  cost: number;
  profit: number;
  deposits: number;
  outstanding: number;
  cancelled: number;
}

/** Digits only, for matching orders.customer_number to customer_summary.phone_key. */
export const phoneDigits = (p: string | null | undefined): string => (p ?? '').replace(/\D/g, '');
/** Car plates compare without spaces or dashes, so "WXY 1234" matches "wxy1234". */
export const plateKey = (p: string | null | undefined): string => (p ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase();

/** WhatsApp link: digits only; a leading 0 is a Malaysian local number, so it becomes 60. */
export function whatsappUrl(phone: string): string {
  let d = phoneDigits(phone);
  if (d.startsWith('0')) d = `6${d}`;
  return `https://wa.me/${d}`;
}

const PAGE = 1000;
/** Fetch every row of a query, 1000 at a time (the API's default cap). `build` must return a stably ordered query. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAll<T>(build: (from: number, to: number) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = check<T[]>(await build(from, from + PAGE - 1)) ?? [];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

export const operationsApi = {
  stock: {
    levels: async (): Promise<Record<number, StockLevel>> => {
      const rows = check<StockLevel[]>(await db().from('inventory_stock_levels').select('*'));
      return Object.fromEntries(rows.map((r) => [r.inventory_id, r]));
    },
    history: async (inventoryId: number): Promise<StockMovement[]> =>
      check(await db().from('stock_movements').select('*').eq('inventory_id', inventoryId)
        .order('created_at', { ascending: false }).order('id', { ascending: false })),
  },
  orders: {
    history: async (orderId: number): Promise<OrderHistoryEntry[]> =>
      check(await db().from('order_history').select('*').eq('order_id', orderId).order('changed_at').order('id')),
  },
  technicians: {
    list: async (includeInactive = false): Promise<Technician[]> => {
      let q = db().from('technicians').select('*').order('name');
      if (!includeInactive) q = q.eq('is_active', true);
      return check(await q);
    },
    save: async (t: { id?: number; name: string; phone: string; is_active: boolean }): Promise<void> => {
      const payload = { name: t.name.trim(), phone: t.phone.trim(), is_active: t.is_active };
      if (t.id) check(await db().from('technicians').update(payload).eq('id', t.id));
      else check(await db().from('technicians').insert(payload));
    },
  },
  appointments: {
    /** Overlapping bookings for the technician; dates are 'DD/MM/YYYY', time 'HH:MM'. */
    conflicts: async (technicianId: number | null, date: string, time: string, durationMinutes: number,
      excludeOrderId?: number): Promise<InstallationConflict[]> => {
      if (!technicianId || !date) return [];
      return check(await db().rpc('installation_conflicts', {
        p_technician_id: technicianId, p_date: date, p_time: time || '', p_duration: durationMinutes,
        p_exclude_order_id: excludeOrderId ?? null,
      }));
    },
    update: async (orderId: number, patch: {
      technician_id?: number | null; installation_duration_minutes?: number; appointment_status?: AppointmentStatus;
      order_date?: string; installation_time?: string; installation_location?: string;
    }): Promise<void> => {
      const res = await db().from('orders').update(patch).eq('id', orderId);
      if (res.error?.code === '23P01') throw new Error(res.error.message);
      check(res);
    },
  },
  customers: {
    list: async (): Promise<CustomerSummary[]> =>
      (await fetchAll<CustomerSummary>((a, b) =>
        db().from('customer_summary').select('*').order('phone_key').range(a, b)))
        .map((c) => ({ ...c, order_count: Number(c.order_count), open_orders: Number(c.open_orders),
          total_spent: Number(c.total_spent), outstanding: Number(c.outstanding),
          car_models: c.car_models ?? [], car_plates: c.car_plates ?? [] })),
  },
  enquiries: {
    list: async (): Promise<Enquiry[]> =>
      fetchAll<Enquiry>((a, b) => db().from('enquiries').select('*')
        .order('created_at', { ascending: false }).order('id', { ascending: false }).range(a, b)),
    create: async (e: EnquiryInput): Promise<Enquiry> =>
      check(await db().from('enquiries').insert({
        customer_name: e.customer_name.trim(), customer_number: e.customer_number.trim(),
        car_model: e.car_model.trim(), product_interest: e.product_interest.trim(),
        message: e.message.trim(), source: e.source,
      }).select().single()),
    update: async (id: number, patch: Partial<Omit<Enquiry, 'id' | 'created_at' | 'updated_at' | 'created_by'>>): Promise<void> => {
      check(await db().from('enquiries').update(patch).eq('id', id));
    },
    remove: async (id: number): Promise<void> => {
      check(await db().from('enquiries').delete().eq('id', id));
    },
    countNew: async (): Promise<number> => {
      const res = await db().from('enquiries').select('id', { count: 'exact', head: true }).eq('status', 'New');
      if (res.error) throw new Error(res.error.message);
      return res.count ?? 0;
    },
  },
  /** For each inventory item, the customers and car plates of the orders that use it (for search). */
  inventoryOrderRefs: async (): Promise<Record<number, string>> => {
    const rows = await fetchAll<{ inventory_id: number; orders: { car_plate: string | null; customer_name: string | null; customer_number: string | null } | null }>(
      (a, b) => db().from('order_items').select('inventory_id, orders(car_plate, customer_name, customer_number)').order('id').range(a, b));
    const refs: Record<number, string> = {};
    for (const r of rows) {
      if (!r.orders) continue;
      const o = r.orders;
      refs[r.inventory_id] = `${refs[r.inventory_id] ?? ''} ${o.car_plate ?? ''} ${plateKey(o.car_plate)} ${o.customer_name ?? ''} ${o.customer_number ?? ''}`.toLowerCase();
    }
    return refs;
  },
  activity: {
    /** Activity between two Malaysia-time dates (inclusive), newest first. */
    list: async (fromDate: string, toDate: string): Promise<ActivityEntry[]> => {
      const start = new Date(`${fromDate}T00:00:00+08:00`).toISOString();
      const end = new Date(new Date(`${toDate}T00:00:00+08:00`).getTime() + 86_400_000).toISOString();
      return fetchAll<ActivityEntry>((a, b) => db().from('activity_log').select('*')
        .gte('occurred_at', start).lt('occurred_at', end)
        .order('occurred_at', { ascending: false }).order('id', { ascending: false }).range(a, b));
    },
  },
  invoices: {
    list: async (): Promise<InvoiceRecord[]> =>
      (await fetchAll<InvoiceRecord>((a, b) => db().from('invoices').select('*')
        .order('issued_at', { ascending: false }).order('id', { ascending: false }).range(a, b)))
        .map((r) => ({ ...r, total_rm: Number(r.total_rm), deposit_rm: Number(r.deposit_rm), balance_rm: Number(r.balance_rm) })),
    create: async (inv: InvoiceInput): Promise<void> => {
      check(await db().from('invoices').insert(inv));
    },
    remove: async (id: number): Promise<void> => {
      check(await db().from('invoices').delete().eq('id', id));
    },
  },
  reports: {
    lowStock: async (): Promise<LowStockProduct[]> =>
      (check<LowStockProduct[]>(await db().rpc('low_stock_products')) ?? [])
        .map((r) => ({ ...r, available: Number(r.available), sold_90d: Number(r.sold_90d) })),
    /** Owner/admin only. from/to are 'YYYY-MM-DD'. Returns oldest month first. */
    monthly: async (from: string, to: string): Promise<MonthlyReportRow[]> =>
      (check<MonthlyReportRow[]>(await db().rpc('monthly_report', { p_from: from, p_to: to })) ?? [])
        .map((r) => ({ ...r, orders: Number(r.orders), revenue: Number(r.revenue), cost: Number(r.cost),
          profit: Number(r.profit), deposits: Number(r.deposits), outstanding: Number(r.outstanding),
          cancelled: Number(r.cancelled) }))
        .sort((x, y) => x.month.localeCompare(y.month)),
    /** Owner/admin only. Per product and change type. */
    stockMovementSummary: async (from: string, to: string): Promise<StockMovementReportRow[]> =>
      (check<StockMovementReportRow[]>(await db().rpc('stock_movement_report', { p_from: from, p_to: to })) ?? [])
        .map((r) => ({ ...r, movements: Number(r.movements), units_in: Number(r.units_in), units_out: Number(r.units_out) })),
    /** Owner/admin only. */
    technicianWorkload: async (from: string, to: string): Promise<TechnicianWorkloadRow[]> =>
      (check<TechnicianWorkloadRow[]>(await db().rpc('technician_workload_report', { p_from: from, p_to: to })) ?? [])
        .map((r) => ({ ...r, appointments: Number(r.appointments), completed: Number(r.completed), cancelled: Number(r.cancelled),
          upcoming: Number(r.upcoming), booked_hours: Number(r.booked_hours) })),
  },
  /** Loaders for CSV export (all rows, paged). Cost columns are only readable by managers. */
  exports: {
    inventory: async (): Promise<Record<string, unknown>[]> =>
      fetchAll((a, b) => db().from('inventory_new').select('*').order('id').range(a, b)),
    orders: async (): Promise<Record<string, unknown>[]> =>
      fetchAll((a, b) => db().from('orders').select(
        '*, order_items(quantity, unit_cost_rm, selling_price_rm, inventory:inventory_new!inventory_id(product_name))',
      ).order('id').range(a, b)),
    /** from/to are 'YYYY-MM-DD', inclusive. */
    stockMovements: async (from: string, to: string): Promise<Record<string, unknown>[]> =>
      fetchAll((a, b) => db().from('stock_movements').select('*, inventory:inventory_new!inventory_id(product_name)')
        .gte('created_at', `${from}T00:00:00+08:00`).lte('created_at', `${to}T23:59:59.999+08:00`)
        .order('created_at').order('id').range(a, b)),
  },
  settings: {
    get: async (): Promise<BusinessSettings> => check(await db().from('app_settings').select('*').eq('id', 1).single()),
    save: async (patch: Partial<Omit<BusinessSettings, 'id' | 'updated_at'>>): Promise<void> => {
      check(await db().from('app_settings').update(patch).eq('id', 1));
    },
  },
};

/** Overdue: open order whose due date has passed, or (no due date) unpaid and older than overdueDays. */
export function isOrderOverdue(
  order: { orderStatus: string; paymentClear: boolean; createdAt: string; dueDate?: string | null },
  overdueDays: number,
  now: Date = new Date(),
): boolean {
  if (order.orderStatus === 'Completed' || order.orderStatus === 'Cancelled') return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (order.dueDate) return new Date(`${order.dueDate}T00:00:00`) < today;
  if (order.paymentClear) return false;
  const created = new Date(order.createdAt);
  const limit = new Date(created.getFullYear(), created.getMonth(), created.getDate() + overdueDays);
  return limit < today;
}
