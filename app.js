(() => {
  'use strict';

  const OTHER_VALUE = '__OTHER__';

  const COMMON_CURRENCIES = [
    'USD',
    'EUR',
    'GBP',
    'CAD',
    'AUD',
    'JPY',
    'CHF',
    'MXN',
    'INR',
    'SGD',
    'NZD',
    'HKD',
    'KRW',
    'BRL',
  ];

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

  const STORAGE_KEYS = {
    SETTINGS: 'exp_settings_v1',
    CACHE: 'exp_cache_v1',
    QUEUE: 'exp_queue_v1',
    LAST_CURRENCY: 'exp_last_currency_v1',
    CUSTOM_CURRENCIES: 'exp_custom_currencies_v1',
  };

  // ================= STATE =================
  let settings = loadJSON(STORAGE_KEYS.SETTINGS, {
    scriptUrl: '',
    secretToken: '',
    loggedBy: '',
  });

  let cache = loadJSON(STORAGE_KEYS.CACHE, {
    categories: DEFAULT_CATEGORIES.slice(),
    paymentMethods: DEFAULT_PAYMENT_METHODS.slice(),
    recent: [],
    lastSyncedAt: null,
  });

  let queue = loadJSON(STORAGE_KEYS.QUEUE, []);
  let lastCurrency = localStorage.getItem(STORAGE_KEYS.LAST_CURRENCY) || 'USD';
  let customCurrencies = loadJSON(STORAGE_KEYS.CUSTOM_CURRENCIES, []);

  let isSyncing = false;
  let dateTouchedByUser = false;
  let lastAutoDate = getTodayLocal();
  let toastTimer = null;

  // ================= DOM REFS =================
  const el = {
    headerTitle: document.getElementById('headerTitle'),
    statusPill: document.getElementById('statusPill'),
    statusText: document.getElementById('statusText'),
    setupBanner: document.getElementById('setupBanner'),
    openSettingsFromBanner: document.getElementById('openSettingsFromBanner'),
    toast: document.getElementById('toast'),

    // Views & Tabs
    views: {
      add: document.getElementById('view-add'),
      recent: document.getElementById('view-recent'),
      settings: document.getElementById('view-settings'),
    },
    tabBtns: Array.from(document.querySelectorAll('.tab-btn')),
    queueBadge: document.getElementById('queueBadge'),

    // Add Form
    expenseForm: document.getElementById('expenseForm'),
    currencySelect: document.getElementById('currencySelect'),
    currencyOtherWrap: document.getElementById('currencyOtherWrap'),
    currencyOtherInput: document.getElementById('currencyOtherInput'),
    amountInput: document.getElementById('amountInput'),
    dateInput: document.getElementById('dateInput'),
    categorySelect: document.getElementById('categorySelect'),
    categoryOtherWrap: document.getElementById('categoryOtherWrap'),
    categoryOtherInput: document.getElementById('categoryOtherInput'),
    paymentSelect: document.getElementById('paymentSelect'),
    paymentOtherWrap: document.getElementById('paymentOtherWrap'),
    paymentOtherInput: document.getElementById('paymentOtherInput'),
    notesInput: document.getElementById('notesInput'),
    submitBtn: document.getElementById('submitBtn'),
    submitBtnText: document.getElementById('submitBtnText'),

    // Recent View
    queuedSection: document.getElementById('queuedSection'),
    queuedList: document.getElementById('queuedList'),
    syncQueueBtn: document.getElementById('syncQueueBtn'),
    recentList: document.getElementById('recentList'),
    recentEmpty: document.getElementById('recentEmpty'),
    refreshRecentBtn: document.getElementById('refreshRecentBtn'),

    // Settings View
    settingsForm: document.getElementById('settingsForm'),
    scriptUrlInput: document.getElementById('scriptUrlInput'),
    secretTokenInput: document.getElementById('secretTokenInput'),
    loggedByInput: document.getElementById('loggedByInput'),
    saveSettingsBtn: document.getElementById('saveSettingsBtn'),
    refreshListsBtn: document.getElementById('refreshListsBtn'),
    shareSetupBtn: document.getElementById('shareSetupBtn'),
  };

  // ================= UTILITIES =================
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function getTodayLocal() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'exp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  }

  function isConfigured() {
    return Boolean(settings.scriptUrl && settings.scriptUrl.trim());
  }

  function parseAmount(raw) {
    let cleaned = String(raw || '').trim().replace(/[^\d.,]/g, '');
    if (!cleaned) return NaN;
    // Handle comma as decimal separator when no period is present (e.g. "12,50")
    if (cleaned.includes(',') && !cleaned.includes('.')) {
      const parts = cleaned.split(',');
      if (parts.length === 2 && parts[1].length <= 2) {
        cleaned = parts[0] + '.' + parts[1];
      } else {
        cleaned = cleaned.replace(/,/g, '');
      }
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
    const num = Number(cleaned);
    return Number.isFinite(num) ? Math.round(num * 100) / 100 : NaN;
  }

  function formatAmount(num) {
    const n = Number(num);
    if (!Number.isFinite(n)) return '0.00';
    return n.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function showToast(message, isError = false) {
    el.toast.textContent = message;
    el.toast.classList.toggle('error', Boolean(isError));
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.remove('show');
    }, 2800);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function addUniqueInsensitive(list, value) {
    const clean = String(value || '').trim();
    if (!clean) return list;
    const exists = list.some((item) => item.toLowerCase() === clean.toLowerCase());
    return exists ? list : [...list, clean];
  }

  // ================= PARTNER SETUP LINK =================
  function checkSetupHash() {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#setup=')) return false;

    try {
      const encoded = hash.slice('#setup='.length);
      const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const jsonStr = decodeURIComponent(escape(atob(b64)));
      const data = JSON.parse(jsonStr);

      if (data && data.u) {
        settings.scriptUrl = String(data.u).trim();
        settings.secretToken = String(data.t || '').trim();
        saveJSON(STORAGE_KEYS.SETTINGS, settings);

        // Remove secret from URL bar immediately
        history.replaceState(null, '', window.location.pathname + window.location.search);
        populateSettingsForm();
        switchTab('settings');
        showToast('Sheet link imported! Enter your name and tap Save.');
        return true;
      }
    } catch (_) {
      showToast('Invalid setup link.', true);
    }
    return false;
  }

  async function copyPartnerSetupLink() {
    const url = el.scriptUrlInput.value.trim() || settings.scriptUrl;
    const token = el.secretTokenInput.value.trim() || settings.secretToken;

    if (!url) {
      showToast('Enter your Apps Script URL first.', true);
      return;
    }

    const payload = JSON.stringify({ u: url, t: token });
    const b64 = btoa(unescape(encodeURIComponent(payload)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const shareUrl = `${window.location.origin}${window.location.pathname}#setup=${b64}`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Expenses App Setup',
          text: 'Open this link in Safari to connect our shared Expenses Sheet:',
          url: shareUrl,
        });
        return;
      }
    } catch (err) {
      // If user dismissed native share sheet, don't show error
      if (err && err.name === 'AbortError') return;
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Partner setup link copied!');
    } catch (_) {
      window.prompt('Copy this setup link and send it to your partner:', shareUrl);
    }
  }

  // ================= RENDERING =================
  function renderCurrencies(selectedCode) {
    const merged = [...COMMON_CURRENCIES];
    for (const c of customCurrencies) {
      if (!merged.includes(c)) merged.push(c);
    }
    const target = (selectedCode || lastCurrency || 'USD').toUpperCase();
    if (target && target !== OTHER_VALUE && !merged.includes(target)) {
      merged.push(target);
    }

    el.currencySelect.innerHTML = '';
    for (const code of merged) {
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = code;
      el.currencySelect.appendChild(opt);
    }
    const otherOpt = document.createElement('option');
    otherOpt.value = OTHER_VALUE;
    otherOpt.textContent = 'Other…';
    el.currencySelect.appendChild(otherOpt);

    el.currencySelect.value = merged.includes(target) ? target : 'USD';
    toggleOtherInput(el.currencySelect, el.currencyOtherWrap, el.currencyOtherInput, false);
  }

  function renderSelectOptions(selectEl, items, placeholder, preserveValue) {
    const previous = preserveValue !== undefined ? preserveValue : selectEl.value;
    selectEl.innerHTML = '';

    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = placeholder;
    ph.disabled = true;
    selectEl.appendChild(ph);

    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = item;
      opt.textContent = item;
      selectEl.appendChild(opt);
    }

    const otherOpt = document.createElement('option');
    otherOpt.value = OTHER_VALUE;
    otherOpt.textContent = 'Other…';
    selectEl.appendChild(otherOpt);

    if (previous && (items.includes(previous) || previous === OTHER_VALUE)) {
      selectEl.value = previous;
    } else {
      selectEl.value = '';
    }
  }

  function renderDropdowns(preserveSelection = true) {
    renderSelectOptions(
      el.categorySelect,
      cache.categories,
      'Select category…',
      preserveSelection ? el.categorySelect.value : ''
    );
    renderSelectOptions(
      el.paymentSelect,
      cache.paymentMethods,
      'Select payment method…',
      preserveSelection ? el.paymentSelect.value : ''
    );
  }

  function toggleOtherInput(selectEl, wrapEl, inputEl, shouldFocus = true) {
    const isOther = selectEl.value === OTHER_VALUE;
    wrapEl.classList.toggle('hidden', !isOther);
    if (isOther && shouldFocus) {
      inputEl.focus();
    }
    if (!isOther) {
      inputEl.value = '';
    }
  }

  function renderEntryItem(entry, isQueued) {
    const li = document.createElement('li');
    li.className = 'entry-item';

    const whoHtml = entry.loggedBy
      ? `<span class="entry-who">${escapeHtml(entry.loggedBy)}</span>`
      : '';
    const queuedHtml = isQueued
      ? `<span class="entry-badge">Queued</span>`
      : '';
    const notesHtml = entry.notes
      ? `<div class="entry-notes">${escapeHtml(entry.notes)}</div>`
      : '';

    li.innerHTML = `
      <div class="entry-left">
        <div class="entry-top">
          <span class="entry-category">${escapeHtml(entry.category)}</span>
          ${queuedHtml}
          ${whoHtml}
        </div>
        <div class="entry-meta">${escapeHtml(entry.date)} &middot; ${escapeHtml(entry.paymentMethod)}</div>
        ${notesHtml}
      </div>
      <div class="entry-amount">
        <span class="entry-currency">${escapeHtml(entry.currency)}</span>${formatAmount(entry.amount)}
      </div>
    `;
    return li;
  }

  function renderRecent() {
    // Queued offline items
    el.queuedList.innerHTML = '';
    if (queue.length > 0) {
      el.queuedSection.classList.remove('hidden');
      for (let i = queue.length - 1; i >= 0; i--) {
        el.queuedList.appendChild(renderEntryItem(queue[i], true));
      }
      el.queueBadge.textContent = String(queue.length);
      el.queueBadge.classList.remove('hidden');
    } else {
      el.queuedSection.classList.add('hidden');
      el.queueBadge.classList.add('hidden');
    }

    // Synced recent items
    el.recentList.innerHTML = '';
    if (cache.recent && cache.recent.length > 0) {
      el.recentEmpty.classList.add('hidden');
      for (const item of cache.recent) {
        el.recentList.appendChild(renderEntryItem(item, false));
      }
    } else {
      el.recentEmpty.classList.remove('hidden');
    }
  }

  function updateStatusUI() {
    el.setupBanner.classList.toggle('hidden', isConfigured());
    el.statusPill.className = 'status-pill';

    if (!isConfigured()) {
      el.statusPill.classList.add('setup');
      el.statusText.textContent = 'Set up';
      return;
    }

    if (isSyncing) {
      el.statusPill.classList.add('syncing');
      el.statusText.textContent = 'Syncing…';
      return;
    }

    if (queue.length > 0) {
      el.statusPill.classList.add('queued');
      el.statusText.textContent = navigator.onLine
        ? `${queue.length} pending`
        : `Offline · ${queue.length}`;
      return;
    }

    if (!navigator.onLine) {
      el.statusPill.classList.add('offline');
      el.statusText.textContent = 'Offline';
      return;
    }

    el.statusPill.classList.add('synced');
    el.statusText.textContent = 'Synced';
  }

  function populateSettingsForm() {
    el.scriptUrlInput.value = settings.scriptUrl || '';
    el.secretTokenInput.value = settings.secretToken || '';
    el.loggedByInput.value = settings.loggedBy || '';
  }

  function switchTab(tabName) {
    for (const [name, section] of Object.entries(el.views)) {
      section.classList.toggle('active', name === tabName);
    }
    for (const btn of el.tabBtns) {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    }
    const titles = { add: 'Expenses', recent: 'Recent', settings: 'Settings' };
    el.headerTitle.textContent = titles[tabName] || 'Expenses';
  }

  // ================= API & SYNC =================
  function applyServerState(data, updateCurrencyFromServer = false) {
    if (Array.isArray(data.categories) && data.categories.length > 0) {
      cache.categories = data.categories;
    }
    if (Array.isArray(data.paymentMethods) && data.paymentMethods.length > 0) {
      cache.paymentMethods = data.paymentMethods;
    }
    if (Array.isArray(data.recent)) {
      cache.recent = data.recent;
    }
    cache.lastSyncedAt = new Date().toISOString();
    saveJSON(STORAGE_KEYS.CACHE, cache);

    // If user hasn't logged locally yet, use the sheet's last currency
    if (
      updateCurrencyFromServer &&
      !localStorage.getItem(STORAGE_KEYS.LAST_CURRENCY) &&
      data.lastCurrency
    ) {
      lastCurrency = String(data.lastCurrency).toUpperCase();
      localStorage.setItem(STORAGE_KEYS.LAST_CURRENCY, lastCurrency);
      renderCurrencies(lastCurrency);
    }

    renderDropdowns(true);
    renderRecent();
  }

  async function fetchStateFromServer({ silent = false } = {}) {
    if (!isConfigured() || !navigator.onLine) {
      updateStatusUI();
      return false;
    }

    isSyncing = true;
    updateStatusUI();

    try {
      const url = new URL(settings.scriptUrl);
      url.searchParams.set('token', settings.secretToken || '');
      url.searchParams.set('t', String(Date.now()));

      const res = await fetch(url.toString(), {
        method: 'GET',
        redirect: 'follow',
      });

      if (!res.ok) {
        throw new Error(`Server returned ${res.status}`);
      }

      const data = await res.json();
      if (!data.ok) {
        throw new Error(data.error || 'Sync failed.');
      }

      applyServerState(data, true);
      if (!silent) showToast('Synced with Google Sheet');
      return true;
    } catch (err) {
      if (!silent) {
        showToast(err.message || 'Could not reach Google Sheet', true);
      }
      return false;
    } finally {
      isSyncing = false;
      updateStatusUI();
    }
  }

  async function sendEntryToServer(entry) {
    const res = await fetch(settings.scriptUrl, {
      method: 'POST',
      redirect: 'follow',
      // text/plain avoids CORS preflight OPTIONS which Google Apps Script does not support
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        token: settings.secretToken || '',
        action: 'add',
        entry,
      }),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    if (!data.ok) {
      throw new Error(data.error || 'Failed to log expense');
    }
    return data;
  }

  async function flushOfflineQueue({ silent = false } = {}) {
    if (!isConfigured() || !navigator.onLine || queue.length === 0 || isSyncing) {
      updateStatusUI();
      return;
    }

    isSyncing = true;
    updateStatusUI();

    let syncedCount = 0;
    let lastData = null;

    while (queue.length > 0 && navigator.onLine) {
      const next = queue[0];
      try {
        lastData = await sendEntryToServer(next);
        queue.shift();
        saveJSON(STORAGE_KEYS.QUEUE, queue);
        syncedCount++;
      } catch (err) {
        // Stop retrying if unauthorized or offline
        if (!silent) {
          showToast(err.message || 'Sync paused — will retry when online', true);
        }
        break;
      }
    }

    if (lastData) {
      applyServerState(lastData, false);
    } else {
      renderRecent();
    }

    isSyncing = false;
    updateStatusUI();

    if (syncedCount > 0 && !silent) {
      showToast(
        syncedCount === 1
          ? '1 offline expense synced'
          : `${syncedCount} offline expenses synced`
      );
    }
  }

  // ================= FORM SUBMISSION =================
  async function handleExpenseSubmit(e) {
    e.preventDefault();

    // 1. Validate Currency
    let currency = el.currencySelect.value;
    if (currency === OTHER_VALUE) {
      currency = el.currencyOtherInput.value.trim().toUpperCase();
      if (!currency || currency.length < 2) {
        showToast('Please enter a currency code (e.g. USD).', true);
        el.currencyOtherInput.focus();
        return;
      }
      if (!COMMON_CURRENCIES.includes(currency) && !customCurrencies.includes(currency)) {
        customCurrencies.push(currency);
        saveJSON(STORAGE_KEYS.CUSTOM_CURRENCIES, customCurrencies);
      }
    }

    // 2. Validate Amount
    const amount = parseAmount(el.amountInput.value);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('Please enter a valid amount.', true);
      el.amountInput.focus();
      return;
    }

    // 3. Validate Date
    const date = el.dateInput.value || getTodayLocal();

    // 4. Validate Category
    const isCustomCategory = el.categorySelect.value === OTHER_VALUE;
    const category = isCustomCategory
      ? el.categoryOtherInput.value.trim()
      : el.categorySelect.value.trim();

    if (!category) {
      showToast(
        isCustomCategory ? 'Please type a category name.' : 'Please select a category.',
        true
      );
      (isCustomCategory ? el.categoryOtherInput : el.categorySelect).focus();
      return;
    }

    // 5. Validate Payment Method
    const isCustomPaymentMethod = el.paymentSelect.value === OTHER_VALUE;
    const paymentMethod = isCustomPaymentMethod
      ? el.paymentOtherInput.value.trim()
      : el.paymentSelect.value.trim();

    if (!paymentMethod) {
      showToast(
        isCustomPaymentMethod
          ? 'Please type a payment method.'
          : 'Please select a payment method.',
        true
      );
      (isCustomPaymentMethod ? el.paymentOtherInput : el.paymentSelect).focus();
      return;
    }

    const notes = el.notesInput.value.trim();

    const entry = {
      id: generateId(),
      date,
      currency,
      amount,
      category,
      isCustomCategory,
      paymentMethod,
      isCustomPaymentMethod,
      notes,
      loggedBy: (settings.loggedBy || '').trim(),
      clientTimestamp: new Date().toISOString(),
    };

    // Remember currency for next time
    lastCurrency = currency;
    localStorage.setItem(STORAGE_KEYS.LAST_CURRENCY, lastCurrency);

    // Optimistically update local dropdown lists if custom "Other" was entered
    if (isCustomCategory) {
      cache.categories = addUniqueInsensitive(cache.categories, category);
    }
    if (isCustomPaymentMethod) {
      cache.paymentMethods = addUniqueInsensitive(cache.paymentMethods, paymentMethod);
    }
    saveJSON(STORAGE_KEYS.CACHE, cache);

    // If not configured yet, queue locally and guide user to Settings
    if (!isConfigured()) {
      queue.push(entry);
      saveJSON(STORAGE_KEYS.QUEUE, queue);
      resetAddFormAfterSubmit(currency);
      renderRecent();
      updateStatusUI();
      showToast('Saved locally — connect Google Sheet in Settings to sync.');
      return;
    }

    // If offline, queue immediately
    if (!navigator.onLine) {
      queue.push(entry);
      saveJSON(STORAGE_KEYS.QUEUE, queue);
      resetAddFormAfterSubmit(currency);
      renderRecent();
      updateStatusUI();
      showToast('Saved offline — will sync automatically.');
      return;
    }

    // Online: attempt direct send
    setSubmitting(true);
    try {
      const data = await sendEntryToServer(entry);
      applyServerState(data, false);
      resetAddFormAfterSubmit(currency);
      showToast(`Logged ${currency} ${formatAmount(amount)}`);

      // If there were also older queued items, flush them in the background
      if (queue.length > 0) {
        flushOfflineQueue({ silent: true });
      }
    } catch (err) {
      // Check if it's an auth error vs network error
      const msg = String(err && err.message ? err.message : '');
      if (msg.toLowerCase().includes('unauthorized')) {
        showToast('Invalid passphrase — check Settings.', true);
      } else {
        queue.push(entry);
        saveJSON(STORAGE_KEYS.QUEUE, queue);
        resetAddFormAfterSubmit(currency);
        renderRecent();
        showToast('Network issue — saved offline & will retry.');
      }
    } finally {
      setSubmitting(false);
      updateStatusUI();
    }
  }

  function setSubmitting(busy) {
    el.submitBtn.disabled = busy;
    if (busy) {
      el.submitBtn.innerHTML = `<span class="spinner"></span><span>Logging…</span>`;
    } else {
      el.submitBtn.innerHTML = `<span id="submitBtnText">Log Expense</span>`;
    }
  }

  function resetAddFormAfterSubmit(usedCurrency) {
    el.amountInput.value = '';
    el.notesInput.value = '';
    el.dateInput.value = getTodayLocal();
    dateTouchedByUser = false;
    lastAutoDate = el.dateInput.value;

    renderCurrencies(usedCurrency);
    renderDropdowns(false);
    toggleOtherInput(el.categorySelect, el.categoryOtherWrap, el.categoryOtherInput, false);
    toggleOtherInput(el.paymentSelect, el.paymentOtherWrap, el.paymentOtherInput, false);
  }

  // ================= SETTINGS HANDLERS =================
  async function handleSettingsSave(e) {
    e.preventDefault();
    const url = el.scriptUrlInput.value.trim();
    const token = el.secretTokenInput.value.trim();
    const loggedBy = el.loggedByInput.value.trim();

    if (url && !url.startsWith('https://')) {
      showToast('Web App URL must start with https://', true);
      el.scriptUrlInput.focus();
      return;
    }

    settings = { scriptUrl: url, secretToken: token, loggedBy };
    saveJSON(STORAGE_KEYS.SETTINGS, settings);
    updateStatusUI();

    if (!url) {
      showToast('Settings saved.');
      return;
    }

    el.saveSettingsBtn.disabled = true;
    el.saveSettingsBtn.textContent = 'Connecting…';

    const ok = await fetchStateFromServer({ silent: false });
    if (ok && queue.length > 0) {
      await flushOfflineQueue({ silent: false });
    }

    el.saveSettingsBtn.disabled = false;
    el.saveSettingsBtn.textContent = 'Save & Sync Lists';

    if (ok) {
      switchTab('add');
    }
  }

  // ================= EVENT LISTENERS =================
  function bindEvents() {
    // Tab navigation
    for (const btn of el.tabBtns) {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    }

    el.openSettingsFromBanner.addEventListener('click', () => switchTab('settings'));

    // Status pill click -> sync or open settings
    el.statusPill.addEventListener('click', async () => {
      if (!isConfigured()) {
        switchTab('settings');
        return;
      }
      if (!navigator.onLine) {
        showToast('You are currently offline.');
        return;
      }
      if (queue.length > 0) {
        await flushOfflineQueue({ silent: false });
      } else {
        await fetchStateFromServer({ silent: false });
      }
    });

    // "Other..." dropdown toggles
    el.currencySelect.addEventListener('change', () => {
      toggleOtherInput(el.currencySelect, el.currencyOtherWrap, el.currencyOtherInput, true);
    });
    el.categorySelect.addEventListener('change', () => {
      toggleOtherInput(el.categorySelect, el.categoryOtherWrap, el.categoryOtherInput, true);
    });
    el.paymentSelect.addEventListener('change', () => {
      toggleOtherInput(el.paymentSelect, el.paymentOtherWrap, el.paymentOtherInput, true);
    });

    el.dateInput.addEventListener('change', () => {
      dateTouchedByUser = true;
    });

    // Forms
    el.expenseForm.addEventListener('submit', handleExpenseSubmit);
    el.settingsForm.addEventListener('submit', handleSettingsSave);

    // Recent & Settings action buttons
    el.refreshRecentBtn.addEventListener('click', async () => {
      if (queue.length > 0) await flushOfflineQueue({ silent: false });
      await fetchStateFromServer({ silent: false });
    });
    el.syncQueueBtn.addEventListener('click', () => flushOfflineQueue({ silent: false }));
    el.refreshListsBtn.addEventListener('click', () => fetchStateFromServer({ silent: false }));
    el.shareSetupBtn.addEventListener('click', copyPartnerSetupLink);

    // Online / visibility auto-sync & date refresh
    window.addEventListener('online', async () => {
      updateStatusUI();
      if (queue.length > 0) {
        await flushOfflineQueue({ silent: false });
      } else {
        await fetchStateFromServer({ silent: true });
      }
    });

    window.addEventListener('offline', () => {
      updateStatusUI();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        const today = getTodayLocal();
        if (!dateTouchedByUser && today !== lastAutoDate) {
          el.dateInput.value = today;
          lastAutoDate = today;
        }
        if (navigator.onLine && isConfigured()) {
          if (queue.length > 0) {
            flushOfflineQueue({ silent: true });
          } else {
            fetchStateFromServer({ silent: true });
          }
        }
      }
    });
  }

  // ================= INIT =================
  function init() {
    el.dateInput.value = getTodayLocal();
    renderCurrencies(lastCurrency);
    renderDropdowns(false);
    renderRecent();
    populateSettingsForm();
    updateStatusUI();
    bindEvents();

    const importedSetup = checkSetupHash();

    if (!importedSetup && isConfigured() && navigator.onLine) {
      if (queue.length > 0) {
        flushOfflineQueue({ silent: true }).then(() =>
          fetchStateFromServer({ silent: true })
        );
      } else {
        fetchStateFromServer({ silent: true });
      }
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Service worker registration failed (e.g. non-HTTPS local file)
      });
    }
  }

  init();
})();
