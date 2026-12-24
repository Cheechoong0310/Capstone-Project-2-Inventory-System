# Invoice Generation - User Guide

## Overview

The Steermaster Inventory Dashboard now includes integrated invoice generation functionality. You can select multiple items using checkboxes and generate professional invoices with a single click.

---

## How to Generate an Invoice

### Step 1: Search for Items (Optional)

1. Navigate to the **Inventory** page
2. Use the search bar to find items by:
   - Customer phone number
   - Product name
   - Tracking number
   - Location
3. Use the status filter to narrow down items

### Step 2: Select Items

1. Each item has a checkbox on the left side
2. Select one or more items by clicking the checkboxes
3. You can also use the "Select All" checkbox in the table header (desktop view)
4. Selected items will be highlighted with a blue background
5. **Important**: All selected items must be from the same customer

### Step 3: Generate Invoice

1. After selecting items, a **"Generate Invoice (X)"** button will appear in the top right
2. The button shows the number of selected items
3. Click the button to open the invoice preview
4. If you selected items from different customers, you'll get a warning

### Step 4: Download PDF

1. Review the invoice in the preview dialog
2. Check that all information is correct:
   - Customer details
   - Items and prices
   - Total amount
   - Payment details
3. Click **"Download PDF"** to save the invoice
4. The PDF will be automatically named with the customer name and invoice ID

---

## Invoice Features

### Invoice Information Included

- **Company Details**: Steermaster logo and address
- **Invoice ID**: Auto-generated with timestamp (format: YYYYMMDD-HHMM)
- **Date**: Current date in DD/MM/YYYY format
- **Customer Information**: Phone number from inventory
- **Itemized List**: All selected products with individual prices
- **Quantities**: Each inventory item counts as quantity 1
- **Subtotal & Total**: Automatic calculation
- **Payment Details**: Maybank account information
- **Remarks**: Combined remarks from all selected items (if any)

### Invoice ID Format

Example: `20260405-1430`
- `20260405` = Date (April 5, 2026)
- `1430` = Time (2:30 PM)

### PDF Filename Format

Example: `Invoice_60_12_345_6789_20260405-1430.pdf`
- Customer phone number (sanitized)
- Invoice ID

---

## Tips & Best Practices

### Selecting Items

- ✅ **DO**: Select all items for a single customer order
- ✅ **DO**: Use search to filter by customer phone number first
- ✅ **DO**: Review items before generating invoice
- ❌ **DON'T**: Select items from different customers (system will warn you)

### Search Tips

- Search is case-insensitive
- Partial matches work (e.g., "12-345" will find "60 12-345-6789")
- Search works across customer number, product name, tracking number, and location

### Invoice Generation

- Invoices can be generated multiple times for the same items
- Each invoice gets a unique ID based on generation time
- PDFs are optimized for both screen viewing and printing
- Checkboxes are always visible for easy selection

---

## Mobile View

On mobile devices:
- Checkboxes appear next to each item card
- Generate Invoice button is prominently displayed when items are selected
- Invoice preview is responsive and scrollable
- Touch-friendly interface

---

## Desktop View

On desktop:
- Table view with checkbox column on the left
- Select All checkbox in table header
- Generate Invoice button appears in top right when items are selected
- Larger invoice preview dialog

---

## Troubleshooting

### "Generate Invoice" button not appearing
- Make sure at least one item is checked
- Button appears in the top right corner

### "Please select items from the same customer only" error
- You've selected items from different customers
- Clear your selection and select items from one customer only
- Use search to filter by customer phone number first

### PDF download not working
- Check your browser's download settings
- Ensure pop-ups are not blocked
- Try a different browser if issues persist

### Invoice preview looks incorrect
- Refresh the page and try again
- Check that all item data is complete
- Ensure selling prices are set correctly

---

## Keyboard Shortcuts

- **Escape**: Close invoice preview dialog
- **Space**: Toggle checkbox (when focused)

---

Last Updated: April 5, 2026
