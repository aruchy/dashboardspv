/* ==========================================================================
   SPV Sales & Stock Dashboard - Section 2: Product (Top 10 Chart + Top 20 Table)
   Synced with Global Filters (Year, Month, Store) + Category 2 & Brand filters.
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});

  var state = {
    year: null,
    months: [],
    store: 'ALL',
    brand: 'ALL',
    cat2: 'ALL'
  };

  var currentDataset = null;
  var lastData = null;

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
    state.store = gf && gf.store ? gf.store : 'ALL';
  }

  function refreshBrandDropdown() {
    if (!currentDataset) return;
    var cfg = SPVDash.Config;
    var brands = SPVDash.DataEngine.getSection2AvailableBrands(currentDataset, state);
    if (state.brand !== 'ALL' && !brands.some(function (b) { return b.key === state.brand; })) {
      state.brand = 'ALL';
    }
    var brSel = document.getElementById('s2-brand');
    if (brSel) {
      brSel.innerHTML = '<option value="ALL">All Brands</option>' + brands.map(function (b) {
        return '<option value="' + cfg.escapeHtml(b.key) + '"' + (b.key === state.brand ? ' selected' : '') + '>' + cfg.escapeHtml(b.key) + '</option>';
      }).join('');
      brSel.value = state.brand;
    }
  }

  function populateFilters(dataset) {
    var cfg = SPVDash.Config;

    var cat2List = (dataset.meta.deviceCat2List && dataset.meta.deviceCat2List.length)
      ? dataset.meta.deviceCat2List
      : cfg.RUNRATE_CATEGORIES;
    if (state.cat2 !== 'ALL' && cat2List.indexOf(state.cat2) === -1) {
      state.cat2 = 'ALL';
    }
    var catSel = document.getElementById('s2-cat2');
    if (catSel) {
      catSel.innerHTML = '<option value="ALL">All Categories</option>' + cat2List.map(function (c) {
        return '<option value="' + cfg.escapeHtml(c) + '"' + (c === state.cat2 ? ' selected' : '') + '>' + cfg.escapeHtml(c) + '</option>';
      }).join('');
      catSel.value = state.cat2;
    }

    refreshBrandDropdown();
  }

  function renderPanel(opts) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var allTop20 = opts.rows || [];
    var chartTop10 = allTop20.slice(0, 10);

    var chartDom = document.getElementById(opts.chartId);
    var tableWrap = document.getElementById(opts.tableWrapId);
    var tbody = document.getElementById(opts.tbodyId);
    var emptyEl = document.getElementById(opts.emptyId);
    var isQtyMode = opts.mode === 'qty';

    if (allTop20.length === 0) {
      SPVDash.Exporter.disposeChart(opts.chartId);
      chartDom.hidden = true;
      tableWrap.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    chartDom.hidden = false;
    tableWrap.hidden = false;
    emptyEl.hidden = true;

    var chart = SPVDash.Exporter.getOrInitChart(chartDom, opts.chartId);
    var reversed = chartTop10.slice().reverse();

    chart.setOption({
      animationDuration: 260,
      grid: { left: 10, right: 68, top: 8, bottom: 16, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'shadow' },
        formatter: function (params) {
          var item = reversed[params[0].dataIndex];
          var share = isQtyMode ? item.shareQtyPct : item.shareValPct;
          return '<strong>' + cfg.escapeHtml(item.sku) + '</strong> (' + cfg.escapeHtml(item.brand) + ')<br/>' +
            'Qty: <b>' + cfg.formatNum(item.qty) + '</b> | Value: <b>' + cfg.formatIDR(item.net) + '</b><br/>' +
            'Share: <b>' + cfg.formatPct(share) + '</b>';
        }
      },
      xAxis: {
        type: 'value',
        splitNumber: 3,
        splitLine: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          hideOverlap: true,
          color: th.textMuted,
          fontSize: 10,
          formatter: function (v) { return isQtyMode ? cfg.formatNum(v) : cfg.formatCompactIDR(v); }
        }
      },
      yAxis: {
        type: 'category',
        splitLine: { show: false },
        data: reversed.map(function (r) { return r.sku; }),
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: {
          color: th.textPrimary,
          fontWeight: 600,
          fontSize: 10.5,
          width: 155,
          overflow: 'truncate'
        }
      },
      series: [{
        type: 'bar',
        barMaxWidth: 18,
        itemStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 1,
            y2: 0,
            colorStops: isQtyMode
              ? [{ offset: 0, color: th.accentCyan }, { offset: 1, color: th.accentViolet }]
              : [{ offset: 0, color: th.accentBlue }, { offset: 1, color: th.accentEmerald }]
          },
          borderRadius: [0, 10, 10, 0]
        },
        label: {
          show: true,
          position: 'right',
          color: th.textPrimary,
          fontWeight: 700,
          fontSize: 10.5,
          formatter: function (p) {
            return isQtyMode ? cfg.formatNum(p.value) : cfg.formatCompactIDR(p.value);
          }
        },
        data: reversed.map(function (r) { return isQtyMode ? r.qty : r.net; })
      }]
    }, true);

    tbody.innerHTML = allTop20.map(function (r, idx) {
      var rank = idx + 1;
      var share = isQtyMode ? r.shareQtyPct : r.shareValPct;
      return '<tr>' +
        '<td><span class="rank-num' + (rank <= 3 ? ' rank-num--top' : '') + '">' + rank + '</span></td>' +
        '<td class="sku-cell" title="' + cfg.escapeHtml(r.sku) + '">' + cfg.escapeHtml(r.sku) + '</td>' +
        '<td><span class="brand-tag">' + cfg.escapeHtml(r.brand) + '</span></td>' +
        '<td class="num tabular-nums">' + cfg.formatNum(r.qty) + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatIDR(r.net) + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatPct(share) + '</td>' +
        '</tr>';
    }).join('');
  }

  function renderAllVisuals(data) {
    renderPanel({
      mode: 'qty',
      rows: data.topQty,
      chartId: 'chart-s2-qty',
      tableWrapId: 's2-table-qty-wrap',
      tbodyId: 's2-tbody-qty',
      emptyId: 'empty-s2-qty'
    });

    renderPanel({
      mode: 'value',
      rows: data.topValue,
      chartId: 'chart-s2-val',
      tableWrapId: 's2-table-val-wrap',
      tbodyId: 's2-tbody-val',
      emptyId: 'empty-s2-val'
    });
  }

  function updateAll() {
    if (!currentDataset) return;
    var cfg = SPVDash.Config;
    lastData = SPVDash.DataEngine.getSection2Data(currentDataset, state);

    document.getElementById('s2-total-basis').textContent =
      'Total DEVICE terfilter: ' + cfg.formatNum(lastData.filteredDeviceQty) + ' unit | ' + cfg.formatIDR(lastData.filteredDeviceNet);

    renderAllVisuals(lastData);
  }

  function refreshTheme() {
    if (lastData) renderAllVisuals(lastData);
  }

  function getFiltersText() {
    var cfg = SPVDash.Config;
    var storeLabel = state.store === 'ALL' ? 'All Stores' : state.store;
    if (currentDataset && state.store !== 'ALL') {
      var found = currentDataset.storeList.find(function (s) { return s.key === state.store; });
      if (found) storeLabel = found.name;
    }
    var brandLabel = state.brand === 'ALL' ? 'All Brands' : state.brand;
    var catLabel = state.cat2 === 'ALL' ? 'All Categories' : state.cat2;
    return 'Periode: ' + cfg.formatSelectedMonthsLabel(state.year, state.months) +
      ' | Toko: ' + storeLabel + ' | Kat 2: ' + catLabel + ' | Brand: ' + brandLabel;
  }

  function bindEvents() {
    var brSel = document.getElementById('s2-brand');
    var catSel = document.getElementById('s2-cat2');
    var exportBtn = document.getElementById('export-s2-btn');

    catSel.addEventListener('change', function () {
      state.cat2 = catSel.value;
      refreshBrandDropdown();
      updateAll();
    });

    brSel.addEventListener('change', function () {
      state.brand = brSel.value;
      updateAll();
    });

    exportBtn.addEventListener('click', async function () {
      exportBtn.disabled = true;
      try {
        await SPVDash.Exporter.exportSectionPng(document.getElementById('section-sku'), {
          title: '2. Product (Top SKU)',
          filtersText: getFiltersText(),
          updatedText: SPVDash.Config.formatDateTime(currentDataset.meta.uploadedAt),
          fileName: 'SPV-2-Product-' + state.year + '.png'
        });
        SPVDash.Motion.toast('Export PNG Section 2 berhasil.', 'success');
      } catch (err) {
        SPVDash.Motion.toast(err.message || 'Gagal mengekspor Section 2.', 'error');
      } finally {
        exportBtn.disabled = false;
      }
    });
  }

  var eventsBound = false;
  function mount(dataset, gf) {
    currentDataset = dataset;
    if (!eventsBound) {
      bindEvents();
      eventsBound = true;
    }
    syncFromGlobalFilters(dataset, gf);
    populateFilters(dataset);
    updateAll();
  }

  function setGlobalFilters(gf) {
    if (!currentDataset) return;
    syncFromGlobalFilters(currentDataset, gf);
    refreshBrandDropdown();
    updateAll();
  }

  SPVDash.Section2 = {
    mount: mount,
    setGlobalFilters: setGlobalFilters,
    refreshTheme: refreshTheme,
    getState: function () { return Object.assign({}, state, { months: state.months.slice() }); },
    getLastData: function () { return lastData; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
