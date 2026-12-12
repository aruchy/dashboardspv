/* ==========================================================================
   SPV Sales & Stock Dashboard - Main Application Controller v2
   Handles theme toggle, mobile sidebar drawer, auth gate, IndexedDB & 6 sections.
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});
  var activeDataset = null;
  var globalMonthPicker = null;
  var globalFilterState = {
    year: null,
    months: [],
    store: 'ALL'
  };

  var DEFAULT_SECTION_ID = 'section-sales';
  var SECTION_PAGES = [
    {
      id: 'section-sales',
      name: 'Section1',
      chartIds: [
        'chart-s1-ach', 'chart-s1-pie',
        'chart-s1-brand', 'chart-s1-brand-ach', 'chart-s1-heatmap',
        'chart-s1-daily', 'chart-s1-monthly', 'chart-s1-week', 'chart-s1-dow', 'chart-s1-radar',
        'chart-s1-dt-week'
      ]
    },
    { id: 'section-sku', name: 'Section2', chartIds: ['chart-s2-qty', 'chart-s2-val'] },
    { id: 'section-stock', name: 'Section3', chartIds: ['chart-s3-treemap', 'chart-s3-bblock'] },
    { id: 'section-salesman', name: 'Section4', chartIds: [] },
    { id: 'section-payment', name: 'Section5', chartIds: ['chart-s5-monthly', 'chart-s5-bank', 'chart-s5-mf-trend', 'chart-s5-mf-weekly', 'chart-s5-sku2'] },
    { id: 'section-weekly', name: 'Section6', chartIds: ['chart-s6-brand-wow'] }
  ];

  var activeSectionId = DEFAULT_SECTION_ID;
  var sectionMounted = Object.create(null);
  var sectionFilterDirty = Object.create(null);
  var sectionThemeDirty = Object.create(null);

  function isUnlocked() {
    try {
      return sessionStorage.getItem(SPVDash.Config.SESSION_STORAGE_KEY) === SPVDash.Config.PASSWORD_SHA256;
    } catch (e) {
      return false;
    }
  }

  function setUnlocked(flag) {
    try {
      if (flag) {
        sessionStorage.setItem(SPVDash.Config.SESSION_STORAGE_KEY, SPVDash.Config.PASSWORD_SHA256);
      } else {
        sessionStorage.removeItem(SPVDash.Config.SESSION_STORAGE_KEY);
      }
    } catch (e) {}
  }

  function showAuthScreen() {
    document.getElementById('auth-screen').hidden = false;
    document.getElementById('app-shell').hidden = true;
    var input = document.getElementById('auth-password');
    if (input) {
      input.value = '';
      input.focus();
    }
  }

  async function showAppShell() {
    document.getElementById('auth-screen').hidden = true;
    document.getElementById('app-shell').hidden = false;

    try {
      var saved = await SPVDash.Storage.loadDataset();
      if (saved && saved.meta && saved.version === 5) {
        renderDashboardWithDataset(saved);
        return;
      }
      if (saved && saved.meta && saved.version !== 5) {
        await SPVDash.Storage.clearDataset();
        SPVDash.Motion.toast('Skema cache diperbarui untuk v5. Silakan upload ulang file Excel.', 'info', 4200);
      }
    } catch (err) {
      SPVDash.Motion.toast('Gagal membaca cache IndexedDB: ' + err.message, 'warning');
    }

    showInitialUploadState();
  }

  function showInitialUploadState() {
    document.getElementById('upload-stage').hidden = false;
    document.getElementById('loading-stage').hidden = true;
    document.getElementById('dashboard-content').hidden = true;
    document.getElementById('topbar-updated-pill').hidden = true;
    var gfBar = document.getElementById('global-filters-bar');
    var gfToggle = document.getElementById('global-filter-toggle-btn');
    if (gfBar) gfBar.hidden = true;
    if (gfToggle) gfToggle.hidden = true;
    var replaceBtn = document.getElementById('replace-data-btn');
    var sideReplaceBtn = document.getElementById('sidebar-replace-btn');
    if (replaceBtn) replaceBtn.hidden = true;
    if (sideReplaceBtn) sideReplaceBtn.hidden = true;
  }

  function showLoadingState(pct, message) {
    document.getElementById('loading-stage').hidden = false;
    document.getElementById('loading-pct').textContent = Math.round(pct) + '%';
    document.getElementById('loading-progress-fill').style.width = Math.round(pct) + '%';
    document.getElementById('loading-status').textContent = message || 'Memproses file...';
  }

  function hideLoadingState() {
    document.getElementById('loading-stage').hidden = true;
  }

  function renderUploadSummary(meta) {
    var cfg = SPVDash.Config;
    document.getElementById('sum-file-name').textContent = meta.fileName || '-';
    document.getElementById('sum-sales-rows').textContent = cfg.formatNum(meta.rowCounts.sales) + ' baris';
    document.getElementById('sum-stock-rows').textContent =
      cfg.formatNum(meta.rowCounts.stock) + ' baris (' + cfg.formatNum(meta.stockAvailableUnits) + ' unit)';
    document.getElementById('sum-target-rows').textContent =
      cfg.formatNum(meta.rowCounts.target) + ' baris (' + meta.targetMonthCount + ' bln x ' + meta.storeCountTarget + ' toko)';

    var payEl = document.getElementById('sum-payment-rows');
    if (payEl) {
      payEl.textContent = meta.hasPaymentSheet
        ? cfg.formatNum(meta.rowCounts.payment) + ' baris (' + cfg.formatCompactIDR(meta.paymentTotalAmount) + ')'
        : 'Tidak ada sheet Payment';
    }

    var skuEl = document.getElementById('sum-sku-counts');
    if (skuEl) {
      skuEl.textContent = cfg.formatNum(meta.distinctSkuCount || 0) + ' SKU / ' +
        cfg.formatNum(meta.distinctSku2Count || 0) + ' SKU 2';
    }

    document.getElementById('sum-date-range').textContent =
      (meta.dateRange.min || '-') + ' s/d ' + (meta.dateRange.max || '-');
    document.getElementById('sum-store-count').textContent = meta.storeCountSales + ' toko';

    var warnBtn = document.getElementById('sum-warnings-btn');
    var warnCount = meta.warnings ? meta.warnings.length : 0;
    warnBtn.hidden = warnCount === 0;
    document.getElementById('sum-warnings-count').textContent = String(warnCount);

    var updatedLabel = cfg.formatDateTime(meta.uploadedAt);
    document.getElementById('topbar-updated-text').textContent = updatedLabel;
    document.getElementById('topbar-updated-pill').hidden = false;

    var replaceBtn = document.getElementById('replace-data-btn');
    var sideReplaceBtn = document.getElementById('sidebar-replace-btn');
    if (replaceBtn) replaceBtn.hidden = false;
    if (sideReplaceBtn) sideReplaceBtn.hidden = false;
  }

  function populateGlobalFilters(dataset) {
    var cfg = SPVDash.Config;
    var years = dataset.meta.years || [];
    if (!years.length) return;

    if (!globalFilterState.year || years.indexOf(globalFilterState.year) === -1) {
      globalFilterState.year = years[years.length - 1];
    }
    var months = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[globalFilterState.year]) || [1];
    var validSel = cfg.normalizeMonthSelection(globalFilterState.months).filter(function (m) {
      return months.indexOf(m) !== -1;
    });
    if (!validSel.length) {
      validSel = [months[months.length - 1]];
    }
    globalFilterState.months = validSel;

    var yearSel = document.getElementById('global-year');
    var storeSel = document.getElementById('global-store');
    if (yearSel) {
      yearSel.innerHTML = years.map(function (y) {
        return '<option value="' + y + '"' + (y === globalFilterState.year ? ' selected' : '') + '>' + y + '</option>';
      }).join('');
      yearSel.value = String(globalFilterState.year);
    }

    if (globalMonthPicker) {
      globalMonthPicker.setOptions({
        year: globalFilterState.year,
        availableMonths: months,
        selectedMonths: globalFilterState.months
      });
    }

    if (storeSel) {
      var stores = dataset.storeList
        .filter(function (s) { return s.hasSales || s.hasTarget || s.hasStock || s.hasPayment; })
        .slice()
        .sort(function (a, b) { return a.name.localeCompare(b.name); });
      if (globalFilterState.store !== 'ALL' && !stores.some(function (s) { return s.key === globalFilterState.store; })) {
        globalFilterState.store = 'ALL';
      }
      storeSel.innerHTML = '<option value="ALL">All Stores</option>' + stores.map(function (s) {
        return '<option value="' + cfg.escapeHtml(s.key) + '"' + (s.key === globalFilterState.store ? ' selected' : '') + '>' + cfg.escapeHtml(s.name) + '</option>';
      }).join('');
      storeSel.value = globalFilterState.store;
    }

    syncMobileGlobalSummary();
  }

  function syncMobileGlobalSummary() {
    var lblEl = document.getElementById('global-filter-mobile-summary');
    if (!lblEl) return;
    lblEl.textContent = SPVDash.Config.formatSelectedMonthsLabel(globalFilterState.year, globalFilterState.months, true);
  }

  function getSectionPage(sectionId) {
    for (var i = 0; i < SECTION_PAGES.length; i++) {
      if (SECTION_PAGES[i].id === sectionId) return SECTION_PAGES[i];
    }
    return SECTION_PAGES[0];
  }

  function getGlobalFilterSnapshot() {
    return {
      year: globalFilterState.year,
      months: globalFilterState.months.slice(),
      store: globalFilterState.store
    };
  }

  function resetSectionLifecycle() {
    for (var i = 0; i < SECTION_PAGES.length; i++) {
      var id = SECTION_PAGES[i].id;
      sectionMounted[id] = false;
      sectionFilterDirty[id] = true;
      sectionThemeDirty[id] = false;
    }
  }

  function syncSectionVisibilityAndNav(sectionId) {
    for (var i = 0; i < SECTION_PAGES.length; i++) {
      var page = SECTION_PAGES[i];
      var secEl = document.getElementById(page.id);
      if (secEl) secEl.hidden = page.id !== sectionId;
    }
    var allLinks = document.querySelectorAll('.sidebar-link');
    for (var j = 0; j < allLinks.length; j++) {
      var link = allLinks[j];
      var target = link.getAttribute('data-section-target') ||
        (link.getAttribute('href') || '').replace(/^#/, '');
      var isMatch = target === sectionId;
      link.classList.toggle('is-active', isMatch);
      if (isMatch) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  }

  function resizeAndActivateSection(page) {
    if (!page) return;
    if (page.chartIds && page.chartIds.length > 0 &&
        SPVDash.Exporter && typeof SPVDash.Exporter.resizeCharts === 'function') {
      SPVDash.Exporter.resizeCharts(page.chartIds);
    }
    var sec = SPVDash[page.name];
    if (sec && typeof sec.onActivate === 'function') {
      try {
        sec.onActivate();
      } catch (err) {
        console.error('Gagal aktivasi ulang ' + page.name + ':', err);
      }
    }
  }

  function ensureSectionRendered(sectionId) {
    if (!activeDataset) return;
    var page = getSectionPage(sectionId);
    var sec = SPVDash[page.name];
    if (!sec) return;
    var snap = getGlobalFilterSnapshot();

    if (!sectionMounted[page.id]) {
      try {
        if (typeof sec.mount === 'function') sec.mount(activeDataset, snap);
      } catch (err) {
        console.error('Gagal mount ' + page.name + ':', err);
      }
      sectionMounted[page.id] = true;
      sectionFilterDirty[page.id] = false;
      sectionThemeDirty[page.id] = false;
    } else if (sectionFilterDirty[page.id]) {
      try {
        if (typeof sec.setGlobalFilters === 'function') sec.setGlobalFilters(snap);
      } catch (err) {
        console.error('Gagal menerapkan filter global pada ' + page.name + ':', err);
      }
      sectionFilterDirty[page.id] = false;
      sectionThemeDirty[page.id] = false;
    } else if (sectionThemeDirty[page.id]) {
      try {
        if (typeof sec.refreshTheme === 'function') sec.refreshTheme();
      } catch (err) {
        console.error('Gagal refresh tema pada ' + page.name + ':', err);
      }
      sectionThemeDirty[page.id] = false;
    }

    resizeAndActivateSection(page);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        if (activeSectionId !== page.id) return;
        resizeAndActivateSection(page);
      });
    }
  }

  function setActiveSection(sectionId, opts) {
    opts = opts || {};
    var page = getSectionPage(sectionId);
    var changed = activeSectionId !== page.id;
    activeSectionId = page.id;
    syncSectionVisibilityAndNav(page.id);
    if (!opts.skipScrollReset && changed && typeof root.scrollTo === 'function') {
      try { root.scrollTo(0, 0); } catch (e) {}
    }
    ensureSectionRendered(page.id);
    return page.id;
  }

  function broadcastGlobalFilters() {
    syncMobileGlobalSummary();
    if (!activeDataset) return;
    for (var i = 0; i < SECTION_PAGES.length; i++) {
      sectionFilterDirty[SECTION_PAGES[i].id] = true;
    }
    ensureSectionRendered(activeSectionId);
  }

  function renderDashboardWithDataset(dataset) {
    var isFirstLoad = !activeDataset;
    activeDataset = dataset;
    resetSectionLifecycle();
    document.getElementById('upload-stage').hidden = true;
    document.getElementById('loading-stage').hidden = true;
    document.getElementById('dashboard-content').hidden = false;

    var gfBar = document.getElementById('global-filters-bar');
    var gfToggle = document.getElementById('global-filter-toggle-btn');
    if (gfBar) gfBar.hidden = false;
    if (gfToggle) gfToggle.hidden = false;

    renderUploadSummary(dataset.meta);
    populateGlobalFilters(dataset);

    var targetId = isFirstLoad ? DEFAULT_SECTION_ID : activeSectionId;
    setActiveSection(targetId, { skipScrollReset: true });
    SPVDash.Motion.observeScrollReveals();
    setTimeout(SPVDash.Exporter.resizeAll, 70);
  }

  async function processUploadedFile(file, errorTargetEl, onDone) {
    if (!file) return;
    var nameLower = (file.name || '').toLowerCase();
    if (!nameLower.endsWith('.xlsx')) {
      var msg = 'Format file harus .xlsx (Microsoft Excel Workbook).';
      if (errorTargetEl) {
        errorTargetEl.hidden = false;
        errorTargetEl.textContent = msg;
      }
      SPVDash.Motion.toast(msg, 'error');
      return;
    }

    if (errorTargetEl) {
      errorTargetEl.hidden = true;
      errorTargetEl.textContent = '';
    }

    var isInitial = document.getElementById('dashboard-content').hidden;
    if (isInitial) {
      document.getElementById('upload-stage').hidden = true;
    }
    showLoadingState(3, 'Menyiapkan pembacaan file...');

    try {
      var t0 = performance.now();
      var dataset = await SPVDash.DataEngine.parseWorkbookFile(file, function (pct, statusMsg) {
        showLoadingState(pct, statusMsg);
      });
      await SPVDash.Storage.saveDataset(dataset);
      var elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);
      renderDashboardWithDataset(dataset);
      if (typeof onDone === 'function') onDone();
      SPVDash.Motion.toast(
        'Data dimuat (' + SPVDash.Config.formatNum(dataset.meta.rowCounts.sales) + ' Sales' +
        (dataset.meta.hasPaymentSheet ? ', ' + SPVDash.Config.formatNum(dataset.meta.rowCounts.payment) + ' Payment' : '') +
        ') dalam ' + elapsedSec + ' dtk.',
        'success'
      );
    } catch (err) {
      hideLoadingState();
      if (isInitial) {
        document.getElementById('upload-stage').hidden = false;
      }
      var errMsg = err && err.message ? err.message : 'Gagal membaca file Excel.';
      if (errorTargetEl) {
        errorTargetEl.hidden = false;
        errorTargetEl.textContent = errMsg;
      }
      SPVDash.Motion.toast(errMsg, 'error', 5000);
    }
  }

  function wireDropzone(zoneEl, fileInputEl, browseBtnEl, errorEl, onDone) {
    browseBtnEl.addEventListener('click', function () {
      fileInputEl.value = '';
      fileInputEl.click();
    });

    fileInputEl.addEventListener('change', function () {
      if (fileInputEl.files && fileInputEl.files[0]) {
        processUploadedFile(fileInputEl.files[0], errorEl, onDone);
      }
    });

    zoneEl.addEventListener('dragover', function (ev) {
      ev.preventDefault();
      zoneEl.classList.add('is-dragover');
    });

    zoneEl.addEventListener('dragleave', function () {
      zoneEl.classList.remove('is-dragover');
    });

    zoneEl.addEventListener('drop', function (ev) {
      ev.preventDefault();
      zoneEl.classList.remove('is-dragover');
      var file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (file) {
        processUploadedFile(file, errorEl, onDone);
      }
    });
  }

  function openReplaceDataModal() {
    SPVDash.Motion.openModal({
      id: 'replace-data-modal',
      title: 'Ganti Data Excel (Replace Data)',
      bodyHtml: [
        '<div id="modal-dropzone" class="dropzone-card" style="padding:28px 20px;">',
        '  <div class="dropzone-icon" aria-hidden="true">',
        '    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
        '  </div>',
        '  <h3 class="dropzone-title">Upload file .xlsx baru</h3>',
        '  <p class="dropzone-desc">Mendukung master terbaru (SKU 2 + Payment) maupun master versi sebelumnya. Data tersimpan lokal di IndexedDB.</p>',
        '  <div class="dropzone-actions">',
        '    <button type="button" id="modal-browse-btn" class="btn btn--primary">Pilih File Excel (.xlsx)</button>',
        '  </div>',
        '  <input type="file" id="modal-file-input" accept=".xlsx" class="sr-only" aria-label="Pilih file Excel pengganti">',
        '  <div class="dropzone-meta">Wajib berisi sheet Sales, Stock, dan Target (sheet Payment opsional).</div>',
        '  <div id="modal-parse-error" class="parse-error-box" hidden role="alert"></div>',
        '</div>'
      ].join(''),
      onMount: function (panelEl, ctrl) {
        var zone = panelEl.querySelector('#modal-dropzone');
        var input = panelEl.querySelector('#modal-file-input');
        var btn = panelEl.querySelector('#modal-browse-btn');
        var errBox = panelEl.querySelector('#modal-parse-error');
        wireDropzone(zone, input, btn, errBox, function () {
          ctrl.close();
        });
      }
    });
  }

  function openWarningsModal() {
    if (!activeDataset || !activeDataset.meta) return;
    var cfg = SPVDash.Config;
    var listHtml = activeDataset.meta.warnings.map(function (w) {
      return '<li>' + cfg.escapeHtml(w) + '</li>';
    }).join('');
    SPVDash.Motion.openModal({
      id: 'warnings-modal',
      title: 'Ringkasan Cleaning & Catatan Data',
      bodyHtml: '<p style="margin-top:0;color:var(--text-secondary);font-size:0.88rem;">Aturan pembersihan diterapkan otomatis saat parsing:</p>' +
        '<ul class="warning-list">' + listHtml + '</ul>'
    });
  }

  function updateThemeToggleButtons() {
    var isDark = SPVDash.Config.getTheme() !== 'light';
    var btns = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      btn.setAttribute('aria-pressed', isDark ? 'false' : 'true');
      btn.setAttribute('aria-label', isDark ? 'Ganti ke Light Mode' : 'Ganti ke Dark Mode');
      var lbl = btn.querySelector('.theme-toggle-label');
      var sunIcon = btn.querySelector('.icon-sun');
      var moonIcon = btn.querySelector('.icon-moon');
      if (lbl) lbl.textContent = isDark ? 'Dark' : 'Light';
      if (sunIcon) sunIcon.hidden = isDark;
      if (moonIcon) moonIcon.hidden = !isDark;
    }
  }

  function bindThemeControls() {
    updateThemeToggleButtons();
    var btns = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function () {
        var next = SPVDash.Config.getTheme() === 'light' ? 'dark' : 'light';
        SPVDash.Config.setTheme(next);
        updateThemeToggleButtons();
        if (activeDataset) {
          for (var si = 0; si < SECTION_PAGES.length; si++) {
            var pid = SECTION_PAGES[si].id;
            if (sectionMounted[pid]) sectionThemeDirty[pid] = true;
          }
          ensureSectionRendered(activeSectionId);
        }
      });
    }
  }

  function bindSidebarCollapse() {
    var sidebarEl = document.getElementById('app-sidebar');
    var collapseBtn = document.getElementById('sidebar-collapse-btn');
    if (!sidebarEl || !collapseBtn) return;

    function applyCollapsed(collapsed) {
      sidebarEl.classList.toggle('is-collapsed', collapsed);
      collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      collapseBtn.setAttribute('aria-label', collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar');
      try {
        if (root.localStorage) {
          root.localStorage.setItem(SPVDash.Config.SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
        }
      } catch (e) {}
    }

    var saved = false;
    try {
      saved = root.localStorage && root.localStorage.getItem(SPVDash.Config.SIDEBAR_STORAGE_KEY) === '1';
    } catch (e) {}
    applyCollapsed(saved);

    collapseBtn.addEventListener('click', function () {
      var next = !sidebarEl.classList.contains('is-collapsed');
      applyCollapsed(next);
      setTimeout(SPVDash.Exporter.resizeAll, 260);
    });
  }

  function bindGlobalFilters() {
    var mpWrap = document.getElementById('global-month-picker');
    var yearSel = document.getElementById('global-year');
    var storeSel = document.getElementById('global-store');
    var mobileToggleBtn = document.getElementById('global-filter-toggle-btn');
    var gfBar = document.getElementById('global-filters-bar');

    if (mpWrap) {
      globalMonthPicker = SPVDash.MonthPicker.create(mpWrap, {
        id: 'global-mp',
        onChange: function (selectedMonths) {
          globalFilterState.months = selectedMonths;
          broadcastGlobalFilters();
        }
      });
    }

    if (yearSel) {
      yearSel.addEventListener('change', function () {
        globalFilterState.year = Number(yearSel.value);
        if (activeDataset) {
          var months = (activeDataset.meta.monthsByYear && activeDataset.meta.monthsByYear[globalFilterState.year]) || [1];
          var valid = globalFilterState.months.filter(function (m) { return months.indexOf(m) !== -1; });
          globalFilterState.months = valid.length ? valid : [months[months.length - 1]];
          populateGlobalFilters(activeDataset);
          broadcastGlobalFilters();
        }
      });
    }

    if (storeSel) {
      storeSel.addEventListener('change', function () {
        globalFilterState.store = storeSel.value;
        broadcastGlobalFilters();
      });
    }

    if (mobileToggleBtn && gfBar) {
      mobileToggleBtn.addEventListener('click', function () {
        var open = gfBar.classList.toggle('is-open');
        mobileToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }
  }

  function bindMobileDrawerAndFilters() {
    var sidebarEl = document.getElementById('app-sidebar');
    var backdropEl = document.getElementById('sidebar-backdrop');
    var openBtn = document.getElementById('sidebar-open-btn');
    var closeBtn = document.getElementById('sidebar-close-btn');

    function setDrawer(open) {
      if (!sidebarEl) return;
      sidebarEl.classList.toggle('is-open', open);
      if (backdropEl) backdropEl.hidden = !open;
      if (openBtn) openBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (!open && openBtn && root.innerWidth < 1024) {
        try { openBtn.focus(); } catch (e) {}
      }
    }

    if (openBtn) openBtn.addEventListener('click', function () { setDrawer(true); });
    if (closeBtn) closeBtn.addEventListener('click', function () { setDrawer(false); });
    if (backdropEl) backdropEl.addEventListener('click', function () { setDrawer(false); });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && sidebarEl && sidebarEl.classList.contains('is-open')) {
        setDrawer(false);
      }
    });

    var navLinks = document.querySelectorAll('.sidebar-link');
    for (var i = 0; i < navLinks.length; i++) {
      navLinks[i].addEventListener('click', function (ev) {
        ev.preventDefault();
        var link = ev.currentTarget;
        var targetId = link.getAttribute('data-section-target') ||
          (link.getAttribute('href') || '').replace(/^#/, '');
        if (targetId) setActiveSection(targetId);
        if (root.innerWidth < 1024) setDrawer(false);
      });
    }

    // Mobile collapsible per-section filter bars
    var filterToggles = document.querySelectorAll('[data-filter-toggle]');
    for (var fi = 0; fi < filterToggles.length; fi++) {
      filterToggles[fi].addEventListener('click', function (ev) {
        var btn = ev.currentTarget;
        var targetId = btn.getAttribute('data-filter-toggle');
        var controlsEl = document.getElementById(targetId);
        if (!controlsEl) return;
        var isOpen = controlsEl.classList.toggle('is-filters-open');
        btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        var txtSpan = btn.querySelector('.filter-toggle-text');
        if (txtSpan) txtSpan.textContent = isOpen ? 'Sembunyikan Filter' : 'Filter';
      });
    }
  }

  function bindAuth() {
    var form = document.getElementById('auth-form');
    var input = document.getElementById('auth-password');
    var toggleBtn = document.getElementById('auth-toggle-pass');
    var errorEl = document.getElementById('auth-error');
    var cardEl = document.getElementById('auth-card');

    toggleBtn.addEventListener('click', function () {
      var isPass = input.type === 'password';
      input.type = isPass ? 'text' : 'password';
      toggleBtn.setAttribute('aria-label', isPass ? 'Sembunyikan password' : 'Tampilkan password');
    });

    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var val = input.value;
      var hash = await SPVDash.Config.sha256Hex(val);
      if (hash === SPVDash.Config.PASSWORD_SHA256) {
        errorEl.textContent = '';
        setUnlocked(true);
        showAppShell();
      } else {
        errorEl.textContent = 'Password salah. Periksa kembali lalu coba lagi.';
        SPVDash.Motion.shakeElement(cardEl);
        input.focus();
        input.select();
      }
    });
  }

  function bindTopBar() {
    var replaceBtn = document.getElementById('replace-data-btn');
    var sideReplaceBtn = document.getElementById('sidebar-replace-btn');
    var lockBtn = document.getElementById('lock-btn');
    var sideLockBtn = document.getElementById('sidebar-lock-btn');

    if (replaceBtn) replaceBtn.addEventListener('click', openReplaceDataModal);
    if (sideReplaceBtn) sideReplaceBtn.addEventListener('click', openReplaceDataModal);
    document.getElementById('sum-warnings-btn').addEventListener('click', openWarningsModal);

    function handleLock() {
      setUnlocked(false);
      activeDataset = null;
      activeSectionId = DEFAULT_SECTION_ID;
      resetSectionLifecycle();
      syncSectionVisibilityAndNav(DEFAULT_SECTION_ID);
      showAuthScreen();
    }
    if (lockBtn) lockBtn.addEventListener('click', handleLock);
    if (sideLockBtn) sideLockBtn.addEventListener('click', handleLock);
  }

  function init() {
    SPVDash.Config.initTheme();
    syncSectionVisibilityAndNav(DEFAULT_SECTION_ID);
    bindThemeControls();
    bindAuth();
    bindTopBar();
    bindSidebarCollapse();
    bindGlobalFilters();
    bindMobileDrawerAndFilters();
    wireDropzone(
      document.getElementById('initial-dropzone'),
      document.getElementById('initial-file-input'),
      document.getElementById('initial-browse-btn'),
      document.getElementById('initial-parse-error')
    );

    if (isUnlocked()) {
      showAppShell();
    } else {
      showAuthScreen();
    }
  }

  SPVDash.GlobalFilters = {
    getState: function () {
      return {
        year: globalFilterState.year,
        months: globalFilterState.months.slice(),
        store: globalFilterState.store
      };
    }
  };

  SPVDash.Navigation = {
    setActiveSection: setActiveSection,
    getActiveSection: function () { return activeSectionId; },
    getSectionIds: function () {
      return SECTION_PAGES.map(function (p) { return p.id; });
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
