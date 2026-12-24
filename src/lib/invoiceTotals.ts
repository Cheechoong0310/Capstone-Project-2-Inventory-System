// Pure helper: deposit / balance totals for an invoice that covers one or more orders.
interface InvoiceOrderLike {
  sellingPriceRm: number;
  depositReceived: number;
  balanceRm?: number | null;
  paymentClear: boolean;
}

export function invoiceDepositTotals(orders: InvoiceOrderLike[]): { depositReceived: number; balanceDue: number } {
  let depositReceived = 0;
  let balanceDue = 0;
  for (const o of orders) {
    const deposit = Number(o.depositReceived) || 0;
    depositReceived += deposit;
    if (!o.paymentClear) {
      const balance = o.balanceRm != null ? Number(o.balanceRm) : (Number(o.sellingPriceRm) || 0) - deposit;
      balanceDue += Math.max(0, balance);
    }
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return { depositReceived: round(depositReceived), balanceDue: round(balanceDue) };
}
