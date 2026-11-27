/* ==========================================================================
   SPV Sales & Stock Dashboard - Section 6: Weekly Analysis (WoW Mon-Sun)
   Global Filters + Brand WoW Chart + Narrative + SKU/Brand/Store/Salesman Movers
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});

  var state = {
    year: null,
    months: [],
    store: 'ALL',
    moverFilter: 'ALL' // 'ALL' | 'UP' | 'DOWN' | 'SIG'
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

    var rawStore = gf && gf.store != null ? cfg.normStr(gf.store) : (state.store || 'ALL');
    if (rawStore && rawStore !== 'ALL') {
      var matchedStore = dataset.storeList.find(function (s) { return s.key === rawStore; });
      state.store = matchedStore ? matchedStore.key : rawStore;
    } else {
      state.store = 'ALL';
    }
  }

  function buildChangeIndicatorHtml(item, opts) {
    opts = opts || {};
    var cfg = SPVDash.Config;
    var dir = item.direction || 'flat';
    var arrow = dir === 'up' ? '&#9650;' : (dir === 'down' ? '&#9660;' : '&#8226;');
    var chipCls = 'wow-chip--flat';
    var chipText = '0.0%';

    if (item.isNew) {
      chipCls = 'wow-chip--new';
      chipText = 'baru';
    } else if (item.pctChange != null) {
      chipCls = dir === 'up' ? 'wow-chip--up' : (dir === 'down' ? 'wow-chip--down' : 'wow-chip--flat');
      chipText = cfg.formatSignedPct(item.pctChange);
    } else if (dir === 'up') {
      chipCls = 'wow-chip--up';
      chipText = 'Naik';
    } else if (dir === 'down') {
      chipCls = 'wow-chip--down';
      chipText = 'Turun';
    }

    var sigBadge = '';
    if (item.isSignificant && !opts.omitSigBadge) {
      var sigCls = dir === 'down' ? 'sig-badge--down' : 'sig-badge--up';
      sigBadge = '<span class="sig-badge ' + sigCls + '">SIGNIFIKAN</span>';
    }

    return '<span class="wow-change-wrap">' +
      '<span class="wow-arrow wow-arrow--' + dir + '" aria-hidden="true">' + arrow + '</span>' +
      '<span class="wow-chip ' + chipCls + ' tabular-nums">' + cfg.escapeHtml(chipText) + '</span>' +
      sigBadge +
      '</span>';
  }

  function renderPeriodHeader(data) {
    var cfg = SPVDash.Config;
    var currEl = document.getElementById('s6-curr-range');
    var prevEl = document.getElementById('s6-prev-range');
    var fbEl = document.getElementById('s6-fallback-badge');
    var thNoteEl = document.getElementById('s6-threshold-note');

    if (currEl) currEl.textContent = data.currRangeLabel || '-';
    if (prevEl) prevEl.textContent = data.prevRangeLabel || '-';
    if (fbEl) {
      if (data.usedFallbackWindow && data.fallbackReason) {
        fbEl.hidden = false;
        fbEl.textContent = data.fallbackReason;
      } else {
        fbEl.hidden = true;
        fbEl.textContent = '';
      }
    }
    if (thNoteEl && data.thresholds) {
      var t = data.thresholds;
      thNoteEl.textContent = 'Ambang Signifikan: |%| >= ' + t.pctMin + '% & selisih >= ' +
        cfg.formatCompactIDR(t.skuAbsMin) + ' (SKU) / ' +
        cfg.formatCompactIDR(t.salesmanAbsMin) + ' (Salesman) / ' +
        cfg.formatCompactIDR(t.brandAbsMin) + ' (Brand & Toko)';
    }
  }

  function renderKpis(data) {
    var cfg = SPVDash.Config;
    var motion = SPVDash.Motion;
    var tot = data.totals;
    var asp = data.asp;
    var sig = data.significantCounts;

    // 1. Total Net WoW
    motion.animateNumber(document.getElementById('s6-kpi-net'), tot.currNet, {
      formatter: cfg.formatIDR
    });
    var netChipEl = document.getElementById('s6-kpi-net-chip');
    var netSubEl = document.getElementById('s6-kpi-net-sub');
    if (netChipEl) netChipEl.innerHTML = buildChangeIndicatorHtml(tot);
    if (netSubEl) {
      var deltaSign = tot.deltaNet > 0 ? '+' : '';
      netSubEl.textContent = 'Pekan lalu: ' + cfg.formatIDR(tot.prevNet) + ' (' + deltaSign + cfg.formatCompactIDR(tot.deltaNet) + ')';
    }

    // 2. ASP DEVICE WoW
    motion.animateNumber(document.getElementById('s6-kpi-asp'), asp.currAsp, {
      formatter: cfg.formatIDR
    });
    var aspChipEl = document.getElementById('s6-kpi-asp-chip');
    var aspSubEl = document.getElementById('s6-kpi-asp-sub');
    if (aspChipEl) aspChipEl.innerHTML = buildChangeIndicatorHtml(asp);
    if (aspSubEl) {
      var aspSign = asp.deltaAsp > 0 ? '+' : '';
      aspSubEl.textContent = 'Pekan lalu: ' + cfg.formatIDR(asp.prevAsp) + ' (' + aspSign + cfg.formatCompactIDR(asp.deltaAsp) + ')';
    }

    // 3. Volume DEVICE Qty WoW
    motion.animateNumber(document.getElementById('s6-kpi-qty'), asp.currDevQty, {
      formatter: function (v) { return cfg.formatNum(v) + ' unit'; }
    });
    var qtyChipEl = document.getElementById('s6-kpi-qty-chip');
    var qtySubEl = document.getElementById('s6-kpi-qty-sub');
    var qtyDir = asp.qtyDelta > 0 ? 'up' : (asp.qtyDelta < 0 ? 'down' : 'flat');
    if (qtyChipEl) {
      qtyChipEl.innerHTML = buildChangeIndicatorHtml({
        direction: qtyDir,
        isNew: asp.prevDevQty === 0 && asp.currDevQty > 0,
        pctChange: asp.qtyPctChange,
        isSignificant: false
      }, { omitSigBadge: true });
    }
    if (qtySubEl) {
      var qSign = asp.qtyDelta > 0 ? '+' : '';
      qtySubEl.textContent = 'Pekan lalu: ' + cfg.formatNum(asp.prevDevQty) + ' unit (' + qSign + cfg.formatNum(asp.qtyDelta) + ' unit)';
    }

    // 4. Significant Movers Count
    motion.animateNumber(document.getElementById('s6-kpi-sig'), sig.total, {
      formatter: function (v) { return cfg.formatNum(v) + ' item'; }
    });
    var sigSubEl = document.getElementById('s6-kpi-sig-sub');
    if (sigSubEl) {
      sigSubEl.innerHTML = '<span class="wow-arrow wow-arrow--up" aria-hidden="true">&#9650;</span> ' +
        sig.up + ' naik &middot; <span class="wow-arrow wow-arrow--down" aria-hidden="true">&#9660;</span> ' +
        sig.down + ' turun';
    }
  }

  function renderNarrative(data) {
    var cfg = SPVDash.Config;
    var listEl = document.getElementById('s6-narrative-list');
    if (!listEl) return;
    var lines = data.narrativeSentences || [];
    listEl.innerHTML = lines.map(function (sentence) {
      return '<li>' + cfg.escapeHtml(sentence) + '</li>';
    }).join('');
  }

  function renderBrandWowChart(data) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s6-brand-wow');
    var emptyEl = document.getElementById('empty-s6-brand-wow');
    if (!dom || !emptyEl) return;

    var brandRows = (data.brands && data.brands.allMovers) ? data.brands.allMovers.slice() : [];
    brandRows.sort(function (a, b) {
      return Math.max(b.currNet, b.prevNet) - Math.max(a.currNet, a.prevNet) || b.currNet - a.currNet;
    });
    var topBrands = brandRows.slice(0, 8);

    if (!topBrands.length) {
      SPVDash.Exporter.disposeChart('chart-s6-brand-wow');
      dom.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s6-brand-wow');

    chart.setOption({
      animationDuration: 260,
      animationEasing: 'cubicOut',
      grid: { left: 10, right: 12, top: 38, bottom: 26, containLabel: true },
      legend: {
        top: 0,
        right: 4,
        itemWidth: 12,
        itemHeight: 8,
        textStyle: { color: th.textSecondary, fontSize: 11, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        data: ['Pekan Lalu (' + data.prevRangeLabel + ')', 'Pekan Ini (' + data.currRangeLabel + ')']
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'shadow' },
        formatter: function (params) {
          if (!params || !params.length) return '';
          var row = topBrands[params[0].dataIndex];
          var pctStr = row.isNew ? 'baru' : (row.pctChange != null ? cfg.formatSignedPct(row.pctChange) : '-');
          var deltaSign = row.deltaNet > 0 ? '+' : '';
          var sigTag = row.isSignificant ? ' <b>[SIGNIFIKAN]</b>' : '';
          return [
            '<strong>' + cfg.escapeHtml(row.label) + '</strong>' + sigTag,
            'Pekan Lalu: <b>' + cfg.formatIDR(row.prevNet) + '</b> (' + cfg.formatNum(row.prevQty) + ' unit)',
            'Pekan Ini: <b>' + cfg.formatIDR(row.currNet) + '</b> (' + cfg.formatNum(row.currQty) + ' unit)',
            'Perubahan: <b>' + deltaSign + cfg.formatIDR(row.deltaNet) + ' (' + cfg.escapeHtml(pctStr) + ')</b>'
          ].join('<br/>');
        }
      },
      xAxis: {
        type: 'category',
        splitLine: { show: false },
        data: topBrands.map(function (r) { return r.label; }),
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: { interval: 0, color: th.textPrimary, fontWeight: 700, fontSize: 10.5 }
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: th.splitLine } },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: th.textMuted,
          fontSize: 10.5,
          formatter: function (v) { return cfg.formatCompactIDR(v); }
        }
      },
      series: [
        {
          name: 'Pekan Lalu (' + data.prevRangeLabel + ')',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: {
            color: th.mutedLine,
            opacity: 0.58,
            borderRadius: [7, 7, 0, 0]
          },
          data: topBrands.map(function (r) { return r.prevNet; })
        },
        {
          name: 'Pekan Ini (' + data.currRangeLabel + ')',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: {
            borderRadius: [7, 7, 0, 0],
            color: function (p) {
              var row = topBrands[p.dataIndex];
              if (!row) return th.accentBlue;
              if (row.deltaNet > 0) return th.accentEmerald;
              if (row.deltaNet < 0) return th.accentRose;
              return th.accentBlue;
            }
          },
          label: {
            show: true,
            position: 'top',
            fontSize: 10,
            fontWeight: 700,
            fontFamily: 'Plus Jakarta Sans, sans-serif',
            color: th.textPrimary,
            formatter: function (p) {
              var row = topBrands[p.dataIndex];
              if (!row) return '';
              if (row.isNew) return 'baru';
              if (row.pctChange == null) return '';
              return cfg.formatSignedPct(row.pctChange);
            }
          },
          data: topBrands.map(function (r) { return r.currNet; })
        }
      ]
    }, true);
  }

  function selectMoverRows(group, filterMode, maxAll, maxFiltered) {
    if (!group) return [];
    if (filterMode === 'UP') {
      return (group.upList || []).slice(0, maxFiltered);
    }
    if (filterMode === 'DOWN') {
      return (group.downList || []).slice(0, maxFiltered);
    }
    if (filterMode === 'SIG') {
      return (group.allMovers || []).filter(function (r) { return r.isSignificant; }).slice(0, maxFiltered);
    }
    if (!maxAll || (group.allMovers || []).length <= maxAll) {
      return group.allMovers || [];
    }
    // In 'ALL' mode on large tables, balance top gainers & top decliners sorted by |deltaNet|
    var half = Math.ceil(maxAll / 2);
    var picked = [];
    var seen = Object.create(null);
    var ups = (group.upList || []).slice(0, half);
    var downs = (group.downList || []).slice(0, half);
    for (var i = 0; i < ups.length; i++) {
      seen[ups[i].key] = true;
      picked.push(ups[i]);
    }
    for (var j = 0; j < downs.length; j++) {
      if (!seen[downs[j].key]) {
        seen[downs[j].key] = true;
        picked.push(downs[j]);
      }
    }
    picked.sort(function (a, b) {
      return Math.abs(b.deltaNet) - Math.abs(a.deltaNet) || Math.abs(b.currNet) - Math.abs(a.currNet);
    });
    return picked.slice(0, maxAll);
  }

  function renderMoverTable(opts) {
    var cfg = SPVDash.Config;
    var rows = selectMoverRows(opts.group, state.moverFilter, opts.maxAll, opts.maxFiltered);
    var totalCount = (opts.group && opts.group.allMovers) ? opts.group.allMovers.length : 0;

    var countEl = document.getElementById(opts.countId);
    var wrapEl = document.getElementById(opts.wrapId);
    var tbodyEl = document.getElementById(opts.tbodyId);
    var emptyEl = document.getElementById(opts.emptyId);
    if (!wrapEl || !tbodyEl || !emptyEl) return;

    if (countEl) {
      countEl.textContent = rows.length + ' / ' + totalCount;
    }

    if (!rows.length) {
      wrapEl.hidden = true;
      emptyEl.hidden = false;
      tbodyEl.innerHTML = '';
      return;
    }

    wrapEl.hidden = false;
    emptyEl.hidden = true;

    tbodyEl.innerHTML = rows.map(function (r) {
      var rowCls = r.isSignificant ? (r.direction === 'down' ? ' class="wow-row--sig-down"' : ' class="wow-row--sig-up"') : '';
      var deltaSign = r.deltaNet > 0 ? '+' : '';
      var deltaCls = r.deltaNet > 0 ? 'wow-delta--up' : (r.deltaNet < 0 ? 'wow-delta--down' : '');
      var subHtml = r.subLabel ? '<span class="sku-sub">' + cfg.escapeHtml(r.subLabel) + '</span>' : '';
      var fullTitle = r.label + (r.subLabel ? ' (' + r.subLabel + ')' : '') +
        ' | Pekan Lalu: ' + cfg.formatIDR(r.prevNet) +
        ' | Pekan Ini: ' + cfg.formatIDR(r.currNet) +
        ' | Selisih: ' + deltaSign + cfg.formatIDR(r.deltaNet);

      return '<tr' + rowCls + '>' +
        '<td class="sku-cell" title="' + cfg.escapeHtml(fullTitle) + '">' +
        '  <span class="sku-main">' + cfg.escapeHtml(r.label) + '</span>' +
        subHtml +
        '</td>' +
        '<td class="num tabular-nums">' + cfg.formatCompactIDR(r.prevNet) + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatCompactIDR(r.currNet) + '</td>' +
        '<td class="num tabular-nums ' + deltaCls + '">' + deltaSign + cfg.formatCompactIDR(r.deltaNet) + '</td>' +
        '<td class="num">' + buildChangeIndicatorHtml(r) + '</td>' +
        '</tr>';
    }).join('');
  }

  function renderAllMoverTables(data) {
    renderMoverTable({
      group: data.skus,
      maxAll: 16,
      maxFiltered: 24,
      countId: 's6-count-sku',
      wrapId: 's6-table-wrap-sku',
      tbodyId: 's6-tbody-sku',
      emptyId: 's6-empty-sku'
    });
    renderMoverTable({
      group: data.brands,
      maxAll: 20,
      maxFiltered: 20,
      countId: 's6-count-brand',
      wrapId: 's6-table-wrap-brand',
      tbodyId: 's6-tbody-brand',
      emptyId: 's6-empty-brand'
    });
    renderMoverTable({
      group: data.stores,
      maxAll: 20,
      maxFiltered: 20,
      countId: 's6-count-store',
      wrapId: 's6-table-wrap-store',
      tbodyId: 's6-tbody-store',
      emptyId: 's6-empty-store'
    });
    renderMoverTable({
      group: data.salesmen,
      maxAll: 16,
      maxFiltered: 24,
      countId: 's6-count-salesman',
      wrapId: 's6-table-wrap-salesman',
      tbodyId: 's6-tbody-salesman',
      emptyId: 's6-empty-salesman'
    });
  }

  function syncMoverFilterButtons() {
    var btns = document.querySelectorAll('[data-s6-filter]');
    for (var i = 0; i < btns.length; i++) {
      var mode = btns[i].getAttribute('data-s6-filter');
      var act = mode === state.moverFilter;
      btns[i].classList.toggle('is-active', act);
      btns[i].setAttribute('aria-pressed', act ? 'true' : 'false');
    }
  }

  function updateAll() {
    if (!currentDataset) return;
    lastData = SPVDash.DataEngine.getSection6Data(currentDataset, state);

    var bodyEl = document.getElementById('s6-body');
    var emptyEl = document.getElementById('s6-empty');
    if (!lastData.hasEnoughWeeks || !lastData.hasData) {
      SPVDash.Exporter.disposeChart('chart-s6-brand-wow');
      if (bodyEl) bodyEl.hidden = true;
      if (emptyEl) {
        emptyEl.hidden = false;
        var titleEl = emptyEl.querySelector('.empty-state-title');
        var descEl = emptyEl.querySelector('.empty-state-desc');
        if (!lastData.hasEnoughWeeks) {
          if (titleEl) titleEl.textContent = 'Minimal 2 pekan diperlukan untuk analisis WoW';
          if (descEl) descEl.textContent = 'Dataset saat ini hanya memiliki ' + (lastData.availableWeekCount || 0) + ' pekan kalender.';
        } else {
          if (titleEl) titleEl.textContent = 'Belum ada transaksi pada 2 pekan pembanding';
          if (descEl) descEl.textContent = 'Toko "' + (lastData.activeStoreName || 'Terpilih') + '" belum memiliki penjualan pada ' + (lastData.prevRangeLabel || '-') + ' maupun ' + (lastData.currRangeLabel || '-') + '.';
        }
      }
      renderPeriodHeader(lastData);
      return;
    }

    if (bodyEl) bodyEl.hidden = false;
    if (emptyEl) emptyEl.hidden = true;

    renderPeriodHeader(lastData);
    renderKpis(lastData);
    renderNarrative(lastData);
    renderBrandWowChart(lastData);
    syncMoverFilterButtons();
    renderAllMoverTables(lastData);
  }

  function refreshTheme() {
    if (lastData && lastData.hasEnoughWeeks && lastData.hasData) {
      renderBrandWowChart(lastData);
    }
  }

  function getFiltersText() {
    var cfg = SPVDash.Config;
    var storeLabel = state.store === 'ALL' ? 'All Stores' : state.store;
    if (currentDataset && state.store !== 'ALL') {
      var found = currentDataset.storeList.find(function (s) { return s.key === state.store; });
      if (found) storeLabel = found.name;
    }
    var rangePart = lastData && lastData.currRangeLabel
      ? ' | Pekan: ' + lastData.currRangeLabel + ' vs ' + lastData.prevRangeLabel
      : '';
    return 'Periode: ' + cfg.formatSelectedMonthsLabel(state.year, state.months) +
      ' | Toko: ' + storeLabel + rangePart;
  }

  function bindEvents() {
    var filterWrap = document.getElementById('s6-mover-filter-group');
    var exportBtn = document.getElementById('export-s6-btn');

    if (filterWrap) {
      filterWrap.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-s6-filter]');
        if (!btn) return;
        var mode = btn.getAttribute('data-s6-filter') || 'ALL';
        if (mode === state.moverFilter) return;
        state.moverFilter = mode;
        syncMoverFilterButtons();
        if (lastData && lastData.hasEnoughWeeks && lastData.hasData) {
          renderAllMoverTables(lastData);
        }
      });
    }

    if (exportBtn) {
      exportBtn.addEventListener('click', async function () {
        exportBtn.disabled = true;
        try {
          await SPVDash.Exporter.exportSectionPng(document.getElementById('section-weekly'), {
            title: '6. Analysis Weekly (Analisis Mingguan WoW)',
            filtersText: getFiltersText(),
            updatedText: SPVDash.Config.formatDateTime(currentDataset.meta.uploadedAt),
            fileName: 'SPV-6-Analysis-Weekly-' + state.year + '.png'
          });
          SPVDash.Motion.toast('Export PNG Section 6 berhasil.', 'success');
        } catch (err) {
          SPVDash.Motion.toast(err.message || 'Gagal mengekspor Section 6.', 'error');
        } finally {
          exportBtn.disabled = false;
        }
      });
    }
  }

  var eventsBound = false;
  function mount(dataset, gf) {
    currentDataset = dataset;
    state.moverFilter = 'ALL';
    if (!eventsBound) {
      bindEvents();
      eventsBound = true;
    }
    syncFromGlobalFilters(dataset, gf);
    updateAll();
  }

  function setGlobalFilters(gf) {
    if (!currentDataset) return;
    syncFromGlobalFilters(currentDataset, gf);
    updateAll();
  }

  SPVDash.Section6 = {
    mount: mount,
    setGlobalFilters: setGlobalFilters,
    refreshTheme: refreshTheme,
    getState: function () { return Object.assign({}, state, { months: state.months.slice() }); },
    getLastData: function () { return lastData; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
