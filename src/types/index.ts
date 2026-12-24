// ============================================
// NEW DATABASE STRUCTURE TYPES
// ============================================

// Inventory table - Stock management from suppliers
export type InventoryStatus = 'Pending Dispatch' | 'Pending Delivery' | 'Delivery In Progress' | 'Ready Stock' | 'Pending Installation' | 'Sold Out';

export interface InventoryItem {
  id: number; // BIGSERIAL (auto-incrementing)
  purchaseDate: string; // DD/MM/YYYY
  productName: string;
  trackingNumber: string;
  shippingStatus: string; // Updated by edge function
  inventoryStatus: InventoryStatus; // Auto-updated based on shipping status
  location: string;
  quantity: number;
  costRmb: number;
  costRm: number;
  deliveryFeeRmb: number;
  costPaymentClear: boolean;
  remarks: string;
  createdAt: string;
  updatedAt: string;
}

// Orders table - Customer orders
export type OrderStatus = 'Pending Installation' | 'Completed' | 'Cancelled' | 'Pending Dispatch' | 'Pending Delivery' | 'Delivery In Progress';

export interface Order {
  id: number; // BIGSERIAL (auto-incrementing)
  orderDate: string; // DD/MM/YYYY - Installation date (when appointment is scheduled)
  customerNumber: string;
  customerName: string;
  carModel: string;
  carPlate: string; // Car plate number for invoice
  inventoryId?: number | null; // Foreign key to InventoryItem (optional - items now in order_items)
  totalCostRm: number;
  sellingPriceRm: number;
  depositReceived: number;
  balanceRm: number;
  profitRm: number;
  orderStatus: OrderStatus;
  paymentClear: boolean;
  installationTime: string;
  installationLocation: string;
  dueDate?: string | null; // YYYY-MM-DD, optional
  technicianId?: number | null;
  installationDurationMinutes?: number;
  appointmentStatus?: 'Scheduled' | 'Confirmed' | 'Completed' | 'Cancelled';
  remarks: string;
  createdAt: string;
  updatedAt: string;
}

// Order Items junction table - Links orders to multiple inventory items
export interface OrderItem {
  id: number;
  orderId: number;
  inventoryId: number;
  quantity: number;
  unitCostRm: number; // Actual cost per unit (from inventory)
  sellingPriceRm: number; // Selling price per unit for this item in the order
  createdAt: string;
  updatedAt: string;
}

// Extended order item with inventory details
export interface OrderItemWithInventory extends OrderItem {
  actualCostRm: number; // Actual cost from inventory (cost_rm) - same as unitCostRm
  productName: string;
  trackingNumber: string;
  shippingStatus: string; // CF-Express tracking status
  location: string;
  inventoryStatus: InventoryStatus;
  costRmb: number;
  deliveryFeeRmb: number;
}

// Extended order with inventory details (for display)
export interface OrderWithInventory extends Order {
  // Inventory fields (from first item for backward compatibility)
  productName: string;
  trackingNumber: string;
  shippingStatus: string;
  inventoryStatus: InventoryStatus;
  inventoryLocation: string;
  inventoryCostRm: number;
  inventoryCostRmb: number;
  deliveryFeeRmb: number;
  // Order items
  items?: OrderItemWithInventory[];
}

// ============================================
// LEGACY TYPES (for backward compatibility during migration)
// ============================================

export type LegacyOrderStatus = 'Pending' | 'In Transit' | 'Ready' | 'Installed' | 'Completed' | 'Cancelled' | '运输中' | '待安装';
export type LegacyInventoryStatus = 'Ready Stock' | 'Pending Dispatch' | 'Pending Delivery' | 'Delivery In Progress' | 'Pending Installation' | 'Order Completed';

export interface LegacyInventoryItem {
  id: string;
  date: string;
  customerNumber: string;
  productName: string;
  trackingNumber: string;
  location: string;
  costRmb: number;
  deliveryFeeRmb: number;
  orderStatus: LegacyInventoryStatus;
  paymentClear: boolean;
  remarks: string;
  sellingPriceRm: number;
  depositReceived: number;
  balanceRm: number;
  costRm: number;
  profitRm: number;
  shippingStatus?: string;
  installationDate?: string;
  installationTime?: string;
  installationLocation?: string;
}

export type AppointmentStatus = 'Scheduled' | 'Confirmed' | 'In Progress' | 'Completed' | 'Cancelled' | 'Rescheduled';

export interface Appointment {
  id: string;
  date: string;
  time: string;
  customerName: string;
  customerNumber: string;
  productOrService: string;
  location: string;
  assignedStaff: string;
  status: AppointmentStatus;
  remarks: string;
}

export interface RevenueData {
  date: string;
  revenue: number;
  profit: number;
}

export interface LocationRevenue {
  location: string;
  revenue: number;
}

export interface FavoriteProduct {
  id: string;
  productName: string;
  createdAt: string;
}

export interface TemplateInvoiceItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
}

export interface TemplateInvoiceData {
  location: 'KL' | 'JB';
  customerName: string;
  countryCode: string;
  phoneNumber: string;
  carModel: string;
  carPlate: string;
  remarks: string;
  items: TemplateInvoiceItem[];
  /** Sum of deposits received for the included orders (optional) */
  depositReceived?: number;
  /** Sum of balances still due for the included orders (optional) */
  balanceDue?: number;
  /** Fixed invoice number; when absent the PDF generates one from the issue time. */
  invoiceNumber?: string;
  /** ISO time the invoice was issued; when absent the PDF uses "now". Lets past invoices re-print identically. */
  issuedAt?: string;
}
