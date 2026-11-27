/* ==========================================================================
   SPV Sales & Stock Dashboard - Calendar Multi-Select Month Picker
   Accessible frosted-glass popover picker with quick range presets.
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});
  var instances = [];

  function closeAllExcept(exceptInst) {
    for (var i = 0; i < instances.length; i++) {
      if (instances[i] !== exceptInst) {
        instances[i].close();
      }
    }
  }

  document.addEventListener('click', function (ev) {
    for (var i = 0; i < instances.length; i++) {
      var inst = instances[i];
      if (inst.isOpen() && !inst.rootEl.contains(ev.target)) {
        inst.close();
      }
    }
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    for (var i = 0; i < instances.length; i++) {
      if (instances[i].isOpen()) {
        instances[i].close(true);
      }
    }
  });

  function create(containerEl, opts) {
    opts = opts || {};
    var cfg = SPVDash.Config;
    var pickerId = opts.id || ('mp_' + (instances.length + 1));
    var onChange = typeof opts.onChange === 'function' ? opts.onChange : function () {};

    var year = null;
    var availableMonths = [];
    var selectedMonths = [];
    var open = false;

    containerEl.classList.add('mp-wrap');
    containerEl.innerHTML = [
      '<button type="button" id="' + cfg.escapeHtml(pickerId) + '-trigger" class="mp-trigger" aria-haspopup="dialog" aria-expanded="false" aria-controls="' + cfg.escapeHtml(pickerId) + '-popover">',
      '  <svg class="mp-cal-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
      '    <rect x="3" y="4" width="18" height="18" rx="2"/>',
      '    <path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
      '  </svg>',
      '  <span class="mp-trigger-text">-</span>',
      '  <svg class="mp-caret-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
      '</button>',
      '<div id="' + cfg.escapeHtml(pickerId) + '-popover" class="mp-popover" role="dialog" aria-label="Pilih bulan (multi-select)" hidden>',
      '  <div class="mp-pop-head">',
      '    <span class="mp-pop-year"></span>',
      '    <span class="mp-pop-count tabular-nums"></span>',
      '  </div>',
      '  <div class="mp-quick-row">',
      '    <button type="button" class="mp-quick-btn" data-mp-quick="all">Semua</button>',
      '    <button type="button" class="mp-quick-btn" data-mp-quick="q1">Q1</button>',
      '    <button type="button" class="mp-quick-btn" data-mp-quick="q2">Q2</button>',
      '    <button type="button" class="mp-quick-btn" data-mp-quick="q3">Q3</button>',
      '    <button type="button" class="mp-quick-btn" data-mp-quick="q4">Q4</button>',
      '    <button type="button" class="mp-quick-btn" data-mp-quick="latest">Terakhir</button>',
      '  </div>',
      '  <div class="mp-grid"></div>',
      '  <div class="mp-pop-foot">',
      '    <span class="mp-hint">Klik bulan untuk multi-select (min. 1)</span>',
      '    <button type="button" class="mp-done-btn">Tutup</button>',
      '  </div>',
      '</div>'
    ].join('');

    var triggerEl = containerEl.querySelector('.mp-trigger');
    var triggerTextEl = containerEl.querySelector('.mp-trigger-text');
    var popoverEl = containerEl.querySelector('.mp-popover');
    var yearEl = containerEl.querySelector('.mp-pop-year');
    var countEl = containerEl.querySelector('.mp-pop-count');
    var gridEl = containerEl.querySelector('.mp-grid');
    var doneBtn = containerEl.querySelector('.mp-done-btn');
    var quickBtns = containerEl.querySelectorAll('.mp-quick-btn');

    function syncTriggerText() {
      var label = cfg.formatSelectedMonthsLabel(null, selectedMonths, true);
      triggerTextEl.textContent = label;
      triggerEl.title = cfg.formatSelectedMonthsLabel(year, selectedMonths, false);
      countEl.textContent = selectedMonths.length + ' dipilih';
    }

    function renderGrid() {
      var availSet = Object.create(null);
      for (var i = 0; i < availableMonths.length; i++) {
        availSet[availableMonths[i]] = true;
      }
      var selSet = Object.create(null);
      for (var j = 0; j < selectedMonths.length; j++) {
        selSet[selectedMonths[j]] = true;
      }

      yearEl.textContent = 'Bulan ' + (year || '');

      var html = [];
      for (var m = 1; m <= 12; m++) {
        var isAvail = Boolean(availSet[m]);
        var isSel = isAvail && Boolean(selSet[m]);
        html.push(
          '<button type="button" class="mp-cell' + (isSel ? ' is-selected' : '') + '" data-mp-month="' + m + '"' +
          ' aria-pressed="' + (isSel ? 'true' : 'false') + '"' +
          (isAvail ? '' : ' disabled') + '>' +
          cfg.escapeHtml(cfg.MONTH_NAMES_ID[m - 1]) +
          '</button>'
        );
      }
      gridEl.innerHTML = html.join('');

      var quarterRanges = { q1: [1, 2, 3], q2: [4, 5, 6], q3: [7, 8, 9], q4: [10, 11, 12] };
      for (var qi = 0; qi < quickBtns.length; qi++) {
        var qKey = quickBtns[qi].getAttribute('data-mp-quick');
        if (quarterRanges[qKey]) {
          var hasAnyQ = quarterRanges[qKey].some(function (qm) { return Boolean(availSet[qm]); });
          quickBtns[qi].disabled = !hasAnyQ;
        } else {
          quickBtns[qi].disabled = availableMonths.length === 0;
        }
      }
      syncTriggerText();
    }

    function alignPopover() {
      popoverEl.classList.remove('is-align-left');
      if (containerEl.closest('.top-bar')) {
        popoverEl.classList.add('is-align-left');
      }
      var rect = popoverEl.getBoundingClientRect();
      if (rect.right > root.innerWidth - 8) {
        popoverEl.classList.remove('is-align-left');
      } else if (rect.left < 8) {
        popoverEl.classList.add('is-align-left');
      }
    }

    function openPopover() {
      if (open) return;
      closeAllExcept(api);
      open = true;
      popoverEl.hidden = false;
      triggerEl.setAttribute('aria-expanded', 'true');
      triggerEl.classList.add('is-open');
      alignPopover();
    }

    function closePopover(restoreFocus) {
      if (!open) return;
      open = false;
      popoverEl.hidden = true;
      triggerEl.setAttribute('aria-expanded', 'false');
      triggerEl.classList.remove('is-open');
      if (restoreFocus) {
        try { triggerEl.focus(); } catch (e) {}
      }
    }

    function commitSelection(nextArr) {
      var availSet = Object.create(null);
      for (var i = 0; i < availableMonths.length; i++) availSet[availableMonths[i]] = true;
      var filtered = cfg.normalizeMonthSelection(nextArr).filter(function (m) { return Boolean(availSet[m]); });
      if (!filtered.length && availableMonths.length > 0) {
        filtered = [availableMonths[availableMonths.length - 1]];
      }
      var changed = filtered.length !== selectedMonths.length || filtered.some(function (m, idx) {
        return m !== selectedMonths[idx];
      });
      selectedMonths = filtered;
      renderGrid();
      if (changed) {
        onChange(selectedMonths.slice());
      }
    }

    triggerEl.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (open) closePopover(false);
      else openPopover();
    });

    popoverEl.addEventListener('click', function (ev) {
      ev.stopPropagation();
    });

    doneBtn.addEventListener('click', function () {
      closePopover(true);
    });

    gridEl.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-mp-month]');
      if (!btn || btn.disabled) return;
      var m = Number(btn.getAttribute('data-mp-month'));
      var idx = selectedMonths.indexOf(m);
      if (idx !== -1) {
        if (selectedMonths.length <= 1) {
          SPVDash.Motion.toast('Minimal 1 bulan harus tetap dipilih.', 'info', 2000);
          return;
        }
        var next = selectedMonths.slice();
        next.splice(idx, 1);
        commitSelection(next);
      } else {
        commitSelection(selectedMonths.concat([m]));
      }
    });

    for (var i = 0; i < quickBtns.length; i++) {
      quickBtns[i].addEventListener('click', function (ev) {
        var mode = ev.currentTarget.getAttribute('data-mp-quick');
        if (mode === 'all') {
          commitSelection(availableMonths.slice());
        } else if (mode === 'latest') {
          if (availableMonths.length > 0) {
            commitSelection([availableMonths[availableMonths.length - 1]]);
          }
        } else {
          var qMap = { q1: [1, 2, 3], q2: [4, 5, 6], q3: [7, 8, 9], q4: [10, 11, 12] };
          var target = qMap[mode] || [];
          var matched = availableMonths.filter(function (m) { return target.indexOf(m) !== -1; });
          if (matched.length > 0) {
            commitSelection(matched);
          }
        }
      });
    }

    function setOptions(opt) {
      opt = opt || {};
      year = opt.year != null ? opt.year : year;
      availableMonths = cfg.normalizeMonthSelection(opt.availableMonths || []);
      var availSet = Object.create(null);
      for (var i = 0; i < availableMonths.length; i++) availSet[availableMonths[i]] = true;

      var nextSel = cfg.normalizeMonthSelection(opt.selectedMonths || selectedMonths).filter(function (m) {
        return Boolean(availSet[m]);
      });
      if (!nextSel.length && availableMonths.length > 0) {
        nextSel = [availableMonths[availableMonths.length - 1]];
      }
      selectedMonths = nextSel;
      renderGrid();
    }

    var api = {
      rootEl: containerEl,
      setOptions: setOptions,
      getSelected: function () { return selectedMonths.slice(); },
      close: closePopover,
      isOpen: function () { return open; }
    };

    instances.push(api);
    return api;
  }

  SPVDash.MonthPicker = {
    create: create
  };
})(typeof window !== 'undefined' ? window : globalThis);
