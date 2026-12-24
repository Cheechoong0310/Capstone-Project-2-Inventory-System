import { InvoiceData } from '../lib/invoiceGenerator';
import { formatCurrencyRM } from '../lib/utils';

interface InvoicePreviewProps {
  data: InvoiceData;
}

export function InvoicePreview({ data }: InvoicePreviewProps) {
  const calculateSubtotal = (price: number, quantity: number) => {
    return price * quantity;
  };

  const totalAmount = data.items.reduce((sum, item) => sum + calculateSubtotal(item.price, item.quantity), 0);

  return (
    <div className="w-full">
      <div id="invoice-preview" className="bg-white border border-slate-200 shadow-2xl shadow-slate-200/50 rounded-3xl p-8 sm:p-10 overflow-hidden relative">
        {/* Decorative background */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-br from-blue-50 to-purple-50 rounded-bl-full -z-10 opacity-50" />
        
        <div className="flex justify-between items-start mb-12">
          <div>
            <div className="w-48 h-12 mb-4">
              <img src="/logo.svg" alt="Steermaster Logo" className="w-full h-full object-contain object-left" />
            </div>
            <div className="text-sm text-slate-600 space-y-0.5">
              <p className="font-semibold text-slate-800">Steermaster Automotive</p>
              <p>9, Jalan Indah 14/12,</p>
              <p>Taman Bukit Indah,</p>
              <p>81200 Johor Bahru,</p>
              <p>Johor Darul Ta'zim</p>
              <p className="mt-2">Chee Choong: 0187888676</p>
            </div>
          </div>
          <div className="text-right">
            <h2 className="text-3xl font-bold text-slate-900 tracking-tight mb-1">INVOICE</h2>
            <p className="text-sm text-slate-500 font-medium mb-4 whitespace-nowrap">#{data.invoiceId}</p>
            <div className="text-sm text-slate-600 mb-4">
              <p className="font-semibold text-slate-400 uppercase tracking-wider text-xs mb-1">Issued Date</p>
              <p className="font-medium text-slate-800 whitespace-nowrap">{data.date}</p>
            </div>
            <div className="text-sm text-slate-600">
              <p className="font-semibold text-slate-400 uppercase tracking-wider text-xs mb-1">Billed To</p>
              {data.phoneNumber && <p className="text-slate-600 whitespace-nowrap">{data.phoneNumber}</p>}
              {data.carModel && <p className="text-slate-600">{data.carModel}</p>}
              {data.carPlate && <p className="text-slate-600 font-mono whitespace-nowrap">{data.carPlate}</p>}
            </div>
          </div>
        </div>

        <div className="mb-8">
          <div className="grid grid-cols-12 gap-2 sm:gap-4 pb-3 border-b border-slate-200 text-xs font-semibold text-slate-400 uppercase tracking-wider">
            <div className="col-span-5">Item</div>
            <div className="col-span-3 text-right">Price</div>
            <div className="col-span-2 text-center">Qty</div>
            <div className="col-span-2 text-right">Total</div>
          </div>

          <div className="py-4 space-y-4">
            {data.items.map((item, index) => (
              <div key={index} className="grid grid-cols-12 gap-2 sm:gap-4 text-sm items-center">
                <div className="col-span-5 font-medium text-slate-800 break-words">
                  {item.name}
                </div>
                <div className="col-span-3 text-right text-slate-600 text-xs sm:text-sm">
                  {formatCurrencyRM(item.price)}
                </div>
                <div className="col-span-2 text-center text-slate-600">
                  {item.quantity}
                </div>
                <div className="col-span-2 text-right font-medium text-slate-800 text-xs sm:text-sm">
                  {formatCurrencyRM(calculateSubtotal(item.price, item.quantity))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-slate-200 pt-6">
          <div className="flex justify-end mb-6">
            <div className="w-full sm:w-1/2">
              <div className="flex justify-between items-center mb-2 text-sm text-slate-600">
                <span>Subtotal</span>
                <span>{formatCurrencyRM(totalAmount)}</span>
              </div>
              <div className="flex justify-between items-center text-xl font-bold text-slate-900 mt-4 pt-4 border-t border-slate-100">
                <span>Total</span>
                <span>{formatCurrencyRM(totalAmount)}</span>
              </div>
            </div>
          </div>
          
          {data.remarks && (
            <div className="mb-6 text-sm text-slate-600">
              <p className="font-semibold text-slate-800 uppercase tracking-wider text-xs mb-2">Remarks</p>
              <p className="text-slate-600">{data.remarks}</p>
            </div>
          )}
          
          <div className="border-t border-slate-200 pt-6 text-sm text-slate-600">
            <p className="font-semibold text-slate-800 uppercase tracking-wider text-xs mb-2">Payment Details</p>
            <p className="font-medium text-slate-900">Steermaster Automotive</p>
            <p>Maybank</p>
            <p className="font-mono text-slate-500 mt-0.5">512222903868</p>
          </div>
        </div>
      </div>
    </div>
  );
}
