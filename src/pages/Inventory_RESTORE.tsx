import { useEffect, useState, useRef } from 'react';
import { api } from '../services/api';
import { InventoryItem, FavoriteProduct, InventoryStatus } from '../types';
import { formatCurrencyRM } from '../lib/utils';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { Select } from '../components/ui/select';
import { PhoneInput } from '../components/ui/phone-input';
import { DatePicker } from '../components/ui/date-picker';
import { ToastContainer } from '../components/ui/toast';
import { useToast } from '../hooks/useToast';
import { Search, Filter, Plus, Eye, Download, Trash2, Edit, FileText, Star } from 'lucide-react';
import { InvoicePreview } from '../components/InvoicePreview';
import { convertInventoryToInvoiceData, downloadInvoicePDF } from '../lib/invoiceGenerator';
import { useHeaderAction } from '../components/layout/AppLayout';

export function Inventory() {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [filtered, setFiltered] = useState<InventoryItem[]>([]);
  const [search, setSearch] = useState('');
  const [selectedStatuses, setSelectedStatuses] = useState<Set<string>>(new Set(['All']));
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [isLoading, setIsLoading] = useState(true);
  const filterRef = useRef<HTMLDivElement>(null);
  const { setHeaderAction } = useHeaderAction();

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 9;

  // Toast notifications
  const { toasts, removeToast, success, error, info, warning } = useToast();

  // Favorite products
  const [favoriteProducts, setFavoriteProducts] = useState<FavoriteProduct[]>([]);
  const [productSuggestions, setProductSuggestions] = useState<FavoriteProduct[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const productInputRef = useRef<HTMLDivElement>(null);

  // Multi-select for invoice generation
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [isInvoicePreviewOpen, setIsInvoicePreviewOpen] = useState(false);

  const [isNewItemOpen, setIsNewItemOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<InventoryItem | null>(null);
  const [newItemForm, setNewItemForm] = useState({
    date: '',
    customerNumber: '',
    productName: '',
    trackingNumber: '',
    location: '',
    costRmb: 0,
    deliveryFeeRmb: 0,
    sellingPriceRm: 0,
    depositReceived: 0,
    remarks: '',
    orderStatus: 'Pending Delivery' as InventoryStatus,
    installationDate: '',
  });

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
        
        // Sort by created_at descending (latest first)
        const sortedData = data.sort((a, b) => {
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });
        
        setInventory(sortedData);
        setFiltered(sortedData);
        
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
    let result = inventory;
    
    // Filter by status (multi-select)
    if (!selectedStatuses.has('All') && selectedStatuses.size > 0) {
      result = result.filter(i => selectedStatuses.has(i.inventoryStatus));
    }
    
    // Filter by search term
    if (search.trim()) {
      const lowerSearch = search.toLowerCase();
      result = result.filter(i => 
        i.productName.toLowerCase().includes(lowerSearch) ||
        i.location.toLowerCase().includes(lowerSearch) ||
        i.trackingNumber.toLowerCase().includes(lowerSearch)
      );
    }
    
    setFiltered(result);
    setCurrentPage(1); // Reset to first page when filters change
  }, [search, selectedStatuses, inventory]);

  // Calculate pagination
  const totalPages = Math.ceil(filtered.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedItems = filtered.slice(startIndex, endIndex);

  const goToPage = (page: number) => {
    setCurrentPage(Math.max(1, Math.min(page, totalPages)));
  };

  const toggleItemSelection = (itemId: number) => {
    const newSelection = new Set(selectedItems);
    const idStr = itemId.toString();
    if (newSelection.has(idStr)) {
      newSelection.delete(idStr);
    } else {
      newSelection.add(idStr);
    }
    setSelectedItems(newSelection);
  };

  const toggleSelectAll = () => {
    if (selectedItems.size === filtered.length) {
      setSelectedItems(new Set());
    } else {
      setSelectedItems(new Set(filtered.map(i => i.id.toString())));
    }
  };

  const toggleStatusFilter = (status: string) => {
    const newStatuses = new Set(selectedStatuses);
    
    if (status === 'All') {
      // If "All" is clicked, clear all other selections
      setSelectedStatuses(new Set(['All']));
    } else {
      // Remove "All" if it's selected
      newStatuses.delete('All');
      
      // Toggle the clicked status
      if (newStatuses.has(status)) {
        newStatuses.delete(status);
      } else {
        newStatuses.add(status);
      }
      
      // If no statuses selected, default to "All"
      if (newStatuses.size === 0) {
        newStatuses.add('All');
      }
      
      setSelectedStatuses(newStatuses);
    }
  };

  const getFilterButtonText = () => {
    if (selectedStatuses.has('All') || selectedStatuses.size === 0) {
      return 'All Status';
    }
    if (selectedStatuses.size === 1) {
      return Array.from(selectedStatuses)[0];
    }
    return `${selectedStatuses.size} Selected`;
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
    if (status === 'Ready Stock') return 'success';
    if (status === 'Pending Dispatch' || status === 'Pending Delivery') return 'warning';
    if (status === 'Delivery In Progress') return 'warning';
    return 'secondary';
  };

  const formatCurrencyRMB = (amount: number) => {
    return `¥${amount.toFixed(2)}`;
  };

  const handleSaveItem = async () => {
    try {
      // Convert RMB to RM (assuming 1 RMB = 0.6 RM exchange rate)
      const costRm = (newItemForm.costRmb + newItemForm.deliveryFeeRmb) * 0.6;
      
      const newItem = {
        purchaseDate: newItemForm.date || new Date().toLocaleDateString('en-GB'),
        productName: newItemForm.productName || 'New Item',
        trackingNumber: newItemForm.trackingNumber || '-',
        inventoryStatus: newItemForm.orderStatus,
        location: newItemForm.location || 'JB',
        quantity: 1,
        costRmb: Number(newItemForm.costRmb),
        costRm: costRm,
        deliveryFeeRmb: Number(newItemForm.deliveryFeeRmb),
        costPaymentClear: false,
        remarks: newItemForm.remarks || '',
      };
      
      const createdItem = await api.inventory.create(newItem);
      setInventory([createdItem, ...inventory]);
      setIsNewItemOpen(false);
      setNewItemForm({
        date: '', customerNumber: '', productName: '', trackingNumber: '', location: '', 
        costRmb: 0, deliveryFeeRmb: 0, sellingPriceRm: 0, depositReceived: 0, remarks: '',
        orderStatus: 'Pending Dispatch' as InventoryStatus, installationDate: ''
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
        
        await api.inventory.update(editForm.id, updates);
        setInventory(inventory.map(i => i.id === editForm.id ? updates as InventoryItem : i));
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
    <div className="space-y-4">
      <ToastContainer toasts={toasts} onClose={removeToast} />
      
      {/* Loading Spinner Overlay */}
      {isLoading && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      )}
      
      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        {/* Mobile: Search and Filter in same row */}
        <div className="flex gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
            <Input 
              placeholder="Search by customer, product, tracking..." 
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="relative shrink-0" ref={filterRef}>
            <button
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              className="h-10 pl-3 pr-8 rounded-md border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 md:pl-8 hover:bg-slate-50 transition-colors min-w-[120px] text-left"
              title="Filter by status"
            >
              {getFilterButtonText()}
            </button>
            <Filter className="absolute left-2.5 top-3 h-4 w-4 text-slate-500 pointer-events-none hidden md:block" />
            
            {isFilterOpen && (
              <div className="absolute top-full right-0 mt-1 w-64 sm:w-56 sm:left-0 sm:right-auto bg-white border border-slate-200 rounded-lg shadow-lg z-50 py-2 max-w-[calc(100vw-2rem)]">
                <div className="px-3 py-2 text-xs font-semibold text-slate-500 uppercase">Filter by Status</div>
                <div className="max-h-[300px] overflow-y-auto">
                  {['All', 'Ready Stock', 'Pending Dispatch', 'Pending Delivery', 'Delivery In Progress', 'Pending Installation', 'Order Completed'].map((status) => (
                    <label
                      key={status}
                      className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50 cursor-pointer transition-colors"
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
                <div className="border-t border-slate-200 mt-2 pt-2 px-3 flex justify-between items-center">
                  <button
                    onClick={() => {
                      setSelectedStatuses(new Set(['All']));
                    }}
                    className="text-xs text-slate-600 hover:text-slate-900 font-medium"
                  >
                    Clear Filters
                  </button>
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
        </div>
        {/* Desktop: Generate Invoice button */}
        <div className="flex gap-2">
          {selectedItems.size > 0 && (
            <Button 
              onClick={handleGenerateInvoice}
              className="hidden sm:flex bg-red-600 hover:bg-red-700"
            >
              <FileText className="h-4 w-4 mr-2" />
              Generate Invoice ({selectedItems.size})
            </Button>
          )}
        </div>
      </div>

      {/* Floating Generate Invoice Button for Mobile */}
      {isMobile && selectedItems.size > 0 && (
        <div className="fixed bottom-20 left-0 right-0 px-4 z-40 pointer-events-none">
          <Button 
            onClick={handleGenerateInvoice}
            className="w-full bg-red-600 hover:bg-red-700 shadow-lg pointer-events-auto"
          >
            <FileText className="h-4 w-4 mr-2" />
            Generate Invoice ({selectedItems.size})
          </Button>
        </div>
      )}

      {isMobile ? (
        <div className="space-y-3">
          {paginatedItems.map(item => (
            <Card key={item.id} className={selectedItems.has(item.id) ? 'ring-2 ring-blue-500' : ''}>
              <CardContent className="p-4">
                {/* Header with Checkbox, Customer Number and Action Buttons */}
                <div className="flex items-center justify-between mb-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedItems.has(item.id)}
                      onChange={() => toggleItemSelection(item.id)}
                      className="w-4 h-4 text-red-600 rounded focus:ring-2 focus:ring-red-500"
                    />
                    {item.customerNumber && item.customerNumber !== '-' ? (
                      <span className="text-sm font-medium text-slate-600">{item.customerNumber}</span>
                    ) : (
                      <span className="text-sm text-slate-400 italic">Stock Order</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={() => handleView(item)}
                      className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
                      title="View"
                    >
                      <Eye className="h-5 w-5 text-slate-600" />
                    </button>
                    <button 
                      onClick={() => handleDelete(item)}
                      className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
                      title="Delete"
                    >
                      <Trash2 className="h-5 w-5 text-slate-600" />
                    </button>
                    <button 
                      onClick={() => handleEdit(item)}
                      className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
                      title="Edit"
                    >
                      <Edit className="h-5 w-5 text-slate-600" />
                    </button>
                  </div>
                </div>

                {/* Product Info */}
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1">
                    <p className="text-xs text-slate-500 mb-1">{item.date}</p>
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
                  <Badge variant={getStatusBadgeVariant(item.orderStatus)} className="ml-2 shrink-0">
                    {item.orderStatus}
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
                  {(item.orderStatus === 'Pending Dispatch' || 
                    item.orderStatus === 'Pending Delivery' || 
                    item.orderStatus === 'Delivery In Progress') && 
                    item.shippingStatus && (
                    <div className="flex justify-between items-start">
                      <span className="text-slate-500">Shipping Status</span>
                      <span className="text-orange-600 text-xs text-right max-w-[180px]">{item.shippingStatus}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Cost (RMB)</span>
                    <span className="text-slate-900">{formatCurrencyRMB(item.costRmb)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Delivery Fee (RMB)</span>
                    <span className="text-slate-900">{formatCurrencyRMB(item.deliveryFeeRmb)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Payment</span>
                    <Badge variant={item.paymentClear ? 'success' : 'destructive'} className="text-xs">
                      {item.paymentClear ? 'Paid' : 'Unpaid'}
                    </Badge>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-100">
                    <span className="text-slate-500">Selling Price</span>
                    <span className="text-slate-900 font-medium">{formatCurrencyRM(item.sellingPriceRm)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Cost (RM)</span>
                    <span className="text-slate-900">{formatCurrencyRM(item.costRm)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Delivery Fee (RM)</span>
                    <span className="text-slate-900">{formatCurrencyRM(item.costRm - (item.costRmb * 0.6))}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Deposit</span>
                    <span className="text-slate-500">{formatCurrencyRM(item.depositReceived)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Balance</span>
                    <span className="text-slate-500">{formatCurrencyRM(item.balanceRm)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Profit</span>
                    <span className="text-green-600 font-bold text-base">{formatCurrencyRM(item.profitRm)}</span>
                  </div>
                </div>
                {item.remarks && (
                  <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500 italic">
                    {item.remarks}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
          {paginatedItems.length === 0 && (
            <div className="text-center py-10 text-slate-500">No items found.</div>
          )}
        </div>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-slate-500 uppercase bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 w-12">
                    <input
                      type="checkbox"
                      checked={selectedItems.size === filtered.length && filtered.length > 0}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 text-red-600 rounded focus:ring-2 focus:ring-red-500"
                    />
                  </th>
                  <th className="px-4 py-3 w-12"></th>
                  <th className="px-4 py-3">Order Date</th>
                  <th className="px-4 py-3">Customer Number</th>
                  <th className="px-4 py-3">Product Name</th>
                  <th className="px-4 py-3">Tracking Number</th>
                  <th className="px-4 py-3">Shipping Status</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3 text-right">Cost (RMB)</th>
                  <th className="px-4 py-3 text-right">Delivery Fee (RMB)</th>
                  <th className="px-4 py-3">Order Status</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Remarks</th>
                  <th className="px-4 py-3 text-right">Selling Price (RM)</th>
                  <th className="px-4 py-3 text-right">Deposit (RM)</th>
                  <th className="px-4 py-3 text-right">Balance (RM)</th>
                  <th className="px-4 py-3 text-right">Cost (RM)</th>
                  <th className="px-4 py-3 text-right">Profit (RM)</th>
                  <th className="px-4 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map(item => (
                  <tr key={item.id} className={`border-b border-slate-100 hover:bg-slate-50 transition-colors ${selectedItems.has(item.id) ? 'bg-red-50' : ''}`}>
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedItems.has(item.id)}
                        onChange={() => toggleItemSelection(item.id)}
                        className="w-4 h-4 text-red-600 rounded focus:ring-2 focus:ring-red-500"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => handleToggleFavorite(item.productName)}
                        className="p-1 hover:bg-slate-100 rounded transition-colors"
                        title={isFavorite(item.productName) ? "Remove from favorites" : "Add to favorites"}
                      >
                        <Star className={`h-4 w-4 ${isFavorite(item.productName) ? 'fill-yellow-400 text-yellow-400' : 'text-slate-400'}`} />
                      </button>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{item.date}</td>
                    <td className="px-4 py-3 text-slate-600">{item.customerNumber}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{item.productName}</td>
                    <td className="px-4 py-3 text-slate-500 text-xs">{item.trackingNumber}</td>
                    <td className="px-4 py-3 text-xs">
                      {(item.orderStatus === 'Pending Dispatch' || 
                        item.orderStatus === 'Pending Delivery' || 
                        item.orderStatus === 'Delivery In Progress') && 
                        item.shippingStatus ? (
                        <span className="text-orange-600 max-w-[150px] truncate block" title={item.shippingStatus}>
                          {item.shippingStatus}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3">{item.location}</td>
                    <td className="px-4 py-3 text-right">{formatCurrencyRMB(item.costRmb)}</td>
                    <td className="px-4 py-3 text-right">{formatCurrencyRMB(item.deliveryFeeRmb)}</td>
                    <td className="px-4 py-3">
                      <Badge variant={getStatusBadgeVariant(item.orderStatus)}>{item.orderStatus}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={item.paymentClear ? 'success' : 'destructive'}>
                        {item.paymentClear ? 'Paid' : 'Unpaid'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-500 text-xs max-w-[150px] truncate">{item.remarks || '-'}</td>
                    <td className="px-4 py-3 text-right font-medium">{formatCurrencyRM(item.sellingPriceRm)}</td>
                    <td className="px-4 py-3 text-right text-blue-600 font-medium">{formatCurrencyRM(item.depositReceived)}</td>
                    <td className="px-4 py-3 text-right text-orange-600 font-medium">{formatCurrencyRM(item.balanceRm)}</td>
                    <td className="px-4 py-3 text-right">{formatCurrencyRM(item.costRm)}</td>
                    <td className="px-4 py-3 text-right font-medium text-green-600">{formatCurrencyRM(item.profitRm)}</td>
                    <td className="px-4 py-3">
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
                {paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={19} className="px-4 py-8 text-center text-slate-500">No items found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Pagination Controls */}
      {filtered.length > itemsPerPage && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4 px-2">
          <div className="text-sm text-slate-600 text-center sm:text-left">
            Showing {startIndex + 1}-{Math.min(endIndex, filtered.length)} of {filtered.length} items
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage === 1}
              className="text-xs px-2"
            >
              Prev
            </Button>
            <div className="flex items-center gap-1">
              {Array.from({ length: Math.min(3, totalPages) }, (_, i) => {
                let pageNum;
                if (totalPages <= 3) {
                  pageNum = i + 1;
                } else if (currentPage <= 2) {
                  pageNum = i + 1;
                } else if (currentPage >= totalPages - 1) {
                  pageNum = totalPages - 2 + i;
                } else {
                  pageNum = currentPage - 1 + i;
                }
                return (
                  <button
                    key={pageNum}
                    onClick={() => goToPage(pageNum)}
                    className={`w-8 h-8 rounded text-sm ${
                      currentPage === pageNum
                        ? 'bg-red-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => goToPage(currentPage + 1)}
              disabled={currentPage === totalPages}
              className="text-xs px-2"
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* View Item Dialog */}
      <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
        <DialogContent className="sm:max-w-[500px] max-w-[90vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Item Details</DialogTitle>
            <DialogDescription>
              View complete information about this inventory item.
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
                  <label className="text-xs font-medium text-slate-500">Date</label>
                  <p className="text-sm text-slate-900">{selectedItem.date}</p>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500">Product Name</label>
                <p className="text-sm font-semibold text-slate-900">{selectedItem.productName}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Customer Number</label>
                  <p className="text-sm text-slate-900">{selectedItem.customerNumber}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Location</label>
                  <p className="text-sm text-slate-900">{selectedItem.location}</p>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500">Tracking Number</label>
                <p className="text-sm text-slate-900">{selectedItem.trackingNumber}</p>
              </div>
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
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Order Status</label>
                  <div className="mt-1">
                    <Badge variant={getStatusBadgeVariant(selectedItem.orderStatus)}>{selectedItem.orderStatus}</Badge>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Payment Status</label>
                  <div className="mt-1">
                    <Badge variant={selectedItem.paymentClear ? 'success' : 'destructive'}>
                      {selectedItem.paymentClear ? 'Paid' : 'Unpaid'}
                    </Badge>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-3 border-t">
                <div>
                  <label className="text-xs font-medium text-slate-500">Selling Price</label>
                  <p className="text-base font-bold text-slate-900">{formatCurrencyRM(selectedItem.sellingPriceRm)}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Deposit Received</label>
                  <p className="text-base font-bold text-blue-600">{formatCurrencyRM(selectedItem.depositReceived)}</p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-500">Balance</label>
                  <p className="text-base font-bold text-orange-600">{formatCurrencyRM(selectedItem.balanceRm)}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Cost (RM)</label>
                  <p className="text-base font-bold text-slate-900">{formatCurrencyRM(selectedItem.costRm)}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500">Profit</label>
                  <p className="text-base font-bold text-green-600">{formatCurrencyRM(selectedItem.profitRm)}</p>
                </div>
              </div>
              {selectedItem.remarks && (
                <div>
                  <label className="text-xs font-medium text-slate-500">Remarks</label>
                  <p className="text-sm text-slate-900 italic">{selectedItem.remarks}</p>
                </div>
              )}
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
        <DialogContent className="sm:max-w-[600px] max-w-[90vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Inventory Item</DialogTitle>
            <DialogDescription>
              Update the information for this inventory item.
            </DialogDescription>
          </DialogHeader>
          {editForm && (
            <div className="space-y-4 mt-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Date</label>
                  <DatePicker
                    value={editForm.date}
                    onChange={(date) => setEditForm({...editForm, date})}
                    placeholder="Select date"
                    format="DD/MM/YYYY"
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
                <label className="text-sm font-medium">Order Status</label>
                <Select
                  value={editForm.orderStatus}
                  onValueChange={(value) => setEditForm({...editForm, orderStatus: value as any})}
                  options={[
                    { value: 'Ready Stock', label: 'Ready Stock' },
                    { value: 'Pending Dispatch', label: 'Pending Dispatch' },
                    { value: 'Pending Delivery', label: 'Pending Delivery' },
                    { value: 'Delivery In Progress', label: 'Delivery In Progress' },
                    { value: 'Pending Installation', label: 'Pending Installation' },
                    { value: 'Order Completed', label: 'Order Completed' },
                  ]}
                  placeholder="Select status"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Customer Number</label>
                <PhoneInput
                  value={editForm.customerNumber}
                  onChange={(value) => setEditForm({...editForm, customerNumber: value})}
                  placeholder="12-345-6789"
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
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Cost</label>
                  <div className="flex items-center">
                    <span className="inline-flex items-center px-3 h-10 rounded-l-md border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm">
                      RMB
                    </span>
                    <Input 
                      type="number"
                      value={editForm.costRmb} 
                      onChange={e => setEditForm({...editForm, costRmb: Number(e.target.value)})} 
                      placeholder="0.00"
                      className="rounded-l-none"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Delivery Fee</label>
                  <div className="flex items-center">
                    <span className="inline-flex items-center px-3 h-10 rounded-l-md border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm">
                      RMB
                    </span>
                    <Input 
                      type="number"
                      value={editForm.deliveryFeeRmb} 
                      onChange={e => setEditForm({...editForm, deliveryFeeRmb: Number(e.target.value)})} 
                      placeholder="0.00"
                      className="rounded-l-none"
                    />
                  </div>
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Order Status</label>
                <Select
                  value={editForm.orderStatus}
                  onValueChange={(value) => setEditForm({...editForm, orderStatus: value as any})}
                  options={[
                    { value: 'Ready Stock', label: 'Ready Stock' },
                    { value: 'Pending Dispatch', label: 'Pending Dispatch' },
                    { value: 'Pending Delivery', label: 'Pending Delivery' },
                    { value: 'Delivery In Progress', label: 'Delivery In Progress' },
                    { value: 'Pending Installation', label: 'Pending Installation' },
                    { value: 'Order Completed', label: 'Order Completed' },
                  ]}
                  placeholder="Select status"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Installation Date (Optional)</label>
                <DatePicker
                  value={editForm.installationDate || ''}
                  onChange={(date) => setEditForm({...editForm, installationDate: date})}
                  placeholder="Select installation date"
                  format="DD/MM/YYYY"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Selling Price</label>
                <div className="flex items-center">
                  <span className="inline-flex items-center px-3 h-10 rounded-l-md border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm">
                    RM
                  </span>
                  <Input 
                    type="number"
                    value={editForm.sellingPriceRm} 
                    onChange={e => setEditForm({...editForm, sellingPriceRm: Number(e.target.value)})} 
                    placeholder="0.00"
                    className="rounded-l-none"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Deposit Received</label>
                <div className="flex items-center">
                  <span className="inline-flex items-center px-3 h-10 rounded-l-md border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm">
                    RM
                  </span>
                  <Input 
                    type="number"
                    value={editForm.depositReceived} 
                    onChange={e => setEditForm({...editForm, depositReceived: Number(e.target.value)})} 
                    placeholder="0.00"
                    className="rounded-l-none"
                  />
                </div>
                <p className="text-xs text-slate-500">
                  Balance: {formatCurrencyRM((editForm.sellingPriceRm || 0) - (editForm.depositReceived || 0))}
                </p>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Payment Status</label>
                <Select
                  value={editForm.paymentClear ? 'paid' : 'unpaid'}
                  onValueChange={(value) => setEditForm({...editForm, paymentClear: value === 'paid'})}
                  options={[
                    { value: 'paid', label: 'Paid' },
                    { value: 'unpaid', label: 'Unpaid' },
                  ]}
                  placeholder="Select payment status"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Remarks</label>
                <Input 
                  value={editForm.remarks} 
                  onChange={e => setEditForm({...editForm, remarks: e.target.value})} 
                  placeholder="Optional notes"
                />
              </div>
              <div className="pt-4 flex justify-end gap-2">
                <Button variant="outline" onClick={() => setIsEditOpen(false)}>Cancel</Button>
                <Button onClick={handleSaveEdit}>Save Changes</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add New Item Dialog */}
      <Dialog open={isNewItemOpen} onOpenChange={setIsNewItemOpen}>
        <DialogContent className="sm:max-w-[600px] max-w-[90vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add New Inventory Item</DialogTitle>
            <DialogDescription>
              Fill in the details below to add a new item to your inventory.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Date</label>
                <DatePicker
                  value={newItemForm.date}
                  onChange={(date) => setNewItemForm({...newItemForm, date})}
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
              <label className="text-sm font-medium">Order Status</label>
              <Select
                value={newItemForm.orderStatus}
                onValueChange={(value) => setNewItemForm({...newItemForm, orderStatus: value as InventoryStatus})}
                options={[
                  { value: 'Ready Stock', label: 'Ready Stock' },
                  { value: 'Pending Dispatch', label: 'Pending Dispatch' },
                  { value: 'Pending Delivery', label: 'Pending Delivery' },
                  { value: 'Delivery In Progress', label: 'Delivery In Progress' },
                  { value: 'Pending Installation', label: 'Pending Installation' },
                  { value: 'Order Completed', label: 'Order Completed' },
                ]}
                placeholder="Select status"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Customer Number</label>
              <PhoneInput
                value={newItemForm.customerNumber}
                onChange={(value) => setNewItemForm({...newItemForm, customerNumber: value})}
                placeholder="12-345-6789"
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
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Cost</label>
                <div className="flex items-center">
                  <span className="inline-flex items-center px-3 h-10 rounded-l-md border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm">
                    RMB
                  </span>
                  <Input 
                    type="number"
                    value={newItemForm.costRmb || ''} 
                    onChange={e => setNewItemForm({...newItemForm, costRmb: Number(e.target.value)})} 
                    placeholder="0.00"
                    className="rounded-l-none"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Delivery Fee</label>
                <div className="flex items-center">
                  <span className="inline-flex items-center px-3 h-10 rounded-l-md border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm">
                    RMB
                  </span>
                  <Input 
                    type="number"
                    value={newItemForm.deliveryFeeRmb || ''} 
                    onChange={e => setNewItemForm({...newItemForm, deliveryFeeRmb: Number(e.target.value)})} 
                    placeholder="0.00"
                    className="rounded-l-none"
                  />
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Selling Price</label>
                <div className="flex items-center">
                  <span className="inline-flex items-center px-3 h-10 rounded-l-md border border-r-0 border-slate-200 bg-slate-50 text-slate-500 text-sm">
                    RM
                  </span>
                  <Input 
                    type="number"
                    value={newItemForm.sellingPriceRm || ''} 
                    onChange={e => setNewItemForm({...newItemForm, sellingPriceRm: Number(e.target.value)})} 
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
                    value={newItemForm.depositReceived || ''} 
                    onChange={e => setNewItemForm({...newItemForm, depositReceived: Number(e.target.value)})} 
                    placeholder="0.00"
                    className="rounded-l-none"
                  />
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-xs text-slate-500">
                Balance: {formatCurrencyRM((newItemForm.sellingPriceRm || 0) - (newItemForm.depositReceived || 0))}
              </p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Installation Date (Optional)</label>
              <DatePicker
                value={newItemForm.installationDate}
                onChange={(date) => setNewItemForm({...newItemForm, installationDate: date})}
                placeholder="Select installation date"
                format="DD/MM/YYYY"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Remarks</label>
              <Input 
                value={newItemForm.remarks} 
                onChange={e => setNewItemForm({...newItemForm, remarks: e.target.value})} 
                placeholder="Optional notes"
              />
            </div>
            <div className="pt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setIsNewItemOpen(false)}>Cancel</Button>
              <Button onClick={handleSaveItem} className="bg-red-600 hover:bg-red-700">Save Item</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Invoice Preview Dialog */}
      <Dialog open={isInvoicePreviewOpen} onOpenChange={setIsInvoicePreviewOpen}>
        <DialogContent className="sm:max-w-[800px] max-w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Invoice Preview</DialogTitle>
            <DialogDescription>
              Review the invoice before downloading. You can download it as a PDF.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4">
            {(() => {
              const itemsToInvoice = inventory.filter(i => selectedItems.has(i.id));
              const invoiceData = convertInventoryToInvoiceData(itemsToInvoice);
              return invoiceData ? <InvoicePreview data={invoiceData} /> : null;
            })()}
          </div>
          <div className="flex justify-end gap-2 mt-4 pt-4 border-t">
            <Button variant="outline" onClick={() => setIsInvoicePreviewOpen(false)}>
              Close
            </Button>
            <Button onClick={handleDownloadInvoice} className="bg-red-600 hover:bg-red-700">
              <Download className="h-4 w-4 mr-2" />
              Download PDF
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
