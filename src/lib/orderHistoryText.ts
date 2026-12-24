// Pure helper: human-readable text for an order_history row.
// The DB trigger already stores readable values ("deposit 200, unpaid", technician names, "26/10/2026 14:00").
interface HistoryLike {
  change_type: string;
  from_value: string | null;
  to_value: string | null;
}

const dash = (v: string | null) => (v && v.trim() ? v : '—');

export function orderHistoryText(e: HistoryLike): string {
  switch (e.change_type) {
    case 'created': return 'Order created';
    case 'status': return `Status: ${dash(e.from_value)} → ${dash(e.to_value)}`;
    case 'payment': return `Payment: ${dash(e.from_value)} → ${dash(e.to_value)}`;
    case 'rescheduled': return e.to_value ? `Rescheduled to ${e.to_value}` : 'Rescheduled (date cleared)';
    case 'technician': return `Technician: ${dash(e.from_value)} → ${dash(e.to_value)}`;
    case 'appointment_status': return `Appointment: ${dash(e.from_value)} → ${dash(e.to_value)}`;
    default: return `${e.change_type}: ${dash(e.from_value)} → ${dash(e.to_value)}`;
  }
}
