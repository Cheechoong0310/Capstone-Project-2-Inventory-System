import { useEffect, useMemo, useState } from 'react';
import { Search, Download, Trash2, FileText, Eye, ExternalLink } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { Link } from 'react-router-dom';
import { operationsApi, InvoiceRecord, isMissingTableError, phoneDigits, staffNames } from '../services/operations';
import { downloadTemplateBasedPDF, generateInvoiceFromTemplate } from '../lib/pdfTemplateGenerator';
import { formatCurrencyRM } from '../lib/utils';
import { useAuth } from '../contexts/AuthContext';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Select } from '../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { ToastContainer } from '../components/ui/toast';
import { useToast } from '../hooks/useToast';

type LocationFilter = 'all' | 'KL' | 'JB';

const fmtIssued = (iso: string) => {
  try { return format(parseISO(iso), 'dd/MM/yyyy, HH:mm'); } catch { return '—'; }
};

const itemSummary = (inv: InvoiceRecord) => {
  const names = (inv.data?.items ?? []).map((i) => (i.quantity > 1 ? `${i.name} x${i.quantity}` : i.name)).filter(Boolean);
  return names.length ? names.join(', ') : `${inv.item_count} item${inv.item_count === 1 ? '' : 's'}`;
};

export function Invoices() {
  const { isManager } = useAuth();
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [location, setLocation] = useState<LocationFilter>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [notSetUp, setNotSetUp] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ inv: InvoiceRecord; url: string } | null>(null);
  const { toasts, removeToast, success, error } = useToast();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, staff] = await Promise.all([operationsApi.invoices.list(), staffNames().catch(() => ({}))]);
        if (!cancelled) { setInvoices(list); setNames(staff); }
      } catch (err) {
        console.error('Error loading invoices:', err);
        if (!cancelled) {
          if (isMissingTableError(err)) setNotSetUp(true);
          else error('Failed to load past invoices.');
        }
      }
      if (!cancelled) setIsLoading(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = phoneDigits(q);
    return invoices.filter((inv) => {
      if (location !== 'all' && inv.location !== location) return false;
      if (!q) return true;
      return (
        inv.invoice_number.toLowerCase().includes(q) ||
        (qDigits.length >= 3 && phoneDigits(inv.customer_number).includes(qDigits)) ||
        inv.car_plate.toLowerCase().includes(q) ||
        inv.car_model.toLowerCase().includes(q) ||
        itemSummary(inv).toLowerCase().includes(q)
      );
    });
  }, [invoices, search, location]);

  const issuedBy = (inv: InvoiceRecord) => (inv.created_by ? names[inv.created_by] ?? 'Staff' : '—');

  const handleDownload = async (inv: InvoiceRecord) => {
    setBusyId(inv.id);
    try {
      await downloadTemplateBasedPDF(inv.data, `Invoice_${inv.customer_number || 'customer'}_${inv.invoice_number}.pdf`);
    } catch (err) {
      console.error('Error re-generating invoice:', err);
      error('Could not generate the PDF. Please try again.');
    }
    setBusyId(null);
  };

  const handlePreview = async (inv: InvoiceRecord) => {
    setBusyId(inv.id);
    try {
      const bytes = await generateInvoiceFromTemplate(inv.data);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
      setPreview({ inv, url });
    } catch (err) {
      console.error('Error previewing invoice:', err);
      error('Could not generate the PDF. Please try again.');
    }
    setBusyId(null);
  };

  const closePreview = () => {
    if (preview) URL.revokeObjectURL(preview.url);
    setPreview(null);
  };

  const handleDelete = async (inv: InvoiceRecord) => {
    if (!confirm(`Delete invoice #${inv.invoice_number} from the history? The orders are not affected.`)) return;
    setBusyId(inv.id);
    try {
      await operationsApi.invoices.remove(inv.id);
      setInvoices((list) => list.filter((i) => i.id !== inv.id));
      success(`Invoice #${inv.invoice_number} removed from history.`);
    } catch (err) {
      console.error('Error deleting invoice:', err);
      error(err instanceof Error ? err.message : 'Could not delete the invoice.');
    }
    setBusyId(null);
  };

  const actions = (inv: InvoiceRecord) => (
    <div className="flex items-center justify-end gap-1">
      <Button variant="outline" size="sm" onClick={() => handlePreview(inv)} disabled={busyId !== null}>
        <Eye className="h-4 w-4 mr-2" /> View
      </Button>
      <Button variant="outline" size="sm" onClick={() => handleDownload(inv)} disabled={busyId !== null}>
        <Download className={`h-4 w-4 mr-2 ${busyId === inv.id ? 'animate-pulse' : ''}`} />
        {busyId === inv.id ? 'Generating...' : 'PDF'}
      </Button>
      {isManager && (
        <Button variant="ghost" size="icon" onClick={() => handleDelete(inv)} disabled={busyId !== null}
          aria-label={`Delete invoice ${inv.invoice_number}`} title="Delete from history">
          <Trash2 className="h-4 w-4 text-slate-500" />
        </Button>
      )}
    </div>
  );

  if (notSetUp) {
    return (
      <Card className="max-w-xl">
        <CardContent className="p-6 space-y-2">
          <p className="font-semibold text-slate-900">Past invoices are not switched on yet</p>
          <p className="text-sm text-slate-600">
            The database update that stores invoices has not been applied. Ask the owner to run
            <span className="font-mono text-slate-800"> 20261027100000_invoices.sql </span>
            in the Supabase SQL editor. Invoices downloaded after that will appear here.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <ToastContainer toasts={toasts} onClose={removeToast} />
      <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) closePreview(); }}>
        <DialogContent className="sm:max-w-[860px] max-w-[95vw] max-h-[95dvh] flex flex-col">
          {preview && (
            <>
              <DialogHeader>
                <DialogTitle>Invoice #{preview.inv.invoice_number}</DialogTitle>
                <DialogDescription>{fmtIssued(preview.inv.issued_at)} · {preview.inv.customer_number || 'No phone'}</DialogDescription>
              </DialogHeader>
              <iframe src={preview.url} title={`Invoice ${preview.inv.invoice_number}`} className="w-full h-[70dvh] rounded-md border border-slate-200 bg-slate-100" />
              <div className="flex flex-wrap justify-end gap-2">
                <a href={preview.url} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center h-9 px-3 rounded-md border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50">
                  <ExternalLink className="h-4 w-4 mr-2" /> Open in new tab
                </a>
                <Button size="sm" onClick={() => handleDownload(preview.inv)} disabled={busyId !== null}>
                  <Download className="h-4 w-4 mr-2" /> Download
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      {isLoading && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-2">
        <div className="relative flex-1 md:max-w-md">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
          <Input
            placeholder="Search by invoice no., phone, car plate, product..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search past invoices"
          />
        </div>
        <div className="md:w-48">
          <Select
            value={location}
            onValueChange={(v) => setLocation(v as LocationFilter)}
            options={[
              { value: 'all', label: 'All locations' },
              { value: 'KL', label: 'KL' },
              { value: 'JB', label: 'JB' },
            ]}
          />
        </div>
      </div>

      {!isLoading && invoices.length === 0 && (
        <Card>
          <CardContent className="p-8 text-center space-y-3">
            <FileText className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="font-medium text-slate-900">No invoices yet</p>
            <p className="text-sm text-slate-500">
              Every invoice you download from the Orders page is saved here, so you can print it again later.
            </p>
            <Link to="/orders" className="inline-block text-sm font-medium text-red-600 hover:underline underline-offset-4">Go to Orders</Link>
          </CardContent>
        </Card>
      )}
      {!isLoading && invoices.length > 0 && visible.length === 0 && (
        <div className="text-center py-10 text-slate-500">No invoices match your search.</div>
      )}

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {visible.map((inv) => (
          <Card key={inv.id}>
            <CardContent className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">#{inv.invoice_number}</p>
                  <p className="text-xs text-slate-500">{fmtIssued(inv.issued_at)} · {inv.location}</p>
                </div>
                <p className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">{formatCurrencyRM(inv.total_rm)}</p>
              </div>
              <p className="text-sm text-slate-700 line-clamp-2">{itemSummary(inv)}</p>
              <div className="space-y-1 text-sm">
                <div className="flex justify-between gap-3"><span className="text-slate-500">Customer</span><span className="text-slate-900 whitespace-nowrap">{inv.customer_number || '—'}</span></div>
                {(inv.car_model || inv.car_plate) && (
                  <div className="flex justify-between gap-3"><span className="text-slate-500">Car</span><span className="text-slate-900 text-right">{[inv.car_model, inv.car_plate].filter(Boolean).join(' · ')}</span></div>
                )}
                <div className="flex justify-between gap-3"><span className="text-slate-500">Balance due</span><span className={inv.balance_rm > 0 ? 'text-red-600 font-medium' : 'text-slate-900'}>{formatCurrencyRM(inv.balance_rm)}</span></div>
                <div className="flex justify-between gap-3"><span className="text-slate-500">Issued by</span><span className="text-slate-900">{issuedBy(inv)}</span></div>
              </div>
              <div className="pt-1 border-t border-slate-100">{actions(inv)}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Desktop table */}
      {visible.length > 0 && (
        <Card className="hidden md:block">
          <div className="overflow-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-slate-500 uppercase bg-slate-50 border-b border-slate-200 whitespace-nowrap">
                <tr>
                  <th className="px-4 py-3 font-medium">Invoice</th>
                  <th className="px-4 py-3 font-medium">Issued</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Items</th>
                  <th className="px-4 py-3 font-medium text-right">Total</th>
                  <th className="px-4 py-3 font-medium text-right">Balance</th>
                  <th className="px-4 py-3 font-medium text-right sticky right-0 bg-slate-50 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((inv) => (
                  <tr key={inv.id} className="group border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">#{inv.invoice_number}<span className="ml-2 text-xs font-normal text-slate-500">{inv.location}</span></td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                      <div>{fmtIssued(inv.issued_at)}</div>
                      <div className="text-xs text-slate-500">by {issuedBy(inv)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-900 whitespace-nowrap">{inv.customer_number || '—'}</div>
                      {(inv.car_model || inv.car_plate) && <div className="text-xs text-slate-500">{[inv.car_model, inv.car_plate].filter(Boolean).join(' · ')}</div>}
                    </td>
                    <td className="px-4 py-3 text-slate-700 min-w-[10rem]"><span className="line-clamp-2">{itemSummary(inv)}</span></td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900 whitespace-nowrap">{formatCurrencyRM(inv.total_rm)}</td>
                    <td className={`px-4 py-3 text-right whitespace-nowrap ${inv.balance_rm > 0 ? 'text-red-600 font-medium' : 'text-slate-600'}`}>{formatCurrencyRM(inv.balance_rm)}</td>
                    <td className="px-4 py-3 sticky right-0 bg-white group-hover:bg-slate-50 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.06)]">{actions(inv)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
