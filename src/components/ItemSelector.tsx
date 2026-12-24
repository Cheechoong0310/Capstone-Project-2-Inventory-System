import { useState, useEffect } from 'react';
import { InventoryItem } from '../types';
import { formatCurrencyRM, cn } from '../lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Plus, Trash2, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export interface SelectedItem {
  inventoryId: number;
  quantity: number;
  unitCostRm: number; // Actual cost per unit from inventory
  sellingPriceRm: number; // Selling price per unit for this item
  productName: string;
  actualCostRm: number; // The actual cost from inventory (same as unitCostRm)
}

interface ItemSelectorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  availableItems: InventoryItem[];
  selectedItems: SelectedItem[];
  onItemsChange: (items: SelectedItem[]) => void;
}

export function ItemSelector({
  open,
  onOpenChange,
  availableItems,
  selectedItems,
  onItemsChange,
}: ItemSelectorProps) {
  const { isManager } = useAuth();
  const [search, setSearch] = useState('');
  const [filteredItems, setFilteredItems] = useState<InventoryItem[]>(availableItems);

  useEffect(() => {
    if (search.trim()) {
      const lowerSearch = search.toLowerCase();
      setFilteredItems(
        availableItems.filter(
          (item) =>
            item.productName.toLowerCase().includes(lowerSearch) ||
            item.trackingNumber.toLowerCase().includes(lowerSearch) ||
            item.id.toString().includes(lowerSearch)
        )
      );
    } else {
      setFilteredItems(availableItems);
    }
  }, [search, availableItems]);

  const handleAddItem = (item: InventoryItem) => {
    // Check if item already selected
    const existing = selectedItems.find((si) => si.inventoryId === item.id);
    if (existing) {
      // Increase quantity
      onItemsChange(
        selectedItems.map((si) =>
          si.inventoryId === item.id
            ? { ...si, quantity: si.quantity + 1 }
            : si
        )
      );
    } else {
      // Add new item with default selling price = 0 (user must enter)
      onItemsChange([
        ...selectedItems,
        {
          inventoryId: item.id,
          quantity: 1,
          unitCostRm: item.costRm, // Actual cost from inventory
          sellingPriceRm: 0, // Selling price - user must enter
          actualCostRm: item.costRm, // Actual cost from inventory
          productName: item.productName,
        },
      ]);
    }
  };

  const handleRemoveItem = (inventoryId: number) => {
    onItemsChange(selectedItems.filter((si) => si.inventoryId !== inventoryId));
  };

  const handleQuantityChange = (inventoryId: number, quantity: number) => {
    if (quantity < 1) return;
    onItemsChange(
      selectedItems.map((si) =>
        si.inventoryId === inventoryId ? { ...si, quantity } : si
      )
    );
  };

  const handleSellingPriceChange = (inventoryId: number, sellingPrice: number) => {
    if (sellingPrice < 0) return;
    onItemsChange(
      selectedItems.map((si) =>
        si.inventoryId === inventoryId ? { ...si, sellingPriceRm: sellingPrice } : si
      )
    );
  };

  const getTotalCost = () => {
    return selectedItems.reduce(
      (sum, item) => sum + item.sellingPriceRm * item.quantity,
      0
    );
  };

  const getSelectedQuantity = (inventoryId: number) => {
    const item = selectedItems.find((si) => si.inventoryId === inventoryId);
    return item ? item.quantity : 0;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[700px] max-w-[95vw] max-h-[90dvh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Select Items for Order</DialogTitle>
          <DialogDescription>
            Choose items from inventory to add to this order. Items in transit can be selected for pre-booked installations.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-hidden flex flex-col gap-4">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
            <Input
              placeholder="Search by product name, tracking number, or ID..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {/* Selected Items Summary */}
          {selectedItems.length > 0 && (
            <div className="bg-slate-50 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-700">
                  Selected Items ({selectedItems.length})
                </span>
                <span className="text-sm font-bold text-slate-900">
                  Total Selling Price: {formatCurrencyRM(getTotalCost())}
                </span>
              </div>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {selectedItems.map((item) => {
                  const availableItem = availableItems.find(ai => ai.id === item.inventoryId);
                  const maxQty = availableItem?.quantity || 1;
                  const isQtyDisabled = maxQty <= 1;
                  const totalSellingPrice = item.sellingPriceRm * item.quantity;
                  const totalCost = item.actualCostRm * item.quantity;
                  const profit = totalSellingPrice - totalCost;

                  return (
                    <div
                      key={item.inventoryId}
                      className="bg-white rounded-lg p-3 space-y-2"
                    >
                      {/* Product Name and Remove Button */}
                      <div className="flex items-start justify-between">
                        <span className="font-medium text-slate-900 flex-1">
                          {item.productName}
                        </span>
                        <button
                          onClick={() => handleRemoveItem(item.inventoryId)}
                          className="p-1 hover:bg-red-50 rounded transition-colors"
                          title="Remove"
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </button>
                      </div>

                      {/* Quantity and Selling Price Inputs */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-xs text-slate-500 mb-1 block">Quantity</label>
                          <input
                            type="number"
                            min="1"
                            max={maxQty}
                            value={item.quantity}
                            onChange={(e) =>
                              handleQuantityChange(
                                item.inventoryId,
                                parseInt(e.target.value) || 1
                              )
                            }
                            disabled={isQtyDisabled}
                            className={cn(
                              "w-full px-2 py-1.5 border border-slate-200 rounded text-sm",
                              isQtyDisabled && "bg-slate-50 text-slate-400 cursor-not-allowed"
                            )}
                          />
                        </div>
                        <div>
                          <label className="text-xs text-slate-500 mb-1 block">
                            Selling Price (RM) <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.sellingPriceRm || ''}
                            onChange={(e) =>
                              handleSellingPriceChange(
                                item.inventoryId,
                                parseFloat(e.target.value) || 0
                              )
                            }
                            placeholder="0.00"
                            className={cn(
                              "w-full px-2 py-1.5 border rounded text-sm",
                              item.sellingPriceRm === 0 ? "border-red-300 bg-red-50" : "border-slate-200"
                            )}
                          />
                        </div>
                      </div>

                      {/* Cost and Profit Summary */}
                      <div className="text-xs space-y-0.5 pt-1 border-t border-slate-100">
                        {isManager && (
                        <div className="flex justify-between text-slate-600">
                          <span>Cost:</span>
                          <span>{formatCurrencyRM(item.actualCostRm)} × {item.quantity} = {formatCurrencyRM(totalCost)}</span>
                        </div>
                        )}
                        <div className="flex justify-between font-medium text-slate-900">
                          <span>Selling:</span>
                          <span>{formatCurrencyRM(item.sellingPriceRm)} × {item.quantity} = {formatCurrencyRM(totalSellingPrice)}</span>
                        </div>
                        {isManager && (
                        <div className={cn(
                          "flex justify-between font-medium",
                          profit >= 0 ? "text-green-600" : "text-red-600"
                        )}>
                          <span>Profit:</span>
                          <span>{formatCurrencyRM(profit)}</span>
                        </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Available Items List */}
          <div className="flex-1 overflow-y-auto border border-slate-200 rounded-lg">
            <div className="divide-y divide-slate-100">
              {filteredItems.length === 0 ? (
                <div className="p-8 text-center text-slate-500">
                  No items found
                </div>
              ) : (
                filteredItems.map((item) => {
                  const selectedQty = getSelectedQuantity(item.id);
                  return (
                    <div
                      key={item.id}
                      className="p-3 hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <span className="font-medium text-slate-900 truncate">
                              {item.productName}
                            </span>
                            {/* Status Badge */}
                            {item.status !== 'Ready Stock' && (
                              <Badge 
                                variant="outline" 
                                className={`text-xs ${
                                  item.status === 'Pending Dispatch' 
                                    ? 'border-amber-300 bg-amber-50 text-amber-700'
                                    : item.status === 'Pending Delivery'
                                    ? 'border-blue-300 bg-blue-50 text-blue-700'
                                    : item.status === 'Delivery In Progress'
                                    ? 'border-purple-300 bg-purple-50 text-purple-700'
                                    : 'border-slate-300 bg-slate-50 text-slate-700'
                                }`}
                              >
                                {item.status}
                              </Badge>
                            )}
                            {selectedQty > 0 && (
                              <Badge variant="secondary" className="text-xs">
                                {selectedQty} selected
                              </Badge>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 space-y-0.5">
                            <div>ID: {item.id} • Tracking: {item.trackingNumber}</div>
                            <div>Location: {item.location} • Qty: {item.quantity}</div>
                            {isManager && (
                            <div className="font-medium text-slate-700">
                              Cost: {formatCurrencyRM(item.costRm)}
                            </div>
                            )}
                          </div>
                        </div>
                        <Button
                          size="sm"
                          onClick={() => handleAddItem(item)}
                          className="shrink-0"
                        >
                          <Plus className="h-4 w-4 mr-1" />
                          Add
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-between items-center pt-4 border-t">
          <div className="text-sm text-slate-600">
            {selectedItems.length} item(s) selected
            {selectedItems.some(item => item.sellingPriceRm === 0) && (
              <span className="text-red-600 ml-2">• Enter selling prices</span>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={(e) => {
                e.stopPropagation();
                onOpenChange(false);
              }}
              disabled={selectedItems.length === 0 || selectedItems.some(item => item.sellingPriceRm === 0)}
              className="bg-red-600 hover:bg-red-700"
            >
              Confirm Selection
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
