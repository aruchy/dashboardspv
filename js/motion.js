/* ==========================================================================
   SPV Sales & Stock Dashboard - Motion, Count-Up, Toasts & Accessible Modals
   Respects prefers-reduced-motion; GPU-only animations.
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});
  var activeNumberAnims = new WeakMap();
  var modalStack = [];
  var MAX_TOASTS = 3;
  var revealObserver = null;

  function prefersReducedMotion() {
    return (
      typeof root.matchMedia === 'function' &&
      root.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function cancelNumberAnimation(el) {
    if (!el) return;
    var prev = activeNumberAnims.get(el);
    if (prev) {
      if (prev.frameId) cancelAnimationFrame(prev.frameId);
      if (prev.timerId) clearTimeout(prev.timerId);
      activeNumberAnims.delete(el);
    }
  }

  function animateNumber(el, toValue, opts) {
    if (!el) return;
    opts = opts || {};
    var duration = opts.duration !== undefined ? opts.duration : 260;
    var formatter = opts.formatter || function (v) { return String(Math.round(v)); };

    cancelNumberAnimation(el);

    var target = Number.isFinite(Number(toValue)) ? Number(toValue) : 0;
    var fromRaw = el.dataset.animCurrent !== undefined ? el.dataset.animCurrent : el.dataset.animVal;
    var from = fromRaw !== undefined && Number.isFinite(Number(fromRaw)) ? Number(fromRaw) : 0;

    if (prefersReducedMotion() || duration <= 0 || from === target) {
      el.dataset.animVal = String(target);
      el.dataset.animCurrent = String(target);
      el.textContent = formatter(target);
      return;
    }

    var startTime = performance.now();
    var delta = target - from;
    var finished = false;

    function finalize() {
      if (finished) return;
      finished = true;
      var st = activeNumberAnims.get(el);
      if (st) {
        if (st.frameId) cancelAnimationFrame(st.frameId);
        if (st.timerId) clearTimeout(st.timerId);
        activeNumberAnims.delete(el);
      }
      el.dataset.animVal = String(target);
      el.dataset.animCurrent = String(target);
      el.textContent = formatter(target);
    }

    function tick(now) {
      if (finished) return;
      var progress = Math.min(1, (now - startTime) / duration);
      var eased = 1 - Math.pow(1 - progress, 4);
      var current = from + delta * eased;
      el.dataset.animCurrent = String(current);
      el.textContent = formatter(current);
      if (progress < 1) {
        var st = activeNumberAnims.get(el);
        if (st) st.frameId = requestAnimationFrame(tick);
      } else {
        finalize();
      }
    }

    el.dataset.animVal = String(target);
    var timerId = setTimeout(finalize, duration + 40);
    var frameId = requestAnimationFrame(tick);
    activeNumberAnims.set(el, { frameId: frameId, timerId: timerId });
  }

  function shakeElement(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove('is-shaking');
    void el.offsetWidth;
    el.classList.add('is-shaking');
    var clear = function () {
      el.classList.remove('is-shaking');
    };
    el.addEventListener('animationend', clear, { once: true });
    setTimeout(clear, 350);
  }

  function toast(message, type, duration) {
    var rootEl = document.getElementById('toast-root');
    if (!rootEl) return;
    var safeType = ['success', 'error', 'warning', 'info'].indexOf(type) !== -1 ? type : 'info';
    var dur = duration !== undefined ? duration : 3200;

    var active = rootEl.querySelectorAll('.toast:not(.is-leaving)');
    for (var i = 0; i <= active.length - MAX_TOASTS; i++) {
      if (active[i]) active[i].remove();
    }

    var el = document.createElement('div');
    el.className = 'toast toast--' + safeType;
    el.setAttribute('role', safeType === 'error' ? 'alert' : 'status');
    el.setAttribute('aria-live', safeType === 'error' ? 'assertive' : 'polite');

    var msgSpan = document.createElement('span');
    msgSpan.className = 'toast-msg';
    msgSpan.textContent = String(message || '');

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-close-btn';
    closeBtn.setAttribute('aria-label', 'Tutup notifikasi');
    closeBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

    var dismissed = false;
    var timer = null;
    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      if (timer) clearTimeout(timer);
      if (prefersReducedMotion()) {
        el.remove();
        return;
      }
      el.classList.add('is-leaving');
      setTimeout(function () { el.remove(); }, 200);
    }

    closeBtn.addEventListener('click', dismiss);
    el.appendChild(msgSpan);
    el.appendChild(closeBtn);
    rootEl.appendChild(el);

    if (dur > 0) {
      timer = setTimeout(dismiss, dur);
    }
    return { dismiss: dismiss };
  }

  function observeScrollReveals() {
    var nodes = document.querySelectorAll('.reveal-section');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].classList.add('is-visible');
      if (!prefersReducedMotion()) {
        nodes[i].classList.add('is-entering');
      }
    }
  }

  function closeModal(id) {
    for (var i = modalStack.length - 1; i >= 0; i--) {
      if (!id || modalStack[i].id === id) {
        var entry = modalStack.splice(i, 1)[0];
        entry.backdrop.remove();
        if (entry.prevFocus && typeof entry.prevFocus.focus === 'function') {
          try { entry.prevFocus.focus(); } catch (e) {}
        }
        if (typeof entry.onClose === 'function') entry.onClose();
        break;
      }
    }
  }

  function openModal(opts) {
    opts = opts || {};
    var modalRoot = document.getElementById('modal-root');
    if (!modalRoot) return null;
    var id = opts.id || 'modal_' + Date.now();
    closeModal(id);

    var prevFocus = document.activeElement;
    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.dataset.modalId = id;

    var panel = document.createElement('div');
    panel.className = 'modal-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    var titleId = 'modal_title_' + id;
    panel.setAttribute('aria-labelledby', titleId);

    var head = document.createElement('div');
    head.className = 'modal-head';

    var h2 = document.createElement('h2');
    h2.className = 'modal-title';
    h2.id = titleId;
    h2.textContent = opts.title || '';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-close-btn';
    closeBtn.setAttribute('aria-label', 'Tutup dialog');
    closeBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    closeBtn.addEventListener('click', function () { closeModal(id); });

    head.appendChild(h2);
    head.appendChild(closeBtn);

    var body = document.createElement('div');
    body.className = 'modal-body';
    body.innerHTML = opts.bodyHtml || '';

    panel.appendChild(head);
    panel.appendChild(body);
    backdrop.appendChild(panel);
    modalRoot.appendChild(backdrop);

    backdrop.addEventListener('click', function (ev) {
      if (ev.target === backdrop) closeModal(id);
    });

    modalStack.push({ id: id, backdrop: backdrop, prevFocus: prevFocus, onClose: opts.onClose });
    if (typeof opts.onMount === 'function') {
      opts.onMount(panel, { close: function () { closeModal(id); } });
    }
    closeBtn.focus();
    return { close: function () { closeModal(id); } };
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && modalStack.length > 0) {
      ev.preventDefault();
      closeModal(modalStack[modalStack.length - 1].id);
    }
  });

  SPVDash.Motion = {
    prefersReducedMotion: prefersReducedMotion,
    animateNumber: animateNumber,
    cancelNumberAnimation: cancelNumberAnimation,
    shakeElement: shakeElement,
    toast: toast,
    observeScrollReveals: observeScrollReveals,
    openModal: openModal,
    closeModal: closeModal
  };
})(typeof window !== 'undefined' ? window : globalThis);
