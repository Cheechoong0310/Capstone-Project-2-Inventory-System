import { Fragment, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { format, subMonths, startOfMonth, endOfMonth, startOfYear } from 'date-fns';
import { operationsApi, MonthlyReportRow, StockMovementReportRow, TechnicianWorkloadRow, stockChangeLabel, StockChangeType } from '../services/operations';
import { formatCurrencyRM } from '../lib/utils';
import { toCsv, downloadCsv } from '../lib/csv';
import { DatePicker } from '../components/ui/date-picker';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Select } from '../components/ui/select';
import { ToastContainer } from '../components/ui/toast';
import { useToast } from '../hooks/useToast';
import { ReportCharts, OrderForCharts, klDate } from '../components/reports/ReportCharts';

type Preset = 'this_month' | 'last_3_months' | 'this_year' | 'custom';
const iso = (d: Date) => format(d, 'yyyy-MM-dd');

function presetRange(p: Exclude<Preset, 'custom'>): { from: string; to: string } {
  const now = new Date();
  if (p === 'this_month') return { from: iso(startOfMonth(now)), to: iso(endOfMonth(now)) };
  if (p === 'last_3_months') return { from: iso(startOfMonth(subMonths(now, 2))), to: iso(endOfMonth(now)) };
  return { from: iso(startOfYear(now)), to: iso(endOfMonth(now)) };
}

const margin = (profit: number, revenue: number) => (revenue > 0 ? `${((profit / revenue) * 100).toFixed(1)}%` : '—');

export function Reports() {
  const [preset, setPreset] = useState<Preset>('this_year');
  const [range, setRange] = useState(presetRange('this_year'));
  const [rows, setRows] = useState<MonthlyReportRow[]>([]);
  const [moveRows, setMoveRows] = useState<StockMovementReportRow[]>([]);
  const [workRows, setWorkRows] = useState<TechnicianWorkloadRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [allOrders, setAllOrders] = useState<OrderForCharts[]>([]);
  const [exporting, setExporting] = useState<string | null>(null);
  const { toasts, removeToast, error } = useToast();

  const rangeValid = !!range.from && !!range.to && range.from <= range.to;

  // Orders for the charts are loaded once and filtered to the period in the browser.
  useEffect(() => {
    operationsApi.exports.orders()
      .then((o) => setAllOrders(o as unknown as OrderForCharts[]))
      .catch((err) => { console.error('Error loading chart data:', err); error(err instanceof Error ? err.message : 'Failed to load chart data.'); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const periodOrders = useMemo(() => (rangeValid ? allOrders.filter((o) => { const d = klDate(o.created_at); return d >= range.from && d <= range.to; }) : []),
    [allOrders, range.from, range.to, rangeValid]);

  useEffect(() => {
    if (!rangeValid) { setRows([]); setMoveRows([]); setWorkRows([]); setIsLoading(false); return; }
    let cancelled = false;
    setIsLoading(true);
    Promise.all([
      operationsApi.reports.monthly(range.from, range.to),
      operationsApi.reports.stockMovementSummary(range.from, range.to),
      operationsApi.reports.technicianWorkload(range.from, range.to),
    ])
      .then(([r, m, w]) => { if (!cancelled) { setRows(r); setMoveRows(m); setWorkRows(w); } })
      .catch((err) => { console.error('Error loading report:', err); if (!cancelled) error(err instanceof Error ? err.message : 'Failed to load report.'); })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, rangeValid]);

  const totals = useMemo(() => rows.reduce((t, r) => ({
    orders: t.orders + r.orders, revenue: t.revenue + r.revenue, cost: t.cost + r.cost, profit: t.profit + r.profit,
    deposits: t.deposits + r.deposits, outstanding: t.outstanding + r.outstanding, cancelled: t.cancelled + r.cancelled,
  }), { orders: 0, revenue: 0, cost: 0, profit: 0, deposits: 0, outstanding: 0, cancelled: 0 }), [rows]);

  const moveTotals = useMemo(() => moveRows.reduce((t, r) => ({
    movements: t.movements + r.movements, in: t.in + r.units_in, out: t.out + r.units_out,
  }), { movements: 0, in: 0, out: 0 }), [moveRows]);
  const workTotals = useMemo(() => workRows.reduce((t, r) => ({
    appointments: t.appointments + r.appointments, completed: t.completed + r.completed, cancelled: t.cancelled + r.cancelled,
    upcoming: t.upcoming + r.upcoming, hours: t.hours + r.booked_hours,
  }), { appointments: 0, completed: 0, cancelled: 0, upcoming: 0, hours: 0 }), [workRows]);
  const typeLabel = (t: string) => stockChangeLabel[t as StockChangeType] ?? t;

  const choosePreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') setRange(presetRange(p));
  };

  const runExport = async (key: string, filename: string, build: () => Promise<string>) => {
    setExporting(key);
    try {
      downloadCsv(filename, await build());
    } catch (err) {
      console.error('Export failed:', err);
      error(err instanceof Error ? err.message : 'Export failed.');
    }
    setExporting(null);
  };

  const exportMonthly = () => runExport('monthly', `monthly-report_${range.from}_${range.to}.csv`, async () =>
    toCsv(['Month', 'Orders', 'Revenue (RM)', 'Cost (RM)', 'Profit (RM)', 'Margin %', 'Deposits (RM)', 'Outstanding (RM)', 'Cancelled'],
      rows.map((r) => [r.month, r.orders, r.revenue, r.cost, r.profit, r.revenue > 0 ? Number(((r.profit / r.revenue) * 100).toFixed(1)) : '', r.deposits, r.outstanding, r.cancelled])));

  const exportMovementSummary = () => runExport('movesum', `stock-movement-summary_${range.from}_${range.to}.csv`, async () =>
    toCsv(['Product', 'Change type', 'Movements', 'Units in', 'Units out'],
      moveRows.map((r) => [r.product_name, typeLabel(r.change_type), r.movements, r.units_in, r.units_out])));

  const exportWorkload = () => runExport('workload', `technician-workload_${range.from}_${range.to}.csv`, async () =>
    toCsv(['Technician', 'Appointments', 'Completed', 'Cancelled', 'Upcoming', 'Booked hours'],
      workRows.map((r) => [r.technician, r.appointments, r.completed, r.cancelled, r.upcoming, r.booked_hours])));

  const moveGroups = useMemo(() => {
    const m = new Map<string, StockMovementReportRow[]>();
    for (const r of moveRows) m.set(r.product_name, [...(m.get(r.product_name) ?? []), r]);
    return [...m.entries()];
  }, [moveRows]);

  const th = 'px-4 py-3 font-medium text-right';
  const td = 'px-4 py-3 text-right';

  return (
    <div className="space-y-6">
      <ToastContainer toasts={toasts} onClose={removeToast} />
      {isLoading && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      )}

      {/* Date range */}
      <div className="flex flex-col md:flex-row md:items-end gap-3">
        <div className="md:w-56">
          <label className="text-sm font-medium text-slate-700 block mb-1">Period</label>
          <Select
            value={preset}
            onValueChange={(v) => choosePreset(v as Preset)}
            options={[
              { value: 'this_month', label: 'This month' },
              { value: 'last_3_months', label: 'Last 3 months' },
              { value: 'this_year', label: 'This year' },
              { value: 'custom', label: 'Custom' },
            ]}
          />
        </div>
        <div>
          <label className="text-sm font-medium text-slate-700 block mb-1">From</label>
          <DatePicker format="YYYY-MM-DD" value={range.from} onChange={(d) => { setPreset('custom'); setRange({ ...range, from: d }); }} />
        </div>
        <div>
          <label className="text-sm font-medium text-slate-700 block mb-1">To</label>
          <DatePicker format="YYYY-MM-DD" value={range.to} onChange={(d) => { setPreset('custom'); setRange({ ...range, to: d }); }} />
        </div>
        {!rangeValid && <p className="text-sm text-red-600">Choose a valid date range.</p>}
      </div>

      <ReportCharts rows={rows} orders={periodOrders} workRows={workRows} />

      {/* Monthly table */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Monthly report</CardTitle>
            <Button variant="outline" size="sm" onClick={exportMonthly} disabled={rows.length === 0 || exporting !== null}><Download className="h-4 w-4 mr-2" />CSV</Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-500 uppercase bg-slate-50 border-y border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-medium text-left">Month</th>
                  <th className={th}>Orders</th><th className={th}>Revenue</th><th className={th}>Cost</th>
                  <th className={th}>Profit</th><th className={th}>Margin</th><th className={th}>Deposits</th>
                  <th className={th}>Outstanding</th><th className={th}>Cancelled</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.month} className="border-b border-slate-100">
                    <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">{r.month}</td>
                    <td className={td}>{r.orders}</td>
                    <td className={td}>{formatCurrencyRM(r.revenue)}</td>
                    <td className={td}>{formatCurrencyRM(r.cost)}</td>
                    <td className={`${td} text-green-600 font-medium`}>{formatCurrencyRM(r.profit)}</td>
                    <td className={td}>{margin(r.profit, r.revenue)}</td>
                    <td className={td}>{formatCurrencyRM(r.deposits)}</td>
                    <td className={`${td} ${r.outstanding > 0 ? 'text-red-600' : ''}`}>{formatCurrencyRM(r.outstanding)}</td>
                    <td className={td}>{r.cancelled}</td>
                  </tr>
                ))}
                {rows.length === 0 && !isLoading && (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-500">No orders in this period.</td></tr>
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 font-bold border-t border-slate-200">
                    <td className="px-4 py-3 text-left">Total</td>
                    <td className={td}>{totals.orders}</td>
                    <td className={td}>{formatCurrencyRM(totals.revenue)}</td>
                    <td className={td}>{formatCurrencyRM(totals.cost)}</td>
                    <td className={`${td} text-green-600`}>{formatCurrencyRM(totals.profit)}</td>
                    <td className={td}>{margin(totals.profit, totals.revenue)}</td>
                    <td className={td}>{formatCurrencyRM(totals.deposits)}</td>
                    <td className={`${td} ${totals.outstanding > 0 ? 'text-red-600' : ''}`}>{formatCurrencyRM(totals.outstanding)}</td>
                    <td className={td}>{totals.cancelled}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Stock movements */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Stock movements</CardTitle>
            <Button variant="outline" size="sm" onClick={exportMovementSummary} disabled={moveRows.length === 0 || exporting !== null}><Download className="h-4 w-4 mr-2" />CSV</Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-500 uppercase bg-slate-50 border-y border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-medium text-left">Product / type</th>
                  <th className={th}>Movements</th><th className={th}>Units in</th><th className={th}>Units out</th>
                </tr>
              </thead>
              <tbody>
                {moveGroups.map(([product, items]) => (
                  <Fragment key={product}>
                    <tr className="bg-slate-50/60 border-b border-slate-100">
                      <td className="px-4 py-2 font-medium text-slate-900">{product}</td>
                      <td className={`${td} font-medium`}>{items.reduce((n, i) => n + i.movements, 0)}</td>
                      <td className={`${td} font-medium`}>{items.reduce((n, i) => n + i.units_in, 0)}</td>
                      <td className={`${td} font-medium`}>{items.reduce((n, i) => n + i.units_out, 0)}</td>
                    </tr>
                    {items.map((r) => (
                      <tr key={`${product}|${r.change_type}`} className="border-b border-slate-100">
                        <td className="px-4 py-2 pl-8 text-slate-600">{typeLabel(r.change_type)}</td>
                        <td className={td}>{r.movements}</td><td className={td}>{r.units_in}</td><td className={td}>{r.units_out}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
                {moveRows.length === 0 && !isLoading && (
                  <tr><td colSpan={4} className="px-4 py-10 text-center text-slate-500">No stock movements in this period.</td></tr>
                )}
              </tbody>
              {moveRows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 font-bold border-t border-slate-200">
                    <td className="px-4 py-3 text-left">Total</td>
                    <td className={td}>{moveTotals.movements}</td><td className={td}>{moveTotals.in}</td><td className={td}>{moveTotals.out}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Technician workload */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Technician workload</CardTitle>
            <Button variant="outline" size="sm" onClick={exportWorkload} disabled={workRows.length === 0 || exporting !== null}><Download className="h-4 w-4 mr-2" />CSV</Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-500 uppercase bg-slate-50 border-y border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-medium text-left">Technician</th>
                  <th className={th}>Appointments</th><th className={th}>Completed</th><th className={th}>Cancelled</th>
                  <th className={th}>Upcoming</th><th className={th}>Booked hours</th>
                </tr>
              </thead>
              <tbody>
                {workRows.map((r) => (
                  <tr key={r.technician} className="border-b border-slate-100">
                    <td className="px-4 py-3 font-medium text-slate-900">{r.technician}</td>
                    <td className={td}>{r.appointments}</td><td className={td}>{r.completed}</td><td className={td}>{r.cancelled}</td>
                    <td className={td}>{r.upcoming}</td><td className={td}>{r.booked_hours}</td>
                  </tr>
                ))}
                {workRows.length === 0 && !isLoading && (
                  <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No appointments in this period.</td></tr>
                )}
              </tbody>
              {workRows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-50 font-bold border-t border-slate-200">
                    <td className="px-4 py-3 text-left">Total</td>
                    <td className={td}>{workTotals.appointments}</td><td className={td}>{workTotals.completed}</td><td className={td}>{workTotals.cancelled}</td>
                    <td className={td}>{workTotals.upcoming}</td><td className={td}>{Math.round(workTotals.hours * 100) / 100}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CardContent>
      </Card>

    </div>
  );
}
