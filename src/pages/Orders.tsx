import React, { useEffect, useState, useRef } from 'react';
import { api } from '../services/api';
import { OrderWithInventory, InventoryItem, OrderStatus } from '../types';
import { formatCurrencyRM } from '../lib/utils';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../components/ui/dialog';
import { Select } from '../components/ui/select';
import { PhoneInput } from '../components/ui/phone-input';
import { DatePicker } from '../components/ui/date-picker';
import { DateRangeSlider } from '../components/ui/date-range-slider';
import { TimePickerSelect } from '../components/ui/time-picker-select';
import { ToastContainer } from '../components/ui/toast';
import { useToast } from '../hooks/useToast';
import { Search, Filter, Plus, Eye, Edit, Trash2, FileText, Download, Package, ChevronDown, ChevronUp } from 'lucide-react';
import { useHeaderAction } from '../components/layout/AppLayout';
import { InvoicePreview } from '../components/InvoicePreview';
import { downloadTemplateBasedPDF } from '../lib/pdfTemplateGenerator';
import { TemplateInvoiceData } from '../types';
import { ItemSelector, SelectedItem } from '../components/ItemSelector';
import { format, parseISO } from 'date-fns';
import { useAuth } from '../contexts/AuthContext';
import { useLocation, useNavigate } from 'react-router-dom';
import { operationsApi, isOrderOverdue, staffNames, OrderHistoryEntry, plateKey } from '../services/operations';
import { orderHistoryText } from '../lib/orderHistoryText';
import { invoiceDepositTotals } from '../lib/invoiceTotals';

export function Orders() {
  const { isManager } = useAuth();
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<number>>(new Set());
  const [orders, setOrders] = useState<OrderWithInventory[]>([]);
  const [filtered, setFiltered] = useState<OrderWithInventory[]>([]);
  const [search, setSearch] = useState('');
  const [isDownloadingInvoice, setIsDownloadingInvoice] = useState(false);
  
  // All possible filter option lists (used for "all ticked" default logic)
  const ALL_ORDER_STATUSES = ['Pending Dispatch', 'Pending Delivery', 'Delivery In Progress', 'Pending Installation', 'Completed', 'Cancelled'];
  const ALL_PAYMENT_STATUSES = ['Paid', 'Unpaid'];

  // Load filters from localStorage or use defaults (all ticked)
  const loadFiltersFromStorage = () => {
    try {
      const saved = localStorage.getItem('ordersFilters');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          statuses: new Set<string>(parsed.statuses || ALL_ORDER_STATUSES),
          paymentStatuses: new Set<string>(parsed.paymentStatuses || ALL_PAYMENT_STATUSES),
          startDate: parsed.startDate || '',
          endDate: parsed.endDate || '',
          sortBy: parsed.sortBy || 'date-desc',
          overdueOnly: !!parsed.overdueOnly,
        };
      }
    } catch (err) {
      console.error('Error loading filters from storage:', err);
    }
    return {
      statuses: new Set<string>(ALL_ORDER_STATUSES),
      paymentStatuses: new Set<string>(ALL_PAYMENT_STATUSES),
      startDate: '',
      endDate: '',
      sortBy: 'date-desc',
      overdueOnly: false,
    };
  };

  const savedFilters = loadFiltersFromStorage();
  const [selectedStatuses, setSelectedStatuses] = useState<Set<string>>(savedFilters.statuses);
  const [selectedPaymentStatuses, setSelectedPaymentStatuses] = useState<Set<string>>(savedFilters.paymentStatuses);
  const [startDate, setStartDate] = useState(savedFilters.startDate);
  const [endDate, setEndDate] = useState(savedFilters.endDate);
  const [sortBy, setSortBy] = useState(savedFilters.sortBy);
  const [overdueOnly, setOverdueOnly] = useState<boolean>(savedFilters.overdueOnly);
  const [overdueDays, setOverdueDays] = useState(14); // fallback if settings fail to load
  const [orderHistory, setOrderHistory] = useState<OrderHistoryEntry[] | null>(null);
  const [historyNames, setHistoryNames] = useState<Record<string, string>>({});
  const [historyError, setHistoryError] = useState(false);
  
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [isLoading, setIsLoading] = useState(true);
  
  // Unified Infinite Scroll for both Mobile and Desktop
  const [displayCount, setDisplayCount] = useState(20);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const { setHeaderAction } = useHeaderAction();
  const { toasts, removeToast, success, error, info } = useToast();

  // Calculate min/max dates from orders data
  const [minMaxDates, setMinMaxDates] = useState<{ min: string; max: string }>({
    min: format(new Date(), 'yyyy-MM-dd'),
    max: format(new Date(), 'yyyy-MM-dd'),
  });

  const [selectedOrder, setSelectedOrder] = useState<OrderWithInventory | null>(null);
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<OrderWithInventory | null>(null);
  const [isNewOrderOpen, setIsNewOrderOpen] = useState(false);
  const [availableItems, setAvailableItems] = useState<InventoryItem[]>([]);
  const [isItemSelectorOpen, setIsItemSelectorOpen] = useState(false);
  const [selectedOrderItems, setSelectedOrderItems] = useState<SelectedItem[]>([]);

  // Track which order rows are expanded in the desktop table
  const [expandedTableRows, setExpandedTableRows] = useState<Set<number>>(new Set());
  // Track which items are expanded in the view/edit modals
  const [expandedViewItems, setExpandedViewItems] = useState<Set<number>>(new Set());
  const [expandedEditItems, setExpandedEditItems] = useState<Set<number>>(new Set());

  const toggleTableRow = (orderId: number) => {
    setExpandedTableRows(prev => {
      const next = new Set(prev);
      next.has(orderId) ? next.delete(orderId) : next.add(orderId);
      return next;
    });
  };

  const toggleViewItem = (itemId: number) => {
    setExpandedViewItems(prev => {
      const next = new Set(prev);
      next.has(itemId) ? next.delete(itemId) : next.add(itemId);
      return next;
    });
  };

  const toggleEditItem = (itemId: number) => {
    setExpandedEditItems(prev => {
      const next = new Set(prev);
      next.has(itemId) ? next.delete(itemId) : next.add(itemId);
      return next;
    });
  };
  const [newOrderForm, setNewOrderForm] = useState({
    orderDate: '', // Installation date
    customerNumber: '',
    customerName: '',
    carModel: '',
    carPlate: '',
    sellingPriceRm: 0,
    depositReceived: 0,
    orderStatus: 'Pending Installation' as OrderStatus, // Default status
    dueDate: '',
    installationTime: '',
    installationLocation: 'JB',
    remarks: ''
  });

  // Enquiry -> order: open the new-order dialog pre-filled (state set by the Enquiries page).
  const routerLocation = useLocation();
  const routerNavigate = useNavigate();
  const enquiryIdRef = useRef<number | null>(null);
  useEffect(() => {
    const p = (routerLocation.state as { prefillFromEnquiry?: { enquiryId: number; customerName: string; customerNumber: string; carModel: string; remarks: string } } | null)?.prefillFromEnquiry;
    if (!p) return;
    enquiryIdRef.current = p.enquiryId;
    setNewOrderForm(f => ({ ...f, customerName: p.customerName, customerNumber: p.customerNumber, carModel: p.carModel, remarks: p.remarks }));
    handleOpenNewOrder();
    routerNavigate(routerLocation.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!scrollContainerRef.current) return;
    
    const container = scrollContainerRef.current;
    
    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      // Load more when user scrolls to within 100px of bottom
      if (scrollHeight - scrollTop - clientHeight < 100) {
        setDisplayCount(prev => Math.min(prev + 20, filtered.length));
      }
    };
    
    container.addEventListener('scroll', handleScroll);
    return () => container.removeEventListener('scroll', handleScroll);
  }, [filtered.length]);
  
  // Reset display count when filters change
  useEffect(() => {
    setDisplayCount(20);
  }, [filtered]);
  
  // Save filters to localStorage whenever they change
  useEffect(() => {
    const filters = {
      statuses: Array.from(selectedStatuses),
      paymentStatuses: Array.from(selectedPaymentStatuses),
      startDate,
      endDate,
      sortBy,
      overdueOnly,
    };
    localStorage.setItem('ordersFilters', JSON.stringify(filters));
  }, [selectedStatuses, selectedPaymentStatuses, startDate, endDate, sortBy, overdueOnly]);

  useEffect(() => {
    operationsApi.settings.get()
      .then((s) => { if (Number.isFinite(s.overdue_days)) setOverdueDays(s.overdue_days); })
      .catch((err) => console.warn('Could not load overdue settings, using 14 days:', err));
  }, []);

  
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    setHeaderAction(
      <Button 
        onClick={handleOpenNewOrder}
        size="sm"
        className="bg-red-600 hover:bg-red-700"
      >
        <Plus className="h-4 w-4 mr-1" />
        <span className="hidden sm:inline">Create Order</span>
        <span className="sm:hidden">New</span>
      </Button>
    );
    return () => setHeaderAction(null);
  }, [setHeaderAction]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(event.target as Node)) {
        setIsFilterOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const data = await api.orders.getAllWithInventory();
      
      // Don't sort here - let the filtering useEffect handle it
      setOrders(data);
      
      // Calculate min/max dates from orders data (using created_at)
      if (data.length > 0) {
        const dates = data
          .map(order => {
            if (!order.createdAt) return null;
            return parseISO(order.createdAt);
          })
          .filter(date => date !== null) as Date[];
        
        if (dates.length > 0) {
          const minDate = new Date(Math.min(...dates.map(d => d.getTime())));
          const maxDate = new Date(Math.max(...dates.map(d => d.getTime())));
          setMinMaxDates({
            min: format(minDate, 'yyyy-MM-dd'),
            max: format(maxDate, 'yyyy-MM-dd'),
          });
        }
      }
    } catch (err) {
      console.error('Error loading orders:', err);
      error('Failed to load orders');
    }
    setIsLoading(false);
  };

  useEffect(() => {
    let result = [...orders]; // Create a copy to avoid mutating state
    
    // Filter by status (only filter when not all options are selected)
    if (selectedStatuses.size < ALL_ORDER_STATUSES.length) {
      result = result.filter(o => {
        const effectiveStatus = getEffectiveStatus(o);
        return selectedStatuses.has(effectiveStatus);
      });
    }
    
    // Filter by payment status (only filter when not all options are selected)
    if (selectedPaymentStatuses.size < ALL_PAYMENT_STATUSES.length) {
      result = result.filter(o => {
        const isPaid = o.paymentClear;
        return selectedPaymentStatuses.has(isPaid ? 'Paid' : 'Unpaid');
      });
    }
    
    if (overdueOnly) {
      result = result.filter(o => isOrderOverdue(o, overdueDays));
    }

    // Filter by date range (based on order creation date - created_at)
    if (startDate || endDate) {
      result = result.filter(o => {
        if (!o.createdAt) return true; // Include if no created_at (shouldn't happen)
        
        const orderCreatedDate = parseISO(o.createdAt);
        
        if (startDate) {
          const start = new Date(startDate);
          start.setHours(0, 0, 0, 0);
          if (orderCreatedDate < start) return false;
        }
        
        if (endDate) {
          const end = new Date(endDate);
          end.setHours(23, 59, 59, 999);
          if (orderCreatedDate > end) return false;
        }
        
        return true;
      });
    }
    
    // Filter by search term
    if (search.trim()) {
      const lowerSearch = search.toLowerCase();
      result = result.filter(o => 
        o.customerNumber.toLowerCase().includes(lowerSearch) ||
        o.customerName?.toLowerCase().includes(lowerSearch) ||
        o.productName?.toLowerCase().includes(lowerSearch) ||
        o.carModel?.toLowerCase().includes(lowerSearch) ||
        (plateKey(lowerSearch).length >= 2 && plateKey(o.carPlate).includes(plateKey(lowerSearch)))
      );
    }
    
    // Sort
    result.sort((a, b) => {
      if (sortBy === 'date-desc') {
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      } else if (sortBy === 'date-asc') {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      } else if (sortBy === 'price-desc') {
        return b.sellingPriceRm - a.sellingPriceRm;
      } else if (sortBy === 'price-asc') {
        return a.sellingPriceRm - b.sellingPriceRm;
      } else if (sortBy === 'profit-desc') {
        return (b.profitRm || 0) - (a.profitRm || 0);
      }
      return 0;
    });
    
    setFiltered(result);
  }, [search, selectedStatuses, selectedPaymentStatuses, startDate, endDate, orders, sortBy, overdueOnly, overdueDays]);

  // Calculate items to display
  const displayedOrders = filtered.slice(0, displayCount);

  const toggleStatusFilter = (status: string) => {
    const newStatuses = new Set(selectedStatuses);
    
    if (newStatuses.has(status)) {
      newStatuses.delete(status);
    } else {
      newStatuses.add(status);
    }
    
    setSelectedStatuses(newStatuses);
  };

  const togglePaymentFilter = (status: string) => {
    const newStatuses = new Set(selectedPaymentStatuses);
    
    if (newStatuses.has(status)) {
      newStatuses.delete(status);
    } else {
      newStatuses.add(status);
    }
    
    setSelectedPaymentStatuses(newStatuses);
  };

  const clearAllFilters = () => {
    setSelectedStatuses(new Set(ALL_ORDER_STATUSES));
    setSelectedPaymentStatuses(new Set(ALL_PAYMENT_STATUSES));
    setStartDate('');
    setEndDate('');
    setOverdueOnly(false);
  };

  const getActiveFilterCount = () => {
    // Count individual unchecked (excluded) options across all filter groups
    const uncheckedStatuses = ALL_ORDER_STATUSES.length - selectedStatuses.size;
    const uncheckedPayments = ALL_PAYMENT_STATUSES.length - selectedPaymentStatuses.size;
    const dateActive = (startDate || endDate) ? 1 : 0;
    return uncheckedStatuses + uncheckedPayments + dateActive + (overdueOnly ? 1 : 0);
  };

  const getFilterButtonText = () => {
    const count = getActiveFilterCount();
    if (count === 0) return 'Filter';
    return `Filter (${count})`;
  };

  const handleCreateOrder = async () => {
    try {
      if (selectedOrderItems.length === 0) {
        error('Please select at least one item for the order');
        return;
      }

      const totalCostRm = selectedOrderItems.reduce(
        (sum, item) => sum + item.unitCostRm * item.quantity,
        0
      );
      const balanceRm = newOrderForm.sellingPriceRm - newOrderForm.depositReceived;
      // Only calculate profit if selling price is provided (not null/0)
      const profitRm = newOrderForm.sellingPriceRm > 0 ? newOrderForm.sellingPriceRm - totalCostRm : 0;

      // Calculate total selling price from items
      const totalSellingPrice = selectedOrderItems.reduce(
        (sum, item) => sum + item.sellingPriceRm * item.quantity,
        0
      );

      const createdOrder = await api.orders.create(
        {
          orderDate: newOrderForm.orderDate || '', // Empty by default - set when appointment is scheduled
          customerNumber: newOrderForm.customerNumber,
          customerName: newOrderForm.customerName,
          carModel: newOrderForm.carModel,
          carPlate: newOrderForm.carPlate,
          inventoryId: null, // No longer using single inventory ID
          totalCostRm,
          sellingPriceRm: totalSellingPrice, // Use calculated total from items
          depositReceived: newOrderForm.depositReceived,
          balanceRm: totalSellingPrice - newOrderForm.depositReceived,
          profitRm: totalSellingPrice - totalCostRm,
          orderStatus: newOrderForm.orderStatus, // Use selected status
          dueDate: newOrderForm.dueDate || null,
          paymentClear: false,
          installationTime: newOrderForm.installationTime,
          installationLocation: newOrderForm.installationLocation,
          remarks: newOrderForm.remarks
        },
        selectedOrderItems.map(item => ({
          inventoryId: item.inventoryId,
          quantity: item.quantity,
          unitCostRm: item.actualCostRm, // Actual cost from inventory
          sellingPriceRm: item.sellingPriceRm, // Selling price per unit
        }))
      );

      if (enquiryIdRef.current !== null) {
        const enquiryId = enquiryIdRef.current;
        enquiryIdRef.current = null;
        try {
          await operationsApi.enquiries.update(enquiryId, { order_id: createdOrder.id });
        } catch (linkErr) {
          console.error('Order created but enquiry could not be linked:', linkErr);
          error('Order created, but the enquiry could not be marked as converted.');
        }
      }

      loadData();
      setIsNewOrderOpen(false);
      setSelectedOrderItems([]);
      setNewOrderForm({
        orderDate: '', customerNumber: '', customerName: '', carModel: '', carPlate: '',
        sellingPriceRm: 0, depositReceived: 0, orderStatus: 'Pending Installation', dueDate: '',
        installationTime: '', installationLocation: 'JB', remarks: ''
      });
      success('Order created successfully!');
    } catch (err) {
      console.error('Error creating order:', err);
      error('Failed to create order. Please try again.');
    }
  };

  const handleOpenNewOrder = async () => {
    try {
      const items = await api.inventory.getAvailableForOrder();
      setAvailableItems(items);
      setSelectedOrderItems([]);
      setIsNewOrderOpen(true);
    } catch (err) {
      console.error('Error loading available items:', err);
      error('Failed to load available items.');
    }
  };

  const handleView = (order: OrderWithInventory) => {
    setSelectedOrder(order);
    setExpandedViewItems(new Set());
    setIsViewOpen(true);
    setOrderHistory(null);
    setHistoryError(false);
    operationsApi.orders.history(order.id).then(setOrderHistory).catch(() => setHistoryError(true));
    staffNames().then(setHistoryNames).catch(() => setHistoryNames({}));
  };

  const handleEdit = (order: OrderWithInventory) => {
    setEditForm(order);
    setExpandedEditItems(new Set());
    setIsEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (editForm) {
      try {
        const balanceRm = editForm.sellingPriceRm - editForm.depositReceived;
        // Only calculate profit if selling price is provided (not null/0)
        const profitRm = editForm.sellingPriceRm > 0 ? editForm.sellingPriceRm - editForm.totalCostRm : 0;
        
        // Only include fields that belong to the orders table
        const updates = {
          id: editForm.id,
          orderDate: editForm.orderDate,
          customerNumber: editForm.customerNumber,
          customerName: editForm.customerName,
          carModel: editForm.carModel,
          carPlate: editForm.carPlate,
          inventoryId: editForm.inventoryId,
          totalCostRm: editForm.totalCostRm,
          sellingPriceRm: editForm.sellingPriceRm,
          depositReceived: editForm.depositReceived,
          balanceRm,
          profitRm,
          orderStatus: editForm.orderStatus,
          dueDate: editForm.dueDate || null,
          paymentClear: editForm.paymentClear,
          installationTime: editForm.installationTime,
          installationLocation: editForm.installationLocation,
          remarks: editForm.remarks,
          createdAt: editForm.createdAt,
          updatedAt: editForm.updatedAt,
        };
        
        await api.orders.update(editForm.id, updates);
        setOrders(orders.map(o => o.id === editForm.id ? {...o, ...updates} as OrderWithInventory : o));
        setIsEditOpen(false);
        setEditForm(null);
        success('Order updated successfully!');
      } catch (err) {
        console.error('Error updating order:', err);
        error('Failed to update order. Please try again.');
      }
    }
  };

  const handleDelete = async (order: OrderWithInventory) => {
    if (confirm(`Are you sure you want to delete this order for ${order.customerNumber}?`)) {
      try {
        await api.orders.delete(order.id);
        setOrders(orders.filter(o => o.id !== order.id));
        success('Order deleted successfully!');
      } catch (err) {
        console.error('Error deleting order:', err);
        error('Failed to delete order. Please try again.');
      }
    }
  };

  const handleToggleOrderSelection = (orderId: number) => {
    const newSelected = new Set(selectedOrderIds);
    if (newSelected.has(orderId)) {
      newSelected.delete(orderId);
    } else {
      const orderToSelect = orders.find(o => o.id === orderId);
      if (orderToSelect && newSelected.size > 0) {
        const firstSelectedId = Array.from(newSelected)[0];
        const firstSelectedOrder = orders.find(o => o.id === firstSelectedId);
        if (firstSelectedOrder && firstSelectedOrder.customerNumber !== orderToSelect.customerNumber) {
          error('You can only select orders from the same customer.');
          return;
        }
      }
      newSelected.add(orderId);
    }
    setSelectedOrderIds(newSelected);
  };

  const handleDownloadInvoicePdf = async (ordersToDownload: OrderWithInventory[]) => {
    if (ordersToDownload.length === 0) return;
    
    // Prevent spam clicking
    if (isDownloadingInvoice) {
      info('Invoice is already being generated. Please wait...');
      return;
    }
    
    setIsDownloadingInvoice(true);
    
    try {
      const firstOrder = ordersToDownload[0];
      
      let location: 'KL' | 'JB' = 'KL';
      const locStr = (firstOrder.installationLocation || '').toLowerCase();
      if (locStr.includes('jb') || locStr.includes('johor')) {
        location = 'JB';
      }

      let countryCode = '';
      let phoneNumber = firstOrder.customerNumber || '';
      if (phoneNumber.startsWith('0')) {
        countryCode = '+60';
      }

      // Build invoice items from order items
      const invoiceItems: Array<{id: string, name: string, price: number, quantity: number}> = [];
      
      for (const order of ordersToDownload) {
        if (order.items && order.items.length > 0) {
          // Order has multiple items - add each item separately
          for (const item of order.items) {
            invoiceItems.push({
              id: `${order.id}-${item.id}`,
              name: item.productName,
              price: item.sellingPriceRm, // Use selling price, not cost
              quantity: item.quantity,
            });
          }
        } else {
          // Legacy order with single item (backward compatibility)
          invoiceItems.push({
            id: order.id.toString(),
            name: order.productName || 'Product',
            price: order.sellingPriceRm,
            quantity: 1,
          });
        }
      }

      const issued = new Date();
      const pad = (n: number) => n.toString().padStart(2, '0');
      const invoiceData: TemplateInvoiceData = {
        invoiceNumber: `${issued.getFullYear()}${pad(issued.getMonth() + 1)}${pad(issued.getDate())}-${pad(issued.getHours())}${pad(issued.getMinutes())}`,
        issuedAt: issued.toISOString(),
        location,
        customerName: '', // Don't show customer name in invoice
        countryCode,
        phoneNumber,
        carModel: firstOrder.carModel || '',
        carPlate: firstOrder.carPlate || '',
        remarks: ordersToDownload.map(o => o.remarks).filter(Boolean).join('; '),
        items: invoiceItems,
        ...invoiceDepositTotals(ordersToDownload),
      };

      await downloadTemplateBasedPDF(invoiceData, `Invoice_${invoiceData.phoneNumber}_${issued.getTime()}.pdf`);
      success('Invoice downloaded successfully!');
      // Keep a copy for the Past Invoices page. The download has already succeeded, so a failed save
      // (e.g. the invoices migration not applied yet) is reported in the console only.
      operationsApi.invoices.create({
        invoice_number: invoiceData.invoiceNumber!,
        issued_at: invoiceData.issuedAt!,
        order_ids: ordersToDownload.map(o => o.id),
        customer_number: phoneNumber,
        car_model: invoiceData.carModel,
        car_plate: invoiceData.carPlate,
        location,
        item_count: invoiceItems.reduce((n, i) => n + i.quantity, 0),
        total_rm: Math.round(invoiceItems.reduce((s, i) => s + i.price * i.quantity, 0) * 100) / 100,
        deposit_rm: invoiceData.depositReceived ?? 0,
        balance_rm: invoiceData.balanceDue ?? 0,
        data: invoiceData,
      }).catch(err => console.warn('Invoice downloaded but not saved to Past Invoices:', err));
      setSelectedOrderIds(new Set()); // Clear selection after download
    } catch (err) {
      console.error('Error generating PDF:', err);
      error('Failed to generate PDF. Please try again.');
    } finally {
      setIsDownloadingInvoice(false);
    }
  };

  const handleDownloadSelected = () => {
    const selectedOrders = orders.filter(o => selectedOrderIds.has(o.id));
    handleDownloadInvoicePdf(selectedOrders);
  };

  const getEffectiveStatus = (order: OrderWithInventory): string => {
    // If it's already completed or cancelled, keep that status
    if (order.orderStatus === 'Completed' || order.orderStatus === 'Cancelled') {
      return order.orderStatus;
    }

    // If order is pending installation, it might be in transit
    const transitStatuses = ['Pending Dispatch', 'Pending Delivery', 'Delivery In Progress'];
    if (transitStatuses.includes(order.inventoryStatus)) {
      return order.inventoryStatus;
    }

    return order.orderStatus;
  };

  const getStatusBadge = (status: string) => {
    if (status === 'Completed') return 'success';
    if (status === 'Pending Installation') return 'pending_installation';
    if (status === 'Cancelled') return 'destructive';
    if (status === 'Pending Dispatch') return 'pending_dispatch';
    if (status === 'Pending Delivery') return 'pending_delivery';
    if (status === 'Delivery In Progress') return 'delivery_in_progress';
    if (status === 'Ready Stock') return 'ready_stock';
    if (status === 'Sold Out') return 'sold_out';
    return 'secondary';
  };

  // Color dots for order status dropdown — mirrors badge colours
  const orderStatusColorMap: Record<string, string> = {
    'Pending Dispatch': 'bg-red-500',
    'Pending Delivery': 'bg-amber-600',
    'Delivery In Progress': 'bg-orange-500',
    'Pending Installation': 'bg-yellow-500',
    'Completed': 'bg-green-500',
    'Cancelled': 'bg-slate-400',
  };

  const formatCurrencyRMB = (amount: number) => {
    return `¥${amount.toFixed(2)}`;
  };

  return (
    <div className="flex flex-col h-full">
      <ToastContainer toasts={toasts} onClose={removeToast} />
      
      {/* Loading Spinner Overlay */}
      {isLoading && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      )}

      {/* Search and Filter - Fixed at top */}
      <div className="shrink-0 mb-4">
        <div className="flex flex-col gap-3">
          {/* Desktop: All in one row, Mobile: Stacked */}
          <div className="flex flex-col md:flex-row gap-2">
            {/* Search */}
            <div className="relative flex-1 md:max-w-md">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
              <Input 
                placeholder="Search by customer, product, car model, car plate..." 
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            
            {/* Filter */}
            <div className="relative md:w-32" ref={filterRef}>
              <button
                onClick={() => setIsFilterOpen(!isFilterOpen)}
                className="w-full h-10 px-3 rounded-md border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 hover:bg-slate-50 transition-colors text-left flex items-center justify-between"
                title="Filter by status"
              >
                <span className="truncate">{getFilterButtonText()}</span>
                <Filter className="h-4 w-4 text-slate-500 ml-2 shrink-0" />
              </button>
              
              {isFilterOpen && (
                <div className="absolute top-full left-0 right-0 md:left-auto md:right-auto md:w-96 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-50 py-2 max-h-[70vh] overflow-y-auto">
                  <div className="px-3 py-2 flex justify-between items-center border-b border-slate-200 sticky top-0 bg-white">
                    <div className="text-xs font-semibold text-slate-500 uppercase">Filters</div>
                    <button
                      onClick={clearAllFilters}
                      className="text-xs text-red-600 hover:text-red-700 font-medium"
                    >
                      Clear All
                    </button>
                  </div>
                  
                  {/* Date Range Filter */}
                  <div className="px-3 py-3 border-b border-slate-200">
                    <div className="text-xs font-semibold text-slate-700 mb-3">Date Range</div>
                    <DateRangeSlider
                      minDate={minMaxDates.min}
                      maxDate={minMaxDates.max}
                      startDate={startDate}
                      endDate={endDate}
                      onRangeChange={(start, end) => {
                        setStartDate(start);
                        setEndDate(end);
                      }}
                    />
                  </div>

                  {/* Order Status Filter */}
                  <div className="px-3 py-3 border-b border-slate-200">
                    <div className="text-xs font-semibold text-slate-700 mb-2">Order Status</div>
                    <div>
                      {['Pending Dispatch', 'Pending Delivery', 'Delivery In Progress', 'Pending Installation', 'Completed', 'Cancelled'].map((status) => (
                        <label
                          key={status}
                          className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 cursor-pointer transition-colors rounded"
                        >
                          <input
                            type="checkbox"
                            checked={selectedStatuses.has(status)}
                            onChange={() => toggleStatusFilter(status)}
                            className="w-4 h-4 text-red-600 rounded focus:ring-2 focus:ring-red-500"
                          />
                          <span className="text-sm text-slate-700">{status}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Payment Status Filter */}
                  <div className="px-3 py-3 border-b border-slate-200">
                    <div className="text-xs font-semibold text-slate-700 mb-2">Payment Status</div>
                    <div>
                      {['Paid', 'Unpaid'].map((status) => (
                        <label
                          key={status}
                          className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 cursor-pointer transition-colors rounded"
                        >
                          <input
                            type="checkbox"
                            checked={selectedPaymentStatuses.has(status)}
                            onChange={() => togglePaymentFilter(status)}
                            className="w-4 h-4 text-red-600 rounded focus:ring-2 focus:ring-red-500"
                          />
                          <span className="text-sm text-slate-700">{status}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Overdue Filter */}
                  <div className="px-3 py-3 border-b border-slate-200">
                    <label className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 cursor-pointer transition-colors rounded">
                      <input
                        type="checkbox"
                        checked={overdueOnly}
                        onChange={() => setOverdueOnly(!overdueOnly)}
                        className="w-4 h-4 text-red-600 rounded focus:ring-2 focus:ring-red-500"
                      />
                      <span className="text-sm text-slate-700">Overdue only</span>
                    </label>
                  </div>

                  {/* Filter Actions */}
                  <div className="px-3 py-2 flex justify-end items-center sticky bottom-0 bg-white border-t border-slate-200">
                    <button
                      onClick={() => setIsFilterOpen(false)}
                      className="text-xs text-red-600 hover:text-red-700 font-medium"
                    >
                      Close
                    </button>
                  </div>
                </div>
              )}
            </div>
            
            {/* Sort */}
            <Select 
              value={sortBy} 
              onValueChange={setSortBy} 
              options={[
                { value: 'date-desc', label: 'Latest Date' },
                { value: 'date-asc', label: 'Oldest Date' },
                { value: 'price-desc', label: 'Highest Price' },
                { value: 'price-asc', label: 'Lowest Price' },
                ...(isManager ? [{ value: 'profit-desc', label: 'Highest Profit' }] : [])
              ]} 
              className="md:w-40" 
            />
          </div>
          
          {/* Bulk Actions (if items selected) */}
          {selectedOrderIds.size > 0 && (
            <Button
              onClick={handleDownloadSelected}
              disabled={isDownloadingInvoice}
              className={`w-full ${
                isDownloadingInvoice 
                  ? 'bg-blue-400 cursor-not-allowed' 
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              <Download className={`h-4 w-4 mr-2 ${isDownloadingInvoice ? 'animate-pulse' : ''}`} />
              {isDownloadingInvoice ? 'Generating...' : `Download Invoice (${selectedOrderIds.size})`}
            </Button>
          )}
        </div>
      </div>

      {/* Content Area - Scrollable */}
      <div className="flex-1 min-h-0 mb-4">
        {/* Mobile Card View */}
        {isMobile ? (
          <div ref={scrollContainerRef} className="h-full overflow-y-auto space-y-3 pb-20">
          {displayedOrders.map(order => (
            <Card key={order.id}>
              <CardContent className="p-4">
                {/* Header with Action Buttons */}
                <div className="flex items-center justify-between mb-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-600">
                      {order.createdAt ? format(parseISO(order.createdAt), 'dd/MM/yyyy') : '-'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      className="w-5 h-5 mr-1.5 rounded cursor-pointer"
                      aria-label="Select for invoice"
                      checked={selectedOrderIds.has(order.id)}
                      onChange={() => handleToggleOrderSelection(order.id)}
                    />
                    <button 
                      onClick={() => handleView(order)}
                      className="p-2.5 hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      title="View" aria-label="View"
                    >
                      <Eye className="h-5 w-5 text-slate-600" />
                    </button>
                    <button 
                      onClick={() => handleDownloadInvoicePdf([order])}
                      disabled={isDownloadingInvoice}
                      className={`p-2.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        isDownloadingInvoice 
                          ? 'bg-slate-100 cursor-not-allowed opacity-50' 
                          : 'hover:bg-slate-100'
                      }`}
                      title={isDownloadingInvoice ? "Generating invoice..." : "Download Invoice"}
                    >
                      <Download className={`h-5 w-5 ${isDownloadingInvoice ? 'text-slate-400 animate-pulse' : 'text-slate-600'}`} />
                    </button>
                    <button 
                      onClick={() => handleEdit(order)}
                      className="p-2.5 hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      title="Edit" aria-label="Edit"
                    >
                      <Edit className="h-5 w-5 text-slate-600" />
                    </button>
                    <button 
                      onClick={() => handleDelete(order)}
                      className="p-2.5 hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      title="Delete" aria-label="Delete"
                    >
                      <Trash2 className="h-5 w-5 text-slate-600" />
                    </button>
                  </div>
                </div>

                {/* Order Info */}
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-slate-900 text-base">
                      {order.items && order.items.length > 1 
                        ? `${order.items.length} Items` 
                        : order.productName}
                    </p>
                    <p className="text-sm text-slate-600 mt-1 whitespace-nowrap">{order.customerNumber}</p>
                    {order.customerName && (
                      <p className="text-sm text-slate-600">{order.customerName}</p>
                    )}
                    {order.carModel && (
                      <p className="text-xs text-slate-500 mt-1">Car: {order.carModel}</p>
                    )}
                    {order.carPlate && (
                      <p className="text-xs text-slate-500">Plate: {order.carPlate}</p>
                    )}
                  </div>
                  <div className="ml-2 flex shrink-0 flex-col items-end gap-1">
                    <Badge variant={getStatusBadge(getEffectiveStatus(order))}>
                      {getEffectiveStatus(order)}
                    </Badge>
                  </div>
                </div>
                
                {/* Financial Details */}
                <div className="space-y-2 text-sm">
                  {isManager && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Total Cost</span>
                    <span className="text-slate-900 font-medium">{formatCurrencyRM(order.totalCostRm)}</span>
                  </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Selling Price</span>
                    <span className="text-slate-900 font-medium">{formatCurrencyRM(order.sellingPriceRm)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Deposit</span>
                    <span className="text-blue-600 font-medium">{formatCurrencyRM(order.depositReceived)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Balance</span>
                    <span className="text-orange-600 font-medium">{formatCurrencyRM(order.balanceRm)}</span>
                  </div>
                  {isManager && (
                  <div className="flex justify-between pt-2 border-t border-slate-100">
                    <span className="text-slate-500">Profit</span>
                    <span className="text-green-600 font-bold">
                      {order.sellingPriceRm > 0 ? formatCurrencyRM(order.profitRm) : '-'}
                    </span>
                  </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Payment</span>
                    <Badge variant={order.paymentClear ? 'success' : 'destructive'} className="text-xs">
                      {order.paymentClear ? 'Paid' : 'Unpaid'}
                    </Badge>
                  </div>
                </div>
                {order.remarks && (
                  <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500 italic">
                    {order.remarks}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
          {displayedOrders.length === 0 && (
            <div className="text-center py-10 text-slate-500">No orders found.</div>
          )}
          {/* Loading indicator for infinite scroll */}
          {displayedOrders.length < filtered.length && (
            <div className="text-center py-4">
              <div className="inline-block w-6 h-6 border-2 border-red-600 border-t-transparent rounded-full animate-spin"></div>
            </div>
          )}
          {/* End of results indicator */}
          {displayedOrders.length > 0 && displayedOrders.length === filtered.length && (
            <div className="text-center py-4 text-sm text-slate-500">
              Showing all {filtered.length} orders
            </div>
          )}
        </div>
      ) : (
        <Card className="h-full flex flex-col">
          <div ref={scrollContainerRef} className="flex-1 overflow-auto">
            <table className="w-full text-sm text-left relative">
              <thead className="text-xs text-slate-500 uppercase bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 w-10 text-center">
                    {/* Header Checkbox can be added if needed, omitted for now */}
                  </th>
                  <th className="px-4 py-3 w-28">Order Date</th>
                  <th className="px-4 py-3 w-64">Customer</th>
                  <th className="px-4 py-3 min-w-[200px]">Product</th>
                  <th className="px-4 py-3 w-32">Car Model</th>
                  <th className="px-4 py-3 w-28">Car Plate</th>
                  <th className="px-4 py-3 w-64">Status</th>
                  <th className="px-4 py-3 w-20">Location</th>
                  {isManager && (
                  <th className="px-4 py-3 text-right w-28">Total Cost</th>
                  )}
                  <th className="px-4 py-3 text-right w-28">Price</th>
                  <th className="px-4 py-3 text-right w-28">Deposit</th>
                  <th className="px-4 py-3 text-right w-28">Balance</th>
                  {isManager && (
                  <th className="px-4 py-3 text-right w-28">Profit</th>
                  )}
                  <th className="px-4 py-3 text-center w-36 sticky right-0 bg-slate-50 z-20 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayedOrders.map(order => (
                  <React.Fragment key={order.id}>
                  <tr className="border-b border-slate-100 hover:bg-slate-50 transition-colors group">
                    <td className="px-4 py-3 text-center">
                      <input
                        type="checkbox"
                        className="w-4 h-4 text-red-600 rounded focus:ring-2 focus:ring-red-500 cursor-pointer"
                        checked={selectedOrderIds.has(order.id)}
                        onChange={() => handleToggleOrderSelection(order.id)}
                      />
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {order.createdAt ? format(parseISO(order.createdAt), 'dd/MM/yyyy') : '-'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-900 font-medium whitespace-nowrap">{order.customerNumber}</span>
                        {order.customerName && (
                          <span className="text-slate-500 text-xs truncate">({order.customerName})</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {order.items && order.items.length > 1 ? (
                        <button
                          onClick={() => toggleTableRow(order.id)}
                          className="flex items-center gap-1.5 text-left hover:text-red-600 transition-colors group/expand"
                        >
                          <span className="font-medium">{order.items.length} Items</span>
                          {expandedTableRows.has(order.id)
                            ? <ChevronUp className="h-3.5 w-3.5 text-slate-400 group-hover/expand:text-red-500" />
                            : <ChevronDown className="h-3.5 w-3.5 text-slate-400 group-hover/expand:text-red-500" />
                          }
                        </button>
                      ) : (
                        <span>{order.productName || '-'}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{order.carModel || '-'}</td>
                    <td className="px-4 py-3 text-slate-600">{order.carPlate || '-'}</td>
                    <td className="px-4 py-3">
                      <Badge variant={getStatusBadge(order.orderStatus)}>{order.orderStatus}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                      {order.installationLocation || '-'}
                    </td>
                    {isManager && (
                    <td className="px-4 py-3 text-right font-medium text-slate-700">{formatCurrencyRM(order.totalCostRm)}</td>
                    )}
                    <td className="px-4 py-3 text-right font-medium">{formatCurrencyRM(order.sellingPriceRm)}</td>
                    <td className="px-4 py-3 text-right text-blue-600">{formatCurrencyRM(order.depositReceived)}</td>
                    <td className="px-4 py-3 text-right text-orange-600">{formatCurrencyRM(order.balanceRm)}</td>
                    {isManager && (
                    <td className="px-4 py-3 text-right text-green-600 font-medium">
                      {order.sellingPriceRm > 0 ? formatCurrencyRM(order.profitRm) : '-'}
                    </td>
                    )}
                    <td className="px-4 py-3 sticky right-0 bg-white group-hover:bg-slate-50 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">
                      <div className="flex items-center justify-center gap-2">
                        <button 
                          onClick={() => handleView(order)}
                          className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors"
                          title="View"
                        >
                          <Eye className="h-4 w-4 text-slate-600" />
                        </button>
                        <button 
                          onClick={() => handleDownloadInvoicePdf([order])}
                          disabled={isDownloadingInvoice}
                          className={`p-1.5 rounded-lg transition-colors ${
                            isDownloadingInvoice 
                              ? 'bg-blue-50 cursor-not-allowed opacity-50' 
                              : 'hover:bg-blue-50'
                          }`}
                          title={isDownloadingInvoice ? "Generating invoice..." : "Download Invoice"}
                        >
                          <Download className={`h-4 w-4 ${isDownloadingInvoice ? 'text-blue-400 animate-pulse' : 'text-blue-600'}`} />
                        </button>
                        <button 
                          onClick={() => handleEdit(order)}
                          className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors"
                          title="Edit"
                        >
                          <Edit className="h-4 w-4 text-slate-600" />
                        </button>
                        <button 
                          onClick={() => handleDelete(order)}
                          className="p-1.5 hover:bg-red-50 rounded-lg transition-colors"
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  {/* Expanded items sub-row */}
                  {expandedTableRows.has(order.id) && order.items && order.items.length > 0 && (
                    <tr className="bg-slate-50/80 border-b border-slate-100">
                      <td colSpan={14} className="px-6 py-3">
                        <div className="space-y-1.5">
                          {order.items.map((item, idx) => (
                            <div key={item.id} className="flex items-center gap-3 text-xs text-slate-700 bg-white rounded-md px-3 py-2 border border-slate-100">
                              <span className="text-slate-400 font-mono w-4 shrink-0">{idx + 1}.</span>
                              <span className="font-medium flex-1 min-w-0 truncate">{item.productName}</span>
                              <Badge variant="secondary" className="text-xs shrink-0">Qty: {item.quantity}</Badge>
                              {item.inventoryStatus && (
                                <Badge variant={getStatusBadge(item.inventoryStatus)} className="text-xs shrink-0">{item.inventoryStatus}</Badge>
                              )}
                              <span className="text-slate-500 shrink-0">{item.location}</span>
                              <span className="text-slate-500 shrink-0 font-mono">{item.trackingNumber}</span>
                              <span className="text-slate-900 font-medium shrink-0">{formatCurrencyRM(item.sellingPriceRm)} × {item.quantity}</span>
                              {isManager && (
                              <span className="text-green-600 font-medium shrink-0">+{formatCurrencyRM((item.sellingPriceRm - item.actualCostRm) * item.quantity)}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                ))}
                {displayedOrders.length === 0 && (
                  <tr>
                    <td colSpan={14} className="px-4 py-8 text-center text-slate-500">No orders found.</td>
                  </tr>
                )}
              </tbody>
            </table>
            
            {/* Loading indicator for desktop infinite scroll */}
            {displayedOrders.length < filtered.length && (
              <div className="text-center py-6 border-t border-slate-100">
                <div className="inline-block w-6 h-6 border-2 border-red-600 border-t-transparent rounded-full animate-spin"></div>
              </div>
            )}
            
            {/* End of results indicator for desktop */}
            {displayedOrders.length > 0 && displayedOrders.length === filtered.length && (
              <div className="text-center py-6 text-sm text-slate-500 border-t border-slate-100 bg-slate-50/50">
                Showing all {filtered.length} orders
              </div>
            )}
          </div>
        </Card>
      )}
      </div>

      {/* View Order Dialog */}
      <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
        <DialogContent className="sm:max-w-[600px] max-h-[90dvh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle>Order Details</DialogTitle>
            <DialogDescription>
              View complete information about this order.
            </DialogDescription>
          </DialogHeader>
          {selectedOrder && (
            <div className="space-y-3 mt-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Order Date</label>
                  <p className="text-sm text-slate-900">
                    {selectedOrder.createdAt ? format(parseISO(selectedOrder.createdAt), 'dd/MM/yyyy HH:mm') : '-'}
                  </p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Installation Date</label>
                  <p className="text-sm text-slate-900">{selectedOrder.orderDate || 'Not scheduled'}</p>
                </div>
              </div>
              
              {/* Order Items */}
              <div className="pt-3 border-t">
                <label className="text-xs font-medium text-slate-500 flex items-center gap-1 mb-2">
                  <Package className="h-3.5 w-3.5" />
                  Order Items ({selectedOrder.items?.length || 0})
                </label>
                <div className="space-y-2">
                  {selectedOrder.items && selectedOrder.items.length > 0 ? (
                    selectedOrder.items.map((item, idx) => {
                      const isExpanded = expandedViewItems.has(item.id);
                      return (
                        <div key={item.id} className="border border-slate-200 rounded-lg overflow-hidden">
                          {/* Clickable header row */}
                          <button
                            type="button"
                            onClick={() => toggleViewItem(item.id)}
                            className="w-full flex items-center justify-between px-3 py-2.5 bg-slate-50 hover:bg-slate-100 transition-colors text-left"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs text-slate-400 font-mono shrink-0">{idx + 1}.</span>
                              <span className="font-medium text-sm text-slate-900 truncate">{item.productName}</span>
                              <Badge variant="secondary" className="text-xs shrink-0">Qty: {item.quantity}</Badge>
                              {item.inventoryStatus && (
                                <Badge variant={getStatusBadge(item.inventoryStatus)} className="text-xs shrink-0 hidden sm:inline-flex">
                                  {item.inventoryStatus}
                                </Badge>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0 ml-2">
                              <span className="text-xs font-medium text-slate-700">{formatCurrencyRM(item.sellingPriceRm * item.quantity)}</span>
                              {isExpanded
                                ? <ChevronUp className="h-4 w-4 text-slate-400" />
                                : <ChevronDown className="h-4 w-4 text-slate-400" />
                              }
                            </div>
                          </button>
                          {/* Expanded detail panel */}
                          {isExpanded && (
                            <div className="px-3 py-3 bg-white space-y-2 text-xs text-slate-600 border-t border-slate-100">
                              {item.inventoryStatus && (
                                <div className="flex items-center gap-2">
                                  <span className="text-slate-400 w-16 shrink-0">Status</span>
                                  <Badge variant={getStatusBadge(item.inventoryStatus)} className="text-xs">{item.inventoryStatus}</Badge>
                                </div>
                              )}
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-400 shrink-0">Tracking</span>
                                <span className="font-mono text-right break-all">{item.trackingNumber || '-'}</span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-400 shrink-0">Location</span>
                                <span className="text-right">{item.location || '-'}</span>
                              </div>
                              {item.shippingStatus && (
                                <div className="flex justify-between gap-2">
                                  <span className="text-slate-400 shrink-0">Shipping</span>
                                  <span className="text-blue-600 font-medium text-right">{item.shippingStatus}</span>
                                </div>
                              )}
                              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                                {isManager && (
                                <div className="flex flex-col gap-0.5 text-slate-500">
                                  <span>Cost</span>
                                  <span className="text-right">{formatCurrencyRM(item.actualCostRm)} × {item.quantity} = <span className="font-medium">{formatCurrencyRM(item.actualCostRm * item.quantity)}</span></span>
                                </div>
                                )}
                                <div className="flex flex-col gap-0.5 font-medium text-slate-900">
                                  <span>Selling</span>
                                  <span className="text-right">{formatCurrencyRM(item.sellingPriceRm)} × {item.quantity} = <span>{formatCurrencyRM(item.sellingPriceRm * item.quantity)}</span></span>
                                </div>
                                {isManager && (
                                <div className="flex justify-between gap-2 font-medium text-green-600">
                                  <span>Profit</span>
                                  <span>{formatCurrencyRM((item.sellingPriceRm - item.actualCostRm) * item.quantity)}</span>
                                </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-sm text-slate-500 italic">
                      {selectedOrder.productName || 'No items'}
                    </div>
                  )}
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Customer Number</label>
                  <p className="text-sm text-slate-900">{selectedOrder.customerNumber}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Customer Name</label>
                  <p className="text-sm text-slate-900">{selectedOrder.customerName || '-'}</p>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500">Car Model</label>
                <p className="text-sm text-slate-900">{selectedOrder.carModel || '-'}</p>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500">Car Plate</label>
                <p className="text-sm text-slate-900">{selectedOrder.carPlate || '-'}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Order Status</label>
                  <div className="mt-1">
                    <Badge variant={getStatusBadge(getEffectiveStatus(selectedOrder))}>{getEffectiveStatus(selectedOrder)}</Badge>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Payment Status</label>
                  <div className="mt-1">
                    <Badge variant={selectedOrder.paymentClear ? 'success' : 'destructive'}>
                      {selectedOrder.paymentClear ? 'Paid' : 'Unpaid'}
                    </Badge>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-3 border-t">
                {isManager && (
                <div>
                  <label className="text-xs font-medium text-slate-500">Total Cost</label>
                  <p className="text-base font-bold text-slate-700">{formatCurrencyRM(selectedOrder.totalCostRm)}</p>
                </div>
                )}
                <div>
                  <label className="text-xs font-medium text-slate-500">Selling Price</label>
                  <p className="text-base font-bold text-slate-900">{formatCurrencyRM(selectedOrder.sellingPriceRm)}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Deposit Received</label>
                  <p className="text-base font-bold text-blue-600">{formatCurrencyRM(selectedOrder.depositReceived)}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Balance</label>
                  <p className="text-base font-bold text-orange-600">{formatCurrencyRM(selectedOrder.balanceRm)}</p>
                </div>
              </div>
              {isManager && (
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Profit</label>
                  <p className="text-base font-bold text-green-600">
                    {selectedOrder.sellingPriceRm > 0 ? formatCurrencyRM(selectedOrder.profitRm) : '-'}
                  </p>
                </div>
              </div>
              )}
              {(selectedOrder.installationTime || selectedOrder.installationLocation) && (
                <div className="pt-3 border-t">
                  <label className="text-xs font-medium text-slate-500">Installation</label>
                  {selectedOrder.installationTime && (
                    <p className="text-sm text-slate-900">Time: {selectedOrder.installationTime}</p>
                  )}
                  {selectedOrder.installationLocation && (
                    <p className="text-sm text-slate-900">Location: {selectedOrder.installationLocation}</p>
                  )}
                </div>
              )}
              {selectedOrder.remarks && (
                <div>
                  <label className="text-xs font-medium text-slate-500">Remarks</label>
                  <p className="text-sm text-slate-900 italic">{selectedOrder.remarks}</p>
                </div>
              )}
              {selectedOrder.dueDate && (
                <div>
                  <label className="text-xs font-medium text-slate-500">Due Date</label>
                  <p className="text-sm text-slate-900">{format(parseISO(selectedOrder.dueDate), 'dd/MM/yyyy')}</p>
                </div>
              )}
              <div className="pt-3 border-t">
                <label className="text-xs font-medium text-slate-500">History</label>
                {historyError ? (
                  <p className="text-xs text-slate-400 mt-1">Could not load history.</p>
                ) : orderHistory === null ? (
                  <p className="text-xs text-slate-400 mt-1">Loading...</p>
                ) : orderHistory.length === 0 ? (
                  <p className="text-xs text-slate-400 mt-1">No history yet.</p>
                ) : (
                  <ul className="mt-1 space-y-1.5">
                    {orderHistory.map((h) => (
                      <li key={h.id} className="text-xs text-slate-600">
                        <span className="text-slate-400">{format(new Date(h.changed_at), 'dd/MM/yyyy HH:mm')}</span>
                        {' - '}
                        <span className="text-slate-900">{orderHistoryText(h)}</span>
                        <span className="text-slate-400"> ({(h.changed_by && historyNames[h.changed_by]) || 'System'})</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="pt-3 flex justify-end gap-2">
                <Button variant="outline" onClick={() => setIsViewOpen(false)}>Close</Button>
                <Button onClick={() => { setIsViewOpen(false); handleEdit(selectedOrder); }}>Edit</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Order Dialog */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="sm:max-w-[700px] max-h-[90dvh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle>Edit Order</DialogTitle>
            <DialogDescription>
              Update order details and manage items.
            </DialogDescription>
          </DialogHeader>
          {editForm && (
            <div className="space-y-4 mt-4">
              {/* Order Items Management */}
              <div className="space-y-2">
                <label className="text-sm font-medium flex items-center gap-1">
                  <Package className="h-4 w-4" />
                  Order Items
                </label>
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  {editForm.items && editForm.items.length > 0 ? (
                    editForm.items.map((item, idx) => {
                      const isExpanded = expandedEditItems.has(item.id);
                      return (
                        <div key={item.id} className="border-b border-slate-100 last:border-b-0">
                          {/* Clickable header */}
                          <button
                            type="button"
                            onClick={() => toggleEditItem(item.id)}
                            className="w-full flex items-center justify-between px-3 py-2.5 bg-slate-50 hover:bg-slate-100 transition-colors text-left"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs text-slate-400 font-mono shrink-0">{idx + 1}.</span>
                              <span className="font-medium text-sm text-slate-900 truncate">{item.productName}</span>
                              <Badge variant="secondary" className="text-xs shrink-0">Qty: {item.quantity}</Badge>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 ml-2">
                              <span className="text-xs font-medium text-slate-700">{formatCurrencyRM(item.sellingPriceRm * item.quantity)}</span>
                              {isExpanded
                                ? <ChevronUp className="h-4 w-4 text-slate-400" />
                                : <ChevronDown className="h-4 w-4 text-slate-400" />
                              }
                            </div>
                          </button>
                          {/* Expanded edit panel */}
                          {isExpanded && (
                            <div className="px-3 py-3 bg-white space-y-3">
                              {/* Item info */}
                              <div className="text-xs text-slate-500 space-y-1">
                                <div className="flex justify-between">
                                  <span>Tracking</span>
                                  <span className="font-mono">{item.trackingNumber || '-'}</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>Location</span>
                                  <span>{item.location || '-'}</span>
                                </div>
                                {item.shippingStatus && (
                                  <div className="flex justify-between">
                                    <span>Shipping</span>
                                    <span className="text-blue-600 font-medium">{item.shippingStatus}</span>
                                  </div>
                                )}
                              </div>
                              {/* Edit controls */}
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="text-xs text-slate-500 mb-1 block">Quantity</label>
                                  <input
                                    type="number"
                                    min="1"
                                    value={item.quantity}
                                    onChange={async (e) => {
                                      const newQty = parseInt(e.target.value) || 1;
                                      try {
                                        await api.orderItems.updateQuantity(item.id, newQty);
                                        await loadData();
                                        success('Quantity updated');
                                        setIsEditOpen(false);
                                      } catch (err) {
                                        error('Failed to update quantity');
                                      }
                                    }}
                                    className="w-full px-2 py-1.5 border border-slate-200 rounded text-sm"
                                  />
                                </div>
                                <div>
                                  <label className="text-xs text-slate-500 mb-1 block">Selling Price (RM)</label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={item.sellingPriceRm || 0}
                                    onChange={async (e) => {
                                      const newPrice = parseFloat(e.target.value) || 0;
                                      try {
                                        await api.orderItems.updateSellingPrice(item.id, newPrice);
                                        await loadData();
                                        success('Selling price updated');
                                        setIsEditOpen(false);
                                      } catch (err) {
                                        error('Failed to update selling price');
                                      }
                                    }}
                                    className="w-full px-2 py-1.5 border border-slate-200 rounded text-sm"
                                  />
                                </div>
                              </div>
                              {/* Cost/profit summary */}
                              <div className="text-xs space-y-1.5 pt-1 border-t border-slate-100">
                                {isManager && (
                                <div className="flex flex-col gap-0.5 text-slate-500">
                                  <span>Cost</span>
                                  <span className="text-right">{formatCurrencyRM(item.actualCostRm)} × {item.quantity} = <span className="font-medium">{formatCurrencyRM(item.actualCostRm * item.quantity)}</span></span>
                                </div>
                                )}
                                <div className="flex flex-col gap-0.5 font-medium text-slate-900">
                                  <span>Selling</span>
                                  <span className="text-right">{formatCurrencyRM(item.sellingPriceRm)} × {item.quantity} = <span>{formatCurrencyRM(item.sellingPriceRm * item.quantity)}</span></span>
                                </div>
                                {isManager && (
                                <div className="flex justify-between gap-2 font-medium text-green-600">
                                  <span>Profit</span>
                                  <span>{formatCurrencyRM((item.sellingPriceRm - item.actualCostRm) * item.quantity)}</span>
                                </div>
                                )}
                              </div>
                              {/* Remove button */}
                              <button
                                onClick={async () => {
                                  if (confirm('Remove this item from the order?')) {
                                    try {
                                      await api.orderItems.remove(item.id);
                                      await loadData();
                                      success('Item removed successfully');
                                      setIsEditOpen(false);
                                    } catch (err) {
                                      error('Failed to remove item');
                                    }
                                  }
                                }}
                                className="flex items-center gap-1.5 text-xs text-red-600 hover:text-red-700 transition-colors"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Remove item
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-sm text-slate-500 italic px-3 py-3">No items</p>
                  )}
                  <div className="px-3 py-2 border-t border-slate-100 bg-slate-50">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        try {
                          const items = await api.inventory.getAvailableForOrder();
                          setAvailableItems(items);
                          setSelectedOrderItems([]);
                          setIsItemSelectorOpen(true);
                        } catch (err) {
                          error('Failed to load items');
                        }
                      }}
                      className="w-full"
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Add Items
                    </Button>
                  </div>
                </div>
              </div>

              {/* Installation Date + Time in same row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Installation Date</label>
                  <DatePicker
                    value={editForm.orderDate}
                    onChange={(date) => setEditForm({...editForm, orderDate: date})}
                    format="DD/MM/YYYY"
                    placeholder="Select installation date"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Installation Time</label>
                  <TimePickerSelect
                    value={editForm.installationTime}
                    onChange={(time) => setEditForm({...editForm, installationTime: time})}
                    placeholder="Select time"
                  />
                </div>
              </div>
              
              {/* Due date (optional) */}
              <div className="space-y-2">
                <label className="text-sm font-medium">Due Date (optional)</label>
                <DatePicker
                  value={editForm.dueDate || ''}
                  onChange={(date) => setEditForm({...editForm, dueDate: date || null})}
                  format="YYYY-MM-DD"
                  placeholder="Select due date"
                />
              </div>

              {/* Customer Number - Full width */}
              <div className="space-y-2">
                <label className="text-sm font-medium">Customer Number</label>
                <PhoneInput
                  value={editForm.customerNumber}
                  onChange={(value) => setEditForm({...editForm, customerNumber: value})}
                  placeholder="12-345-6789"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Customer Name</label>
                  <Input
                    value={editForm.customerName}
                    onChange={(e) => setEditForm({...editForm, customerName: e.target.value})}
                    placeholder="Customer name"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Car Model</label>
                  <Input
                    value={editForm.carModel}
                    onChange={(e) => setEditForm({...editForm, carModel: e.target.value})}
                    placeholder="e.g. F30, G30"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Car Plate</label>
                <Input
                  value={editForm.carPlate}
                  onChange={(e) => setEditForm({...editForm, carPlate: e.target.value})}
                  placeholder="e.g. ABC1234"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Selling Price</label>
                  <div className="flex items-center">
                    <span className="inline-flex items-center px-3 h-10 rounded-l-md border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm">
                      RM
                    </span>
                    <Input
                      type="number"
                      value={editForm.sellingPriceRm || ''}
                      onChange={(e) => setEditForm({...editForm, sellingPriceRm: Number(e.target.value)})}
                      placeholder="0.00"
                      className="rounded-l-none"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Deposit</label>
                  <div className="flex items-center">
                    <span className="inline-flex items-center px-3 h-10 rounded-l-md border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm">
                      RM
                    </span>
                    <Input
                      type="number"
                      value={editForm.depositReceived || ''}
                      onChange={(e) => setEditForm({...editForm, depositReceived: Number(e.target.value)})}
                      placeholder="0.00"
                      className="rounded-l-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Order Status</label>
                  <Select
                    value={editForm.orderStatus}
                    onValueChange={(value) => setEditForm({...editForm, orderStatus: value as any})}
                    options={[
                      { value: 'Pending Dispatch', label: 'Pending Dispatch' },
                      { value: 'Pending Delivery', label: 'Pending Delivery' },
                      { value: 'Delivery In Progress', label: 'Delivery In Progress' },
                      { value: 'Pending Installation', label: 'Pending Installation' },
                      { value: 'Completed', label: 'Completed' },
                      { value: 'Cancelled', label: 'Cancelled' },
                    ]}
                    colorMap={orderStatusColorMap}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Payment Status</label>
                  <Select
                    value={editForm.paymentClear ? 'true' : 'false'}
                    onValueChange={(value) => setEditForm({...editForm, paymentClear: value === 'true'})}
                    options={[
                      { value: 'true', label: 'Paid' },
                      { value: 'false', label: 'Unpaid' },
                    ]}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Installation Location</label>
                  <Select
                    value={editForm.installationLocation}
                    onValueChange={(value) => setEditForm({...editForm, installationLocation: value})}
                    options={[
                      { value: 'KL', label: 'KL' },
                      { value: 'JB', label: 'JB' },
                      { value: 'SG', label: 'SG' }
                    ]}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Remarks</label>
                <Input
                  value={editForm.remarks}
                  onChange={(e) => setEditForm({...editForm, remarks: e.target.value})}
                  placeholder="Optional notes"
                />
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setIsEditOpen(false)}>Cancel</Button>
                <Button onClick={handleSaveEdit}>
                  Save Changes
                </Button>
              </DialogFooter>

              {/* Item Selector for Edit (Add Items) - Nest it inside parent content */}
              <ItemSelector
                open={isItemSelectorOpen}
                onOpenChange={(open) => {
                  setIsItemSelectorOpen(open);
                  if (!open && selectedOrderItems.length > 0 && editForm) {
                    // Add selected items to the order
                    (async () => {
                      try {
                        for (const item of selectedOrderItems) {
                          await api.orderItems.add(
                            editForm.id,
                            item.inventoryId,
                            item.quantity,
                            item.unitCostRm
                          );
                        }
                        await loadData();
                        setSelectedOrderItems([]);
                        setIsEditOpen(false);
                        success('Items added successfully');
                      } catch (err) {
                        error('Failed to add items');
                      }
                    })();
                  }
                }}
                availableItems={availableItems}
                selectedItems={selectedOrderItems}
                onItemsChange={setSelectedOrderItems}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Create New Order Dialog */}
      <Dialog 
        open={isNewOrderOpen} 
        onOpenChange={(open) => {
          if (!open) {
            setIsNewOrderOpen(false);
            setSelectedOrderItems([]);
            if (enquiryIdRef.current !== null) {
              // Dialog dismissed before saving: drop the enquiry link and its pre-filled fields.
              enquiryIdRef.current = null;
              setNewOrderForm(f => ({ ...f, customerName: '', customerNumber: '', carModel: '', remarks: '' }));
            }
          }
        }}
      >
        <DialogContent 
          className="sm:max-w-[600px] max-h-[90dvh] overflow-y-auto overflow-x-hidden"
        >
          <DialogHeader>
            <DialogTitle>Create New Order</DialogTitle>
            <DialogDescription>
              Fill in the details below to create a new customer order.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            {/* Item Selection */}
            <div className="space-y-2">
              <label className="text-sm font-medium">Order Items</label>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsItemSelectorOpen(true)}
                className="w-full justify-start"
              >
                <Package className="h-4 w-4 mr-2" />
                {selectedOrderItems.length === 0
                  ? 'Select Items from Ready Stock'
                  : `${selectedOrderItems.length} item(s) selected - ${formatCurrencyRM(
                      selectedOrderItems.reduce((sum, item) => sum + item.sellingPriceRm * item.quantity, 0)
                    )}`}
              </Button>
              {selectedOrderItems.length > 0 && (
                <div className="bg-slate-50 rounded-lg p-3 space-y-1.5">
                  {selectedOrderItems.map((item) => (
                    <div key={item.inventoryId} className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 truncate flex-1">{item.productName}</span>
                      <span className="text-slate-600 ml-2">
                        {item.quantity}× {formatCurrencyRM(item.sellingPriceRm)} = {formatCurrencyRM(item.sellingPriceRm * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            
            {/* Installation Date + Time in same row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Installation Date</label>
                <DatePicker
                  value={newOrderForm.orderDate}
                  onChange={(date) => setNewOrderForm({...newOrderForm, orderDate: date})}
                  format="DD/MM/YYYY"
                  placeholder="Select installation date"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Installation Time</label>
                <TimePickerSelect
                  value={newOrderForm.installationTime}
                  onChange={(time) => setNewOrderForm({...newOrderForm, installationTime: time})}
                  placeholder="Select time"
                />
              </div>
            </div>
            
            {/* Due date (optional) */}
            <div className="space-y-2">
              <label className="text-sm font-medium">Due Date (optional)</label>
              <DatePicker
                value={newOrderForm.dueDate}
                onChange={(date) => setNewOrderForm({...newOrderForm, dueDate: date})}
                format="YYYY-MM-DD"
                placeholder="Select due date"
              />
            </div>

            {/* Customer Number - Full width */}
            <div className="space-y-2">
              <label className="text-sm font-medium">Customer Number</label>
              <PhoneInput
                value={newOrderForm.customerNumber}
                onChange={(value) => setNewOrderForm({...newOrderForm, customerNumber: value})}
                placeholder="12-345-6789"
              />
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Customer Name</label>
                <Input
                  value={newOrderForm.customerName}
                  onChange={(e) => setNewOrderForm({...newOrderForm, customerName: e.target.value})}
                  placeholder="Customer name"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Car Model</label>
                <Input
                  value={newOrderForm.carModel}
                  onChange={(e) => setNewOrderForm({...newOrderForm, carModel: e.target.value})}
                  placeholder="e.g. F30, G30"
                />
              </div>
            </div>
            
            <div className="space-y-2">
              <label className="text-sm font-medium">Car Plate</label>
              <Input
                value={newOrderForm.carPlate}
                onChange={(e) => setNewOrderForm({...newOrderForm, carPlate: e.target.value})}
                placeholder="e.g. ABC1234"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Deposit</label>
                <div className="flex items-center">
                  <span className="inline-flex items-center px-3 h-10 rounded-l-md border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm">
                    RM
                  </span>
                  <Input
                    type="number"
                    value={newOrderForm.depositReceived || ''}
                    onChange={(e) => setNewOrderForm({...newOrderForm, depositReceived: Number(e.target.value)})}
                    placeholder="0.00"
                    className="rounded-l-none"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Total Selling Price</label>
                <div className="flex items-center h-10 px-3 rounded-md border border-slate-200 bg-slate-50 text-slate-700 font-medium">
                  {formatCurrencyRM(selectedOrderItems.reduce((sum, item) => sum + item.sellingPriceRm * item.quantity, 0))}
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-xs text-slate-500">
                Balance: {formatCurrencyRM(
                  selectedOrderItems.reduce((sum, item) => sum + item.sellingPriceRm * item.quantity, 0) - 
                  (newOrderForm.depositReceived || 0)
                )}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Order Status</label>
                <Select
                  value={newOrderForm.orderStatus}
                  onValueChange={(value) => setNewOrderForm({...newOrderForm, orderStatus: value as OrderStatus})}
                  options={[
                    { value: 'Pending Dispatch', label: 'Pending Dispatch' },
                    { value: 'Pending Delivery', label: 'Pending Delivery' },
                    { value: 'Delivery In Progress', label: 'Delivery In Progress' },
                    { value: 'Pending Installation', label: 'Pending Installation' },
                    { value: 'Completed', label: 'Completed' },
                    { value: 'Cancelled', label: 'Cancelled' },
                  ]}
                  colorMap={orderStatusColorMap}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Installation Location (Optional)</label>
                <Select
                  value={newOrderForm.installationLocation}
                  onValueChange={(value) => setNewOrderForm({...newOrderForm, installationLocation: value})}
                  options={[
                    { value: 'KL', label: 'KL' },
                    { value: 'JB', label: 'JB' },
                    { value: 'SG', label: 'SG' }
                  ]}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Remarks</label>
                <Input
                  value={newOrderForm.remarks}
                  onChange={(e) => setNewOrderForm({...newOrderForm, remarks: e.target.value})}
                  placeholder="Optional notes"
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsNewOrderOpen(false)}>Cancel</Button>
              <Button
                onClick={handleCreateOrder}
                disabled={selectedOrderItems.length === 0}
              >
                Create Order
              </Button>
            </DialogFooter>

            {/* Item Selector Dialog - Nest it inside parent content */}
            <ItemSelector
              open={isItemSelectorOpen}
              onOpenChange={setIsItemSelectorOpen}
              availableItems={availableItems}
              selectedItems={selectedOrderItems}
              onItemsChange={setSelectedOrderItems}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
