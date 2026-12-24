import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { api } from '../services/api';
import { operationsApi, CustomerSummary, phoneDigits } from '../services/operations';
import { OrderWithInventory } from '../types';
import { formatCurrencyRM } from '../lib/utils';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { Select } from '../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { ToastContainer } from '../components/ui/toast';
import { useToast } from '../hooks/useToast';

type SortKey = 'last_order' | 'total_spent' | 'outstanding';

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  try { return format(parseISO(iso), 'dd/MM/yyyy'); } catch { return '—'; }
};

const orderStatusBadge = (status: string) => {
  if (status === 'Completed') return 'success';
  if (status === 'Pending Installation') return 'pending_installation';
  if (status === 'Cancelled') return 'destructive';
  if (status === 'Pending Dispatch') return 'pending_dispatch';
  if (status === 'Pending Delivery') return 'pending_delivery';
  if (status === 'Delivery In Progress') return 'delivery_in_progress';
  return 'secondary';
};

const orderProducts = (o: OrderWithInventory) => {
  const names = (o.items ?? []).map((i) => (i.quantity > 1 ? `${i.productName} x${i.quantity}` : i.productName)).filter(Boolean);
  return names.length ? names.join(', ') : o.productName || '—';
};

export function Customers() {
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [orders, setOrders] = useState<OrderWithInventory[]>([]);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('last_order');
  const [isLoading, setIsLoading] = useState(true);
  const [selected, setSelected] = useState<CustomerSummary | null>(null);
  const { toasts, removeToast, error } = useToast();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [c, o] = await Promise.all([operationsApi.customers.list(), api.orders.getAllWithInventory()]);
        if (!cancelled) { setCustomers(c); setOrders(o); }
      } catch (err) {
        console.error('Error loading customers:', err);
        if (!cancelled) error('Failed to load customers.');
      }
      if (!cancelled) setIsLoading(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = phoneDigits(q);
    const list = customers.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (qDigits !== '' && c.phone_key.includes(qDigits)) ||
        c.car_plates.some((p) => p.toLowerCase().includes(q)) ||
        c.car_models.some((m) => m.toLowerCase().includes(q))
      );
    });
    const key = (c: CustomerSummary) =>
      sortBy === 'total_spent' ? c.total_spent : sortBy === 'outstanding' ? c.outstanding : new Date(c.last_order_at ?? 0).getTime();
    return [...list].sort((a, b) => key(b) - key(a));
  }, [customers, search, sortBy]);

  const customerOrders = useMemo(() => {
    if (!selected) return [];
    return orders.filter((o) => phoneDigits(o.customerNumber) === selected.phone_key)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }, [orders, selected]);

  return (
    <div className="space-y-4">
      <ToastContainer toasts={toasts} onClose={removeToast} />
      {isLoading && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-2">
        <div className="relative flex-1 md:max-w-md">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
          <Input
            placeholder="Search by name, phone, car plate, car model..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="md:w-56">
          <Select
            value={sortBy}
            onValueChange={(v) => setSortBy(v as SortKey)}
            options={[
              { value: 'last_order', label: 'Sort: Last order' },
              { value: 'total_spent', label: 'Sort: Total spent' },
              { value: 'outstanding', label: 'Sort: Outstanding' },
            ]}
          />
        </div>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {visible.map((c) => (
          <Card key={c.phone_key} className="cursor-pointer" onClick={() => setSelected(c)}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between mb-2">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 text-base truncate">{c.name || c.phone}</p>
                  {c.name && <p className="text-sm text-slate-600">{c.phone}</p>}
                </div>
                {c.open_orders > 0 && <Badge variant="pending_installation" className="ml-2 shrink-0">{c.open_orders} open</Badge>}
              </div>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">Orders</span><span className="text-slate-900 font-medium">{c.order_count}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Total spent</span><span className="text-slate-900 font-medium">{formatCurrencyRM(c.total_spent)}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Outstanding</span><span className={c.outstanding > 0 ? 'text-red-600 font-medium' : 'text-slate-900 font-medium'}>{formatCurrencyRM(c.outstanding)}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Last order</span><span className="text-slate-900">{fmtDate(c.last_order_at)}</span></div>
              </div>
            </CardContent>
          </Card>
        ))}
        {!isLoading && visible.length === 0 && <div className="text-center py-10 text-slate-500">No customers found.</div>}
      </div>

      {/* Desktop table */}
      <Card className="hidden md:block">
        <div className="overflow-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 uppercase bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Phone</th>
                <th className="px-4 py-3 font-medium text-right">Orders</th>
                <th className="px-4 py-3 font-medium text-right">Open</th>
                <th className="px-4 py-3 font-medium text-right">Total spent</th>
                <th className="px-4 py-3 font-medium text-right">Outstanding</th>
                <th className="px-4 py-3 font-medium">Last order</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <tr key={c.phone_key} className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => setSelected(c)}>
                  <td className="px-4 py-3 font-medium text-slate-900">{c.name || <span className="font-normal text-slate-400">No name</span>}</td>
                  <td className="px-4 py-3 text-slate-600">{c.phone}</td>
                  <td className="px-4 py-3 text-right">{c.order_count}</td>
                  <td className="px-4 py-3 text-right">{c.open_orders}</td>
                  <td className="px-4 py-3 text-right">{formatCurrencyRM(c.total_spent)}</td>
                  <td className={`px-4 py-3 text-right ${c.outstanding > 0 ? 'text-red-600 font-medium' : ''}`}>{formatCurrencyRM(c.outstanding)}</td>
                  <td className="px-4 py-3 text-slate-600">{fmtDate(c.last_order_at)}</td>
                </tr>
              ))}
              {!isLoading && visible.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">No customers found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {visible.length > 0 && <p className="text-center text-sm text-slate-500">{visible.length} customers</p>}

      <Dialog open={!!selected} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="sm:max-w-[640px] max-h-[90dvh] overflow-y-auto overflow-x-hidden">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>{selected.name || selected.phone}</DialogTitle>
                <DialogDescription>{selected.name ? selected.phone : 'No name on record'}</DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="bg-slate-50 rounded-lg p-2"><p className="text-xs text-slate-500">Orders</p><p className="font-bold">{selected.order_count}</p></div>
                  <div className="bg-slate-50 rounded-lg p-2"><p className="text-xs text-slate-500">Total spent</p><p className="font-bold text-sm">{formatCurrencyRM(selected.total_spent)}</p></div>
                  <div className="bg-slate-50 rounded-lg p-2"><p className="text-xs text-slate-500">Outstanding</p><p className={`font-bold text-sm ${selected.outstanding > 0 ? 'text-red-600' : ''}`}>{formatCurrencyRM(selected.outstanding)}</p></div>
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-2">Vehicles</h3>
                  {selected.car_models.length === 0 && selected.car_plates.length === 0 ? (
                    <p className="text-sm text-slate-500">No vehicle details recorded.</p>
                  ) : (
                    <div className="space-y-1 text-sm text-slate-700">
                      {selected.car_models.length > 0 && <p><span className="text-slate-500">Models: </span>{selected.car_models.join(', ')}</p>}
                      {selected.car_plates.length > 0 && <p><span className="text-slate-500">Plates: </span>{selected.car_plates.join(', ')}</p>}
                    </div>
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-2">Orders</h3>
                  <div className="space-y-3">
                    {customerOrders.map((o) => (
                      <div key={o.id} className="border border-slate-200 rounded-lg p-3 text-sm">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-slate-600">{fmtDate(o.createdAt)}</span>
                          <Badge variant={orderStatusBadge(o.orderStatus)}>{o.orderStatus}</Badge>
                        </div>
                        <p className="font-medium text-slate-900 break-words">{orderProducts(o)}</p>
                        <div className="flex justify-between mt-2">
                          <span className="text-slate-500">Total <span className="text-slate-900 font-medium">{formatCurrencyRM(o.sellingPriceRm)}</span></span>
                          <span className="text-slate-500">Balance <span className={o.balanceRm > 0 && !o.paymentClear && o.orderStatus !== 'Cancelled' ? 'text-red-600 font-medium' : 'text-slate-900 font-medium'}>{formatCurrencyRM(o.balanceRm)}</span></span>
                        </div>
                      </div>
                    ))}
                    {customerOrders.length === 0 && <p className="text-sm text-slate-500">No orders found.</p>}
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
