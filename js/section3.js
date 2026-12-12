/* ==========================================================================
   SPV Sales & Stock Dashboard - Section 3: Total Available Stock, Runrate & Building Block
   Tab 1: Stock & Runrate (KPIs, Total Available Stock Bricks, 4 Runrate Panels + 30d Sparklines)
   Tab 2: Building Block (Mixed-brand Bricks of Stocked SKU 2, 90-day basis)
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
      hint: 'Menampilkan KPI stock, Total Available Stock & runrate per kategori'
    },
    bblock: {
      label: 'Building Block',
      btnId: 's3-tab-bblock',
      panelId: 's3-panel-bblock',
      hint: 'Menampilkan kombinasi forecast SKU 2 berstok disesuaikan ke kekurangan target per brand (All Brands: top 5 per brand; satu brand: top 10 kontribusi DEVICE periode terpilih)'
    }
  };

  function normalizeTabKey(tabKey) {
    return TAB_META[tabKey] ? tabKey : 'stock';
  }

  function getBrickBrandPalette(brandKey, isDark) {
    return SPVDash.BrickBoard.getBrandPalette(brandKey, isDark);
  }

  var currentDataset = null;
  var lastData = null;
  var lastBblockData = null;
  var lastStockBoardBox = { w: 0, h: 0 };
  var lastBblockBox = { w: 0, h: 0 };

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

  function renderStockBrandLegend(stockBricks, isDark) {
    var cfg = SPVDash.Config;
    var legendEl = document.getElementById('s3-stock-legend');
    if (!legendEl) return;

    if (!stockBricks || !stockBricks.length) {
      legendEl.hidden = true;
      legendEl.innerHTML = '';
      return;
    }

    var counts = Object.create(null);
    var sums = Object.create(null);
    for (var i = 0; i < stockBricks.length; i++) {
      var br = stockBricks[i].brand || 'LAINNYA';
      counts[br] = (counts[br] || 0) + 1;
      sums[br] = (sums[br] || 0) + (Number(stockBricks[i].value) || 0);
    }

    var orderedBrands = Object.keys(sums).sort(function (a, b) {
      return sums[b] - sums[a] || a.localeCompare(b, 'id');
    });

    legendEl.hidden = false;
    legendEl.innerHTML = orderedBrands.map(function (bk) {
      var pal = getBrickBrandPalette(bk, isDark);
      return '<span class="s3-bb-legend-item">' +
        '<span class="s3-bb-legend-swatch" style="background:' + cfg.escapeHtml(pal.fill) + ';border-color:' + cfg.escapeHtml(pal.bevel) + ';"></span>' +
        '<span>' + cfg.escapeHtml(bk) + '</span>' +
        '<span class="s3-bb-legend-count tabular-nums">(' + cfg.formatNum(counts[bk]) + ' · ' + cfg.formatNum(sums[bk]) + ' u)</span>' +
        '</span>';
    }).join('');
  }

  function computeStockBrickLabelPlan(brick, bw, bh, measureFn, opts) {
    var cfg = SPVDash.Config;
    var bb = SPVDash.BrickBoard;
    var measure = typeof measureFn === 'function' ? measureFn : bb.measureText;
    var padX = bw >= 120 ? 10 : (bw >= 76 ? 7 : 4);
    var padY = bh >= 90 ? 9 : (bh >= 44 ? 6 : 3);
    var innerW = Math.floor(bw - padX * 2);
    var innerH = Math.floor(bh - padY * 2);

    if (!brick || innerW < 24 || innerH < 12) {
      return { tier: 'none', padX: padX, padY: padY, innerW: Math.max(0, innerW), innerH: Math.max(0, innerH), lines: [] };
    }

    var skuRaw = String(brick.name || '-');
    var brandRaw = String(brick.brand || '');
    var unitFull = cfg.formatNum(brick.value || 0) + ' unit';
    var unitShort = cfg.formatNum(brick.value || 0) + ' u';
    var pctText = cfg.formatPct(brick.sharePct || 0);
    var qtyShareText = unitFull + ' (' + pctText + ')';
    var estValText = brick.stockValue > 0 ? cfg.formatCompactIDR(brick.stockValue) : '';
    var scaleRef = Math.min(bw, bh);

    if (innerW >= 104 && innerH >= 54) {
      var skuFs = Math.max(11, Math.min(15, Number((9.5 + scaleRef * 0.03).toFixed(1))));
      var metaFs = Math.max(9.5, Math.min(11.5, Number((skuFs - 2).toFixed(1))));
      var valFs = Math.max(11, Math.min(14.5, Number((skuFs - 0.5).toFixed(1))));

      if (innerW >= 150 && innerH >= 88) {
        var xlCandidates = [];
        if (brandRaw && !(opts && opts.hideBrandEyebrow)) {
          xlCandidates.push({ raw: brandRaw, fontSize: 9.5, fontWeight: 800, colorType: 'eyebrow', minChars: 3 });
        }
        xlCandidates.push(
          { raw: skuRaw, fontSize: skuFs, fontWeight: 800, colorType: 'primary', minChars: 4 },
          { raw: qtyShareText, fontSize: metaFs, fontWeight: 700, colorType: 'value', minChars: 3 }
        );
        if (estValText) {
          xlCandidates.push({ raw: estValText, fontSize: metaFs, fontWeight: 600, colorType: 'muted', minChars: 3 });
        }
        var xlPlaced = bb.layoutLines(xlCandidates, 3, padY, innerW, bh, measure);
        if (xlPlaced) {
          return { tier: 'full', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: xlPlaced };
        }
      }

      var fullPlaced = bb.layoutLines([
        { raw: skuRaw, fontSize: skuFs, fontWeight: 800, colorType: 'primary', minChars: 4 },
        { raw: unitFull, fontSize: valFs, fontWeight: 800, colorType: 'value', minChars: 3 },
        { raw: pctText, fontSize: metaFs, fontWeight: 600, colorType: 'muted', minChars: 3 }
      ], 2, padY, innerW, bh, measure);
      if (fullPlaced) {
        return { tier: 'full', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: fullPlaced };
      }
    }

    if (innerW >= 46 && innerH >= 30) {
      var medSkuFs = Math.max(9.5, Math.min(12.5, Number((8.5 + scaleRef * 0.025).toFixed(1))));
      var medValFs = Math.max(9, Math.min(11.5, Number((medSkuFs - 0.5).toFixed(1))));
      var medQtyCandidate = measure(unitFull, medValFs, 700) <= innerW ? unitFull : unitShort;
      if (measure(medQtyCandidate, medValFs, 700) <= innerW) {
        var medPlaced = bb.layoutLines([
          { raw: skuRaw, fontSize: medSkuFs, fontWeight: 800, colorType: 'primary', minChars: 3 },
          { raw: medQtyCandidate, fontSize: medValFs, fontWeight: 700, colorType: 'value', minChars: 2 }
        ], 2, padY, innerW, bh, measure);
        if (medPlaced) {
          return { tier: 'medium', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: medPlaced };
        }
      }
    }

    if (innerW >= 24 && innerH >= 14) {
      var oneFs = Math.max(8.5, Math.min(10.5, Math.floor(innerH * 0.72)));
      if (innerW >= 54) {
        var oneSku = bb.layoutLines([
          { raw: skuRaw, fontSize: oneFs, fontWeight: 700, colorType: 'primary', minChars: 3 }
        ], 0, padY, innerW, bh, measure);
        if (oneSku) {
          return { tier: 'compact', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: oneSku };
        }
      }
      if (measure(unitShort, oneFs, 700) <= innerW) {
        var oneVal = bb.layoutLines([
          { raw: unitShort, fontSize: oneFs, fontWeight: 700, colorType: 'value', minChars: 2 }
        ], 0, padY, innerW, bh, measure);
        if (oneVal) {
          return { tier: 'compact', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: oneVal };
        }
      }
    }

    return { tier: 'none', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: [] };
  }

  function normalizeStockBrandGroups(brandNodes) {
    var list = Array.isArray(brandNodes) ? brandNodes : [];
    var groups = [];
    for (var bi = 0; bi < list.length; bi++) {
      var bNode = list[bi];
      if (!bNode || !(Number(bNode.value) > 0)) continue;
      var rawChildren = Array.isArray(bNode.children) ? bNode.children : [];
      var validChildren = [];
      for (var ci = 0; ci < rawChildren.length; ci++) {
        var ch = rawChildren[ci];
        if (ch && Number(ch.value) > 0) validChildren.push(ch);
      }
      if (!validChildren.length) continue;
      validChildren.sort(function (a, b) {
        return b.value - a.value || (b.stockValue || 0) - (a.stockValue || 0) ||
          String(a.name || '').localeCompare(String(b.name || ''), 'id');
      });
      groups.push({
        name: bNode.name || 'LAINNYA',
        value: Number(bNode.value) || 0,
        stockValue: Number(bNode.stockValue) || 0,
        sharePct: bNode.sharePct,
        children: validChildren
      });
    }
    groups.sort(function (a, b) {
      return b.value - a.value || (b.stockValue || 0) - (a.stockValue || 0) ||
        String(a.name || '').localeCompare(String(b.name || ''), 'id');
    });
    return groups;
  }

  function computeGroupedStockLayout(brandNodes, width, height, measureFn) {
    var cfg = SPVDash.Config;
    var bb = SPVDash.BrickBoard;
    var measure = typeof measureFn === 'function' ? measureFn : bb.measureText;
    var groups = normalizeStockBrandGroups(brandNodes);
    if (!groups.length || width <= 0 || height <= 0) {
      return { regions: [], brickRects: [] };
    }

    var outerRects = bb.computeSquarifiedLayout(groups, 0, 0, width, height, function (g) {
      return g.value;
    });

    var regions = [];
    var brickRects = [];

    for (var ri = 0; ri < outerRects.length; ri++) {
      var or = outerRects[ri];
      if (!or || or.w <= 0 || or.h <= 0) continue;
      var grp = or.item;
      var w = or.w;
      var h = or.h;
      var rGap = (w >= 32 && h >= 32) ? 2.5 : ((w >= 12 && h >= 12) ? 1 : 0);
      var rx = or.x + rGap;
      var ry = or.y + rGap;
      var rw = Math.max(1, w - rGap * 2);
      var rh = Math.max(1, h - rGap * 2);

      var headerH = 0;
      var headerFs = 0;
      if (rw >= 72 && rh >= 56) {
        headerH = 22;
        headerFs = 10.5;
      } else if (rw >= 44 && rh >= 36) {
        headerH = 16;
        headerFs = 9;
      }

      var headerPadX = rw >= 90 ? 7 : 4;
      var headerInnerW = Math.floor(rw - headerPadX * 2);
      var headerText = '';

      if (headerH > 0 && headerInnerW >= 18) {
        var fullHeader = grp.name + ' \u00b7 ' + cfg.formatNum(grp.value) + ' u (' + cfg.formatPct(grp.sharePct || 0) + ')';
        var medHeader = grp.name + ' \u00b7 ' + cfg.formatNum(grp.value) + ' u';
        if (measure(fullHeader, headerFs, 800) <= headerInnerW) {
          headerText = fullHeader;
        } else if (measure(medHeader, headerFs, 800) <= headerInnerW) {
          headerText = medHeader;
        } else {
          var truncName = bb.truncateTextToWidth(grp.name, headerFs, 800, headerInnerW, measure);
          if (truncName && truncName.replace(/\.\.\.$/, '').length >= 2) {
            headerText = truncName;
          } else {
            headerH = 0;
            headerFs = 0;
          }
        }
      } else {
        headerH = 0;
        headerFs = 0;
      }

      var innerPad = (rw >= 40 && rh >= 40) ? 2 : ((rw >= 16 && rh >= 16) ? 1 : 0);
      var contentX = rx + innerPad;
      var contentY = ry + (headerH > 0 ? headerH + 1 : innerPad);
      var contentW = Math.max(1, rw - innerPad * 2);
      var contentH = Math.max(1, rh - (headerH > 0 ? headerH + 1 + innerPad : innerPad * 2));

      regions.push({
        x: or.x,
        y: or.y,
        w: w,
        h: h,
        rx: rx,
        ry: ry,
        rw: rw,
        rh: rh,
        headerH: headerH,
        headerFs: headerFs,
        headerPadX: headerPadX,
        headerInnerW: headerInnerW,
        headerText: headerText,
        contentX: contentX,
        contentY: contentY,
        contentW: contentW,
        contentH: contentH,
        brand: grp.name,
        value: grp.value,
        stockValue: grp.stockValue,
        sharePct: grp.sharePct,
        skuCount: grp.children.length
      });

      var childRects = bb.computeSquarifiedLayout(
        grp.children,
        contentX,
        contentY,
        contentW,
        contentH,
        function (c) { return c.value; }
      );
      for (var ci2 = 0; ci2 < childRects.length; ci2++) {
        var cr = childRects[ci2];
        if (!cr) continue;
        cr.hasRegionHeader = headerH > 0;
        cr.regionBrand = grp.name;
        brickRects.push(cr);
      }
    }

    return { regions: regions, brickRects: brickRects };
  }

  function buildBrandRegionGroup(reg, pal, isDark, focusStroke) {
    var radius = Math.min(6, reg.rw / 4, reg.rh / 4);
    var regionFill = isDark ? 'rgba(6, 14, 28, 0.88)' : 'rgba(226, 236, 248, 0.92)';
    var regionStroke = isDark ? pal.bevel : pal.fill;
    var strokeWidth = (reg.rw >= 24 && reg.rh >= 24) ? 1.2 : 0.8;

    var children = [{
      type: 'rect',
      shape: { x: reg.rx, y: reg.ry, width: reg.rw, height: reg.rh, r: radius },
      style: {
        fill: regionFill,
        stroke: regionStroke,
        lineWidth: strokeWidth
      },
      emphasis: {
        style: {
          stroke: focusStroke,
          lineWidth: 1.8
        }
      }
    }];

    if (reg.headerH > 0 && reg.headerText) {
      children.push({
        type: 'rect',
        shape: {
          x: reg.rx,
          y: reg.ry,
          width: reg.rw,
          height: reg.headerH,
          r: [radius, radius, 0, 0]
        },
        style: { fill: pal.shade }
      });
      children.push({
        type: 'rect',
        silent: true,
        shape: {
          x: reg.rx + 1,
          y: reg.ry + reg.headerH - 1,
          width: Math.max(1, reg.rw - 2),
          height: 1
        },
        style: { fill: pal.bevel, opacity: 0.55 }
      });
      children.push({
        type: 'text',
        silent: true,
        style: {
          x: reg.rx + reg.headerPadX,
          y: reg.ry + Math.round((reg.headerH - reg.headerFs) / 2),
          text: reg.headerText,
          fill: '#FFFFFF',
          font: '800 ' + reg.headerFs + 'px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          align: 'left',
          verticalAlign: 'top',
          width: reg.headerInnerW,
          overflow: 'truncate',
          ellipsis: '...',
          textShadowColor: 'rgba(0, 0, 0, 0.45)',
          textShadowBlur: 2
        }
      });
    }

    return {
      type: 'group',
      children: children
    };
  }

  // Revision 19: Total Available Stock grouped per Brand in Building Block bricks style (respects Brand + Store filters)
  function renderStockTreemap(data) {
    var cfg = SPVDash.Config;
    var bb = SPVDash.BrickBoard;
    var th = cfg.getChartTheme();
    var isDark = th.isDark;
    var dom = document.getElementById('chart-s3-treemap');
    var shell = document.getElementById('s3-stock-board-shell');
    var emptyEl = document.getElementById('empty-s3-treemap');
    var totalChip = document.getElementById('s3-treemap-chip');

    if (totalChip) {
      totalChip.textContent = cfg.formatNum(data.totalStockUnits) + ' unit · ' + cfg.formatNum(data.distinctSku2Count) + ' SKU 2';
    }

    var brandGroups = normalizeStockBrandGroups((data && data.treemapData) || []);
    var stockBricks = [];
    for (var bi = 0; bi < brandGroups.length; bi++) {
      var chArr = brandGroups[bi].children;
      for (var ci = 0; ci < chArr.length; ci++) {
        stockBricks.push(chArr[ci]);
      }
    }

    renderStockBrandLegend(stockBricks, isDark);

    if (!brandGroups.length || !stockBricks.length || data.totalStockUnits <= 0) {
      SPVDash.Exporter.disposeChart('chart-s3-treemap');
      if (shell) shell.hidden = true;
      if (dom) dom.hidden = true;
      if (emptyEl) emptyEl.hidden = false;
      return;
    }

    if (shell) shell.hidden = false;
    if (dom) dom.hidden = false;
    if (emptyEl) emptyEl.hidden = true;
    var chart = SPVDash.Exporter.getOrInitChart(dom, 'chart-s3-treemap');

    var domW = (dom && dom.clientWidth) || 960;
    var domH = (dom && dom.clientHeight) || 420;
    lastStockBoardBox.w = domW;
    lastStockBoardBox.h = domH;

    var cachedDimKey = '';
    var cachedLayout = { regions: [], brickRects: [] };
    function getStockLayoutForSize(W, H) {
      var wSafe = Number.isFinite(W) && W > 0 ? W : domW;
      var hSafe = Number.isFinite(H) && H > 0 ? H : domH;
      var key = Math.round(wSafe) + 'x' + Math.round(hSafe);
      if (key !== cachedDimKey) {
        cachedDimKey = key;
        cachedLayout = computeGroupedStockLayout(brandGroups, wSafe, hSafe, bb.measureText);
      }
      return cachedLayout;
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
          var brickData = (p && p.data && p.data.brick) || null;
          if (brickData) {
            var pal = getBrickBrandPalette(brickData.brand, isDark);
            var swatch = '<span style="display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px;background:' +
              cfg.escapeHtml(pal.fill) + ';border:1px solid ' + cfg.escapeHtml(pal.bevel) + ';vertical-align:middle;"></span>';
            var lines = [
              '<strong>' + cfg.escapeHtml(brickData.name) + '</strong>',
              swatch + 'Brand: <b>' + cfg.escapeHtml(brickData.brand) + '</b>' + (brickData.cat2 ? ' (' + cfg.escapeHtml(brickData.cat2) + ')' : ''),
              'Available Stock: <b>' + cfg.formatNum(brickData.value || 0) + ' unit</b>'
            ];
            if (brickData.sharePct != null) {
              lines.push('Porsi Stock: <b>' + cfg.formatPct(brickData.sharePct) + '</b>');
            }
            if (brickData.stockValue > 0) {
              lines.push('Est. Nilai: <b>' + cfg.formatIDR(brickData.stockValue) + '</b>');
            }
            return lines.join('<br/>');
          }

          var regData = (p && p.data && p.data.region) || null;
          if (!regData) return '';
          var regPal = getBrickBrandPalette(regData.name, isDark);
          var regSwatch = '<span style="display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px;background:' +
            cfg.escapeHtml(regPal.fill) + ';border:1px solid ' + cfg.escapeHtml(regPal.bevel) + ';vertical-align:middle;"></span>';
          var regLines = [
            regSwatch + '<strong>Brand: ' + cfg.escapeHtml(regData.name) + '</strong>',
            'Total Available Stock: <b>' + cfg.formatNum(regData.value || 0) + ' unit</b>'
          ];
          if (regData.sharePct != null) {
            regLines.push('Porsi Stock: <b>' + cfg.formatPct(regData.sharePct) + '</b>');
          }
          regLines.push('Jumlah SKU 2: <b>' + cfg.formatNum(regData.children ? regData.children.length : 0) + '</b>');
          if (regData.stockValue > 0) {
            regLines.push('Est. Nilai: <b>' + cfg.formatIDR(regData.stockValue) + '</b>');
          }
          return regLines.join('<br/>');
        }
      },
      xAxis: { type: 'value', min: 0, max: 1, show: false },
      yAxis: { type: 'value', min: 0, max: 1, show: false },
      grid: { left: 0, right: 0, top: 0, bottom: 0 },
      series: [{
        name: 'Brand Region',
        type: 'custom',
        coordinateSystem: 'cartesian2d',
        z: 1,
        clip: false,
        renderItem: function (params, api) {
          var W = api.getWidth();
          var H = api.getHeight();
          var layout = getStockLayoutForSize(W, H);
          var reg = layout.regions[params.dataIndex];
          if (!reg || reg.rw <= 0 || reg.rh <= 0) return null;
          var pal = getBrickBrandPalette(reg.brand, isDark);
          return buildBrandRegionGroup(reg, pal, isDark, focusStroke);
        },
        data: brandGroups.map(function (g) {
          return {
            value: [0.5, 0.5],
            name: g.name,
            region: g
          };
        })
      }, {
        name: 'Total Available Stock',
        type: 'custom',
        coordinateSystem: 'cartesian2d',
        z: 2,
        clip: false,
        renderItem: function (params, api) {
          var W = api.getWidth();
          var H = api.getHeight();
          var layout = getStockLayoutForSize(W, H);
          var rect = layout.brickRects[params.dataIndex];
          if (!rect || rect.w <= 0 || rect.h <= 0) return null;

          var b = rect.item;
          var pal = getBrickBrandPalette(b.brand, isDark);
          var gap = rect.w > 14 && rect.h > 14 ? 2 : (rect.w > 6 && rect.h > 6 ? 1 : 0);
          var bw = Math.max(1, rect.w - gap * 2);
          var bh = Math.max(1, rect.h - gap * 2);
          var plan = computeStockBrickLabelPlan(b, bw, bh, bb.measureText, {
            hideBrandEyebrow: Boolean(rect.hasRegionHeader)
          });
          return bb.buildBrickGroup(rect, pal, plan, focusStroke, focusShadow);
        },
        data: stockBricks.map(function (b) {
          return {
            value: [0.5, 0.5],
            name: b.name,
            brick: b
          };
        })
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
    var fQtyText = cfg.formatNum(brick.forecastQty);
    if (brick.isScaled) {
      return innerW >= 185
        ? fQtyText + ' u · Stok ' + cfg.formatNum(brick.stock)
        : fQtyText + ' u';
    }
    if (brick.isStockCapped) {
      return innerW >= 185
        ? fQtyText + ' u (stok) · avg ' + formatAvgQtyCompact(brick.avgQty3m)
        : fQtyText + ' u (stok)';
    }
    return innerW >= 175
      ? fQtyText + ' u · Stok ' + cfg.formatNum(brick.stock)
      : fQtyText + ' u';
  }

  function computeSquarifiedLayout(items, x, y, width, height) {
    return SPVDash.BrickBoard.computeSquarifiedLayout(items, x, y, width, height);
  }

  function computeBrickLabelPlan(brick, bw, bh, measureFn) {
    var cfg = SPVDash.Config;
    var bb = SPVDash.BrickBoard;
    var measure = typeof measureFn === 'function' ? measureFn : bb.measureText;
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

    // Tier 3 (full): large bricks show SKU 2 + Qty + Value (plus Brand eyebrow on extra-large bricks)
    if (innerW >= 104 && innerH >= 54) {
      var skuFs = Math.max(11, Math.min(15, Number((9.5 + scaleRef * 0.03).toFixed(1))));
      var metaFs = Math.max(9.5, Math.min(11.5, Number((skuFs - 2).toFixed(1))));
      var valFs = Math.max(11, Math.min(14.5, Number((skuFs - 0.5).toFixed(1))));
      var qtyRaw = formatBrickQtyLine(brick, innerW);

      if (innerW >= 150 && innerH >= 88 && brandRaw) {
        var fullWithBrand = bb.layoutLines([
          { raw: brandRaw, fontSize: 9.5, fontWeight: 800, colorType: 'eyebrow', minChars: 3 },
          { raw: skuRaw, fontSize: skuFs, fontWeight: 800, colorType: 'primary', minChars: 4 },
          { raw: qtyRaw, fontSize: metaFs, fontWeight: 600, colorType: 'muted', minChars: 3 },
          { raw: compactVal, fontSize: valFs, fontWeight: 800, colorType: 'value', minChars: 4 }
        ], 3, padY, innerW, bh, measure);
        if (fullWithBrand) {
          return { tier: 'full', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: fullWithBrand };
        }
      }

      var fullNoBrand = bb.layoutLines([
        { raw: skuRaw, fontSize: skuFs, fontWeight: 800, colorType: 'primary', minChars: 4 },
        { raw: qtyRaw, fontSize: metaFs, fontWeight: 600, colorType: 'muted', minChars: 3 },
        { raw: compactVal, fontSize: valFs, fontWeight: 800, colorType: 'value', minChars: 4 }
      ], 2, padY, innerW, bh, measure);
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
        var medPlaced = bb.layoutLines([
          { raw: skuRaw, fontSize: medSkuFs, fontWeight: 800, colorType: 'primary', minChars: 3 },
          { raw: medValCandidate, fontSize: medValFs, fontWeight: 700, colorType: 'value', minChars: 3 }
        ], 2, padY, innerW, bh, measure);
        if (medPlaced) {
          return { tier: 'medium', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: medPlaced };
        }
      }
    }

    // Tier 1 (compact): single line (SKU 2 name if >= 3 chars fit, else un-truncated short value)
    if (innerW >= 28 && innerH >= 14) {
      var oneFs = Math.max(8.5, Math.min(10.5, Math.floor(innerH * 0.72)));
      if (innerW >= 54) {
        var oneSku = bb.layoutLines([
          { raw: skuRaw, fontSize: oneFs, fontWeight: 700, colorType: 'primary', minChars: 3 }
        ], 0, padY, innerW, bh, measure);
        if (oneSku) {
          return { tier: 'compact', padX: padX, padY: padY, innerW: innerW, innerH: innerH, lines: oneSku };
        }
      }
      if (measure(shortVal, oneFs, 700) <= innerW) {
        var oneVal = bb.layoutLines([
          { raw: shortVal, fontSize: oneFs, fontWeight: 700, colorType: 'value', minChars: 2 }
        ], 0, padY, innerW, bh, measure);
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
        title: 'Data 90 hari sebelumnya belum tersedia',
        desc: 'Tidak ada data penjualan dalam jendela 90 hari sebelum periode terpilih untuk menyusun blok SKU 2.'
      };
    }
    return {
      title: 'Tidak ada SKU 2 berstok yang memenuhi syarat',
      desc: 'Brand yang masih kurang target tidak memiliki SKU 2 dengan stok > 0 dan penjualan pada ' + (priorWindowLabel || '90 hari sebelumnya') + '.'
    };
  }

  function renderBuildingBlockBoard(bbData) {
    var cfg = SPVDash.Config;
    var bb = SPVDash.BrickBoard;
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
      winChip.textContent = 'Basis 90 hari: ' + ((bbData && bbData.priorWindowLabel) || '-');
    }
    if (totChip) {
      totChip.textContent = bricks.length
        ? cfg.formatNum(bricks.length) + ' blok · ' + cfg.formatCompactIDR(bbData.totalContrib) + ' / ' + cfg.formatCompactIDR(bbData.totalDeficit)
        : '0 blok';
    }

    if (footnoteEl) {
      if (bricks.length) {
        var noteParts = [
          bbData.isMonobrand
            ? 'Mode satu brand (' + (bbData.brandKey || 'brand terpilih') + '): kandidat adalah ' + cfg.formatNum(bbData.topN) + ' SKU 2 kontribusi Net DEVICE terbesar pada periode terpilih (tahun, bulan, dan toko mengikuti Filter Global) yang masih berstok (> 0); qty forecast memakai rata-rata penjualan 90 hari sebelumnya dan diskalakan ke kekurangan target bila dasar melebihi kekurangan (toleransi +/-5% Target), tanpa skala naik bila dasar di bawah kekurangan.'
            : 'Kombinasi forecast top 5 type SKU 2 DEVICE berstok per brand kurang target (basis penjualan 90 hari sebelumnya); diskalakan ke kekurangan jika dasar melebihi kekurangan (toleransi +/-5% Target), tanpa skala naik jika dasar di bawah kekurangan.'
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
        footnoteEl.textContent = bbData && bbData.isMonobrand
          ? 'Mode satu brand (' + ((bbData && bbData.brandKey) || 'brand terpilih') + '): mengambil hingga ' + cfg.formatNum((bbData && bbData.topN) || 10) + ' SKU 2 DEVICE dengan kontribusi Net terbesar pada periode terpilih (tahun, bulan, dan toko mengikuti Filter Global) yang masih berstok (> 0).'
          : 'Kombinasi forecast mengambil hingga top 5 type SKU 2 DEVICE berstok (> 0) berdasarkan penjualan 90 hari sebelumnya per brand yang masih kekurangan target.';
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
              : 'Qty Forecast: <b>' + cfg.formatNum(d.forecastQty) + ' unit</b> <i>(basis 90 hari)</i>');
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
          var bw = Math.max(1, rect.w - gap * 2);
          var bh = Math.max(1, rect.h - gap * 2);
          var plan = computeBrickLabelPlan(b, bw, bh, bb.measureText);
          return bb.buildBrickGroup(rect, pal, plan, focusStroke, focusShadow);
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
        var forecastQtyText = cfg.formatNum(r.forecastQty) + ' u';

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
      var totalForecastText = cfg.formatNum(sumForecastQty) + ' u';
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

    /* Rev23 Fix C2 (R1): kontrol brand Section 3 tampil di KEDUA tab (Stock & Building Block)
       dengan state yang sama (state.brand), supaya mode satu brand bisa langsung dipilih dari
       tab Building Block. Toggle filter mobile ikut tampil karena field brand ada di dalamnya. */
    if (brandFilterField) brandFilterField.hidden = false;
    if (mobileFilterBtn) mobileFilterBtn.hidden = false;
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
        if (target === 'stock' && lastData) {
          var stockDom = document.getElementById('chart-s3-treemap');
          if (stockDom && !stockDom.hidden && stockDom.clientWidth > 0 &&
            (stockDom.clientWidth !== lastStockBoardBox.w || stockDom.clientHeight !== lastStockBoardBox.h)) {
            renderStockTreemap(lastData);
          }
        } else if (target === 'bblock' && lastBblockData) {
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
    if (active === 'stock' && lastData) {
      var stockDom = document.getElementById('chart-s3-treemap');
      if (stockDom && !stockDom.hidden && stockDom.clientWidth > 0 &&
        (stockDom.clientWidth !== lastStockBoardBox.w || stockDom.clientHeight !== lastStockBoardBox.h)) {
        renderStockTreemap(lastData);
      }
    } else if (active === 'bblock' && lastBblockData) {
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
    /* Rev23 Fix C2 (R1): brandLabel selalu dicetak, termasuk pada tab Building Block,
       karena kontrol brand kini aktif di kedua tab. */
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
        applyActiveTabUi();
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
            title: isBblock ? '3. Stock (Building Block SKU 2)' : '3. Stock (Total Available Stock & Runrate SKU)',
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

    var boardResizeTimer = null;
    function scheduleBoardReflow(delay) {
      if (boardResizeTimer) clearTimeout(boardResizeTimer);
      boardResizeTimer = setTimeout(function () {
        if (state.activeTab === 'stock' && lastData && lastData.treemapData && lastData.treemapData.length && lastData.totalStockUnits > 0) {
          var stockDom = document.getElementById('chart-s3-treemap');
          if (stockDom && !stockDom.hidden && stockDom.clientWidth > 0 &&
            (stockDom.clientWidth !== lastStockBoardBox.w || stockDom.clientHeight !== lastStockBoardBox.h)) {
            renderStockTreemap(lastData);
          }
        } else if (state.activeTab === 'bblock' && lastBblockData && lastBblockData.bricks && lastBblockData.bricks.length) {
          var bbDom = document.getElementById('chart-s3-bblock');
          if (bbDom && !bbDom.hidden && bbDom.clientWidth > 0 &&
            (bbDom.clientWidth !== lastBblockBox.w || bbDom.clientHeight !== lastBblockBox.h)) {
            renderBuildingBlockBoard(lastBblockData);
          }
        }
      }, delay);
    }

    root.addEventListener('resize', function () {
      scheduleBoardReflow(160);
    });

    if (typeof ResizeObserver !== 'undefined') {
      var boardObserver = new ResizeObserver(function () {
        scheduleBoardReflow(120);
      });
      var stockContainer = document.getElementById('chart-s3-treemap');
      var bbContainer = document.getElementById('chart-s3-bblock');
      if (stockContainer) boardObserver.observe(stockContainer);
      if (bbContainer) boardObserver.observe(bbContainer);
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
    _computeGroupedStockLayout: computeGroupedStockLayout,
    _computeBrickLabelPlan: computeBrickLabelPlan,
    _computeStockBrickLabelPlan: computeStockBrickLabelPlan
  };
})(typeof window !== 'undefined' ? window : globalThis);
