/* ==========================================================================
   SPV Sales & Stock Dashboard - Section 5: Payment, Bank & SKU 2 Order Amount
   Global Filters + Cascading Jenis->Bank + Column Chart + Bank Bricks + SKU 2 Bar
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
  var lastBankBoardBox = { w: 0, h: 0 };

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

  function computeBankBrickLabelPlan(bank, bw, bh, measureFn) {
    var cfg = SPVDash.Config;
    var bb = SPVDash.BrickBoard;
    var measure = typeof measureFn === 'function' ? measureFn : bb.measureText;
    var padX = bw >= 120 ? 10 : (bw >= 76 ? 7 : 4);
    var padY = bh >= 90 ? 9 : (bh >= 44 ? 6 : 3);
    var innerW = Math.floor(bw - padX * 2);
    var innerH = Math.floor(bh - padY * 2);

    if (!bank || innerW < 24 || innerH < 12) {
      return { tier: 'none', padX: padX, padY: padY, innerW: Math.max(0, innerW), innerH: Math.max(0, innerH), lines: [] };
    }

    var bankRaw = String(bank.name || '-');
    var pctText = cfg.formatPct(bank.sharePct || 0);
    var compactVal = cfg.formatCompactIDR(bank.value || 0);
    var shortVal = compactVal.replace(/^Rp\s*/, '');
    var txText = cfg.formatNum(bank.txCount || 0) + ' trx';
    var scaleRef = Math.min(bw, bh);

    if (innerW >= 100 && innerH >= 52) {
      var nameFs = Math.max(11, Math.min(16, Number((9.5 + scaleRef * 0.032).toFixed(1))));
      var metaFs = Math.max(9.5, Math.min(12, Number((nameFs - 2).toFixed(1))));
      var valFs = Math.max(11, Math.min(14.5, Number((nameFs - 0.5).toFixed(1))));

      if (innerW >= 145 && innerH >= 84) {
        var xlPlaced = bb.layoutLines([
          { raw: bankRaw, fontSize: nameFs, fontWeight: 800, colorType: 'primary', minChars: 3 },
          { raw: pctText + ' · ' + txText, fontSize: metaFs, fontWeight: 600, colorType: 'muted', minChars: 3 },
          { raw: compactVal, fontSize: valFs, fontWeight: 800, colorType: 'value', minChars: 4 }
        ], 3, padY, innerW, bh, measure);
        if (xlPlaced) {
          return { tier: 'full', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: xlPlaced };
        }
      }

      var fullPlaced = bb.layoutLines([
        { raw: bankRaw, fontSize: nameFs, fontWeight: 800, colorType: 'primary', minChars: 3 },
        { raw: pctText, fontSize: metaFs, fontWeight: 700, colorType: 'muted', minChars: 3 },
        { raw: compactVal, fontSize: valFs, fontWeight: 800, colorType: 'value', minChars: 4 }
      ], 2, padY, innerW, bh, measure);
      if (fullPlaced) {
        return { tier: 'full', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: fullPlaced };
      }
    }

    if (innerW >= 46 && innerH >= 30) {
      var medNameFs = Math.max(9.5, Math.min(12.5, Number((8.5 + scaleRef * 0.025).toFixed(1))));
      var medValFs = Math.max(9, Math.min(11.5, Number((medNameFs - 0.5).toFixed(1))));
      var medCombo = pctText + ' · ' + shortVal;
      var medSub = measure(medCombo, medValFs, 700) <= innerW ? medCombo : pctText;
      if (measure(medSub, medValFs, 700) <= innerW) {
        var medPlaced = bb.layoutLines([
          { raw: bankRaw, fontSize: medNameFs, fontWeight: 800, colorType: 'primary', minChars: 3 },
          { raw: medSub, fontSize: medValFs, fontWeight: 700, colorType: 'value', minChars: 3 }
        ], 2, padY, innerW, bh, measure);
        if (medPlaced) {
          return { tier: 'medium', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: medPlaced };
        }
      }
    }

    if (innerW >= 24 && innerH >= 14) {
      var oneFs = Math.max(8.5, Math.min(10.5, Math.floor(innerH * 0.72)));
      if (innerW >= 52) {
        var oneBank = bb.layoutLines([
          { raw: bankRaw, fontSize: oneFs, fontWeight: 700, colorType: 'primary', minChars: 2 }
        ], 0, padY, innerW, bh, measure);
        if (oneBank) {
          return { tier: 'compact', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: oneBank };
        }
      }
      if (measure(pctText, oneFs, 700) <= innerW) {
        var onePct = bb.layoutLines([
          { raw: pctText, fontSize: oneFs, fontWeight: 700, colorType: 'value', minChars: 2 }
        ], 0, padY, innerW, bh, measure);
        if (onePct) {
          return { tier: 'compact', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: onePct };
        }
      }
    }

    return { tier: 'none', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: [] };
  }

  // Chart 2: Kontribusi Nama Bank in Building Block bricks style (share of Amount)
  function renderBankContributionBoard(data) {
    var cfg = SPVDash.Config;
    var bb = SPVDash.BrickBoard;
    var th = cfg.getChartTheme();
    var isDark = th.isDark;
    var dom = document.getElementById('chart-s5-bank');
    var shell = document.getElementById('s5-bank-board-shell');
    var emptyEl = document.getElementById('empty-s5-bank');

    var banks = (data && data.bankTreemap) || [];
    if (!banks.length) {
      SPVDash.Exporter.disposeChart('chart-s5-bank');
      if (shell) shell.hidden = true;
      if (dom) dom.hidden = true;
      if (emptyEl) emptyEl.hidden = false;
      return;
    }

    if (shell) shell.hidden = false;
    if (dom) dom.hidden = false;
    if (emptyEl) emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s5-bank');

    var domW = (dom && dom.clientWidth) || 560;
    var domH = (dom && dom.clientHeight) || 360;
    lastBankBoardBox.w = domW;
    lastBankBoardBox.h = domH;

    var cachedDimKey = '';
    var cachedRects = [];
    function getBankRectsForSize(W, H) {
      var wSafe = Number.isFinite(W) && W > 0 ? W : domW;
      var hSafe = Number.isFinite(H) && H > 0 ? H : domH;
      var key = Math.round(wSafe) + 'x' + Math.round(hSafe);
      if (key !== cachedDimKey) {
        cachedDimKey = key;
        cachedRects = bb.computeSquarifiedLayout(banks, 0, 0, wSafe, hSafe, function (b) {
          return b.value;
        });
      }
      return cachedRects;
    }

    var focusStroke = isDark ? '#F8FBFF' : '#0F172A';
    var focusShadow = isDark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(15, 23, 42, 0.28)';

    chart.setOption({
      animationDuration: 260,
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        formatter: function (p) {
          var d = (p && p.data && p.data.brick) || null;
          if (!d) return '';
          var pal = bb.getBankPalette(d.name, isDark);
          var swatch = '<span style="display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px;background:' +
            cfg.escapeHtml(pal.fill) + ';border:1px solid ' + cfg.escapeHtml(pal.bevel) + ';vertical-align:middle;"></span>';
          return [
            swatch + '<strong>' + cfg.escapeHtml(d.name) + '</strong>',
            'Total Amount: <b>' + cfg.formatIDR(d.value || 0) + '</b>',
            'Kontribusi: <b>' + cfg.formatPct(d.sharePct || 0) + '</b>',
            'Transaksi: <b>' + cfg.formatNum(d.txCount || 0) + '</b>'
          ].join('<br/>');
        }
      },
      xAxis: { type: 'value', min: 0, max: 1, show: false },
      yAxis: { type: 'value', min: 0, max: 1, show: false },
      grid: { left: 0, right: 0, top: 0, bottom: 0 },
      series: [{
        name: 'Kontribusi Nama Bank',
        type: 'custom',
        coordinateSystem: 'cartesian2d',
        clip: false,
        renderItem: function (params, api) {
          var W = api.getWidth();
          var H = api.getHeight();
          var rects = getBankRectsForSize(W, H);
          var rect = rects[params.dataIndex];
          if (!rect || rect.w <= 0 || rect.h <= 0) return null;

          var b = rect.item;
          var pal = bb.getBankPalette(b.name, isDark);
          var gap = rect.w > 14 && rect.h > 14 ? 2 : (rect.w > 6 && rect.h > 6 ? 1 : 0);
          var bw = Math.max(1, rect.w - gap * 2);
          var bh = Math.max(1, rect.h - gap * 2);
          var plan = computeBankBrickLabelPlan(b, bw, bh, bb.measureText);
          return bb.buildBrickGroup(rect, pal, plan, focusStroke, focusShadow);
        },
        data: banks.map(function (b) {
          return {
            value: [0.5, 0.5],
            name: b.name,
            brick: b
          };
        })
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

  // Analisa Micro Finance: follows ONLY the global filter (year/months/store).
  function renderMicroFinance(data) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var mf = (data && data.microFinance) || null;

    var kpiAmountEl = document.getElementById('s5-mf-kpi-amount');
    var kpiShareEl = document.getElementById('s5-mf-kpi-share');
    var kpiShareSubEl = document.getElementById('s5-mf-kpi-share-sub');
    var kpiTxEl = document.getElementById('s5-mf-kpi-tx');
    var kpiAvgEl = document.getElementById('s5-mf-kpi-avg');
    var scopeChipEl = document.getElementById('s5-mf-scope-chip');
    var emptyEl = document.getElementById('s5-mf-empty');
    var trendDom = document.getElementById('chart-s5-mf-trend');
    var trendEmptyEl = document.getElementById('empty-s5-mf-trend');
    var providerWrap = document.getElementById('s5-mf-provider-wrap');
    var providerBody = document.getElementById('s5-mf-provider-body');
    var providerEmptyEl = document.getElementById('empty-s5-mf-provider');
    var storeWrap = document.getElementById('s5-mf-store-wrap');
    var storeBody = document.getElementById('s5-mf-store-body');
    var storeEmptyEl = document.getElementById('empty-s5-mf-store');
    var sku2Wrap = document.getElementById('s5-mf-sku2-wrap');
    var sku2Body = document.getElementById('s5-mf-sku2-body');
    var sku2EmptyEl = document.getElementById('empty-s5-mf-sku2');

    var totalAmount = mf ? mf.totalAmount : 0;
    var totalTx = mf ? mf.totalTx : 0;
    var sharePct = mf ? mf.sharePct : 0;
    var avgPerTx = mf ? mf.avgPerTx : 0;
    var totalPaymentAmount = mf ? mf.totalPaymentAmount : 0;
    var monthly = (mf && mf.monthly) || [];
    var providers = (mf && mf.providers) || [];
    var stores = (mf && mf.stores) || [];
    var topSku2 = (mf && mf.topSku2) || [];

    if (kpiAmountEl) kpiAmountEl.textContent = cfg.formatIDR(totalAmount);
    if (kpiShareEl) kpiShareEl.textContent = cfg.formatPct(sharePct);
    if (kpiShareSubEl) kpiShareSubEl.textContent = 'dari ' + cfg.formatIDR(totalPaymentAmount) + ' Total Payment';
    if (kpiTxEl) kpiTxEl.textContent = cfg.formatNum(totalTx) + ' transaksi';
    if (kpiAvgEl) kpiAvgEl.textContent = cfg.formatIDR(avgPerTx);
    if (scopeChipEl) scopeChipEl.textContent = 'Jenis: Micro Finance';

    var isZero = !(totalAmount !== 0 || totalTx !== 0);
    if (emptyEl) emptyEl.hidden = !isZero;

    // Chart: bars = MF amount per month, line = MF share % of that month's Payment
    var hasTrend = monthly.some(function (m) { return m.mfAmount !== 0 || m.sharePct !== 0; });
    if (!hasTrend) {
      SPVDash.Exporter.disposeChart('chart-s5-mf-trend');
      if (trendDom) trendDom.hidden = true;
      if (trendEmptyEl) trendEmptyEl.hidden = false;
    } else {
      if (trendDom) trendDom.hidden = false;
      if (trendEmptyEl) trendEmptyEl.hidden = true;
      var chart = SPVDash.Exporter.getOrInitChart(trendDom, 'chart-s5-mf-trend');
      var ordered = monthly.slice();
      var barColor = th.isDark ? th.accentCyan : th.accentBlue;
      var lineColor = th.isDark ? th.accentAmberAlt : th.accentRose;

      chart.setOption({
        animationDuration: 260,
        animationEasing: 'cubicOut',
        grid: { left: 10, right: 30, top: 40, bottom: 26, containLabel: true },
        tooltip: {
          trigger: 'axis',
          backgroundColor: th.tooltipBg,
          borderColor: th.tooltipBorder,
          textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
          axisPointer: { type: 'shadow' },
          formatter: function (params) {
            var idx = params && params.length ? params[0].dataIndex : 0;
            var row = ordered[idx];
            if (!row) return '';
            return '<strong>' + cfg.escapeHtml(row.fullLabel) + '</strong><br/>' +
              'Micro Finance: <b>' + cfg.formatIDR(row.mfAmount) + '</b><br/>' +
              'Total Payment: <b>' + cfg.formatIDR(row.totalAmount) + '</b><br/>' +
              'Porsi MF: <b>' + cfg.formatPct(row.sharePct) + '</b><br/>' +
              'Transaksi MF: <b>' + cfg.formatNum(row.txCount) + '</b>';
          }
        },
        legend: {
          top: 0,
          right: 0,
          itemWidth: 10,
          itemHeight: 10,
          textStyle: { color: th.textSecondary, fontSize: 10.5, fontFamily: 'Plus Jakarta Sans, sans-serif' },
          data: ['Amount Micro Finance', 'Porsi MF']
        },
        xAxis: {
          type: 'category',
          splitLine: { show: false },
          data: ordered.map(function (r) { return r.label; }),
          axisLine: { lineStyle: { color: th.axisLine } },
          axisTick: { show: false },
          axisLabel: { interval: 0, color: th.textPrimary, fontWeight: 700, fontSize: 11 }
        },
        yAxis: [
          {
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
          {
            type: 'value',
            name: '%',
            nameTextStyle: { color: th.textMuted, fontSize: 10 },
            min: 0,
            splitLine: { show: false },
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: {
              color: th.textMuted,
              fontSize: 10.5,
              formatter: function (v) { return cfg.formatPct(v); }
            }
          }
        ],
        series: [
          {
            name: 'Amount Micro Finance',
            type: 'bar',
            yAxisIndex: 0,
            barMaxWidth: 44,
            itemStyle: { color: barColor, borderRadius: [10, 10, 0, 0] },
            label: {
              show: true,
              position: 'insideTop',
              distance: 6,
              color: th.isDark ? '#082F49' : '#FFFFFF',
              fontWeight: 800,
              fontSize: 10.5,
              formatter: function (p) { return cfg.formatCompactIDR(p.value); }
            },
            data: ordered.map(function (r) { return r.mfAmount; })
          },
          {
            name: 'Porsi MF',
            type: 'line',
            yAxisIndex: 1,
            smooth: false,
            symbol: 'circle',
            symbolSize: 7,
            lineStyle: { width: 2, color: lineColor },
            itemStyle: { color: lineColor, borderColor: th.isDark ? '#0C1A32' : '#FFFFFF', borderWidth: 1.5 },
            label: {
              show: true,
              position: 'top',
              distance: 8,
              color: lineColor,
              fontWeight: 700,
              fontSize: 10.5,
              formatter: function (p) { return cfg.formatPct(p.value); }
            },
            data: ordered.map(function (r) { return Number(r.sharePct.toFixed(2)); })
          }
        ]
      }, true);
    }

    // Kontribusi Provider Micro Finance
    if (providerBody) {
      providerBody.innerHTML = providers.map(function (p) {
        return '<tr>' +
          '<td>' + cfg.escapeHtml(p.name) + '</td>' +
          '<td class="num tabular-nums">' + cfg.formatIDR(p.amount) + '</td>' +
          '<td class="num tabular-nums">' + cfg.formatPct(p.sharePct) + '</td>' +
          '<td class="num tabular-nums">' + cfg.formatNum(p.txCount) + '</td>' +
          '<td class="num tabular-nums">' + cfg.formatIDR(p.avgPerTx) + '</td>' +
          '</tr>';
      }).join('');
    }
    if (providerWrap) providerWrap.hidden = !providers.length;
    if (providerEmptyEl) providerEmptyEl.hidden = Boolean(providers.length);

    // Penetrasi Micro Finance per Toko
    if (storeBody) {
      storeBody.innerHTML = stores.map(function (s) {
        return '<tr>' +
          '<td>' + cfg.escapeHtml(s.name) + '</td>' +
          '<td class="num tabular-nums">' + cfg.formatIDR(s.mfAmount) + '</td>' +
          '<td class="num tabular-nums">' + cfg.formatPct(s.sharePct) + '</td>' +
          '<td class="num tabular-nums">' + cfg.formatNum(s.txCount) + '</td>' +
          '</tr>';
      }).join('');
    }
    if (storeWrap) storeWrap.hidden = !stores.length;
    if (storeEmptyEl) storeEmptyEl.hidden = Boolean(stores.length);

    // Top 5 SKU 2 via Micro Finance
    if (sku2Body) {
      sku2Body.innerHTML = topSku2.map(function (r) {
        return '<tr>' +
          '<td>' + cfg.escapeHtml(r.name) + '</td>' +
          '<td class="num tabular-nums">' + cfg.formatIDR(r.amount) + '</td>' +
          '<td class="num tabular-nums">' + cfg.formatPct(r.sharePct) + '</td>' +
          '</tr>';
      }).join('');
    }
    if (sku2Wrap) sku2Wrap.hidden = !topSku2.length;
    if (sku2EmptyEl) sku2EmptyEl.hidden = Boolean(topSku2.length);
  }

  function renderAllVisuals(data) {
    if (!data || !data.hasPaymentSheet) return;
    renderMonthlyColumnBar(data);
    renderBankContributionBoard(data);
    renderMicroFinance(data);
    renderTopSku2OrdersBar(data);
  }

  function updateAll() {
    if (!currentDataset) return;
    lastData = SPVDash.DataEngine.getSection5Data(currentDataset, state);
    if (!lastData.hasPaymentSheet) {
      SPVDash.Exporter.disposeChart('chart-s5-monthly');
      SPVDash.Exporter.disposeChart('chart-s5-bank');
      SPVDash.Exporter.disposeChart('chart-s5-mf-trend');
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

    var bankResizeTimer = null;
    function scheduleBankBoardReflow(delay) {
      if (!lastData || !lastData.hasPaymentSheet || !lastData.bankTreemap || !lastData.bankTreemap.length) return;
      if (bankResizeTimer) clearTimeout(bankResizeTimer);
      bankResizeTimer = setTimeout(function () {
        var dom = document.getElementById('chart-s5-bank');
        if (!dom || dom.hidden || dom.clientWidth <= 0) return;
        if (dom.clientWidth === lastBankBoardBox.w && dom.clientHeight === lastBankBoardBox.h) return;
        renderBankContributionBoard(lastData);
      }, delay);
    }

    root.addEventListener('resize', function () {
      scheduleBankBoardReflow(160);
    });

    if (typeof ResizeObserver !== 'undefined') {
      var bankContainer = document.getElementById('chart-s5-bank');
      if (bankContainer) {
        var bankObserver = new ResizeObserver(function () {
          scheduleBankBoardReflow(120);
        });
        bankObserver.observe(bankContainer);
      }
    }
  }

  function onActivate() {
    if (!lastData || !lastData.hasPaymentSheet || !lastData.bankTreemap || !lastData.bankTreemap.length) return;
    var dom = document.getElementById('chart-s5-bank');
    if (dom && !dom.hidden && dom.clientWidth > 0 &&
      (dom.clientWidth !== lastBankBoardBox.w || dom.clientHeight !== lastBankBoardBox.h)) {
      renderBankContributionBoard(lastData);
    }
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
    onActivate: onActivate,
    getState: function () { return Object.assign({}, state, { months: state.months.slice() }); },
    getLastData: function () { return lastData; },
    _computeBankBrickLabelPlan: computeBankBrickLabelPlan
  };
})(typeof window !== 'undefined' ? window : globalThis);
