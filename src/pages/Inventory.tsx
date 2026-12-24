import { useEffect, useState, useRef } from 'react';
import { api } from '../services/api';
import { InventoryItem, FavoriteProduct, InventoryStatus } from '../types';
import { formatCurrencyRM } from '../lib/utils';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../components/ui/dialog';
import { Select } from '../components/ui/select';
import { DatePicker } from '../components/ui/date-picker';
import { DateRangeSlider } from '../components/ui/date-range-slider';
import { ToastContainer } from '../components/ui/toast';
import { useToast } from '../hooks/useToast';
import { Search, Filter, Plus, Eye, Trash2, Edit, Star } from 'lucide-react';
import { useHeaderAction } from '../components/layout/AppLayout';
import { format, parseISO } from 'date-fns';
import { useAuth } from '../contexts/AuthContext';
import { operationsApi, stockChangeLabel, staffNames, StockLevel, StockMovement, plateKey } from '../services/operations';

export function Inventory() {
  const { isManager } = useAuth();
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [filtered, setFiltered] = useState<InventoryItem[]>([]);
  const [search, setSearch] = useState('');
  
  // All possible filter option lists (used for "all ticked" default logic)
  const ALL_INVENTORY_STATUSES = ['Pending Dispatch', 'Pending Delivery', 'Delivery In Progress', 'Ready Stock', 'Pending Installation', 'Sold Out'];
  const ALL_PAYMENT_STATUSES = ['Paid', 'Unpaid'];
  const ALL_LOCATIONS = ['KL', 'JB', 'SG'];

  // Load filters from localStorage or use defaults (all ticked)
  const loadFiltersFromStorage = () => {
    try {
      const saved = localStorage.getItem('inventoryFilters');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          statuses: new Set<string>(parsed.statuses || ALL_INVENTORY_STATUSES),
          paymentStatuses: new Set<string>(parsed.paymentStatuses || ALL_PAYMENT_STATUSES),
          locations: new Set<string>(parsed.locations || ALL_LOCATIONS),
          startDate: parsed.startDate || '',
          endDate: parsed.endDate || '',
          sortBy: parsed.sortBy || 'date-desc',
        };
      }
    } catch (err) {
      console.error('Error loading filters from storage:', err);
    }
    return {
      statuses: new Set<string>(ALL_INVENTORY_STATUSES),
      paymentStatuses: new Set<string>(ALL_PAYMENT_STATUSES),
      locations: new Set<string>(ALL_LOCATIONS),
      startDate: '',
      endDate: '',
      sortBy: 'date-desc',
    };
  };

  const savedFilters = loadFiltersFromStorage();
  const [selectedStatuses, setSelectedStatuses] = useState<Set<string>>(savedFilters.statuses);
  const [selectedPaymentStatuses, setSelectedPaymentStatuses] = useState<Set<string>>(savedFilters.paymentStatuses);
  const [selectedLocations, setSelectedLocations] = useState<Set<string>>(savedFilters.locations);
  const [startDate, setStartDate] = useState(savedFilters.startDate);
  const [endDate, setEndDate] = useState(savedFilters.endDate);
  const [sortBy, setSortBy] = useState(savedFilters.sortBy);
  
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [isLoading, setIsLoading] = useState(true);
  const filterRef = useRef<HTMLDivElement>(null);
  const { setHeaderAction } = useHeaderAction();

  // Calculate min/max dates from inventory data
  const [minMaxDates, setMinMaxDates] = useState<{ min: string; max: string }>({
    min: format(new Date(), 'yyyy-MM-dd'),
    max: format(new Date(), 'yyyy-MM-dd'),
  });

  // Unified Infinite Scroll for both Mobile and Desktop
  const [displayCount, setDisplayCount] = useState(20);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  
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

  // Toast notifications
  const { toasts, removeToast, success, error, info, warning } = useToast();

  // Favorite products
  const [favoriteProducts, setFavoriteProducts] = useState<FavoriteProduct[]>([]);
  const [productSuggestions, setProductSuggestions] = useState<FavoriteProduct[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const productInputRef = useRef<HTMLDivElement>(null);

  // Multi-select removed - not needed for stock items
  const [selectedItems, setSelectedItems] = useState<Set<number>>(new Set());

  const [isNewItemOpen, setIsNewItemOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [stockLevels, setStockLevels] = useState<Record<number, StockLevel>>({});
  const [orderRefs, setOrderRefs] = useState<Record<number, string>>({});
  const [stockHistory, setStockHistory] = useState<StockMovement[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [historyNames, setHistoryNames] = useState<Record<string, string>>({});
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<InventoryItem | null>(null);
  const [newItemForm, setNewItemForm] = useState({
    purchaseDate: '',
    productName: '',
    trackingNumber: '',
    location: 'JB',
    quantity: 1,
    costRmb: 0,
    deliveryFeeRmb: 0,
    remarks: '',
    inventoryStatus: 'Pending Dispatch' as InventoryStatus,
    costCurrency: 'RMB' as 'RMB' | 'RM', // Currency selection for cost
    deliveryFeeCurrency: 'RMB' as 'RMB' | 'RM', // Currency selection for delivery fee
  });

  // Save filters to localStorage whenever they change
  useEffect(() => {
    const filters = {
      statuses: Array.from(selectedStatuses),
      paymentStatuses: Array.from(selectedPaymentStatuses),
      locations: Array.from(selectedLocations),
      startDate,
      endDate,
      sortBy,
    };
    localStorage.setItem('inventoryFilters', JSON.stringify(filters));
  }, [selectedStatuses, selectedPaymentStatuses, selectedLocations, startDate, endDate, sortBy]);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Set header action button
  useEffect(() => {
    setHeaderAction(
      <Button 
        onClick={() => setIsNewItemOpen(true)}
        size="sm"
        className="bg-red-600 hover:bg-red-700"
      >
        <Plus className="h-4 w-4 mr-1" />
        <span className="hidden sm:inline">Add Item</span>
        <span className="sm:hidden">Add</span>
      </Button>
    );
    
    // Cleanup: remove action when component unmounts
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
    const loadData = async () => {
      setIsLoading(true);
      try {
        const data = await api.inventory.getAll();
        operationsApi.stock.levels().then(setStockLevels).catch(err => console.warn('Could not load stock levels:', err));
        operationsApi.inventoryOrderRefs().then(setOrderRefs).catch(err => console.warn('Could not load order links:', err));
        
        // Don't sort here - let the filtering useEffect handle it
        setInventory(data);
        
        // Calculate min/max dates from inventory data
        if (data.length > 0) {
          const dates = data
            .map(item => {
              if (!item.purchaseDate) return null;
              const parts = item.purchaseDate.split('/');
              if (parts.length !== 3) return null;
              const [day, month, year] = parts;
              return new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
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
        
        // Load favorite products
        const favorites = await api.favoriteProducts.getAll();
        setFavoriteProducts(favorites);
      } catch (err) {
        console.error('Error loading inventory:', err);
        error('Failed to load inventory data');
      }
      setIsLoading(false);
    };
    loadData();
  }, []);

  useEffect(() => {
    let result = [...inventory]; // Create a copy to avoid mutating state
    
    // Filter by inventory status (only filter when not all options are selected)
    if (selectedStatuses.size < ALL_INVENTORY_STATUSES.length) {
      result = result.filter(i => selectedStatuses.has(i.inventoryStatus));
    }
    
    // Filter by payment status (only filter when not all options are selected)
    if (isManager && selectedPaymentStatuses.size < ALL_PAYMENT_STATUSES.length) {
      result = result.filter(i => {
        const isPaid = i.costPaymentClear;
        return selectedPaymentStatuses.has(isPaid ? 'Paid' : 'Unpaid');
      });
    }
    
    // Filter by location (only filter when not all options are selected)
    if (selectedLocations.size < ALL_LOCATIONS.length) {
      result = result.filter(i => selectedLocations.has(i.location));
    }
    
    // Filter by date range
    if (startDate || endDate) {
      result = result.filter(i => {
        if (!i.purchaseDate) return false;
        
        // Parse date in DD/MM/YYYY format
        const parts = i.purchaseDate.split('/');
        if (parts.length !== 3) return false;
        
        const [day, month, year] = parts;
        const itemDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
        
        if (startDate) {
          const start = new Date(startDate);
          start.setHours(0, 0, 0, 0);
          if (itemDate < start) return false;
        }
        
        if (endDate) {
          const end = new Date(endDate);
          end.setHours(23, 59, 59, 999);
          if (itemDate > end) return false;
        }
        
        return true;
      });
    }
    
    // Filter by search term
    if (search.trim()) {
      const lowerSearch = search.toLowerCase();
      const searchPlate = plateKey(lowerSearch);
      result = result.filter(i => 
        i.productName.toLowerCase().includes(lowerSearch) ||
        i.location.toLowerCase().includes(lowerSearch) ||
        i.trackingNumber.toLowerCase().includes(lowerSearch) ||
        // Customer name, phone or car plate of the orders that use this item
        (orderRefs[i.id] ?? '').includes(lowerSearch) ||
        (searchPlate.length >= 2 && (orderRefs[i.id] ?? '').includes(searchPlate))
      );
    }
    
    // Sort results
    const parseDate = (dateStr: string) => {
      if (!dateStr) return new Date(0);
      
      // Handle both YYYY-MM-DD and DD/MM/YYYY formats
      if (dateStr.includes('-')) {
        // YYYY-MM-DD format (from API)
        const parts = dateStr.split('-');
        if (parts.length !== 3) return new Date(0);
        const [year, month, day] = parts;
        return new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      } else if (dateStr.includes('/')) {
        // DD/MM/YYYY format (display format)
        const parts = dateStr.split('/');
        if (parts.length !== 3) return new Date(0);
        const [day, month, year] = parts;
        return new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
      }
      
      return new Date(0);
    };
    
    result.sort((a, b) => {
      if (sortBy === 'date-desc') {
        return parseDate(b.purchaseDate).getTime() - parseDate(a.purchaseDate).getTime();
      } else if (sortBy === 'date-asc') {
        return parseDate(a.purchaseDate).getTime() - parseDate(b.purchaseDate).getTime();
      } else if (sortBy === 'cost-desc') {
        return b.costRm - a.costRm;
      } else if (sortBy === 'cost-asc') {
        return a.costRm - b.costRm;
      } else if (sortBy === 'product-asc') {
        return a.productName.localeCompare(b.productName);
      } else if (sortBy === 'product-desc') {
        return b.productName.localeCompare(a.productName);
      }
      return 0;
    });
    
    setFiltered(result);
  }, [search, selectedStatuses, selectedPaymentStatuses, selectedLocations, startDate, endDate, inventory, sortBy, orderRefs]);

  // Calculate items to display
  const displayedItems = filtered.slice(0, displayCount);



  const toggleItemSelection = (itemId: number) => {
    const newSelection = new Set(selectedItems);
    if (newSelection.has(itemId)) {
      newSelection.delete(itemId);
    } else {
      newSelection.add(itemId);
    }
    setSelectedItems(newSelection);
  };

  const toggleSelectAll = () => {
    if (selectedItems.size === filtered.length) {
      setSelectedItems(new Set());
    } else {
      setSelectedItems(new Set(filtered.map(i => i.id)));
    }
  };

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

  const toggleLocationFilter = (location: string) => {
    const newLocations = new Set(selectedLocations);
    
    if (newLocations.has(location)) {
      newLocations.delete(location);
    } else {
      newLocations.add(location);
    }
    
    setSelectedLocations(newLocations);
  };

  const clearAllFilters = () => {
    setSelectedStatuses(new Set(ALL_INVENTORY_STATUSES));
    setSelectedPaymentStatuses(new Set(ALL_PAYMENT_STATUSES));
    setSelectedLocations(new Set(ALL_LOCATIONS));
    setStartDate('');
    setEndDate('');
  };

  const getActiveFilterCount = () => {
    // Count individual unchecked (excluded) options across all filter groups
    const uncheckedStatuses = ALL_INVENTORY_STATUSES.length - selectedStatuses.size;
    const uncheckedPayments = ALL_PAYMENT_STATUSES.length - selectedPaymentStatuses.size;
    const uncheckedLocations = ALL_LOCATIONS.length - selectedLocations.size;
    const dateActive = (startDate || endDate) ? 1 : 0;
    return uncheckedStatuses + uncheckedPayments + uncheckedLocations + dateActive;
  };

  const getFilterButtonText = () => {
    const count = getActiveFilterCount();
    if (count === 0) return 'Filter';
    return `Filter (${count})`;
  };

  const handleGenerateInvoice = async () => {
    // Invoice generation is not applicable for inventory items (stock only)
    // This feature should be used in the Orders page instead
    info('Invoice generation is available in the Orders page for customer orders.');
  };

  const handleDownloadInvoice = async () => {
    // Not applicable for inventory items
    info('Invoice download is available in the Orders page.');
  };

  const getStatusBadgeVariant = (status: string) => {
    if (status === 'Ready Stock') return 'ready_stock';
    if (status === 'Sold Out') return 'sold_out';
    if (status === 'Pending Dispatch') return 'pending_dispatch';
    if (status === 'Pending Delivery') return 'pending_delivery';
    if (status === 'Delivery In Progress') return 'delivery_in_progress';
    if (status === 'Pending Installation') return 'pending_installation';
    return 'secondary';
  };

  // Color dots for inventory status dropdown — mirrors badge colours
  const inventoryStatusColorMap: Record<string, string> = {
    'Ready Stock': 'bg-emerald-500',
    'Pending Dispatch': 'bg-red-500',
    'Pending Delivery': 'bg-amber-600',
    'Delivery In Progress': 'bg-orange-500',
    'Pending Installation': 'bg-yellow-500',
    'Sold Out': 'bg-slate-400',
  };

  const formatCurrencyRMB = (amount: number) => {
    return `¥${amount.toFixed(2)}`;
  };

  const handleSaveItem = async () => {
    try {
      // Convert costs to RMB if entered in RM (divide by 0.6)
      const costRmb = newItemForm.costCurrency === 'RM' 
        ? newItemForm.costRmb / 0.6 
        : newItemForm.costRmb;
      
      const deliveryFeeRmb = newItemForm.deliveryFeeCurrency === 'RM'
        ? newItemForm.deliveryFeeRmb / 0.6
        : newItemForm.deliveryFeeRmb;
      
      // Calculate RM cost (RMB * 0.6)
      const costRm = (costRmb + deliveryFeeRmb) * 0.6;
      
      const newItem = {
        purchaseDate: newItemForm.purchaseDate || new Date().toLocaleDateString('en-GB'),
        productName: newItemForm.productName || 'New Item',
        trackingNumber: newItemForm.trackingNumber || '-',
        shippingStatus: '',
        inventoryStatus: newItemForm.inventoryStatus,
        location: newItemForm.location || 'JB',
        quantity: newItemForm.quantity,
        ...(isManager ? {
          costRmb: Number(costRmb),
          costRm: costRm,
          deliveryFeeRmb: Number(deliveryFeeRmb),
          costPaymentClear: false,
        } : {
          // Sales staff never see cost fields: new items keep zero/default costs
          costRmb: 0,
          costRm: 0,
          deliveryFeeRmb: 0,
          costPaymentClear: false,
        }),
        remarks: newItemForm.remarks || '',
      };
      
      const createdItem = await api.inventory.create(newItem);
      setInventory([createdItem, ...inventory]);
      setIsNewItemOpen(false);
      setNewItemForm({
        purchaseDate: '', productName: '', trackingNumber: '', location: 'JB',
        quantity: 1, costRmb: 0, deliveryFeeRmb: 0, remarks: '',
        inventoryStatus: 'Pending Dispatch' as InventoryStatus,
        costCurrency: 'RMB', deliveryFeeCurrency: 'RMB'
      });
      success('Stock item added successfully!');
    } catch (err) {
      console.error('Error saving item:', err);
      error('Failed to save item. Please try again.');
    }
  };

  const handleView = (item: InventoryItem) => {
    setSelectedItem(item);
    setIsViewOpen(true);
    setStockHistory(null);
    setHistoryError(false);
    operationsApi.stock.levels().then(setStockLevels).catch(() => undefined);
    operationsApi.stock.history(item.id).then(setStockHistory).catch(() => setHistoryError(true));
    staffNames().then(setHistoryNames).catch(() => setHistoryNames({}));
  };


  const handleEdit = (item: InventoryItem) => {
    setEditForm(item);
    setIsEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (editForm) {
      try {
        // Convert RMB to RM (assuming 1 RMB = 0.6 RM exchange rate)
        const costRm = (editForm.costRmb + editForm.deliveryFeeRmb) * 0.6;
        
        const updates = {
          ...editForm,
          costRm,
        };
        // Sales staff must not overwrite existing cost values: omit every cost field from the payload
        const { costRmb: _c1, costRm: _c2, deliveryFeeRmb: _c3, costPaymentClear: _c4, costCurrency: _c5, deliveryFeeCurrency: _c6, ...nonCostUpdates } = updates as any;

        await api.inventory.update(editForm.id, isManager ? updates : nonCostUpdates);

        // If inventory status changed, sync any linked orders' statuses
        const originalItem = inventory.find(i => i.id === editForm.id);
        if (originalItem && originalItem.inventoryStatus !== editForm.inventoryStatus) {
          try {
            await api.syncOrderStatusForInventory(editForm.id);
          } catch (syncErr) {
            // Non-fatal — log but don't block the save
            console.warn('Order status sync failed:', syncErr);
          }
        }

        setInventory(inventory.map(i => i.id === editForm.id ? (isManager ? updates : { ...i, ...nonCostUpdates }) as InventoryItem : i));
        setIsEditOpen(false);
        setEditForm(null);
        success('Stock item updated successfully!');
      } catch (err) {
        console.error('Error updating item:', err);
        error('Failed to update item. Please try again.');
      }
    }
  };

  // Invoice generation removed - not applicable for stock items

  const handleDelete = async (item: InventoryItem) => {
    if (confirm(`Are you sure you want to delete ${item.productName}?`)) {
      try {
        await api.inventory.delete(item.id);
        setInventory(inventory.filter(i => i.id !== item.id));
        success('Stock item deleted successfully!');
      } catch (err) {
        console.error('Error deleting item:', err);
        error('Failed to delete item. Please try again.');
      }
    }
  };

  const handleProductNameChange = async (value: string) => {
    setNewItemForm({...newItemForm, productName: value});
    
    if (value.trim().length > 0) {
      const suggestions = await api.favoriteProducts.search(value);
      setProductSuggestions(suggestions);
      setShowSuggestions(suggestions.length > 0);
    } else {
      setProductSuggestions([]);
      setShowSuggestions(false);
    }
  };

  const handleSelectSuggestion = (productName: string) => {
    setNewItemForm({...newItemForm, productName});
    setShowSuggestions(false);
  };

  const handleToggleFavorite = async (productName: string) => {
    try {
      const existing = favoriteProducts.find(f => f.productName.toLowerCase() === productName.toLowerCase());
      
      if (existing) {
        // Remove from favorites
        await api.favoriteProducts.delete(existing.id);
        setFavoriteProducts(favoriteProducts.filter(f => f.id !== existing.id));
        info(`Removed "${productName}" from favorites`);
      } else {
        // Add to favorites
        const newFavorite = await api.favoriteProducts.create(productName);
        setFavoriteProducts([...favoriteProducts, newFavorite]);
        success(`Added "${productName}" to favorites`);
      }
    } catch (err) {
      console.error('Error toggling favorite:', err);
      error('Failed to update favorites. Please try again.');
    }
  };

  const isFavorite = (productName: string) => {
    return favoriteProducts.some(f => f.productName.toLowerCase() === productName.toLowerCase());
  };

  // Click outside handler for product suggestions
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (productInputRef.current && !productInputRef.current.contains(event.target as Node)) {
        setShowSuggestions(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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
        {/* Desktop: All in one row, Mobile: Stacked */}
        <div className="flex flex-col md:flex-row gap-2">
          {/* Search */}
          <div className="relative flex-1 md:max-w-md">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
            <Input 
              placeholder="Search by customer, product, tracking, car plate..." 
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
                {/* Header with Clear All button */}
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

                {/* Inventory Status Filter */}
                <div className="px-3 py-3 border-b border-slate-200">
                  <div className="text-xs font-semibold text-slate-700 mb-2">Inventory Status</div>
                  <div>
                    {['Pending Dispatch', 'Pending Delivery', 'Delivery In Progress', 'Ready Stock', 'Pending Installation', 'Sold Out'].map((status) => (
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
                {isManager && (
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
                )}

                {/* Location Filter */}
                <div className="px-3 py-3 border-b border-slate-200">
                  <div className="text-xs font-semibold text-slate-700 mb-2">Location</div>
                  <div>
                    {['KL', 'JB', 'SG'].map((location) => (
                      <label
                        key={location}
                        className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 cursor-pointer transition-colors rounded"
                      >
                        <input
                          type="checkbox"
                          checked={selectedLocations.has(location)}
                          onChange={() => toggleLocationFilter(location)}
                          className="w-4 h-4 text-red-600 rounded focus:ring-2 focus:ring-red-500"
                        />
                        <span className="text-sm text-slate-700">{location}</span>
                      </label>
                    ))}
                  </div>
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
              ...(isManager ? [
                { value: 'cost-desc', label: 'Highest Cost' },
                { value: 'cost-asc', label: 'Lowest Cost' },
              ] : []),
              { value: 'product-asc', label: 'Product A-Z' },
              { value: 'product-desc', label: 'Product Z-A' }
            ]} 
            className="md:w-40" 
          />
        </div>
      </div>

      {/* Content Area - Scrollable */}
      <div className="flex-1 min-h-0 mb-4">
        {isMobile ? (
          <div ref={scrollContainerRef} className="h-full overflow-y-auto space-y-3 pb-20">
          {displayedItems.map(item => (
            <Card key={item.id}>
              <CardContent className="p-4">
                {/* Header with Action Buttons */}
                <div className="flex items-center justify-between mb-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-600">#{item.id}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button 
                      onClick={() => handleView(item)}
                      className="p-2.5 hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      title="View" aria-label="View"
                    >
                      <Eye className="h-5 w-5 text-slate-600" />
                    </button>
                    <button 
                      onClick={() => handleDelete(item)}
                      className="p-2.5 hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      title="Delete" aria-label="Delete"
                    >
                      <Trash2 className="h-5 w-5 text-slate-600" />
                    </button>
                    <button 
                      onClick={() => handleEdit(item)}
                      className="p-2.5 hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      title="Edit" aria-label="Edit"
                    >
                      <Edit className="h-5 w-5 text-slate-600" />
                    </button>
                  </div>
                </div>

                {/* Product Info */}
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1">
                    <p className="text-xs text-slate-500 mb-1">{item.purchaseDate}</p>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-900 text-base">{item.productName}</p>
                      <button
                        onClick={() => handleToggleFavorite(item.productName)}
                        className="p-1 hover:bg-slate-100 rounded transition-colors"
                        title={isFavorite(item.productName) ? "Remove from favorites" : "Add to favorites"}
                      >
                        <Star className={`h-4 w-4 ${isFavorite(item.productName) ? 'fill-yellow-400 text-yellow-400' : 'text-slate-400'}`} />
                      </button>
                    </div>
                  </div>
                  <Badge variant={getStatusBadgeVariant(item.inventoryStatus)} className="ml-2 shrink-0">
                    {item.inventoryStatus}
                  </Badge>
                </div>
                
                {/* Details */}
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Location</span>
                    <span className="text-slate-900 font-medium">{item.location}</span>
                  </div>
                  <div className="flex justify-between items-start">
                    <span className="text-slate-500">Tracking</span>
                    <span className="text-slate-900 text-xs">{item.trackingNumber}</span>
                  </div>
                  {item.shippingStatus && (
                    <div className="flex justify-between items-start">
                      <span className="text-slate-500">Shipping Status</span>
                      <span className="text-orange-600 text-xs text-right max-w-[180px]">{item.shippingStatus}</span>
                    </div>
                  )}
                  {isManager && (<>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Cost (RMB)</span>
                    <span className="text-slate-900">{formatCurrencyRMB(item.costRmb)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Delivery Fee (RMB)</span>
                    <span className="text-slate-900">{formatCurrencyRMB(item.deliveryFeeRmb)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-100">
                    <span className="text-slate-500">Total Cost (RM)</span>
                    <span className="text-slate-900 font-medium">{formatCurrencyRM(item.costRm)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Cost Payment</span>
                    <Badge variant={item.costPaymentClear ? 'success' : 'destructive'} className="text-xs">
                      {item.costPaymentClear ? 'Paid' : 'Unpaid'}
                    </Badge>
                  </div>
                  </>)}
                </div>
                {item.remarks && (
                  <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500 italic">
                    {item.remarks}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
          {displayedItems.length === 0 && (
            <div className="text-center py-10 text-slate-500">No items found.</div>
          )}
          {/* Loading indicator for infinite scroll */}
          {displayedItems.length < filtered.length && (
            <div className="text-center py-4">
              <div className="inline-block w-6 h-6 border-2 border-red-600 border-t-transparent rounded-full animate-spin"></div>
            </div>
          )}
          {/* End of results indicator */}
          {displayedItems.length > 0 && displayedItems.length === filtered.length && (
            <div className="text-center py-4 text-sm text-slate-500">
              Showing all {filtered.length} items
            </div>
          )}
        </div>
      ) : (
        <Card className="h-full flex flex-col">
          <div ref={scrollContainerRef} className="flex-1 overflow-auto pb-20">
            <table className="w-full text-sm text-left relative">
              <thead className="text-xs text-slate-500 uppercase bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 w-12"></th>
                  <th className="px-4 py-3 w-44 whitespace-nowrap">Purchase Date</th>
                  <th className="px-4 py-3 min-w-[200px]">Product Name</th>
                  <th className="px-4 py-3 w-32">Tracking Number</th>
                  <th className="px-4 py-3 w-48">Shipping Status</th>
                  <th className="px-4 py-3 w-20">Location</th>
                  <th className="px-4 py-3 w-64">Inventory Status</th>
                  {isManager && (<>
                  <th className="px-4 py-3 text-right w-28">Cost (RMB)</th>
                  <th className="px-4 py-3 text-right w-32">Delivery Fee (RMB)</th>
                  <th className="px-4 py-3 text-right w-32">Total Cost (RM)</th>
                  <th className="px-4 py-3 w-28">Cost Payment</th>
                  </>)}
                  <th className="px-4 py-3 w-32">Remarks</th>
                  <th className="px-4 py-3 text-center w-28 sticky right-0 bg-slate-50 z-20 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayedItems.map(item => (
                  <tr key={item.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors group">
                    <td className="px-4 py-3">
                      <button
                        onClick={() => handleToggleFavorite(item.productName)}
                        className="p-1 hover:bg-slate-100 rounded transition-colors"
                        title={isFavorite(item.productName) ? "Remove from favorites" : "Add to favorites"}
                      >
                        <Star className={`h-4 w-4 ${isFavorite(item.productName) ? 'fill-yellow-400 text-yellow-400' : 'text-slate-400'}`} />
                      </button>
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{item.purchaseDate}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{item.productName}</td>
                    <td className="px-4 py-3 text-slate-500 text-xs">{item.trackingNumber}</td>
                    <td className="px-4 py-3 text-xs">
                      {item.shippingStatus ? (
                        <span className="text-orange-600 max-w-[150px] truncate block" title={item.shippingStatus}>
                          {item.shippingStatus}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3">{item.location}</td>
                    <td className="px-4 py-3">
                      <Badge variant={getStatusBadgeVariant(item.inventoryStatus)}>{item.inventoryStatus}</Badge>
                    </td>
                    {isManager && (<>
                    <td className="px-4 py-3 text-right">{formatCurrencyRMB(item.costRmb)}</td>
                    <td className="px-4 py-3 text-right">{formatCurrencyRMB(item.deliveryFeeRmb)}</td>
                    <td className="px-4 py-3 text-right font-medium">{formatCurrencyRM(item.costRm)}</td>
                    <td className="px-4 py-3">
                      <Badge variant={item.costPaymentClear ? 'success' : 'destructive'}>
                        {item.costPaymentClear ? 'Paid' : 'Unpaid'}
                      </Badge>
                    </td>
                    </>)}
                    <td className="px-4 py-3 text-slate-500 text-xs max-w-[150px] truncate">{item.remarks || '-'}</td>
                    <td className="px-4 py-3 sticky right-0 bg-white group-hover:bg-slate-50 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">
                      <div className="flex items-center justify-center gap-2">
                        <button 
                          onClick={() => handleEdit(item)}
                          className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors"
                          title="Edit"
                        >
                          <Edit className="h-4 w-4 text-slate-600" />
                        </button>
                        <button 
                          onClick={() => handleDelete(item)}
                          className="p-1.5 hover:bg-red-50 rounded-lg transition-colors"
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {displayedItems.length === 0 && (
                  <tr>
                    <td colSpan={13}className="px-4 py-8 text-center text-slate-500">No items found.</td>
                  </tr>
                )}
              </tbody>
            </table>
            
            {/* Loading indicator for desktop infinite scroll */}
            {displayedItems.length < filtered.length && (
              <div className="text-center py-6 border-t border-slate-100">
                <div className="inline-block w-6 h-6 border-2 border-red-600 border-t-transparent rounded-full animate-spin"></div>
              </div>
            )}
            
            {/* End of results indicator for desktop */}
            {displayedItems.length > 0 && displayedItems.length === filtered.length && (
              <div className="text-center py-6 text-sm text-slate-500 border-t border-slate-100 bg-slate-50/50">
                Showing all {filtered.length} items
              </div>
            )}
          </div>
        </Card>
      )}
      </div>

      {/* View Item Dialog */}
      <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
        <DialogContent className="sm:max-w-[500px] max-h-[90dvh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle>Stock Item Details</DialogTitle>
            <DialogDescription>
              View complete information about this stock item.
            </DialogDescription>
          </DialogHeader>
          {selectedItem && (
            <div className="space-y-3 mt-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">ID</label>
                  <p className="text-sm text-slate-900">{selectedItem.id}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Purchase Date</label>
                  <p className="text-sm text-slate-900">{selectedItem.purchaseDate}</p>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500">Product Name</label>
                <p className="text-sm font-semibold text-slate-900">{selectedItem.productName}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Location</label>
                  <p className="text-sm text-slate-900">{selectedItem.location}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Quantity</label>
                  <p className="text-sm text-slate-900">{selectedItem.quantity}</p>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500">Tracking Number</label>
                <p className="text-sm text-slate-900">{selectedItem.trackingNumber}</p>
              </div>
              {selectedItem.shippingStatus && (
                <div>
                  <label className="text-xs font-medium text-slate-500">Shipping Status</label>
                  <p className="text-sm text-orange-600">{selectedItem.shippingStatus}</p>
                </div>
              )}
              {isManager && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Cost (RMB)</label>
                  <p className="text-sm text-slate-900">{formatCurrencyRMB(selectedItem.costRmb)}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Delivery Fee (RMB)</label>
                  <p className="text-sm text-slate-900">{formatCurrencyRMB(selectedItem.deliveryFeeRmb)}</p>
                </div>
              </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Inventory Status</label>
                  <div className="mt-1">
                    <Badge variant={getStatusBadgeVariant(selectedItem.inventoryStatus)}>{selectedItem.inventoryStatus}</Badge>
                  </div>
                </div>
                {isManager && (
                <div>
                  <label className="text-xs font-medium text-slate-500">Cost Payment</label>
                  <div className="mt-1">
                    <Badge variant={selectedItem.costPaymentClear ? 'success' : 'destructive'}>
                      {selectedItem.costPaymentClear ? 'Paid' : 'Unpaid'}
                    </Badge>
                  </div>
                </div>
                )}
              </div>
              {isManager && (
              <div className="pt-3 border-t">
                <div>
                  <label className="text-xs font-medium text-slate-500">Total Cost (RM)</label>
                  <p className="text-base font-bold text-slate-900">{formatCurrencyRM(selectedItem.costRm)}</p>
                </div>
              </div>
              )}
              {selectedItem.remarks && (
                <div>
                  <label className="text-xs font-medium text-slate-500">Remarks</label>
                  <p className="text-sm text-slate-900 italic">{selectedItem.remarks}</p>
                </div>
              )}
              <div className="pt-3 border-t">
                <label className="text-xs font-medium text-slate-500">Stock</label>
                <div className="grid grid-cols-3 gap-3 mt-1">
                  <div>
                    <p className="text-xs text-slate-500">Available</p>
                    <p className="text-sm font-semibold text-slate-900">{stockLevels[selectedItem.id]?.available_qty ?? selectedItem.quantity}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Reserved</p>
                    <p className="text-sm font-semibold text-slate-900">{stockLevels[selectedItem.id]?.reserved_qty ?? 0}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Physical</p>
                    <p className="text-sm font-semibold text-slate-900">{stockLevels[selectedItem.id]?.physical_qty ?? selectedItem.quantity}</p>
                  </div>
                </div>
              </div>
              <div className="pt-3 border-t">
                <label className="text-xs font-medium text-slate-500">Stock history</label>
                {historyError ? (
                  <p className="text-xs text-slate-400 mt-1">Could not load stock history.</p>
                ) : stockHistory === null ? (
                  <p className="text-xs text-slate-400 mt-1">Loading...</p>
                ) : stockHistory.length === 0 ? (
                  <p className="text-xs text-slate-400 mt-1">No movements recorded yet.</p>
                ) : (
                  <ul className="mt-1 space-y-2 max-h-64 overflow-y-auto">
                    {stockHistory.map((m) => (
                      <li key={m.id} className="text-xs text-slate-600 border-b border-slate-100 pb-1.5">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">{format(new Date(m.created_at), 'dd/MM/yyyy HH:mm')}</span>
                          <span className={`font-semibold ${m.qty_change > 0 ? 'text-green-600' : m.qty_change < 0 ? 'text-red-600' : 'text-slate-500'}`}>
                            {m.qty_change > 0 ? `+${m.qty_change}` : m.qty_change}
                          </span>
                        </div>
                        <div className="text-slate-900">
                          {stockChangeLabel[m.change_type] ?? m.change_type}
                          {m.order_id != null && <span className="text-slate-500"> #{m.order_id}</span>}
                        </div>
                        <div>
                          Qty {m.qty_before ?? '-'} → {m.qty_after ?? '-'}
                          {m.status_before !== m.status_after && (m.status_before || m.status_after) && (
                            <span> · {m.status_before ?? '-'} → {m.status_after ?? '-'}</span>
                          )}
                        </div>
                        <div className="text-slate-400">By {(m.changed_by && historyNames[m.changed_by]) || 'System'}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="pt-3 flex justify-end gap-2">
                <Button variant="outline" onClick={() => setIsViewOpen(false)}>Close</Button>
                <Button onClick={() => { setIsViewOpen(false); handleEdit(selectedItem); }}>Edit</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Item Dialog */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="sm:max-w-[600px] max-h-[90dvh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle>Edit Stock Item</DialogTitle>
            <DialogDescription>
              Update the information for this stock item.
            </DialogDescription>
          </DialogHeader>
          {editForm && (
            <div className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Purchase Date</label>
                  <DatePicker
                    value={editForm.purchaseDate}
                    onChange={(date) => setEditForm({...editForm, purchaseDate: date})}
                    placeholder="Select date"
                    format="YYYY-MM-DD"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Location</label>
                  <Select
                    value={editForm.location}
                    onValueChange={(value) => setEditForm({...editForm, location: value})}
                    options={[
                      { value: 'KL', label: 'KL' },
                      { value: 'JB', label: 'JB' },
                      { value: 'SG', label: 'SG' },
                    ]}
                    placeholder="Select location"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Inventory Status</label>
                <Select
                  value={editForm.inventoryStatus}
                  onValueChange={(value) => setEditForm({...editForm, inventoryStatus: value as InventoryStatus})}
                  options={[
                    { value: 'Ready Stock', label: 'Ready Stock' },
                    { value: 'Pending Dispatch', label: 'Pending Dispatch' },
                    { value: 'Pending Delivery', label: 'Pending Delivery' },
                    { value: 'Delivery In Progress', label: 'Delivery In Progress' },
                    { value: 'Pending Installation', label: 'Pending Installation' },
                    { value: 'Sold Out', label: 'Sold Out' },
                  ]}
                  placeholder="Select status"
                  colorMap={inventoryStatusColorMap}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Product Name</label>
                <Input 
                  value={editForm.productName} 
                  onChange={e => setEditForm({...editForm, productName: e.target.value})} 
                  placeholder="e.g. M4 Steering Wheel"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Tracking Number</label>
                <Input 
                  value={editForm.trackingNumber} 
                  onChange={e => setEditForm({...editForm, trackingNumber: e.target.value})} 
                  placeholder="e.g. SF1573131780871"
                />
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2 col-span-1">
                  <label className="text-sm font-medium">Quantity</label>
                  <Input 
                    type="number"
                    value={editForm.quantity} 
                    onChange={e => setEditForm({...editForm, quantity: Number(e.target.value)})} 
                    placeholder="1"
                    min="1"
                  />
                </div>
                {isManager && (
                <div className="space-y-2 col-span-2">
                  <label className="text-sm font-medium">Cost</label>
                  <div className="flex items-center gap-2">
                    <Select
                      value={(editForm as any).costCurrency || 'RMB'}
                      onValueChange={(value) => setEditForm({...editForm, costCurrency: value as 'RMB' | 'RM'} as any)}
                      options={[
                        { value: 'RMB', label: 'RMB' },
                        { value: 'RM', label: 'RM' }
                      ]}
                      className="w-24"
                    />
                    <Input 
                      type="number"
                      value={editForm.costRmb} 
                      onChange={e => setEditForm({...editForm, costRmb: Number(e.target.value)})} 
                      placeholder="0.00"
                      className="flex-1"
                    />
                  </div>
                  {(editForm as any).costCurrency === 'RM' && editForm.costRmb > 0 && (
                    <p className="text-xs text-slate-500">≈ ¥{(editForm.costRmb / 0.6).toFixed(2)} RMB</p>
                  )}
                  {((editForm as any).costCurrency === 'RMB' || !(editForm as any).costCurrency) && editForm.costRmb > 0 && (
                    <p className="text-xs text-slate-500">≈ RM{(editForm.costRmb * 0.6).toFixed(2)}</p>
                  )}
                </div>
                )}
              </div>
              {isManager && (<>
              <div className="space-y-2">
                <label className="text-sm font-medium">Delivery Fee</label>
                <div className="flex items-center gap-2">
                  <Select
                    value={(editForm as any).deliveryFeeCurrency || 'RMB'}
                    onValueChange={(value) => setEditForm({...editForm, deliveryFeeCurrency: value as 'RMB' | 'RM'} as any)}
                    options={[
                      { value: 'RMB', label: 'RMB' },
                      { value: 'RM', label: 'RM' }
                    ]}
                    className="w-24"
                  />
                  <Input 
                    type="number"
                    value={editForm.deliveryFeeRmb} 
                    onChange={e => setEditForm({...editForm, deliveryFeeRmb: Number(e.target.value)})} 
                    placeholder="0.00"
                    className="flex-1"
                  />
                </div>
                {(editForm as any).deliveryFeeCurrency === 'RM' && editForm.deliveryFeeRmb > 0 && (
                  <p className="text-xs text-slate-500">≈ ¥{(editForm.deliveryFeeRmb / 0.6).toFixed(2)} RMB</p>
                )}
                {((editForm as any).deliveryFeeCurrency === 'RMB' || !(editForm as any).deliveryFeeCurrency) && editForm.deliveryFeeRmb > 0 && (
                  <p className="text-xs text-slate-500">≈ RM{(editForm.deliveryFeeRmb * 0.6).toFixed(2)}</p>
                )}
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Cost Payment Status</label>
                <Select
                  value={editForm.costPaymentClear ? 'paid' : 'unpaid'}
                  onValueChange={(value) => setEditForm({...editForm, costPaymentClear: value === 'paid'})}
                  options={[
                    { value: 'paid', label: 'Paid' },
                    { value: 'unpaid', label: 'Unpaid' },
                  ]}
                  placeholder="Select payment status"
                />
              </div>
              </>)}
              <div className="space-y-2">
                <label className="text-sm font-medium">Remarks</label>
                <Input 
                  value={editForm.remarks} 
                  onChange={e => setEditForm({...editForm, remarks: e.target.value})} 
                  placeholder="Optional notes"
                />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIsEditOpen(false)}>Cancel</Button>
                <Button onClick={handleSaveEdit}>Save Changes</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add New Item Dialog */}
      <Dialog open={isNewItemOpen} onOpenChange={setIsNewItemOpen}>
        <DialogContent className="sm:max-w-[600px] max-h-[90dvh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle>Add New Stock Item</DialogTitle>
            <DialogDescription>
              Fill in the details below to add a new stock item to your inventory.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Purchase Date</label>
                <DatePicker
                  value={newItemForm.purchaseDate}
                  onChange={(date) => setNewItemForm({...newItemForm, purchaseDate: date})}
                  placeholder="Select date"
                  format="DD/MM/YYYY"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Location</label>
                <Select
                  value={newItemForm.location}
                  onValueChange={(value) => setNewItemForm({...newItemForm, location: value})}
                  options={[
                    { value: 'KL', label: 'KL' },
                    { value: 'JB', label: 'JB' },
                    { value: 'SG', label: 'SG' },
                  ]}
                  placeholder="Select location"
                />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Inventory Status</label>
              <Select
                value={newItemForm.inventoryStatus}
                onValueChange={(value) => setNewItemForm({...newItemForm, inventoryStatus: value as InventoryStatus})}
                options={[
                  { value: 'Ready Stock', label: 'Ready Stock' },
                  { value: 'Pending Dispatch', label: 'Pending Dispatch' },
                  { value: 'Pending Delivery', label: 'Pending Delivery' },
                  { value: 'Delivery In Progress', label: 'Delivery In Progress' },
                  { value: 'Pending Installation', label: 'Pending Installation' },
                  { value: 'Sold Out', label: 'Sold Out' },
                ]}
                placeholder="Select status"
                colorMap={inventoryStatusColorMap}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Product Name</label>
              <div className="relative" ref={productInputRef}>
                <Input 
                  value={newItemForm.productName} 
                  onChange={e => handleProductNameChange(e.target.value)}
                  onFocus={() => {
                    if (newItemForm.productName.trim().length > 0 && productSuggestions.length > 0) {
                      setShowSuggestions(true);
                    }
                  }}
                  placeholder="e.g. M4 Steering Wheel"
                />
                {showSuggestions && productSuggestions.length > 0 && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-50 max-h-48 overflow-y-auto">
                    {productSuggestions.map((product) => (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => handleSelectSuggestion(product.productName)}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 transition-colors flex items-center gap-2"
                      >
                        <Star className="h-4 w-4 fill-yellow-400 text-yellow-400" />
                        <span className="text-sm text-slate-900">{product.productName}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Tracking Number</label>
              <Input 
                value={newItemForm.trackingNumber} 
                onChange={e => setNewItemForm({...newItemForm, trackingNumber: e.target.value})} 
                placeholder="e.g. SF1573131780871"
              />
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2 col-span-1">
                <label className="text-sm font-medium">Quantity</label>
                <Input 
                  type="number"
                  value={newItemForm.quantity} 
                  onChange={e => setNewItemForm({...newItemForm, quantity: Number(e.target.value)})} 
                  placeholder="1"
                  min="1"
                />
              </div>
              {isManager && (
              <div className="space-y-2 col-span-2">
                <label className="text-sm font-medium">Cost</label>
                <div className="flex items-center gap-2">
                  <Select
                    value={newItemForm.costCurrency}
                    onValueChange={(value) => setNewItemForm({...newItemForm, costCurrency: value as 'RMB' | 'RM'})}
                    options={[
                      { value: 'RMB', label: 'RMB' },
                      { value: 'RM', label: 'RM' }
                    ]}
                    className="w-24"
                  />
                  <Input 
                    type="number"
                    value={newItemForm.costRmb || ''} 
                    onChange={e => setNewItemForm({...newItemForm, costRmb: Number(e.target.value)})} 
                    placeholder="0.00"
                    className="flex-1"
                  />
                </div>
                {newItemForm.costCurrency === 'RM' && newItemForm.costRmb > 0 && (
                  <p className="text-xs text-slate-500">≈ ¥{(newItemForm.costRmb / 0.6).toFixed(2)} RMB</p>
                )}
                {newItemForm.costCurrency === 'RMB' && newItemForm.costRmb > 0 && (
                  <p className="text-xs text-slate-500">≈ RM{(newItemForm.costRmb * 0.6).toFixed(2)}</p>
                )}
              </div>
              )}
            </div>
            {isManager && (
            <div className="space-y-2">
              <label className="text-sm font-medium">Delivery Fee</label>
              <div className="flex items-center gap-2">
                <Select
                  value={newItemForm.deliveryFeeCurrency}
                  onValueChange={(value) => setNewItemForm({...newItemForm, deliveryFeeCurrency: value as 'RMB' | 'RM'})}
                  options={[
                    { value: 'RMB', label: 'RMB' },
                    { value: 'RM', label: 'RM' }
                  ]}
                  className="w-24"
                />
                <Input 
                  type="number"
                  value={newItemForm.deliveryFeeRmb || ''} 
                  onChange={e => setNewItemForm({...newItemForm, deliveryFeeRmb: Number(e.target.value)})} 
                  placeholder="0.00"
                  className="flex-1"
                />
              </div>
              {newItemForm.deliveryFeeCurrency === 'RM' && newItemForm.deliveryFeeRmb > 0 && (
                <p className="text-xs text-slate-500">≈ ¥{(newItemForm.deliveryFeeRmb / 0.6).toFixed(2)} RMB</p>
              )}
              {newItemForm.deliveryFeeCurrency === 'RMB' && newItemForm.deliveryFeeRmb > 0 && (
                <p className="text-xs text-slate-500">≈ RM{(newItemForm.deliveryFeeRmb * 0.6).toFixed(2)}</p>
              )}
            </div>
            )}
            <div className="space-y-2">
              <label className="text-sm font-medium">Remarks</label>
              <Input 
                value={newItemForm.remarks} 
                onChange={e => setNewItemForm({...newItemForm, remarks: e.target.value})} 
                placeholder="Optional notes"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsNewItemOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveItem}>Save Item</Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

    </div>
  );
}
