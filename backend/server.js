const express = require('express');
const cors = require('cors');

const log = (...args) => console.log('[backend]', ...args);

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
log('Middlewares registered (cors, json body parser).');

const RECEIPT_WIDTH = 42;
const printers = new Map();

const money = (value = 0) => `$${value.toFixed(2)}`;

const padLine = (left = '', right = '') => {
  const available = Math.max(RECEIPT_WIDTH - right.length, 1);
  const trimmedLeft =
    left.length > available ? `${left.slice(0, Math.max(available - 1, 0))}…` : left;
  const spaces = Math.max(RECEIPT_WIDTH - right.length - trimmedLeft.length, 1);
  return `${trimmedLeft}${' '.repeat(spaces)}${right}`;
};

const centerText = (text = '') => {
  if (!text) return ''.padEnd(RECEIPT_WIDTH, ' ');
  const trimmed = text.length > RECEIPT_WIDTH ? text.slice(0, RECEIPT_WIDTH) : text;
  const margin = Math.floor((RECEIPT_WIDTH - trimmed.length) / 2);
  return `${' '.repeat(Math.max(margin, 0))}${trimmed}`;
};

const buildReceipt = bill => {
  log('Formatting receipt', {
    storeName: bill.storeName,
    items: Array.isArray(bill.items) ? bill.items.length : 0
  });
  const items = Array.isArray(bill.items) ? bill.items : [];
  const subtotal =
    typeof bill.subtotal === 'number'
      ? bill.subtotal
      : items.reduce((sum, item) => sum + item.qty * item.price, 0);
  const tax =
    typeof bill.tax === 'number' ? bill.tax : parseFloat((subtotal * 0.0825).toFixed(2));
  const total =
    typeof bill.total === 'number' ? bill.total : parseFloat((subtotal + tax).toFixed(2));

  const lines = [];
  lines.push(centerText((bill.storeName || 'Demo Store').toUpperCase()));
  if (bill.branch) lines.push(centerText(bill.branch));
  lines.push('-'.repeat(RECEIPT_WIDTH));
  lines.push(`Cashier: ${bill.cashier || 'N/A'}`);
  lines.push(`Date: ${new Date(bill.timestamp || Date.now()).toLocaleString()}`);
  lines.push('-'.repeat(RECEIPT_WIDTH));
  lines.push(padLine('Item', 'Total'));

  items.forEach(item => {
    const total = money(item.qty * item.price);
    lines.push(padLine(`${item.qty} x ${item.name}`, total));
  });

  lines.push('-'.repeat(RECEIPT_WIDTH));
  lines.push(padLine('Subtotal', money(subtotal)));
  lines.push(padLine('Tax', money(tax)));
  lines.push(padLine('TOTAL', money(total)));
  if (bill.paymentMethod) {
    lines.push(padLine('Paid via', bill.paymentMethod));
  }
  lines.push('-'.repeat(RECEIPT_WIDTH));
  if (bill.footer) lines.push(centerText(bill.footer));
  lines.push('');

  const humanReadable = lines.join('\n');
  const rawCommands = `\x1B\x40${humanReadable}\n\n\x1D\x56\x00`;
  log('Receipt formatting complete', {
    lines: lines.length
  });
  return { humanReadable, rawCommands };
};

const createSampleBill = () => {
  log('Generating built-in sample bill data.');
  const items = [
    { name: 'Espresso (12oz)', qty: 1, price: 3.25 },
    { name: 'Breakfast Sandwich', qty: 1, price: 5.95 },
    { name: 'Blueberry Muffin', qty: 2, price: 2.1 },
    { name: 'Bottled Water', qty: 1, price: 1.25 }
  ];

  const subtotal = items.reduce((sum, item) => sum + item.qty * item.price, 0);
  const taxRate = 0.0825;
  const tax = parseFloat((subtotal * taxRate).toFixed(2));
  const total = parseFloat((subtotal + tax).toFixed(2));

  return {
    documentName: `POS-BILL-${Date.now()}`,
    timestamp: new Date().toISOString(),
    storeName: 'POS Lab',
    branch: 'Kiosk #01',
    cashier: 'Demo Cashier',
    paymentMethod: 'CARD',
    footer: 'Thank you for shopping with us!',
    items,
    subtotal: parseFloat(subtotal.toFixed(2)),
    tax,
    total
  };
};

app.get('/sample-bill', (req, res) => {
  log('GET /sample-bill - returning demo payload.');
  res.json(createSampleBill());
});

app.get('/printers', (req, res) => {
  log('GET /printers - listing all enrolled printers');
  res.json(Array.from(printers.values()));
});

app.post('/printers/enroll', (req, res) => {
  const { printerId, kioskUUID } = req.body;
  if (!printerId) {
    return res.status(400).json({ message: 'printerId is required' });
  }
  const record = printers.get(printerId) || { printerId };
  record.status = 'enrolled';
  record.kioskUUID = kioskUUID || record.kioskUUID || null;
  record.templateId = record.templateId || null;
  record.displayName = record.displayName || null;
  record.updatedAt = new Date().toISOString();
  printers.set(printerId, record);
  log('Printer enrolled/updated', record);
  res.json(record);
});

app.put('/printers/:printerId/activate', (req, res) => {
  const { printerId } = req.params;
  const { templateId, displayName } = req.body;
  const record = printers.get(printerId);
  if (!record) {
    return res.status(404).json({ message: 'Printer not found' });
  }
  if (!templateId || !displayName) {
    return res.status(400).json({ message: 'templateId and displayName are required' });
  }
  record.templateId = templateId;
  record.displayName = displayName;
  record.status = 'active';
  record.updatedAt = new Date().toISOString();
  printers.set(printerId, record);
  log('Printer activated', record);
  res.json(record);
});

app.post('/payments/receipt', (req, res) => {
  const { paymentId, order } = req.body;
  log('POST /payments/receipt - payload received', {
    paymentId,
    hasOrder: Boolean(order)
  });
  const bill = order && Array.isArray(order.items) ? order : createSampleBill();
  log('Building receipt with', {
    documentName: bill.documentName,
    items: bill.items.length
  });
  const receipt = buildReceipt(bill);
  const documentName = bill.documentName || `POS-BILL-${Date.now()}`;

  log('Receipt ready:', {
    paymentId: paymentId || 'N/A',
    documentName
  });
  console.log(receipt.humanReadable);

  res.json({
    documentName,
    receiptText: receipt.humanReadable,
    printerCommands: receipt.rawCommands
  });
});

app.post('/print', (req, res) => {
  const { documentName, printerName, content } = req.body;
  log('POST /print - logging print request', {
    documentName: documentName || 'N/A',
    printerName: printerName || 'User Prompt'
  });
  console.log(content || '<empty>');
  res.status(200).json({ message: 'Print job data received successfully!' });
});

app.post('/printjobs', (req, res) => {
  const { orderId, templateId, uuid } = req.body;
  log('POST /printjobs - incoming payment print request', {
    orderId,
    templateId,
    uuid
  });
  if (!orderId || !templateId) {
    return res.status(400).json({ message: 'orderId and templateId are required' });
  }
  const target = Array.from(printers.values()).find(
    printer =>
      printer.status === 'active' &&
      printer.templateId === templateId &&
      (!uuid || printer.kioskUUID === uuid)
  );
  if (!target) {
    return res.status(404).json({ message: 'No active printer mapped to templateId/uuid' });
  }
  const bill = createSampleBill();
  bill.documentName = `ORDER-${orderId}`;
  const receipt = buildReceipt(bill);
  log('Prepared receipt for order', { orderId, printer: target.printerId });
  res.json({
    documentName: bill.documentName,
    printerId: target.printerId,
    printerDisplayName: target.displayName || target.printerId,
    printerCommands: receipt.rawCommands,
    receiptText: receipt.humanReadable
  });
});

app.listen(port, () => {
  log(`Server running at http://localhost:${port}`);
});
