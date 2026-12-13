/* ==========================================================================
   SPV Sales & Stock Dashboard - Section 1: Sales Overview
   Charts 1-5 + Monthly Trend + Brand Heatmap + Expandable VAS + Achievements
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});

  var state = {
    year: null,
    months: [],
    store: 'ALL',
    activeTab: 'store', // 'store' | 'brand' | 'trend' | 'attach' | 'dailytarget'
    dowMetric: 'value', // 'value' | 'qty'
    dailyHighlight: null, // null | 'high' | 'low'
    heatmapBrand: 'APPLE',
    expandedVas: {
      insurance: false,
      provider: false
    },
    // Rev22: compare period (Trend tab only)
    compareEnabled: true,
    compareYear: null,
    compareMonth: null,
    compareTouched: false, // true once the user picks year/month manually
    // Rev36: Daily Sales Trend line chips. Module level so it survives filter
    // changes, re-upload and theme re-render; reload resets to actual only.
    dailyLines: { actual: true, target: false, avg3: false, ma10: false }
  };

  var VALID_TABS = ['store', 'brand', 'trend', 'attach', 'dailytarget'];

  var TAB_CHART_IDS = {
    store: ['chart-s1-ach', 'chart-s1-pie'],
    brand: ['chart-s1-brand', 'chart-s1-brand-ach', 'chart-s1-heatmap'],
    trend: ['chart-s1-daily', 'chart-s1-monthly', 'chart-s1-week', 'chart-s1-dow', 'chart-s1-radar'],
    attach: [],
    // Rev23: Daily Target is a DOM calendar grid, not an ECharts instance.
    // Rev26: plus the Target per Week chart that lives inside this tab.
    dailytarget: ['chart-s1-dt-week']
  };

  var TAB_META = {
    store: {
      label: 'Store',
      btnId: 's1-tab-store',
      panelId: 's1-panel-store',
      hint: 'Menampilkan performa per toko: Achievement & Contribution'
    },
    brand: {
      label: 'Brand',
      btnId: 's1-tab-brand',
      panelId: 's1-panel-brand',
      hint: 'Menampilkan performa per brand: Sales, Achievement & Heatmap'
    },
    trend: {
      label: 'Trend Sales',
      btnId: 's1-tab-trend',
      panelId: 's1-panel-trend',
      hint: 'Menampilkan tren harian, bulanan (MoM), rata-rata hari & ASP radar'
    },
    attach: {
      label: 'Attachment Rate',
      btnId: 's1-tab-attach',
      panelId: 's1-panel-attach',
      hint: 'Menampilkan Attach Rate ACC & VAS beserta rincian brand'
    },
    dailytarget: {
      label: 'Daily Target',
      btnId: 's1-tab-dailytarget',
      panelId: 's1-panel-dailytarget',
      hint: 'Menampilkan kalender target harian & pencapaian harian bulan terpilih terakhir'
    }
  };

  function normalizeTabKey(tabKey) {
    return TAB_META[tabKey] ? tabKey : 'store';
  }

  var currentDataset = null;
  var lastSectionData = null;
  var heatmapMeasureCtx = null;
  var lastHeatmapBox = { w: 0, h: 0 };

  function compactNoRp(val) {
    return SPVDash.Config.formatCompactIDR(val).replace(/^(-?)Rp\s*/, '$1');
  }

  function hexToRgba(hex, alpha) {
    var clean = String(hex || '').replace('#', '').trim();
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return hex;
    var r = parseInt(clean.slice(0, 2), 16);
    var g = parseInt(clean.slice(2, 4), 16);
    var b = parseInt(clean.slice(4, 6), 16);
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
  }

  function verticalGradient(topColor, bottomColor) {
    return {
      type: 'linear',
      x: 0,
      y: 0,
      x2: 0,
      y2: 1,
      colorStops: [
        { offset: 0, color: topColor },
        { offset: 1, color: bottomColor }
      ]
    };
  }

  function shortStoreName(name) {
    return String(name || '')
      .replace('BLIBLI STORE BLUE - ', 'BBS BLUE ')
      .replace('BLIBLI ELEKTRONIK STORE - ', 'BES ')
      .replace('BLIBLI STORE - ', 'BBS ')
      .replace('HUAWEI STORE ', 'HWS ');
  }

  function syncFromGlobalFilters(dataset, gf) {
    var cfg = SPVDash.Config;
    var years = dataset.meta.years;
    if (!years || years.length === 0) return;

    var targetYear = gf && gf.year != null ? Number(gf.year) : state.year;
    if (!targetYear || years.indexOf(targetYear) === -1) {
      targetYear = years[years.length - 1];
    }
    state.year = targetYear;

    var monthsForYear = dataset.meta.monthsByYear[state.year] || [1];
    var rawMonths = gf && Array.isArray(gf.months) ? gf.months : state.months;
    var validSel = cfg.normalizeMonthSelection(rawMonths).filter(function (m) {
      return monthsForYear.indexOf(m) !== -1;
    });
    if (!validSel.length) {
      validSel = [monthsForYear[monthsForYear.length - 1]];
    }
    state.months = validSel;

    var targetStore = gf && gf.store != null ? gf.store : (state.store || 'ALL');
    if (targetStore !== 'ALL') {
      var hasStore = dataset.storeList.some(function (s) {
        return s.key === targetStore && (s.hasSales || s.hasTarget || s.hasStock || s.hasPayment);
      });
      if (!hasStore) targetStore = 'ALL';
    }
    state.store = targetStore;

    syncComparePeriod(dataset);
    renderHeatmapBrandPills();
  }

  /* Rev22: compare period state (Trend tab). Default = previous calendar month
     of the latest selected primary month, crossing year boundaries. Falls back
     to the earliest available month of that year when the month is not in the
     dataset, and to the latest available month before the primary year when the
     target year is absent. Until the user touches the filter it auto-follows
     the primary period; afterwards the manual choice is preserved. */
  function prevYmOf(year, month) {
    var m = month - 1;
    var y = year;
    if (m <= 0) {
      m = 12;
      y -= 1;
    }
    return { y: y, m: m };
  }

  function latestMonthOfSelection(months, fallbackMonth) {
    var arr = Array.isArray(months) ? months.slice() : [];
    if (!arr.length) return fallbackMonth;
    arr.sort(function (a, b) { return a - b; });
    return arr[arr.length - 1];
  }

  function resolveCompareTarget(dataset, primaryYear, primaryMonth) {
    var meta = dataset.meta || {};
    var years = (meta.years || []).slice();
    var monthsByYear = meta.monthsByYear || {};
    var target = prevYmOf(primaryYear, primaryMonth);
    var monthsOfYear = monthsByYear[target.y] || [];

    if (monthsOfYear.indexOf(target.m) !== -1) {
      return { year: target.y, month: target.m };
    }
    if (monthsOfYear.length) {
      // Month not in dataset but the year exists: keep a valid month so the
      // engine can resolve it (empty series) instead of a broken select.
      return { year: target.y, month: monthsOfYear[0] };
    }

    var before = years.filter(function (y) { return y < primaryYear; }).sort(function (a, b) { return a - b; });
    if (before.length) {
      var fallbackYear = before[before.length - 1];
      var fallbackMonths = monthsByYear[fallbackYear] || [];
      if (fallbackMonths.length) {
        return { year: fallbackYear, month: fallbackMonths[fallbackMonths.length - 1] };
      }
    }
    var sortedYears = years.slice().sort(function (a, b) { return a - b; });
    var anyYear = sortedYears.length ? sortedYears[sortedYears.length - 1] : primaryYear;
    var anyMonths = monthsByYear[anyYear] || [];
    return {
      year: anyYear,
      month: anyMonths.length ? anyMonths[anyMonths.length - 1] : target.m
    };
  }

  function syncComparePeriod(dataset) {
    if (!dataset || !dataset.meta || !state.year) return;
    if (!state.compareTouched || state.compareYear == null || state.compareMonth == null) {
      var primaryMonth = latestMonthOfSelection(state.months, (dataset.meta.monthsByYear[state.year] || [1])[0]);
      var target = resolveCompareTarget(dataset, state.year, primaryMonth);
      state.compareYear = target.year;
      state.compareMonth = target.month;
    }
    renderCompareControls(dataset);
  }

  function renderCompareControls(dataset) {
    var cfg = SPVDash.Config;
    var bar = document.getElementById('s1-compare-bar');
    var yearSel = document.getElementById('s1-compare-year');
    var monthSel = document.getElementById('s1-compare-month');
    var toggleBtn = document.getElementById('s1-compare-toggle');
    var noteEl = document.getElementById('s1-compare-note');
    if (!yearSel || !monthSel) return;

    var meta = (dataset && dataset.meta) || {};
    var years = (meta.years || []).slice().sort(function (a, b) { return a - b; });
    var monthsByYear = meta.monthsByYear || {};

    if (!years.length || !state.compareYear) {
      yearSel.innerHTML = '';
      monthSel.innerHTML = '';
      yearSel.disabled = true;
      monthSel.disabled = true;
      if (noteEl) noteEl.textContent = '';
      return;
    }

    if (years.indexOf(state.compareYear) === -1) {
      state.compareYear = years[years.length - 1];
    }

    var yearOpts = years.map(function (y) {
      return '<option value="' + y + '"' + (y === state.compareYear ? ' selected' : '') + '>' + y + '</option>';
    }).join('');
    if (yearSel.innerHTML !== yearOpts) yearSel.innerHTML = yearOpts;
    yearSel.value = String(state.compareYear);

    var monthList = monthsByYear[state.compareYear] || [];
    if (!monthList.length) {
      yearSel.disabled = !state.compareEnabled;
      monthSel.innerHTML = '<option value="">Tidak tersedia</option>';
      monthSel.disabled = true;
      if (noteEl) noteEl.textContent = '';
      syncCompareToggleUi(bar, toggleBtn);
      return;
    }
    if (monthList.indexOf(state.compareMonth) === -1) {
      state.compareMonth = monthList[0];
    }
    var monthOpts = monthList.map(function (m) {
      var label = cfg.MONTH_FULL_ID[m - 1] || cfg.MONTH_NAMES_ID[m - 1];
      return '<option value="' + m + '"' + (m === state.compareMonth ? ' selected' : '') + '>' +
        cfg.escapeHtml(label) + '</option>';
    }).join('');
    if (monthSel.innerHTML !== monthOpts) monthSel.innerHTML = monthOpts;
    monthSel.value = String(state.compareMonth);
    yearSel.disabled = !state.compareEnabled;
    monthSel.disabled = !state.compareEnabled;

    if (noteEl) {
      if (!state.compareEnabled) {
        noteEl.textContent = 'Perbandingan nonaktif';
      } else {
        noteEl.textContent = 'vs ' + cfg.formatMonthYear(state.compareYear, state.compareMonth);
      }
    }
    syncCompareToggleUi(bar, toggleBtn);
  }

  function syncCompareToggleUi(bar, toggleBtn) {
    if (bar) bar.setAttribute('data-compare-on', state.compareEnabled ? 'true' : 'false');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', state.compareEnabled ? 'true' : 'false');
      toggleBtn.classList.toggle('is-active', !state.compareEnabled);
      toggleBtn.textContent = state.compareEnabled ? 'Tanpa pembanding' : 'Aktifkan pembanding';
    }
  }

  function renderHeatmapBrandPills() {
    var cfg = SPVDash.Config;
    var wrap = document.getElementById('s1-hm-brands');
    if (!wrap) return;
    wrap.innerHTML = cfg.SEVEN_BRANDS.map(function (b) {
      var act = b === state.heatmapBrand;
      return '<button type="button" class="pill-btn' + (act ? ' is-active' : '') + '" data-hm-brand="' +
        cfg.escapeHtml(b) + '" aria-pressed="' + (act ? 'true' : 'false') + '">' +
        cfg.escapeHtml(b) + '</button>';
    }).join('');
  }

  function renderKpis(kpis) {
    var cfg = SPVDash.Config;
    var motion = SPVDash.Motion;

    var tier = cfg.getAchievementTier(kpis.overallAchPct);
    var targetEl = document.getElementById('kpi-target-val');
    var targetSubEl = document.getElementById('kpi-target-sub');
    if (kpis.overallTarget == null) {
      motion.cancelNumberAnimation(targetEl);
      targetEl.dataset.animVal = '0';
      targetEl.dataset.animCurrent = '0';
      targetEl.textContent = 'No target';
      targetSubEl.textContent = 'Target tidak tersedia pada periode ini';
    } else {
      motion.animateNumber(targetEl, kpis.overallTarget, {
        formatter: cfg.formatIDR
      });
      var mSuffix = kpis.monthCount > 1 ? ' · ' + kpis.monthCount + ' bln' : '';
      targetSubEl.textContent = (state.store === 'ALL'
        ? 'Total Target (' + kpis.targetedStoreCount + ' toko)'
        : 'Target toko terpilih') + mSuffix;
    }

    var remRow = document.getElementById('kpi-target-rem-row');
    var remBadge = document.getElementById('kpi-target-rem-badge');
    var remVal = document.getElementById('kpi-target-rem-val');
    if (remRow && remBadge && remVal) {
      var rem = kpis.overallTarget != null
        ? (kpis.remainingTarget != null ? kpis.remainingTarget : (kpis.overallTarget - kpis.totalNet))
        : null;
      if (rem == null) {
        remRow.setAttribute('data-rem-state', 'none');
        remBadge.hidden = true;
        remBadge.setAttribute('data-ach-tier', 'none');
        remVal.textContent = '-';
        remVal.setAttribute('data-ach-tier', 'none');
        remRow.title = 'Target tidak tersedia pada periode ini';
      } else if (rem <= 0) {
        var overage = Math.abs(rem);
        remRow.setAttribute('data-rem-state', 'achieved');
        remBadge.hidden = false;
        remBadge.textContent = 'Tercapai';
        remBadge.setAttribute('data-ach-tier', 'green');
        remVal.textContent = overage > 0 ? ('+' + cfg.formatIDR(overage)) : cfg.formatIDR(0);
        remVal.setAttribute('data-ach-tier', 'green');
        remRow.title = overage > 0
          ? ('Target tercapai, melebihi target sebesar ' + cfg.formatIDR(overage))
          : 'Target bulan berjalan tepat tercapai (sisa Rp 0)';
      } else {
        remRow.setAttribute('data-rem-state', 'remaining');
        remBadge.hidden = true;
        remBadge.setAttribute('data-ach-tier', 'none');
        remVal.textContent = cfg.formatIDR(rem);
        remVal.setAttribute('data-ach-tier', tier);
        remRow.title = 'Sisa target yang perlu dicapai pada periode terpilih: ' + cfg.formatIDR(rem);
      }
    }

    motion.animateNumber(document.getElementById('kpi-total-net'), kpis.totalNet, {
      formatter: cfg.formatIDR
    });

    // 10-segment progress bar on Actual panel (Poin 2)
    var segBar = document.getElementById('kpi-actual-progress-bar');
    var segText = document.getElementById('kpi-actual-progress-text');
    if (segBar) {
      segBar.setAttribute('data-ach-tier', tier);
      var fills = segBar.querySelectorAll('.kpi-seg-fill');
      var pctClamped = kpis.overallAchPct == null ? 0 : Math.max(0, Math.min(100, kpis.overallAchPct));
      segBar.setAttribute('aria-valuenow', String(Math.round(pctClamped)));
      for (var si = 0; si < fills.length; si++) {
        var fillPct = kpis.overallAchPct == null
          ? 0
          : Math.max(0, Math.min(100, (pctClamped - si * 10) * 10));
        fills[si].style.width = fillPct.toFixed(1) + '%';
      }
    }
    if (segText) {
      segText.textContent = kpis.overallAchPct == null ? 'No target' : cfg.formatPct(kpis.overallAchPct);
    }

    motion.animateNumber(document.getElementById('kpi-device-net'), kpis.deviceNet, {
      formatter: cfg.formatIDR
    });
    document.getElementById('kpi-device-qty').textContent = cfg.formatNum(kpis.deviceQty) + ' unit DEVICE';

    var achCard = document.getElementById('kpi-ach-card');
    var achDot = document.getElementById('kpi-ach-dot');
    var achEl = document.getElementById('kpi-ach-pct');
    var achSubEl = document.getElementById('kpi-ach-sub');
    if (achCard) achCard.setAttribute('data-ach-tier', tier);
    if (achDot) achDot.setAttribute('data-ach-tier', tier);
    if (achEl) achEl.setAttribute('data-ach-tier', tier);

    if (kpis.overallAchPct == null) {
      motion.cancelNumberAnimation(achEl);
      achEl.dataset.animVal = '0';
      achEl.dataset.animCurrent = '0';
      achEl.textContent = 'No target';
      achSubEl.textContent = 'Target tidak tersedia pada periode ini';
    } else {
      motion.animateNumber(achEl, kpis.overallAchPct, {
        formatter: cfg.formatPct
      });
      achSubEl.textContent = 'Target: ' + cfg.formatIDR(kpis.overallTarget);
    }

    // Estimasi % for active current period (hidden for past months, Poin 4)
    var estRow = document.getElementById('kpi-ach-est-row');
    var estLabel = document.getElementById('kpi-ach-est-label');
    var estVal = document.getElementById('kpi-ach-est-val');
    if (estRow && estLabel && estVal) {
      if (kpis.estimasiAchPct == null || !kpis.estimasiMeta) {
        estRow.hidden = true;
      } else {
        var meta = kpis.estimasiMeta;
        var estTier = cfg.getAchievementTier(kpis.estimasiAchPct);
        estRow.hidden = false;
        estLabel.textContent = meta.isMultiMonth
          ? 'Estimasi (' + meta.elapsedDays + '/' + meta.totalDays + ' hr)'
          : 'Estimasi (H-' + meta.currentDay + '/' + meta.totalDays + ')';
        estVal.textContent = cfg.formatPct(kpis.estimasiAchPct);
        estVal.setAttribute('data-ach-tier', estTier);
        estRow.title = 'Proyeksi: ((Actual / ' + meta.elapsedDays + ' hari berjalan) x ' + meta.totalDays + ' hari) / Target';
      }
    }

    document.getElementById('kpi-ar-acc-pct').textContent = cfg.formatPct(kpis.accArPct);
    document.getElementById('kpi-ar-acc-net').textContent = cfg.formatIDR(kpis.accNet);
    document.getElementById('kpi-ar-vas-pct').textContent = cfg.formatPct(kpis.vasArPct);
    document.getElementById('kpi-ar-vas-net').textContent = cfg.formatIDR(kpis.vasNet);
  }

  function renderChart1BrandSales(brandSales) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var bodyEl = document.getElementById('s1-brand-body');
    var dom = document.getElementById('chart-s1-brand');
    var legendTbody = document.getElementById('s1-brand-legend-tbody');
    var emptyEl = document.getElementById('empty-s1-brand');

    var hasData = brandSales.some(function (b) { return b.value !== 0; });
    if (!hasData) {
      SPVDash.Exporter.disposeChart('chart-s1-brand');
      if (bodyEl) bodyEl.hidden = true;
      dom.hidden = true;
      if (legendTbody) legendTbody.innerHTML = '';
      emptyEl.hidden = false;
      return;
    }

    if (bodyEl) bodyEl.hidden = false;
    dom.hidden = false;
    emptyEl.hidden = true;

    if (legendTbody) {
      legendTbody.innerHTML = brandSales.map(function (b) {
        var color = th.brandColors[b.brand] || th.accentBlue;
        return '<tr title="' + cfg.escapeHtml(b.brand + ': ' + cfg.formatIDR(b.value) + ' (' + cfg.formatPct(b.sharePct) + ')') + '">' +
          '<td><span class="brand-legend-name"><span class="brand-legend-swatch" style="background:' + cfg.escapeHtml(color) + '"></span><span>' + cfg.escapeHtml(b.brand) + '</span></span></td>' +
          '<td class="num tabular-nums">' + cfg.formatPct(b.sharePct) + '</td>' +
          '</tr>';
      }).join('');
    }

    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-brand');

    chart.setOption({
      animationDuration: 260,
      animationEasing: 'cubicOut',
      grid: { left: 6, right: 6, top: 32, bottom: 24, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'shadow' },
        formatter: function (params) {
          var p = params[0];
          var bItem = brandSales[p.dataIndex];
          var shareStr = bItem ? cfg.formatPct(bItem.sharePct) : '0.0%';
          return '<strong>' + cfg.escapeHtml(p.name) + '</strong><br/>' +
            'DEVICE Net: <b>' + cfg.formatIDR(p.value) + '</b><br/>' +
            'Kontribusi: <b>' + shareStr + '</b>';
        }
      },
      xAxis: {
        type: 'category',
        splitLine: { show: false },
        data: brandSales.map(function (b) { return b.brand; }),
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: { interval: 0, color: th.textPrimary, fontWeight: 600, fontSize: 10, fontFamily: 'Plus Jakarta Sans, sans-serif' }
      },
      yAxis: {
        type: 'value',
        show: false,
        splitLine: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { show: false }
      },
      series: [{
        name: 'DEVICE Net',
        type: 'bar',
        barMaxWidth: 34,
        itemStyle: {
          borderRadius: [10, 10, 0, 0],
          color: function (params) {
            var bName = brandSales[params.dataIndex].brand;
            var base = th.brandColors[bName] || th.accentBlue;
            return verticalGradient(base, hexToRgba(base, th.isDark ? 0.34 : 0.42));
          }
        },
        label: {
          show: true,
          position: 'top',
          color: th.textPrimary,
          fontWeight: 700,
          fontSize: 10,
          fontFamily: 'Plus Jakarta Sans, sans-serif',
          formatter: function (p) { return compactNoRp(p.value); }
        },
        data: brandSales.map(function (b) { return b.value; })
      }]
    }, true);
  }

  // Rev36: Daily Sales Trend line toggle chips (they replace the ECharts
  // legend). targetAvailable follows the last render so the Target chip can
  // disappear when the sheet has no target, keeping its remembered state.
  var dailyTargetChipAvailable = false;

  function syncDailyLineChips() {
    var chips = document.querySelectorAll('[data-s1-line]');
    for (var ci = 0; ci < chips.length; ci++) {
      var chipKey = chips[ci].getAttribute('data-s1-line');
      chips[ci].setAttribute('aria-pressed', state.dailyLines[chipKey] ? 'true' : 'false');
      if (chipKey === 'target') chips[ci].hidden = !dailyTargetChipAvailable;
    }
  }

  function renderChart2DailyTrend(dailyTrend, dailyTarget) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s1-daily');
    var emptyEl = document.getElementById('empty-s1-daily');

    var hiBtn = document.getElementById('spot-high-btn');
    var hiDateEl = document.getElementById('spot-high-date');
    var hiValEl = document.getElementById('spot-high-val');
    var loBtn = document.getElementById('spot-low-btn');
    var loDateEl = document.getElementById('spot-low-date');
    var loValEl = document.getElementById('spot-low-val');

    if (dailyTrend.highestDay) {
      hiDateEl.textContent = cfg.formatShortDate(dailyTrend.highestDay.year, dailyTrend.highestDay.month, dailyTrend.highestDay.day);
      hiValEl.textContent = cfg.formatIDR(dailyTrend.highestDay.value);
      hiBtn.disabled = false;
    } else {
      hiDateEl.textContent = 'Tidak ada transaksi';
      hiValEl.textContent = '-';
      hiBtn.disabled = true;
    }

    if (dailyTrend.lowestDay) {
      loDateEl.textContent = cfg.formatShortDate(dailyTrend.lowestDay.year, dailyTrend.lowestDay.month, dailyTrend.lowestDay.day);
      loValEl.textContent = cfg.formatIDR(dailyTrend.lowestDay.value);
      loBtn.disabled = false;
    } else {
      loDateEl.textContent = 'Tidak ada transaksi';
      loValEl.textContent = '-';
      loBtn.disabled = true;
    }

    var highActive = state.dailyHighlight === 'high' && Boolean(dailyTrend.highestDay);
    var lowActive = state.dailyHighlight === 'low' && Boolean(dailyTrend.lowestDay);
    hiBtn.classList.toggle('is-active', highActive);
    hiBtn.setAttribute('aria-pressed', highActive ? 'true' : 'false');
    loBtn.classList.toggle('is-active', lowActive);
    loBtn.setAttribute('aria-pressed', lowActive ? 'true' : 'false');

    var hasAny = dailyTrend.seriesA.some(function (v) { return v !== 0; }) ||
      dailyTrend.seriesB.some(function (v) { return v != null && v !== 0; });

    // Rev26: effective daily target overlay. dailyTarget.trendTargetSeries is
    // null per day when the calendar month has no monthly target, so the line
    // is dropped and the subtitle/tooltip explain it instead of showing zeros.
    var dt = dailyTarget;
    var targetCurve = dt && dt.hasTarget && Array.isArray(dt.trendTargetSeries) &&
      dt.trendTargetSeries.length === dailyTrend.days.length
      ? dt.trendTargetSeries
      : null;
    var targetHasValues = Boolean(targetCurve) && targetCurve.some(function (v) {
      return v != null && v !== 0;
    });

    dailyTargetChipAvailable = targetHasValues;
    syncDailyLineChips();

    // Rev36: one source of truth for what is drawn (state.dailyLines).
    var showActual = state.dailyLines.actual;
    var showAvg = state.dailyLines.avg3;
    var showMa = state.dailyLines.ma10;
    var showTarget = state.dailyLines.target && targetHasValues;

    // Rev35: only the Aktual Harian line stops at the last day with a
    // transaction (actualCutoffIdx: null = no truncation, -1 = no actual data).
    // dailyTrend.seriesA stays intact for MA, highlight and max consumers.
    var actualCutoffIdx = typeof dailyTrend.actualCutoffIdx === 'number'
      ? dailyTrend.actualCutoffIdx
      : null;
    var actualSeries = actualCutoffIdx == null
      ? dailyTrend.seriesA
      : dailyTrend.seriesA.map(function (v, i) { return i <= actualCutoffIdx ? v : null; });

    var dailySubEl = document.getElementById('s1-daily-subtitle');
    if (dailySubEl) {
      var baseDailySub = 'Tren harian aktual vs rata-rata 3 bulan lalu & MA 10 hari';
      if (!dt || !dt.hasTarget) {
        dailySubEl.textContent = baseDailySub + '. Target harian tidak tersedia: Sheet Target belum memuat target bulanan ' +
          (dt ? dt.fullLabel : 'periode ini') + ' pada toko terpilih, sehingga garis target tidak ditampilkan.';
      } else if (targetHasValues) {
        dailySubEl.textContent = baseDailySub + (dt.trendTargetHasMixedMonths
          ? '. Garis Target Harian memakai model bobot bulan ' + dt.trendTargetMonthLabel +
            ' dan diteruskan ke bulan lain yang ikut ditampilkan.'
          : '. Garis Target Harian sama persis dengan target tiap tanggal pada kalender Daily Target (' +
            dt.trendTargetMonthLabel + ').');
      } else {
        dailySubEl.textContent = baseDailySub + '. Target harian bulan ini bernilai 0 sehingga garis target tidak digambar.';
      }
    }

    if (!hasAny) {
      SPVDash.Exporter.disposeChart('chart-s1-daily');
      dom.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-daily');

    var highlightIdx = highActive
      ? dailyTrend.highestDay.idx
      : (lowActive ? dailyTrend.lowestDay.idx : null);

    var maxSeriesVal = 0;
    for (var sIdx = 0; sIdx < dailyTrend.seriesA.length; sIdx++) {
      if (dailyTrend.seriesA[sIdx] > maxSeriesVal) maxSeriesVal = dailyTrend.seriesA[sIdx];
    }

    var totalDays = dailyTrend.days.length;
    var labelInterval = totalDays > 45 ? Math.ceil(totalDays / 10) : (totalDays > 31 ? 2 : 0);

    var highTextColor = th.isDark ? '#34D399' : '#059669';
    var lowTextColor = th.isDark ? '#FB7185' : '#DC2626';
    var labelHalo = th.isDark ? 'rgba(12, 26, 50, 0.90)' : 'rgba(255, 255, 255, 0.94)';
    var dotBorder = th.isDark ? '#0C1A32' : '#FFFFFF';

    function edgeAlignForIdx(idx) {
      if (idx <= 2) return 'left';
      if (idx >= totalDays - 3) return 'right';
      return 'center';
    }

    var extremePoints = [];
    if (dailyTrend.highestDay) {
      var hi = dailyTrend.highestDay;
      extremePoints.push({
        name: 'Tertinggi',
        value: [hi.idx, hi.value],
        symbolSize: highActive ? 13 : 9,
        itemStyle: {
          color: highTextColor,
          borderColor: highActive ? th.textPrimary : dotBorder,
          borderWidth: highActive ? 2.5 : 2
        },
        label: {
          show: highActive,
          position: 'top',
          distance: 10,
          align: edgeAlignForIdx(hi.idx),
          formatter: compactNoRp(hi.value),
          color: highTextColor,
          fontSize: 17,
          fontWeight: 800,
          fontFamily: 'Plus Jakarta Sans, sans-serif',
          backgroundColor: 'transparent',
          borderWidth: 0,
          padding: 0,
          textBorderColor: labelHalo,
          textBorderWidth: 3
        }
      });
    }
    if (dailyTrend.lowestDay) {
      var lo = dailyTrend.lowestDay;
      var sameAsHigh = dailyTrend.highestDay && lo.idx === dailyTrend.highestDay.idx;
      var lowNearBottom = maxSeriesVal > 0 ? lo.value < maxSeriesVal * 0.22 : true;
      var lowPos = sameAsHigh ? 'bottom' : (lowNearBottom ? 'top' : 'bottom');
      extremePoints.push({
        name: 'Terendah',
        value: [lo.idx, lo.value],
        symbolSize: lowActive ? 13 : 9,
        itemStyle: {
          color: lowTextColor,
          borderColor: lowActive ? th.textPrimary : dotBorder,
          borderWidth: lowActive ? 2.5 : 2
        },
        label: {
          show: lowActive,
          position: lowPos,
          distance: 10,
          align: edgeAlignForIdx(lo.idx),
          formatter: compactNoRp(lo.value),
          color: lowTextColor,
          fontSize: 17,
          fontWeight: 800,
          fontFamily: 'Plus Jakarta Sans, sans-serif',
          backgroundColor: 'transparent',
          borderWidth: 0,
          padding: 0,
          textBorderColor: labelHalo,
          textBorderWidth: 3
        }
      });
    }

    // Rev26: series array is built first so the daily target overlay can sit
    // right after the actual line without a null placeholder in the literal.
    var dailySeries = [
        {
          name: 'Rata-rata 3 Bulan Lalu',
          type: 'line',
          smooth: 0.45,
          showSymbol: false,
          symbol: 'none',
          z: 1,
          lineStyle: { width: 1.4, type: 'dashed', color: th.mutedLine, opacity: 0.65 },
          data: dailyTrend.seriesB
        },
        {
          name: 'Aktual Harian',
          type: 'line',
          smooth: 0.45,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 7,
          z: 3,
          lineStyle: {
            width: 2.2,
            color: th.accentCyan,
            shadowColor: th.isDark ? 'rgba(56, 189, 248, 0.36)' : 'rgba(2, 132, 199, 0.16)',
            shadowBlur: 10
          },
          itemStyle: {
            color: th.accentCyan,
            borderColor: dotBorder,
            borderWidth: 1.5
          },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: th.isDark
                ? [
                    { offset: 0, color: 'rgba(56, 189, 248, 0.34)' },
                    { offset: 0.65, color: 'rgba(91, 168, 255, 0.10)' },
                    { offset: 1, color: 'rgba(56, 189, 248, 0)' }
                  ]
                : [
                    { offset: 0, color: 'rgba(37, 99, 235, 0.22)' },
                    { offset: 0.65, color: 'rgba(2, 132, 199, 0.06)' },
                    { offset: 1, color: 'rgba(2, 132, 199, 0)' }
                  ]
            }
          },
          data: actualSeries
        },
        {
          name: 'MA 10 Hari',
          type: 'line',
          smooth: 0.48,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 5,
          z: 4,
          lineStyle: { width: 1.8, color: th.accentAmber },
          itemStyle: { color: th.accentAmber },
          data: dailyTrend.seriesC
        },
        {
          name: 'Sorotan Ekstrem',
          type: 'scatter',
          symbol: 'circle',
          z: 6,
          silent: true,
          tooltip: { show: false },
          data: extremePoints
        }
    ];
    if (targetHasValues) {
      // Rev28: highlight the gap where actual touches/passes the target line.
      // Stacked invisible base (min of actual/target) + diff fill on top, so
      // only the actual-above-target region is shaded. Silent, no legend/tooltip.
      var gapBase = [], gapDiff = [];
      for (var gi = 0; gi < targetCurve.length; gi++) {
        var gAct = actualSeries[gi], gTgt = targetCurve[gi];
        if (gAct == null || gAct <= 0 || gTgt == null) { gapBase.push(null); gapDiff.push(null); }
        else { gapBase.push(Math.min(gAct, gTgt)); gapDiff.push(Math.max(gAct - gTgt, 0)); }
      }
      dailySeries.splice(2, 0,
        { name: '__gapBase', type: 'line', stack: 'targetGap', smooth: 0.45, showSymbol: false,
          symbol: 'none', silent: true, z: 1, tooltip: { show: false },
          lineStyle: { width: 0, opacity: 0 }, areaStyle: { opacity: 0 }, data: gapBase },
        { name: '__gapFill', type: 'line', stack: 'targetGap', smooth: 0.45, showSymbol: false,
          symbol: 'none', silent: true, z: 1, tooltip: { show: false },
          lineStyle: { width: 0, opacity: 0 },
          areaStyle: { color: th.isDark ? 'rgba(34, 197, 94, 0.38)' : 'rgba(22, 163, 74, 0.30)' },
          data: gapDiff });
      // index 1 = Aktual Harian line, so the target overlay follows it.
      // Rev27: target line styled like Aktual Harian, solid red.
      dailySeries.splice(4, 0, {
        name: 'Target Harian',
        type: 'line',
        smooth: 0.45,
        showSymbol: false,
        symbol: 'circle',
        symbolSize: 7,
        z: 2,
        lineStyle: {
          width: 2.2,
          color: '#ef4444',
          shadowColor: th.isDark ? 'rgba(239, 68, 68, 0.36)' : 'rgba(220, 38, 38, 0.16)',
          shadowBlur: 10
        },
        itemStyle: { color: '#ef4444', borderColor: dotBorder, borderWidth: 1.5 },
        areaStyle: {
          color: {
            type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
            colorStops: th.isDark
              ? [{ offset: 0, color: 'rgba(239, 68, 68, 0.08)' }, { offset: 1, color: 'rgba(239, 68, 68, 0)' }]
              : [{ offset: 0, color: 'rgba(220, 38, 38, 0.06)' }, { offset: 1, color: 'rgba(220, 38, 38, 0)' }]
          }
        },
        data: targetCurve
      });
    }

    // Rev36: hidden lines are dropped from the option, so the chart, tooltip
    // and chips can never disagree. Gap shading needs both parents on.
    dailySeries = dailySeries.filter(function (s) {
      if (s.name === 'Aktual Harian') return showActual;
      if (s.name === 'Rata-rata 3 Bulan Lalu') return showAvg;
      if (s.name === 'MA 10 Hari') return showMa;
      if (s.name === 'Sorotan Ekstrem') return showActual;
      if (s.name === 'Target Harian') return showTarget;
      if (s.name === '__gapBase' || s.name === '__gapFill') return showTarget && showActual;
      return true;
    });

    chart.setOption({
      animationDuration: 260,
      animationEasing: 'cubicOut',
      // Rev36: no legend in this chart (chips replace it), so the top gap it
      // reserved is reclaimed.
      grid: { left: 12, right: 16, top: 12, bottom: 26, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'line', lineStyle: { color: th.accentBlue, type: 'dashed', width: 1.2 } },
        formatter: function (params) {
          if (!params || !params.length) return '';
          var idx = params[0].dataIndex;
          var dk = dailyTrend.dateKeys[idx];
          var wName = dailyTrend.weekdayNames ? dailyTrend.weekdayNames[idx] : '';
          var wkndBadge = dailyTrend.isWeekend && dailyTrend.isWeekend[idx] ? ' (Akhir Pekan)' : '';
          var dateStr = dk ? (dk.day + ' ' + cfg.formatMonthYear(dk.year, dk.month)) : dailyTrend.days[idx];
          var lines = [
            '<strong>' + cfg.escapeHtml(wName) + ', ' + cfg.escapeHtml(dateStr) + wkndBadge + '</strong>'
          ];
          // Rev26: Target Harian is printed as ONE line (target + pencapaian)
          // right after the actual, so the figure is never repeated.
          var targetParam = null;
          for (var tpi = 0; tpi < params.length; tpi++) {
            if (params[tpi].seriesName === 'Target Harian') { targetParam = params[tpi]; break; }
          }
          var pastCutoff = actualCutoffIdx != null && idx > actualCutoffIdx;
          var targetInsertAt = -1;
          for (var i = 0; i < params.length; i++) {
            var pr = params[i];
            if (pr.seriesName === 'Sorotan Ekstrem') continue;
            if (pr.seriesName === 'Target Harian') continue;
            if (pr.seriesName === '__gapBase' || pr.seriesName === '__gapFill') continue;
            if (pr.seriesName === 'Aktual Harian' && pastCutoff) continue;
            var val = pr.data && typeof pr.data === 'object' && 'value' in pr.data ? pr.data.value : pr.value;
            var valStr = val == null ? 'Tidak ada data' : cfg.formatIDR(val);
            lines.push(pr.marker + ' ' + cfg.escapeHtml(pr.seriesName) + ': <b>' + valStr + '</b>');
            if (targetInsertAt === -1 && pr.seriesName === 'Aktual Harian') {
              targetInsertAt = lines.length;
            } else if (targetInsertAt === -1 && pastCutoff && pr.seriesName === 'MA 10 Hari') {
              // No actual row after the cutoff: keep the target line where it
              // sits today, right below the actual line (above MA 10 Hari).
              targetInsertAt = lines.length - 1;
            }
          }
          if (targetHasValues && targetParam) {
            var dayTarget = targetCurve[idx];
            var dayActual = dailyTrend.seriesA[idx];
            var tcDate = dt.trendTargetDates ? dt.trendTargetDates[idx] : null;
            var tcElapsed = Boolean(dt.hasElapsed && tcDate && tcDate.isCalendarMonth &&
              tcDate.day <= dt.latestDataDay);
            // Post-cutoff days keep their original tcElapsed classification:
            // non-elapsed keeps the 'hari mendatang' suffix; elapsed drops only
            // the pencapaian text (no relabel as future).
            var tgtSuffix = '';
            if (tcElapsed) {
              // Rev36: pencapaian is only meaningful when the actual line is on.
              if (!pastCutoff && showActual) {
                tgtSuffix = dayTarget > 0
                  ? ' \u00b7 pencapaian <b>' + cfg.formatPct((dayActual / dayTarget) * 100) + '</b>'
                  : ' \u00b7 target 0, pencapaian tidak dihitung';
              }
            } else {
              tgtSuffix = ' \u00b7 hari mendatang';
            }
            if (dayTarget != null) {
              var tgtLine = (targetParam.marker || '') + ' Target Harian: <b>' + cfg.formatIDR(dayTarget) + '</b>' +
                tgtSuffix;
              if (targetInsertAt >= 0) lines.splice(targetInsertAt, 0, tgtLine);
              else lines.push(tgtLine);
            }
          } else if (dt && !dt.hasTarget && state.dailyLines.target) {
            lines.push('<span style="opacity:0.78;font-size:11px;">Target harian tidak tersedia untuk ' +
              cfg.escapeHtml(dt.fullLabel) + ' (Sheet Target kosong).</span>');
          }
          var det = dailyTrend.seriesBDetails[idx];
          if (showAvg && det && det.breakdown && det.breakdown.length > 0) {
            lines.push('<span style="opacity:0.78;font-size:11px;">Basis 3 bln lalu (' + det.count + ' bln): ' + cfg.escapeHtml(det.breakdown.join(' | ')) + '</span>');
          }
          return lines.join('<br/>');
        }
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        splitLine: { show: false },
        data: dailyTrend.days,
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: { color: th.textMuted, fontSize: 10.5, interval: labelInterval, hideOverlap: true }
      },
      yAxis: {
        type: 'value',
        splitLine: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: th.textMuted,
          fontSize: 10.5,
          formatter: function (val) { return cfg.formatCompactIDR(val); }
        }
      },
      series: dailySeries
    }, true);
  }

  function formatMonthlySummaryPeriod(monthlyTrend) {
    var count = monthlyTrend.length;
    if (count === 1) {
      var only = monthlyTrend[0];
      return '1 bulan (' + (only.fullLabel || only.label || '-') + ')';
    }
    var isContiguous = true;
    for (var i = 1; i < count; i++) {
      var prevIdx = monthlyTrend[i - 1].year * 12 + monthlyTrend[i - 1].month;
      var curIdx = monthlyTrend[i].year * 12 + monthlyTrend[i].month;
      if (curIdx !== prevIdx + 1) {
        isContiguous = false;
        break;
      }
    }
    var first = monthlyTrend[0];
    var last = monthlyTrend[count - 1];
    if (isContiguous) {
      if (first.year === last.year) {
        return count + ' bulan (' + first.label + ' - ' + last.label + ' ' + last.year + ')';
      }
      return count + ' bulan (' + first.label + ' ' + first.year + ' - ' + last.label + ' ' + last.year + ')';
    }
    if (count <= 3) {
      return count + ' bulan (' + monthlyTrend.map(function (r) { return r.label; }).join(', ') + ' ' + last.year + ')';
    }
    return count + ' bulan (' + first.label + ' s/d ' + last.label + ' ' + last.year + ')';
  }

  function renderMonthlyTrendSummary(monthlyTrend, hasData) {
    var cfg = SPVDash.Config;
    var wrap = document.getElementById('s1-monthly-summary');
    var totalCtxEl = document.getElementById('s1-monthly-total-ctx');
    var totalNetEl = document.getElementById('s1-monthly-total-net');
    var totalMomEl = document.getElementById('s1-monthly-total-mom');
    var avgCtxEl = document.getElementById('s1-monthly-avg-ctx');
    var avgNetEl = document.getElementById('s1-monthly-avg-net');
    var avgMomEl = document.getElementById('s1-monthly-avg-mom');
    if (!wrap || !totalNetEl || !avgNetEl || !avgMomEl) return;

    if (!hasData || !monthlyTrend || !monthlyTrend.length) {
      wrap.hidden = true;
      if (totalCtxEl) totalCtxEl.textContent = '-';
      totalNetEl.textContent = '-';
      if (totalMomEl) {
        totalMomEl.textContent = '\u2014';
        totalMomEl.className = 'monthly-summary-mom tabular-nums monthly-mom--na';
      }
      if (avgCtxEl) avgCtxEl.textContent = '-';
      avgNetEl.textContent = '-';
      avgMomEl.textContent = '\u2014';
      avgMomEl.className = 'monthly-summary-mom tabular-nums monthly-mom--na';
      return;
    }

    var totalNet = 0;
    var momSum = 0;
    var momCount = 0;
    for (var i = 0; i < monthlyTrend.length; i++) {
      var r = monthlyTrend[i];
      totalNet += r.net;
      if (r.momPct != null && Number.isFinite(r.momPct)) {
        momSum += r.momPct;
        momCount += 1;
      }
    }

    var monthCount = monthlyTrend.length;
    var avgNet = totalNet / monthCount;
    var avgMom = momCount > 0 ? momSum / momCount : null;

    if (totalCtxEl) {
      totalCtxEl.textContent = formatMonthlySummaryPeriod(monthlyTrend);
    }
    totalNetEl.textContent = cfg.formatIDR(totalNet);
    if (totalMomEl) {
      totalMomEl.textContent = '\u2014';
      totalMomEl.className = 'monthly-summary-mom tabular-nums monthly-mom--na';
    }

    if (avgCtxEl) {
      if (momCount === 0) {
        avgCtxEl.textContent = 'Per bulan (' + monthCount + ' bulan, tanpa pembanding MoM)';
      } else if (momCount < monthCount) {
        avgCtxEl.textContent = 'Per bulan (' + monthCount + ' bulan, MoM ' + momCount + ' bulan)';
      } else {
        avgCtxEl.textContent = 'Per bulan (' + monthCount + ' bulan)';
      }
    }
    avgNetEl.textContent = cfg.formatIDR(avgNet);

    if (avgMom == null || !Number.isFinite(avgMom)) {
      avgMomEl.textContent = '\u2014';
      avgMomEl.className = 'monthly-summary-mom tabular-nums monthly-mom--na';
    } else {
      var cls = avgMom >= 0 ? 'monthly-mom--pos' : 'monthly-mom--neg';
      avgMomEl.textContent = cfg.formatSignedPct(avgMom);
      avgMomEl.className = 'monthly-summary-mom tabular-nums ' + cls;
    }

    wrap.hidden = false;
  }

  // Revision Item 7: Sales Monthly Trend + MoM Growth %
  function renderMonthlyTrendChart(monthlyTrend, compare) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s1-monthly');
    var emptyEl = document.getElementById('empty-s1-monthly');
    var badgeEl = document.getElementById('s1-monthly-mom-badge');
    // Rev22: one extra trailing bar for the compare month (primary untouched).
    var cmp = compare && compare.net != null ? compare : null;

    if (!monthlyTrend || !monthlyTrend.length) {
      SPVDash.Exporter.disposeChart('chart-s1-monthly');
      dom.hidden = true;
      emptyEl.hidden = false;
      if (badgeEl) badgeEl.hidden = true;
      renderMonthlyTrendSummary(null, false);
      return;
    }

    var latestPoint = monthlyTrend[monthlyTrend.length - 1];
    if (badgeEl) {
      if (latestPoint && latestPoint.momPct != null) {
        badgeEl.hidden = false;
        var signCls = latestPoint.momPct >= 0 ? 'pill-chip--positive' : 'pill-chip--negative';
        badgeEl.className = 'pill-chip tabular-nums ' + signCls;
        badgeEl.textContent = 'MoM ' + latestPoint.label + ': ' + cfg.formatSignedPct(latestPoint.momPct) +
          ' vs ' + cfg.MONTH_NAMES_ID[latestPoint.prevMonth - 1];
      } else {
        badgeEl.hidden = true;
      }
    }

    var hasNonZero = monthlyTrend.some(function (p) { return p.net !== 0; });
    if (!hasNonZero) {
      SPVDash.Exporter.disposeChart('chart-s1-monthly');
      dom.hidden = true;
      emptyEl.hidden = false;
      renderMonthlyTrendSummary(null, false);
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    renderMonthlyTrendSummary(monthlyTrend, true);
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-monthly');

    var nets = monthlyTrend.map(function (r) { return r.net; });
    if (cmp) nets = nets.concat([cmp.net]);
    var maxNet = Math.max.apply(null, nets.concat([0]));
    var minNet = Math.min.apply(null, nets.concat([0]));
    var netSpan = Math.max(1, maxNet - minNet);
    var yMin = minNet < 0 ? minNet - netSpan * 0.2 : 0;
    var yMax = maxNet > 0 ? maxNet + netSpan * 0.34 : (minNet < 0 ? 0 : 1);

    var momVals = [];
    for (var mi = 0; mi < monthlyTrend.length; mi++) {
      if (monthlyTrend[mi].momPct != null && Number.isFinite(monthlyTrend[mi].momPct)) {
        momVals.push(monthlyTrend[mi].momPct);
      }
    }
    if (cmp && cmp.momPct != null && Number.isFinite(cmp.momPct)) {
      momVals.push(cmp.momPct);
    }
    var momMin = -10;
    var momMax = 10;
    if (momVals.length > 0) {
      var minM = Math.min.apply(null, momVals);
      var maxM = Math.max.apply(null, momVals);
      var mSpan = maxM - minM;
      var mPadBottom = mSpan > 0 ? mSpan * 0.55 : Math.max(22, Math.abs(maxM) * 0.5);
      var mPadTop = mSpan > 0 ? mSpan * 1.05 : Math.max(30, Math.abs(maxM) * 0.85);
      momMin = minM - mPadBottom;
      momMax = maxM + mPadTop;
    }

    var barGradient = {
      type: 'linear',
      x: 0,
      y: 0,
      x2: 0,
      y2: 1,
      colorStops: th.isDark
        ? [
          { offset: 0, color: '#7CC0FF' },
          { offset: 0.45, color: '#3B82F6' },
          { offset: 1, color: 'rgba(59, 130, 246, 0.24)' }
        ]
        : [
          { offset: 0, color: '#3B82F6' },
          { offset: 0.5, color: '#1D4ED8' },
          { offset: 1, color: 'rgba(37, 99, 235, 0.20)' }
        ]
    };

    // Compare bar: muted token (violet at low opacity) so the primary bars stay
    // the visual anchor in both dark and light themes (Kiana, 12 Des 2026).
    var compareGradient = verticalGradient(
      hexToRgba(th.accentViolet, th.isDark ? 0.55 : 0.48),
      hexToRgba(th.accentViolet, th.isDark ? 0.14 : 0.18)
    );

    var primaryLatest = monthlyTrend[monthlyTrend.length - 1];
    var xLabels = monthlyTrend.map(function (r) { return r.label; });
    var barSeriesData = monthlyTrend.map(function (r) {
      return {
        value: r.net,
        rowMeta: r,
        label: r.net < 0 ? { position: 'bottom' } : { position: 'top' }
      };
    });
    var momSeriesData = monthlyTrend.map(function (r) {
      if (r.momPct == null) return { value: null };
      return { value: Number(r.momPct.toFixed(1)) };
    });
    var compareBarSeriesData = monthlyTrend.map(function () { return { value: null }; });
    // Rev23.2 (Kiana, 12 Des 2026): the compare category sits FIRST (leftmost)
    // on the x-axis, so its bar pairs with the primary bar of the same slot and
    // is never the far-right lone bar. Everything else gets a leading null.
    if (cmp) {
      xLabels.unshift(cmp.label + '*' + (String(cmp.year) === String(primaryLatest.year) ? '' : '\n' + cmp.year));
      barSeriesData.unshift({ value: null });
      momSeriesData.unshift({ value: null });
      compareBarSeriesData.unshift({
        value: cmp.net,
        compareMeta: cmp,
        label: cmp.net < 0 ? { position: 'bottom' } : { position: 'top' }
      });
    }

    chart.setOption({
      animationDuration: 260,
      animationEasing: 'cubicOut',
      // Rev23.1: grouped pairs need wider categories (barMaxWidth 26 + gap) so
      // both bars stay readable; same frame height as before (no layout change).
      grid: { left: 10, right: 10, top: 44, bottom: 24, containLabel: true },
      barCategoryGap: '38%',
      barGap: '18%',
      legend: {
        top: 0,
        right: 4,
        itemWidth: 14,
        itemHeight: 8,
        textStyle: { color: th.textSecondary, fontSize: 11, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        data: cmp
          ? [cmp.legendLabel, 'Total Net', 'MoM Growth %']
          : ['Total Net', 'MoM Growth %']
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        formatter: function (params) {
          if (!params || !params.length) return '';
          // Compare occupies category idx 0; primary months are shifted by 1.
          var idx = params[0].dataIndex;
          if (cmp && idx === 0) {
            var momCmp = cmp.momPct != null
              ? '<b>' + cfg.formatSignedPct(cmp.momPct) + '</b> (' + cfg.formatIDR(cmp.net - cmp.prevNet) + ')'
              : 'Tidak ada data bulan sebelumnya';
            var vsPrimary = cmp.vsPrimaryPct != null
              ? '<b>' + cfg.formatSignedPct(cmp.vsPrimaryPct) + '</b> (' +
                cfg.formatIDR(cmp.net - cmp.primaryLatestNet) + ')'
              : 'Tidak dapat dihitung';
            return [
              '<strong>' + cfg.escapeHtml(cmp.fullLabel) + ' (pembanding)</strong>',
              'Total Net: <b>' + cfg.formatIDR(cmp.net) + '</b>',
              'MoM vs ' + cfg.escapeHtml(cmp.prevLabel) + ': ' + momCmp,
              'Bulan sebelumnya: ' + (cmp.prevNet != null ? cfg.formatIDR(cmp.prevNet) : '-'),
              'Selisih vs ' + cfg.escapeHtml(primaryLatest.fullLabel) + ': ' + vsPrimary
            ].join('<br/>');
          }
          var row = monthlyTrend[cmp ? idx - 1 : idx];
          if (!row) return '';
          var momStr = row.momPct != null
            ? '<b>' + cfg.formatSignedPct(row.momPct) + '</b> (' + cfg.formatIDR(row.net - row.prevNet) + ')'
            : 'Tidak ada data bulan sebelumnya';
          var prevStr = row.prevNet != null ? cfg.formatIDR(row.prevNet) : '-';
          return [
            '<strong>' + cfg.escapeHtml(row.fullLabel) + '</strong>',
            'Total Net: <b>' + cfg.formatIDR(row.net) + '</b>',
            'MoM vs ' + cfg.escapeHtml(row.prevLabel) + ': ' + momStr,
            'Bulan sebelumnya: ' + prevStr
          ].join('<br/>');
        }
      },
      xAxis: {
        type: 'category',
        splitLine: { show: false },
        data: xLabels,
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: { interval: 0, color: th.textPrimary, fontWeight: 600, fontSize: 11 }
      },
      yAxis: [
        {
          type: 'value',
          show: false,
          min: yMin,
          max: yMax,
          splitLine: { show: false },
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { show: false }
        },
        {
          type: 'value',
          show: false,
          min: momMin,
          max: momMax,
          splitLine: { show: false },
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { show: false }
        }
      ],
      series: [
        // Rev23.1: compare bar FIRST so it renders as the LEFT bar of a true
        // side-by-side group (berdampingan). No barGap '-100%' override here:
        // ECharts groups same-axis bars next to each other, so a larger compare
        // month is fully readable instead of being hidden behind the primary.
        ...(cmp ? [{
          name: cmp.legendLabel,
          type: 'bar',
          yAxisIndex: 0,
          barMaxWidth: 26,
          barGap: '18%',
          itemStyle: {
            borderRadius: [12, 12, 0, 0],
            color: compareGradient,
            borderColor: hexToRgba(th.accentViolet, th.isDark ? 0.45 : 0.38),
            borderWidth: 1,
            opacity: 0.85
          },
          label: {
            show: true,
            position: 'top',
            distance: 6,
            formatter: function (p) {
              var cmpMeta = p.data && p.data.compareMeta ? p.data.compareMeta : null;
              if (!cmpMeta) return '';
              var netTxt = compactNoRp(p.value);
              var cmpTag = cmpMeta.momPct == null ? null : (cmpMeta.momPct >= 0 ? 'pos' : 'neg');
              var cmpMomStr = cmpTag
                ? '{' + cmpTag + '|' + cfg.formatSignedPct(cmpMeta.momPct) + '}\n'
                : '';
              return cmpMomStr + '{cmp|' + netTxt + '}';
            },
            rich: {
              pos: { fontSize: 10, fontWeight: 800, color: th.accentEmerald, lineHeight: 13, fontFamily: 'Plus Jakarta Sans, sans-serif' },
              neg: { fontSize: 10, fontWeight: 800, color: th.accentRose, lineHeight: 13, fontFamily: 'Plus Jakarta Sans, sans-serif' },
              cmp: { fontSize: 10, fontWeight: 700, color: th.accentViolet, lineHeight: 13, fontFamily: 'Plus Jakarta Sans, sans-serif' }
            }
          },
          data: compareBarSeriesData
        }] : []),
        {
          name: 'Total Net',
          type: 'bar',
          yAxisIndex: 0,
          barMaxWidth: 26,
          barGap: '18%',
          z: 2,
          itemStyle: {
            borderRadius: [12, 12, 0, 0],
            color: barGradient
          },
          label: {
            show: true,
            position: 'top',
            distance: 6,
            formatter: function (p) {
              var meta = p.data && p.data.rowMeta ? p.data.rowMeta : null;
              var cmpMeta = p.data && p.data.compareMeta ? p.data.compareMeta : null;
              var netTxt = compactNoRp(p.value);
              if (cmpMeta) {
                var cmpTag = cmpMeta.momPct == null ? null : (cmpMeta.momPct >= 0 ? 'pos' : 'neg');
                var cmpMomStr = cmpTag
                  ? '{' + cmpTag + '|' + cfg.formatSignedPct(cmpMeta.momPct) + '}\n'
                  : '';
                return cmpMomStr + '{cmp|' + netTxt + '}';
              }
              if (!meta || meta.momPct == null) {
                return '{net|' + netTxt + '}';
              }
              var tag = meta.momPct >= 0 ? 'pos' : 'neg';
              return '{' + tag + '|' + cfg.formatSignedPct(meta.momPct) + '}\n{net|' + netTxt + '}';
            },
            rich: {
              pos: { fontSize: 10, fontWeight: 800, color: th.accentEmerald, lineHeight: 13, fontFamily: 'Plus Jakarta Sans, sans-serif' },
              neg: { fontSize: 10, fontWeight: 800, color: th.accentRose, lineHeight: 13, fontFamily: 'Plus Jakarta Sans, sans-serif' },
              net: { fontSize: 10, fontWeight: 700, color: th.textPrimary, lineHeight: 13, fontFamily: 'Plus Jakarta Sans, sans-serif' },
              cmp: { fontSize: 10, fontWeight: 700, color: th.accentViolet, lineHeight: 13, fontFamily: 'Plus Jakarta Sans, sans-serif' }
            }
          },
          data: barSeriesData
        },
        {
          name: 'MoM Growth %',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.48,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 5,
          lineStyle: { width: 1.8, color: th.accentCyan, opacity: 0.2 },
          itemStyle: {
            color: function (p) {
              var v = p.value;
              if (v == null) return th.mutedLine;
              return v >= 0 ? th.accentEmerald : th.accentRose;
            },
            opacity: 0.2,
            borderColor: th.isDark ? '#0C1A32' : '#FFFFFF',
            borderWidth: 1.5
          },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: th.isDark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(2, 132, 199, 0.06)' },
                { offset: 1, color: 'rgba(56, 189, 248, 0)' }
              ]
            }
          },
          emphasis: {
            lineStyle: { opacity: 0.55 },
            itemStyle: { opacity: 0.85 }
          },
          label: { show: false },
          data: momSeriesData
        }
      ]
    }, true);
  }

  function latestSelectedMonth() {
    var arr = Array.isArray(state.months) ? state.months.slice() : [];
    if (!arr.length) return 1;
    arr.sort(function (a, b) { return a - b; });
    return arr[arr.length - 1];
  }

  function primaryMonthsRangeLabel() {
    var cfg = SPVDash.Config;
    var arr = (Array.isArray(state.months) ? state.months.slice() : []).sort(function (a, b) { return a - b; });
    if (arr.length < 2) return cfg.formatMonthYear(state.year, arr[0] || latestSelectedMonth());
    var first = cfg.MONTH_NAMES_ID[arr[0] - 1] || arr[0];
    var last = cfg.MONTH_NAMES_ID[arr[arr.length - 1] - 1] || arr[arr.length - 1];
    return first + ' s/d ' + last + ' ' + state.year + ' (' + arr.length + ' bln)';
  }

  function renderDowSummary(dowSummary, hasAny) {
    var cfg = SPVDash.Config;
    var wrap = document.getElementById('s1-dow-summary');
    if (!wrap) return;
    if (!hasAny || !dowSummary) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    var isQty = state.dowMetric === 'qty';

    function setCard(prefix, bucket) {
      var valEl = document.getElementById('s1-dow-' + prefix + '-val');
      var subEl = document.getElementById('s1-dow-' + prefix + '-sub');
      if (!valEl || !subEl || !bucket) return;
      if (isQty) {
        valEl.textContent = cfg.formatNum(bucket.avgQty, 1) + ' unit/hari';
        subEl.textContent = cfg.formatNum(bucket.totalQty) + ' unit | ' + bucket.occurrences + ' hari';
      } else {
        valEl.textContent = cfg.formatIDR(bucket.avgValue);
        subEl.textContent = cfg.formatCompactIDR(bucket.totalValue) + ' | ' + bucket.occurrences + ' hari';
      }
    }

    setCard('weekday', dowSummary.weekday);
    setCard('weekend', dowSummary.weekend);
    setCard('overall', dowSummary.overall);
  }

  function renderChart3DayOfWeek(dowBuckets, dowSummary, compare) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s1-dow');
    var emptyEl = document.getElementById('empty-s1-dow');
    var isQty = state.dowMetric === 'qty';
    var cmpDow = compare && compare.dayOfWeek ? compare : null;

    var hasAny = dowBuckets.some(function (b) { return b.totalValue !== 0 || b.totalQty !== 0; });
    renderDowSummary(dowSummary, hasAny);

    if (!hasAny) {
      SPVDash.Exporter.disposeChart('chart-s1-dow');
      dom.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-dow');

    // Primary label mirrors the existing subtitle wording (DEVICE only).
    var primaryLegend = state.months.length > 1
      ? primaryMonthsRangeLabel()
      : cfg.formatMonthYear(state.year, latestSelectedMonth());

    var primarySeries = {
      name: primaryLegend,
      type: 'bar',
      barMaxWidth: 38,
      itemStyle: {
        borderRadius: [10, 10, 0, 0],
        color: verticalGradient(
          isQty ? th.accentCyan : th.accentEmerald,
          hexToRgba(isQty ? th.accentCyan : th.accentEmerald, th.isDark ? 0.34 : 0.42)
        )
      },
      label: {
        show: true,
        position: 'top',
        color: th.textPrimary,
        fontWeight: 700,
        fontSize: 10.5,
        formatter: function (p) {
          return isQty ? cfg.formatNum(p.value, 1) : cfg.formatCompactIDR(p.value);
        }
      },
      data: dowBuckets.map(function (b) { return isQty ? b.avgQty : b.avgValue; })
    };

    // Rev23: compare series FIRST (left bar of each pair), primary second.
    // Primary series carries the interaction (label/z) so it stays dominant.
    primarySeries.z = 2;
    var dowSeries = [];
    if (cmpDow) {
      dowSeries.push({
        name: cmpDow.legendLabel,
        type: 'bar',
        barMaxWidth: 38,
        itemStyle: {
          borderRadius: [10, 10, 0, 0],
          color: verticalGradient(
            hexToRgba(th.accentViolet, th.isDark ? 0.55 : 0.48),
            hexToRgba(th.accentViolet, th.isDark ? 0.14 : 0.18)
          )
        },
        label: {
          show: true,
          position: 'top',
          color: th.accentViolet,
          fontWeight: 700,
          fontSize: 10,
          formatter: function (p) {
            if (p.value == null) return '';
            return isQty ? cfg.formatNum(p.value, 1) : cfg.formatCompactIDR(p.value);
          }
        },
        data: cmpDow.dayOfWeek.map(function (b) {
          if (!cmpDow.hasData) return null;
          return isQty ? b.avgQty : b.avgValue;
        })
      });
    }
    dowSeries.push(primarySeries);

    chart.setOption({
      animationDuration: 240,
      animationEasing: 'cubicOut',
      grid: { left: 10, right: 10, top: 32, bottom: 26, containLabel: true },
      legend: cmpDow
        ? {
          top: 0,
          right: 4,
          itemWidth: 14,
          itemHeight: 8,
          textStyle: { color: th.textSecondary, fontSize: 11, fontFamily: 'Plus Jakarta Sans, sans-serif' },
          data: [cmpDow.legendLabel, primaryLegend]
        }
        : { show: false },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'shadow' },
        formatter: function (params) {
          var idx = params && params.length ? params[0].dataIndex : 0;
          var b = dowBuckets[idx];
          var lines = [
            '<strong>' + cfg.escapeHtml(b.fullLabel) + '</strong> (DEVICE saja)',
            '<span style="opacity:.75">' + cfg.escapeHtml(primaryLegend) + '</span>',
            '&nbsp;Rata-rata Value: <b>' + cfg.formatIDR(b.avgValue) + '</b>',
            '&nbsp;Rata-rata Qty: <b>' + cfg.formatNum(b.avgQty, 2) + ' unit</b>',
            '&nbsp;Total: ' + cfg.formatIDR(b.totalValue) + ' | ' + cfg.formatNum(b.totalQty, 2) +
              ' unit | ' + b.occurrences + ' hari'
          ];
          if (cmpDow) {
            var cb = cmpDow.dayOfWeek[idx];
            lines.push('<span style="opacity:.75">' + cfg.escapeHtml(cmpDow.legendLabel) + '</span>');
            lines.push('&nbsp;Rata-rata Value: <b>' + cfg.formatIDR(cb.avgValue) + '</b>');
            lines.push('&nbsp;Rata-rata Qty: <b>' + cfg.formatNum(cb.avgQty, 2) + ' unit</b>');
            lines.push('&nbsp;Total: ' + cfg.formatIDR(cb.totalValue) + ' | ' + cfg.formatNum(cb.totalQty, 2) +
              ' unit | ' + cb.occurrences + ' hari');
          }
          return lines.join('<br/>');
        }
      },
      xAxis: {
        type: 'category',
        splitLine: { show: false },
        data: dowBuckets.map(function (b) { return b.label; }),
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: { interval: 0, color: th.textPrimary, fontWeight: 600, fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        show: false,
        splitLine: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { show: false }
      },
      series: dowSeries
    }, true);
  }

  // Rev22: Sales by Week - Total Net per Mon-Sun week inside the latest
  // primary month, with the compare month aligned by week index (Minggu 1 vs
  // Minggu 1, ...; missing index = null).
  function renderWeeklySalesChart(weeklySales, compare) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s1-week');
    var emptyEl = document.getElementById('empty-s1-week');
    var subEl = document.getElementById('s1-week-subtitle');
    var badgeEl = document.getElementById('s1-week-badge');

    if (!dom || !emptyEl) return;

    if (!weeklySales || !weeklySales.buckets || !weeklySales.buckets.length) {
      SPVDash.Exporter.disposeChart('chart-s1-week');
      dom.hidden = true;
      emptyEl.hidden = false;
      if (badgeEl) badgeEl.hidden = true;
      return;
    }

    var primaryLabel = weeklySales.fullLabel;
    if (subEl) {
      subEl.textContent = 'Total Net per minggu (Senin-Minggu) di dalam bulan ' + primaryLabel +
        (weeklySales.isMultiMonth
          ? ' - bulan terpilih terakhir dari ' + weeklySales.monthsLabel
          : '') +
        '. Minggu pertama/terakhir mengikuti batas bulan.';
    }

    var cmpWeek = compare && compare.weeklySales ? compare.weeklySales : null;
    var hasPrimaryNet = weeklySales.buckets.some(function (b) { return b.net != null; });

    if (!hasPrimaryNet) {
      SPVDash.Exporter.disposeChart('chart-s1-week');
      dom.hidden = true;
      emptyEl.hidden = false;
      if (badgeEl) badgeEl.hidden = true;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;

    if (badgeEl) {
      if (weeklySales.latestDataDay > 0 && weeklySales.latestDataDay < weeklySales.totalDays) {
        var running = weeklySales.buckets.filter(function (b) { return b.isRunning; })[0];
        badgeEl.hidden = false;
        badgeEl.className = 'pill-chip pill-chip--info tabular-nums';
        badgeEl.textContent = 'Data s/d hari ke-' + weeklySales.latestDataDay + ' dari ' +
          weeklySales.totalDays + (running ? ' | ' + running.label + ' berjalan' : '');
      } else {
        badgeEl.hidden = true;
      }
    }

    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-week');

    var weekCount = weeklySales.buckets.length;
    var cmpByIndex = Object.create(null);
    if (cmpWeek && cmpWeek.buckets) {
      for (var ci = 0; ci < cmpWeek.buckets.length; ci++) {
        cmpByIndex[cmpWeek.buckets[ci].index] = cmpWeek.buckets[ci];
      }
    }

    var xLabels = [];
    var primaryData = [];
    var compareData = [];
    for (var wi = 0; wi < weekCount; wi++) {
      var pb = weeklySales.buckets[wi];
      xLabels.push('Minggu ' + pb.index);
      primaryData.push(pb.net);
      var cb = cmpByIndex[pb.index];
      compareData.push(cb && cb.net != null ? cb.net : null);
    }

    function diffPct(primaryNet, compareNet) {
      if (primaryNet == null || compareNet == null || compareNet === 0) return null;
      return ((primaryNet - compareNet) / Math.abs(compareNet)) * 100;
    }

    // Rev23: week-by-week growth vs the PREVIOUS primary week (primary only).
    // Minggu 1 has no previous week inside the month -> no growth label.
    function weekGrowthPct(weekIdx) {
      if (weekIdx <= 0) return null;
      var cur = weeklySales.buckets[weekIdx];
      var prev = weeklySales.buckets[weekIdx - 1];
      if (!cur || !prev) return null;
      if (cur.net == null || !cur.hasElapsed) return null;
      if (prev.net == null || !prev.hasElapsed) return null;
      if (prev.net === 0) return null;
      return ((cur.net - prev.net) / Math.abs(prev.net)) * 100;
    }

    var weekGrowth = [];
    for (var gi = 0; gi < weekCount; gi++) weekGrowth.push(weekGrowthPct(gi));

    // Rev23: compare series FIRST so it renders as the left bar of each pair;
    // primary stays the visual anchor (label + growth annotation).
    var series = [];

    if (cmpWeek && cmpWeek.hasData) {
      series.push({
        name: cmpWeek.fullLabel + ' (pembanding)',
        type: 'bar',
        barMaxWidth: 34,
        itemStyle: {
          borderRadius: [10, 10, 0, 0],
          color: verticalGradient(
            hexToRgba(th.accentViolet, th.isDark ? 0.55 : 0.48),
            hexToRgba(th.accentViolet, th.isDark ? 0.14 : 0.18)
          )
        },
        label: {
          show: true,
          position: 'top',
          distance: 6,
          color: th.accentViolet,
          fontWeight: 700,
          fontSize: 10,
          formatter: function (p) {
            if (p.value == null) return '';
            return compactNoRp(p.value);
          }
        },
        data: compareData
      });
    }

    series.push({
      name: primaryLabel,
      type: 'bar',
      barMaxWidth: 34,
      z: 2,
      itemStyle: {
        borderRadius: [10, 10, 0, 0],
        color: verticalGradient(
          th.isDark ? '#7CC0FF' : '#3B82F6',
          hexToRgba(th.accentBlue, th.isDark ? 0.26 : 0.34)
        )
      },
      label: {
        show: true,
        position: 'top',
        distance: 6,
        color: th.textPrimary,
        fontWeight: 700,
        fontSize: 10,
        formatter: function (p) {
          if (p.value == null) return '';
          var g = weekGrowth[p.dataIndex];
          if (g == null) return compactNoRp(p.value);
          // Growth on its own line above the net value (no overlap).
          var gShown = Math.abs(g) < 0.05 ? 0 : g;
          var tag = gShown >= 0 ? 'pos' : 'neg';
          return '{' + tag + '|' + cfg.formatSignedPct(gShown) + '}\n{net|' + compactNoRp(p.value) + '}';
        },
        rich: {
          pos: { fontSize: 9.5, fontWeight: 800, color: th.accentEmerald, lineHeight: 12, fontFamily: 'Plus Jakarta Sans, sans-serif' },
          neg: { fontSize: 9.5, fontWeight: 800, color: th.accentRose, lineHeight: 12, fontFamily: 'Plus Jakarta Sans, sans-serif' },
          net: { fontSize: 10, fontWeight: 700, color: th.textPrimary, lineHeight: 12, fontFamily: 'Plus Jakarta Sans, sans-serif' }
        }
      },
      data: primaryData
    });

    chart.setOption({
      animationDuration: 240,
      animationEasing: 'cubicOut',
      grid: { left: 10, right: 10, top: series.length > 1 ? 34 : 30, bottom: 26, containLabel: true },
      legend: series.length > 1
        ? {
          top: 0,
          right: 4,
          itemWidth: 14,
          itemHeight: 8,
          textStyle: { color: th.textSecondary, fontSize: 11, fontFamily: 'Plus Jakarta Sans, sans-serif' },
          data: series.map(function (s) { return s.name; })
        }
        : { show: false },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'shadow' },
        formatter: function (params) {
          var idx = params && params.length ? params[0].dataIndex : 0;
          var pb2 = weeklySales.buckets[idx];
          if (!pb2) return '';
          var cb2 = cmpByIndex[pb2.index];
          var pNet = pb2.net;
          var cNet = cb2 && cb2.net != null ? cb2.net : null;
          var dPct = diffPct(pNet, cNet);

          var pRange = pb2.rangeLabel + (pb2.dayCount > 1 ? ' (' + pb2.dayCount + ' hari)' : ' (1 hari)');
          var pNote = pb2.isRunning
            ? ' - berjalan, ' + pb2.elapsedDayCount + ' dari ' + pb2.dayCount + ' hari'
            : '';
          var lines = [
            '<strong>' + cfg.escapeHtml(pb2.label) + '</strong>',
            '<span style="opacity:.75">' + cfg.escapeHtml(primaryLabel) + '</span>',
            '&nbsp;' + cfg.escapeHtml(pRange) + cfg.escapeHtml(pNote),
            '&nbsp;Total Net: ' + (pNet == null ? 'belum ada data' : '<b>' + cfg.formatIDR(pNet) + '</b>')
          ];
          var pGrowth = weekGrowth[idx];
          if (pGrowth != null) {
            lines.push('&nbsp;Pertumbuhan vs ' + cfg.escapeHtml(weeklySales.buckets[idx - 1].label) +
              ': <b>' + cfg.formatSignedPct(pGrowth) + '</b> (' +
              cfg.formatIDR(pNet - weeklySales.buckets[idx - 1].net) + ')');
          } else if (idx > 0 && (pNet == null || !pb2.hasElapsed)) {
            lines.push('&nbsp;Pertumbuhan vs minggu sebelumnya: tidak dapat dihitung');
          }
          if (cmpWeek && cmpWeek.hasData) {
            lines.push('<span style="opacity:.75">' + cfg.escapeHtml(cmpWeek.fullLabel) + ' (pembanding)</span>');
            if (cb2) {
              var cRange = cb2.rangeLabel + (cb2.dayCount > 1 ? ' (' + cb2.dayCount + ' hari)' : ' (1 hari)');
              var cNote = cb2.isRunning ? ' - berjalan, ' + cb2.elapsedDayCount + ' dari ' + cb2.dayCount + ' hari' : '';
              lines.push('&nbsp;' + cfg.escapeHtml(cRange) + cfg.escapeHtml(cNote));
              lines.push('&nbsp;Total Net: ' + (cNet == null ? 'belum ada data' : '<b>' + cfg.formatIDR(cNet) + '</b>'));
            } else {
              lines.push('&nbsp;Tidak ada minggu dengan indeks ini');
            }
            lines.push('Selisih: ' + (dPct == null
              ? 'tidak dapat dihitung'
              : '<b>' + cfg.formatSignedPct(dPct) + '</b> (' + cfg.formatIDR((pNet || 0) - (cNet || 0)) + ')'));
          }
          return lines.join('<br/>');
        }
      },
      xAxis: {
        type: 'category',
        splitLine: { show: false },
        data: xLabels,
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: { interval: 0, color: th.textPrimary, fontWeight: 600, fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        show: false,
        splitLine: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { show: false }
      },
      series: series
    }, true);
  }

  function renderWeekdayAspRadar(weekdayAsp) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s1-radar');
    var emptyEl = document.getElementById('empty-s1-radar');
    var avgEl = document.getElementById('s1-radar-avg');
    var peakEl = document.getElementById('s1-radar-peak');
    var lowEl = document.getElementById('s1-radar-low');
    if (!dom || !emptyEl) return;

    if (!weekdayAsp || !weekdayAsp.hasData) {
      SPVDash.Exporter.disposeChart('chart-s1-radar');
      dom.hidden = true;
      emptyEl.hidden = false;
      if (avgEl) avgEl.hidden = true;
      if (peakEl) peakEl.hidden = true;
      if (lowEl) lowEl.hidden = true;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var overallAvgAsp = weekdayAsp.overallAvgAsp || 0;
    if (avgEl) {
      avgEl.hidden = false;
      avgEl.textContent = 'Rata-rata: ' + cfg.formatCompactIDR(overallAvgAsp);
      avgEl.title = 'Rata-rata ASP DEVICE keseluruhan periode: ' + cfg.formatIDR(overallAvgAsp);
    }
    if (peakEl && weekdayAsp.peakDay) {
      peakEl.hidden = false;
      peakEl.textContent = 'Tertinggi: ' + weekdayAsp.peakDay.label + ' (' + cfg.formatCompactIDR(weekdayAsp.peakDay.asp) + ')';
    }
    if (lowEl && weekdayAsp.lowDay) {
      lowEl.hidden = false;
      lowEl.textContent = 'Terendah: ' + weekdayAsp.lowDay.label + ' (' + cfg.formatCompactIDR(weekdayAsp.lowDay.asp) + ')';
    }

    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-radar');
    var maxAxisVal = weekdayAsp.maxAsp > 0 ? Math.ceil(weekdayAsp.maxAsp * 1.15) : 1;
    var avgRounded = Math.round(overallAvgAsp);
    var avgSeriesName = 'Rata-rata ASP (' + cfg.formatCompactIDR(overallAvgAsp) + ')';

    chart.setOption({
      animationDuration: 260,
      animationEasing: 'cubicOut',
      legend: {
        bottom: 0,
        left: 'center',
        itemGap: 14,
        itemWidth: 16,
        itemHeight: 8,
        textStyle: { color: th.textSecondary, fontSize: 10.5, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        data: ['ASP per Hari', avgSeriesName]
      },
      tooltip: {
        trigger: 'item',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif', fontSize: 12 },
        formatter: function () {
          var lines = [
            '<strong>Weekday ASP (DEVICE)</strong>',
            'Rata-rata Keseluruhan: <b>' + cfg.formatIDR(overallAvgAsp) + '</b> (' + cfg.formatNum(weekdayAsp.totalDeviceQty || 0) + ' unit)'
          ];
          for (var i = 0; i < weekdayAsp.days.length; i++) {
            var d = weekdayAsp.days[i];
            var diffPct = overallAvgAsp > 0 && d.qty > 0 ? ((d.asp - overallAvgAsp) / overallAvgAsp) * 100 : null;
            var diffTag = diffPct != null ? ' [' + cfg.formatSignedPct(diffPct) + ' vs avg]' : '';
            lines.push(
              cfg.escapeHtml(d.fullLabel) + ': <b>' + cfg.formatIDR(d.asp) + '</b>' + cfg.escapeHtml(diffTag) + ' (' +
              cfg.formatNum(d.qty) + ' unit | ' + cfg.formatCompactIDR(d.net) + ')'
            );
          }
          return lines.join('<br/>');
        }
      },
      radar: {
        center: ['50%', '47%'],
        radius: '62%',
        splitNumber: 4,
        indicator: weekdayAsp.days.map(function (d) {
          return { name: d.label, max: maxAxisVal };
        }),
        axisName: {
          color: th.textPrimary,
          fontWeight: 700,
          fontSize: 11,
          fontFamily: 'Plus Jakarta Sans, sans-serif'
        },
        splitLine: { show: false },
        splitArea: { show: true, areaStyle: { color: th.radarSplitArea } },
        axisLine: { lineStyle: { color: th.axisLine } }
      },
      series: [{
        name: 'Weekday ASP',
        type: 'radar',
        data: [
          {
            value: weekdayAsp.days.map(function (d) { return Math.round(d.asp); }),
            name: 'ASP per Hari',
            symbol: 'circle',
            symbolSize: 6,
            lineStyle: { width: 2.2, color: th.accentBlue },
            itemStyle: {
              color: th.accentBlue,
              borderColor: th.isDark ? '#0C1A32' : '#FFFFFF',
              borderWidth: 1.5
            },
            areaStyle: { color: th.accentBlueSoft }
          },
          {
            value: weekdayAsp.days.map(function () { return avgRounded; }),
            name: avgSeriesName,
            symbol: 'none',
            lineStyle: { width: 2, type: 'dashed', color: th.accentAmber },
            itemStyle: { color: th.accentAmber },
            areaStyle: { color: 'transparent' }
          }
        ]
      }]
    }, true);
  }

  // Revision Item 2: Attach Rate + Expandable VAS Brand Breakdown (Insurance & Provider)
  function renderChart4AttachRate(arData) {
    var cfg = SPVDash.Config;
    var wrap = document.getElementById('ar-table-container');
    var emptyEl = document.getElementById('empty-s1-ar');
    var basisEl = document.getElementById('ar-device-basis');

    basisEl.textContent = 'Basis DEVICE: ' + cfg.formatNum(arData.deviceQty) + ' unit (GIFT dikecualikan)';

    if (arData.deviceQty <= 0 && arData.acc.qty === 0 && arData.vas.qty === 0) {
      wrap.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    wrap.hidden = false;
    emptyEl.hidden = true;

    var maxAr = Math.max(arData.acc.ar, arData.vas.ar, 1);
    function barCell(ar, variantClass) {
      var widthPct = Math.min(100, Math.max(0, (ar / maxAr) * 100));
      return '<td class="ar-bar-cell"><div class="ar-bar-track"><div class="ar-bar-fill' +
        (variantClass ? ' ' + variantClass : '') + '" style="width:' + widthPct.toFixed(1) + '%"></div></div></td>';
    }

    var rowsHtml = [];
    rowsHtml.push(
      '<tr class="ar-row-group">' +
      '<td>ACC Total</td>' +
      '<td class="num tabular-nums">' + cfg.formatNum(arData.acc.qty) + '</td>' +
      '<td class="num tabular-nums">' + cfg.formatPct(arData.acc.ar) + '</td>' +
      barCell(arData.acc.ar, '') +
      '<td class="num tabular-nums">' + cfg.formatIDR(arData.acc.net) + '</td>' +
      '</tr>'
    );
    arData.acc.rows.forEach(function (sub) {
      rowsHtml.push(
        '<tr class="ar-row-sub">' +
        '<td>' + cfg.escapeHtml(sub.name) + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatNum(sub.qty) + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatPct(sub.ar) + '</td>' +
        barCell(sub.ar, '') +
        '<td class="num tabular-nums">' + cfg.formatIDR(sub.net) + '</td>' +
        '</tr>'
      );
    });

    rowsHtml.push(
      '<tr class="ar-block-divider" aria-hidden="true">' +
      '<td colspan="5"><div class="ar-divider-line"></div></td>' +
      '</tr>'
    );

    rowsHtml.push(
      '<tr class="ar-row-group">' +
      '<td>VAS Total</td>' +
      '<td class="num tabular-nums">' + cfg.formatNum(arData.vas.qty) + '</td>' +
      '<td class="num tabular-nums">' + cfg.formatPct(arData.vas.ar) + '</td>' +
      barCell(arData.vas.ar, 'ar-bar-fill--vas') +
      '<td class="num tabular-nums">' + cfg.formatIDR(arData.vas.net) + '</td>' +
      '</tr>'
    );

    arData.vas.rows.forEach(function (sub) {
      var hasBrands = sub.brands && sub.brands.length > 0;
      var isExpanded = Boolean(state.expandedVas[sub.key]);
      var nameCellHtml = hasBrands
        ? '<button type="button" class="ar-expand-btn' + (isExpanded ? ' is-expanded' : '') +
          '" data-vas-toggle="' + cfg.escapeHtml(sub.key) + '" aria-expanded="' + (isExpanded ? 'true' : 'false') + '">' +
          '<svg class="ar-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>' +
          '<span>' + cfg.escapeHtml(sub.name) + '</span>' +
          '<span class="ar-brand-count">' + sub.brands.length + ' brand</span>' +
          '</button>'
        : cfg.escapeHtml(sub.name);

      rowsHtml.push(
        '<tr class="ar-row-sub' + (hasBrands ? ' ar-row-expandable' : '') + '">' +
        '<td>' + nameCellHtml + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatNum(sub.qty) + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatPct(sub.ar) + '</td>' +
        barCell(sub.ar, 'ar-bar-fill--vas') +
        '<td class="num tabular-nums">' + cfg.formatIDR(sub.net) + '</td>' +
        '</tr>'
      );

      if (hasBrands && isExpanded) {
        sub.brands.forEach(function (br) {
          rowsHtml.push(
            '<tr class="ar-row-brand" data-vas-parent="' + cfg.escapeHtml(sub.key) + '">' +
            '<td><span class="ar-brand-branch" aria-hidden="true"></span>' + cfg.escapeHtml(br.brand) + '</td>' +
            '<td class="num tabular-nums">' + cfg.formatNum(br.qty) + '</td>' +
            '<td class="num tabular-nums">' + cfg.formatPct(br.ar) + '</td>' +
            barCell(br.ar, 'ar-bar-fill--vas-brand') +
            '<td class="num tabular-nums">' + cfg.formatIDR(br.net) + '</td>' +
            '</tr>'
          );
        });
      }
    });

    document.getElementById('ar-tbody').innerHTML = rowsHtml.join('');
  }

  function hexToRgb(hex) {
    var clean = String(hex || '').replace('#', '').trim();
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { r: 56, g: 189, b: 248 };
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }

  function interpolateNeonColor(ratio, stops) {
    var palette = Array.isArray(stops) && stops.length ? stops : ['#FF2A6D', '#FF7B00', '#FFE600', '#39FF14', '#00F5C4'];
    var t = Math.max(0, Math.min(1, Number(ratio) || 0));
    if (palette.length === 1) {
      var single = hexToRgb(palette[0]);
      return { r: single.r, g: single.g, b: single.b, hex: palette[0] };
    }
    var scaled = t * (palette.length - 1);
    var idx = Math.min(palette.length - 2, Math.floor(scaled));
    var frac = scaled - idx;
    var c1 = hexToRgb(palette[idx]);
    var c2 = hexToRgb(palette[idx + 1]);
    var r = Math.round(c1.r + (c2.r - c1.r) * frac);
    var g = Math.round(c1.g + (c2.g - c1.g) * frac);
    var b = Math.round(c1.b + (c2.b - c1.b) * frac);
    var hex = '#' + [r, g, b].map(function (v) { return v.toString(16).padStart(2, '0'); }).join('');
    return { r: r, g: g, b: b, hex: hex };
  }

  function relativeLuminance(rgb) {
    function lin(c) {
      var s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
  }

  function measureHeatmapYLabelWidth(labels) {
    var list = Array.isArray(labels) ? labels : [];
    if (!heatmapMeasureCtx && typeof document !== 'undefined' && document.createElement) {
      try {
        var cvs = document.createElement('canvas');
        if (cvs && typeof cvs.getContext === 'function') {
          heatmapMeasureCtx = cvs.getContext('2d');
        }
      } catch (e) {}
    }
    var maxW = 0;
    if (heatmapMeasureCtx && typeof heatmapMeasureCtx.measureText === 'function') {
      heatmapMeasureCtx.font = '700 10.5px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      for (var i = 0; i < list.length; i++) {
        var w = heatmapMeasureCtx.measureText(String(list[i] || '')).width;
        if (w > maxW) maxW = w;
      }
    } else {
      for (var j = 0; j < list.length; j++) {
        var est = String(list[j] || '').length * 7.2;
        if (est > maxW) maxW = est;
      }
    }
    return Math.ceil(maxW * 1.06) + 18;
  }

  function formatHeatmapMomBadge(momPct) {
    if (!Number.isFinite(momPct) || Math.abs(momPct) < 0.05) return '';
    var abs = Math.abs(momPct);
    var numStr = abs < 0.5 ? abs.toFixed(1).replace('.', ',') : String(Math.round(abs));
    if (numStr === '0' || numStr === '0,0') return '';
    return (momPct > 0 ? '▲' : '▼') + numStr + '%';
  }

  // Static Brand Sales Heatmap (all stores alphabetical x 12 months Jan-Dec + separated Total & Average both ways + MoM badges)
  function renderBrandHeatmapChart(heatmap) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s1-heatmap');
    var emptyEl = document.getElementById('empty-s1-heatmap');
    var legendEl = document.getElementById('s1-hm-legend');
    var maxLblEl = document.getElementById('s1-hm-max-label');
    var sumBadge = document.getElementById('s1-hm-total-badge');

    if (sumBadge) {
      sumBadge.textContent = heatmap.brand + ' (Filter): ' + cfg.formatIDR(heatmap.totalNet);
    }

    if (!heatmap.stores.length || !heatmap.months.length || heatmap.maxVal <= 0) {
      SPVDash.Exporter.disposeChart('chart-s1-heatmap');
      dom.hidden = true;
      if (legendEl) legendEl.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    if (legendEl) legendEl.hidden = false;
    if (maxLblEl) maxLblEl.textContent = cfg.formatCompactIDR(heatmap.maxVal) + ' (Tinggi)';
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-heatmap');

    // Reverse stores so alphabetical order reads top-to-bottom on ECharts Y axis
    var revStores = heatmap.stores.slice().reverse();
    var storeCount = revStores.length;
    var monthCount = heatmap.months.length;
    var storeLabels = revStores.map(function (s) { return shortStoreName(s.name); });
    var monthLabels = heatmap.months.map(function (m) { return m.label; });

    var domW = dom.clientWidth || 960;
    var domH = dom.clientHeight || 545;
    lastHeatmapBox.w = domW;
    lastHeatmapBox.h = domH;

    var measuredLeft = measureHeatmapYLabelWidth(storeLabels.concat(['Total', 'Rata-rata']));
    var leftPad = domW >= 720
      ? Math.max(110, Math.min(240, Math.min(measuredLeft, Math.round(domW * 0.28))))
      : Math.max(84, Math.min(measuredLeft, Math.round(domW * 0.34)));
    var rightPad = 12;
    var topPad = 10;
    var bottomPad = 28;
    var usableW = Math.max(200, domW - leftPad - rightPad);
    var usableH = Math.max(200, domH - topPad - bottomPad);
    var gapX = Math.max(14, Math.min(26, Math.round(usableW * 0.026)));
    var gapY = Math.max(14, Math.min(22, Math.round(usableH * 0.042)));
    var cellW = (usableW - gapX) / Math.max(1, monthCount + 2);
    var cellH = (usableH - gapY) / Math.max(1, storeCount + 2);

    function pctX(px) { return ((px / domW) * 100).toFixed(4) + '%'; }
    function pctY(px) { return ((px / domH) * 100).toFixed(4) + '%'; }

    var mainW = cellW * monthCount;
    var sumW = cellW * 2;
    var mainH = cellH * storeCount;
    var sumH = cellH * 2;
    var rightLeft = leftPad + mainW + gapX;
    var bottomTop = topPad + mainH + gapY;

    var showMomBadges = cellW >= 38 && cellH >= 28;
    var cellFontSize = Math.max(8.5, Math.min(13, Math.round(Math.min(cellH * (showMomBadges ? 0.30 : 0.38), cellW * 0.18))));
    var momFontSize = Math.max(7.5, Math.min(9.5, Number((Math.min(cellH * 0.21, cellW * 0.135)).toFixed(1))));
    var mainLabelOffset = showMomBadges ? [0, Math.round(cellH * 0.13)] : [0, 0];
    var maxStoreChars = Math.max(10, Math.floor((leftPad - 18) / 6.3));

    // Scale domain is strictly bounded to regular cells so Totals/Averages never distort the heatmap colors
    var maxV = heatmap.maxVal > 0 ? heatmap.maxVal : 1;
    var neonStops = th.heatmapNeonScale || ['#FF2A6D', '#FF7B00', '#FFE600', '#39FF14', '#00F5C4'];
    var dimLabelColor = th.isDark ? 'rgba(203, 213, 225, 0.34)' : 'rgba(51, 65, 85, 0.34)';
    var dimZeroLabelColor = th.isDark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(100, 116, 139, 0.28)';

    var cellLookup = Object.create(null);
    for (var cli = 0; cli < heatmap.cells.length; cli++) {
      var cl = heatmap.cells[cli];
      cellLookup[cl.yIdx + '|' + cl.xIdx] = cl;
    }
    var monthSums = heatmap.monthSummaries || [];
    var momBadgePoints = [];

    function computeHeatmapMom(currVal, prevVal, prevLabel) {
      if (!Number.isFinite(currVal) || !Number.isFinite(prevVal) || prevVal <= 0) return null;
      var rawMom = ((currVal - prevVal) / prevVal) * 100;
      var text = formatHeatmapMomBadge(rawMom);
      if (!text) return null;
      return {
        pct: rawMom,
        text: text,
        prevLabel: prevLabel || ''
      };
    }

    function makeMomBadgePoint(x, y, momPct, momText, isActive, usePillBg) {
      var isPos = momPct > 0;
      var badgeBg = 'transparent';
      var badgePad = 0;
      var badgeRadius = 0;
      var badgeColor;
      if (isActive) {
        if (usePillBg) {
          badgeBg = th.isDark ? 'rgba(6, 14, 28, 0.84)' : 'rgba(15, 23, 42, 0.84)';
          badgePad = [1, 3];
          badgeRadius = 3;
          badgeColor = isPos ? '#4ADE80' : '#FF6B81';
        } else {
          badgeColor = isPos
            ? (th.isDark ? '#4ADE80' : '#16A34A')
            : (th.isDark ? '#FB7185' : '#DC2626');
        }
      } else {
        badgeColor = isPos
          ? (th.isDark ? 'rgba(74, 222, 128, 0.44)' : 'rgba(21, 128, 61, 0.46)')
          : (th.isDark ? 'rgba(251, 113, 133, 0.44)' : 'rgba(220, 38, 38, 0.44)');
      }
      return {
        value: [x, y, momPct],
        momText: momText,
        itemStyle: {
          color: 'transparent',
          borderWidth: 0,
          shadowBlur: 0
        },
        label: {
          color: badgeColor,
          backgroundColor: badgeBg,
          borderRadius: badgeRadius,
          padding: badgePad,
          fontWeight: isActive ? 800 : 600
        }
      };
    }

    function makeMomOverlaySeries(name, axisIdx, dataPoints) {
      return {
        name: name,
        type: 'heatmap',
        xAxisIndex: axisIdx,
        yAxisIndex: axisIdx,
        silent: true,
        z: 5,
        tooltip: { show: false },
        data: dataPoints,
        itemStyle: {
          color: 'transparent',
          borderWidth: 0,
          shadowBlur: 0
        },
        label: {
          show: showMomBadges,
          position: 'insideTopRight',
          distance: 2,
          fontSize: momFontSize,
          fontFamily: 'Plus Jakarta Sans, sans-serif',
          formatter: function (p) {
            return (p.data && p.data.momText) ? p.data.momText : '';
          }
        },
        emphasis: { disabled: true }
      };
    }

    function formatMomTooltipLine(momPct, prevMonthLabel) {
      var momArrow = momPct > 0 ? '▲' : '▼';
      var momColor = momPct > 0 ? th.accentEmerald : th.accentRose;
      var prevLbl = prevMonthLabel ? 'vs ' + prevMonthLabel : 'MoM';
      return 'MoM (' + cfg.escapeHtml(prevLbl) + '): <b style="color:' + momColor + ';">' +
        momArrow + ' ' + cfg.escapeHtml(cfg.formatSignedPct(momPct)) + '</b>';
    }

    var mainDataPoints = heatmap.cells.map(function (c) {
      var yRev = storeCount - 1 - c.yIdx;
      var ratio = c.value > 0 ? Math.max(0, Math.min(1, c.value / maxV)) : 0;
      var neon = c.value > 0 ? interpolateNeonColor(ratio, neonStops) : null;
      var cellStyle;
      var lblColor;
      var lblWeight = c.isActive ? 800 : 500;
      var lblShadowBlur = 0;
      var lblShadowColor = 'transparent';

      if (c.isActive) {
        if (c.value > 0 && neon) {
          var lum = relativeLuminance(neon);
          var isLightNeon = lum > 0.34;
          lblColor = isLightNeon ? '#06101F' : '#FFFFFF';
          if (!isLightNeon) {
            lblShadowBlur = 4;
            lblShadowColor = 'rgba(4, 10, 22, 0.72)';
          }
          cellStyle = {
            color: neon.hex,
            borderColor: 'rgba(' + neon.r + ', ' + neon.g + ', ' + neon.b + ', 0.95)',
            borderWidth: 1.8,
            shadowBlur: th.isDark ? 14 : 9,
            shadowColor: 'rgba(' + neon.r + ', ' + neon.g + ', ' + neon.b + ', ' + (th.isDark ? '0.68' : '0.42') + ')'
          };
        } else {
          lblColor = th.textSecondary;
          cellStyle = {
            color: th.heatmapZeroActiveBg,
            borderColor: th.heatmapZeroActiveBorder,
            borderWidth: 1.4,
            shadowBlur: 0
          };
        }
      } else {
        if (c.value > 0 && neon) {
          lblColor = dimLabelColor;
          cellStyle = {
            color: 'rgba(' + neon.r + ', ' + neon.g + ', ' + neon.b + ', ' + (th.isDark ? '0.15' : '0.13') + ')',
            borderColor: th.heatmapDimBorder,
            borderWidth: 1,
            shadowBlur: 0
          };
        } else {
          lblColor = dimZeroLabelColor;
          cellStyle = {
            color: th.heatmapZeroDimBg,
            borderColor: th.heatmapDimBorder,
            borderWidth: 1,
            shadowBlur: 0
          };
        }
      }

      var isJan = (c.month === 1) || (c.xIdx === 0) || (heatmap.months[c.xIdx] && heatmap.months[c.xIdx].month === 1);
      var mSumForCell = monthSums[c.xIdx];
      var monthHasData = mSumForCell ? mSumForCell.hasData !== false : true;
      var prevCell = !isJan ? cellLookup[c.yIdx + '|' + (c.xIdx - 1)] : null;
      var prevVal = prevCell ? prevCell.value : 0;
      var prevLbl = heatmap.months[c.xIdx - 1] ? heatmap.months[c.xIdx - 1].label : '';
      var dataMom = (!isJan && monthHasData) ? computeHeatmapMom(c.value, prevVal, prevLbl) : null;
      var momPct = dataMom ? dataMom.pct : null;
      var momText = dataMom ? dataMom.text : '';
      var prevMonthLabel = dataMom ? dataMom.prevLabel : '';

      if (showMomBadges && momText) {
        momBadgePoints.push(makeMomBadgePoint(c.xIdx, yRev, momPct, momText, c.isActive, c.value > 0));
      }

      return {
        cellType: 'data',
        value: [c.xIdx, yRev, c.value],
        qty: c.qty,
        storeName: c.storeName,
        isActive: c.isActive,
        monthLabel: heatmap.months[c.xIdx] ? heatmap.months[c.xIdx].fullLabel : '',
        momPct: momPct,
        momText: momText,
        prevMonthLabel: prevMonthLabel,
        itemStyle: cellStyle,
        label: {
          color: lblColor,
          fontWeight: lblWeight,
          textShadowBlur: lblShadowBlur,
          textShadowColor: lblShadowColor,
          offset: mainLabelOffset
        }
      };
    });

    var grand = heatmap.grandSummary || {
      totalNet: 0,
      totalQty: 0,
      yearDataMonthCount: 12,
      storeCount: storeCount,
      avgPerMonth: 0,
      avgPerStore: 0,
      avgPerCell: 0
    };

    function makeSummaryCell(x, y, val, opts) {
      var isTotalKind = opts.kind === 'total';
      var isGrandKind = opts.kind === 'grand';
      var activeFlag = opts.isActive !== false;
      var bg = isGrandKind ? th.heatmapGrandBg : (isTotalKind ? th.heatmapTotalBg : th.heatmapAvgBg);
      var bdr = isGrandKind ? th.heatmapGrandBorder : (isTotalKind ? th.heatmapTotalBorder : th.heatmapAvgBorder);
      var txt = isTotalKind || isGrandKind ? th.heatmapTotalText : th.heatmapAvgText;
      var cellLabel = {
        color: activeFlag ? txt : dimLabelColor,
        fontWeight: isTotalKind || isGrandKind ? 800 : 700,
        textShadowBlur: 0
      };
      if (opts.labelOffset) {
        cellLabel.offset = opts.labelOffset;
      }
      return {
        cellType: opts.cellType,
        value: [x, y, val],
        qty: opts.qty || 0,
        storeName: opts.storeName || '',
        monthLabel: opts.monthLabel || '',
        basisText: opts.basisText || '',
        hasData: opts.hasData !== false,
        isActive: activeFlag,
        momPct: opts.momPct != null ? opts.momPct : null,
        momText: opts.momText || '',
        prevMonthLabel: opts.prevMonthLabel || '',
        itemStyle: {
          color: bg,
          borderColor: bdr,
          borderWidth: isGrandKind ? 2 : 1.4,
          opacity: activeFlag ? 1 : 0.48,
          shadowBlur: 0
        },
        label: cellLabel
      };
    }

    // Extra columns on the right (grid 1): Total (x=0) & Average (x=1) per store across active months in the year
    var rightSummaryPoints = [];
    var storeSums = heatmap.storeSummaries || [];
    for (var ssi = 0; ssi < storeSums.length; ssi++) {
      var sSum = storeSums[ssi];
      var yRow = storeCount - 1 - ssi;
      rightSummaryPoints.push(makeSummaryCell(0, yRow, sSum.totalNet, {
        cellType: 'rowTotal',
        kind: 'total',
        qty: sSum.totalQty,
        storeName: sSum.storeName,
        basisText: 'Total ' + grand.yearDataMonthCount + ' bulan aktif tahun ' + heatmap.year,
        isActive: sSum.isActive
      }));
      rightSummaryPoints.push(makeSummaryCell(1, yRow, sSum.avgNet, {
        cellType: 'rowAvg',
        kind: 'avg',
        storeName: sSum.storeName,
        basisText: 'Rata-rata / bulan (' + grand.yearDataMonthCount + ' bulan data)',
        isActive: sSum.isActive
      }));
    }

    // Extra rows at the bottom (grid 2): Total (y=1) & Average (y=0) per month across stores
    var bottomSummaryPoints = [];
    var totalMomBadgePoints = [];
    for (var msi = 0; msi < monthSums.length; msi++) {
      var mSum = monthSums[msi];
      var isJanCol = (mSum.month === 1) || (msi === 0);
      var colHasData = mSum.hasData !== false;
      var prevMonthSum = (!isJanCol && msi > 0) ? monthSums[msi - 1] : null;
      var prevTotalVal = prevMonthSum ? prevMonthSum.totalNet : 0;
      var totalMom = (!isJanCol && colHasData)
        ? computeHeatmapMom(mSum.totalNet, prevTotalVal, prevMonthSum ? prevMonthSum.label : '')
        : null;
      var totalMomPct = totalMom ? totalMom.pct : null;
      var totalMomText = totalMom ? totalMom.text : '';
      var totalPrevMonthLabel = totalMom ? totalMom.prevLabel : '';

      if (showMomBadges && totalMomText) {
        totalMomBadgePoints.push(makeMomBadgePoint(msi, 1, totalMomPct, totalMomText, mSum.isActive, true));
      }

      bottomSummaryPoints.push(makeSummaryCell(msi, 1, mSum.totalNet, {
        cellType: 'colTotal',
        kind: 'total',
        qty: mSum.totalQty,
        monthLabel: mSum.fullLabel,
        hasData: mSum.hasData,
        basisText: 'Total ' + storeCount + ' toko (' + mSum.activeStoreCount + ' toko aktif)',
        isActive: mSum.isActive,
        labelOffset: mainLabelOffset,
        momPct: totalMomPct,
        momText: totalMomText,
        prevMonthLabel: totalPrevMonthLabel
      }));
      bottomSummaryPoints.push(makeSummaryCell(msi, 0, mSum.avgNet, {
        cellType: 'colAvg',
        kind: 'avg',
        monthLabel: mSum.fullLabel,
        hasData: mSum.hasData,
        basisText: 'Rata-rata across ' + storeCount + ' toko',
        isActive: mSum.isActive
      }));
    }

    // 2x2 Grand Summary cells in bottom-right corner (grid 3)
    var cornerSummaryPoints = [
      makeSummaryCell(0, 1, grand.totalNet, {
        cellType: 'grandTotal',
        kind: 'grand',
        qty: grand.totalQty,
        monthLabel: 'Tahun ' + heatmap.year,
        basisText: 'Total seluruh toko & bulan (' + storeCount + ' toko x ' + grand.yearDataMonthCount + ' bulan)',
        isActive: true
      }),
      makeSummaryCell(1, 1, grand.avgPerMonth, {
        cellType: 'grandAvgMonth',
        kind: 'total',
        monthLabel: 'Tahun ' + heatmap.year,
        basisText: 'Rata-rata total bulanan (' + grand.yearDataMonthCount + ' bulan data)',
        isActive: true
      }),
      makeSummaryCell(0, 0, grand.avgPerStore, {
        cellType: 'grandAvgStore',
        kind: 'avg',
        monthLabel: 'Tahun ' + heatmap.year,
        basisText: 'Rata-rata total tahunan per toko (' + storeCount + ' toko)',
        isActive: true
      }),
      makeSummaryCell(1, 0, grand.avgPerCell, {
        cellType: 'grandAvgCell',
        kind: 'avg',
        monthLabel: 'Tahun ' + heatmap.year,
        basisText: 'Rata-rata per toko per bulan (' + (storeCount * grand.yearDataMonthCount) + ' sel data)',
        isActive: true
      })
    ];

    function formatCellValueLabel(p) {
      var d = p.data || {};
      var val = Array.isArray(p.value) ? p.value[2] : 0;
      if ((d.cellType === 'colTotal' || d.cellType === 'colAvg') && d.hasData === false && val === 0) {
        return '-';
      }
      return val === 0 ? '-' : compactNoRp(val);
    }

    var summaryLabelCfg = {
      show: true,
      position: 'inside',
      fontWeight: 800,
      fontSize: cellFontSize,
      fontFamily: 'Plus Jakarta Sans, sans-serif',
      formatter: formatCellValueLabel
    };
    var summaryEmphasisCfg = {
      itemStyle: {
        borderColor: th.textPrimary,
        borderWidth: 2.2
      }
    };

    chart.setOption({
      animationDuration: 240,
      grid: [
        { left: pctX(leftPad), top: pctY(topPad), width: pctX(mainW), height: pctY(mainH), containLabel: false },
        { left: pctX(rightLeft), top: pctY(topPad), width: pctX(sumW), height: pctY(mainH), containLabel: false },
        { left: pctX(leftPad), top: pctY(bottomTop), width: pctX(mainW), height: pctY(sumH), containLabel: false },
        { left: pctX(rightLeft), top: pctY(bottomTop), width: pctX(sumW), height: pctY(sumH), containLabel: false }
      ],
      tooltip: {
        position: 'top',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        formatter: function (p) {
          var d = p.data || {};
          var val = Array.isArray(d.value) ? d.value[2] : 0;
          if (d.cellType === 'data') {
            var statusText = d.isActive ? 'Aktif dalam filter' : 'Di luar filter';
            var dataLines = [
              '<strong>' + cfg.escapeHtml(d.storeName || '') + '</strong>',
              cfg.escapeHtml(d.monthLabel || '') + ' · Brand: <b>' + cfg.escapeHtml(heatmap.brand) + '</b>',
              'Status: <b>' + statusText + '</b>',
              'DEVICE Net: <b>' + cfg.formatIDR(val) + '</b>',
              'DEVICE Qty: <b>' + cfg.formatNum(d.qty || 0) + ' unit</b>'
            ];
            if (d.momPct != null && Number.isFinite(d.momPct)) {
              dataLines.push(formatMomTooltipLine(d.momPct, d.prevMonthLabel));
            }
            return dataLines.join('<br/>');
          }
          var titleMap = {
            rowTotal: (d.storeName || '') + ' (Total)',
            rowAvg: (d.storeName || '') + ' (Rata-rata / Bulan)',
            colTotal: (d.monthLabel || '') + ' (Total Toko)',
            colAvg: (d.monthLabel || '') + ' (Rata-rata Toko)',
            grandTotal: 'Grand Total ' + heatmap.brand + ' (' + heatmap.year + ')',
            grandAvgMonth: 'Rata-rata Total per Bulan (' + heatmap.year + ')',
            grandAvgStore: 'Rata-rata Total per Toko (' + heatmap.year + ')',
            grandAvgCell: 'Rata-rata per Toko per Bulan (' + heatmap.year + ')'
          };
          var lines = [
            '<strong>' + cfg.escapeHtml(titleMap[d.cellType] || 'Ringkasan') + '</strong>',
            'Brand: <b>' + cfg.escapeHtml(heatmap.brand) + '</b>',
            'DEVICE Net: <b>' + cfg.formatIDR(val) + '</b>'
          ];
          if (d.qty > 0 && (d.cellType === 'rowTotal' || d.cellType === 'colTotal' || d.cellType === 'grandTotal')) {
            lines.push('DEVICE Qty: <b>' + cfg.formatNum(d.qty) + ' unit</b>');
          }
          if (d.cellType === 'colTotal' && d.momPct != null && Number.isFinite(d.momPct)) {
            lines.push(formatMomTooltipLine(d.momPct, d.prevMonthLabel));
          }
          if (d.basisText) {
            lines.push('<span style="opacity:0.8;font-size:11px;">' + cfg.escapeHtml(d.basisText) + '</span>');
          }
          return lines.join('<br/>');
        }
      },
      xAxis: [
        {
          gridIndex: 0,
          type: 'category',
          data: monthLabels,
          show: false,
          splitLine: { show: false },
          splitArea: { show: false }
        },
        {
          gridIndex: 1,
          type: 'category',
          data: ['Total', 'Rata-rata'],
          show: false,
          splitLine: { show: false },
          splitArea: { show: false }
        },
        {
          gridIndex: 2,
          type: 'category',
          data: monthLabels,
          splitLine: { show: false },
          splitArea: { show: false },
          axisLine: { lineStyle: { color: th.axisLine } },
          axisTick: { show: false },
          axisLabel: {
            interval: 0,
            formatter: function (val, idx) {
              var mObj = heatmap.months[idx];
              return (mObj && mObj.isActive ? '{act|' : '{dim|') + val + '}';
            },
            rich: {
              act: { color: th.heatmapActiveAxisText, fontWeight: 800, fontSize: 11, fontFamily: 'Plus Jakarta Sans, sans-serif' },
              dim: { color: th.heatmapDimAxisText, fontWeight: 500, fontSize: 10.5, fontFamily: 'Plus Jakarta Sans, sans-serif' }
            }
          }
        },
        {
          gridIndex: 3,
          type: 'category',
          data: ['Total', 'Rata-rata'],
          splitLine: { show: false },
          splitArea: { show: false },
          axisLine: { lineStyle: { color: th.axisLine } },
          axisTick: { show: false },
          axisLabel: {
            interval: 0,
            formatter: function (val, idx) {
              return (idx === 0 ? '{sum|' : '{avg|') + val + '}';
            },
            rich: {
              sum: { color: th.accentBlue, fontWeight: 800, fontSize: 11, fontFamily: 'Plus Jakarta Sans, sans-serif' },
              avg: { color: th.textSecondary, fontWeight: 800, fontSize: 10.5, fontFamily: 'Plus Jakarta Sans, sans-serif' }
            }
          }
        }
      ],
      yAxis: [
        {
          gridIndex: 0,
          type: 'category',
          data: storeLabels,
          splitLine: { show: false },
          splitArea: { show: false },
          axisLine: { lineStyle: { color: th.axisLine } },
          axisTick: { show: false },
          axisLabel: {
            interval: 0,
            margin: 8,
            formatter: function (val, idx) {
              var sObj = revStores[idx];
              var txt = val.length > maxStoreChars ? val.slice(0, maxStoreChars - 1) + '…' : val;
              return (sObj && sObj.isActive ? '{act|' : '{dim|') + txt + '}';
            },
            rich: {
              act: { color: th.textPrimary, fontWeight: 700, fontSize: 10.5, fontFamily: 'Plus Jakarta Sans, sans-serif' },
              dim: { color: th.heatmapDimAxisText, fontWeight: 500, fontSize: 10, fontFamily: 'Plus Jakarta Sans, sans-serif' }
            }
          }
        },
        {
          gridIndex: 1,
          type: 'category',
          data: storeLabels,
          show: false,
          splitLine: { show: false },
          splitArea: { show: false }
        },
        {
          gridIndex: 2,
          type: 'category',
          data: ['Rata-rata', 'Total'],
          splitLine: { show: false },
          splitArea: { show: false },
          axisLine: { lineStyle: { color: th.axisLine } },
          axisTick: { show: false },
          axisLabel: {
            interval: 0,
            margin: 8,
            formatter: function (val, idx) {
              return (idx === 1 ? '{sum|' : '{avg|') + val + '}';
            },
            rich: {
              sum: { color: th.accentBlue, fontWeight: 800, fontSize: 10.5, fontFamily: 'Plus Jakarta Sans, sans-serif' },
              avg: { color: th.textSecondary, fontWeight: 800, fontSize: 10.5, fontFamily: 'Plus Jakarta Sans, sans-serif' }
            }
          }
        },
        {
          gridIndex: 3,
          type: 'category',
          data: ['Rata-rata', 'Total'],
          show: false,
          splitLine: { show: false },
          splitArea: { show: false }
        }
      ],
      series: [
        {
          name: heatmap.brand + ' DEVICE Net',
          type: 'heatmap',
          xAxisIndex: 0,
          yAxisIndex: 0,
          data: mainDataPoints,
          itemStyle: {
            borderRadius: 6
          },
          label: {
            show: true,
            position: 'inside',
            offset: mainLabelOffset,
            fontWeight: 800,
            fontSize: cellFontSize,
            fontFamily: 'Plus Jakarta Sans, sans-serif',
            formatter: formatCellValueLabel
          },
          emphasis: summaryEmphasisCfg
        },
        makeMomOverlaySeries(heatmap.brand + ' MoM', 0, momBadgePoints),
        {
          name: heatmap.brand + ' Ringkasan Toko',
          type: 'heatmap',
          xAxisIndex: 1,
          yAxisIndex: 1,
          data: rightSummaryPoints,
          itemStyle: {
            borderRadius: 6
          },
          label: summaryLabelCfg,
          emphasis: summaryEmphasisCfg
        },
        {
          name: heatmap.brand + ' Ringkasan Bulan',
          type: 'heatmap',
          xAxisIndex: 2,
          yAxisIndex: 2,
          data: bottomSummaryPoints,
          itemStyle: {
            borderRadius: 6
          },
          label: summaryLabelCfg,
          emphasis: summaryEmphasisCfg
        },
        makeMomOverlaySeries(heatmap.brand + ' Total MoM', 2, totalMomBadgePoints),
        {
          name: heatmap.brand + ' Grand Summary',
          type: 'heatmap',
          xAxisIndex: 3,
          yAxisIndex: 3,
          data: cornerSummaryPoints,
          itemStyle: {
            borderRadius: 6
          },
          label: summaryLabelCfg,
          emphasis: summaryEmphasisCfg
        }
      ]
    }, true);
  }

  function renderChart5StoreContribution(contrib) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s1-pie');
    var emptyEl = document.getElementById('empty-s1-pie');
    var noteEl = document.getElementById('s1-pie-highlight-note');

    if (contrib.selectedStoreName) {
      noteEl.hidden = false;
      noteEl.textContent = 'Menyorot: ' + contrib.selectedStoreName;
    } else {
      noteEl.hidden = true;
    }

    if (!contrib.slices.length || contrib.totalAreaNet <= 0) {
      SPVDash.Exporter.disposeChart('chart-s1-pie');
      dom.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-pie');

    var hasSelection = Boolean(contrib.selectedStoreName);
    var centerSliceIdx = 0;
    if (hasSelection) {
      for (var si = 0; si < contrib.slices.length; si++) {
        if (contrib.slices[si].isSelected) {
          centerSliceIdx = si;
          break;
        }
      }
    }
    function donutLabelName(name) {
      return shortStoreName(name)
        .replace('AEON MALL DELTA MAS', 'DELTAMAS')
        .replace('AEON MALL DELTAMAS', 'DELTAMAS')
        .replace('AEON DELTAMAS', 'DELTAMAS')
        .replace('RESINDA PARK MALL', 'RESINDA')
        .replace('MALL LIPPO CIKARANG', 'LIPPO CKR');
    }

    var centerSlice = contrib.slices[centerSliceIdx] || contrib.slices[0];
    var centerPct = centerSlice ? Number(centerSlice.sharePct.toFixed(1)) : 0;
    var centerRingColor = th.piePalette[centerSliceIdx % th.piePalette.length] || th.accentBlue;
    var centerTitleText = cfg.formatPct(centerPct);
    var centerSubText = centerSlice
      ? (hasSelection ? '' : 'Top: ') + donutLabelName(centerSlice.storeName) + '\n' +
        cfg.formatCompactIDR(hasSelection ? centerSlice.value : contrib.totalAreaNet)
      : '';

    var seriesData = contrib.slices.map(function (s, idx) {
      var color = th.piePalette[idx % th.piePalette.length];
      return {
        name: s.storeName,
        value: Math.max(0, s.value),
        rawNet: s.value,
        sharePct: s.sharePct,
        selected: false,
        itemStyle: {
          color: color,
          opacity: hasSelection && !s.isSelected ? 0.34 : 1,
          borderColor: s.isSelected ? th.textPrimary : (th.isDark ? '#0C1A32' : '#FFFFFF'),
          borderWidth: s.isSelected ? 2.5 : 1.5,
          borderRadius: 4
        }
      };
    });

    chart.setOption({
      animationDuration: 280,
      title: {
        text: centerTitleText,
        subtext: centerSubText,
        left: '50%',
        top: '34%',
        padding: 0,
        textAlign: 'center',
        itemGap: 3,
        textStyle: {
          fontSize: 18,
          fontWeight: 800,
          color: th.textPrimary,
          fontFamily: 'Plus Jakarta Sans, sans-serif'
        },
        subtextStyle: {
          fontSize: 8.5,
          fontWeight: 600,
          lineHeight: 11.5,
          color: th.textSecondary,
          fontFamily: 'Plus Jakarta Sans, sans-serif'
        }
      },
      tooltip: {
        trigger: 'item',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        formatter: function (p) {
          if (p.seriesType === 'gauge') return '';
          return '<strong>' + cfg.escapeHtml(p.name) + '</strong><br/>' +
            'Kontribusi: <b>' + cfg.formatPct(p.data.sharePct) + '</b><br/>' +
            'Total Net: <b>' + cfg.formatIDR(p.data.rawNet) + '</b>';
        }
      },
      legend: {
        type: 'plain',
        orient: 'horizontal',
        bottom: 0,
        left: 'center',
        itemGap: 8,
        itemWidth: 10,
        itemHeight: 8,
        data: contrib.slices.map(function (s) { return s.storeName; }),
        formatter: shortStoreName,
        textStyle: { fontSize: 10, color: th.textSecondary, fontFamily: 'Plus Jakarta Sans, sans-serif' }
      },
      series: [
        {
          name: 'Kontribusi Toko',
          type: 'pie',
          radius: ['40%', '50%'],
          center: ['50%', '41%'],
          startAngle: 90,
          padAngle: 1,
          minAngle: 0,
          minShowLabelAngle: 0,
          avoidLabelOverlap: true,
          selectedMode: false,
          selectedOffset: 0,
          itemStyle: {
            borderRadius: 4
          },
          labelLayout: {
            hideOverlap: false,
            moveOverlap: 'shiftY'
          },
          labelLine: {
            show: true,
            length: 5,
            length2: 5,
            smooth: 0.2
          },
          label: {
            show: true,
            bleedMargin: 2,
            distanceToLabelLine: 2,
            formatter: function (p) {
              return '{st|' + donutLabelName(p.name) + '} {pc|' + cfg.formatPct(p.data.sharePct) + '}';
            },
            rich: {
              st: { fontSize: 8.5, fontWeight: 600, color: th.textSecondary, fontFamily: 'Plus Jakarta Sans, sans-serif' },
              pc: { fontSize: 9, fontWeight: 800, color: th.textPrimary, fontFamily: 'Plus Jakarta Sans, sans-serif' }
            }
          },
          data: seriesData
        },
        {
          name: 'Cincin Fokus',
          type: 'gauge',
          center: ['50%', '41%'],
          radius: '34%',
          startAngle: 90,
          endAngle: -270,
          min: 0,
          max: 100,
          silent: true,
          pointer: { show: false },
          progress: {
            show: true,
            overlap: false,
            roundCap: true,
            clip: false,
            itemStyle: {
              color: centerRingColor
            }
          },
          axisLine: {
            roundCap: true,
            lineStyle: {
              width: 7,
              color: [[1, th.isDark ? 'rgba(173, 212, 255, 0.12)' : 'rgba(30, 64, 175, 0.10)']]
            }
          },
          splitLine: { show: false },
          axisTick: { show: false },
          axisLabel: { show: false },
          title: { show: false },
          detail: { show: false },
          data: [{ value: Math.max(0, Math.min(100, centerPct)) }]
        }
      ]
    }, true);
  }

  function renderAchievementChart(achievement) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s1-ach');
    var emptyEl = document.getElementById('empty-s1-ach');

    if (!achievement.hasTargetForPeriod || !achievement.rows.length) {
      SPVDash.Exporter.disposeChart('chart-s1-ach');
      dom.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-ach');
    var ordered = achievement.rows.slice().reverse();

    chart.setOption({
      animationDuration: 280,
      grid: { left: 10, right: 126, top: 14, bottom: 16, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'shadow' },
        formatter: function (params) {
          var row = ordered[params[0].dataIndex];
          if (row.achPct == null) {
            return '<strong>' + cfg.escapeHtml(row.storeName) + '</strong><br/>' +
              'Actual: <b>' + cfg.formatIDR(row.actual) + '</b><br/>Target: <b>No target</b>';
          }
          return '<strong>' + cfg.escapeHtml(row.storeName) + '</strong><br/>' +
            'Achievement: <b>' + cfg.formatPct(row.achPct) + '</b><br/>' +
            'Actual: <b>' + cfg.formatIDR(row.actual) + '</b><br/>' +
            'Target: <b>' + cfg.formatIDR(row.target) + '</b>';
        }
      },
      xAxis: {
        type: 'value',
        show: false,
        splitLine: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { show: false }
      },
      yAxis: {
        type: 'category',
        splitLine: { show: false },
        data: ordered.map(function (r) { return r.storeName; }),
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: {
          color: th.textPrimary,
          fontWeight: 600,
          fontSize: 10.5,
          width: 175,
          overflow: 'truncate'
        }
      },
      series: [{
        name: 'Achievement %',
        type: 'bar',
        barMaxWidth: 22,
        data: ordered.map(function (r) {
          var isNoTarget = r.achPct == null;
          var barVal = isNoTarget ? 0 : Number(r.achPct.toFixed(1));
          var color = isNoTarget ? th.mutedLine
            : r.achPct >= 100 ? th.accentEmerald
              : r.achPct >= 70 ? th.accentBlue : th.accentRose;
          return {
            value: barVal,
            rowMeta: r,
            itemStyle: { color: color, borderRadius: [0, 10, 10, 0] }
          };
        }),
        label: {
          show: true,
          position: 'right',
          color: th.textPrimary,
          fontWeight: 700,
          fontSize: 10.5,
          formatter: function (p) {
            var rm = p.data.rowMeta;
            if (rm.achPct == null) {
              return cfg.formatCompactIDR(rm.actual) + ' (No target)';
            }
            return cfg.formatPct(rm.achPct) + ' (' + cfg.formatCompactIDR(rm.actual) + ')';
          }
        }
      }]
    }, true);
  }

  function renderBrandAchievementChart(brandAchievement) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s1-brand-ach');
    var emptyEl = document.getElementById('empty-s1-brand-ach');

    if (!brandAchievement || !brandAchievement.hasTargetForPeriod || !brandAchievement.rows.length) {
      SPVDash.Exporter.disposeChart('chart-s1-brand-ach');
      dom.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-brand-ach');
    var rows = brandAchievement.rows;

    var achValues = rows.map(function (r) { return r.achPct == null ? 0 : r.achPct; });
    var maxAch = Math.max.apply(null, achValues.concat([0]));
    var minAch = Math.min.apply(null, achValues.concat([0]));

    chart.setOption({
      animationDuration: 260,
      animationEasing: 'cubicOut',
      grid: { left: 8, right: 8, top: 34, bottom: 16, containLabel: true },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'shadow' },
        formatter: function (params) {
          var row = rows[params[0].dataIndex];
          if (row.achPct == null) {
            return '<strong>' + cfg.escapeHtml(row.brand) + '</strong><br/>' +
              'DEVICE Net: <b>' + cfg.formatIDR(row.net) + '</b><br/>' +
              'Target Brand: <b>No target</b>';
          }
          return '<strong>' + cfg.escapeHtml(row.brand) + '</strong><br/>' +
            'Achievement: <b>' + cfg.formatPct(row.achPct) + '</b><br/>' +
            'DEVICE Net: <b>' + cfg.formatIDR(row.net) + '</b><br/>' +
            'Target Brand: <b>' + cfg.formatIDR(row.target) + '</b>';
        }
      },
      xAxis: {
        type: 'category',
        splitLine: { show: false },
        data: rows.map(function (r) { return r.brand; }),
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: {
          interval: 0,
          margin: 8,
          formatter: function (val, idx) {
            var r = rows[idx];
            var tStr = r && r.target != null ? compactNoRp(r.target) : '-';
            var nStr = r ? compactNoRp(r.net) : '0';
            return '{b|' + val + '}\n{t|T: ' + tStr + '}\n{n|N: ' + nStr + '}';
          },
          rich: {
            b: { fontSize: 10.5, fontWeight: 600, color: th.textPrimary, lineHeight: 15, fontFamily: 'Plus Jakarta Sans, sans-serif' },
            t: { fontSize: 8.5, fontWeight: 600, color: th.textMuted, lineHeight: 12, fontFamily: 'Plus Jakarta Sans, sans-serif' },
            n: { fontSize: 8.5, fontWeight: 700, color: th.accentBlue, lineHeight: 12, fontFamily: 'Plus Jakarta Sans, sans-serif' }
          }
        }
      },
      yAxis: {
        type: 'value',
        show: false,
        min: minAch < 0 ? minAch * 1.12 : 0,
        max: maxAch > 0 ? maxAch * 1.15 : 100,
        splitLine: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { show: false }
      },
      series: [{
        name: 'Brand Achievement %',
        type: 'bar',
        barMaxWidth: 42,
        data: rows.map(function (r) {
          var isNoTarget = r.achPct == null;
          var barVal = isNoTarget ? 0 : Number(r.achPct.toFixed(1));
          var color = isNoTarget ? th.mutedLine
            : r.achPct >= 100 ? th.accentEmerald
              : r.achPct >= 70 ? th.accentBlue : th.accentRose;
          return {
            value: barVal,
            rowMeta: r,
            itemStyle: {
              color: verticalGradient(color, hexToRgba(color, th.isDark ? 0.34 : 0.42)),
              borderRadius: [10, 10, 0, 0]
            }
          };
        }),
        label: {
          show: true,
          position: 'top',
          color: th.textPrimary,
          fontWeight: 700,
          fontSize: 10.5,
          fontFamily: 'Plus Jakarta Sans, sans-serif',
          formatter: function (p) {
            var rm = p.data.rowMeta;
            return rm.achPct == null ? 'No target' : cfg.formatPct(rm.achPct);
          }
        }
      }]
    }, true);
  }

  /* --------------------------------------------------------------------------
     Rev23: Daily Target sub-tab. Plain DOM calendar (no ECharts instance), so
     the section PNG export captures it through html2canvas directly and a
     theme switch simply repaints the CSS variables.
     -------------------------------------------------------------------------- */
  function dtAchTier(pct) {
    if (pct == null || !Number.isFinite(pct)) return null;
    if (pct < 65) return 'low';
    if (pct < 90) return 'mid';
    return 'high';
  }

  function renderDailyTarget(dt) {
    var cfg = SPVDash.Config;
    var grid = document.getElementById('s1-dt-grid');
    var emptyEl = document.getElementById('empty-s1-dt');
    var summaryEl = document.getElementById('s1-dt-summary');
    var calHead = document.getElementById('s1-dt-calendar-head');
    var captionEl = document.getElementById('s1-dt-calendar-caption');
    var noteEl = document.getElementById('s1-dt-note');
    var subEl = document.getElementById('s1-dt-subtitle');
    var badgeEl = document.getElementById('s1-dt-badge');
    if (!grid || !emptyEl) return;

    if (subEl) {
      var baseSub = 'Target harian diturunkan dari target bulanan dengan bobot kontribusi historis hari & tanggal';
      if (dt && dt.hasTarget) {
        subEl.textContent = baseSub + '. Hari yang sudah berjalan tampil redup beserta aktual & pencapaian, hari mendatang tampil terang dan mengikuti sisa target (carry over).';
      } else {
        subEl.textContent = baseSub + '.';
      }
    }

    if (!dt || !dt.hasTarget) {
      grid.hidden = true;
      grid.innerHTML = '';
      if (summaryEl) summaryEl.hidden = true;
      if (calHead) calHead.hidden = true;
      if (badgeEl) badgeEl.hidden = true;
      if (noteEl) noteEl.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    emptyEl.hidden = true;
    grid.hidden = false;
    if (summaryEl) summaryEl.hidden = false;
    if (calHead) calHead.hidden = false;

    if (captionEl) captionEl.textContent = 'Kalender ' + dt.fullLabel + ' - ' + dt.storeName;

    if (badgeEl) {
      badgeEl.hidden = false;
      badgeEl.className = 'pill-chip pill-chip--info tabular-nums';
      badgeEl.textContent = dt.hasElapsed
        ? 'Data s/d hari ke-' + dt.latestDataDay + ' dari ' + dt.totalDays
        : 'Belum ada hari berjalan pada bulan ini';
    }

    // Summary cards
    var sumTarget = document.getElementById('s1-dt-sum-target');
    var sumTargetCtx = document.getElementById('s1-dt-sum-target-ctx');
    var sumDaily = document.getElementById('s1-dt-sum-daily');
    var sumDailyCtx = document.getElementById('s1-dt-sum-daily-ctx');
    var sumActual = document.getElementById('s1-dt-sum-actual');
    var sumActualCtx = document.getElementById('s1-dt-sum-actual-ctx');
    var sumAch = document.getElementById('s1-dt-sum-ach');
    var sumAchCtx = document.getElementById('s1-dt-sum-ach-ctx');
    var sumRemain = document.getElementById('s1-dt-sum-remain');
    var sumRemainCtx = document.getElementById('s1-dt-sum-remain-ctx');

    if (sumTarget) sumTarget.textContent = cfg.formatIDR(dt.monthTargetRounded);
    if (sumTargetCtx) {
      sumTargetCtx.textContent = dt.targetedStoreCount > 1
        ? 'Akumulasi ' + dt.targetedStoreCount + ' toko - ' + dt.fullLabel
        : dt.storeName + ' - ' + dt.fullLabel;
    }
    if (sumDaily) sumDaily.textContent = cfg.formatIDR(dt.targetSum);
    if (sumDailyCtx) {
      if (dt.carryOverActive) {
        sumDailyCtx.textContent = dt.isTargetReached
          ? 'Target berjalan ' + cfg.formatCompactIDR(dt.elapsedTargetSum) + '; hari mendatang diset 0 (target tercapai)'
          : 'Rencana bulan penuh ' + cfg.formatCompactIDR(dt.staticTargetSum) + '; ' +
            cfg.formatCompactIDR(dt.elapsedTargetSum) + ' terkunci di hari berjalan + ' +
            cfg.formatCompactIDR(dt.futureTargetSum) + ' carry over';
      } else {
        sumDailyCtx.textContent = dt.targetSumMatches
          ? 'Sama persis dengan target bulanan (' + dt.totalDays + ' hari)'
          : 'Selisih terhadap target bulanan: ' + cfg.formatIDR(dt.targetSum - dt.monthTargetRounded);
      }
    }
    if (sumActual) sumActual.textContent = dt.hasElapsed ? cfg.formatIDR(dt.actualMtd) : 'Belum tersedia';
    if (sumActualCtx) {
      sumActualCtx.textContent = dt.hasElapsed
        ? 'Total Net s/d hari ke-' + dt.latestDataDay + ' (semua kategori)'
        : 'Belum ada hari berjalan pada bulan ini';
    }
    if (sumAch) {
      sumAch.textContent = dt.achievementMtdPct != null ? cfg.formatPct(dt.achievementMtdPct) : 'Belum tersedia';
      sumAch.className = 's1-dt-summary-val tabular-nums';
      sumAch.classList.remove('is-low', 'is-mid', 'is-high');
      var tier = dtAchTier(dt.achievementMtdPct);
      if (tier) sumAch.classList.add('is-' + tier);
    }
    if (sumAchCtx) {
      sumAchCtx.textContent = dt.achievementMtdPct != null
        ? cfg.formatCompactIDR(dt.actualMtd) + ' vs ' + cfg.formatCompactIDR(dt.elapsedTargetSum) + ' target berjalan'
        : 'Belum ada hari berjalan pada bulan ini';
    }

    // Rev24 carry-over: sisa target card. Spans the row so the existing four
    // cards keep their layout; hidden only when the month has no target.
    if (sumRemain) {
      sumRemain.textContent = dt.isTargetReached
        ? 'Target tercapai'
        : cfg.formatIDR(Math.max(0, dt.remainTarget));
      sumRemain.className = 's1-dt-summary-val tabular-nums' +
        (dt.isTargetReached ? ' is-high' : '');
    }
    if (sumRemainCtx) {
      var remainCtx;
      if (!dt.hasElapsed) {
        remainCtx = 'Belum ada hari berjalan; sisa target masih sama dengan target bulanan, ' +
          dt.futureDayCount + ' hari mendatang memakai sebaran bulan penuh.';
      } else if (dt.isTargetReached) {
        remainCtx = 'Aktual MTD ' + cfg.formatCompactIDR(dt.actualMtd) +
          ' sudah melampaui target bulanan; target hari mendatang diset 0 (' +
          dt.futureDayCount + ' hari).';
      } else if (!dt.futureDayCount) {
        remainCtx = 'Bulan sudah berjalan penuh, tidak ada hari tersisa untuk carry over.';
      } else {
        remainCtx = 'Target bulanan ' + cfg.formatCompactIDR(dt.monthTargetRounded) +
          ' - aktual MTD ' + cfg.formatCompactIDR(dt.actualMtd) + '; dibagikan ke ' +
          dt.futureDayCount + ' hari mendatang dengan bobot hari, tanggal & libur yang sama ' +
          '(carry over).';
      }
      sumRemainCtx.textContent = remainCtx;
    }

    // Calendar grid: Senin..Minggu header, leading blanks, date cells.
    var h = [];
    for (var wi = 0; wi < 7; wi++) {
      var isWeekendHead = wi >= 5;
      h.push('<div class="s1-dt-weekday' + (isWeekendHead ? ' s1-dt-weekday--weekend' : '') +
        '" role="columnheader">' + dt.weekdayLabels[wi] + '</div>');
    }
    for (var bi = 0; bi < dt.leadingBlanks; bi++) {
      h.push('<div class="s1-dt-blank" aria-hidden="true"></div>');
    }
    for (var ci = 0; ci < dt.cells.length; ci++) {
      var cell = dt.cells[ci];
      var classes = ['s1-dt-cell'];
      if (cell.isElapsed) classes.push('is-past');
      else classes.push('is-future');
      if (cell.isToday) classes.push('is-today');
      if (cell.dowIndex >= 5) classes.push('is-weekend');
      if (cell.isHoliday) classes.push('is-holiday');
      var titleParts = [cell.dowLabel + ', ' + cell.day + ' ' + dt.label + ' ' + dt.year,
        'Target: ' + cfg.formatIDR(cell.target)];
      if (cell.isHoliday) {
        titleParts.push('Hari libur: ' + cell.holidayName +
          (dt.holidayMultiplier != null ? ' (bobot ' + formatMultiplierId(dt.holidayMultiplier) + ')' : ''));
      }
      if (cell.isElapsed) {
        titleParts.push('Aktual: ' + cfg.formatIDR(cell.actual));
        titleParts.push('Pencapaian: ' + (cell.achPct != null ? cfg.formatPct(cell.achPct) : 'target 0'));
        if (!cell.hasTx) titleParts.push('Tidak ada transaksi');
      } else if (dt.isTargetReached) {
        titleParts.push('Target bulanan sudah tercapai, target hari mendatang diset 0');
      } else {
        titleParts.push('Belum berjalan (hari mendatang)');
        if (cell.isCarried) {
          titleParts.push('Carry over sisa target ' + cfg.formatCompactIDR(dt.remainTarget) +
            ' ke ' + dt.futureDayCount + ' hari mendatang (rencana bulan penuh: ' +
            cfg.formatCompactIDR(cell.targetPlanned) + ')');
        } else {
          titleParts.push('Sisa target ' + cfg.formatCompactIDR(dt.remainTarget) +
            ' dibagikan ke ' + dt.futureDayCount + ' hari mendatang (carry over)');
        }
      }
      var tierCell = cell.isElapsed ? dtAchTier(cell.achPct) : null;
      h.push('<div class="' + classes.join(' ') + '" role="gridcell" title="' +
        escapeAttr(titleParts.join(' | ')) + '" data-dt-day="' + cell.day + '">' +
        '<div class="s1-dt-cell-head">' +
        '<span class="s1-dt-date">' + cell.day + '</span>' +
        '<span class="s1-dt-target tabular-nums">' + compactNoRp(cell.target) + '</span>' +
        '</div>' +
        (cell.isFuture && dt.isTargetReached
          ? '<span class="s1-dt-reached">Tercapai</span>'
          : '') +
        (cell.isElapsed
          ? '<span class="s1-dt-actual tabular-nums">' + cfg.formatCompactIDR(cell.actual) + '</span>' +
            '<span class="s1-dt-ach tabular-nums' + (tierCell ? ' s1-dt-ach--' + tierCell : '') + '">' +
            (cell.achPct != null ? cfg.formatPct(cell.achPct) : '-') + '</span>'
          : '') +
        '</div>');
    }
    for (var ti = 0; ti < dt.trailingBlanks; ti++) {
      h.push('<div class="s1-dt-blank" aria-hidden="true"></div>');
    }
    grid.innerHTML = h.join('');

    if (noteEl) {
      var methodNote = 'Metode: ' + dt.methodLabel + '.';
      var sumNote = dt.carryOverActive
        ? (dt.isTargetReached
          ? 'Target hari mendatang diset 0 karena aktual MTD (' + cfg.formatCompactIDR(dt.actualMtd) +
            ') sudah mencapai/melampaui target bulanan (' + cfg.formatCompactIDR(dt.monthTargetRounded) +
            '); sisa target dinolkan sehingga tidak ada angka negatif yang ditampilkan. ' +
            'Hari yang sudah berjalan tetap memakai target rencana bulan penuh (' +
            cfg.formatCompactIDR(dt.staticTargetSum) + ' untuk sebulan).'
          : 'Sisa target ' + cfg.formatCompactIDR(dt.remainTarget) + ' (target bulanan ' +
            cfg.formatCompactIDR(dt.monthTargetRounded) + ' dikurangi aktual MTD ' +
            cfg.formatCompactIDR(dt.actualMtd) + ') dibagikan ke ' + dt.futureDayCount +
            ' hari mendatang dengan bobot hari, tanggal & libur yang sama, dinormalisasi ulang pada hari mendatang saja, ' +
            'dan sisa pembulatan dialokasikan ke hari mendatang terakhir agar jumlahnya sama persis dengan sisa target. ' +
            'Hari yang sudah berjalan tetap memakai target rencana bulan penuh (' +
            cfg.formatCompactIDR(dt.staticTargetSum) + ' untuk sebulan) sehingga kolom kalender hanya mencakup ' +
            cfg.formatCompactIDR(dt.targetSum) + '; total kewajiban bulan tetap ' +
            cfg.formatCompactIDR(dt.monthTargetRounded) + '.')
        : 'Target harian dibulatkan dan sisa pembulatan dialokasikan ke hari terakhir (' +
          dt.totalDays + ' ' + dt.label + ') agar totalnya sama persis dengan target bulanan.';
      var achNote = dt.hasElapsed
        ? 'Aktual memakai Total Net semua kategori, basis yang sama dengan Daily & Monthly trend. Hari berjalan tanpa transaksi bernilai 0; hari mendatang tidak dihitung sebagai aktual 0.'
        : 'Belum ada hari berjalan pada bulan ini; seluruh tanggal ditampilkan sebagai target mendatang.';
      var holidayNote = buildHolidayNote(dt);
      noteEl.textContent = [methodNote, dt.fallbackNote, sumNote, holidayNote, achNote].filter(Boolean).join(' ');
      noteEl.hidden = false;
    }
  }

  /* --------------------------------------------------------------------------
     Rev26: "Target per Week" card in the Daily Target sub-tab. Weeks are the
     exact Mon-Sun buckets of Sales by Week clipped to the month (Minggu 1..6).
     target = sum of the calendar's effective daily targets for that week
     (data-engine `weekly`, so it always adds up to the calendar total),
     actual = elapsed days only (a fully future week stays null, the running
     week sums elapsed days), achievement = actual vs the elapsed part of the
     week target. Achievement % is a LINE on a secondary right axis: with at
     most 6 weeks, labels over 12 bars collide, while the derived axis keeps the
     rupiah bars and the percentage readable together.
     -------------------------------------------------------------------------- */
  function renderDailyTargetWeekly(dt) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s1-dt-week');
    var emptyEl = document.getElementById('empty-s1-dt-week');
    var subEl = document.getElementById('s1-dt-week-subtitle');
    var badgeEl = document.getElementById('s1-dt-week-badge');
    if (!dom || !emptyEl) return;

    var weeks = dt && dt.hasTarget && Array.isArray(dt.weekly) && dt.weekly.length ? dt.weekly : null;
    var hasAnyTarget = Boolean(weeks) && weeks.some(function (w) { return w.target > 0; });

    function showEmpty(subtitleText) {
      SPVDash.Exporter.disposeChart('chart-s1-dt-week');
      dom.hidden = true;
      emptyEl.hidden = false;
      if (badgeEl) badgeEl.hidden = true;
      if (subEl) subEl.textContent = subtitleText;
    }

    if (!weeks) {
      showEmpty('Target mingguan dihitung dari target harian efektif; belum dapat ditampilkan karena target bulanan tidak tersedia.');
      return;
    }
    if (!hasAnyTarget) {
      showEmpty('Target bulanan ' + dt.fullLabel + ' bernilai 0 sehingga target mingguan tidak dapat dihitung.');
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;

    if (subEl) {
      subEl.textContent = 'Target mingguan = jumlah target harian efektif pada minggu tersebut; aktual hanya menghitung hari yang sudah berjalan ' +
        '(minggu mendatang tidak dihitung 0). Minggu mengikuti kalender Senin-Minggu yang dipotong pada batas bulan ' +
        dt.fullLabel + ', bucket sama dengan grafik Sales by Week.';
    }
    if (badgeEl) {
      var runningWeek = weeks.filter(function (w) { return w.isRunning; })[0];
      if (dt.hasElapsed) {
        badgeEl.hidden = false;
        badgeEl.className = 'pill-chip pill-chip--info tabular-nums';
        badgeEl.textContent = 'Data s/d hari ke-' + dt.latestDataDay + ' dari ' + dt.totalDays +
          (runningWeek ? ' | ' + runningWeek.label + ' berjalan' : '');
      } else {
        badgeEl.hidden = true;
      }
    }

    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s1-dt-week');

    var xLabels = [];
    var targetData = [];
    var actualData = [];
    var achData = [];
    var achMax = 0;
    for (var i = 0; i < weeks.length; i++) {
      var w = weeks[i];
      xLabels.push(w.label + (w.isRunning ? ' (berjalan)' : ''));
      targetData.push(w.target);
      actualData.push(w.actual);
      // Rev30: achievement tier colors - green >90, yellow >80, red otherwise.
      var achVal = w.hasElapsed ? w.achPct : null;
      var achColor = achVal == null ? th.accentEmerald
        : achVal > 90 ? '#22c55e' : achVal > 80 ? '#eab308' : '#ef4444';
      achData.push(achVal == null ? null : {
        value: achVal,
        itemStyle: { color: achColor, borderColor: th.cardBgSolid, borderWidth: 1.5 },
        label: { color: achColor }
      });
      if (w.hasElapsed && w.achPct != null && w.achPct > achMax) achMax = w.achPct;
    }
    var achAxisMax = achMax > 0 ? Math.max(100, Math.ceil(achMax / 25) * 25) : 100;

    chart.setOption({
      animationDuration: 240,
      animationEasing: 'cubicOut',
      grid: { left: 10, right: 14, top: 46, bottom: 26, containLabel: true },
      legend: {
        top: 0,
        right: 4,
        itemWidth: 14,
        itemHeight: 8,
        textStyle: { color: th.textSecondary, fontSize: 11, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        data: ['Target', 'Aktual', 'Pencapaian']
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: th.tooltipBg,
        borderColor: th.tooltipBorder,
        textStyle: { color: th.tooltipText, fontFamily: 'Plus Jakarta Sans, sans-serif' },
        axisPointer: { type: 'shadow' },
        formatter: function (params) {
          var idx = params && params.length ? params[0].dataIndex : 0;
          var wk = weeks[idx];
          if (!wk) return '';
          var lines = [
            '<strong>' + cfg.escapeHtml(wk.label) + (wk.isRunning ? ' - berjalan' : '') + '</strong>',
            '<span style="opacity:.78">' + cfg.escapeHtml(wk.rangeLabel) + ' (' + wk.dayCount + ' hari)</span>',
            'Target: <b>' + cfg.formatIDR(wk.target) + '</b>',
            'Aktual: ' + (wk.actual == null
              ? 'belum ada data (minggu mendatang)'
              : '<b>' + cfg.formatIDR(wk.actual) + '</b>')
          ];
          if (wk.hasElapsed) {
            lines.push('Pencapaian: ' + (wk.achPct != null
              ? '<b>' + cfg.formatPct(wk.achPct) + '</b>'
              : 'target berjalan 0'));
            if (wk.isRunning) {
              lines.push('<span style="opacity:.78">Minggu berjalan: ' + wk.elapsedDayCount + ' dari ' +
                wk.dayCount + ' hari, target berjalan ' + cfg.formatCompactIDR(wk.elapsedTarget) +
                ' dari target minggu penuh ' + cfg.formatCompactIDR(wk.target) + '.</span>');
            }
          } else {
            lines.push('Pencapaian: belum dapat dihitung (minggu mendatang)');
          }
          return lines.join('<br/>');
        }
      },
      xAxis: {
        type: 'category',
        splitLine: { show: false },
        data: xLabels,
        axisLine: { lineStyle: { color: th.axisLine } },
        axisTick: { show: false },
        axisLabel: { interval: 0, color: th.textPrimary, fontWeight: 600, fontSize: 10.5 }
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
            formatter: function (val) { return cfg.formatCompactIDR(val); }
          }
        },
        {
          type: 'value',
          min: 0,
          max: achAxisMax,
          splitLine: { show: false },
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: {
            color: th.textMuted,
            fontSize: 10.5,
            formatter: function (val) { return cfg.formatPct(val); }
          }
        }
      ],
      series: [
        {
          name: 'Target',
          type: 'bar',
          barMaxWidth: 30,
          itemStyle: {
            borderRadius: [8, 8, 0, 0],
            color: verticalGradient(
              hexToRgba(th.accentAmberAlt, th.isDark ? 0.42 : 0.38),
              hexToRgba(th.accentAmber, th.isDark ? 0.10 : 0.12)
            ),
            borderColor: hexToRgba(th.accentAmber, 0.55),
            borderWidth: 1
          },
          label: {
            show: true,
            position: 'top',
            distance: 5,
            color: th.textSecondary,
            fontWeight: 700,
            fontSize: 9.5,
            formatter: function (p) {
              return p.value ? compactNoRp(p.value) : '';
            }
          },
          data: targetData
        },
        {
          name: 'Aktual',
          type: 'bar',
          barMaxWidth: 30,
          z: 2,
          itemStyle: {
            borderRadius: [8, 8, 0, 0],
            color: verticalGradient(
              th.isDark ? '#7CC0FF' : '#3B82F6',
              hexToRgba(th.accentBlue, th.isDark ? 0.26 : 0.34)
            )
          },
          label: {
            show: true,
            position: 'top',
            distance: 5,
            color: th.textPrimary,
            fontWeight: 700,
            fontSize: 9.5,
            formatter: function (p) {
              return p.value == null ? '' : compactNoRp(p.value);
            }
          },
          data: actualData
        },
        {
          name: 'Pencapaian',
          type: 'line',
          yAxisIndex: 1,
          smooth: false,
          z: 3,
          symbol: 'circle',
          symbolSize: 7,
          lineStyle: { width: 1.2, color: th.isDark ? 'rgba(255,255,255,0.85)' : 'rgba(17,24,39,0.65)' },
          itemStyle: { color: th.accentEmerald, borderColor: th.cardBgSolid, borderWidth: 1.5 },
          label: {
            show: true,
            position: 'top',
            distance: 8,
            color: th.accentEmerald,
            fontWeight: 800,
            fontSize: 10,
            formatter: function (p) {
              return p.value == null ? '' : cfg.formatPct(p.value);
            }
          },
          labelLayout: { hideOverlap: true, moveOverlap: 'shiftY' },
          tooltip: { show: false },
          connectNulls: false,
          data: achData
        }
      ]
    }, true);
  }

  // Rev24: Indonesian decimal comma for the holiday multiplier (2 decimals).
  function formatMultiplierId(mult) {
    if (mult == null || !Number.isFinite(Number(mult))) return '-';
    return Number(mult).toFixed(2).replace('.', ',') + 'x';
  }

  // Cell badge text stays short; the full name lives in the cell tooltip/title.
  function shortHolidayName(name) {
    var n = String(name || '').replace(/^CB /, '');
    var isCb = /^CB /.test(String(name || ''));
    var map = {
      'Tahun Baru': 'Thn Baru',
      'Isra Mikraj': 'Isra Mikraj',
      'Imlek': 'Imlek',
      'Nyepi': 'Nyepi',
      'Idulfitri': 'Idulfitri',
      'Jumat Agung': 'Jumat Agung',
      'Paskah': 'Paskah',
      'Hari Buruh': 'Hari Buruh',
      'Waisak': 'Waisak',
      'Kenaikan Yesus Kristus': 'Kenaikan',
      'CB Kenaikan': 'Kenaikan',
      'Hari Lahir Pancasila': 'Pancasila',
      'Iduladha': 'Iduladha',
      'Tahun Baru Islam': 'Thn Baru Islam',
      'HUT Kemerdekaan RI': 'Kemerdekaan',
      'Maulid Nabi': 'Maulid Nabi',
      'Natal': 'Natal'
    };
    var short = map[n] || n;
    return isCb ? 'CB ' + short : short;
  }

  // Rev24: footnote text for the holiday weighting of the displayed month.
  function buildHolidayNote(dt) {
    if (!dt || !dt.hasTarget) return '';
    if (!dt.holidayMonth || !dt.holidays || !dt.holidays.length) {
      return 'Tidak ada hari libur nasional atau cuti bersama pada ' + dt.label + ' ' + dt.year +
        ', sehingga bobot harian mengikuti pola historis tanpa penyesuaian libur.';
    }
    var names = dt.holidays.map(function (x) { return x.day + ' ' + dt.label + ' (' + x.name + ')'; });
    var listTxt = names.join(', ');
    var sampleTxt = dt.holidaySource === 'fallback' || !dt.holidaySampleDays
      ? 'Sampel historis hari libur belum tersedia'
      : 'Sampel: ' + dt.holidaySampleDays + ' toko-hari libur vs ' + dt.holidayNormalSampleDays +
        ' toko-hari normal pembanding';
    var splitTxt = dt.holidayWeightedDays < dt.holidays.length
      ? ' (' + dt.holidayWeightedDays + ' dari ' + dt.holidays.length + ' libur masuk bulan ini)'
      : '';
    return 'Bobot libur: ' + listTxt + splitTxt +
      '. Tanggal libur memakai bobot pola hari + tanggal dikali ' + formatMultiplierId(dt.holidayMultiplier) +
      ' (sumber: ' + dt.holidaySourceLabel +
      (dt.holidayMultiplierRaw != null && dt.holidayClampNote
        ? '; rasio mentah ' + formatMultiplierId(dt.holidayMultiplierRaw) + ', ' + dt.holidayClampNote
        : '') +
      '. ' + sampleTxt +
      '. Multiplier dibatasi pada rentang 1,00x-3,00x, dan total target harian tetap sama persis dengan target bulanan.';
  }

  function escapeAttr(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderTabCharts(tabKey, data) {
    var active = normalizeTabKey(tabKey);
    if (active === 'brand') {
      renderChart1BrandSales(data.brandSales);
      renderBrandAchievementChart(data.brandAchievement);
      renderBrandHeatmapChart(data.brandHeatmap);
    } else if (active === 'trend') {
      renderChart2DailyTrend(data.dailyTrend, data.dailyTarget);
      renderMonthlyTrendChart(data.monthlyTrend, data.compare);
      renderWeeklySalesChart(data.weeklySales, data.compare);
      renderChart3DayOfWeek(data.dayOfWeek, data.dayOfWeekSummary, data.compare);
      renderWeekdayAspRadar(data.weekdayAsp);
    } else if (active === 'attach') {
      renderChart4AttachRate(data.attachRate);
    } else if (active === 'dailytarget') {
      renderDailyTarget(data.dailyTarget);
      renderDailyTargetWeekly(data.dailyTarget);
    } else {
      renderAchievementChart(data.achievement);
      renderChart5StoreContribution(data.storeContribution);
    }
  }

  function renderAllCharts(data) {
    renderTabCharts(state.activeTab, data);
  }

  function applyActiveTabUi() {
    var active = normalizeTabKey(state.activeTab);
    state.activeTab = active;
    var hintEl = document.getElementById('s1-cat-tab-hint');

    for (var i = 0; i < VALID_TABS.length; i++) {
      var key = VALID_TABS[i];
      var meta = TAB_META[key];
      var isAct = key === active;
      var btn = document.getElementById(meta.btnId);
      var panel = document.getElementById(meta.panelId);

      if (btn) {
        btn.classList.toggle('is-active', isAct);
        btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
        btn.setAttribute('tabindex', isAct ? '0' : '-1');
      }
      if (panel) panel.hidden = !isAct;
    }

    if (hintEl) {
      hintEl.textContent = TAB_META[active].hint;
    }
  }

  function setActiveTab(nextTab, opts) {
    var target = normalizeTabKey(nextTab);
    var changed = target !== state.activeTab;
    state.activeTab = target;
    applyActiveTabUi();

    if (!changed && !(opts && opts.force)) return;
    if (!lastSectionData) return;

    var tabChartIds = TAB_CHART_IDS[target] || [];
    if (tabChartIds.length && typeof SPVDash.Exporter.resizeCharts === 'function') {
      SPVDash.Exporter.resizeCharts(tabChartIds);
    }
    renderTabCharts(target, lastSectionData);

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        if (state.activeTab !== target) return;
        if (tabChartIds.length && typeof SPVDash.Exporter.resizeCharts === 'function') {
          SPVDash.Exporter.resizeCharts(tabChartIds);
        }
        if (target === 'brand' && lastSectionData && lastSectionData.brandHeatmap) {
          var hmDom = document.getElementById('chart-s1-heatmap');
          if (hmDom && !hmDom.hidden && hmDom.clientWidth > 0 &&
            (hmDom.clientWidth !== lastHeatmapBox.w || hmDom.clientHeight !== lastHeatmapBox.h)) {
            renderBrandHeatmapChart(lastSectionData.brandHeatmap);
          }
        }
      });
    }
  }

  function onActivate() {
    if (!lastSectionData) return;
    var active = normalizeTabKey(state.activeTab);
    var tabChartIds = TAB_CHART_IDS[active] || [];
    if (tabChartIds.length && typeof SPVDash.Exporter.resizeCharts === 'function') {
      SPVDash.Exporter.resizeCharts(tabChartIds);
    }
    if (active === 'brand' && lastSectionData.brandHeatmap) {
      var hmDom = document.getElementById('chart-s1-heatmap');
      if (hmDom && !hmDom.hidden && hmDom.clientWidth > 0 &&
        (hmDom.clientWidth !== lastHeatmapBox.w || hmDom.clientHeight !== lastHeatmapBox.h)) {
        renderBrandHeatmapChart(lastSectionData.brandHeatmap);
      }
    }
  }

  function updateAll() {
    if (!currentDataset) return;
    lastSectionData = SPVDash.DataEngine.getSection1Data(currentDataset, state);
    renderKpis(lastSectionData.kpis);
    renderAllCharts(lastSectionData);
  }

  function refreshTheme() {
    if (lastSectionData) renderAllCharts(lastSectionData);
  }

  function getFiltersText() {
    var cfg = SPVDash.Config;
    var storeLabel = state.store === 'ALL' ? 'All Stores' : state.store;
    if (currentDataset && state.store !== 'ALL') {
      var found = currentDataset.storeList.find(function (s) { return s.key === state.store; });
      if (found) storeLabel = found.name;
    }
    var tabLabel = TAB_META[normalizeTabKey(state.activeTab)].label;
    return 'Periode: ' + cfg.formatSelectedMonthsLabel(state.year, state.months) + ' | Toko: ' + storeLabel + ' | Tab: ' + tabLabel;
  }

  function bindEvents() {
    var dowBtns = document.querySelectorAll('[data-s1-dow]');
    var hiBtn = document.getElementById('spot-high-btn');
    var loBtn = document.getElementById('spot-low-btn');
    var arTbody = document.getElementById('ar-tbody');
    var hmBrandsWrap = document.getElementById('s1-hm-brands');
    var tabList = document.getElementById('s1-cat-tablist');
    var exportBtn = document.getElementById('export-s1-btn');
    var cmpYearSel = document.getElementById('s1-compare-year');
    var cmpMonthSel = document.getElementById('s1-compare-month');
    var cmpToggle = document.getElementById('s1-compare-toggle');
    var lineChips = document.querySelectorAll('[data-s1-line]');

    // Rev36: Daily Sales Trend line chips. Only that chart re-renders.
    for (var lci = 0; lci < lineChips.length; lci++) {
      lineChips[lci].addEventListener('click', function () {
        var key = this.getAttribute('data-s1-line');
        state.dailyLines[key] = !state.dailyLines[key];
        syncDailyLineChips();
        if (lastSectionData) {
          renderChart2DailyTrend(lastSectionData.dailyTrend, lastSectionData.dailyTarget);
        }
      });
    }

    // Rev22: compare period filter (Trend tab). Any manual change marks the
    // filter as touched so later primary-period changes no longer override it.
    if (cmpYearSel) {
      cmpYearSel.addEventListener('change', function () {
        var nextYear = Number(cmpYearSel.value);
        if (!Number.isInteger(nextYear) || nextYear === state.compareYear) return;
        var monthsByYear = (currentDataset && currentDataset.meta && currentDataset.meta.monthsByYear) || {};
        var months = monthsByYear[nextYear] || [];
        state.compareYear = nextYear;
        // Keep the month when available, otherwise the latest available month.
        if (months.indexOf(state.compareMonth) === -1) {
          state.compareMonth = months.length ? months[months.length - 1] : state.compareMonth;
        }
        state.compareTouched = true;
        renderCompareControls(currentDataset);
        updateAll();
      });
    }

    if (cmpMonthSel) {
      cmpMonthSel.addEventListener('change', function () {
        var nextMonth = Number(cmpMonthSel.value);
        if (!Number.isInteger(nextMonth) || nextMonth === state.compareMonth) return;
        state.compareMonth = nextMonth;
        state.compareTouched = true;
        renderCompareControls(currentDataset);
        updateAll();
      });
    }

    if (cmpToggle) {
      cmpToggle.addEventListener('click', function () {
        state.compareEnabled = !state.compareEnabled;
        var bar = document.getElementById('s1-compare-bar');
        syncCompareToggleUi(bar, cmpToggle);
        renderCompareControls(currentDataset);
        updateAll();
      });
    }

    if (tabList) {
      tabList.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-s1-tab]') : null;
        if (!btn) return;
        setActiveTab(btn.getAttribute('data-s1-tab'));
      });

      tabList.addEventListener('keydown', function (ev) {
        var key = ev.key;
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
        var tabs = Array.prototype.slice.call(tabList.querySelectorAll('[data-s1-tab]'));
        if (!tabs.length) return;
        var curIdx = tabs.indexOf(document.activeElement);
        if (curIdx === -1) {
          curIdx = tabs.findIndex(function (t) { return t.getAttribute('data-s1-tab') === state.activeTab; });
        }
        var nextIdx = curIdx;
        if (key === 'Home') nextIdx = 0;
        else if (key === 'End') nextIdx = tabs.length - 1;
        else if (key === 'ArrowRight') nextIdx = (curIdx + 1) % tabs.length;
        else if (key === 'ArrowLeft') nextIdx = (curIdx - 1 + tabs.length) % tabs.length;
        ev.preventDefault();
        var nextBtn = tabs[nextIdx];
        if (nextBtn) {
          setActiveTab(nextBtn.getAttribute('data-s1-tab'));
          if (typeof nextBtn.focus === 'function') nextBtn.focus();
        }
      });
    }

    if (hiBtn) {
      hiBtn.addEventListener('click', function () {
        if (!lastSectionData || !lastSectionData.dailyTrend.highestDay) return;
        state.dailyHighlight = state.dailyHighlight === 'high' ? null : 'high';
        renderChart2DailyTrend(lastSectionData.dailyTrend, lastSectionData.dailyTarget);
      });
    }

    if (loBtn) {
      loBtn.addEventListener('click', function () {
        if (!lastSectionData || !lastSectionData.dailyTrend.lowestDay) return;
        state.dailyHighlight = state.dailyHighlight === 'low' ? null : 'low';
        renderChart2DailyTrend(lastSectionData.dailyTrend, lastSectionData.dailyTarget);
      });
    }

    if (arTbody) {
      arTbody.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-vas-toggle]') : null;
        if (!btn || !lastSectionData) return;
        var key = btn.getAttribute('data-vas-toggle');
        state.expandedVas[key] = !state.expandedVas[key];
        renderChart4AttachRate(lastSectionData.attachRate);
      });
    }

    if (hmBrandsWrap) {
      hmBrandsWrap.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-hm-brand]') : null;
        if (!btn) return;
        var nextBrand = btn.getAttribute('data-hm-brand');
        if (nextBrand === state.heatmapBrand) return;
        state.heatmapBrand = nextBrand;
        renderHeatmapBrandPills();
        updateAll();
      });
    }

    for (var i = 0; i < dowBtns.length; i++) {
      dowBtns[i].addEventListener('click', function (ev) {
        var metric = ev.currentTarget.getAttribute('data-s1-dow');
        if (metric === state.dowMetric) return;
        state.dowMetric = metric;
        for (var j = 0; j < dowBtns.length; j++) {
          var isAct = dowBtns[j].getAttribute('data-s1-dow') === metric;
          dowBtns[j].classList.toggle('is-active', isAct);
          dowBtns[j].setAttribute('aria-pressed', isAct ? 'true' : 'false');
        }
        if (lastSectionData) {
          renderChart3DayOfWeek(lastSectionData.dayOfWeek, lastSectionData.dayOfWeekSummary, lastSectionData.compare);
        }
      });
    }

    if (exportBtn) {
      exportBtn.addEventListener('click', async function () {
        exportBtn.disabled = true;
        try {
          var secEl = document.getElementById('section-sales');
          await SPVDash.Exporter.exportSectionPng(secEl, {
            title: '1. Sales Overview',
            filtersText: getFiltersText(),
            updatedText: SPVDash.Config.formatDateTime(currentDataset.meta.uploadedAt),
            fileName: 'SPV-1-Sales-Overview-' + state.year + '.png'
          });
          SPVDash.Motion.toast('Export PNG 1. Sales Overview berhasil.', 'success');
        } catch (err) {
          SPVDash.Motion.toast(err.message || 'Gagal mengekspor 1. Sales Overview.', 'error');
        } finally {
          exportBtn.disabled = false;
        }
      });
    }

    var resizeTimer = null;
    function scheduleHeatmapReflow(delay) {
      if (state.activeTab !== 'brand') return;
      if (!lastSectionData || !lastSectionData.brandHeatmap) return;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (state.activeTab !== 'brand') return;
        var hmDom = document.getElementById('chart-s1-heatmap');
        if (!hmDom || hmDom.hidden || hmDom.clientWidth <= 0) return;
        if (hmDom.clientWidth === lastHeatmapBox.w && hmDom.clientHeight === lastHeatmapBox.h) return;
        if (lastSectionData && lastSectionData.brandHeatmap) {
          renderBrandHeatmapChart(lastSectionData.brandHeatmap);
        }
      }, delay);
    }

    root.addEventListener('resize', function () {
      scheduleHeatmapReflow(180);
    });

    if (typeof ResizeObserver !== 'undefined') {
      var hmContainer = document.getElementById('chart-s1-heatmap');
      if (hmContainer) {
        var hmResizeObserver = new ResizeObserver(function () {
          scheduleHeatmapReflow(140);
        });
        hmResizeObserver.observe(hmContainer);
      }
    }
  }

  var eventsBound = false;
  function mount(dataset, gf) {
    currentDataset = dataset;
    if (!eventsBound) {
      bindEvents();
      eventsBound = true;
    }
    state.dailyHighlight = null;
    applyActiveTabUi();
    syncFromGlobalFilters(dataset, gf);
    updateAll();  }

  function setGlobalFilters(gf) {
    if (!currentDataset) return;
    state.dailyHighlight = null;
    syncFromGlobalFilters(currentDataset, gf);
    updateAll();
  }

  SPVDash.Section1 = {
    mount: mount,
    setGlobalFilters: setGlobalFilters,
    refreshTheme: refreshTheme,
    setActiveTab: setActiveTab,
    onActivate: onActivate,
    getActiveTab: function () { return state.activeTab; },
    getState: function () { return Object.assign({}, state, { months: state.months.slice() }); },
    getLastData: function () { return lastSectionData; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
