import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { TemplateInvoiceData } from '../types';

async function embedLogo(pdfDoc: PDFDocument) {
  try {
    const response = await fetch('/steermaster-icon.jpg');
    const imageBytes = await response.arrayBuffer();
    const image = await pdfDoc.embedJpg(imageBytes);
    return image;
  } catch (error) {
    console.error('Failed to load logo:', error);
    return null;
  }
}

// Characters above Latin-1 that Helvetica (WinAnsi) can still draw.
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

// True when the text needs the CJK font: Chinese characters, and also full-width punctuation like （）、。
// which Helvetica cannot encode (it threw "WinAnsi cannot encode" for names like "丁字裤（黑）").
function containsCJK(text: string): boolean {
  for (const char of text) {
    if (char.codePointAt(0)! > 0xff && !WIN_ANSI_EXTRA.has(char)) return true;
  }
  return false;
}

// Helper function to split text into Latin and CJK parts
function splitTextByCJK(text: string): Array<{ text: string; isCJK: boolean }> {
  const parts: Array<{ text: string; isCJK: boolean }> = [];
  let currentPart = '';
  let currentIsCJK = false;
  
  const chars = Array.from(text); // whole code points, so rare characters are never split in half
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i];
    const charIsCJK = containsCJK(char);
    
    if (i === 0) {
      currentIsCJK = charIsCJK;
      currentPart = char;
    } else if (charIsCJK === currentIsCJK) {
      currentPart += char;
    } else {
      parts.push({ text: currentPart, isCJK: currentIsCJK });
      currentPart = char;
      currentIsCJK = charIsCJK;
    }
  }
  
  if (currentPart) {
    parts.push({ text: currentPart, isCJK: currentIsCJK });
  }
  
  return parts;
}

// Helper function to get the appropriate font for text
function getFontForText(text: string, regularFont: any, cjkFont: any | null): any {
  if (cjkFont && containsCJK(text)) {
    return cjkFont;
  }
  return regularFont;
}

export async function generateInvoiceFromTemplate(data: TemplateInvoiceData): Promise<Uint8Array> {
  // Create a new PDF document
  const pdfDoc = await PDFDocument.create();
  
  pdfDoc.registerFontkit(fontkit);
  
  // Add a page (A4 size: 595 x 842 points)
  const page = pdfDoc.addPage([595, 842]);
  
  // Embed fonts
  let regularFont;
  let boldFont;
  let cjkFont;
  
  try {
    // Trimmed to standard Simplified Chinese + Latin (scripts/fonts/make-invoice-font.py): ~7 MB -> ~2 MB per PDF.
    // Embedded whole on purpose: pdf-lib's `subset: true` drops glyphs from this font.
    const fontResponse = await fetch('/SourceHanSansCN-Invoice.otf');
    const fontBytes = await fontResponse.arrayBuffer();
    cjkFont = await pdfDoc.embedFont(fontBytes);
  } catch (err) {
    console.error('Failed to load CJK font:', err);
    cjkFont = null;
  }
  
  // Always use Helvetica for Latin text and numbers
  regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  
  // Embed logo
  const logo = await embedLogo(pdfDoc);
  
  const { width, height } = page.getSize();
  
  // Generate invoice ID and date
  const now = data.issuedAt ? new Date(data.issuedAt) : new Date();
  const invoiceId = data.invoiceNumber || `${now.getFullYear()}${(now.getMonth() + 1).toString().padStart(2, '0')}${now.getDate().toString().padStart(2, '0')}-${now.getHours().toString().padStart(2, '0')}${now.getMinutes().toString().padStart(2, '0')}`;
  const currentDate = `${now.getDate().toString().padStart(2, '0')}/${(now.getMonth() + 1).toString().padStart(2, '0')}/${now.getFullYear()}`;
  
  let yPosition = height - 50;
  
  // Header - Company Info (Left)
  page.drawText('Steermaster Automotive', {
    x: 50,
    y: yPosition,
    size: 12,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  yPosition -= 15;
  const companyInfo = data.location === 'KL' 
    ? [
        'Edumetro, USJ One,',
        'Taman Subang Permai,',
        '47500 Subang Jaya, Selangor',
        '011-33231963',
      ]
    : [
        '9, Jalan Indah 14/12,',
        'Taman Bukit Indah,',
        '81200 Johor Bahru, Johor.',
        '011-33231963',
      ];
  
  companyInfo.forEach(line => {
    page.drawText(line, {
      x: 50,
      y: yPosition,
      size: 9,
      font: regularFont,
      color: rgb(0, 0, 0),
    });
    yPosition -= 12;
  });
  
  // Logo (Top Right)
  if (logo) {
    const logoSize = 80;
    page.drawImage(logo, {
      x: width - logoSize - 50,
      y: height - logoSize - 40,
      width: logoSize,
      height: logoSize,
    });
  }
  
  // Horizontal line after header
  yPosition = height - 180;
  page.drawLine({
    start: { x: 50, y: yPosition },
    end: { x: width - 50, y: yPosition },
    thickness: 1.5,
    color: rgb(0, 0, 0),
  });
  
  // BILL TO Section
  yPosition -= 25;
  page.drawText('BILL TO', {
    x: 50,
    y: yPosition,
    size: 11,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  // Right side - Invoice details
  let rightY = yPosition;
  page.drawText('Invoice No', {
    x: width - 280,
    y: rightY,
    size: 9,
    font: regularFont,
    color: rgb(0, 0, 0),
  });
  
  page.drawText(invoiceId, {
    x: width - 150,
    y: rightY,
    size: 9,
    font: regularFont,
    color: rgb(0, 0, 0),
  });
  
  rightY -= 15;
  page.drawText('Issued Date', {
    x: width - 280,
    y: rightY,
    size: 9,
    font: regularFont,
    color: rgb(0, 0, 0),
  });
  
  page.drawText(currentDate, {
    x: width - 150,
    y: rightY,
    size: 9,
    font: regularFont,
    color: rgb(0, 0, 0),
  });
  
  // Customer details (Left) - Always show labels
  yPosition -= 15;
  
  // Format phone number without + and space
  let fullPhone = '';
  if (data.phoneNumber) {
    const cleanPhone = data.phoneNumber.replace(/[\s-]/g, '');
    const countryCode = data.countryCode.replace('+', '');
    // Remove leading 0 if present
    const phoneWithoutZero = cleanPhone.startsWith('0') ? cleanPhone.substring(1) : cleanPhone;
    fullPhone = countryCode + phoneWithoutZero;
  }
  page.drawText(`Mobile: ${fullPhone}`, {
    x: 50,
    y: yPosition,
    size: 9,
    font: regularFont,
    color: rgb(0, 0, 0),
  });
  yPosition -= 12;
  
  page.drawText(`Car Plate: ${data.carPlate || ''}`, {
    x: 50,
    y: yPosition,
    size: 9,
    font: regularFont,
    color: rgb(0, 0, 0),
  });
  yPosition -= 12;
  
  page.drawText(`Car Model: ${data.carModel || ''}`, {
    x: 50,
    y: yPosition,
    size: 9,
    font: regularFont,
    color: rgb(0, 0, 0),
  });
  yPosition -= 12;
  
  // Items Table
  yPosition -= 20;
  
  // Table header with border
  const tableTop = yPosition;
  page.drawRectangle({
    x: 50,
    y: yPosition - 25,
    width: width - 100,
    height: 25,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1.5,
  });
  
  // Draw vertical lines for header columns
  page.drawLine({
    start: { x: 270, y: yPosition },
    end: { x: 270, y: yPosition - 25 },
    thickness: 1.5,
    color: rgb(0, 0, 0),
  });
  
  page.drawLine({
    start: { x: 350, y: yPosition },
    end: { x: 350, y: yPosition - 25 },
    thickness: 1.5,
    color: rgb(0, 0, 0),
  });
  
  page.drawLine({
    start: { x: 440, y: yPosition },
    end: { x: 440, y: yPosition - 25 },
    thickness: 1.5,
    color: rgb(0, 0, 0),
  });
  
  page.drawLine({
    start: { x: 490, y: yPosition },
    end: { x: 490, y: yPosition - 25 },
    thickness: 1.5,
    color: rgb(0, 0, 0),
  });
  
  // Table header text
  yPosition -= 18;
  page.drawText('Description', {
    x: 60,
    y: yPosition,
    size: 9,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  page.drawText('Unit Price', {
    x: 280,
    y: yPosition,
    size: 9,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  page.drawText('Unit Discount', {
    x: 360,
    y: yPosition,
    size: 9,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  page.drawText('Qty', {
    x: 455,
    y: yPosition,
    size: 9,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  page.drawText('Amount', {
    x: 505,
    y: yPosition,
    size: 9,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  yPosition -= 7;
  
  // Items with proper row borders
  let totalAmount = 0;
  const rowHeight = 30;
  
  data.items.forEach((item, index) => {
    const subtotal = item.price * item.quantity;
    totalAmount += subtotal;
    
    // Draw row rectangle
    page.drawRectangle({
      x: 50,
      y: yPosition - rowHeight,
      width: width - 100,
      height: rowHeight,
      borderColor: rgb(0, 0, 0),
      borderWidth: 1,
    });
    
    // Draw vertical lines for columns
    page.drawLine({
      start: { x: 270, y: yPosition },
      end: { x: 270, y: yPosition - rowHeight },
      thickness: 1,
      color: rgb(0, 0, 0),
    });
    
    page.drawLine({
      start: { x: 350, y: yPosition },
      end: { x: 350, y: yPosition - rowHeight },
      thickness: 1,
      color: rgb(0, 0, 0),
    });
    
    page.drawLine({
      start: { x: 440, y: yPosition },
      end: { x: 440, y: yPosition - rowHeight },
      thickness: 1,
      color: rgb(0, 0, 0),
    });
    
    page.drawLine({
      start: { x: 490, y: yPosition },
      end: { x: 490, y: yPosition - rowHeight },
      thickness: 1,
      color: rgb(0, 0, 0),
    });
    
    // Draw text content - split by CJK for proper font rendering
    const textParts = splitTextByCJK(item.name);
    let textX = 60;
    
    textParts.forEach(part => {
      const font = part.isCJK && cjkFont ? cjkFont : regularFont;
      page.drawText(part.text, {
        x: textX,
        y: yPosition - 18,
        size: 9,
        font: font,
        color: rgb(0, 0, 0),
      });
      // Calculate width of the text we just drew to position next part
      textX += font.widthOfTextAtSize(part.text, 9);
    });
    
    page.drawText(item.price.toFixed(2), {
      x: 285,
      y: yPosition - 18,
      size: 9,
      font: regularFont,
      color: rgb(0, 0, 0),
    });
    
    page.drawText('0.00', {
      x: 370,
      y: yPosition - 18,
      size: 9,
      font: regularFont,
      color: rgb(0, 0, 0),
    });
    
    page.drawText(item.quantity.toString(), {
      x: 455,
      y: yPosition - 18,
      size: 9,
      font: regularFont,
      color: rgb(0, 0, 0),
    });
    
    page.drawText(subtotal.toFixed(2), {
      x: 505,
      y: yPosition - 18,
      size: 9,
      font: regularFont,
      color: rgb(0, 0, 0),
    });
    
    yPosition -= rowHeight;
  });
  
  // Bill Details and Payment section
  yPosition -= 30;
  const paymentBoxY = yPosition;
  const showDeposit = data.depositReceived !== undefined && data.balanceDue !== undefined;
  const extraHeight = showDeposit ? 30 : 0;
  
  // Payment box only (full width)
  page.drawRectangle({
    x: 50,
    y: yPosition - 60 - extraHeight,
    width: width - 100,
    height: 60 + extraHeight,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1,
  });
  
  page.drawText('Payment', {
    x: 60,
    y: yPosition - 15,
    size: 10,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  let paymentY = yPosition - 35;
  page.drawText('Sub Total', {
    x: 60,
    y: paymentY,
    size: 9,
    font: regularFont,
    color: rgb(0, 0, 0),
  });
  
  page.drawText(`RM${totalAmount.toFixed(2)}`, {
    x: width - 120,
    y: paymentY,
    size: 9,
    font: regularFont,
    color: rgb(0, 0, 0),
  });
  
  paymentY -= 15;
  page.drawText('Grand Total', {
    x: 60,
    y: paymentY,
    size: 9,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  page.drawText(`RM${totalAmount.toFixed(2)}`, {
    x: width - 120,
    y: paymentY,
    size: 9,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  if (showDeposit) {
    const lines: Array<[string, number]> = [
      ['Deposit received', data.depositReceived as number],
      ['Balance due', data.balanceDue as number],
    ];
    lines.forEach(([label, amount]) => {
      paymentY -= 15;
      page.drawText(label, { x: 60, y: paymentY, size: 9, font: regularFont, color: rgb(0, 0, 0) });
      page.drawText(`RM${amount.toFixed(2)}`, { x: width - 120, y: paymentY, size: 9, font: regularFont, color: rgb(0, 0, 0) });
    });
  }

  // Remarks section
  yPosition -= 80 + extraHeight;
  page.drawRectangle({
    x: 50,
    y: yPosition - 40,
    width: width - 100,
    height: 40,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1,
  });
  
  page.drawText('Remarks', {
    x: 60,
    y: yPosition - 15,
    size: 10,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  
  // Add remarks content if provided
  if (data.remarks) {
    const remarksParts = splitTextByCJK(data.remarks);
    let remarksX = 60;
    
    remarksParts.forEach(part => {
      const font = part.isCJK && cjkFont ? cjkFont : regularFont;
      page.drawText(part.text, {
        x: remarksX,
        y: yPosition - 30,
        size: 9,
        font: font,
        color: rgb(0, 0, 0),
      });
      remarksX += font.widthOfTextAtSize(part.text, 9);
    });
  }
  
  // Thank You
  yPosition -= 60;
  page.drawText('Thank You!', {
    x: 50,
    y: yPosition,
    size: 10,
    font: regularFont,
    color: rgb(0, 0, 0),
  });

  // Tagline bottom left
  page.drawText('Premium. Precise. Personal', {
    x: 50,
    y: 40,
    size: 9,
    font: regularFont,
    color: rgb(0, 0, 0),
  });
  
  // Save the PDF
  const pdfBytes = await pdfDoc.save();
  return pdfBytes;
}

export async function downloadTemplateBasedPDF(data: TemplateInvoiceData, fileName: string) {
  const pdfBytes = await generateInvoiceFromTemplate(data);
  
  // Create blob and download
  const blob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export async function shareTemplateBasedPDF(data: TemplateInvoiceData, fileName: string) {
  const pdfBytes = await generateInvoiceFromTemplate(data);
  const blob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
  const file = new File([blob], fileName, { type: 'application/pdf' });

  if (navigator.share && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: 'Invoice',
        text: 'Here is your invoice',
      });
      return true;
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        return false;
      }
      throw error;
    }
  } else {
    // Fallback to download
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
    return false;
  }
}
