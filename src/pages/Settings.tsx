import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { User, LogOut, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { operationsApi } from '../services/operations';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

const errMessage = (e: unknown) => (e as { message?: string })?.message || 'Something went wrong. Please try again.';

function OperationsSection() {
  const [form, setForm] = useState({ overdue_days: '14', low_stock_threshold: '0', business_name: '', business_address: '', business_phone: '' });
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    operationsApi.settings.get()
      .then(st => setForm({
        overdue_days: String(st.overdue_days), low_stock_threshold: String(st.low_stock_threshold),
        business_name: st.business_name || '', business_address: st.business_address || '', business_phone: st.business_phone || '',
      }))
      .catch(err => setMessage({ type: 'error', text: errMessage(err) }));
  }, []);

  const whole = (v: string) => /^\d+$/.test(v.trim());

  const handleSave = async () => {
    setMessage(null);
    if (!whole(form.overdue_days) || !whole(form.low_stock_threshold)) {
      setMessage({ type: 'error', text: 'Overdue days and low-stock threshold must be whole numbers of 0 or more.' });
      return;
    }
    try {
      await operationsApi.settings.save({
        overdue_days: Number(form.overdue_days), low_stock_threshold: Number(form.low_stock_threshold),
        business_name: form.business_name.trim(), business_address: form.business_address.trim(), business_phone: form.business_phone.trim(),
      });
      setMessage({ type: 'success', text: 'Operations settings saved.' });
    } catch (err) {
      setMessage({ type: 'error', text: errMessage(err) });
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-5 w-5 text-slate-500" />
          <CardTitle>Operations</CardTitle>
        </div>
        <CardDescription>Overdue and low-stock rules, and the business details used on invoices.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {message && (
          <div className={`text-sm rounded-md px-3 py-2 ${message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-green-50 text-green-700 border border-green-200'}`}>
            {message.text}
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">Overdue after (days)</label>
            <Input type="number" min={0} step={1} value={form.overdue_days} onChange={e => setForm({ ...form, overdue_days: e.target.value })} />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">Low-stock threshold</label>
            <Input type="number" min={0} step={1} value={form.low_stock_threshold} onChange={e => setForm({ ...form, low_stock_threshold: e.target.value })} />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">Business name</label>
            <Input value={form.business_name} onChange={e => setForm({ ...form, business_name: e.target.value })} />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">Business phone</label>
            <Input value={form.business_phone} onChange={e => setForm({ ...form, business_phone: e.target.value })} />
          </div>
          <div className="space-y-2 md:col-span-2">
            <label className="text-sm font-medium text-slate-700">Business address</label>
            <Input value={form.business_address} onChange={e => setForm({ ...form, business_address: e.target.value })} />
          </div>
        </div>
        <Button onClick={handleSave}>Save Operations Settings</Button>
      </CardContent>
    </Card>
  );
}


const ROLE_LABELS = { owner: 'Owner', admin: 'Administrator', sales: 'Sales staff' } as const;

export function Settings() {
  const { user, profile, role, isManager, signOut } = useAuth();
  const navigate = useNavigate();
  const displayName = profile?.full_name?.trim() || user?.email?.split('@')[0] || 'User';

  const handleLogout = async () => {
    if (confirm('Are you sure you want to log out?')) {
      await signOut();
      navigate('/login');
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <User className="h-5 w-5 text-slate-500" />
            <CardTitle>Account</CardTitle>
          </div>
          <CardDescription>You are signed in as this user.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4 p-4 bg-slate-50 rounded-lg">
            <div className="h-12 w-12 shrink-0 rounded-full bg-red-600 flex items-center justify-center text-white font-medium">
              {displayName.substring(0, 2).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-slate-900 truncate">{displayName}</p>
              <p className="text-xs text-slate-500 truncate">{user?.email}{role && ` · ${ROLE_LABELS[role]}`}</p>
            </div>
          </div>
          <Button
            onClick={handleLogout}
            variant="outline"
            className="w-full md:w-auto border-red-200 text-red-600 hover:bg-red-50"
          >
            <LogOut className="h-4 w-4 mr-2" />
            Sign Out
          </Button>
        </CardContent>
      </Card>

      {isManager && <OperationsSection />}
    </div>
  );
}
