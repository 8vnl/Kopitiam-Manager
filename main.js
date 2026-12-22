const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const file = () => path.join(app.getPath('userData'), 'resto-data.json');
const csvDirectory = () => path.join(app.getPath('userData'), 'resto-manager-csv');
let saveQueue = Promise.resolve();

function makeCsvExports(data) {
  const byName = (a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), 'id', { sensitivity: 'base' });
  const sheets = [
    {
      name: 'Sales',
      rows: [
        ['Sale ID', 'Date', 'Time', 'Type', 'Reference', 'Payment method', 'Total'],
        ...(data.sales || []).map((bill) => [
          bill.id,
          bill.day,
          new Date(bill.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          bill.kind === 'takeaway' ? 'Takeaway' : 'Dine-in',
          bill.table,
          bill.paymentMethod === 'qr'
            ? 'QR payment'
            : bill.paymentMethod === 'cash'
              ? 'Cash'
              : bill.paymentMethod === 'mixed'
                ? 'Mixed payment'
                : 'Not recorded',
          Number(bill.total) || 0,
        ]),
      ],
    },
    {
      name: 'Expenses',
      rows: [
        ['Expense ID', 'Date', 'Description', 'Amount'],
        ...(data.expenses || []).map((expense) => [
          expense.id,
          expense.date,
          expense.description,
          Number(expense.amount) || 0,
        ]),
      ],
    },
    {
      name: 'Sale Items',
      rows: [
        ['Sale ID', 'Date', 'Type', 'Reference', 'Payment method', 'Seat', 'Item', 'Quantity', 'Unit price', 'Extra per item', 'Line total'],
        ...(data.sales || []).flatMap((bill) =>
          (bill.seats || []).flatMap((seat) =>
            (seat.orders || []).map((item) => [
              bill.id,
              bill.day,
              bill.kind === 'takeaway' ? 'Takeaway' : 'Dine-in',
              bill.table,
              seat.paymentMethod === 'qr'
                ? 'QR payment'
                : seat.paymentMethod === 'cash'
                  ? 'Cash'
                  : bill.paymentMethod === 'qr'
                    ? 'QR payment'
                    : bill.paymentMethod === 'cash'
                      ? 'Cash'
                      : bill.paymentMethod === 'mixed'
                        ? 'Mixed payment'
                        : 'Not recorded',
              seat.n,
              item.name,
              Number(item.qty) || 0,
              Number(item.price) || 0,
              Number(item.extra) || 0,
              ((Number(item.price) || 0) + (Number(item.extra) || 0)) * (Number(item.qty) || 0),
            ]),
          ),
        ),
      ],
    },
    {
      name: 'Menu',
      rows: [
        ['Category', 'Item', 'Price'],
        ...(data.categories || []).slice().sort(byName).flatMap((category) =>
          (category.items || []).slice().sort(byName).map((item) => [category.name, item.name, Number(item.price) || 0]),
        ),
      ],
    },
    {
      name: 'Open Orders',
      rows: [
        ['Type', 'Reference', 'Date', 'Seat', 'Payment timing', 'Payment method', 'Item', 'Quantity', 'Unit price', 'Extra per item', 'Line total'],
        ...(data.tables || []).flatMap((table) =>
          (table.seats || []).flatMap((seat, index) =>
            (seat.orders || []).map((item) => [
              'Dine-in',
              table.name,
              table.orderDay || '',
              index + 1,
              'At checkout',
              seat.paymentMethod === 'qr'
                ? 'QR payment'
                : seat.paymentMethod === 'cash'
                  ? 'Cash'
                  : table.paymentMethod === 'qr'
                    ? 'QR payment'
                    : 'Cash',
              item.name,
              Number(item.qty) || 0,
              Number(item.price) || 0,
              Number(item.extra) || 0,
              ((Number(item.price) || 0) + (Number(item.extra) || 0)) * (Number(item.qty) || 0),
            ]),
          ),
        ),
        ...(data.takeaways || []).flatMap((order) =>
          (order.orders || []).map((item) => [
            'Takeaway',
            `#${order.no}${order.name ? ` · ${order.name}` : ''}`,
            order.day || '',
            1,
            order.timing === 'now' ? 'Pay now' : 'Pay at pickup',
            order.paymentMethod === 'qr' ? 'QR payment' : 'Cash',
            item.name,
            Number(item.qty) || 0,
            Number(item.price) || 0,
            Number(item.extra) || 0,
            ((Number(item.price) || 0) + (Number(item.extra) || 0)) * (Number(item.qty) || 0),
          ]),
        ),
      ],
    },
  ];
  const csvCell = (value) => {
    let text = String(value ?? '');
    if (typeof value !== 'number' && /^[\t\r\n ]*[=+\-@]/.test(text))
      text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return sheets.map(({ name, rows }) => ({
    filename: `${name}.csv`,
    contents: `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`,
  }));
}

ipcMain.handle('load', () => {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; }
});
ipcMain.handle('save', async (_, data) => {
  const contents = JSON.stringify(data, null, 2);
  const write = saveQueue.then(async () => {
    await fs.promises.writeFile(file(), contents, 'utf8');
    const directory = csvDirectory();
    const temporaryFiles = [];
    try {
      await fs.promises.mkdir(directory, { recursive: true });
      for (const csv of makeCsvExports(data)) {
        const destination = path.join(directory, csv.filename);
        const temporary = `${destination}.${process.pid}.tmp`;
        temporaryFiles.push(temporary);
        await fs.promises.writeFile(temporary, csv.contents, 'utf8');
        await fs.promises.rename(temporary, destination);
      }
    } catch (error) {
      await Promise.all(temporaryFiles.map((temporary) => fs.promises.unlink(temporary).catch(() => {})));
      throw new Error(`Restaurant data was saved, but the CSV exports could not be updated: ${error.message}`);
    }
  });
  saveQueue = write.catch(() => {});
  await write;
  return true;
});
ipcMain.handle('open-csv-folder', async () => {
  await saveQueue;
  const directory = csvDirectory();
  await fs.promises.access(directory);
  const error = await shell.openPath(directory);
  if (error) throw new Error(error);
  return true;
});
const restoreWindowFocus = (win) => {
  if (win && !win.isDestroyed()) {
    win.focus();
    win.webContents.focus();
  }
};
ipcMain.handle('confirm', async (event, message) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  try {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['OK', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      message
    });
    return response === 0;
  } finally {
    restoreWindowFocus(win);
  }
});
ipcMain.handle('notify', async (event, message, type = 'info') => {
  const win = BrowserWindow.fromWebContents(event.sender);
  try {
    await dialog.showMessageBox(win, {
      type: type === 'error' ? 'error' : 'info',
      buttons: ['OK'],
      message
    });
  } finally {
    restoreWindowFocus(win);
  }
});
ipcMain.handle('export-backup', async (event, data) => {
  const date = new Date().toISOString().slice(0, 10);
  const win = BrowserWindow.fromWebContents(event.sender);
  let result;
  try {
    result = await dialog.showSaveDialog(win, {
      title: 'Export restaurant backup',
      defaultPath: `meja-backup-${date}.json`,
      filters: [{ name: 'JSON backup', extensions: ['json'] }]
    });
  } finally {
    restoreWindowFocus(win);
  }
  const { canceled, filePath } = result;
  if (canceled || !filePath) return { canceled: true };

  await fs.promises.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
  return { canceled: false, filePath };
});
ipcMain.handle('import-backup', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const backupDirectory = path.join(app.getPath('userData'), 'payment-backups');
  let result;
  try {
    result = await dialog.showOpenDialog(win, {
      title: 'Import restaurant backup',
      properties: ['openFile'],
      defaultPath: fs.existsSync(backupDirectory) ? backupDirectory : app.getPath('userData'),
      filters: [{ name: 'JSON backup', extensions: ['json'] }]
    });
  } finally {
    restoreWindowFocus(win);
  }
  if (result.canceled || !result.filePaths.length) return { canceled: true };
  const data = JSON.parse(await fs.promises.readFile(result.filePaths[0], 'utf8'));
  return { canceled: false, data };
});
ipcMain.handle('backup-payment', async (_, data) => {
  await saveQueue;
  const directory = path.join(app.getPath('userData'), 'payment-backups');
  await fs.promises.mkdir(directory, { recursive: true });
  const filename = `payment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`;
  await fs.promises.writeFile(
    path.join(directory, filename),
    JSON.stringify(data, null, 2),
    'utf8'
  );
  return true;
});
ipcMain.handle('export-report', async (event, report) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const date = String(report.day || new Date().toISOString().slice(0, 10));
  const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const money = (value) => `Rp ${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;
  const bills = Array.isArray(report.bills) ? report.bills : [];
  const revenue = bills.reduce((sum, bill) => sum + (Number(bill.total) || 0), 0);
  const dineIn = bills.filter((bill) => bill.kind !== 'takeaway')
    .reduce((sum, bill) => sum + (Number(bill.total) || 0), 0);
  const takeaway = revenue - dineIn;
  const itemTotals = new Map();
  for (const bill of bills) {
    for (const seat of bill.seats || []) {
      for (const item of seat.orders || []) {
        const current = itemTotals.get(item.name) || { quantity: 0, revenue: 0 };
        current.quantity += Number(item.qty) || 0;
        current.revenue += ((Number(item.price) || 0) + (Number(item.extra) || 0)) * (Number(item.qty) || 0);
        itemTotals.set(item.name, current);
      }
    }
  }
  const currency = (value) => money(value);
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{font:12px Arial,sans-serif;color:#1c2926;margin:0;padding:34px}
    h1{font-size:24px;margin:0 0 4px}p{color:#71807c;margin:0 0 24px}
    .stats{display:flex;gap:12px;margin-bottom:24px}.stat{flex:1;background:#f2f6f4;padding:14px;border-radius:8px}
    .stat small{display:block;color:#71807c;margin-bottom:6px}.stat b{font-size:16px}
    h2{font-size:15px;margin:22px 0 8px}table{width:100%;border-collapse:collapse}
    th,td{text-align:left;padding:8px;border-bottom:1px solid #e4eae7}th{background:#f2f6f4}
    td:last-child,th:last-child{text-align:right}.muted{color:#71807c}
  </style></head><body>
    <h1>Daily Sales Report</h1><p>${safe(new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</p>
    <div class="stats"><div class="stat"><small>Total sales</small><b>${currency(revenue)}</b></div>
    <div class="stat"><small>Dine-in</small><b>${currency(dineIn)}</b></div><div class="stat"><small>Takeaway</small><b>${currency(takeaway)}</b></div>
    <div class="stat"><small>Paid bills</small><b>${bills.length}</b></div></div>
    <h2>Items sold</h2><table><thead><tr><th>Item</th><th>Quantity</th><th>Revenue</th></tr></thead><tbody>
      ${Array.from(itemTotals, ([name, totals]) => `<tr><td>${safe(name)}</td><td>${totals.quantity}</td><td>${currency(totals.revenue)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No items sold</td></tr>'}
    </tbody></table>
    <h2>Paid bills</h2><table><thead><tr><th>Time</th><th>Bill</th><th>Type</th><th>Payment</th><th>Total</th></tr></thead><tbody>
      ${bills.map((bill) => `<tr><td>${safe(new Date(bill.ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}</td><td>${safe(bill.table)}</td><td>${bill.kind === 'takeaway' ? 'Takeaway' : 'Dine-in'}</td><td>${bill.paymentMethod === 'qr' ? 'QR payment' : bill.paymentMethod === 'cash' ? 'Cash' : bill.paymentMethod === 'mixed' ? 'Mixed payment' : 'Not recorded'}</td><td>${currency(bill.total)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No bills for this day</td></tr>'}
    </tbody></table>
  </body></html>`;
  let result;
  try {
    result = await dialog.showSaveDialog(win, {
      title: 'Export daily sales report',
      defaultPath: `meja-daily-report-${date}.pdf`,
      filters: [{ name: 'PDF report', extensions: ['pdf'] }]
    });
  } finally {
    restoreWindowFocus(win);
  }
  if (result.canceled || !result.filePath) return { canceled: true };
  const pdfWindow = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true } });
  try {
    await pdfWindow.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(html).toString('base64')}`);
    const pdf = await pdfWindow.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
    await fs.promises.writeFile(result.filePath, pdf);
  } finally {
    if (!pdfWindow.isDestroyed()) pdfWindow.close();
  }
  return { canceled: false, filePath: result.filePath };
});

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640,
    title: 'Resto Manager',
    backgroundColor: '#f4f7f5',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      webviewTag: true
    }
  });
  const isYouTubeUrl = (value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' &&
        (url.hostname === 'youtube.com' || url.hostname.endsWith('.youtube.com'));
    } catch {
      return false;
    }
  };
  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    if (!isYouTubeUrl(params.src)) {
      event.preventDefault();
      return;
    }
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.webSecurity = true;
    webPreferences.allowRunningInsecureContent = false;
  });
  win.webContents.on('did-attach-webview', (_, webContents) => {
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const preventExternalNavigation = (event, url) => {
      if (!isYouTubeUrl(url)) event.preventDefault();
    };
    webContents.on('will-navigate', preventExternalNavigation);
    webContents.on('will-redirect', preventExternalNavigation);
  });
  win.setMenuBarVisibility(false);
  win.loadFile('renderer/index.html');
});
app.on('window-all-closed', () => app.quit());
