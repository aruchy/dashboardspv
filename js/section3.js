/* ==========================================================================
   SPV Sales & Stock Dashboard - Section 3: Stock Treemap & Runrate + 30d Sparkline
   Global Filters + Brand Filter | Proportional Treemap Labels | SVG Sparklines
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});

  var state = {
    year: null,
    months: [],
    brand: 'ALL',
    store: 'ALL',
    searches: {
      HP: '',
      TABLET: '',
      WEARABLE: '',
      LAPTOP: ''
    }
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

  function populateFilters(dataset) {
    var cfg = SPVDash.Config;
    var brandKeys = cfg.SEVEN_BRANDS.slice();
    dataset.brandList.forEach(function (b) {
      if (brandKeys.indexOf(b.key) === -1) {
        var inStock = dataset.stockAgg.some(function (r) { return r[1] === b.id; });
        if (inStock) brandKeys.push(b.key);
      }
    });
    if (state.brand !== 'ALL' && brandKeys.indexOf(state.brand) === -1) {
      state.brand = 'ALL';
    }
    document.getElementById('s3-brand').innerHTML = '<option value="ALL">All Brands</option>' + brandKeys.map(function (bk) {
      return '<option value="' + cfg.escapeHtml(bk) + '"' + (bk === state.brand ? ' selected' : '') + '>' + cfg.escapeHtml(bk) + '</option>';
    }).join('');
  }

  function renderSummaryCards(data) {
    var cfg = SPVDash.Config;
    var motion = SPVDash.Motion;

    motion.animateNumber(document.getElementById('s3-kpi-units'), data.totalStockUnits, {
      formatter: function (v) { return cfg.formatNum(v) + ' unit'; }
    });
    motion.animateNumber(document.getElementById('s3-kpi-val'), data.totalStockValue, {
      formatter: cfg.formatIDR
    });
    document.getElementById('s3-kpi-sku2').textContent = cfg.formatNum(data.distinctSku2Count) + ' SKU 2';

    var covEl = document.getElementById('s3-kpi-cov');
    var covSubEl = document.getElementById('s3-kpi-cov-sub');
    if (data.hasTargetForPeriod && data.targetCoveragePct != null) {
      covEl.textContent = cfg.formatPct(data.targetCoveragePct);
      covSubEl.textContent = 'Target: ' + cfg.formatCompactIDR(data.targetTotal);
    } else {
      covEl.textContent = 'No target';
      covSubEl.textContent = 'Tidak ada target periode ini';
    }

    var footnoteEl = document.getElementById('s3-unpriced-footnote');
    var parts = [];
    if (data.totalUnpricedUnits > 0) {
      parts.push(cfg.formatNum(data.totalUnpricedUnits) + ' unit belum memiliki harga jual historis (unpriced)');
    }
    if (data.missingSku2Units > 0) {
      parts.push(cfg.formatNum(data.missingSku2Units) + ' unit berlabel (Tanpa SKU 2)');
    }
    footnoteEl.textContent = parts.length
      ? 'Catatan stock: ' + parts.join(' · ') + '.'
      : 'Seluruh unit stock memiliki SKU 2 dan referensi harga jual historis.';
  }

  // Revision Item 3: Treemap showing SKU 2 stock in QTY units (respects Brand + Store filters)
  function renderStockTreemap(data) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var dom = document.getElementById('chart-s3-treemap');
    var emptyEl = document.getElementById('empty-s3-treemap');
    var totalChip = document.getElementById('s3-treemap-chip');

    if (totalChip) {
      totalChip.textContent = cfg.formatNum(data.totalStockUnits) + ' unit · ' + cfg.formatNum(data.distinctSku2Count) + ' SKU 2';
    }

    if (!data.treemapData || !data.treemapData.length || data.totalStockUnits <= 0) {
      SPVDash.Exporter.disposeChart('chart-s3-treemap');
      dom.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    dom.hidden = false;
    emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s3-treemap');

    var TREEMAP_BRAND_SHADES = {
      APPLE: ['#334155', '#3F4F66', '#475569', '#526075'],
      SAMSUNG: ['#0369A1', '#0275B8', '#0284C7', '#0B6396'],
      HUAWEI: ['#9F1239', '#B91C42', '#BE123C', '#881337'],
      OPPO: ['#047857', '#058762', '#065F46', '#0D9488'],
      VIVO: ['#1D4ED8', '#2563EB', '#1E40AF', '#3B5BDB'],
      XIAOMI: ['#C2410C', '#D45015', '#B45309', '#9A3412'],
      INFINIX: ['#6D28D9', '#7C3AED', '#5B21B6', '#6330C7'],
      PHILIPS: ['#0F766E', '#115E59', '#0E7490', '#134E4A'],
      ACMIC: ['#4338CA', '#4F46E5', '#3730A3', '#312E81']
    };

    var globalMaxQty = 1;
    for (var bi = 0; bi < data.treemapData.length; bi++) {
      var chArr = data.treemapData[bi].children || [];
      for (var ci = 0; ci < chArr.length; ci++) {
        if (chArr[ci].value > globalMaxQty) globalMaxQty = chArr[ci].value;
      }
    }

    function buildLeafNode(c, cIdx, shadeColor) {
      var ratio = globalMaxQty > 0 ? Math.max(0.04, c.value / globalMaxQty) : 0.4;
      var baseSkuSize = 9 + 5 * Math.sqrt(ratio);
      var skuPx = Math.round((cIdx < 3 ? baseSkuSize * 1.1 : baseSkuSize) * 10) / 10;
      var qtyPx = Math.max(8, Math.round((skuPx - 1.5) * 10) / 10);
      return Object.assign({}, c, {
        itemStyle: {
          color: shadeColor,
          borderColor: th.treemapBorder,
          borderWidth: 0.5
        },
        label: {
          show: true,
          overflow: 'truncate',
          ellipsis: '...',
          formatter: function (p) {
            var d = p.data || {};
            return '{sku|' + d.name + '}\n{qty|' + cfg.formatNum(d.value || 0) + ' u}';
          },
          rich: {
            sku: {
              fontSize: skuPx,
              fontWeight: cIdx < 3 ? 800 : 700,
              color: '#FFFFFF',
              lineHeight: Math.ceil(skuPx + 3.5),
              textBorderColor: 'rgba(9,9,11,0.72)',
              textBorderWidth: 1.5,
              textShadowColor: 'rgba(0,0,0,0.6)',
              textShadowBlur: 3,
              fontFamily: 'Plus Jakarta Sans, sans-serif'
            },
            qty: {
              fontSize: qtyPx,
              fontWeight: 600,
              color: 'rgba(255,255,255,0.9)',
              lineHeight: Math.ceil(qtyPx + 3),
              textBorderColor: 'rgba(9,9,11,0.72)',
              textBorderWidth: 1.5,
              textShadowColor: 'rgba(0,0,0,0.6)',
              textShadowBlur: 3,
              fontFamily: 'Plus Jakarta Sans, sans-serif'
            }
          }
        }
      });
    }

    var singleBrand = state.brand !== 'ALL' && data.treemapData.length === 1;
    var seriesNodes = singleBrand
      ? data.treemapData[0].children.map(function (c, cIdx) {
          var shades = TREEMAP_BRAND_SHADES[c.brand] || [th.treemapPalette[cIdx % th.treemapPalette.length]];
          return buildLeafNode(c, cIdx, shades[cIdx % shades.length]);
        })
      : data.treemapData.map(function (bNode, idx) {
          var shades = TREEMAP_BRAND_SHADES[bNode.name] || [th.treemapPalette[idx % th.treemapPalette.length]];
          return {
            name: bNode.name,
            value: bNode.value,
            stockValue: bNode.stockValue,
            sharePct: bNode.sharePct,
            itemStyle: {
              color: shades[0],
              borderColor: th.treemapBorder
            },
            children: (bNode.children || []).map(function (c, cIdx) {
              return buildLeafNode(c, cIdx, shades[cIdx % shades.length]);
            })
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
          var pathParts = (info.treePathInfo || []).slice(1).map(function (n) { return n.name; });
          var title = pathParts.length ? pathParts.join(' / ') : (d.name || '');
          var lines = [
            '<strong>' + cfg.escapeHtml(title) + '</strong>',
            'Stock QTY: <b>' + cfg.formatNum(d.value || 0) + ' unit</b>'
          ];
          if (d.sharePct != null) {
            lines.push('Porsi Stock: <b>' + cfg.formatPct(d.sharePct) + '</b>');
          }
          if (d.cat2) {
            lines.push('Kategori: ' + cfg.escapeHtml(d.cat2));
          }
          if (d.stockValue > 0) {
            lines.push('Est. Nilai: <b>' + cfg.formatIDR(d.stockValue) + '</b>');
          }
          return lines.join('<br/>');
        }
      },
      series: [{
        name: 'Stock SKU 2 (QTY)',
        type: 'treemap',
        roam: false,
        nodeClick: 'zoomToNode',
        left: 2,
        right: 2,
        top: 4,
        bottom: 28,
        breadcrumb: {
          show: true,
          bottom: 0,
          height: 22,
          itemStyle: {
            color: th.breadcrumbBg,
            borderColor: th.axisLine,
            textStyle: { color: th.breadcrumbText, fontSize: 11, fontFamily: 'Plus Jakarta Sans, sans-serif' }
          }
        },
        label: {
          show: true,
          overflow: 'truncate',
          ellipsis: '...',
          formatter: function (p) {
            var d = p.data || {};
            return '{sku|' + d.name + '}\n{qty|' + cfg.formatNum(d.value || 0) + ' u}';
          },
          rich: {
            sku: {
              fontSize: 10.5,
              fontWeight: 700,
              color: '#FFFFFF',
              lineHeight: 14,
              textBorderColor: 'rgba(9,9,11,0.72)',
              textBorderWidth: 1.5,
              textShadowColor: 'rgba(0,0,0,0.6)',
              textShadowBlur: 3,
              fontFamily: 'Plus Jakarta Sans, sans-serif'
            },
            qty: {
              fontSize: 9.5,
              fontWeight: 600,
              color: 'rgba(255,255,255,0.9)',
              lineHeight: 13,
              textBorderColor: 'rgba(9,9,11,0.72)',
              textBorderWidth: 1.5,
              textShadowColor: 'rgba(0,0,0,0.6)',
              textShadowBlur: 3,
              fontFamily: 'Plus Jakarta Sans, sans-serif'
            }
          }
        },
        upperLabel: {
          show: !singleBrand,
          height: 22,
          color: '#FFFFFF',
          fontWeight: 800,
          fontSize: 11,
          textBorderColor: 'rgba(9,9,11,0.72)',
          textBorderWidth: 1.5,
          textShadowColor: 'rgba(0,0,0,0.65)',
          textShadowBlur: 3,
          formatter: function (p) {
            var d = p.data || {};
            return d.name + ' (' + cfg.formatNum(d.value || 0) + ' u)';
          }
        },
        levels: singleBrand
          ? [
              {
                itemStyle: { borderColor: th.treemapBorder, borderWidth: 0.5, gapWidth: 0.5 }
              }
            ]
          : [
              {
                itemStyle: { borderColor: th.treemapBorder, borderWidth: 1.5, gapWidth: 1.5 }
              },
              {
                itemStyle: { borderColor: th.treemapBorder, borderWidth: 1.5, gapWidth: 1.5 }
              },
              {
                itemStyle: { borderColor: th.treemapBorder, borderWidth: 0.5, gapWidth: 0.5 }
              }
            ],
        data: seriesNodes
      }]
    }, true);
  }

  function buildSparklineSvg(values, totalQty, windowLabel, th) {
    var cfg = SPVDash.Config;
    var vals = Array.isArray(values) && values.length ? values : [];
    var w = 72;
    var h = 22;
    var padX = 2;
    var padY = 3;
    var titleText = cfg.escapeHtml((windowLabel || '30 hari') + ': Total ' + cfg.formatNum(totalQty || 0) + ' unit');

    var maxV = 0;
    for (var i = 0; i < vals.length; i++) {
      if (vals[i] > maxV) maxV = vals[i];
    }

    if (!vals.length || maxV <= 0) {
      return '<svg class="spark-svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" role="img" aria-label="' + titleText + '">' +
        '<title>' + titleText + '</title>' +
        '<line x1="2" y1="' + (h - 4) + '" x2="' + (w - 2) + '" y2="' + (h - 4) + '" stroke="' + th.textMuted + '" stroke-opacity="0.35" stroke-width="1.2" stroke-dasharray="2 2"/>' +
        '</svg>';
    }

    var strokeColor = th.accentCyan;
    var fillColor = th.isDark ? 'rgba(56, 189, 248, 0.22)' : 'rgba(3, 105, 161, 0.16)';
    var n = vals.length;
    var innerW = w - padX * 2;
    var innerH = h - padY * 2;
    var pts = [];
    for (var j = 0; j < n; j++) {
      var x = n === 1 ? w / 2 : padX + (j / (n - 1)) * innerW;
      var y = padY + (1 - (vals[j] / maxV)) * innerH;
      pts.push(x.toFixed(1) + ',' + y.toFixed(1));
    }
    var lastX = padX + innerW;
    var lastY = (padY + (1 - (vals[n - 1] / maxV)) * innerH).toFixed(1);
    var areaPts = padX.toFixed(1) + ',' + (h - padY) + ' ' + pts.join(' ') + ' ' + lastX.toFixed(1) + ',' + (h - padY);

    return '<svg class="spark-svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" role="img" aria-label="' + titleText + '">' +
      '<title>' + titleText + '</title>' +
      '<polygon points="' + areaPts + '" fill="' + fillColor + '"/>' +
      '<polyline fill="none" stroke="' + strokeColor + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points="' + pts.join(' ') + '"/>' +
      '<circle cx="' + lastX.toFixed(1) + '" cy="' + lastY + '" r="2" fill="' + th.accentAmber + '"/>' +
      '</svg>';
  }

  // Runrate Panels grouped by full SKU (HP / TABLET / WEARABLE / LAPTOP)
  function renderSingleRunrateCategory(cat) {
    if (!lastData) return;
    var cfg = SPVDash.Config;
    var allRows = lastData.runrateTables[cat] || [];
    var rawQuery = state.searches[cat] || '';
    var q = rawQuery.trim().toUpperCase();

    var matched = q
      ? allRows.filter(function (r) {
          var skuName = r.sku || r.sku2 || '';
          return skuName.toUpperCase().indexOf(q) !== -1 || r.brand.toUpperCase().indexOf(q) !== -1;
        })
      : allRows.slice(0, 10);

    var countBadge = document.getElementById('s3-count-' + cat);
    var clearBtn = document.getElementById('s3-clear-' + cat);
    var tbody = document.getElementById('s3-tbody-' + cat);
    var tableWrap = document.getElementById('s3-table-wrap-' + cat);
    var emptyEl = document.getElementById('s3-empty-' + cat);
    var emptyTitle = emptyEl ? emptyEl.querySelector('.empty-state-title') : null;
    var emptyDesc = emptyEl ? emptyEl.querySelector('.empty-state-desc') : null;

    if (clearBtn) clearBtn.hidden = rawQuery.length === 0;
    if (countBadge) {
      if (q) {
        countBadge.textContent = matched.length + ' / ' + allRows.length + ' hasil';
      } else {
        countBadge.textContent = 'Top ' + Math.min(10, allRows.length) + ' / ' + allRows.length;
      }
    }

    if (!matched.length) {
      tableWrap.hidden = true;
      emptyEl.hidden = false;
      if (q && allRows.length > 0) {
        if (emptyTitle) emptyTitle.textContent = 'SKU tidak ditemukan';
        if (emptyDesc) emptyDesc.textContent = 'Tidak ada SKU ' + cat + ' yang cocok dengan "' + rawQuery.trim() + '".';
      } else {
        if (emptyTitle) emptyTitle.textContent = 'Tidak ada data ' + cat;
        if (emptyDesc) emptyDesc.textContent = 'Filter toko/brand ini tidak memiliki penjualan atau stock ' + cat + '.';
      }
      return;
    }

    tableWrap.hidden = false;
    emptyEl.hidden = true;

    var th = cfg.getChartTheme();
    var winLabel = (lastData && lastData.sparklineWindowLabel) || '30 hari';

    tbody.innerHTML = matched.map(function (r, idx) {
      var skuName = r.sku || r.sku2 || '-';
      var pillClass = 'days-pill--' + r.status;
      var daysLabel = r.daysLeft == null ? '&infin; / No sales' : r.daysLeft.toFixed(1) + ' hr';
      var titleInfo = skuName + ' | Terjual periode: ' + cfg.formatNum(r.qtyPeriod) + ' unit | 30 hr: ' + cfg.formatNum(r.spark30dTotal || 0) + ' u';
      var sparkHtml = buildSparklineSvg(r.spark30d, r.spark30dTotal, winLabel, th);
      return '<tr>' +
        '<td><span class="rank-num' + (!q && idx < 3 ? ' rank-num--top' : '') + '">' + (idx + 1) + '</span></td>' +
        '<td class="sku-cell" title="' + cfg.escapeHtml(titleInfo) + '">' +
        '  <span class="sku-main">' + cfg.escapeHtml(skuName) + '</span>' +
        '  <span class="sku-sub tabular-nums">Jual: ' + cfg.formatNum(r.qtyPeriod) + ' u</span>' +
        '</td>' +
        '<td><span class="brand-tag">' + cfg.escapeHtml(r.brand) + '</span></td>' +
        '<td class="spark-cell">' + sparkHtml + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatNum(r.stock) + '</td>' +
        '<td class="num tabular-nums">' + cfg.formatNum(r.avgDaily, 2) + '</td>' +
        '<td class="num tabular-nums"><span class="days-pill ' + pillClass + '">' + daysLabel + '</span></td>' +
        '</tr>';
    }).join('');
  }

  function renderRunrateTables(data) {
    var cfg = SPVDash.Config;
    var sparkWinEl = document.getElementById('s3-sparkline-window');
    if (sparkWinEl) {
      sparkWinEl.textContent = 'Tren 30 hr: ' + (data.sparklineWindowLabel || '-');
    }
    document.getElementById('s3-runrate-window').textContent = data.runrateWindowLabel || '-';
    cfg.RUNRATE_CATEGORIES.forEach(function (cat) {
      renderSingleRunrateCategory(cat);
    });
  }

  function updateAll() {
    if (!currentDataset) return;
    lastData = SPVDash.DataEngine.getSection3Data(currentDataset, state);
    renderSummaryCards(lastData);
    renderStockTreemap(lastData);
    renderRunrateTables(lastData);
  }

  function refreshTheme() {
    if (lastData) {
      renderStockTreemap(lastData);
      renderRunrateTables(lastData);
    }
  }

  function getFiltersText() {
    var cfg = SPVDash.Config;
    var storeLabel = state.store === 'ALL' ? 'All Stores' : state.store;
    if (currentDataset && state.store !== 'ALL') {
      var found = currentDataset.storeList.find(function (s) { return s.key === state.store; });
      if (found) storeLabel = found.name;
    }
    var brandLabel = state.brand === 'ALL' ? 'All Brands' : state.brand;
    return 'Periode: ' + cfg.formatSelectedMonthsLabel(state.year, state.months) +
      ' | Brand: ' + brandLabel + ' | Toko: ' + storeLabel;
  }

  function bindEvents() {
    var cfg = SPVDash.Config;
    var brSel = document.getElementById('s3-brand');
    var exportBtn = document.getElementById('export-s3-btn');

    brSel.addEventListener('change', function () {
      state.brand = brSel.value;
      updateAll();
    });

    cfg.RUNRATE_CATEGORIES.forEach(function (cat) {
      var searchInput = document.getElementById('s3-search-' + cat);
      var clearBtn = document.getElementById('s3-clear-' + cat);
      if (searchInput) {
        searchInput.addEventListener('input', function () {
          state.searches[cat] = searchInput.value;
          renderSingleRunrateCategory(cat);
        });
      }
      if (clearBtn) {
        clearBtn.addEventListener('click', function () {
          state.searches[cat] = '';
          if (searchInput) {
            searchInput.value = '';
            searchInput.focus();
          }
          renderSingleRunrateCategory(cat);
        });
      }
    });

    exportBtn.addEventListener('click', async function () {
      exportBtn.disabled = true;
      try {
        await SPVDash.Exporter.exportSectionPng(document.getElementById('section-stock'), {
          title: '3. Stock (Treemap SKU 2 & Runrate SKU)',
          filtersText: getFiltersText(),
          updatedText: SPVDash.Config.formatDateTime(currentDataset.meta.uploadedAt),
          fileName: 'SPV-3-Stock-' + state.year + '.png'
        });
        SPVDash.Motion.toast('Export PNG Section 3 berhasil.', 'success');
      } catch (err) {
        SPVDash.Motion.toast(err.message || 'Gagal mengekspor Section 3.', 'error');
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

  SPVDash.Section3 = {
    mount: mount,
    setGlobalFilters: setGlobalFilters,
    refreshTheme: refreshTheme,
    getState: function () { return Object.assign({}, state, { months: state.months.slice() }); },
    getLastData: function () { return lastData; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
