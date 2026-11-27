/* ==========================================================================
   SPV Sales & Stock Dashboard - Chart Registry, ResizeObserver & 2x PNG Exporter
   Theme-aware offline exporter using ECharts + html2canvas.
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});
  var chartRegistry = Object.create(null);

  function getOrInitChart(domEl, chartId) {
    var cfg = SPVDash.Config;
    var echartsLib = cfg.assertLibrary('echarts', 'ECharts');
    if (!domEl) return null;

    var id = chartId || domEl.dataset.chartId || domEl.id;
    if (id) domEl.dataset.chartId = id;

    var existing = id ? chartRegistry[id] : null;
    if (existing && !existing.isDisposed()) {
      if (existing.getDom() === domEl) {
        return existing;
      }
      existing.dispose();
    }

    var instance = echartsLib.init(domEl, null, { renderer: 'canvas' });
    if (id) {
      chartRegistry[id] = instance;
    }
    return instance;
  }

  function disposeChart(chartId) {
    var inst = chartRegistry[chartId];
    if (inst && !inst.isDisposed()) {
      inst.dispose();
    }
    delete chartRegistry[chartId];
  }

  function isDomVisible(el) {
    if (!el) return false;
    var cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur.hidden) return false;
      if (cur.style && cur.style.display === 'none') return false;
      cur = cur.parentNode;
    }
    if (typeof el.getClientRects === 'function') {
      var rects = el.getClientRects();
      if (!rects || rects.length === 0) return false;
    }
    if (typeof el.clientWidth === 'number' && typeof el.clientHeight === 'number') {
      if (el.clientWidth <= 0 || el.clientHeight <= 0) return false;
    }
    return true;
  }

  function resizeAll() {
    var keys = Object.keys(chartRegistry);
    for (var i = 0; i < keys.length; i++) {
      var inst = chartRegistry[keys[i]];
      if (inst && !inst.isDisposed() && isDomVisible(inst.getDom())) {
        try { inst.resize(); } catch (e) {}
      }
    }
  }

  function resizeCharts(chartIds) {
    if (!Array.isArray(chartIds)) return;
    for (var i = 0; i < chartIds.length; i++) {
      var inst = chartRegistry[chartIds[i]];
      if (inst && !inst.isDisposed() && isDomVisible(inst.getDom())) {
        try { inst.resize(); } catch (e) {}
      }
    }
  }

  var resizeTimer = null;
  function scheduleResize() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resizeAll, 120);
  }
  root.addEventListener('resize', scheduleResize);

  if (typeof ResizeObserver !== 'undefined') {
    var mainObserver = new ResizeObserver(scheduleResize);
    if (typeof document !== 'undefined') {
      document.addEventListener('DOMContentLoaded', function () {
        var mainEl = document.querySelector('.main-container');
        if (mainEl) mainObserver.observe(mainEl);
      });
    }
  }

  function snapshotChartsInSection(sectionEl, chartBg) {
    var snapshots = Object.create(null);
    var chartNodes = sectionEl.querySelectorAll('[data-chart-id]');
    for (var i = 0; i < chartNodes.length; i++) {
      var node = chartNodes[i];
      if (!isDomVisible(node)) continue;
      var cid = node.dataset.chartId;
      var inst = chartRegistry[cid];
      if (!inst || inst.isDisposed()) continue;
      try {
        var dataUrl = inst.getDataURL({
          type: 'png',
          pixelRatio: 2,
          backgroundColor: chartBg || 'transparent'
        });
        if (dataUrl && dataUrl.length > 64) {
          snapshots[cid] = {
            dataUrl: dataUrl,
            width: node.clientWidth || 600,
            height: node.clientHeight || 300
          };
          continue;
        }
      } catch (e) {}
      var canvas = node.querySelector('canvas');
      if (canvas && canvas.width > 0 && canvas.height > 0) {
        try {
          snapshots[cid] = {
            dataUrl: canvas.toDataURL('image/png'),
            width: node.clientWidth || canvas.clientWidth || 600,
            height: node.clientHeight || canvas.clientHeight || 300
          };
        } catch (e2) {}
      }
    }
    return snapshots;
  }

  async function exportSectionPng(sectionEl, opts) {
    opts = opts || {};
    var cfg = SPVDash.Config;
    var theme = cfg.getChartTheme();
    var html2canvasLib = cfg.assertLibrary('html2canvas', 'html2canvas');
    if (!sectionEl) throw new Error('Elemen section tidak ditemukan untuk ekspor.');
    if (sectionEl.hidden) {
      throw new Error('Section sedang tersembunyi. Buka halaman section terlebih dahulu sebelum ekspor.');
    }

    var exportTitle = opts.title || 'Laporan Dashboard SPV';
    var filtersText = opts.filtersText || '-';
    var updatedText = opts.updatedText || '-';
    var exportedNow = cfg.formatDateTime(new Date().toISOString());
    var fileName = opts.fileName || 'dashboard-export.png';

    var bannerTitleEl = sectionEl.querySelector('.export-banner-title');
    var bannerFiltersEl = sectionEl.querySelector('.export-banner-filters');
    var footerUpdatedEl = sectionEl.querySelector('.export-footer-updated');
    var footerExportedEl = sectionEl.querySelector('.export-footer-exported');

    if (bannerTitleEl) bannerTitleEl.textContent = exportTitle;
    if (bannerFiltersEl) bannerFiltersEl.textContent = filtersText;
    if (footerUpdatedEl) footerUpdatedEl.textContent = 'Data updated: ' + updatedText;
    if (footerExportedEl) footerExportedEl.textContent = 'Diekspor: ' + exportedNow;

    // Wait two animation frames so active ECharts frames settle cleanly
    await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });

    var snapshots = snapshotChartsInSection(sectionEl, theme.exportChartBg);
    var targetWidth = Math.max(1240, sectionEl.scrollWidth || 1240);

    var canvas = await html2canvasLib(sectionEl, {
      scale: 2,
      backgroundColor: theme.exportSectionBg,
      useCORS: true,
      logging: false,
      width: targetWidth,
      windowWidth: targetWidth + 40,
      scrollX: 0,
      scrollY: 0,
      ignoreElements: function (el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.hidden && el.getAttribute && el.getAttribute('role') === 'tabpanel') return true;
        return false;
      },
      onclone: function (clonedDoc) {
        clonedDoc.documentElement.setAttribute('data-theme', cfg.getTheme());
        var clonedSec = sectionEl.id
          ? clonedDoc.getElementById(sectionEl.id)
          : clonedDoc.querySelector('[data-export-section]');
        if (!clonedSec) return;

        clonedSec.classList.add('is-exporting');
        clonedSec.style.width = targetWidth + 'px';
        clonedSec.style.maxWidth = 'none';
        clonedSec.style.margin = '0';
        clonedSec.style.opacity = '1';
        clonedSec.style.transform = 'none';

        var hiddenTabs = clonedSec.querySelectorAll('[role="tabpanel"][hidden]');
        for (var hi = 0; hi < hiddenTabs.length; hi++) {
          hiddenTabs[hi].remove();
        }

        var chartNodes = clonedSec.querySelectorAll('[data-chart-id]');
        for (var i = 0; i < chartNodes.length; i++) {
          var cNode = chartNodes[i];
          var snap = snapshots[cNode.dataset.chartId];
          if (!snap) continue;
          cNode.innerHTML = '';
          var img = clonedDoc.createElement('img');
          img.src = snap.dataUrl;
          img.alt = 'Chart export snapshot';
          img.style.width = '100%';
          img.style.height = snap.height + 'px';
          img.style.objectFit = 'contain';
          img.style.display = 'block';
          cNode.appendChild(img);
        }
      }
    });

    await new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) {
          reject(new Error('Gagal menghasilkan gambar PNG dari canvas.'));
          return;
        }
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
        resolve();
      }, 'image/png');
    });

    return true;
  }

  SPVDash.Exporter = {
    getOrInitChart: getOrInitChart,
    disposeChart: disposeChart,
    resizeAll: resizeAll,
    resizeCharts: resizeCharts,
    isDomVisible: isDomVisible,
    exportSectionPng: exportSectionPng
  };
})(typeof window !== 'undefined' ? window : globalThis);
