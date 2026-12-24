import { Fragment, useEffect, useMemo, useState } from 'react';
import { Search, ChevronDown, ChevronRight } from 'lucide-react';
import { format, parseISO, subDays } from 'date-fns';
import { operationsApi, ActivityEntry, activityTableLabel, isMissingTableError, plateKey } from '../services/operations';
import { Input } from '../components/ui/input';
import { DatePicker } from '../components/ui/date-picker';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { Select } from '../components/ui/select';
import { ToastContainer } from '../components/ui/toast';
import { useToast } from '../hooks/useToast';

const iso = (d: Date) => format(d, 'yyyy-MM-dd');
const fmtTime = (ts: string) => {
  try { return format(parseISO(ts), 'dd/MM/yyyy, HH:mm:ss'); } catch { return '—'; }
};

const ACTION_LABEL = { insert: 'Created', update: 'Changed', delete: 'Deleted' } as const;
const ACTION_BADGE = { insert: 'success', update: 'secondary', delete: 'destructive' } as const;

const fieldLabel = (key: string) => key.replace(/_/g, ' ');
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** One-line summary of what changed, e.g. "quantity 2 → 1, remarks — → checked". */
const summary = (e: ActivityEntry) => {
  if (e.action !== 'update') return '';
  return Object.entries(e.changes)
    .map(([k, v]) => {
      const c = v as { from?: unknown; to?: unknown };
      return `${fieldLabel(k)}: ${show(c.from)} → ${show(c.to)}`;
    })
    .join(', ');
};

export function Activity() {
  const [range, setRange] = useState({ from: iso(subDays(new Date(), 6)), to: iso(new Date()) });
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [search, setSearch] = useState('');
  const [person, setPerson] = useState('all');
  const [kind, setKind] = useState('all');
  const [showAutomatic, setShowAutomatic] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notSetUp, setNotSetUp] = useState(false);
  const { toasts, removeToast, error } = useToast();

  const rangeValid = !!range.from && !!range.to && range.from <= range.to;

  useEffect(() => {
    if (!rangeValid) { setEntries([]); setIsLoading(false); return; }
    let cancelled = false;
    setIsLoading(true);
    operationsApi.activity.list(range.from, range.to)
      .then((rows) => { if (!cancelled) setEntries(rows); })
      .catch((err) => {
        console.error('Error loading activity:', err);
        if (cancelled) return;
        if (isMissingTableError(err)) setNotSetUp(true);
        else error('Failed to load activity.');
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, rangeValid]);

  const people = useMemo(() => [...new Set(entries.map((e) => e.actor_name || 'Unknown'))].sort(), [entries]);
  const kinds = useMemo(() => [...new Set(entries.map((e) => e.table_name))].sort(), [entries]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qPlate = plateKey(q);
    return entries.filter((e) => {
      if (!showAutomatic && e.automatic) return false;
      if (person !== 'all' && (e.actor_name || 'Unknown') !== person) return false;
      if (kind !== 'all' && e.table_name !== kind) return false;
      if (!q) return true;
      const text = `${e.actor_name} ${e.record_label} ${e.record_id} ${activityTableLabel[e.table_name] ?? e.table_name}`.toLowerCase();
      return text.includes(q) || (qPlate.length >= 2 && plateKey(e.record_label).includes(qPlate));
    });
  }, [entries, search, person, kind, showAutomatic]);

  if (notSetUp) {
    return (
      <Card className="max-w-xl">
        <CardContent className="p-6 space-y-2">
          <p className="font-semibold text-slate-900">Activity is not switched on yet</p>
          <p className="text-sm text-slate-600">
            The database update that records activity has not been applied. Ask the owner to run
            <span className="font-mono text-slate-800"> 20261101100000_activity_log.sql </span>
            in the Supabase SQL editor. Changes made after that will appear here.
          </p>
        </CardContent>
      </Card>
    );
  }

  const details = (e: ActivityEntry) => (
    <div className="text-xs text-slate-600 space-y-1">
      {Object.entries(e.changes).map(([k, v]) => {
        const c = v as { from?: unknown; to?: unknown };
        return (
          <div key={k} className="flex flex-wrap gap-x-2">
            <span className="font-medium text-slate-700 capitalize">{fieldLabel(k)}</span>
            {e.action === 'update'
              ? <span className="break-all">{show(c.from)} → {show(c.to)}</span>
              : <span className="break-all">{show(v)}</span>}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-4">
      <ToastContainer toasts={toasts} onClose={removeToast} />
      {isLoading && (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-end gap-3">
        <div className="relative flex-1 lg:max-w-md">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
          <Input
            placeholder="Search by staff name, product, customer, car plate..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search activity"
          />
        </div>
        <div className="grid grid-cols-2 sm:flex sm:items-end gap-3">
          <div>
            <label className="text-sm font-medium text-slate-700 block mb-1">From</label>
            <DatePicker format="YYYY-MM-DD" value={range.from} onChange={(d) => setRange({ ...range, from: d })} />
          </div>
          <div>
            <label className="text-sm font-medium text-slate-700 block mb-1">To</label>
            <DatePicker format="YYYY-MM-DD" value={range.to} onChange={(d) => setRange({ ...range, to: d })} />
          </div>
          <div className="sm:w-44">
            <label className="text-sm font-medium text-slate-700 block mb-1">Staff</label>
            <Select value={person} onValueChange={setPerson}
              options={[{ value: 'all', label: 'Everyone' }, ...people.map((p) => ({ value: p, label: p }))]} />
          </div>
          <div className="sm:w-44">
            <label className="text-sm font-medium text-slate-700 block mb-1">Type</label>
            <Select value={kind} onValueChange={setKind}
              options={[{ value: 'all', label: 'All types' }, ...kinds.map((k) => ({ value: k, label: activityTableLabel[k] ?? k }))]} />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <label className="inline-flex items-center gap-2 text-slate-600">
          <input type="checkbox" checked={showAutomatic} onChange={(e) => setShowAutomatic(e.target.checked)} className="h-4 w-4 accent-red-600" />
          Show automatic changes (stock updated by orders)
        </label>
        {!rangeValid
          ? <span className="text-red-600">Choose a valid date range.</span>
          : <span className="text-slate-500">{visible.length} {visible.length === 1 ? 'change' : 'changes'}</span>}
      </div>

      {!isLoading && visible.length === 0 && rangeValid && (
        <div className="text-center py-10 text-slate-500">No activity matches these filters.</div>
      )}

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {visible.map((e) => (
          <Card key={e.id}>
            <CardContent className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{e.actor_name || 'Unknown'}</p>
                  <p className="text-xs text-slate-500">{fmtTime(e.occurred_at)}</p>
                </div>
                <Badge variant={ACTION_BADGE[e.action]}>{ACTION_LABEL[e.action]}</Badge>
              </div>
              <p className="text-sm text-slate-700">
                <span className="text-slate-500">{activityTableLabel[e.table_name] ?? e.table_name}</span>{' '}
                {e.record_label || `#${e.record_id}`}
                {e.automatic && <span className="ml-2 text-xs text-slate-400">(automatic)</span>}
              </p>
              {details(e)}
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
                  <th className="px-4 py-3 font-medium w-8"><span className="sr-only">Expand</span></th>
                  <th className="px-4 py-3 font-medium">Time</th>
                  <th className="px-4 py-3 font-medium">Staff</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Record</th>
                  <th className="px-4 py-3 font-medium">Changes</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((e) => (
                  <Fragment key={e.id}>
                    <tr className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => setOpenId(openId === e.id ? null : e.id)}>
                      <td className="px-4 py-3 text-slate-400">
                        <button type="button" aria-label={openId === e.id ? 'Hide details' : 'Show details'} aria-expanded={openId === e.id}>
                          {openId === e.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{fmtTime(e.occurred_at)}</td>
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">{e.actor_name || 'Unknown'}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Badge variant={ACTION_BADGE[e.action]}>{ACTION_LABEL[e.action]}</Badge>
                        {e.automatic && <span className="ml-2 text-xs text-slate-400">automatic</span>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-xs text-slate-500">{activityTableLabel[e.table_name] ?? e.table_name}</div>
                        <div className="text-slate-900">{e.record_label || `#${e.record_id}`}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 min-w-[16rem]">
                        <span className="line-clamp-2">{summary(e) || (e.action === 'insert' ? 'New record' : 'Record removed')}</span>
                      </td>
                    </tr>
                    {openId === e.id && (
                      <tr className="border-b border-slate-100 bg-slate-50/60">
                        <td />
                        <td colSpan={5} className="px-4 py-3">{details(e)}</td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
