import { useEffect, useState, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { api } from '../services/api';
import { formatCurrencyRM } from '../lib/utils';
import { OrderWithInventory, InventoryItem } from '../types';
import { Package, AlertTriangle, TrendingUp, DollarSign, ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { useAuth } from '../contexts/AuthContext';
import { operationsApi, LowStockProduct } from '../services/operations';

export function Dashboard() {
  const { isManager } = useAuth();
  const [orders, setOrders] = useState<OrderWithInventory[]>([]);
  const [stockItems, setStockItems] = useState<InventoryItem[]>([]);
  const [upcomingInstallations, setUpcomingInstallations] = useState<OrderWithInventory[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [isMonthDropdownOpen, setIsMonthDropdownOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [lowStock, setLowStock] = useState<LowStockProduct[]>([]);
  
  const [stats, setStats] = useState({
    totalItems: 0,
    totalCost: 0,
    totalRevenue: 0,
    totalProfit: 0,
    unpaidItems: 0,
  });

  useEffect(() => {
    const loadData = async () => {
      setIsLoading(true);
      try {
        // Load orders (customer orders with inventory details)
        const ordersData = await api.orders.getAllWithInventory();
        setOrders(ordersData);
        
        // Load stock items
        const stockData = await api.inventory.getAll();
        setStockItems(stockData);
        
        // Get upcoming installations (orders with installation time)
        const today = new Date();
        const itemsWithInstallation = ordersData
          .filter(order => order.installationTime && order.installationTime.trim() !== '')
          .filter(order => {
            // Parse order date in DD/MM/YYYY format
            if (!order.orderDate || typeof order.orderDate !== 'string') return false;
            const parts = order.orderDate.split('/');
            if (parts.length !== 3) return false;
            const [day, month, year] = parts;
            if (!day || !month || !year) return false;
            const installDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
            return installDate >= today;
          })
          .sort((a, b) => {
            const [dayA, monthA, yearA] = a.orderDate.split('/');
            const [dayB, monthB, yearB] = b.orderDate.split('/');
            const dateA = new Date(parseInt(yearA), parseInt(monthA) - 1, parseInt(dayA));
            const dateB = new Date(parseInt(yearB), parseInt(monthB) - 1, parseInt(dayB));
            return dateA.getTime() - dateB.getTime();
          })
          .slice(0, 5);
        
        setUpcomingInstallations(itemsWithInstallation);

        // Extract unique months from orders data (using createdAt, not orderDate)
        const months = new Set<string>();
        ordersData.forEach(order => {
          if (!order.createdAt) return;
          const date = new Date(order.createdAt);
          const year = date.getFullYear();
          const month = (date.getMonth() + 1).toString().padStart(2, '0');
          months.add(`${year}-${month}`);
        });
        
        const sortedMonths = Array.from(months).sort().reverse();
        setAvailableMonths(sortedMonths);
        
        // Set default to most recent month
        if (sortedMonths.length > 0) {
          setSelectedMonth(sortedMonths[0]);
        }
      } catch (err) {
        console.error('Error loading dashboard data:', err);
      }
      
      setIsLoading(false);
    };
    loadData();
  }, []);

  useEffect(() => {
    operationsApi.reports.lowStock().then(setLowStock).catch((err) => console.error('Error loading low stock:', err));
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsMonthDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handlePreviousMonth = () => {
    if (!selectedMonth) return;
    const currentIndex = availableMonths.indexOf(selectedMonth);
    if (currentIndex < availableMonths.length - 1) {
      setSelectedMonth(availableMonths[currentIndex + 1]);
    }
  };

  const handleNextMonth = () => {
    if (!selectedMonth) return;
    const currentIndex = availableMonths.indexOf(selectedMonth);
    if (currentIndex > 0) {
      setSelectedMonth(availableMonths[currentIndex - 1]);
    }
  };

  const formatMonthDisplay = (monthStr: string) => {
    if (!monthStr) return 'All Time';
    const [year, month] = monthStr.split('-');
    const date = new Date(parseInt(year), parseInt(month) - 1);
    return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long' });
  };

  useEffect(() => {
    // Filter orders by selected month (using createdAt, not orderDate)
    let filteredOrders = orders;
    
    if (selectedMonth) {
      filteredOrders = orders.filter(order => {
        if (!order.createdAt) return false;
        
        const date = new Date(order.createdAt);
        const year = date.getFullYear();
        const month = (date.getMonth() + 1).toString().padStart(2, '0');
        const orderMonthStr = `${year}-${month}`;
        
        return orderMonthStr === selectedMonth;
      });
    }

    const totalCost = filteredOrders.reduce((sum, o) => sum + o.totalCostRm, 0);
    const totalRevenue = filteredOrders.reduce((sum, o) => sum + o.sellingPriceRm, 0);
    const totalProfit = filteredOrders.reduce((sum, o) => sum + o.profitRm, 0);
    
    // Calculate unpaid cost from stock items (inventory_new table)
    // This is the sum of (cost_rmb + delivery_fee_rmb) * 0.6 for items where cost_payment_clear = false
    const unpaidCost = stockItems
      .filter(item => !item.costPaymentClear)
      .reduce((sum, item) => {
        // Convert RMB to RM using 0.6 exchange rate
        const totalRmb = item.costRmb + item.deliveryFeeRmb;
        const totalRm = totalRmb * 0.6;
        return sum + totalRm;
      }, 0);
    
    setStats({
      totalItems: filteredOrders.length,
      totalCost,
      totalRevenue,
      totalProfit,
      unpaidItems: unpaidCost,
    });
  }, [orders, selectedMonth, stockItems]);

  const getStatusBadgeVariant = (status: string) => {
    if (status === 'Completed') return 'success';
    if (status === 'Pending Installation') return 'warning';
    if (status === 'Cancelled') return 'destructive';
    return 'secondary';
  };

  return (
    <div className="space-y-6">
      {/* Loading Spinner Overlay */}
      {isLoading && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      )}
      
      {/* Month Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <label className="text-sm font-medium text-slate-700 text-center sm:text-left">Filter by Month:</label>
        <div className="flex items-center justify-center gap-2 mx-auto sm:mx-0">
          <button
            onClick={handlePreviousMonth}
            disabled={!selectedMonth || availableMonths.indexOf(selectedMonth) === availableMonths.length - 1}
            className="p-2 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            title="Previous month"
          >
            <ChevronLeft className="h-5 w-5 text-slate-600" />
          </button>
          
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => setIsMonthDropdownOpen(!isMonthDropdownOpen)}
              className="px-3 py-2 rounded-lg text-sm focus:outline-none min-w-[180px] text-center hover:bg-slate-50 transition-colors"
            >
              {formatMonthDisplay(selectedMonth)}
            </button>
            
            {isMonthDropdownOpen && (
              <div className="absolute top-full left-0 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg z-10 max-h-[300px] overflow-y-auto">
                <button
                  onClick={() => {
                    setSelectedMonth('');
                    setIsMonthDropdownOpen(false);
                  }}
                  className={`w-full px-3 py-2 text-left text-sm hover:bg-slate-50 transition-colors ${
                    selectedMonth === '' ? 'bg-slate-100 font-medium' : ''
                  }`}
                >
                  All Time
                </button>
                {availableMonths.map(month => (
                  <button
                    key={month}
                    onClick={() => {
                      setSelectedMonth(month);
                      setIsMonthDropdownOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-sm hover:bg-slate-50 transition-colors ${
                      selectedMonth === month ? 'bg-slate-100 font-medium' : ''
                    }`}
                  >
                    {formatMonthDisplay(month)}
                  </button>
                ))}
              </div>
            )}
          </div>
          
          <button
            onClick={handleNextMonth}
            disabled={!selectedMonth || availableMonths.indexOf(selectedMonth) === 0}
            className="p-2 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            title="Next month"
          >
            <ChevronRight className="h-5 w-5 text-slate-600" />
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className={`grid grid-cols-2 gap-4 ${isManager ? 'md:grid-cols-5' : 'md:grid-cols-2'}`}>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 p-4">
            <CardTitle className="text-xs font-medium text-slate-500">Total Items</CardTitle>
            <Package className="h-4 w-4 text-slate-400" />
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <div className="text-2xl font-bold">{stats.totalItems}</div>
          </CardContent>
        </Card>
        {isManager && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 p-4">
              <CardTitle className="text-xs font-medium text-slate-500">Total Cost</CardTitle>
              <DollarSign className="h-4 w-4 text-red-500" />
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="text-xl font-bold text-red-600">{formatCurrencyRM(stats.totalCost)}</div>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 p-4">
            <CardTitle className="text-xs font-medium text-slate-500">Total Revenue</CardTitle>
            <DollarSign className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <div className="text-xl font-bold text-green-600">{formatCurrencyRM(stats.totalRevenue)}</div>
          </CardContent>
        </Card>
        {isManager && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 p-4">
              <CardTitle className="text-xs font-medium text-slate-500">Total Profit</CardTitle>
              <TrendingUp className="h-4 w-4 text-green-500" />
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="text-xl font-bold text-green-600">{formatCurrencyRM(stats.totalProfit)}</div>
            </CardContent>
          </Card>
        )}
        {isManager && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 p-4">
              <CardTitle className="text-xs font-medium text-slate-500">Unpaid Cost</CardTitle>
              <AlertTriangle className="h-4 w-4 text-yellow-500" />
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="text-xl font-bold text-yellow-600">{formatCurrencyRM(stats.unpaidItems)}</div>
            </CardContent>
          </Card>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Upcoming Installations */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Upcoming Installations</CardTitle>
            <Link to="/orders" className="text-sm text-red-600 hover:underline">View All Orders</Link>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {upcomingInstallations.map(order => (
                <div key={order.id} className="flex items-start gap-4 border-b border-slate-100 pb-4 last:border-0 last:pb-0">
                  <div className="flex flex-col items-center justify-center bg-slate-50 rounded-lg p-2 min-w-[60px]">
                    <span className="text-xs text-slate-500 font-medium">
                      {(() => {
                        const parts = order.orderDate.split('/');
                        if (parts.length !== 3) return '';
                        const [day, month, year] = parts;
                        const date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
                        return format(date, 'MMM');
                      })()}
                    </span>
                    <span className="text-lg font-bold text-slate-900">
                      {order.orderDate.split('/')[0]}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{order.productName}</p>
                    <p className="text-xs text-slate-500 truncate">{order.customerNumber}</p>
                    <p className="text-xs text-slate-500 mt-1">{order.installationLocation || 'Location TBD'}</p>
                  </div>
                  <Badge variant={getStatusBadgeVariant(order.orderStatus)} className="text-[10px]">
                    {order.orderStatus}
                  </Badge>
                </div>
              ))}
              {upcomingInstallations.length === 0 && (
                <p className="text-sm text-slate-500 text-center py-4">No upcoming installations</p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Recent Orders */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Recent Orders</CardTitle>
            <Link to="/orders" className="text-sm text-red-600 hover:underline">View All</Link>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {orders.slice(0, 5).map(order => (
                <div key={order.id} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 border-b border-slate-100 pb-4 last:border-0 last:pb-0">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{order.productName}</p>
                    <p className="text-xs text-slate-500 truncate">{order.customerNumber} • {order.installationLocation || 'N/A'}</p>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span className="text-sm font-medium text-slate-900">{formatCurrencyRM(order.sellingPriceRm)}</span>
                    <Badge variant={getStatusBadgeVariant(order.orderStatus)} className="text-[10px]">
                      {order.orderStatus}
                    </Badge>
                  </div>
                </div>
              ))}
              {orders.length === 0 && (
                <p className="text-sm text-slate-500 text-center py-4">No orders yet</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6">
        {/* Low stock */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Low stock</CardTitle>
            <Link to="/inventory" className="text-sm text-red-600 hover:underline">View Inventory</Link>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {lowStock.map(item => (
                <div key={item.product_name} className="flex items-center gap-3 border-b border-slate-100 pb-4 last:border-0 last:pb-0">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{item.product_name}</p>
                    <p className="text-xs text-slate-500">Sold {item.sold_90d} in 90 days</p>
                  </div>
                  <Badge variant={item.available <= 0 ? 'destructive' : 'warning'} className="text-[10px]">
                    {item.available} left
                  </Badge>
                </div>
              ))}
              {lowStock.length === 0 && (
                <p className="text-sm text-slate-500 text-center py-4">No fast-moving items are low</p>
              )}
            </div>
          </CardContent>
        </Card>

      </div>
    </div>
  );
}
