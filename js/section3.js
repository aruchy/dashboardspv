/* ==========================================================================
   SPV Sales & Stock Dashboard - Section 3: Stock Treemap, Runrate & Building Block
   Tab 1: Stock & Runrate (KPIs, Stock Treemap SKU 2, 4 Runrate Panels + 30d Sparklines)
   Tab 2: Building Block (Mixed-brand Tetris/Treemap Bricks of Stocked SKU 2)
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});

  var state = {
    year: null,
    months: [],
    brand: 'ALL',
    store: 'ALL',
    activeTab: 'stock', // 'stock' | 'bblock'
    bblockSortBy: 'contrib',
    bblockSortDir: 'desc',
    searches: {
      HP: '',
      TABLET: '',
      WEARABLE: '',
      LAPTOP: ''
    }
  };

  var VALID_TABS = ['stock', 'bblock'];

  var TAB_CHART_IDS = {
    stock: ['chart-s3-treemap'],
    bblock: ['chart-s3-bblock']
  };

  var TAB_META = {
    stock: {
      label: 'Stock & Runrate',
      btnId: 's3-tab-stock',
      panelId: 's3-panel-stock',
      hint: 'Menampilkan KPI stock, treemap SKU 2 & runrate per kategori'
    },
    bblock: {
      label: 'Building Block',
      btnId: 's3-tab-bblock',
      panelId: 's3-panel-bblock',
      hint: 'Menampilkan kombinasi forecast top 5 type SKU 2 berstok yang disesuaikan ke kekurangan target per brand'
    }
  };

  var BB_PALETTE_DARK = {
    APPLE: { fill: '#475569', bevel: '#CBD5E1', shade: '#1E293B', text: '#FFFFFF' },
    SAMSUNG: { fill: '#0369A1', bevel: '#38BDF8', shade: '#0C4A6E', text: '#FFFFFF' },
    HUAWEI: { fill: '#BE123C', bevel: '#FB7185', shade: '#881337', text: '#FFFFFF' },
    OPPO: { fill: '#047857', bevel: '#34D399', shade: '#064E3B', text: '#FFFFFF' },
    VIVO: { fill: '#1D4ED8', bevel: '#60A5FA', shade: '#1E3A8A', text: '#FFFFFF' },
    XIAOMI: { fill: '#C2410C', bevel: '#F58220', shade: '#7C2D12', text: '#FFFFFF' },
    INFINIX: { fill: '#6D28D9', bevel: '#A78BFA', shade: '#4C1D95', text: '#FFFFFF' }
  };

  var BB_PALETTE_LIGHT = {
    APPLE: { fill: '#1E293B', bevel: '#64748B', shade: '#0F172A', text: '#FFFFFF' },
    SAMSUNG: { fill: '#0369A1', bevel: '#38BDF8', shade: '#075985', text: '#FFFFFF' },
    HUAWEI: { fill: '#BE123C', bevel: '#FB7185', shade: '#9F1239', text: '#FFFFFF' },
    OPPO: { fill: '#0F766E', bevel: '#2DD4BF', shade: '#115E59', text: '#FFFFFF' },
    VIVO: { fill: '#2563EB', bevel: '#60A5FA', shade: '#1D4ED8', text: '#FFFFFF' },
    XIAOMI: { fill: '#C8500A', bevel: '#FB923C', shade: '#9A3412', text: '#FFFFFF' },
    INFINIX: { fill: '#6D28D9', bevel: '#A78BFA', shade: '#5B21B6', text: '#FFFFFF' }
  };

  var BB_FALLBACK_PALETTE = [
    { fill: '#0F766E', bevel: '#2DD4BF', shade: '#134E4A', text: '#FFFFFF' },
    { fill: '#4338CA', bevel: '#818CF8', shade: '#312E81', text: '#FFFFFF' },
    { fill: '#B45309', bevel: '#FBBF24', shade: '#78350F', text: '#FFFFFF' },
    { fill: '#9D174D', bevel: '#F472B6', shade: '#831843', text: '#FFFFFF' }
  ];

  function normalizeTabKey(tabKey) {
    return TAB_META[tabKey] ? tabKey : 'stock';
  }

  function getBrickBrandPalette(brandKey, isDark) {
    var map = isDark ? BB_PALETTE_DARK : BB_PALETTE_LIGHT;
    if (map[brandKey]) return map[brandKey];
    var hash = 0;
    var keyStr = String(brandKey || '');
    for (var i = 0; i < keyStr.length; i++) {
      hash = ((hash << 5) - hash) + keyStr.charCodeAt(i);
      hash |= 0;
    }
    return BB_FALLBACK_PALETTE[Math.abs(hash) % BB_FALLBACK_PALETTE.length];
  }

  var currentDataset = null;
  var lastData = null;
  var lastBblockData = null;
  var lastBblockBox = { w: 0, h: 0 };
  var brickMeasureCtx = null;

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
    var brSel = document.getElementById('s3-brand');
    if (brSel) {
      brSel.innerHTML = '<option value="ALL">All Brands</option>' + brandKeys.map(function (bk) {
        return '<option value="' + cfg.escapeHtml(bk) + '"' + (bk === state.brand ? ' selected' : '') + '>' + cfg.escapeHtml(bk) + '</option>';
      }).join('');
    }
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

  /* ------------------------------------------------------------------------
     Tab 2: Building Block (Squarified Mixed-Brand Brick Board)
     ------------------------------------------------------------------------ */

  function measureBrickText(text, fontSize, fontWeight) {
    var s = String(text == null ? '' : text);
    if (!s) return 0;
    if (!brickMeasureCtx && typeof document !== 'undefined' && document.createElement) {
      try {
        var cvs = document.createElement('canvas');
        if (cvs && typeof cvs.getContext === 'function') {
          brickMeasureCtx = cvs.getContext('2d');
        }
      } catch (e) {}
    }
    if (brickMeasureCtx && typeof brickMeasureCtx.measureText === 'function') {
      brickMeasureCtx.font = (fontWeight || 700) + ' ' + fontSize + 'px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      var w = brickMeasureCtx.measureText(s).width;
      if (Number.isFinite(w) && w > 0) return w;
    }
    return s.length * fontSize * 0.58;
  }

  function truncateTextToWidth(text, fontSize, fontWeight, maxWidth, measureFn) {
    var str = String(text == null ? '' : text).trim();
    if (!str || maxWidth <= 0) return '';
    var measure = typeof measureFn === 'function' ? measureFn : measureBrickText;
    if (measure(str, fontSize, fontWeight) <= maxWidth) return str;
    var ellipsis = '...';
    var ellW = measure(ellipsis, fontSize, fontWeight);
    if (ellW > maxWidth) return '';
    var lo = 1;
    var hi = str.length;
    var best = '';
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      var cand = str.slice(0, mid).trimEnd() + ellipsis;
      if (measure(cand, fontSize, fontWeight) <= maxWidth) {
        best = cand;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best;
  }

  function formatAvgQtyCompact(qty) {
    var n = Number(qty);
    if (!Number.isFinite(n) || n <= 0) return '0';
    if (Math.abs(n - Math.round(n)) < 0.05) {
      return SPVDash.Config.formatNum(n);
    }
    return n.toFixed(1).replace('.', ',');
  }

  function formatBrickQtyLine(brick, innerW) {
    var cfg = SPVDash.Config;
    if (brick.isScaled) {
      return innerW >= 185
        ? cfg.formatNum(brick.forecastQty) + ' u · Stok ' + cfg.formatNum(brick.stock)
        : cfg.formatNum(brick.forecastQty) + ' u';
    }
    if (brick.isStockCapped) {
      return innerW >= 185
        ? cfg.formatNum(brick.forecastQty) + ' u (stok) · avg ' + formatAvgQtyCompact(brick.avgQty3m)
        : cfg.formatNum(brick.forecastQty) + ' u (stok)';
    }
    return innerW >= 175
      ? formatAvgQtyCompact(brick.forecastQty) + ' u/bln · Stok ' + cfg.formatNum(brick.stock)
      : formatAvgQtyCompact(brick.forecastQty) + ' u/bln';
  }

  function computeSquarifiedLayout(items, x, y, width, height) {
    var list = Array.isArray(items) ? items : [];
    if (!list.length || width <= 0 || height <= 0) return [];

    var entries = [];
    var totalVal = 0;
    for (var i = 0; i < list.length; i++) {
      var v = Number(list[i] && list[i].contrib);
      if (Number.isFinite(v) && v > 0) {
        totalVal += v;
        entries.push({ item: list[i], index: i, val: v, area: 0 });
      }
    }
    if (!entries.length || totalVal <= 0) return [];

    entries.sort(function (a, b) { return b.val - a.val || a.index - b.index; });
    var totalArea = width * height;
    for (var j = 0; j < entries.length; j++) {
      entries[j].area = (entries[j].val / totalVal) * totalArea;
    }

    var rx = x;
    var ry = y;
    var rw = width;
    var rh = height;
    var out = new Array(list.length);

    function worstRatio(rowArr, sideLen) {
      if (!rowArr.length || sideLen <= 0) return Infinity;
      var sumA = 0;
      var maxA = 0;
      var minA = Infinity;
      for (var k = 0; k < rowArr.length; k++) {
        var a = rowArr[k].area;
        sumA += a;
        if (a > maxA) maxA = a;
        if (a < minA) minA = a;
      }
      if (minA <= 0 || sumA <= 0) return Infinity;
      var s2 = sideLen * sideLen;
      var sum2 = sumA * sumA;
      return Math.max((s2 * maxA) / sum2, sum2 / (s2 * minA));
    }

    function commitRow(rowArr, isFinal) {
      if (!rowArr.length || rw <= 0 || rh <= 0) return;
      var sumA = 0;
      for (var k = 0; k < rowArr.length; k++) sumA += rowArr[k].area;
      if (sumA <= 0) return;

      if (rw >= rh) {
        var stripW = isFinal ? rw : Math.min(rw, sumA / rh);
        var curY = ry;
        for (var a = 0; a < rowArr.length; a++) {
          var isLastInRow = a === rowArr.length - 1;
          var itemH = isLastInRow ? Math.max(0, (ry + rh) - curY) : (stripW > 0 ? rowArr[a].area / stripW : 0);
          out[rowArr[a].index] = {
            x: rx,
            y: curY,
            w: Math.max(0, stripW),
            h: Math.max(0, itemH),
            item: rowArr[a].item,
            index: rowArr[a].index
          };
          curY += itemH;
        }
        rx += stripW;
        rw = Math.max(0, rw - stripW);
      } else {
        var stripH = isFinal ? rh : Math.min(rh, sumA / rw);
        var curX = rx;
        for (var b = 0; b < rowArr.length; b++) {
          var isLastCol = b === rowArr.length - 1;
          var itemW = isLastCol ? Math.max(0, (rx + rw) - curX) : (stripH > 0 ? rowArr[b].area / stripH : 0);
          out[rowArr[b].index] = {
            x: curX,
            y: ry,
            w: Math.max(0, itemW),
            h: Math.max(0, stripH),
            item: rowArr[b].item,
            index: rowArr[b].index
          };
          curX += itemW;
        }
        ry += stripH;
        rh = Math.max(0, rh - stripH);
      }
    }

    var row = [];
    var idx = 0;
    while (idx < entries.length) {
      var cand = entries[idx];
      var side = Math.min(rw, rh);
      if (!row.length) {
        row.push(cand);
        idx++;
      } else {
        var curW = worstRatio(row, side);
        var nextRow = row.concat([cand]);
        var nextW = worstRatio(nextRow, side);
        if (nextW <= curW) {
          row = nextRow;
          idx++;
        } else {
          commitRow(row, false);
          row = [];
        }
      }
    }
    if (row.length) {
      commitRow(row, true);
    }

    return out.filter(Boolean);
  }

  function computeBrickLabelPlan(brick, bw, bh, measureFn) {
    var cfg = SPVDash.Config;
    var measure = typeof measureFn === 'function' ? measureFn : measureBrickText;
    var padX = bw >= 120 ? 10 : (bw >= 76 ? 7 : 4);
    var padY = bh >= 90 ? 9 : (bh >= 44 ? 6 : 3);
    var innerW = Math.floor(bw - padX * 2);
    var innerH = Math.floor(bh - padY * 2);

    if (!brick || innerW < 24 || innerH < 12) {
      return { tier: 'none', padX: padX, padY: padY, innerW: Math.max(0, innerW), innerH: Math.max(0, innerH), lines: [] };
    }

    var compactVal = cfg.formatCompactIDR(brick.contrib);
    var shortVal = compactVal.replace(/^Rp\s*/, '');
    var skuRaw = String(brick.sku2 || '-');
    var brandRaw = String(brick.brand || '');
    var scaleRef = Math.min(bw, bh);

    function layoutFits(candidates, gap) {
      var yCur = padY;
      var placed = [];
      for (var i = 0; i < candidates.length; i++) {
        var c = candidates[i];
        var txt = truncateTextToWidth(c.raw, c.fontSize, c.fontWeight, innerW, measure);
        if (!txt) return null;
        if (c.minChars && txt.replace(/\.\.\.$/, '').length < c.minChars) return null;
        var lh = Math.ceil(c.fontSize * 1.24);
        if (placed.length > 0) yCur += gap;
        if (yCur + lh > bh - padY + 0.01) return null;
        placed.push({
          text: txt,
          fontSize: c.fontSize,
          fontWeight: c.fontWeight,
          lineHeight: lh,
          colorType: c.colorType,
          yOffset: yCur
        });
        yCur += lh;
      }
      return placed;
    }

    // Tier 3 (full): large bricks show SKU 2 + Qty + Value (plus Brand eyebrow on extra-large bricks)
    if (innerW >= 104 && innerH >= 54) {
      var skuFs = Math.max(11, Math.min(15, Number((9.5 + scaleRef * 0.03).toFixed(1))));
      var metaFs = Math.max(9.5, Math.min(11.5, Number((skuFs - 2).toFixed(1))));
      var valFs = Math.max(11, Math.min(14.5, Number((skuFs - 0.5).toFixed(1))));
      var qtyRaw = formatBrickQtyLine(brick, innerW);

      if (innerW >= 150 && innerH >= 88 && brandRaw) {
        var fullWithBrand = layoutFits([
          { raw: brandRaw, fontSize: 9.5, fontWeight: 800, colorType: 'eyebrow', minChars: 3 },
          { raw: skuRaw, fontSize: skuFs, fontWeight: 800, colorType: 'primary', minChars: 4 },
          { raw: qtyRaw, fontSize: metaFs, fontWeight: 600, colorType: 'muted', minChars: 3 },
          { raw: compactVal, fontSize: valFs, fontWeight: 800, colorType: 'value', minChars: 4 }
        ], 3);
        if (fullWithBrand) {
          return { tier: 'full', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: fullWithBrand };
        }
      }

      var fullNoBrand = layoutFits([
        { raw: skuRaw, fontSize: skuFs, fontWeight: 800, colorType: 'primary', minChars: 4 },
        { raw: qtyRaw, fontSize: metaFs, fontWeight: 600, colorType: 'muted', minChars: 3 },
        { raw: compactVal, fontSize: valFs, fontWeight: 800, colorType: 'value', minChars: 4 }
      ], 2);
      if (fullNoBrand) {
        return { tier: 'full', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: fullNoBrand };
      }
    }

    // Tier 2 (medium): SKU 2 + compact Value
    if (innerW >= 46 && innerH >= 30) {
      var medSkuFs = Math.max(9.5, Math.min(12.5, Number((8.5 + scaleRef * 0.025).toFixed(1))));
      var medValFs = Math.max(9, Math.min(11.5, Number((medSkuFs - 0.5).toFixed(1))));
      var medValCandidate = measure(compactVal, medValFs, 700) <= innerW ? compactVal : shortVal;
      if (measure(medValCandidate, medValFs, 700) <= innerW) {
        var medPlaced = layoutFits([
          { raw: skuRaw, fontSize: medSkuFs, fontWeight: 800, colorType: 'primary', minChars: 3 },
          { raw: medValCandidate, fontSize: medValFs, fontWeight: 700, colorType: 'value', minChars: 3 }
        ], 2);
        if (medPlaced) {
          return { tier: 'medium', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: medPlaced };
        }
      }
    }

    // Tier 1 (compact): single line (SKU 2 name if >= 3 chars fit, else un-truncated short value)
    if (innerW >= 28 && innerH >= 14) {
      var oneFs = Math.max(8.5, Math.min(10.5, Math.floor(innerH * 0.72)));
      if (innerW >= 54) {
        var oneSku = layoutFits([
          { raw: skuRaw, fontSize: oneFs, fontWeight: 700, colorType: 'primary', minChars: 3 }
        ], 0);
        if (oneSku) {
          return { tier: 'compact', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: oneSku };
        }
      }
      if (measure(shortVal, oneFs, 700) <= innerW) {
        var oneVal = layoutFits([
          { raw: shortVal, fontSize: oneFs, fontWeight: 700, colorType: 'value', minChars: 2 }
        ], 0);
        if (oneVal) {
          return { tier: 'compact', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: oneVal };
        }
      }
    }

    return { tier: 'none', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: [] };
  }

  function renderBuildingBlockSummary(bbData, isDark) {
    var cfg = SPVDash.Config;
    var grid = document.getElementById('s3-bb-summary-grid');
    if (!grid) return;

    var summaries = (bbData && bbData.brandSummaries) || [];
    if (!summaries.length) {
      grid.hidden = true;
      grid.innerHTML = '';
      return;
    }

    grid.hidden = false;
    grid.innerHTML = summaries.map(function (bs) {
      var pal = getBrickBrandPalette(bs.brand, isDark);
      var accentColor = isDark ? pal.bevel : pal.fill;
      var pillMod = bs.contribTotal <= 0
        ? 's3-bb-cov-pill--none'
        : (bs.isFullyCovered ? 's3-bb-cov-pill--full' : 's3-bb-cov-pill--partial');
      var pillLabel = bs.contribTotal <= 0
        ? '0.0% · Kosong'
        : (cfg.formatPct(bs.coveragePct) + (bs.isFullyCovered ? ' · Tertutup' : ' · Sebagian'));
      var barPct = Math.max(0, Math.min(100, bs.coveragePct || 0));
      var scaleNoteHtml = bs.isScaled
        ? '<div class="s3-bb-brand-scale-note tabular-nums">Disesuaikan ke kekurangan target (skala ' +
            cfg.escapeHtml(cfg.formatPct(bs.scaleFactor * 100)) + ')</div>'
        : '';

      return '<div class="s3-bb-brand-card" style="--bb-brand-color:' + cfg.escapeHtml(accentColor) + ';">' +
        '<div class="s3-bb-brand-head">' +
        '  <span class="s3-bb-brand-name">' +
        '    <span class="s3-bb-brand-swatch" style="background:' + cfg.escapeHtml(pal.fill) + ';border-color:' + cfg.escapeHtml(pal.bevel) + ';"></span>' +
        '    <span>' + cfg.escapeHtml(bs.brand) + '</span>' +
        '  </span>' +
        '  <span class="s3-bb-cov-pill tabular-nums ' + pillMod + '">' + cfg.escapeHtml(pillLabel) + '</span>' +
        '</div>' +
        '<div class="s3-bb-brand-metrics">' +
        '  <div>' +
        '    <span class="s3-bb-metric-lbl">Kurang Target</span>' +
        '    <span class="s3-bb-metric-val tabular-nums">' + cfg.escapeHtml(cfg.formatCompactIDR(bs.deficit)) + '</span>' +
        '  </div>' +
        '  <div>' +
        '    <span class="s3-bb-metric-lbl">Forecast (' + cfg.formatNum(bs.blockCount) + ' SKU 2)</span>' +
        '    <span class="s3-bb-metric-val tabular-nums">' + cfg.escapeHtml(cfg.formatCompactIDR(bs.contribTotal)) + '</span>' +
        '  </div>' +
        '</div>' +
        '<div class="s3-bb-brand-sub tabular-nums">Target: ' + cfg.escapeHtml(cfg.formatCompactIDR(bs.target)) + ' | Actual: ' + cfg.escapeHtml(cfg.formatCompactIDR(bs.actual)) + '</div>' +
        scaleNoteHtml +
        '<div class="s3-bb-progress-track" aria-hidden="true">' +
        '  <div class="s3-bb-progress-fill" style="width:' + barPct.toFixed(1) + '%;background:' + cfg.escapeHtml(accentColor) + ';"></div>' +
        '</div>' +
        '</div>';
    }).join('');
  }

  function renderBuildingBlockLegend(bbData, isDark) {
    var cfg = SPVDash.Config;
    var legendEl = document.getElementById('s3-bb-legend');
    if (!legendEl) return;

    var bricks = (bbData && bbData.bricks) || [];
    if (!bricks.length) {
      legendEl.hidden = true;
      legendEl.innerHTML = '';
      return;
    }

    var counts = Object.create(null);
    var sums = Object.create(null);
    for (var i = 0; i < bricks.length; i++) {
      var br = bricks[i].brand;
      counts[br] = (counts[br] || 0) + 1;
      sums[br] = (sums[br] || 0) + bricks[i].contrib;
    }

    var orderedBrands = [];
    cfg.SEVEN_BRANDS.forEach(function (bk) {
      if (counts[bk]) orderedBrands.push(bk);
    });
    Object.keys(counts).forEach(function (bk) {
      if (orderedBrands.indexOf(bk) === -1) orderedBrands.push(bk);
    });

    legendEl.hidden = false;
    legendEl.innerHTML = orderedBrands.map(function (bk) {
      var pal = getBrickBrandPalette(bk, isDark);
      return '<span class="s3-bb-legend-item">' +
        '<span class="s3-bb-legend-swatch" style="background:' + cfg.escapeHtml(pal.fill) + ';border-color:' + cfg.escapeHtml(pal.bevel) + ';"></span>' +
        '<span>' + cfg.escapeHtml(bk) + '</span>' +
        '<span class="s3-bb-legend-count tabular-nums">(' + counts[bk] + ' · ' + cfg.escapeHtml(cfg.formatCompactIDR(sums[bk])) + ')</span>' +
        '</span>';
    }).join('');
  }

  function getEmptyStateCopy(emptyReason, priorWindowLabel) {
    if (emptyReason === 'no-target') {
      return {
        title: 'Target tidak tersedia',
        desc: 'Periode dan toko terpilih belum memiliki data target per brand.'
      };
    }
    if (emptyReason === 'all-achieved') {
      return {
        title: 'Semua target brand sudah tercapai',
        desc: 'Tidak ada brand yang kekurangan target pada periode dan toko terpilih.'
      };
    }
    if (emptyReason === 'no-history') {
      return {
        title: 'Data 3 bulan sebelumnya belum tersedia',
        desc: 'Tidak ada histori penjualan 3 bulan kalender sebelum periode terpilih untuk menyusun blok SKU 2.'
      };
    }
    return {
      title: 'Tidak ada SKU 2 berstok yang memenuhi syarat',
      desc: 'Brand yang masih kurang target tidak memiliki SKU 2 dengan stok > 0 dan penjualan pada ' + (priorWindowLabel || '3 bulan sebelumnya') + '.'
    };
  }

  function renderBuildingBlockBoard(bbData) {
    var cfg = SPVDash.Config;
    var th = cfg.getChartTheme();
    var isDark = th.isDark;

    var dom = document.getElementById('chart-s3-bblock');
    var shell = document.getElementById('s3-bb-board-shell');
    var emptyEl = document.getElementById('empty-s3-bblock');
    var emptyTitleEl = document.getElementById('empty-s3-bblock-title');
    var emptyDescEl = document.getElementById('empty-s3-bblock-desc');
    var winChip = document.getElementById('s3-bb-window-chip');
    var totChip = document.getElementById('s3-bb-total-chip');
    var footnoteEl = document.getElementById('s3-bb-footnote');

    var bricks = (bbData && bbData.bricks) || [];
    if (winChip) {
      winChip.textContent = 'Basis 3 bln: ' + ((bbData && bbData.priorWindowLabel) || '-');
    }
    if (totChip) {
      totChip.textContent = bricks.length
        ? cfg.formatNum(bricks.length) + ' blok · ' + cfg.formatCompactIDR(bbData.totalContrib) + ' / ' + cfg.formatCompactIDR(bbData.totalDeficit)
        : '0 blok';
    }

    if (footnoteEl) {
      if (bricks.length) {
        var noteParts = [
          'Kombinasi forecast top 5 type SKU 2 DEVICE berstok per brand kurang target; diskalakan ke kekurangan jika dasar melebihi kekurangan (toleransi +/-5% Target), tanpa skala naik jika dasar di bawah kekurangan.'
        ];
        if (bbData.scaledBrandCount > 0) {
          noteParts.push(bbData.scaledBrandCount + ' brand disesuaikan proporsional.');
        }
        if (bbData.cappedBlockCount > 0) {
          noteParts.push(bbData.cappedBlockCount + ' SKU 2 berdasar stok tersedia.');
        }
        noteParts.push('Brand tercapai tidak ditampilkan.');
        footnoteEl.textContent = noteParts.join(' ');
      } else {
        footnoteEl.textContent = 'Kombinasi forecast mengambil hingga top 5 type SKU 2 DEVICE berstok (> 0) per brand yang masih kekurangan target.';
      }
    }

    if (!bricks.length) {
      SPVDash.Exporter.disposeChart('chart-s3-bblock');
      if (shell) shell.hidden = true;
      if (emptyEl) {
        emptyEl.hidden = false;
        var msg = getEmptyStateCopy(bbData ? bbData.emptyReason : 'no-stocked-candidates', bbData && bbData.priorWindowLabel);
        if (emptyTitleEl) emptyTitleEl.textContent = msg.title;
        if (emptyDescEl) emptyDescEl.textContent = msg.desc;
      }
      return;
    }

    if (shell) shell.hidden = false;
    if (emptyEl) emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s3-bblock');

    var domW = (dom && dom.clientWidth) || 960;
    var domH = (dom && dom.clientHeight) || 470;
    lastBblockBox.w = domW;
    lastBblockBox.h = domH;

    var cachedDimKey = '';
    var cachedRects = [];
    function getRectsForSize(W, H) {
      var wSafe = Number.isFinite(W) && W > 0 ? W : domW;
      var hSafe = Number.isFinite(H) && H > 0 ? H : domH;
      var key = Math.round(wSafe) + 'x' + Math.round(hSafe);
      if (key !== cachedDimKey) {
        cachedDimKey = key;
        cachedRects = computeSquarifiedLayout(bricks, 0, 0, wSafe, hSafe);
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
          var pal = getBrickBrandPalette(d.brand, isDark);
          var swatch = '<span style="display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px;background:' +
            cfg.escapeHtml(pal.fill) + ';border:1px solid ' + cfg.escapeHtml(pal.bevel) + ';vertical-align:middle;"></span>';
          var qtyLabel = d.isScaled
            ? 'Qty Forecast: <b>' + cfg.formatNum(d.forecastQty) + ' unit</b> <i>(skala ' + cfg.formatPct(d.scaleFactor * 100) + ')</i>'
            : (d.isStockCapped
              ? 'Qty Forecast: <b>' + cfg.formatNum(d.forecastQty) + ' unit</b> <i>(dibatasi stok)</i>'
              : 'Qty Forecast: <b>' + formatAvgQtyCompact(d.forecastQty) + ' unit</b> <i>(rata-rata 3 bln)</i>');
          var lines = [
            '<strong>' + cfg.escapeHtml(d.sku2) + '</strong>',
            swatch + 'Brand: <b>' + cfg.escapeHtml(d.brand) + '</b>' + (d.cat2 ? ' (' + cfg.escapeHtml(d.cat2) + ')' : ''),
            'Kontribusi Forecast: <b>' + cfg.formatIDR(d.contrib) + '</b>',
            qtyLabel,
            'Stok Tersedia: <b>' + cfg.formatNum(d.stock) + ' unit</b>',
            'Tutup Kekurangan ' + cfg.escapeHtml(d.brand) + ': <b>' + cfg.formatPct(d.shareOfBrandDeficitPct) + '</b>'
          ];
          return lines.join('<br/>');
        }
      },
      xAxis: { type: 'value', min: 0, max: 1, show: false },
      yAxis: { type: 'value', min: 0, max: 1, show: false },
      grid: { left: 0, right: 0, top: 0, bottom: 0 },
      series: [{
        name: 'Building Block SKU 2',
        type: 'custom',
        coordinateSystem: 'cartesian2d',
        clip: false,
        renderItem: function (params, api) {
          var W = api.getWidth();
          var H = api.getHeight();
          var rects = getRectsForSize(W, H);
          var rect = rects[params.dataIndex];
          if (!rect || rect.w <= 0 || rect.h <= 0) return null;

          var b = rect.item;
          var pal = getBrickBrandPalette(b.brand, isDark);
          var gap = rect.w > 14 && rect.h > 14 ? 2 : (rect.w > 6 && rect.h > 6 ? 1 : 0);
          var bx = rect.x + gap;
          var by = rect.y + gap;
          var bw = Math.max(1, rect.w - gap * 2);
          var bh = Math.max(1, rect.h - gap * 2);
          var radius = Math.min(5, bw / 4, bh / 4);

          var children = [{
            type: 'rect',
            shape: { x: bx, y: by, width: bw, height: bh, r: radius },
            style: { fill: pal.fill },
            emphasis: {
              style: {
                stroke: focusStroke,
                lineWidth: 2,
                shadowBlur: 12,
                shadowColor: focusShadow
              }
            }
          }];

          if (bw >= 8 && bh >= 8) {
            children.push({
              type: 'rect',
              silent: true,
              shape: { x: bx + 1, y: by + 1, width: Math.max(1, bw - 2), height: 2, r: 1 },
              style: { fill: pal.bevel, opacity: 0.68 }
            });
          }
          if (bw >= 8 && bh >= 10) {
            children.push({
              type: 'rect',
              silent: true,
              shape: { x: bx + 1, y: by + bh - 3, width: Math.max(1, bw - 2), height: 2, r: 1 },
              style: { fill: pal.shade, opacity: 0.72 }
            });
          }

          var plan = computeBrickLabelPlan(b, bw, bh, measureBrickText);
          for (var li = 0; li < plan.lines.length; li++) {
            var line = plan.lines[li];
            var textFill = '#FFFFFF';
            if (line.colorType === 'eyebrow') {
              textFill = pal.bevel;
            } else if (line.colorType === 'muted') {
              textFill = 'rgba(255, 255, 255, 0.86)';
            } else if (line.colorType === 'value') {
              textFill = '#F8FAFC';
            }
            children.push({
              type: 'text',
              silent: true,
              style: {
                x: bx + plan.padX,
                y: by + line.yOffset,
                text: line.text,
                fill: textFill,
                font: line.fontWeight + ' ' + line.fontSize + 'px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                align: 'left',
                verticalAlign: 'top',
                width: plan.innerW,
                overflow: 'truncate',
                ellipsis: '...',
                textShadowColor: 'rgba(0, 0, 0, 0.55)',
                textShadowBlur: 2
              }
            });
          }

          return {
            type: 'group',
            children: children
          };
        },
        data: bricks.map(function (b) {
          return {
            value: [0.5, 0.5],
            name: b.sku2,
            brick: b
          };
        })
      }]
    }, true);
  }

  var VALID_BB_SORT_COLS = {
    brand: true,
    sku2: true,
    avgQty3m: true,
    stock: true,
    avgUnitPrice: true,
    forecastQty: true,
    contrib: true
  };

  function normalizeBbSortCol(col) {
    return VALID_BB_SORT_COLS[col] ? col : 'contrib';
  }

  function sortBuildingBlockRows(bricks, sortBy, sortDir) {
    var list = Array.isArray(bricks) ? bricks.slice() : [];
    var col = normalizeBbSortCol(sortBy);
    var mult = sortDir === 'asc' ? 1 : -1;

    return list.sort(function (a, b) {
      var cmp = 0;
      if (col === 'brand' || col === 'sku2') {
        cmp = String(a[col] || '').localeCompare(String(b[col] || ''), 'id');
      } else {
        cmp = (Number(a[col]) || 0) - (Number(b[col]) || 0);
      }
      if (cmp !== 0) return cmp * mult;
      if (b.contrib !== a.contrib) return b.contrib - a.contrib;
      var brandCmp = String(a.brand || '').localeCompare(String(b.brand || ''), 'id');
      if (brandCmp !== 0) return brandCmp;
      return String(a.sku2 || '').localeCompare(String(b.sku2 || ''), 'id');
    });
  }

  function syncBuildingBlockSortHeaders() {
    var headers = document.querySelectorAll('#s3-bb-table th[data-s3-bb-sort]');
    var activeCol = normalizeBbSortCol(state.bblockSortBy);
    var activeDir = state.bblockSortDir === 'asc' ? 'asc' : 'desc';
    for (var i = 0; i < headers.length; i++) {
      var thEl = headers[i];
      var key = thEl.getAttribute('data-s3-bb-sort');
      var isCur = key === activeCol;
      thEl.setAttribute('aria-sort', isCur ? (activeDir === 'asc' ? 'ascending' : 'descending') : 'none');
      var btn = thEl.querySelector('.th-sort-btn');
      if (btn) {
        btn.classList.toggle('is-sorted', isCur);
        btn.dataset.dir = isCur ? activeDir : '';
      }
    }
  }

  function renderBuildingBlockTable(bbData, isDark) {
    var cfg = SPVDash.Config;
    var card = document.getElementById('s3-bb-table-card');
    var tbody = document.getElementById('s3-bb-tbody');
    var tfoot = document.getElementById('s3-bb-tfoot');
    var countEl = document.getElementById('s3-bb-table-count');

    var bricks = (bbData && bbData.bricks) || [];
    syncBuildingBlockSortHeaders();

    if (!bricks.length) {
      if (card) card.hidden = true;
      if (tbody) tbody.innerHTML = '';
      if (tfoot) tfoot.innerHTML = '';
      if (countEl) countEl.textContent = '0 SKU 2';
      return;
    }

    if (card) card.hidden = false;
    var sorted = sortBuildingBlockRows(bricks, state.bblockSortBy, state.bblockSortDir);
    var sumAvgQty = 0;
    var sumStock = 0;
    var sumForecastQty = 0;
    var sumContrib = 0;

    if (tbody) {
      tbody.innerHTML = sorted.map(function (r) {
        var pal = getBrickBrandPalette(r.brand, isDark);
        sumAvgQty += Number(r.avgQty3m) || 0;
        sumStock += Number(r.stock) || 0;
        sumForecastQty += Number(r.forecastQty) || 0;
        sumContrib += Number(r.contrib) || 0;
        var forecastQtyText = r.isScaled
          ? cfg.formatNum(r.forecastQty) + ' u'
          : formatAvgQtyCompact(r.forecastQty) + ' u';

        return '<tr>' +
          '<td><span class="s3-bb-table-brand-cell">' +
          '  <span class="s3-bb-brand-swatch" style="background:' + cfg.escapeHtml(pal.fill) + ';border-color:' + cfg.escapeHtml(pal.bevel) + ';"></span>' +
          '  <span>' + cfg.escapeHtml(r.brand) + '</span>' +
          '</span></td>' +
          '<td class="sku-cell" title="' + cfg.escapeHtml(r.sku2) + '">' + cfg.escapeHtml(r.sku2) + '</td>' +
          '<td class="num tabular-nums">' + cfg.escapeHtml(formatAvgQtyCompact(r.avgQty3m) + ' u/bln') + '</td>' +
          '<td class="num tabular-nums">' + cfg.escapeHtml(cfg.formatNum(r.stock) + ' u') + '</td>' +
          '<td class="num tabular-nums">' + cfg.escapeHtml(cfg.formatIDR(r.avgUnitPrice)) + '</td>' +
          '<td class="num tabular-nums">' + cfg.escapeHtml(forecastQtyText) + '</td>' +
          '<td class="num tabular-nums"><strong>' + cfg.escapeHtml(cfg.formatIDR(r.contrib)) + '</strong></td>' +
          '</tr>';
      }).join('');
    }

    if (tfoot) {
      var allIntegerForecast = sorted.every(function (r) {
        return r.isScaled || Math.abs(r.forecastQty - Math.round(r.forecastQty)) < 0.05;
      });
      var totalForecastText = (allIntegerForecast ? cfg.formatNum(sumForecastQty) : formatAvgQtyCompact(sumForecastQty)) + ' u';
      var weightedAspText = sumForecastQty > 0 ? cfg.formatIDR(sumContrib / sumForecastQty) : '-';
      tfoot.innerHTML = '<tr class="s3-bb-tfoot-row">' +
        '<td>Total</td>' +
        '<td class="tabular-nums">' + cfg.formatNum(sorted.length) + ' SKU 2</td>' +
        '<td class="num tabular-nums">' + cfg.escapeHtml(formatAvgQtyCompact(sumAvgQty) + ' u/bln') + '</td>' +
        '<td class="num tabular-nums">' + cfg.escapeHtml(cfg.formatNum(sumStock) + ' u') + '</td>' +
        '<td class="num tabular-nums">' + cfg.escapeHtml(weightedAspText) + '</td>' +
        '<td class="num tabular-nums">' + cfg.escapeHtml(totalForecastText) + '</td>' +
        '<td class="num tabular-nums">' + cfg.escapeHtml(cfg.formatIDR(sumContrib)) + '</td>' +
        '</tr>';
    }

    if (countEl) {
      countEl.textContent = cfg.formatNum(sorted.length) + ' SKU 2 · ' + cfg.formatCompactIDR(sumContrib);
    }
  }

  function setBuildingBlockSort(col) {
    var safeCol = normalizeBbSortCol(col);
    if (state.bblockSortBy === safeCol) {
      state.bblockSortDir = state.bblockSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.bblockSortBy = safeCol;
      state.bblockSortDir = (safeCol === 'brand' || safeCol === 'sku2') ? 'asc' : 'desc';
    }
    if (lastBblockData) {
      renderBuildingBlockTable(lastBblockData, SPVDash.Config.getChartTheme().isDark);
    } else {
      syncBuildingBlockSortHeaders();
    }
  }

  function renderBuildingBlockSection(bbData) {
    var th = SPVDash.Config.getChartTheme();
    renderBuildingBlockSummary(bbData, th.isDark);
    renderBuildingBlockLegend(bbData, th.isDark);
    renderBuildingBlockBoard(bbData);
    renderBuildingBlockTable(bbData, th.isDark);
  }

  /* ------------------------------------------------------------------------
     Tab Management, Lifecycle & Export
     ------------------------------------------------------------------------ */

  function applyActiveTabUi() {
    var active = normalizeTabKey(state.activeTab);
    state.activeTab = active;
    var hintEl = document.getElementById('s3-cat-tab-hint');
    var brandFilterField = document.getElementById('s3-brand-filter-field');
    var mobileFilterBtn = document.getElementById('s3-mobile-filter-toggle');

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

    var isBblock = active === 'bblock';
    if (brandFilterField) brandFilterField.hidden = isBblock;
    if (mobileFilterBtn) mobileFilterBtn.hidden = isBblock;
  }

  function renderActiveTabContent() {
    var active = normalizeTabKey(state.activeTab);
    if (active === 'bblock') {
      if (lastBblockData) renderBuildingBlockSection(lastBblockData);
    } else if (lastData) {
      renderSummaryCards(lastData);
      renderStockTreemap(lastData);
      renderRunrateTables(lastData);
    }
  }

  function setActiveTab(nextTab, opts) {
    var target = normalizeTabKey(nextTab);
    var changed = target !== state.activeTab;
    state.activeTab = target;
    applyActiveTabUi();

    if (!changed && !(opts && opts.force)) return;
    if (!lastData && !lastBblockData) return;

    var tabChartIds = TAB_CHART_IDS[target] || [];
    if (tabChartIds.length && SPVDash.Exporter && typeof SPVDash.Exporter.resizeCharts === 'function') {
      SPVDash.Exporter.resizeCharts(tabChartIds);
    }
    renderActiveTabContent();

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        if (state.activeTab !== target) return;
        if (tabChartIds.length && SPVDash.Exporter && typeof SPVDash.Exporter.resizeCharts === 'function') {
          SPVDash.Exporter.resizeCharts(tabChartIds);
        }
        if (target === 'bblock' && lastBblockData) {
          var bbDom = document.getElementById('chart-s3-bblock');
          if (bbDom && !bbDom.hidden && bbDom.clientWidth > 0 &&
            (bbDom.clientWidth !== lastBblockBox.w || bbDom.clientHeight !== lastBblockBox.h)) {
            renderBuildingBlockBoard(lastBblockData);
          }
        }
      });
    }
  }

  function onActivate() {
    var active = normalizeTabKey(state.activeTab);
    var tabChartIds = TAB_CHART_IDS[active] || [];
    if (tabChartIds.length && SPVDash.Exporter && typeof SPVDash.Exporter.resizeCharts === 'function') {
      SPVDash.Exporter.resizeCharts(tabChartIds);
    }
    if (active === 'bblock' && lastBblockData) {
      var bbDom = document.getElementById('chart-s3-bblock');
      if (bbDom && !bbDom.hidden && bbDom.clientWidth > 0 &&
        (bbDom.clientWidth !== lastBblockBox.w || bbDom.clientHeight !== lastBblockBox.h)) {
        renderBuildingBlockBoard(lastBblockData);
      }
    }
  }

  function updateAll() {
    if (!currentDataset) return;
    lastData = SPVDash.DataEngine.getSection3Data(currentDataset, state);
    lastBblockData = SPVDash.DataEngine.getSection3BuildingBlockData(currentDataset, state);
    renderActiveTabContent();
  }

  function refreshTheme() {
    renderActiveTabContent();
  }

  function getFiltersText() {
    var cfg = SPVDash.Config;
    var storeLabel = state.store === 'ALL' ? 'All Stores' : state.store;
    if (currentDataset && state.store !== 'ALL') {
      var found = currentDataset.storeList.find(function (s) { return s.key === state.store; });
      if (found) storeLabel = found.name;
    }
    var active = normalizeTabKey(state.activeTab);
    var tabLabel = TAB_META[active].label;
    if (active === 'bblock') {
      return 'Periode: ' + cfg.formatSelectedMonthsLabel(state.year, state.months) +
        ' | Toko: ' + storeLabel + ' | Tab: ' + tabLabel;
    }
    var brandLabel = state.brand === 'ALL' ? 'All Brands' : state.brand;
    return 'Periode: ' + cfg.formatSelectedMonthsLabel(state.year, state.months) +
      ' | Brand: ' + brandLabel + ' | Toko: ' + storeLabel + ' | Tab: ' + tabLabel;
  }

  function bindEvents() {
    var cfg = SPVDash.Config;
    var brSel = document.getElementById('s3-brand');
    var exportBtn = document.getElementById('export-s3-btn');
    var tabList = document.getElementById('s3-cat-tablist');

    if (tabList) {
      tabList.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-s3-tab]') : null;
        if (!btn) return;
        setActiveTab(btn.getAttribute('data-s3-tab'));
      });

      tabList.addEventListener('keydown', function (ev) {
        var key = ev.key;
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
        var tabs = Array.prototype.slice.call(tabList.querySelectorAll('[data-s3-tab]'));
        if (!tabs.length) return;
        var curIdx = tabs.indexOf(document.activeElement);
        if (curIdx === -1) {
          curIdx = tabs.findIndex(function (t) { return t.getAttribute('data-s3-tab') === state.activeTab; });
        }
        var nextIdx = curIdx;
        if (key === 'Home') nextIdx = 0;
        else if (key === 'End') nextIdx = tabs.length - 1;
        else if (key === 'ArrowRight') nextIdx = (curIdx + 1) % tabs.length;
        else if (key === 'ArrowLeft') nextIdx = (curIdx - 1 + tabs.length) % tabs.length;
        ev.preventDefault();
        var nextBtn = tabs[nextIdx];
        if (nextBtn) {
          setActiveTab(nextBtn.getAttribute('data-s3-tab'));
          if (typeof nextBtn.focus === 'function') nextBtn.focus();
        }
      });
    }

    if (brSel) {
      brSel.addEventListener('change', function () {
        state.brand = brSel.value;
        updateAll();
      });
    }

    var bbSortHeaders = document.querySelectorAll('#s3-bb-table th[data-s3-bb-sort]');
    for (var sbi = 0; sbi < bbSortHeaders.length; sbi++) {
      var bbSortBtn = bbSortHeaders[sbi].querySelector('.th-sort-btn') || bbSortHeaders[sbi];
      bbSortBtn.addEventListener('click', function (ev) {
        var th = ev.currentTarget && ev.currentTarget.closest
          ? ev.currentTarget.closest('[data-s3-bb-sort]')
          : null;
        if (!th) return;
        setBuildingBlockSort(th.getAttribute('data-s3-bb-sort'));
      });
    }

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

    if (exportBtn) {
      exportBtn.addEventListener('click', async function () {
        exportBtn.disabled = true;
        try {
          var isBblock = normalizeTabKey(state.activeTab) === 'bblock';
          await SPVDash.Exporter.exportSectionPng(document.getElementById('section-stock'), {
            title: isBblock ? '3. Stock (Building Block SKU 2)' : '3. Stock (Treemap SKU 2 & Runrate SKU)',
            filtersText: getFiltersText(),
            updatedText: SPVDash.Config.formatDateTime(currentDataset.meta.uploadedAt),
            fileName: (isBblock ? 'SPV-3-Building-Block-' : 'SPV-3-Stock-') + state.year + '.png'
          });
          SPVDash.Motion.toast('Export PNG Section 3 berhasil.', 'success');
        } catch (err) {
          SPVDash.Motion.toast(err.message || 'Gagal mengekspor Section 3.', 'error');
        } finally {
          exportBtn.disabled = false;
        }
      });
    }

    var bbResizeTimer = null;
    function scheduleBblockReflow(delay) {
      if (state.activeTab !== 'bblock' || !lastBblockData || !lastBblockData.bricks || !lastBblockData.bricks.length) return;
      if (bbResizeTimer) clearTimeout(bbResizeTimer);
      bbResizeTimer = setTimeout(function () {
        if (state.activeTab !== 'bblock') return;
        var bbDom = document.getElementById('chart-s3-bblock');
        if (!bbDom || bbDom.hidden || bbDom.clientWidth <= 0) return;
        if (bbDom.clientWidth === lastBblockBox.w && bbDom.clientHeight === lastBblockBox.h) return;
        renderBuildingBlockBoard(lastBblockData);
      }, delay);
    }

    root.addEventListener('resize', function () {
      scheduleBblockReflow(160);
    });

    if (typeof ResizeObserver !== 'undefined') {
      var bbContainer = document.getElementById('chart-s3-bblock');
      if (bbContainer) {
        var bbObserver = new ResizeObserver(function () {
          scheduleBblockReflow(120);
        });
        bbObserver.observe(bbContainer);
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
    applyActiveTabUi();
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
    setActiveTab: setActiveTab,
    getActiveTab: function () { return state.activeTab; },
    onActivate: onActivate,
    getState: function () { return Object.assign({}, state, { months: state.months.slice() }); },
    getLastData: function () { return lastData; },
    getLastBuildingBlockData: function () { return lastBblockData; },
    setBuildingBlockSort: setBuildingBlockSort,
    getBuildingBlockSort: function () { return { sortBy: state.bblockSortBy, sortDir: state.bblockSortDir }; },
    _sortBuildingBlockRows: sortBuildingBlockRows,
    _computeSquarifiedLayout: computeSquarifiedLayout,
    _computeBrickLabelPlan: computeBrickLabelPlan
  };
})(typeof window !== 'undefined' ? window : globalThis);
