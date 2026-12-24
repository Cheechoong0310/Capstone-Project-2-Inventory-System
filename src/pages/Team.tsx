import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select } from '../components/ui/select';
import { Badge } from '../components/ui/badge';
import { Users, Wrench } from 'lucide-react';
import { useAuth, StaffProfile, StaffRole } from '../contexts/AuthContext';
import { api } from '../services/api';
import { operationsApi, Technician } from '../services/operations';
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const ROLE_LABELS: Record<StaffRole, string> = { owner: 'Owner', admin: 'Administrator', sales: 'Sales staff' };
const errMessage = (e: unknown) => (e as { message?: string })?.message || 'Something went wrong. Please try again.';

const NOT_DEPLOYED = 'Staff invitations need the staff-admin function deployed — see supabase/functions/README.md';

/** Calls the staff-admin edge function; maps "function not deployed" to a clear message. */
async function callStaffAdmin(body: Record<string, unknown>): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured');
  const { error } = await supabase.functions.invoke('staff-admin', { body });
  if (!error) return;
  const e = error as { name?: string; context?: Response };
  if (e.name === 'FunctionsFetchError' || (e.name === 'FunctionsHttpError' && e.context?.status === 404 && !(await e.context.clone().json().then((j: { error?: string }) => j?.error, () => undefined)))) {
    throw new Error(NOT_DEPLOYED);
  }
  if (e.name === 'FunctionsHttpError' && e.context) {
    const detail = await e.context.clone().json().then((j: { error?: string }) => j?.error, () => undefined);
    if (detail) throw new Error(detail);
  }
  throw new Error(errMessage(error));
}

function StaffSection() {
  const { user, role, refreshProfile } = useAuth();
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const [inviteForm, setInviteForm] = useState({ email: '', full_name: '', role: 'sales' as StaffRole });

  const roleOptions = (['owner', 'admin', 'sales'] as StaffRole[])
    .filter(r => r !== 'owner' || role === 'owner')
    .map(r => ({ value: r, label: ROLE_LABELS[r] }));

  const load = async () => {
    try {
      setStaff(await api.staff.getAll());
    } catch (err) {
      setMessage({ type: 'error', text: errMessage(err) });
    }
    setIsLoading(false);
  };

  useEffect(() => { load(); }, []);

  const run = async (action: () => Promise<unknown>, okText: string) => {
    setMessage(null);
    try {
      await action();
      setMessage({ type: 'success', text: okText });
      await load();
      await refreshProfile();
    } catch (err) {
      setMessage({ type: 'error', text: errMessage(err) });
    }
  };

  const handleRoleChange = (p: StaffProfile, newRole: string) =>
    run(() => api.staff.update(p.id, { role: newRole as StaffRole }), `Role updated for ${p.full_name || p.email}.`);

  const handleToggleActive = (p: StaffProfile) => {
    const verb = p.is_active ? 'deactivate' : 'reactivate';
    if (!confirm(`Are you sure you want to ${verb} ${p.full_name || p.email}?`)) return;
    run(() => api.staff.update(p.id, { is_active: !p.is_active }), `${p.full_name || p.email} ${p.is_active ? 'deactivated' : 'reactivated'}.`);
  };

  const handleSaveName = (p: StaffProfile) =>
    run(async () => {
      await api.staff.update(p.id, { full_name: editName.trim() });
      setEditingId(null);
    }, 'Name updated.');

  const handleInvite = async () => {
    if (!inviteForm.email.trim()) {
      setMessage({ type: 'error', text: 'Email is required.' });
      return;
    }
    await run(async () => {
      await callStaffAdmin({ action: 'invite', email: inviteForm.email.trim(), full_name: inviteForm.full_name.trim(), role: inviteForm.role });
      setInviteForm({ email: '', full_name: '', role: 'sales' });
    }, 'Invitation sent.');
  };

  const handleReset = (p: StaffProfile) =>
    run(() => callStaffAdmin({ action: 'reset_password', email: p.email }), `Password reset email sent to ${p.email}.`);

  // Only owners may change an owner account
  const canEditRow = (p: StaffProfile) => p.role !== 'owner' || role === 'owner';

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-slate-500" />
          <CardTitle>Staff</CardTitle>
        </div>
        <CardDescription>Manage who can sign in and what they can see.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {message && (
          <div className={`text-sm rounded-md px-3 py-2 ${message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-green-50 text-green-700 border border-green-200'}`}>
            {message.text}
          </div>
        )}

        {/* Phones: one card per person instead of a sideways-scrolling table */}
        <ul className="md:hidden divide-y divide-slate-100 border-y border-slate-100">
          {isLoading && <li className="py-4 text-sm text-slate-500">Loading...</li>}
          {staff.map(p => {
            const isSelf = p.id === user?.id;
            const editable = canEditRow(p);
            return (
              <li key={p.id} className="py-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {editingId === p.id ? (
                      <Input value={editName} onChange={e => setEditName(e.target.value)} aria-label="Full name" />
                    ) : (
                      <p className="font-medium text-slate-900 truncate">
                        {p.full_name || '-'}{isSelf && <span className="text-xs text-slate-400"> (you)</span>}
                      </p>
                    )}
                    <p className="text-sm text-slate-600 truncate">{p.email}</p>
                  </div>
                  <Badge variant={p.is_active ? 'success' : 'destructive'} className="shrink-0">{p.is_active ? 'Active' : 'Inactive'}</Badge>
                </div>
                {editable ? (
                  <Select
                    value={p.role}
                    onValueChange={(v) => handleRoleChange(p, v)}
                    options={roleOptions.some(o => o.value === p.role) ? roleOptions : [{ value: p.role, label: ROLE_LABELS[p.role] }, ...roleOptions]}
                  />
                ) : (
                  <p className="text-sm text-slate-700">{ROLE_LABELS[p.role]}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {editingId === p.id ? (
                    <>
                      <Button size="sm" onClick={() => handleSaveName(p)}>Save</Button>
                      <Button size="sm" variant="outline" onClick={() => setEditingId(null)}>Cancel</Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" disabled={!editable} onClick={() => { setEditingId(p.id); setEditName(p.full_name || ''); }}>
                      Edit name
                    </Button>
                  )}
                  <Button size="sm" variant="outline" disabled={isSelf || !editable} onClick={() => handleToggleActive(p)}>
                    {p.is_active ? 'Deactivate' : 'Reactivate'}
                  </Button>
                  <Button size="sm" variant="outline" disabled={!editable} onClick={() => handleReset(p)}>
                    Send password reset
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 uppercase bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2 w-44">Role</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr><td colSpan={5} className="px-3 py-4 text-slate-500">Loading...</td></tr>
              )}
              {staff.map(p => {
                const isSelf = p.id === user?.id;
                const editable = canEditRow(p);
                return (
                  <tr key={p.id} className="border-b border-slate-100">
                    <td className="px-3 py-2">
                      {editingId === p.id ? (
                        <div className="flex items-center gap-2">
                          <Input value={editName} onChange={e => setEditName(e.target.value)} className="h-8" />
                          <Button size="sm" onClick={() => handleSaveName(p)}>Save</Button>
                          <Button size="sm" variant="outline" onClick={() => setEditingId(null)}>Cancel</Button>
                        </div>
                      ) : (
                        <span className="font-medium text-slate-900">
                          {p.full_name || '-'}{isSelf && <span className="text-xs text-slate-400"> (you)</span>}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{p.email}</td>
                    <td className="px-3 py-2">
                      {editable ? (
                        <Select
                          value={p.role}
                          onValueChange={(v) => handleRoleChange(p, v)}
                          options={roleOptions.some(o => o.value === p.role) ? roleOptions : [{ value: p.role, label: ROLE_LABELS[p.role] }, ...roleOptions]}
                        />
                      ) : (
                        <span className="text-slate-700">{ROLE_LABELS[p.role]}</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant={p.is_active ? 'success' : 'destructive'}>{p.is_active ? 'Active' : 'Inactive'}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!editable}
                        onClick={() => { setEditingId(p.id); setEditName(p.full_name || ''); }}
                      >
                        Edit name
                      </Button>{' '}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isSelf || !editable}
                        title={isSelf ? 'You cannot deactivate yourself' : undefined}
                        onClick={() => handleToggleActive(p)}
                      >
                        {p.is_active ? 'Deactivate' : 'Reactivate'}
                      </Button>{' '}
                      <Button size="sm" variant="outline" disabled={!editable} onClick={() => handleReset(p)}>
                        Send password reset
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="space-y-3 border-t border-slate-200 pt-4">
          <div className="text-sm font-medium text-slate-900">Invite staff</div>
          <p className="text-xs text-slate-500">
            Sends an email invitation so they can set their own password.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Email</label>
              <Input type="email" value={inviteForm.email} onChange={e => setInviteForm({ ...inviteForm, email: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Full Name</label>
              <Input value={inviteForm.full_name} onChange={e => setInviteForm({ ...inviteForm, full_name: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Role</label>
              <Select value={inviteForm.role} onValueChange={(v) => setInviteForm({ ...inviteForm, role: v as StaffRole })} options={roleOptions} />
            </div>
          </div>
          <Button onClick={handleInvite}>Send invitation</Button>
        </div>

      </CardContent>
    </Card>
  );
}

function TechniciansSection() {
  const [techs, setTechs] = useState<Technician[]>([]);
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ name: '', phone: '' });
  const [addForm, setAddForm] = useState({ name: '', phone: '' });

  const load = async () => {
    try { setTechs(await operationsApi.technicians.list(true)); }
    catch (err) { setMessage({ type: 'error', text: errMessage(err) }); }
  };
  useEffect(() => { load(); }, []);

  const run = async (action: () => Promise<unknown>, okText: string) => {
    setMessage(null);
    try { await action(); setMessage({ type: 'success', text: okText }); await load(); }
    catch (err) { setMessage({ type: 'error', text: errMessage(err) }); }
  };

  const handleAdd = () => {
    if (!addForm.name.trim()) { setMessage({ type: 'error', text: 'Technician name is required.' }); return; }
    run(async () => {
      await operationsApi.technicians.save({ name: addForm.name, phone: addForm.phone, is_active: true });
      setAddForm({ name: '', phone: '' });
    }, 'Technician added.');
  };

  const handleSaveEdit = (t: Technician) => {
    if (!form.name.trim()) { setMessage({ type: 'error', text: 'Technician name is required.' }); return; }
    run(async () => {
      await operationsApi.technicians.save({ id: t.id, name: form.name, phone: form.phone, is_active: t.is_active });
      setEditingId(null);
    }, 'Technician updated.');
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Wrench className="h-5 w-5 text-slate-500" />
          <CardTitle>Technicians</CardTitle>
        </div>
        <CardDescription>Installers that can be assigned to appointments.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {message && (
          <div className={`text-sm rounded-md px-3 py-2 ${message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-green-50 text-green-700 border border-green-200'}`}>
            {message.text}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Phone</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {techs.length === 0 && (
                <tr><td colSpan={4} className="px-3 py-4 text-slate-500">No technicians yet.</td></tr>
              )}
              {techs.map(t => (
                <tr key={t.id} className="border-b border-slate-100">
                  {editingId === t.id ? (
                    <>
                      <td className="px-3 py-2"><Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></td>
                      <td className="px-3 py-2"><Input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></td>
                      <td className="px-3 py-2"><Badge variant={t.is_active ? 'success' : 'destructive'}>{t.is_active ? 'Active' : 'Inactive'}</Badge></td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <Button size="sm" onClick={() => handleSaveEdit(t)}>Save</Button>{' '}
                        <Button size="sm" variant="outline" onClick={() => setEditingId(null)}>Cancel</Button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-3 py-2 font-medium text-slate-900">{t.name}</td>
                      <td className="px-3 py-2 text-slate-600">{t.phone || '-'}</td>
                      <td className="px-3 py-2"><Badge variant={t.is_active ? 'success' : 'destructive'}>{t.is_active ? 'Active' : 'Inactive'}</Badge></td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <Button size="sm" variant="outline" onClick={() => { setEditingId(t.id); setForm({ name: t.name, phone: t.phone || '' }); }}>Edit</Button>{' '}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => run(() => operationsApi.technicians.save({ id: t.id, name: t.name, phone: t.phone, is_active: !t.is_active }),
                            `${t.name} ${t.is_active ? 'deactivated' : 'reactivated'}.`)}
                        >
                          {t.is_active ? 'Deactivate' : 'Reactivate'}
                        </Button>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-3 border-t border-slate-200 pt-4">
          <div className="text-sm font-medium text-slate-900">Add technician</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Name</label>
              <Input value={addForm.name} onChange={e => setAddForm({ ...addForm, name: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Phone</label>
              <Input value={addForm.phone} onChange={e => setAddForm({ ...addForm, phone: e.target.value })} />
            </div>
          </div>
          <Button onClick={handleAdd}>Add Technician</Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function Team() {
  return (
    <div className="space-y-6">
      <StaffSection />
      <TechniciansSection />
    </div>
  );
}
