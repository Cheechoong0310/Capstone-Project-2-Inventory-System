import { domToPng } from 'modern-screenshot';
import jsPDF from 'jspdf';
import { InventoryItem, OrderWithInventory } from '../types';

export interface InvoiceData {
  invoiceId: string;
  date: string;
  customerName: string;
  phoneNumber: string;
  carModel?: string;
  carPlate?: string;
  items: {
    name: string;
    price: number;
    quantity: number;
  }[];
  remarks?: string;
}

export function generateInvoiceId(): string {
  const date = new Date();
  return `${date.getFullYear()}${(date.getMonth() + 1).toString().padStart(2, '0')}${date.getDate().toString().padStart(2, '0')}-${date.getHours().toString().padStart(2, '0')}${date.getMinutes().toString().padStart(2, '0')}`;
}

export function formatInvoiceDate(): string {
  const date = new Date();
  return `${date.getDate().toString().padStart(2, '0')}/${(date.getMonth() + 1).toString().padStart(2, '0')}/${date.getFullYear()}`;
}

export function convertInventoryToInvoiceData(items: InventoryItem[]): InvoiceData | null {
  // Note: This function is deprecated as inventory items (stock) don't have customer information
  // Use convertOrderToInvoiceData for customer orders instead
  if (items.length === 0) return null;
  
  return {
    invoiceId: generateInvoiceId(),
    date: formatInvoiceDate(),
    customerName: 'Customer',
    phoneNumber: '',
    items: items.map(item => ({
      name: item.productName,
      price: item.costRm, // Use cost for stock items
      quantity: item.quantity,
    })),
    remarks: items.map(i => i.remarks).filter(Boolean).join('; ') || undefined,
  };
}

export function convertOrderToInvoiceData(order: OrderWithInventory): InvoiceData | null {
  if (!order) return null;
  
  return {
    invoiceId: generateInvoiceId(),
    date: order.orderDate || formatInvoiceDate(),
    customerName: order.customerName || order.customerNumber,
    phoneNumber: order.customerNumber,
    carModel: order.carModel,
    items: [{
      name: order.productName || 'Product',
      price: order.sellingPriceRm,
      quantity: 1,
    }],
    remarks: order.remarks || undefined,
  };
}

export async function generateInvoicePDF(elementId: string, fileName: string = 'invoice.pdf') {
  const element = document.getElementById(elementId);
  
  if (!element) {
    throw new Error('Invoice element not found');
  }

  const clone = element.cloneNode(true) as HTMLElement;
  clone.id = 'invoice-pdf-temp';
  
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0';
  container.style.width = element.offsetWidth + 'px';
  document.body.appendChild(container);
  container.appendChild(clone);

  clone.style.borderRadius = '0';
  clone.style.boxShadow = 'none';
  clone.style.border = 'none';
  clone.style.padding = '40px';
  
  const decorativeElements = clone.querySelectorAll('.absolute');
  decorativeElements.forEach(el => {
    if (el.classList.contains('bg-gradient-to-br') || el.classList.contains('bg-linear-to-br')) {
      (el as HTMLElement).style.display = 'none';
    }
  });

  try {
    const fullHeight = clone.scrollHeight;
    const fullWidth = clone.scrollWidth;

    const dataUrl = await domToPng(clone, {
      quality: 1,
      scale: 2,
      backgroundColor: '#ffffff',
      width: fullWidth,
      height: fullHeight,
    });

    const img = new Image();
    img.src = dataUrl;
    
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
    });

    const pdfWidth = 210;
    const pageHeight = 297;
    
    let imgHeight = (img.height * pdfWidth) / img.width;
    
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    if (imgHeight > pageHeight) {
      const scaleFactor = pageHeight / imgHeight;
      const scaledWidth = pdfWidth * scaleFactor;
      const scaledHeight = pageHeight;
      const xOffset = (pdfWidth - scaledWidth) / 2;
      
      pdf.addImage(dataUrl, 'PNG', xOffset, 0, scaledWidth, scaledHeight);
    } else {
      pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, imgHeight);
    }

    return pdf;
  } finally {
    document.body.removeChild(container);
  }
}

export async function downloadInvoicePDF(data: InvoiceData, fileName: string = 'invoice.pdf') {
  const pdf = await generateInvoicePDF('invoice-preview', fileName);
  pdf.save(fileName);
}
