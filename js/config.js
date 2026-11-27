/* ==========================================================================
   SPV Sales & Stock Dashboard - Configuration, Theme Tokens, Auth & Formatters
   NOTE: Client-side password gate is a UX front gate only, not real security.
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});

  // Default password: "ciks2026"
  // To change, run: node -e "console.log(require('crypto').createHash('sha256').update('NEW_PASS').digest('hex'))"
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
})(typeof window !== 'undefined' ? window : globalThis);
