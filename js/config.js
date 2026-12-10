/* ==========================================================================
   SPV Sales & Stock Dashboard - Configuration, Theme Tokens, Auth & Formatters
   NOTE: Client-side password gate is a UX front gate only, not real security.
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});

  // Password gate hash only; never write the plaintext password in source.
  // To change: hash the new password with SHA-256 and replace the value below.
  var PASSWORD_SHA256 = '31ab2ec18fd065d7f51c5c065a3d773aa106120b9a45edd48ce78176d450eb18';
  var SESSION_STORAGE_KEY = 'spv_dash_unlocked_v1';
  var THEME_STORAGE_KEY = 'spv_dash_theme_v2';
  var SIDEBAR_STORAGE_KEY = 'spv_dash_sidebar_collapsed_v3';

  var SEVEN_BRANDS = ['APPLE', 'SAMSUNG', 'HUAWEI', 'OPPO', 'VIVO', 'XIAOMI', 'INFINIX'];
  var RUNRATE_CATEGORIES = ['HP', 'TABLET', 'WEARABLE', 'LAPTOP'];

  // Item 7 (Section 6 Weekly): Significant week-over-week change thresholds.
  // A mover is flagged "Signifikan" when |% change| >= pctMin AND |absolute delta| >= absMin
  // (or when a newly appearing "baru" item has current week Net >= absMin).
  var WEEKLY_SIGNIFICANT_THRESHOLDS = {
    pctMin: 25,
    skuAbsMin: 20000000,       // Rp 20 Jt
    brandAbsMin: 50000000,     // Rp 50 Jt
    storeAbsMin: 50000000,     // Rp 50 Jt
    salesmanAbsMin: 30000000,  // Rp 30 Jt
    totalPctMin: 15,
    totalAbsMin: 100000000,    // Rp 100 Jt
    aspPctMin: 10,
    aspAbsMin: 500000          // Rp 500 Rb
  };

  var BRAND_COLORS_DARK = {
    APPLE: '#E2E8F0',
    SAMSUNG: '#38BDF8',
    HUAWEI: '#FB7185',
    OPPO: '#34D399',
    VIVO: '#60A5FA',
    XIAOMI: '#F58220',
    INFINIX: '#A78BFA'
  };

  var BRAND_COLORS_LIGHT = {
    APPLE: '#1E293B',
    SAMSUNG: '#0369A1',
    HUAWEI: '#BE123C',
    OPPO: '#0F766E',
    VIVO: '#2563EB',
    XIAOMI: '#C8500A',
    INFINIX: '#6D28D9'
  };

  var BRAND_COLORS = BRAND_COLORS_DARK;

  var MONTH_NAMES_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var MONTH_FULL_ID = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  var WEEKDAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  var WEEKDAY_FULL = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

  var themeListeners = [];

  function getTheme() {
    var attr = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : '';
    if (attr === 'light' || attr === 'dark') return attr;
    try {
      var saved = root.localStorage ? root.localStorage.getItem(THEME_STORAGE_KEY) : '';
      if (saved === 'light' || saved === 'dark') return saved;
    } catch (e) {}
    return 'dark';
  }

  function applyThemeToDom(mode) {
    var safeMode = mode === 'light' ? 'light' : 'dark';
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-theme', safeMode);
    }
    try {
      if (root.localStorage) root.localStorage.setItem(THEME_STORAGE_KEY, safeMode);
    } catch (e) {}
    BRAND_COLORS = safeMode === 'light' ? BRAND_COLORS_LIGHT : BRAND_COLORS_DARK;
    SPVDash.Config.BRAND_COLORS = BRAND_COLORS;
    return safeMode;
  }

  function setTheme(mode) {
    var applied = applyThemeToDom(mode);
    for (var i = 0; i < themeListeners.length; i++) {
      try { themeListeners[i](applied); } catch (e) {}
    }
    return applied;
  }

  function initTheme() {
    return applyThemeToDom(getTheme());
  }

  function onThemeChange(fn) {
    if (typeof fn === 'function') themeListeners.push(fn);
  }

  function getChartTheme() {
    var isDark = getTheme() !== 'light';
    if (isDark) {
      return {
        isDark: true,
        textPrimary: '#F1F6FF',
        textSecondary: '#BDD0EC',
        textMuted: '#8AA5CB',
        axisLine: 'rgba(173, 212, 255, 0.20)',
        splitLine: 'rgba(173, 212, 255, 0.08)',
        radarSplitArea: ['rgba(91, 168, 255, 0.03)', 'rgba(91, 168, 255, 0.075)'],
        tooltipBg: 'rgba(11, 24, 46, 0.96)',
        tooltipBorder: 'rgba(91, 168, 255, 0.42)',
        tooltipText: '#F1F6FF',
        exportSectionBg: '#0C1A32',
        exportChartBg: '#132544',
        cardBgSolid: '#152847',
        cardBorder: 'rgba(173, 212, 255, 0.16)',
        accentBlue: '#5BA8FF',
        accentBlueSoft: 'rgba(91, 168, 255, 0.22)',
        accentAmber: '#F59E0B',
        accentAmberAlt: '#FBBF24',
        accentAmberSoft: 'rgba(245, 158, 11, 0.20)',
        accentCyan: '#38BDF8',
        accentEmerald: '#34D399',
        accentRose: '#FB7185',
        accentViolet: '#A78BFA',
        accentGold: '#FBBF24',
        mutedLine: '#8AA5CB',
        mutedArea: 'rgba(138, 165, 203, 0.12)',
        brandColors: BRAND_COLORS_DARK,
        heatmapScale: ['#B91C1C', '#EA580C', '#EAB308', '#65A30D', '#10B981'],
        heatmapNeonScale: ['#FF2A6D', '#FF7B00', '#FFE600', '#39FF14', '#00F5C4'],
        heatmapZero: 'rgba(173, 212, 255, 0.06)',
        heatmapDimBorder: 'rgba(148, 184, 232, 0.09)',
        heatmapZeroActiveBg: 'rgba(56, 189, 248, 0.10)',
        heatmapZeroActiveBorder: 'rgba(56, 189, 248, 0.34)',
        heatmapZeroDimBg: 'rgba(173, 212, 255, 0.025)',
        heatmapActiveAxisText: '#00F5C4',
        heatmapDimAxisText: 'rgba(144, 171, 208, 0.42)',
        heatmapLabel: '#F1F6FF',
        heatmapBorder: 'rgba(9, 20, 40, 0.82)',
        heatmapTotalBg: 'rgba(59, 130, 246, 0.24)',
        heatmapTotalBorder: 'rgba(124, 192, 255, 0.58)',
        heatmapTotalText: '#F8FBFF',
        heatmapAvgBg: 'rgba(148, 163, 184, 0.16)',
        heatmapAvgBorder: 'rgba(148, 163, 184, 0.38)',
        heatmapAvgText: '#DCEEFF',
        heatmapGrandBg: 'rgba(245, 158, 11, 0.24)',
        heatmapGrandBorder: 'rgba(251, 191, 36, 0.72)',
        piePalette: ['#38BDF8', '#34D399', '#818CF8', '#FBBF24', '#FB7185', '#2DD4BF', '#60A5FA', '#C084FC', '#F97316', '#94A3B8'],
        treemapPalette: ['#2563EB', '#0284C7', '#059669', '#7C3AED', '#E11D48', '#D97706', '#0D9488', '#4F46E5', '#DB2777', '#65A30D'],
        treemapBorder: 'rgba(9, 20, 40, 0.88)',
        breadcrumbBg: 'rgba(91, 168, 255, 0.14)',
        breadcrumbText: '#F1F6FF'
      };
    }
    return {
      isDark: false,
      textPrimary: '#0F172A',
      textSecondary: '#334155',
      textMuted: '#556987',
      axisLine: 'rgba(30, 64, 175, 0.18)',
      splitLine: 'rgba(30, 64, 175, 0.08)',
      radarSplitArea: ['rgba(37, 99, 235, 0.025)', 'rgba(37, 99, 235, 0.06)'],
      tooltipBg: 'rgba(250, 253, 255, 0.98)',
      tooltipBorder: 'rgba(37, 99, 235, 0.30)',
      tooltipText: '#0F172A',
      exportSectionBg: '#EEF4FC',
      exportChartBg: '#FFFFFF',
      cardBgSolid: '#FFFFFF',
      cardBorder: 'rgba(30, 64, 175, 0.14)',
      accentBlue: '#2563EB',
      accentBlueSoft: 'rgba(37, 99, 235, 0.16)',
      accentAmber: '#D97706',
      accentAmberAlt: '#B45309',
      accentAmberSoft: 'rgba(217, 119, 6, 0.16)',
      accentCyan: '#0284C7',
      accentEmerald: '#0D9488',
      accentRose: '#E11D48',
      accentViolet: '#7C3AED',
      accentGold: '#B45309',
      mutedLine: '#64748B',
      mutedArea: 'rgba(100, 116, 139, 0.12)',
      brandColors: BRAND_COLORS_LIGHT,
      heatmapScale: ['#DC2626', '#F97316', '#FACC15', '#84CC16', '#10B981'],
      heatmapNeonScale: ['#F43F5E', '#F97316', '#EAB308', '#22C55E', '#06B6D4'],
      heatmapZero: 'rgba(30, 64, 175, 0.05)',
      heatmapDimBorder: 'rgba(30, 64, 175, 0.09)',
      heatmapZeroActiveBg: 'rgba(37, 99, 235, 0.08)',
      heatmapZeroActiveBorder: 'rgba(37, 99, 235, 0.30)',
      heatmapZeroDimBg: 'rgba(30, 64, 175, 0.025)',
      heatmapActiveAxisText: '#0284C7',
      heatmapDimAxisText: 'rgba(81, 102, 132, 0.44)',
      heatmapLabel: '#0F172A',
      heatmapBorder: 'rgba(244, 249, 255, 0.92)',
      heatmapTotalBg: 'rgba(37, 99, 235, 0.14)',
      heatmapTotalBorder: 'rgba(37, 99, 235, 0.45)',
      heatmapTotalText: '#0F172A',
      heatmapAvgBg: 'rgba(100, 116, 139, 0.12)',
      heatmapAvgBorder: 'rgba(100, 116, 139, 0.36)',
      heatmapAvgText: '#1E293B',
      heatmapGrandBg: 'rgba(217, 119, 6, 0.16)',
      heatmapGrandBorder: 'rgba(180, 83, 9, 0.62)',
      piePalette: ['#2563EB', '#0D9488', '#6366F1', '#D97706', '#E11D48', '#0284C7', '#7C3AED', '#059669', '#EA580C', '#64748B'],
      treemapPalette: ['#2563EB', '#0284C7', '#0D9488', '#6D28D9', '#BE123C', '#B45309', '#059669', '#4338CA', '#A21CAF', '#4D7C0F'],
      treemapBorder: 'rgba(244, 249, 255, 0.92)',
      breadcrumbBg: 'rgba(37, 99, 235, 0.08)',
      breadcrumbText: '#0F172A'
    };
  }

  function normStr(val) {
    return String(val == null ? '' : val).trim().toUpperCase();
  }

  function cleanDisplay(val) {
    return String(val == null ? '' : val).trim();
  }

  function isMissingSku(val) {
    var n = normStr(val);
    return n === '' || n === 'NULL' || n === '#N/A';
  }

  function escapeHtml(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  var intFormatter = new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0
  });

  function formatIDR(value) {
    var num = Number(value);
    if (!Number.isFinite(num)) return 'Rp 0';
    var rounded = Math.round(num);
    if (rounded < 0) {
      return '-Rp ' + intFormatter.format(Math.abs(rounded));
    }
    return 'Rp ' + intFormatter.format(rounded);
  }

  function formatCompactIDR(value) {
    var num = Number(value);
    if (!Number.isFinite(num) || num === 0) return 'Rp 0';
    var sign = num < 0 ? '-' : '';
    var abs = Math.abs(num);
    if (abs >= 1e9) {
      return sign + 'Rp ' + (abs / 1e9).toFixed(abs >= 1e10 ? 1 : 2).replace('.', ',') + ' M';
    }
    if (abs >= 1e6) {
      return sign + 'Rp ' + (abs / 1e6).toFixed(abs >= 1e8 ? 0 : 1).replace('.', ',') + ' Jt';
    }
    if (abs >= 1e3) {
      return sign + 'Rp ' + Math.round(abs / 1e3) + ' Rb';
    }
    return sign + 'Rp ' + Math.round(abs);
  }

  function formatNum(value, decimals) {
    var num = Number(value);
    if (!Number.isFinite(num)) return '0';
    if (!decimals) return intFormatter.format(Math.round(num));
    return num.toFixed(decimals);
  }

  function formatPct(value) {
    var num = Number(value);
    if (!Number.isFinite(num)) return '0.0%';
    if (Math.abs(num) < 0.05) num = 0;
    return num.toFixed(1) + '%';
  }

  function formatSignedPct(value) {
    var num = Number(value);
    if (!Number.isFinite(num)) return '-';
    var prefix = num > 0 ? '+' : '';
    return prefix + num.toFixed(1) + '%';
  }

  function getAchievementTier(pct) {
    if (pct == null || !Number.isFinite(Number(pct))) return 'none';
    var n = Number(pct);
    if (n < 65) return 'red';
    if (n < 90) return 'yellow';
    return 'green';
  }

  function formatMonthYear(year, month) {
    if (!year || !month) return '-';
    return (MONTH_FULL_ID[month - 1] || String(month)) + ' ' + year;
  }

  function normalizeMonthSelection(months) {
    var arr = Array.isArray(months) ? months : (months != null ? [months] : []);
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var m = Number(arr[i]);
      if (Number.isInteger(m) && m >= 1 && m <= 12 && !seen[m]) {
        seen[m] = true;
        out.push(m);
      }
    }
    out.sort(function (a, b) { return a - b; });
    return out;
  }

  function formatSelectedMonthsLabel(year, months, compact) {
    var sorted = normalizeMonthSelection(months);
    if (!sorted.length) return year ? String(year) : '-';
    if (sorted.length === 1) {
      return (compact ? MONTH_NAMES_ID[sorted[0] - 1] : MONTH_FULL_ID[sorted[0] - 1]) + (year ? ' ' + year : '');
    }
    var isContiguous = true;
    for (var i = 1; i < sorted.length; i++) {
      if (sorted[i] !== sorted[i - 1] + 1) {
        isContiguous = false;
        break;
      }
    }
    var yrSuffix = year ? ' ' + year : '';
    if (isContiguous) {
      var first = MONTH_NAMES_ID[sorted[0] - 1];
      var last = MONTH_NAMES_ID[sorted[sorted.length - 1] - 1];
      return first + ' - ' + last + yrSuffix + (sorted.length > 2 ? ' (' + sorted.length + ' bln)' : '');
    }
    if (sorted.length <= 3) {
      return sorted.map(function (m) { return MONTH_NAMES_ID[m - 1]; }).join(', ') + yrSuffix;
    }
    return sorted.slice(0, 2).map(function (m) { return MONTH_NAMES_ID[m - 1]; }).join(', ') +
      ' +' + (sorted.length - 2) + ' bln' + yrSuffix;
  }

  function formatShortDate(year, month, day) {
    var mName = MONTH_NAMES_ID[month - 1] || String(month);
    return day + ' ' + mName + ' ' + year;
  }

  function formatShortDateRange(startYmd, endYmd) {
    if (!startYmd || !endYmd) return '-';
    var sp = String(startYmd).split('-').map(Number);
    var ep = String(endYmd).split('-').map(Number);
    if (sp.length !== 3 || ep.length !== 3) return startYmd + ' - ' + endYmd;
    var sMon = MONTH_NAMES_ID[sp[1] - 1] || String(sp[1]);
    var eMon = MONTH_NAMES_ID[ep[1] - 1] || String(ep[1]);
    if (sp[0] === ep[0]) {
      return sp[2] + ' ' + sMon + ' - ' + ep[2] + ' ' + eMon + ' ' + ep[0];
    }
    return sp[2] + ' ' + sMon + ' ' + sp[0] + ' - ' + ep[2] + ' ' + eMon + ' ' + ep[0];
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return '-';
    var d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '-';
    var dd = String(d.getDate()).padStart(2, '0');
    var mm = MONTH_NAMES_ID[d.getMonth()] || '';
    var yyyy = d.getFullYear();
    var hh = String(d.getHours()).padStart(2, '0');
    var min = String(d.getMinutes()).padStart(2, '0');
    return dd + ' ' + mm + ' ' + yyyy + ', ' + hh + ':' + min;
  }

  function formatJenisLabel(raw) {
    var s = cleanDisplay(raw);
    if (!s) return '(Kosong)';
    if (s === '0') return '0 (Unknown)';
    var u = s.toUpperCase();
    if (u === 'CNC' || u === 'C&C') return 'C&C';
    if (u === 'CC') return 'CC';
    if (u === 'DEBIT/QRIS') return 'Debit/Qris';
    if (u === 'MICRO FINANCE') return 'Micro Finance';
    if (u === 'TRADE IN') return 'Trade in';
    if (u === 'CASH') return 'Cash';
    return s;
  }

  var BANK_ACRONYMS = {
    BCA: 'BCA',
    BRI: 'BRI',
    BNI: 'BNI',
    BSI: 'BSI',
    UOB: 'UOB',
    DBS: 'DBS',
    HCI: 'HCI',
    AEON: 'AEON',
    HSBC: 'HSBC',
    YUP: 'YUP',
    MNC: 'MNC',
    QRIS: 'QRIS',
    'OCBC NISP': 'OCBC NISP',
    'CIMB NIAGA': 'CIMB Niaga',
    MANDIRI: 'Mandiri',
    CASH: 'Cash',
    DEBIT: 'Debit',
    KREDIVO: 'Kredivo',
    INDODANA: 'Indodana',
    AKULAKU: 'Akulaku',
    PERMATA: 'Permata',
    DANAMON: 'Danamon',
    MEGA: 'Mega',
    MAYBANK: 'Maybank',
    PANIN: 'Panin',
    SINARMAS: 'Sinarmas',
    MAYAPADA: 'Mayapada',
    JENIUS: 'Jenius',
    'BLIBLI INSTORE': 'Blibli Instore',
    'TRADE IN': 'Trade in',
    'FINANCE +': 'Finance +',
    'BANK ASING': 'Bank Asing',
    CNC: 'C&C',
    'C&C': 'C&C',
    '0': '0 (Unknown)'
  };

  function formatBankLabel(raw) {
    var s = cleanDisplay(raw);
    if (!s) return '(Kosong)';
    var u = s.toUpperCase();
    if (BANK_ACRONYMS[u]) return BANK_ACRONYMS[u];
    return s;
  }

  function assertLibrary(globalName, displayLabel) {
    if (typeof root[globalName] === 'undefined') {
      throw new Error('Library ' + displayLabel + ' gagal dimuat. Reload halaman.');
    }
    return root[globalName];
  }

  // Pure-JS SHA-256 fallback for environments where crypto.subtle is unavailable (non-HTTPS file://)
  function sha256PureJs(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    var utf8 = unescape(encodeURIComponent(ascii));
    var mathPow = Math.pow;
    var maxWord = mathPow(2, 32);
    var result = '';
    var words = [];
    var asciiBitLength = utf8.length * 8;
    var hash = [];
    var k = [];
    var primeCounter = 0;
    var isComposite = {};

    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (var i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }

    utf8 += '\x80';
    while ((utf8.length % 64) - 56) utf8 += '\x00';
    for (var idx = 0; idx < utf8.length; idx++) {
      var code = utf8.charCodeAt(idx);
      if (code >> 8) return '';
      words[idx >> 2] |= code << (((3 - idx) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;

    for (var j = 0; j < words.length;) {
      var w = words.slice(j, (j += 16));
      var oldHash = hash.slice(0);
      for (var t = 0; t < 64; t++) {
        if (t >= 16) {
          var w15 = w[t - 15];
          var w2 = w[t - 2];
          w[t] = (w[t - 16] +
            (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
            w[t - 7] +
            (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) | 0;
        }
        var a = hash[0], b = hash[1], c = hash[2], d = hash[3];
        var e = hash[4], f = hash[5], g = hash[6], h = hash[7];
        var temp1 = (h +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & f) ^ (~e & g)) +
          k[t] +
          w[t]) | 0;
        var temp2 = ((rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (var x = 0; x < 8; x++) hash[x] = (hash[x] + oldHash[x]) | 0;
    }

    for (var n = 0; n < 8; n++) {
      for (var m = 3; m + 1; m--) {
        var byteVal = (hash[n] >> (m * 8)) & 255;
        result += (byteVal < 16 ? '0' : '') + byteVal.toString(16);
      }
    }
    return result;
  }

  async function sha256Hex(text) {
    var input = String(text == null ? '' : text);
    if (root.crypto && root.crypto.subtle && typeof TextEncoder !== 'undefined') {
      try {
        var buf = new TextEncoder().encode(input);
        var digest = await root.crypto.subtle.digest('SHA-256', buf);
        return Array.from(new Uint8Array(digest))
          .map(function (b) { return b.toString(16).padStart(2, '0'); })
          .join('');
      } catch (e) {
        return sha256PureJs(input);
      }
    }
    return sha256PureJs(input);
  }

  SPVDash.Config = {
    PASSWORD_SHA256: PASSWORD_SHA256,
    SESSION_STORAGE_KEY: SESSION_STORAGE_KEY,
    THEME_STORAGE_KEY: THEME_STORAGE_KEY,
    SIDEBAR_STORAGE_KEY: SIDEBAR_STORAGE_KEY,
    SEVEN_BRANDS: SEVEN_BRANDS,
    RUNRATE_CATEGORIES: RUNRATE_CATEGORIES,
    WEEKLY_SIGNIFICANT_THRESHOLDS: WEEKLY_SIGNIFICANT_THRESHOLDS,
    BRAND_COLORS: BRAND_COLORS,
    MONTH_NAMES_ID: MONTH_NAMES_ID,
    MONTH_FULL_ID: MONTH_FULL_ID,
    WEEKDAY_LABELS: WEEKDAY_LABELS,
    WEEKDAY_FULL: WEEKDAY_FULL,
    getTheme: getTheme,
    setTheme: setTheme,
    initTheme: initTheme,
    onThemeChange: onThemeChange,
    getChartTheme: getChartTheme,
    normStr: normStr,
    cleanDisplay: cleanDisplay,
    isMissingSku: isMissingSku,
    escapeHtml: escapeHtml,
    formatIDR: formatIDR,
    formatCompactIDR: formatCompactIDR,
    formatNum: formatNum,
    formatPct: formatPct,
    formatSignedPct: formatSignedPct,
    getAchievementTier: getAchievementTier,
    formatMonthYear: formatMonthYear,
    normalizeMonthSelection: normalizeMonthSelection,
    formatSelectedMonthsLabel: formatSelectedMonthsLabel,
    formatShortDate: formatShortDate,
    formatShortDateRange: formatShortDateRange,
    formatDateTime: formatDateTime,
    formatJenisLabel: formatJenisLabel,
    formatBankLabel: formatBankLabel,
    assertLibrary: assertLibrary,
    sha256Hex: sha256Hex
  };

  /* ------------------------------------------------------------------------
     Shared Squarified Brick Board Helpers (Section 3 & Section 5)
     ------------------------------------------------------------------------ */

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

  var BANK_PALETTE_DARK = {
    'BCA': { fill: '#1D4ED8', bevel: '#60A5FA', shade: '#1E3A8A', text: '#FFFFFF' },
    'MANDIRI': { fill: '#0369A1', bevel: '#38BDF8', shade: '#0C4A6E', text: '#FFFFFF' },
    'BRI': { fill: '#0284C7', bevel: '#7DD3FC', shade: '#075985', text: '#FFFFFF' },
    'BNI': { fill: '#0F766E', bevel: '#2DD4BF', shade: '#134E4A', text: '#FFFFFF' },
    'CASH': { fill: '#047857', bevel: '#34D399', shade: '#064E3B', text: '#FFFFFF' },
    'KREDIVO': { fill: '#BE123C', bevel: '#FB7185', shade: '#881337', text: '#FFFFFF' },
    'INDODANA': { fill: '#6D28D9', bevel: '#A78BFA', shade: '#4C1D95', text: '#FFFFFF' },
    'BLIBLI INSTORE': { fill: '#4338CA', bevel: '#818CF8', shade: '#312E81', text: '#FFFFFF' },
    'HCI': { fill: '#C2410C', bevel: '#FB923C', shade: '#7C2D12', text: '#FFFFFF' },
    'TRADE IN': { fill: '#B45309', bevel: '#FBBF24', shade: '#78350F', text: '#FFFFFF' },
    '0 (UNKNOWN)': { fill: '#475569', bevel: '#CBD5E1', shade: '#1E293B', text: '#FFFFFF' },
    'CIMB NIAGA': { fill: '#9F1239', bevel: '#FDA4AF', shade: '#881337', text: '#FFFFFF' },
    'BSI': { fill: '#065F46', bevel: '#6EE7B7', shade: '#064E3B', text: '#FFFFFF' },
    'JENIUS': { fill: '#0E7490', bevel: '#22D3EE', shade: '#164E63', text: '#FFFFFF' },
    'AKULAKU': { fill: '#A21CAF', bevel: '#E879F9', shade: '#701A75', text: '#FFFFFF' },
    'PERMATA': { fill: '#3F6212', bevel: '#A3E635', shade: '#1A2E05', text: '#FFFFFF' },
    'MEGA': { fill: '#3730A3', bevel: '#A5B4FC', shade: '#1E1B4B', text: '#FFFFFF' },
    'DEBIT': { fill: '#1E40AF', bevel: '#93C5FD', shade: '#1E3A8A', text: '#FFFFFF' },
    'DANAMON': { fill: '#9A3412', bevel: '#FDBA74', shade: '#7C2D12', text: '#FFFFFF' },
    'BANK ASING': { fill: '#334155', bevel: '#94A3B8', shade: '#0F172A', text: '#FFFFFF' }
  };

  var BANK_PALETTE_LIGHT = {
    'BCA': { fill: '#1E40AF', bevel: '#60A5FA', shade: '#172554', text: '#FFFFFF' },
    'MANDIRI': { fill: '#0369A1', bevel: '#38BDF8', shade: '#075985', text: '#FFFFFF' },
    'BRI': { fill: '#0284C7', bevel: '#38BDF8', shade: '#0C4A6E', text: '#FFFFFF' },
    'BNI': { fill: '#0F766E', bevel: '#2DD4BF', shade: '#115E59', text: '#FFFFFF' },
    'CASH': { fill: '#047857', bevel: '#34D399', shade: '#065F46', text: '#FFFFFF' },
    'KREDIVO': { fill: '#BE123C', bevel: '#FB7185', shade: '#9F1239', text: '#FFFFFF' },
    'INDODANA': { fill: '#6D28D9', bevel: '#A78BFA', shade: '#5B21B6', text: '#FFFFFF' },
    'BLIBLI INSTORE': { fill: '#4338CA', bevel: '#818CF8', shade: '#3730A3', text: '#FFFFFF' },
    'HCI': { fill: '#C2410C', bevel: '#FB923C', shade: '#9A3412', text: '#FFFFFF' },
    'TRADE IN': { fill: '#B45309', bevel: '#F59E0B', shade: '#78350F', text: '#FFFFFF' },
    '0 (UNKNOWN)': { fill: '#334155', bevel: '#94A3B8', shade: '#0F172A', text: '#FFFFFF' },
    'CIMB NIAGA': { fill: '#9F1239', bevel: '#FB7185', shade: '#881337', text: '#FFFFFF' },
    'BSI': { fill: '#065F46', bevel: '#34D399', shade: '#022C22', text: '#FFFFFF' },
    'JENIUS': { fill: '#0E7490', bevel: '#22D3EE', shade: '#155E75', text: '#FFFFFF' },
    'AKULAKU': { fill: '#A21CAF', bevel: '#E879F9', shade: '#86198F', text: '#FFFFFF' },
    'PERMATA': { fill: '#3F6212', bevel: '#84CC16', shade: '#365314', text: '#FFFFFF' },
    'MEGA': { fill: '#3730A3', bevel: '#818CF8', shade: '#312E81', text: '#FFFFFF' },
    'DEBIT': { fill: '#1E40AF', bevel: '#60A5FA', shade: '#172554', text: '#FFFFFF' },
    'DANAMON': { fill: '#9A3412', bevel: '#FB923C', shade: '#7C2D12', text: '#FFFFFF' },
    'BANK ASING': { fill: '#475569', bevel: '#CBD5E1', shade: '#1E293B', text: '#FFFFFF' }
  };

  var BANK_FALLBACK_PALETTE = [
    { fill: '#0369A1', bevel: '#38BDF8', shade: '#0C4A6E', text: '#FFFFFF' },
    { fill: '#0F766E', bevel: '#2DD4BF', shade: '#134E4A', text: '#FFFFFF' },
    { fill: '#4338CA', bevel: '#818CF8', shade: '#312E81', text: '#FFFFFF' },
    { fill: '#9D174D', bevel: '#F472B6', shade: '#831843', text: '#FFFFFF' },
    { fill: '#B45309', bevel: '#FBBF24', shade: '#78350F', text: '#FFFFFF' },
    { fill: '#1D4ED8', bevel: '#60A5FA', shade: '#1E3A8A', text: '#FFFFFF' },
    { fill: '#6D28D9', bevel: '#A78BFA', shade: '#4C1D95', text: '#FFFFFF' },
    { fill: '#047857', bevel: '#34D399', shade: '#064E3B', text: '#FFFFFF' },
    { fill: '#C2410C', bevel: '#FB923C', shade: '#7C2D12', text: '#FFFFFF' },
    { fill: '#334155', bevel: '#94A3B8', shade: '#0F172A', text: '#FFFFFF' }
  ];

  function hashStringKey(str) {
    var hash = 0;
    var s = String(str || '');
    for (var i = 0; i < s.length; i++) {
      hash = ((hash << 5) - hash) + s.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash);
  }

  function getBrandPalette(brandKey, isDark) {
    var key = normStr(brandKey);
    var map = isDark ? BB_PALETTE_DARK : BB_PALETTE_LIGHT;
    if (map[key]) return map[key];
    return BB_FALLBACK_PALETTE[hashStringKey(key) % BB_FALLBACK_PALETTE.length];
  }

  function getBankPalette(bankName, isDark) {
    var key = normStr(bankName);
    var map = isDark ? BANK_PALETTE_DARK : BANK_PALETTE_LIGHT;
    if (map[key]) return map[key];
    return BANK_FALLBACK_PALETTE[hashStringKey(key) % BANK_FALLBACK_PALETTE.length];
  }

  var brickMeasureCtx = null;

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

  function layoutBrickLines(candidates, gap, padY, innerW, bh, measureFn) {
    var measure = typeof measureFn === 'function' ? measureFn : measureBrickText;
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

  function defaultBrickValue(item) {
    if (!item) return 0;
    return Number(item.contrib !== undefined ? item.contrib : item.value);
  }

  function computeSquarifiedLayout(items, x, y, width, height, valueGetter) {
    var list = Array.isArray(items) ? items : [];
    if (!list.length || width <= 0 || height <= 0) return [];
    var getVal = typeof valueGetter === 'function' ? valueGetter : defaultBrickValue;

    var entries = [];
    var totalVal = 0;
    for (var i = 0; i < list.length; i++) {
      var v = Number(getVal(list[i]));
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

  function buildBrickGroup(rect, pal, plan, focusStroke, focusShadow) {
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

    var lines = (plan && plan.lines) || [];
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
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
  }

  SPVDash.BrickBoard = {
    getBrandPalette: getBrandPalette,
    getBankPalette: getBankPalette,
    measureText: measureBrickText,
    truncateTextToWidth: truncateTextToWidth,
    layoutLines: layoutBrickLines,
    computeSquarifiedLayout: computeSquarifiedLayout,
    buildBrickGroup: buildBrickGroup
  };
})(typeof window !== 'undefined' ? window : globalThis);
