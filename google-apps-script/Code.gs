/**
 * Expense Tracker — Google Apps Script Backend
 *
 * How to set up:
 * 1. Create a new Google Sheet (or open an existing one).
 * 2. Go to Extensions -> Apps Script.
 * 3. Replace any existing code with this entire file.
 * 4. Change API_SECRET below to your own private passphrase (keep it secret!).
 * 5. Click Save, then click Deploy -> New deployment -> Web app.
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 6. Copy the Web app URL and paste it + your API_SECRET into the app's Settings tab.
 */

// ================= CONFIGURATION =================
const API_SECRET = 'CHANGE_ME_TO_A_SECRET_PASSPHRASE';

const SHEET_NAMES = {
  EXPENSES: 'Expenses',
  CATEGORIES: 'Categories',
  PAYMENT_METHODS: 'Payment Methods',
};

const DEFAULT_CATEGORIES = [
  'Groceries',
  'Dining Out',
  'Coffee',
  'Transport',
  'Housing',
  'Utilities',
  'Shopping',
  'Travel',
  'Health',
  'Entertainment',
  'Subscriptions',
];

const DEFAULT_PAYMENT_METHODS = [
  'Credit Card',
  'Debit Card',
  'Apple Pay',
  'Cash',
  'Bank Transfer',
];

const RECENT_LIMIT = 20;
// =================================================

/**
 * Optional: Run this once from the Apps Script editor to pre-create
 * the tabs and default lists. (The web app also calls this automatically.)
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheetsExist_(ss);
}

/**
 * Handles GET requests: returns categories, payment methods, recent entries,
 * and the most recently used currency.
 */
function doGet(e) {
  try {
    const token = (e && e.parameter && e.parameter.token) || '';
    if (!isAuthorized_(token)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized: invalid secret token.' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureSheetsExist_(ss);

    return jsonResponse_(buildStatePayload_(ss));
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/**
 * Handles POST requests: logs a new expense and optionally appends new
 * custom categories or payment methods to their respective tabs.
 *
 * Note: The frontend sends Content-Type: text/plain to avoid CORS preflight
 * issues with Google Apps Script.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    const raw = (e && e.postData && e.postData.contents) || '{}';
    const payload = JSON.parse(raw);

    if (!isAuthorized_(payload.token)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized: invalid secret token.' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureSheetsExist_(ss);

    if (payload.action === 'add') {
      const result = addExpense_(ss, payload.entry || {});
      const state = buildStatePayload_(ss);
      state.added = result.added;
      state.duplicate = result.duplicate;
      return jsonResponse_(state);
    }

    return jsonResponse_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {
      // Ignore if lock was not acquired
    }
  }
}

function isAuthorized_(token) {
  if (!API_SECRET || API_SECRET === 'CHANGE_ME_TO_A_SECRET_PASSPHRASE') {
    // Allow testing even before changing default, or require exact match
    return String(token || '') === String(API_SECRET);
  }
  return String(token || '') === String(API_SECRET);
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function ensureSheetsExist_(ss) {
  // 1. Expenses tab
  let expensesSheet = ss.getSheetByName(SHEET_NAMES.EXPENSES);
  if (!expensesSheet) {
    // If default "Sheet1" is completely empty, rename it instead of leaving an extra blank tab
    const firstSheet = ss.getSheets()[0];
    if (firstSheet && firstSheet.getName() === 'Sheet1' && firstSheet.getLastRow() === 0) {
      firstSheet.setName(SHEET_NAMES.EXPENSES);
      expensesSheet = firstSheet;
    } else {
      expensesSheet = ss.insertSheet(SHEET_NAMES.EXPENSES);
    }
  }
  if (expensesSheet.getLastRow() === 0) {
    expensesSheet.appendRow([
      'Timestamp',
      'Date',
      'Currency',
      'Amount',
      'Category',
      'Payment Method',
      'Notes',
      'Logged By',
      'Client ID',
    ]);
    expensesSheet.setFrozenRows(1);
    expensesSheet.getRange(1, 1, 1, 9).setFontWeight('bold');
  }

  // 2. Categories tab
  let catSheet = ss.getSheetByName(SHEET_NAMES.CATEGORIES);
  if (!catSheet) {
    catSheet = ss.insertSheet(SHEET_NAMES.CATEGORIES);
  }
  if (catSheet.getLastRow() === 0) {
    catSheet.appendRow(['Category']);
    catSheet.setFrozenRows(1);
    catSheet.getRange(1, 1).setFontWeight('bold');
    const rows = DEFAULT_CATEGORIES.map(function (c) {
      return [c];
    });
    catSheet.getRange(2, 1, rows.length, 1).setValues(rows);
  }

  // 3. Payment Methods tab
  let pmSheet = ss.getSheetByName(SHEET_NAMES.PAYMENT_METHODS);
  if (!pmSheet) {
    pmSheet = ss.insertSheet(SHEET_NAMES.PAYMENT_METHODS);
  }
  if (pmSheet.getLastRow() === 0) {
    pmSheet.appendRow(['Payment Method']);
    pmSheet.setFrozenRows(1);
    pmSheet.getRange(1, 1).setFontWeight('bold');
    const rows = DEFAULT_PAYMENT_METHODS.map(function (p) {
      return [p];
    });
    pmSheet.getRange(2, 1, rows.length, 1).setValues(rows);
  }
}

function getListValues_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  const seen = {};
  const result = [];
  for (var i = 0; i < values.length; i++) {
    var val = String(values[i][0] || '').trim();
    if (!val) continue;
    var key = val.toLowerCase();
    if (!seen[key]) {
      seen[key] = true;
      result.push(val);
    }
  }
  return result;
}

function appendUniqueToList_(sheet, value) {
  const clean = String(value || '').trim();
  if (!clean) return;
  const existing = getListValues_(sheet);
  const lower = clean.toLowerCase();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].toLowerCase() === lower) {
      return;
    }
  }
  sheet.appendRow([clean]);
}

function addExpense_(ss, entry) {
  const expensesSheet = ss.getSheetByName(SHEET_NAMES.EXPENSES);
  const clientId = String(entry.id || '').trim();

  // Deduplication check against recent rows (prevents double-logging on flaky mobile networks)
  if (clientId) {
    const lastRow = expensesSheet.getLastRow();
    if (lastRow >= 2) {
      const checkCount = Math.min(lastRow - 1, 50);
      const startRow = lastRow - checkCount + 1;
      const ids = expensesSheet.getRange(startRow, 9, checkCount, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0] || '').trim() === clientId) {
          return { added: false, duplicate: true };
        }
      }
    }
  }

  const dateStr = String(entry.date || '').trim();
  const currency = String(entry.currency || 'USD').trim().toUpperCase();
  const amount = Number(entry.amount);
  const category = String(entry.category || '').trim();
  const paymentMethod = String(entry.paymentMethod || '').trim();
  const notes = String(entry.notes || '').trim();
  const loggedBy = String(entry.loggedBy || '').trim();
  const timestamp = entry.clientTimestamp ? new Date(entry.clientTimestamp) : new Date();

  if (!dateStr || isNaN(amount) || amount <= 0 || !category || !paymentMethod) {
    throw new Error('Missing or invalid required fields.');
  }

  expensesSheet.appendRow([
    timestamp,
    dateStr,
    currency,
    amount,
    category,
    paymentMethod,
    notes,
    loggedBy,
    clientId,
  ]);

  // Format date cell cleanly as plain YYYY-MM-DD text so Sheets doesn't shift timezones
  const newRow = expensesSheet.getLastRow();
  expensesSheet.getRange(newRow, 2).setNumberFormat('yyyy-mm-dd');
  expensesSheet.getRange(newRow, 4).setNumberFormat('#,##0.00');

  // Auto-save custom "Other" Category / Payment Method back to their tabs
  if (entry.isCustomCategory) {
    appendUniqueToList_(ss.getSheetByName(SHEET_NAMES.CATEGORIES), category);
  }
  if (entry.isCustomPaymentMethod) {
    appendUniqueToList_(ss.getSheetByName(SHEET_NAMES.PAYMENT_METHODS), paymentMethod);
  }

  return { added: true, duplicate: false };
}

function buildStatePayload_(ss) {
  const categories = getListValues_(ss.getSheetByName(SHEET_NAMES.CATEGORIES));
  const paymentMethods = getListValues_(ss.getSheetByName(SHEET_NAMES.PAYMENT_METHODS));
  const expensesSheet = ss.getSheetByName(SHEET_NAMES.EXPENSES);

  const recent = [];
  let lastCurrency = 'USD';
  const lastRow = expensesSheet.getLastRow();

  if (lastRow >= 2) {
    const count = Math.min(lastRow - 1, RECENT_LIMIT);
    const startRow = lastRow - count + 1;
    const rows = expensesSheet.getRange(startRow, 1, count, 9).getValues();
    const tz = ss.getSpreadsheetTimeZone() || 'UTC';

    for (var i = rows.length - 1; i >= 0; i--) {
      var r = rows[i];
      var rawDate = r[1];
      var formattedDate = '';
      if (rawDate instanceof Date) {
        formattedDate = Utilities.formatDate(rawDate, tz, 'yyyy-MM-dd');
      } else {
        formattedDate = String(rawDate || '').trim();
      }

      var cur = String(r[2] || 'USD').trim().toUpperCase();
      if (i === rows.length - 1 && cur) {
        lastCurrency = cur;
      }

      recent.push({
        id: String(r[8] || '') || 'row-' + (startRow + i),
        timestamp: r[0] instanceof Date ? r[0].toISOString() : String(r[0] || ''),
        date: formattedDate,
        currency: cur,
        amount: Number(r[3]) || 0,
        category: String(r[4] || ''),
        paymentMethod: String(r[5] || ''),
        notes: String(r[6] || ''),
        loggedBy: String(r[7] || ''),
      });
    }
  }

  return {
    ok: true,
    categories: categories,
    paymentMethods: paymentMethods,
    recent: recent,
    lastCurrency: lastCurrency,
  };
}
