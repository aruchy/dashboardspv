/* ==========================================================================
   SPV Sales & Stock Dashboard - Section 5: Payment, Bank & SKU 2 Order Amount
   Global Filters + Cascading Jenis->Bank + Column Chart + Bank Treemap + SKU 2 Bar
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});

  var state = {
    year: null,
    months: [],
    store: 'ALL',
    jenis: 'ALL',
    bank: 'ALL'
  };

  var currentDataset = null;
  var lastData = null;

  function syncFromGlobalFilters(dataset, gf) {
    var cfg = SPVDash.Config;
    var years = (dataset.meta.paymentYears && dataset.meta.paymentYears.length)
      ? dataset.meta.paymentYears
      : (dataset.meta.years || []);
    var targetYear = gf && gf.year != null ? Number(gf.year) : state.year;
    if (!targetYear && years.length) {
      targetYear = years[years.length - 1];
    }
    state.year = targetYear;

    var availMonths = (targetYear && dataset.meta.monthsByYear && dataset.meta.monthsByYear[targetYear]) ||
      (targetYear && dataset.meta.paymentMonthsByYear && dataset.meta.paymentMonthsByYear[targetYear]) || [1];
    var validSel = cfg.normalizeMonthSelection((gf && gf.months) || state.months);
    state.months = validSel.length ? validSel : [availMonths[availMonths.length - 1]];
    state.store = gf && gf.store ? gf.store : 'ALL';
  }

  function refreshBankDropdown() {
    if (!currentDataset) return;
    var cfg = SPVDash.Config;
    var bankList = SPVDash.DataEngine.getSection5AvailableBanks(currentDataset, state.jenis);
    if (state.bank !== 'ALL' && !bankList.some(function (b) { return b.key === state.bank; })) {
      state.bank = 'ALL';
    }
    var bankSel = document.getElementById('s5-bank');
    if (bankSel) {
      bankSel.innerHTML = '<option value="ALL">All Banks</option>' + bankList.map(function (bk) {
        return '<option value="' + cfg.escapeHtml(bk.key) + '"' + (bk.key === state.bank ? ' selected' : '') + '>' + cfg.escapeHtml(bk.name) + '</option>';
      }).join('');
    }
  }

  function populateFilters(dataset) {
    var cfg = SPVDash.Config;
    var hasPay = Boolean(dataset.meta.hasPaymentSheet && dataset.paymentAgg && dataset.paymentAgg.length);

    var bodyEl = document.getElementById('s5-body');
    var emptySheetEl = document.getElementById('s5-no-sheet');
    var controlsEl = document.getElementById('s5-controls');

    if (!hasPay) {
      bodyEl.hidden = true;
      emptySheetEl.hidden = false;
      if (controlsEl) {
        var selects = controlsEl.querySelectorAll('select');
        for (var i = 0; i < selects.length; i++) selects[i].disabled = true;
      }
      return;
    }

    bodyEl.hidden = false;
    emptySheetEl.hidden = true;
    if (controlsEl) {
      var selects2 = controlsEl.querySelectorAll('select');
      for (var j = 0; j < selects2.length; j++) selects2[j].disabled = false;
    }

    var jenisList = (dataset.jenisList || []).slice().sort(function (a, b) {
      return a.name.localeCompare(b.name);
    });
    if (state.jenis !== 'ALL' && !jenisList.some(function (jn) { return jn.key === state.jenis; })) {
      state.jenis = 'ALL';
    }
    document.getElementById('s5-jenis').innerHTML = '<option value="ALL">All Jenis</option>' + jenisList.map(function (jn) {
      return '<option value="' + cfg.escapeHtml(jn.key) + '"' + (jn.key === state.jenis ? ' selected' : '') + '>' + cfg.escapeHtml(jn.name) + '</option>';
    }).join('');

    refreshBankDropdown();
  }

  function renderKpis(data) {
    var cfg = SPVDash.Config;
    var motion = SPVDash.Motion;

    motion.animateNumber(document.getElementById('s5-kpi-amount'), data.totalAmount, {
      formatter: cfg.formatIDR
    });
    motion.animateNumber(document.getElementById('s5-kpi-tx'), data.totalTx, {
      formatter: function (v) { return cfg.formatNum(v) + ' transaksi'; }
    });

    var topEl = document.getElementById('s5-kpi-top-bank');
    var topSubEl = document.getElementById('s5-kpi-top-bank-sub');
    if (data.topBank) {
      topEl.textContent = data.topBank.name;
      topSubEl.textContent = cfg.formatPct(data.topBank.sharePct) + ' · ' + cfg.formatIDR(data.topBank.value);
    } else {
      topEl.textContent = '-';
      topSubEl.textContent = 'Tidak ada data bank pada filter ini';
    }
  }

  // Item 12: Chart 1: Vertical COLUMN bar chart (X = selected months, Y = Amount)
  function renderMonthlyColumnBar(data) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s5-monthly');
    var emptyEl = document.getElementById('empty-s5-monthly');

    var hasAny = data.monthlyBars && data.monthlyBars.some(function (b) { return b.amount !== 0; });
    if (!hasAny) {
      SPVDash.Exporter.disposeChart('chart-s5-monthly');
      dom.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s5-monthly');
    var ordered = data.monthlyBars.slice();

    var echartsLib = root.echarts;
    var colFill = (echartsLib && echartsLib.graphic && echartsLib.graphic.LinearGradient)
      ? new echartsLib.graphic.LinearGradient(0, 0, 0, 1, th.isDark
          ? [
              { offset: 0, color: '#7CC0FF' },
              { offset: 0.48, color: '#3B82F6' },
              { offset: 1, color: 'rgba(59, 130, 246, 0.24)' }
            ]
          : [
              { offset: 0, color: '#3B82F6' },
              { offset: 0.55, color: '#1D4ED8' },
              { offset: 1, color: 'rgba(37, 99, 235, 0.20)' }
            ])
      : th.accentBlue;

    chart.setOption({
      animationDuration: 260,
      animationEasing: 'cubicOut',
      grid: { left: 10, right: 12, top: 34, bottom: 26, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'shadow' },
        formatter: function (params) {
          var row = ordered[params[0].dataIndex];
          return '<strong>' + cfg.escapeHtml(row.fullLabel) + '</strong><br/>' +
            'Total Amount: <b>' + cfg.formatIDR(row.amount) + '</b><br/>' +
            'Transaksi: <b>' + cfg.formatNum(row.txCount) + '</b>';
        }
      },
      xAxis: {
        type: 'category',
        splitLine: { show: false },
        data: ordered.map(function (r) { return r.label; }),
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: { interval: 0, color: th.textPrimary, fontWeight: 700, fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        splitLine: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: th.textMuted,
          fontSize: 10.5,
          formatter: function (v) { return cfg.formatCompactIDR(v); }
        }
      },
      series: [{
        name: 'Payment Amount',
        type: 'bar',
        barMaxWidth: 44,
        itemStyle: {
          color: colFill,
          borderRadius: [10, 10, 0, 0]
        },
        label: {
          show: true,
          position: 'top',
          color: th.textPrimary,
          fontWeight: 700,
          fontSize: 10.5,
          formatter: function (p) { return cfg.formatCompactIDR(p.value); }
        },
        data: ordered.map(function (r) { return r.amount; })
      }]
    }, true);
  }

  // Chart 2: Nama Bank Contribution Treemap (share of Amount)
  function renderBankTreemap(data) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s5-bank');
    var emptyEl = document.getElementById('empty-s5-bank');

    if (!data.bankTreemap || !data.bankTreemap.length) {
      SPVDash.Exporter.disposeChart('chart-s5-bank');
      dom.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s5-bank');

    var nodes = data.bankTreemap.map(function (b, idx) {
      return {
        name: b.name,
        value: b.value,
        txCount: b.txCount,
        sharePct: b.sharePct,
        itemStyle: {
          color: th.treemapPalette[idx % th.treemapPalette.length],
          borderColor: th.treemapBorder,
          borderWidth: 2
        }
      };
    });

    chart.setOption({
      animationDuration: 280,
      tooltip: {
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        formatter: function (info) {
          var d = info.data || {};
          if (!d.name) return '';
          return [
            '<strong>' + cfg.escapeHtml(d.name) + '</strong>',
            'Total Amount: <b>' + cfg.formatIDR(d.value || 0) + '</b>',
            'Kontribusi: <b>' + cfg.formatPct(d.sharePct || 0) + '</b>',
            'Transaksi: <b>' + cfg.formatNum(d.txCount || 0) + '</b>'
          ].join('<br/>');
        }
      },
      series: [{
        name: 'Kontribusi Bank',
        type: 'treemap',
        roam: false,
        nodeClick: false,
        left: 2,
        right: 2,
        top: 4,
        bottom: 4,
        breadcrumb: { show: false },
        label: {
          show: true,
          formatter: function (p) {
            var d = p.data || {};
            return '{bank|' + d.name + '}\n{pct|' + cfg.formatPct(d.sharePct || 0) + ' · ' + cfg.formatCompactIDR(d.value || 0) + '}';
          },
          rich: {
            bank: {
              fontSize: 12,
              fontWeight: 800,
              color: '#FFFFFF',
              lineHeight: 16,
              textShadowColor: 'rgba(0,0,0,0.6)',
              textShadowBlur: 3,
              fontFamily: 'Plus Jakarta Sans, sans-serif'
            },
            pct: {
              fontSize: 10.5,
              fontWeight: 600,
              color: 'rgba(255,255,255,0.9)',
              lineHeight: 15,
              textShadowColor: 'rgba(0,0,0,0.6)',
              textShadowBlur: 3,
              fontFamily: 'Plus Jakarta Sans, sans-serif'
            }
          }
        },
        data: nodes
      }]
    }, true);
  }

  // Item 13: Top 10 SKU 2 by Order Payment Amount (DEVICE join via No Pesanan)
  function renderTopSku2OrdersBar(data) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s5-sku2');
    var emptyEl = document.getElementById('empty-s5-sku2');
    var badgeEl = document.getElementById('s5-sku2-match-badge');

    if (badgeEl) {
      if (data.joinStats && data.joinStats.totalDeviceRows > 0) {
        var matchPct = (data.joinStats.matchedDeviceRows / data.joinStats.totalDeviceRows) * 100;
        badgeEl.textContent = 'Join: ' + cfg.formatNum(data.joinStats.matchedDeviceRows) + ' / ' +
          cfg.formatNum(data.joinStats.totalDeviceRows) + ' baris DEVICE (' + cfg.formatPct(matchPct) + ')';
      } else {
        badgeEl.textContent = '-';
      }
    }

    var rows = data.topSku2Orders || [];
    if (!rows.length) {
      SPVDash.Exporter.disposeChart('chart-s5-sku2');
      dom.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s5-sku2');
    var reversed = rows.slice().reverse();

    var echartsLib = root.echarts;
    var barFill = (echartsLib && echartsLib.graphic && echartsLib.graphic.LinearGradient)
      ? new echartsLib.graphic.LinearGradient(0, 0, 1, 0, [
          { offset: 0, color: th.accentBlue },
          { offset: 1, color: th.accentEmerald }
        ])
      : th.accentCyan;

    chart.setOption({
      animationDuration: 260,
      animationEasing: 'cubicOut',
      grid: { left: 10, right: 112, top: 10, bottom: 24, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'shadow' },
        formatter: function (params) {
          var item = reversed[params[0].dataIndex];
          return '<strong>' + cfg.escapeHtml(item.name) + '</strong><br/>' +
            'Order Payment Amount: <b>' + cfg.formatIDR(item.amount) + '</b><br/>' +
            'Porsi DEVICE Ter-join: <b>' + cfg.formatPct(item.sharePct) + '</b>';
        }
      },
      xAxis: {
        type: 'value',
        splitNumber: 4,
        splitLine: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          hideOverlap: true,
          color: th.textMuted,
          fontSize: 10.5,
          formatter: function (v) { return cfg.formatCompactIDR(v); }
        }
      },
      yAxis: {
        type: 'category',
        splitLine: { show: false },
        data: reversed.map(function (r) { return r.name; }),
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: {
          color: th.textPrimary,
          fontWeight: 700,
          fontSize: 11,
          width: 195,
          overflow: 'truncate'
        }
      },
      series: [{
        name: 'Order Payment Amount',
        type: 'bar',
        barMaxWidth: 22,
        itemStyle: {
          color: barFill,
          borderRadius: [0, 10, 10, 0]
        },
        label: {
          show: true,
          position: 'right',
          color: th.textPrimary,
          fontWeight: 700,
          fontSize: 10.5,
          formatter: function (p) {
            var item = reversed[p.dataIndex];
            return cfg.formatCompactIDR(p.value) + ' (' + cfg.formatPct(item.sharePct) + ')';
          }
        },
        data: reversed.map(function (r) { return r.amount; })
      }]
    }, true);
  }

  function renderAllVisuals(data) {
    if (!data || !data.hasPaymentSheet) return;
    renderMonthlyColumnBar(data);
    renderBankTreemap(data);
    renderTopSku2OrdersBar(data);
  }

  function updateAll() {
    if (!currentDataset) return;
    lastData = SPVDash.DataEngine.getSection5Data(currentDataset, state);
    if (!lastData.hasPaymentSheet) {
      SPVDash.Exporter.disposeChart('chart-s5-monthly');
      SPVDash.Exporter.disposeChart('chart-s5-bank');
      SPVDash.Exporter.disposeChart('chart-s5-sku2');
      return;
    }
    renderKpis(lastData);
    renderAllVisuals(lastData);
  }

  function refreshTheme() {
    if (lastData && lastData.hasPaymentSheet) renderAllVisuals(lastData);
  }

  function getFiltersText() {
    var cfg = SPVDash.Config;
    var storeLabel = state.store === 'ALL' ? 'All Stores' : state.store;
    if (currentDataset && state.store !== 'ALL') {
      var found = currentDataset.storeList.find(function (s) { return s.key === state.store; });
      if (found) storeLabel = found.name;
    }
    var jenisLabel = state.jenis === 'ALL' ? 'All Jenis' : cfg.formatJenisLabel(state.jenis);
    var bankLabel = state.bank === 'ALL' ? 'All Banks' : cfg.formatBankLabel(state.bank);
    return 'Periode: ' + cfg.formatSelectedMonthsLabel(state.year, state.months) +
      ' | Toko: ' + storeLabel + ' | Jenis: ' + jenisLabel + ' | Bank: ' + bankLabel;
  }

  function bindEvents() {
    var jnSel = document.getElementById('s5-jenis');
    var bkSel = document.getElementById('s5-bank');
    var exportBtn = document.getElementById('export-s5-btn');

    jnSel.addEventListener('change', function () {
      state.jenis = jnSel.value;
      refreshBankDropdown();
      updateAll();
    });

    bkSel.addEventListener('change', function () {
      state.bank = bkSel.value;
      updateAll();
    });

    exportBtn.addEventListener('click', async function () {
      exportBtn.disabled = true;
      try {
        await SPVDash.Exporter.exportSectionPng(document.getElementById('section-payment'), {
          title: '5. Payment (Amount, Bank & SKU 2 Orders)',
          filtersText: getFiltersText(),
          updatedText: SPVDash.Config.formatDateTime(currentDataset.meta.uploadedAt),
          fileName: 'SPV-5-Payment-' + state.year + '.png'
        });
        SPVDash.Motion.toast('Export PNG Section 5 berhasil.', 'success');
      } catch (err) {
        SPVDash.Motion.toast(err.message || 'Gagal mengekspor Section 5.', 'error');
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
    updateAll();
  }

  SPVDash.Section5 = {
    mount: mount,
    setGlobalFilters: setGlobalFilters,
    refreshTheme: refreshTheme,
    getState: function () { return Object.assign({}, state, { months: state.months.slice() }); },
    getLastData: function () { return lastData; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
