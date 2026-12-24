import { useEffect, useState, useMemo } from 'react';
import { Search } from 'lucide-react';
import { format, isPast } from 'date-fns';
import { api } from '../services/api';
import { OrderWithInventory } from '../types';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Select } from '../components/ui/select';
import { formatCurrencyRM } from '../lib/utils';
import { SimpleCalendar } from '../components/SimpleCalendar';
import { operationsApi, appointmentStatuses, Technician, InstallationConflict, AppointmentStatus as ApptStatus, plateKey } from '../services/operations';

interface CalendarEvent {
  id: string;
  date: string; // DD/MM/YYYY
  color: string;
  data: OrderWithInventory[];
}

export function Appointments() {
  const [orders, setOrders] = useState<OrderWithInventory[]>([]);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedOrders, setSelectedOrders] = useState<OrderWithInventory[][]>([]);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OrderWithInventory | null>(null);
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [techFilter, setTechFilter] = useState<string>('all'); // 'all' | 'unassigned' | technician id
  const [search, setSearch] = useState('');
  const [conflicts, setConflicts] = useState<InstallationConflict[]>([]);
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const loadData = async () => {
      const data = await api.orders.getAppointments();
      // Filter only orders with installation dates (orderDate is used as installation date)
      const ordersWithDates = data.filter(order => order.orderDate && order.orderDate.trim() !== '');
      setOrders(ordersWithDates);
    };
    loadData();
    operationsApi.technicians.list(true).then(setTechnicians).catch((err) => console.error('Error loading technicians:', err));
  }, []);

  const technicianName = (id?: number | null) => technicians.find(t => t.id === id)?.name;

  const visibleOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qPlate = plateKey(q);
    return orders.filter(o => {
      if (techFilter === 'unassigned' && o.technicianId) return false;
      if (techFilter !== 'all' && techFilter !== 'unassigned' && o.technicianId !== Number(techFilter)) return false;
      if (!q) return true;
      return (qPlate.length >= 2 && plateKey(o.carPlate).includes(qPlate)) ||
        o.customerName?.toLowerCase().includes(q) ||
        o.customerNumber?.toLowerCase().includes(q) ||
        o.carModel?.toLowerCase().includes(q) ||
        o.productName?.toLowerCase().includes(q);
    });
  }, [orders, techFilter, search]);

  // Helper function to check if date is today
  const isToday = (date: Date): boolean => {
    const today = new Date();
    return date.getDate() === today.getDate() &&
           date.getMonth() === today.getMonth() &&
           date.getFullYear() === today.getFullYear();
  };

  const calendarEvents: CalendarEvent[] = useMemo(() => {
    // Group orders by customer and date
    const groupedByCustomerAndDate = new Map<string, OrderWithInventory[]>();
    
    visibleOrders.forEach(order => {
      const customerKey = `${order.customerNumber}-${order.orderDate}`;
      
      if (!groupedByCustomerAndDate.has(customerKey)) {
        groupedByCustomerAndDate.set(customerKey, []);
      }
      groupedByCustomerAndDate.get(customerKey)!.push(order);
    });
    
    // Create one event per customer per date
    return Array.from(groupedByCustomerAndDate.entries()).map(([key, orderGroup]) => {
      const firstOrder = orderGroup[0];
      
      // Parse the date to check if it's in the past
      const [day, month, year] = firstOrder.orderDate.split('/').map(Number);
      const orderDateObj = new Date(year, month - 1, day);
      const isOrderPast = isPast(orderDateObj) && !isToday(orderDateObj);
      
      // Determine color based on status and date
      let color = '#f59e0b'; // orange - Pending Installation (default)
      if (firstOrder.appointmentStatus === 'Cancelled') {
        color = '#94a3b8'; // grey - Cancelled
      } else if (isOrderPast || firstOrder.orderStatus === 'Completed') {
        color = '#10b981'; // green - Completed
      } else if (firstOrder.orderStatus === 'Pending Installation') {
        color = '#f59e0b'; // orange - Pending Installation
      }
      
      return {
        id: key,
        date: firstOrder.orderDate,
        color,
        data: orderGroup,
      };
    });
  }, [visibleOrders]);

  const handleDateClick = (date: Date, events: CalendarEvent[]) => {
    setSelectedDate(date);
    // Group all orders by customer
    const allOrders = events.flatMap(e => e.data);
    const groupedByCustomer = new Map<string, OrderWithInventory[]>();
    
    allOrders.forEach(order => {
      if (!groupedByCustomer.has(order.customerNumber)) {
        groupedByCustomer.set(order.customerNumber, []);
      }
      groupedByCustomer.get(order.customerNumber)!.push(order);
    });
    
    setSelectedOrders(Array.from(groupedByCustomer.values()));
    setIsDetailOpen(true);
  };

  const handleEditAppointment = (order: OrderWithInventory) => {
    setEditingOrder({
      ...order,
      installationDurationMinutes: order.installationDurationMinutes ?? 120,
      appointmentStatus: order.appointmentStatus ?? 'Scheduled',
    });
    setConflicts([]);
    setSaveError('');
    setIsEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!editingOrder || isSaving) return;
    setSaveError('');
    setIsSaving(true);
    try {
      const duration = editingOrder.installationDurationMinutes ?? 120;
      // First click: warn about clashes; second click ("Save anyway") saves.
      if (conflicts.length === 0 && editingOrder.appointmentStatus !== 'Cancelled') {
        const found = await operationsApi.appointments.conflicts(
          editingOrder.technicianId ?? null, editingOrder.orderDate, editingOrder.installationTime, duration, editingOrder.id);
        if (found.length > 0) {
          setConflicts(found);
          return;
        }
      }

      await operationsApi.appointments.update(editingOrder.id, {
        order_date: editingOrder.orderDate,
        installation_time: editingOrder.installationTime,
        installation_location: editingOrder.installationLocation,
        technician_id: editingOrder.technicianId ?? null,
        installation_duration_minutes: duration,
        appointment_status: editingOrder.appointmentStatus as ApptStatus,
      });

      // Update local state
      setOrders(orders.map(order =>
        order.id === editingOrder.id ? editingOrder : order
      ));

      setIsEditOpen(false);
      setEditingOrder(null);
    } catch (error) {
      console.error('Error updating appointment:', error);
      setSaveError(error instanceof Error ? error.message : 'Failed to update appointment. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  // Any edit to the schedule invalidates a previous clash warning
  const patchEditing = (patch: Partial<OrderWithInventory>) => {
    if (!editingOrder) return;
    setEditingOrder({ ...editingOrder, ...patch });
    setConflicts([]);
    setSaveError('');
  };

  const selectedDayOrders = selectedOrders;

  const getStatusBadgeVariant = (status: string) => {
    if (status === 'Completed') return 'success';
    if (status === 'Pending Installation') return 'warning';
    return 'secondary';
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by car plate, customer, car model..."
            className="pl-9"
            aria-label="Search appointments"
          />
        </div>
        <div className="flex items-center gap-2">
        <label className="text-sm font-medium text-slate-600 shrink-0">Technician</label>
        <Select
          value={techFilter}
          onValueChange={setTechFilter}
          options={[
            { value: 'all', label: 'All' },
            ...technicians.map(t => ({ value: String(t.id), label: t.is_active ? t.name : `${t.name} (inactive)` })),
            { value: 'unassigned', label: 'Unassigned' },
          ]}
          placeholder="All"
        />
        </div>
      </div>
      <Card className="p-2 sm:p-4">
        <SimpleCalendar
          events={calendarEvents}
          onDateClick={handleDateClick}
          currentDate={currentDate}
          onNavigate={setCurrentDate}
        />
      </Card>

      <Dialog open={isDetailOpen} onOpenChange={setIsDetailOpen}>
        <DialogContent className="sm:max-w-[500px] max-w-[90vw] max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold">
              {selectedDate && format(selectedDate, 'EEEE, MMMM dd, yyyy')}
            </DialogTitle>
            <DialogDescription className="text-sm text-slate-500">
              Installation schedule for this date
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 mt-4">
            {selectedDayOrders.length > 0 ? (
              selectedDayOrders.map((customerOrders, groupIndex) => {
                const firstOrder = customerOrders[0];
                
                // Check if order is past
                const [day, month, year] = firstOrder.orderDate.split('/').map(Number);
                const orderDateObj = new Date(year, month - 1, day);
                const isOrderPast = isPast(orderDateObj) && !isToday(orderDateObj);
                
                // Auto-determine status based on date
                const displayStatus = isOrderPast ? 'Completed' : firstOrder.orderStatus;
                
                return (
                  <div key={groupIndex} className={`border border-slate-200 rounded-xl p-4 bg-white hover:shadow-sm transition-shadow ${firstOrder.appointmentStatus === 'Cancelled' ? 'opacity-60' : ''}`}>
                    {/* Customer Header */}
                    <div className="flex justify-between items-start mb-3 pb-3 border-b border-slate-100">
                      <div className="flex-1">
                        <p className="text-base font-semibold text-slate-900">{firstOrder.customerNumber}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{firstOrder.customerName}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1 ml-2">
                        <Badge variant={getStatusBadgeVariant(displayStatus)}>
                          {displayStatus}
                        </Badge>
                        {firstOrder.appointmentStatus && (
                          <Badge variant={firstOrder.appointmentStatus === 'Cancelled' ? 'secondary' : firstOrder.appointmentStatus === 'Completed' ? 'success' : firstOrder.appointmentStatus === 'Confirmed' ? 'default' : 'outline'} className="text-xs">
                            {firstOrder.appointmentStatus}
                          </Badge>
                        )}
                      </div>
                    </div>
                    
                    {/* Installation Details */}
                    <div className="space-y-2 text-sm mb-3 pb-3 border-b border-slate-100">
                      <div className="flex items-start">
                        <span className="text-slate-500 w-32 shrink-0">Installation Date:</span>
                        <span className="text-slate-900 font-medium flex-1">{firstOrder.orderDate}</span>
                      </div>
                      {firstOrder.installationTime && (
                        <div className="flex items-start">
                          <span className="text-slate-500 w-32 shrink-0">Time:</span>
                          <span className="text-slate-900 font-medium flex-1">{firstOrder.installationTime}</span>
                        </div>
                      )}
                      <div className="flex items-start">
                        <span className="text-slate-500 w-32 shrink-0">Technician:</span>
                        <span className="text-slate-900 flex-1">
                          {technicianName(firstOrder.technicianId) || 'Unassigned'}
                          {firstOrder.installationDurationMinutes ? ` (${firstOrder.installationDurationMinutes} min)` : ''}
                        </span>
                      </div>
                      <div className="flex items-start">
                        <span className="text-slate-500 w-32 shrink-0">Car Model:</span>
                        <span className="text-slate-900 flex-1">{firstOrder.carModel}</span>
                      </div>
                      {firstOrder.installationLocation && (
                        <div className="flex items-start">
                          <span className="text-slate-500 w-32 shrink-0">Installation Address:</span>
                          <span className="text-slate-900 flex-1">{firstOrder.installationLocation}</span>
                        </div>
                      )}
                    </div>

                    {/* Items List */}
                    <div className="space-y-3">
                      <p className="text-xs font-semibold text-slate-500 uppercase">Items to Install:</p>
                      {customerOrders.map((order) => (
                        <div key={order.id} className="bg-slate-50 rounded-lg p-3">
                          <div className="flex justify-between items-start mb-2">
                            <p className="text-sm font-semibold text-slate-900">{order.productName}</p>
                            <Badge variant={order.paymentClear ? 'success' : 'destructive'} className="text-xs ml-2">
                              {order.paymentClear ? 'Paid' : 'Unpaid'}
                            </Badge>
                          </div>
                          <div className="space-y-1 text-xs text-slate-600">
                            {order.trackingNumber && (
                              <div className="flex justify-between">
                                <span>Tracking:</span>
                                <span className="font-mono">{order.trackingNumber}</span>
                              </div>
                            )}
                            <div className="flex justify-between">
                              <span>Price:</span>
                              <span className="font-medium">{formatCurrencyRM(order.sellingPriceRm)}</span>
                            </div>
                            {order.remarks && (
                              <div className="pt-1 mt-1 border-t border-slate-200">
                                <span className="text-slate-500">Note: </span>
                                <span className="text-slate-700">{order.remarks}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Total */}
                    <div className="mt-3 pt-3 border-t border-slate-200 flex justify-between items-center">
                      <span className="text-sm font-medium text-slate-700">Total Amount:</span>
                      <span className="text-base font-bold text-slate-900">
                        {formatCurrencyRM(customerOrders.reduce((sum, order) => sum + order.sellingPriceRm, 0))}
                      </span>
                    </div>

                    {/* Edit Button */}
                    <div className="flex justify-center mt-3 pt-3 border-t border-slate-100">
                      <Button 
                        onClick={() => {
                          setIsDetailOpen(false);
                          handleEditAppointment(firstOrder);
                        }}
                        size="sm"
                        className="bg-red-600 hover:bg-red-700"
                      >
                        Edit Appointment
                      </Button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="text-center py-12">
                <p className="text-slate-400 text-sm">No installations scheduled</p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <div className="grid grid-cols-2 gap-3 mt-6">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#f59e0b' }}></div>
          <span className="text-sm text-slate-600">Pending Installation</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: '#10b981' }}></div>
          <span className="text-sm text-slate-600">Completed</span>
        </div>
      </div>

      {/* Edit Appointment Dialog */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="sm:max-w-[500px] max-w-[90vw] max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Appointment</DialogTitle>
            <DialogDescription>
              Update the installation details for this appointment.
            </DialogDescription>
          </DialogHeader>
          {editingOrder && (
            <div className="space-y-4 mt-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 mb-1">{editingOrder.productName}</p>
                <p className="text-xs text-slate-500">{editingOrder.customerNumber} - {editingOrder.customerName}</p>
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium">Installation Date</label>
                <Input
                  value={editingOrder.orderDate || ''}
                  onChange={(e) => patchEditing({ orderDate: e.target.value })}
                  placeholder="DD/MM/YYYY"
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Installation Time</label>
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    value={editingOrder.installationTime?.split(':')[0] || ''}
                    onValueChange={(hour) => {
                      const currentMinute = editingOrder.installationTime?.split(':')[1] || '00';
                      patchEditing({ installationTime: `${hour}:${currentMinute}` });
                    }}
                    options={Array.from({length: 24}, (_, i) => ({
                      value: i.toString().padStart(2, '0'),
                      label: i.toString().padStart(2, '0')
                    }))}
                    placeholder="Hour"
                  />
                  <Select
                    value={editingOrder.installationTime?.split(':')[1] || ''}
                    onValueChange={(minute) => {
                      const currentHour = editingOrder.installationTime?.split(':')[0] || '00';
                      patchEditing({ installationTime: `${currentHour}:${minute}` });
                    }}
                    options={[
                      { value: '00', label: '00' },
                      { value: '15', label: '15' },
                      { value: '30', label: '30' },
                      { value: '45', label: '45' },
                    ]}
                    placeholder="Minute"
                  />
                </div>
                {editingOrder.installationTime && (
                  <p className="text-xs text-slate-500">
                    Selected time: {editingOrder.installationTime}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Installation Address</label>
                <Input
                  value={editingOrder.installationLocation || ''}
                  onChange={(e) => patchEditing({ installationLocation: e.target.value })}
                  placeholder="Enter full address"
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Technician</label>
                <Select
                  value={editingOrder.technicianId ? String(editingOrder.technicianId) : 'none'}
                  onValueChange={(v) => patchEditing({ technicianId: v === 'none' ? null : Number(v) })}
                  options={[
                    { value: 'none', label: 'Unassigned' },
                    ...technicians
                      .filter(t => t.is_active || t.id === editingOrder.technicianId)
                      .map(t => ({ value: String(t.id), label: t.name })),
                  ]}
                  placeholder="Unassigned"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Duration</label>
                  <Select
                    value={String(editingOrder.installationDurationMinutes ?? 120)}
                    onValueChange={(v) => patchEditing({ installationDurationMinutes: Number(v) })}
                    options={[30, 60, 90, 120, 180, 240].map(m => ({ value: String(m), label: `${m} min` }))}
                    placeholder="Duration"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Appointment Status</label>
                  <Select
                    value={editingOrder.appointmentStatus ?? 'Scheduled'}
                    onValueChange={(v) => patchEditing({ appointmentStatus: v as ApptStatus })}
                    options={appointmentStatuses.map(st => ({ value: st, label: st }))}
                    placeholder="Status"
                  />
                </div>
              </div>

              {conflicts.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="font-medium mb-1">This technician already has a booking that overlaps:</p>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {conflicts.map(c => (
                      <li key={c.order_id}>
                        #{c.order_id} {c.customer_name || ''} - {c.order_date} {c.installation_time} ({c.duration} min)
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {saveError && (
                <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">{saveError}</div>
              )}

              <div className="pt-4 flex justify-end gap-2">
                <Button variant="outline" onClick={() => setIsEditOpen(false)}>
                  Cancel
                </Button>
                <Button onClick={handleSaveEdit} disabled={isSaving} className="bg-red-600 hover:bg-red-700">
                  {conflicts.length > 0 ? 'Save anyway' : 'Save Changes'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
