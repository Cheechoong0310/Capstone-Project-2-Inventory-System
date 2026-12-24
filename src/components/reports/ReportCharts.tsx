import {
  ComposedChart, BarChart, Bar, Line, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { formatCurrencyRM } from '../../lib/utils';
import { MonthlyReportRow, TechnicianWorkloadRow } from '../../services/operations';

/** Calendar date of a timestamp in Malaysia time, as 'YYYY-MM-DD' (matches the SQL reports). */
export const klDate = (ts: string) => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });

export interface OrderForCharts {
  created_at: string;
  order_status: string;
  order_items?: { quantity: number; inventory?: { product_name?: string } | null }[] | null;
}

const COLORS = ['#dc2626', '#2563eb', '#16a34a', '#f59e0b', '#7c3aed', '#0891b2', '#64748b'];
const STATUS_COLORS: Record<string, string> = {
  Completed: '#16a34a', Cancelled: '#94a3b8', 'Pending Dispatch': '#f59e0b', 'Pending Delivery': '#fb923c',
  'Delivery In Progress': '#2563eb', 'Pending Installation': '#7c3aed',
};
const compactRM = (v: number) => (Math.abs(v) >= 1000 ? `RM ${(v / 1000).toFixed(0)}k` : `RM ${v}`);

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-medium uppercase text-slate-500">{label}</p>
        <p className={`mt-1 text-xl font-bold ${tone === 'good' ? 'text-green-600' : tone === 'bad' ? 'text-red-600' : 'text-slate-900'}`}>{value}</p>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function ChartCard({ title, description, children, empty }: { title: string; description?: string; children: React.ReactNode; empty?: string | false }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {empty ? <p className="h-64 flex items-center justify-center text-sm text-slate-500">{empty}</p> : <div className="h-64 w-full">{children}</div>}
      </CardContent>
    </Card>
  );
}

interface Props {
  rows: MonthlyReportRow[];
  orders: OrderForCharts[];
  workRows: TechnicianWorkloadRow[];
}

/** Analytics shown above the report tables. `orders` must already be limited to the selected period. */
export function ReportCharts({ rows, orders, workRows }: Props) {
  const t = rows.reduce((a, r) => ({
    orders: a.orders + r.orders, revenue: a.revenue + r.revenue, profit: a.profit + r.profit, outstanding: a.outstanding + r.outstanding,
    cancelled: a.cancelled + r.cancelled,
  }), { orders: 0, revenue: 0, profit: 0, outstanding: 0, cancelled: 0 });
  const marginPct = t.revenue > 0 ? (t.profit / t.revenue) * 100 : 0;

  const trend = rows.map((r) => ({
    month: r.month, Revenue: r.revenue, Cost: r.cost, Profit: r.profit,
    'Margin %': r.revenue > 0 ? Number(((r.profit / r.revenue) * 100).toFixed(1)) : 0,
  }));

  const active = orders.filter((o) => o.order_status !== 'Cancelled');
  const productUnits = new Map<string, { units: number; orders: number }>();
  for (const o of active) {
    for (const i of o.order_items ?? []) {
      const name = i.inventory?.product_name ?? 'Unknown';
      const p = productUnits.get(name) ?? { units: 0, orders: 0 };
      productUnits.set(name, { units: p.units + Number(i.quantity || 0), orders: p.orders + 1 });
    }
  }
  const topProducts = [...productUnits.entries()]
    .map(([name, v]) => ({ name: name.length > 28 ? `${name.slice(0, 27)}…` : name, fullName: name, Units: v.units, Orders: v.orders }))
    .sort((a, b) => b.Units - a.Units).slice(0, 8);

  const statusCounts = new Map<string, number>();
  for (const o of orders) statusCounts.set(o.order_status || 'Unknown', (statusCounts.get(o.order_status || 'Unknown') ?? 0) + 1);
  const statusData = [...statusCounts.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

  const workData = workRows.map((w) => ({ technician: w.technician, Completed: w.completed, Upcoming: w.upcoming, Cancelled: w.cancelled }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <Kpi label="Revenue" value={formatCurrencyRM(t.revenue)} hint={`${t.orders} orders`} />
        <Kpi label="Profit" value={formatCurrencyRM(t.profit)} tone="good" hint={`${marginPct.toFixed(1)}% margin`} />
        <Kpi label="Avg order value" value={formatCurrencyRM(t.orders > 0 ? t.revenue / t.orders : 0)} />
        <Kpi label="Outstanding" value={formatCurrencyRM(t.outstanding)} tone={t.outstanding > 0 ? 'bad' : undefined} hint="unpaid balances" />
        <Kpi label="Cancelled" value={String(t.cancelled)} hint={t.orders + t.cancelled > 0 ? `${((t.cancelled / (t.orders + t.cancelled)) * 100).toFixed(1)}% of orders` : undefined} />
      </div>

      <ChartCard title="Revenue, cost and profit" description="Monthly totals with profit margin (right axis)." empty={rows.length === 0 && 'No orders in this period.'}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={trend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="month" tick={{ fontSize: 12 }} />
            <YAxis yAxisId="rm" tick={{ fontSize: 12 }} tickFormatter={compactRM} width={64} />
            <YAxis yAxisId="pct" orientation="right" tick={{ fontSize: 12 }} unit="%" width={44} />
            <Tooltip formatter={(v, name) => (name === 'Margin %' ? `${v}%` : formatCurrencyRM(Number(v)))} />
            <Legend />
            <Bar yAxisId="rm" dataKey="Revenue" fill="#2563eb" radius={[4, 4, 0, 0]} />
            <Bar yAxisId="rm" dataKey="Cost" fill="#94a3b8" radius={[4, 4, 0, 0]} />
            <Bar yAxisId="rm" dataKey="Profit" fill="#16a34a" radius={[4, 4, 0, 0]} />
            <Line yAxisId="pct" type="monotone" dataKey="Margin %" stroke="#dc2626" strokeWidth={2} dot={{ r: 3 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </ChartCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Top products" description="Units sold in this period (cancelled orders excluded)." empty={topProducts.length === 0 && 'No items sold in this period.'}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={topProducts} layout="vertical" margin={{ left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
              <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11 }} />
              <Tooltip labelFormatter={(_, p) => p?.[0]?.payload?.fullName ?? ''} />
              <Bar dataKey="Units" fill="#dc2626" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Orders by status" description="Where this period's orders are now." empty={statusData.length === 0 && 'No orders in this period.'}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={statusData} dataKey="value" nameKey="name" innerRadius="50%" outerRadius="80%" paddingAngle={2}>
                {statusData.map((d, i) => <Cell key={d.name} fill={STATUS_COLORS[d.name] ?? COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip />
              <Legend layout="vertical" align="right" verticalAlign="middle" wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <div className="lg:col-span-2">
        <ChartCard title="Technician workload" description="Appointments per technician." empty={workData.length === 0 && 'No appointments in this period.'}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={workData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="technician" tick={{ fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="Completed" stackId="w" fill="#16a34a" />
              <Bar dataKey="Upcoming" stackId="w" fill="#2563eb" />
              <Bar dataKey="Cancelled" stackId="w" fill="#94a3b8" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        </div>
      </div>
    </div>
  );
}
