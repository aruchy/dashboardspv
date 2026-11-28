/* ==========================================================================
   SPV Sales & Stock Dashboard - Section 4: Frontliner (Achievement by Salesman + Sales Pertype)
   Global Filters + Category 3 & Dynamic Brand Filters + Search | Achievement by Salesman
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});

  var state = {
    year: null,
    months: [],
    store: 'ALL',
    cat3: 'ALL',
    brand: 'ALL',
    search: '',
    sortBy: 'net', // 'salesman' | 'year' | 'month' | 'sku2' | 'qty' | 'net' | 'contributionPct'
    sortDir: 'desc', // 'asc' | 'desc'
    achSortBy: 'rank', // 'rank' | 'storeName' | 'salesman' | 'target' | 'actual' | 'achPct'
    achSortDir: 'asc', // 'asc' | 'desc'
    achTierFilter: 'ALL' // 'ALL' | 'green' | 'yellow' | 'red' | 'none'
  };

  var currentDataset = null;
  var lastData = null;
  var sortedRows = [];
  var renderedCount = 0;
  var CHUNK_SIZE = 250;

  var lastAchData = null;
  var sortedAchRows = [];

  function syncFromGlobalFilters(dataset, gf) {
    var cfg = SPVDash.Config;
    var years = dataset.meta.years || [];
    var targetYear = gf && gf.year != null ? Number(gf.year) : state.year;
    if (!targetYear || years.indexOf(targetYear) === -1) {
      targetYear = years.length ? years[years.length - 1] : null;
    }
    state.year = targetYear;
    var months = (targetYear && dataset.meta.monthsByYear[targetYear]) || [1];
    var validSel = cfg.normalizeMonthSelection((gf && gf.months) || state.months).filter(function (m) {
      return months.indexOf(m) !== -1;
    });
    state.months = validSel.length ? validSel : [months[months.length - 1]];
    var rawStore = gf && gf.store != null ? cfg.normStr(gf.store) : (state.store || 'ALL');
    if (rawStore && rawStore !== 'ALL') {
      var matchedStore = dataset.storeList.find(function (s) { return s.key === rawStore; });
      state.store = matchedStore ? matchedStore.key : rawStore;
    } else {
      state.store = 'ALL';
    }
  }

  function refreshBrandDropdown() {
    if (!currentDataset) return;
    var cfg = SPVDash.Config;
    var brands = SPVDash.DataEngine.getSection4AvailableBrands(currentDataset, state);
    if (state.brand !== 'ALL' && !brands.some(function (b) { return b.key === state.brand; })) {
      state.brand = 'ALL';
    }
    var brSel = document.getElementById('s4-brand');
    if (brSel) {
      brSel.innerHTML = '<option value="ALL">All Brands</option>' + brands.map(function (b) {
        return '<option value="' + cfg.escapeHtml(b.key) + '"' + (b.key === state.brand ? ' selected' : '') + '>' + cfg.escapeHtml(b.key) + '</option>';
      }).join('');
    }
  }

  function populateFilters() {
    var cat3Sel = document.getElementById('s4-cat3');
    if (cat3Sel) cat3Sel.value = state.cat3;
    refreshBrandDropdown();
  }

  function filterSku2Rows(rows, query) {
    var q = String(query || '').trim().toUpperCase();
    if (!q) return rows;
    var tokens = q.split(/\s+/);
    return rows.filter(function (r) {
      var hay = (r.salesman + ' ' + r.sku2).toUpperCase();
      for (var i = 0; i < tokens.length; i++) {
        if (hay.indexOf(tokens[i]) === -1) return false;
      }
      return true;
    });
  }

  function sortRowsList(rows) {
    var col = state.sortBy;
    var mult = state.sortDir === 'asc' ? 1 : -1;

    return rows.slice().sort(function (a, b) {
      var cmp = 0;
      if (col === 'salesman' || col === 'sku2') {
        cmp = a[col].localeCompare(b[col], 'id');
      } else {
        cmp = (a[col] || 0) - (b[col] || 0);
      }
      if (cmp !== 0) return cmp * mult;
      if (col !== 'net' && b.net !== a.net) return b.net - a.net;
      if (col !== 'qty' && b.qty !== a.qty) return b.qty - a.qty;
      return a.salesman.localeCompare(b.salesman, 'id');
    });
  }

  function buildRowsHtml(slice) {
    var cfg = SPVDash.Config;
    return slice.map(function (r) {
      return '<tr>' +
        '<td class="salesman-cell" title="' + cfg.escapeHtml(r.salesman) + '">' + cfg.escapeHtml(r.salesman) + '</td>' +
        '<td class="tabular-nums">' + r.year + '</td>' +
        '<td>' + cfg.escapeHtml(r.monthName) + '</td>' +
        '<td class="sku-cell" title="' + cfg.escapeHtml(r.sku2) + '">' + cfg.escapeHtml(r.sku2) + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatNum(r.qty) + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatIDR(r.net) + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatPct(r.contributionPct) + '</td>' +
        '</tr>';
    }).join('');
  }

  function syncSortHeaders() {
    var headers = document.querySelectorAll('#s4-table th[data-s4-sort]');
    for (var i = 0; i < headers.length; i++) {
      var thEl = headers[i];
      var key = thEl.getAttribute('data-s4-sort');
      var isCur = key === state.sortBy;
      thEl.setAttribute('aria-sort', isCur ? (state.sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
      var btn = thEl.querySelector('.th-sort-btn');
      if (btn) {
        btn.classList.toggle('is-sorted', isCur);
        btn.dataset.dir = isCur ? state.sortDir : '';
      }
    }
  }

  function renderTable() {
    var cfg = SPVDash.Config;
    var wrap = document.getElementById('s4-table-wrap');
    var tbody = document.getElementById('s4-tbody');
    var emptyEl = document.getElementById('s4-empty');
    var statusEl = document.getElementById('s4-row-status');
    var clearBtn = document.getElementById('s4-search-clear');
    var countEl = document.getElementById('s4-search-count');

    syncSortHeaders();

    var rawQuery = state.search || '';
    var hasQuery = rawQuery.trim().length > 0;
    if (clearBtn) clearBtn.hidden = rawQuery.length === 0;

    var baseRows = lastData ? lastData.rows : [];
    var filteredRows = hasQuery ? filterSku2Rows(baseRows, rawQuery) : baseRows;

    if (countEl) {
      if (hasQuery && baseRows.length > 0) {
        countEl.hidden = false;
        countEl.textContent = cfg.formatNum(filteredRows.length) + ' / ' + cfg.formatNum(baseRows.length) + ' baris';
      } else {
        countEl.hidden = true;
      }
    }

    if (!filteredRows.length) {
      wrap.hidden = true;
      emptyEl.hidden = false;
      tbody.innerHTML = '';
      var emptyTitle = emptyEl ? emptyEl.querySelector('.empty-state-title') : null;
      var emptyDesc = emptyEl ? emptyEl.querySelector('.empty-state-desc') : null;
      if (hasQuery && baseRows.length > 0) {
        if (emptyTitle) emptyTitle.textContent = 'Salesman atau SKU 2 tidak ditemukan';
        if (emptyDesc) emptyDesc.textContent = 'Tidak ada data yang cocok dengan pencarian "' + rawQuery.trim() + '".';
      } else {
        if (emptyTitle) emptyTitle.textContent = 'Data Frontliner tidak ditemukan';
        if (emptyDesc) emptyDesc.textContent = 'Kombinasi filter Global (Tahun, Bulan, Toko) dan Category 3 / Brand tidak menghasilkan transaksi.';
      }
      if (statusEl) statusEl.textContent = '0 baris';
      return;
    }

    wrap.hidden = false;
    emptyEl.hidden = true;
    wrap.scrollTop = 0;

    sortedRows = sortRowsList(filteredRows);
    renderedCount = Math.min(CHUNK_SIZE, sortedRows.length);
    tbody.innerHTML = buildRowsHtml(sortedRows.slice(0, renderedCount));

    if (statusEl) {
      statusEl.textContent = (hasQuery
        ? cfg.formatNum(sortedRows.length) + ' dari ' + cfg.formatNum(baseRows.length) + ' baris cocok'
        : cfg.formatNum(sortedRows.length) + ' baris teragregasi') +
        ' (menampilkan 10 baris per layar, scroll untuk lihat semua)';
    }
  }

  function appendNextChunk() {
    if (renderedCount >= sortedRows.length) return;
    var nextEnd = Math.min(sortedRows.length, renderedCount + CHUNK_SIZE);
    var tbody = document.getElementById('s4-tbody');
    tbody.insertAdjacentHTML('beforeend', buildRowsHtml(sortedRows.slice(renderedCount, nextEnd)));
    renderedCount = nextEnd;
  }

  function sortAchRowsList(rows) {
    var col = state.achSortBy;
    var mult = state.achSortDir === 'asc' ? 1 : -1;

    return rows.slice().sort(function (a, b) {
      if (col === 'target' || col === 'achPct') {
        var av = a[col];
        var bv = b[col];
        if (av == null && bv == null) {
          return a.rank - b.rank;
        }
        if (av == null) return 1;
        if (bv == null) return -1;
        if (av !== bv) return (av - bv) * mult;
        return a.rank - b.rank;
      }

      var cmp = 0;
      if (col === 'storeName' || col === 'salesman') {
        cmp = a[col].localeCompare(b[col], 'id');
      } else {
        cmp = (a[col] || 0) - (b[col] || 0);
      }
      if (cmp !== 0) return cmp * mult;
      return a.rank - b.rank;
    });
  }

  function syncAchSortHeaders() {
    var headers = document.querySelectorAll('#s4-ach-table th[data-s4-ach-sort]');
    for (var i = 0; i < headers.length; i++) {
      var thEl = headers[i];
      var key = thEl.getAttribute('data-s4-ach-sort');
      var isCur = key === state.achSortBy;
      thEl.setAttribute('aria-sort', isCur ? (state.achSortDir === 'asc' ? 'ascending' : 'descending') : 'none');
      var btn = thEl.querySelector('.th-sort-btn');
      if (btn) {
        btn.classList.toggle('is-sorted', isCur);
        btn.dataset.dir = isCur ? state.achSortDir : '';
      }
    }
  }

  var TIER_LABELS = {
    ALL: 'Semua',
    green: 'Hijau (>=90%)',
    yellow: 'Kuning (65-90%)',
    red: 'Merah (<65%)',
    none: 'No target'
  };

  function buildTrafficLightHtml(tier, achPct) {
    var cfg = SPVDash.Config;
    var safeTier = tier || 'none';
    var pctText = achPct == null ? 'No target' : cfg.formatPct(achPct);
    var statusDesc = safeTier === 'green'
      ? 'Hijau (>=90%)'
      : (safeTier === 'yellow' ? 'Kuning (65%-90%)' : (safeTier === 'red' ? 'Merah (<65%)' : 'Target tidak tersedia'));
    var isActive = state.achTierFilter === safeTier;
    var actionHint = isActive ? 'Klik untuk tampilkan semua tier' : 'Klik untuk filter tier ' + statusDesc;
    var titleAttr = cfg.escapeHtml(statusDesc + ': ' + pctText + ' (' + actionHint + ')');

    return '<button type="button" class="ach-cell-wrap ach-tier-inline-btn' + (isActive ? ' is-active' : '') +
      '" data-ach-tier-filter="' + cfg.escapeHtml(safeTier) + '" aria-pressed="' + (isActive ? 'true' : 'false') +
      '" title="' + titleAttr + '">' +
      '<span class="traffic-light traffic-light--' + safeTier + '" aria-hidden="true">' +
      '<span class="tl-bulb tl-bulb--red"></span>' +
      '<span class="tl-bulb tl-bulb--yellow"></span>' +
      '<span class="tl-bulb tl-bulb--green"></span>' +
      '</span>' +
      '<span class="ach-pct-text ach-pct-text--' + safeTier + ' tabular-nums">' + pctText + '</span>' +
      '</button>';
  }

  function renderAchTable() {
    var cfg = SPVDash.Config;
    var wrap = document.getElementById('s4-ach-table-wrap');
    var tbody = document.getElementById('s4-ach-tbody');
    var emptyEl = document.getElementById('s4-ach-empty');
    var statusEl = document.getElementById('s4-ach-row-status');
    var noteEl = document.getElementById('s4-ach-note');
    var pillsEl = document.getElementById('s4-ach-summary-pills');
    if (!wrap || !tbody || !emptyEl) return;

    syncAchSortHeaders();

    if (!lastAchData || !lastAchData.rows.length) {
      wrap.hidden = true;
      emptyEl.hidden = false;
      tbody.innerHTML = '';
      if (pillsEl) pillsEl.innerHTML = '';
      if (statusEl) statusEl.textContent = '0 salesman';
      if (noteEl) noteEl.textContent = '-';
      var emptyTitle0 = emptyEl.querySelector('.empty-state-title');
      var emptyDesc0 = emptyEl.querySelector('.empty-state-desc');
      if (emptyTitle0) emptyTitle0.textContent = 'Data Achievement Salesman tidak tersedia';
      if (emptyDesc0) emptyDesc0.textContent = 'Tidak ada transaksi salesman yang cocok pada periode dan toko terpilih.';
      return;
    }

    var sum = lastAchData.summary;
    if (state.achTierFilter === 'none' && sum.noTargetCount === 0) {
      state.achTierFilter = 'ALL';
    }

    if (pillsEl) {
      function mkTierBtn(tierKey, labelHtml, clsSuffix) {
        var act = state.achTierFilter === tierKey;
        return '<button type="button" class="tier-filter-btn' + (clsSuffix ? ' tier-filter-btn--' + clsSuffix : '') +
          (act ? ' is-active' : '') + '" data-ach-tier-filter="' + tierKey + '" aria-pressed="' + (act ? 'true' : 'false') + '">' +
          labelHtml + '</button>';
      }
      var pillsHtml = [
        mkTierBtn('ALL', 'Semua <span class="tabular-nums">(' + sum.totalSalesmen + ')</span>', 'all'),
        mkTierBtn('green', '<span class="tier-dot tier-dot--green" aria-hidden="true"></span>Hijau (&ge;90%): <span class="tabular-nums">' + sum.greenCount + '</span>', 'green'),
        mkTierBtn('yellow', '<span class="tier-dot tier-dot--yellow" aria-hidden="true"></span>Kuning (65-90%): <span class="tabular-nums">' + sum.yellowCount + '</span>', 'yellow'),
        mkTierBtn('red', '<span class="tier-dot tier-dot--red" aria-hidden="true"></span>Merah (&lt;65%): <span class="tabular-nums">' + sum.redCount + '</span>', 'red')
      ];
      if (sum.noTargetCount > 0) {
        pillsHtml.push(mkTierBtn('none', 'No target: <span class="tabular-nums">' + sum.noTargetCount + '</span>', 'none'));
      }
      pillsEl.innerHTML = pillsHtml.join('');
    }

    var baseRows = lastAchData.rows;
    var filteredAchRows = state.achTierFilter === 'ALL'
      ? baseRows
      : baseRows.filter(function (r) { return r.tier === state.achTierFilter; });

    if (!filteredAchRows.length) {
      wrap.hidden = true;
      emptyEl.hidden = false;
      tbody.innerHTML = '';
      sortedAchRows = [];
      var emptyTitle = emptyEl.querySelector('.empty-state-title');
      var emptyDesc = emptyEl.querySelector('.empty-state-desc');
      if (emptyTitle) emptyTitle.textContent = 'Tidak ada salesman pada tier ' + (TIER_LABELS[state.achTierFilter] || state.achTierFilter);
      if (emptyDesc) {
        emptyDesc.innerHTML = 'Tidak ada salesman yang masuk kategori ini pada filter aktif. ' +
          '<button type="button" class="btn btn--secondary btn--sm" data-ach-tier-filter="ALL" style="margin-left:8px;">Tampilkan Semua</button>';
      }
      if (statusEl) statusEl.textContent = '0 dari ' + cfg.formatNum(baseRows.length) + ' salesman (Filter: ' + (TIER_LABELS[state.achTierFilter] || state.achTierFilter) + ')';
      if (noteEl) noteEl.textContent = 'Periode: ' + cfg.formatSelectedMonthsLabel(state.year, state.months, true) + ' | Toko: ' + (lastAchData.activeStoreName || 'All Stores');
      return;
    }

    wrap.hidden = false;
    emptyEl.hidden = true;
    wrap.scrollTop = 0;

    sortedAchRows = sortAchRowsList(filteredAchRows);
    var displayedActualSum = 0;
    for (var ai = 0; ai < sortedAchRows.length; ai++) {
      displayedActualSum += sortedAchRows[ai].actual || 0;
    }

    tbody.innerHTML = sortedAchRows.map(function (r) {
      var targetStr = r.target != null ? cfg.formatIDR(r.target) : 'No target';
      return '<tr>' +
        '<td><span class="rank-num' + (r.rank <= 3 ? ' rank-num--top' : '') + '">' + r.rank + '</span></td>' +
        '<td class="store-cell" title="' + cfg.escapeHtml(r.storeName) + '">' + cfg.escapeHtml(r.storeName) + '</td>' +
        '<td class="salesman-cell" title="' + cfg.escapeHtml(r.salesman) + '">' + cfg.escapeHtml(r.salesman) + '</td>' +
        '<td class="num tabular-nums">' + targetStr + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatIDR(r.actual) + '</td>' +
        '<td class="num">' + buildTrafficLightHtml(r.tier, r.achPct) + '</td>' +
        '</tr>';
    }).join('');

    if (statusEl) {
      statusEl.textContent = state.achTierFilter === 'ALL'
        ? cfg.formatNum(sortedAchRows.length) + ' salesman aktif pada periode terpilih'
        : cfg.formatNum(sortedAchRows.length) + ' dari ' + cfg.formatNum(baseRows.length) + ' salesman (Tier: ' + (TIER_LABELS[state.achTierFilter] || state.achTierFilter) + ')';
    }
    if (noteEl) {
      var parts = [
        'Periode: ' + cfg.formatSelectedMonthsLabel(state.year, state.months, true),
        'Toko: ' + (lastAchData.activeStoreName || 'All Stores'),
        'Total Actual: ' + cfg.formatIDR(displayedActualSum)
      ];
      if (lastAchData.excludedUnassignedCount > 0) {
        parts.push('Baris tanpa salesman dikecualikan (' + cfg.formatIDR(lastAchData.excludedUnassignedNet) + ')');
      }
      noteEl.textContent = parts.join(' | ');
    }
  }

  function updateAchievement() {
    if (!currentDataset) return;
    lastAchData = SPVDash.DataEngine.getSection4AchievementData(currentDataset, state);
    renderAchTable();
  }

  function updateAll() {
    if (!currentDataset) return;
    var cfg = SPVDash.Config;
    lastData = SPVDash.DataEngine.getSection4Data(currentDataset, state);

    document.getElementById('s4-summary-meta').textContent =
      cfg.formatNum(lastData.totalRows) + ' kombinasi Salesman × SKU 2 | Qty: ' +
      cfg.formatNum(lastData.totalQty) + ' unit | Net: ' + cfg.formatIDR(lastData.totalNet);

    var storeScopeEl = document.getElementById('s4-store-scope');
    if (storeScopeEl) {
      var stLabel = 'All Stores';
      if (state.store !== 'ALL') {
        var found = currentDataset.storeList.find(function (s) { return s.key === state.store; });
        stLabel = found ? found.name : state.store;
      }
      storeScopeEl.textContent = 'Cakupan toko: ' + stLabel;
    }

    renderTable();
  }

  function refreshTheme() {
    // HTML tables automatically inherit theme CSS variables
  }

  function getFiltersText() {
    var cfg = SPVDash.Config;
    var storeLabel = state.store === 'ALL' ? 'All Stores' : state.store;
    if (currentDataset && state.store !== 'ALL') {
      var found = currentDataset.storeList.find(function (s) { return s.key === state.store; });
      if (found) storeLabel = found.name;
    }
    var cat3Label = state.cat3 === 'ALL' ? 'All Category 3' : state.cat3;
    var brandLabel = state.brand === 'ALL' ? 'All Brands' : state.brand;
    var searchPart = state.search && state.search.trim() ? ' | Cari: "' + state.search.trim() + '"' : '';
    var tierPart = state.achTierFilter !== 'ALL' ? ' | Tier: ' + (TIER_LABELS[state.achTierFilter] || state.achTierFilter) : '';
    return 'Periode: ' + cfg.formatSelectedMonthsLabel(state.year, state.months) +
      ' | Toko: ' + storeLabel + ' | Category 3: ' + cat3Label + ' | Brand: ' + brandLabel + searchPart + tierPart;
  }

  function bindEvents() {
    var cat3Sel = document.getElementById('s4-cat3');
    var brSel = document.getElementById('s4-brand');
    var searchInput = document.getElementById('s4-search');
    var searchClear = document.getElementById('s4-search-clear');
    var tableWrap = document.getElementById('s4-table-wrap');
    var sortBtns = document.querySelectorAll('#s4-table [data-s4-sort]');
    var achSortBtns = document.querySelectorAll('#s4-ach-table [data-s4-ach-sort]');
    var achPillsEl = document.getElementById('s4-ach-summary-pills');
    var achTbodyEl = document.getElementById('s4-ach-tbody');
    var achEmptyEl = document.getElementById('s4-ach-empty');
    var exportBtn = document.getElementById('export-s4-btn');

    function handleTierClick(ev) {
      var btn = ev.target.closest('[data-ach-tier-filter]');
      if (!btn) return;
      var tier = btn.getAttribute('data-ach-tier-filter') || 'ALL';
      setAchTierFilter(tier);
    }
    if (achPillsEl) achPillsEl.addEventListener('click', handleTierClick);
    if (achTbodyEl) achTbodyEl.addEventListener('click', handleTierClick);
    if (achEmptyEl) achEmptyEl.addEventListener('click', handleTierClick);

    cat3Sel.addEventListener('change', function () {
      state.cat3 = cat3Sel.value;
      refreshBrandDropdown();
      updateAll();
    });

    brSel.addEventListener('change', function () {
      state.brand = brSel.value;
      updateAll();
    });

    var searchTimer = null;
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.search = searchInput.value;
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(function () {
          renderTable();
        }, 80);
      });

      searchInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && searchInput.value) {
          ev.stopPropagation();
          state.search = '';
          searchInput.value = '';
          if (searchTimer) clearTimeout(searchTimer);
          renderTable();
        }
      });
    }

    if (searchClear) {
      searchClear.addEventListener('click', function () {
        state.search = '';
        if (searchTimer) clearTimeout(searchTimer);
        if (searchInput) {
          searchInput.value = '';
          searchInput.focus();
        }
        renderTable();
      });
    }

    for (var i = 0; i < sortBtns.length; i++) {
      var btn = sortBtns[i].querySelector('.th-sort-btn') || sortBtns[i];
      btn.addEventListener('click', function (ev) {
        var th = ev.currentTarget.closest('[data-s4-sort]');
        if (!th) return;
        var col = th.getAttribute('data-s4-sort');
        if (state.sortBy === col) {
          state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sortBy = col;
          state.sortDir = (col === 'salesman' || col === 'sku2') ? 'asc' : 'desc';
        }
        renderTable();
      });
    }

    for (var ai = 0; ai < achSortBtns.length; ai++) {
      var aBtn = achSortBtns[ai].querySelector('.th-sort-btn') || achSortBtns[ai];
      aBtn.addEventListener('click', function (ev) {
        var th = ev.currentTarget.closest('[data-s4-ach-sort]');
        if (!th) return;
        var col = th.getAttribute('data-s4-ach-sort');
        if (state.achSortBy === col) {
          state.achSortDir = state.achSortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.achSortBy = col;
          state.achSortDir = (col === 'rank' || col === 'storeName' || col === 'salesman') ? 'asc' : 'desc';
        }
        renderAchTable();
      });
    }

    tableWrap.addEventListener('scroll', function () {
      if (tableWrap.scrollTop + tableWrap.clientHeight >= tableWrap.scrollHeight - 160) {
        appendNextChunk();
      }
    });

    exportBtn.addEventListener('click', async function () {
      exportBtn.disabled = true;
      try {
        await SPVDash.Exporter.exportSectionPng(document.getElementById('section-salesman'), {
          title: '4. Frontliner (Achievement by Salesman & Sales Pertype)',
          filtersText: getFiltersText(),
          updatedText: SPVDash.Config.formatDateTime(currentDataset.meta.uploadedAt),
          fileName: 'SPV-4-Frontliner-' + state.year + '.png'
        });
        SPVDash.Motion.toast('Export PNG Section 4 berhasil.', 'success');
      } catch (err) {
        SPVDash.Motion.toast(err.message || 'Gagal mengekspor Section 4.', 'error');
      } finally {
        exportBtn.disabled = false;
      }
    });
  }

  function setAchTierFilter(tier) {
    var nextTier = tier || 'ALL';
    if (nextTier !== 'ALL' && state.achTierFilter === nextTier) {
      state.achTierFilter = 'ALL';
    } else {
      state.achTierFilter = nextTier;
    }
    renderAchTable();
  }

  var eventsBound = false;
  function mount(dataset, gf) {
    currentDataset = dataset;
    state.achTierFilter = 'ALL';
    if (!eventsBound) {
      bindEvents();
      eventsBound = true;
    }
    syncFromGlobalFilters(dataset, gf);
    populateFilters();
    updateAll();
    updateAchievement();
  }

  function setGlobalFilters(gf) {
    if (!currentDataset) return;
    syncFromGlobalFilters(currentDataset, gf);
    refreshBrandDropdown();
    updateAll();
    updateAchievement();
  }

  SPVDash.Section4 = {
    mount: mount,
    setGlobalFilters: setGlobalFilters,
    setAchTierFilter: setAchTierFilter,
    refreshTheme: refreshTheme,
    getState: function () { return Object.assign({}, state, { months: state.months.slice() }); },
    getLastData: function () { return lastData; },
    getSortedRows: function () { return sortedRows; },
    getLastAchData: function () { return lastAchData; },
    getSortedAchRows: function () { return sortedAchRows; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
