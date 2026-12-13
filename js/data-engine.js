/* ==========================================================================
   SPV Sales & Stock Dashboard - Query & Aggregation Engine v2
   Multi-month queries across all 5 sections in <50ms over pre-aggregated cubes.
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});

  function getConfig() {
    return SPVDash.Config;
  }

  function daysInMonthUTC(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  function makeMonthSelection(monthsInput, fallbackMonth) {
    var cfg = getConfig();
    var arr = cfg.normalizeMonthSelection(monthsInput);
    if (!arr.length && fallbackMonth) {
      arr = cfg.normalizeMonthSelection([fallbackMonth]);
    }
    var set = Object.create(null);
    for (var i = 0; i < arr.length; i++) set[arr[i]] = true;
    return { list: arr, set: set };
  }

  function getStoreIdByKey(dataset, storeKey) {
    var normKey = getConfig().normStr(storeKey);
    if (!normKey || normKey === 'ALL') return -1;
    for (var i = 0; i < dataset.storeList.length; i++) {
      if (dataset.storeList[i].key === normKey) return dataset.storeList[i].id;
    }
    return -2;
  }

  /* Rev22: period helpers shared by compare period + Sales by Week. */
  function ymToObj(ym) {
    return { y: Math.floor(ym / 100), m: ym % 100 };
  }

  function primaryPrevYm(ym) {
    var o = ymToObj(ym);
    var m = o.m - 1;
    var y = o.y;
    if (m <= 0) {
      m = 12;
      y -= 1;
    }
    return { y: y, m: m };
  }

  function monthSelectionLatest(months, fallbackMonth) {
    var arr = Array.isArray(months) ? months.slice() : [];
    if (!arr.length) return fallbackMonth;
    arr.sort(function (a, b) { return a - b; });
    return arr[arr.length - 1];
  }

  // Monday-Sunday weeks clipped to the month. Week 1 starts on day 1 (even when
  // day 1 is not a Monday), every following week runs Mon-Sun, and the last
  // week is clipped to the month end.
  function buildMonthWeekBuckets(year, month) {
    var totalDays = daysInMonthUTC(year, month);
    var buckets = [];
    var cursor = 1;
    var index = 0;
    while (cursor <= totalDays) {
      var start = cursor;
      var end;
      if (index === 0) {
        var offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7; // 0 = Monday
        end = Math.min(totalDays, start + (6 - offset));
      } else {
        end = Math.min(totalDays, start + 6);
      }
      buckets.push({
        index: index + 1,
        label: 'Minggu ' + (index + 1),
        startDay: start,
        endDay: end,
        dayCount: end - start + 1
      });
      cursor = end + 1;
      index += 1;
    }
    return buckets;
  }

  function compareDayNet(mapObj, day) {
    var entry = mapObj && mapObj[day];
    return entry ? entry.net : 0;
  }

  function getBrandIdByKey(dataset, brandKey) {
    if (!brandKey || brandKey === 'ALL') return -1;
    for (var i = 0; i < dataset.brandList.length; i++) {
      if (dataset.brandList[i].key === brandKey) return dataset.brandList[i].id;
    }
    return -2;
  }

  function getJenisIdByKey(dataset, jenisKey) {
    if (!jenisKey || jenisKey === 'ALL') return -1;
    var list = dataset.jenisList || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === jenisKey) return list[i].id;
    }
    return -2;
  }

  function getBankIdByKey(dataset, bankKey) {
    if (!bankKey || bankKey === 'ALL') return -1;
    var list = dataset.bankList || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === bankKey) return list[i].id;
    }
    return -2;
  }

  function parseWorkbookFile(file, onProgress) {
    var emit = typeof onProgress === 'function' ? onProgress : function () {};
    getConfig().assertLibrary('XLSX', 'SheetJS (xlsx)');

    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onprogress = function (e) {
        if (e.lengthComputable) {
          emit(Math.min(6, Math.round((e.loaded / e.total) * 6)), 'Membaca file dari disk...');
        }
      };
      reader.onerror = function () {
        reject(new Error('Gagal membaca file Excel dari perangkat.'));
      };
      reader.onload = function () {
        var buffer = reader.result;
        if (typeof Worker !== 'undefined') {
          try {
            var worker = new Worker('./js/parser-worker.js');
            worker.onmessage = function (ev) {
              var msg = ev.data || {};
              if (msg.type === 'progress') {
                emit(msg.pct, msg.message);
              } else if (msg.type === 'done') {
                worker.terminate();
                resolve(msg.dataset);
              } else if (msg.type === 'error') {
                worker.terminate();
                reject(new Error(msg.message || 'Gagal memproses file Excel.'));
              }
            };
            worker.onerror = function () {
              worker.terminate();
              runMainThreadFallback(buffer, file.name, emit, resolve, reject);
            };
            worker.postMessage({ arrayBuffer: buffer, fileName: file.name }, [buffer]);
            return;
          } catch (workerErr) {
            // Fallback for restricted worker origins
          }
        }
        runMainThreadFallback(buffer, file.name, emit, resolve, reject);
      };
      reader.readAsArrayBuffer(file);
    });
  }

  function runMainThreadFallback(buffer, fileName, emit, resolve, reject) {
    emit(15, 'Memproses workbook Excel (mode langsung)...');
    setTimeout(async function () {
      try {
        if (!SPVDash.ParserCore || typeof SPVDash.ParserCore.parseArrayBuffer !== 'function') {
          throw new Error('Parser Excel belum termuat. Reload halaman.');
        }
        var ds = await SPVDash.ParserCore.parseArrayBuffer(buffer, fileName, emit, root.XLSX);
        resolve(ds);
      } catch (err) {
        reject(err);
      }
    }, 30);
  }

  /* ------------------------------------------------------------------------
     Section 1: Sales Overview (multi-select months + Monthly Trend + Brand Heatmap + VAS Brand)
     ------------------------------------------------------------------------ */

  function getSection1Data(dataset, filters) {
    var cfg = getConfig();
    var year = Number(filters.year);
    var availMonths = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [1];
    var msel = makeMonthSelection(filters.months || filters.month, availMonths[availMonths.length - 1]);
    var selectedMonths = msel.list;
    var monthSet = msel.set;

    var storeKey = filters.store || 'ALL';
    var storeId = getStoreIdByKey(dataset, storeKey);

    // Rev22: compare period (Trend tab only). Its day map is filled inside the
    // existing single pass over salesDaily below - no extra dataset pass.
    var primaryMonth = monthSelectionLatest(selectedMonths, selectedMonths[0]);
    var primaryLatestYm = year * 100 + primaryMonth;
    var compareEnabledRaw = filters.compareEnabled;
    var compareEnabled = compareEnabledRaw !== false && compareEnabledRaw !== 'false';
    var compareYear = Number(filters.compareYear);
    var compareMonth = Number(filters.compareMonth);
    var datasetYears = dataset.meta.years || [];
    if (!Number.isInteger(compareYear) || datasetYears.indexOf(compareYear) === -1) {
      compareYear = primaryPrevYm(primaryLatestYm).y;
    }
    var compareMonthsOfYear = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[compareYear]) || [];
    if (compareMonthsOfYear.length) {
      // Fallback when the requested month is not in the dataset: earliest
      // available month of that year. Series then simply has no data.
      if (compareMonthsOfYear.indexOf(compareMonth) === -1) {
        compareMonth = compareMonthsOfYear[0];
      }
    } else if (!(compareMonth >= 1 && compareMonth <= 12)) {
      compareMonth = primaryPrevYm(primaryLatestYm).m;
    }
    var compareYm = compareYear * 100 + compareMonth;
    var hmBrand = filters.heatmapBrand
      && cfg.SEVEN_BRANDS.indexOf(filters.heatmapBrand) !== -1
      ? filters.heatmapBrand
      : cfg.SEVEN_BRANDS[0];
    var hmBrandId = getBrandIdByKey(dataset, hmBrand);

    var storeById = dataset.storeList;
    var brandById = dataset.brandList;

    var minSalesYm = Infinity;
    var dailyLookup = Object.create(null); // "y|m|d" -> { net, qty, tx }
    var selectedDayMap = Object.create(null); // "m|d" -> { net, qty, tx, devNet, devQty }
    var compareDayMap = Object.create(null); // day -> { net, devNet, devQty } (compare month)
    var monthlyAllLookup = Object.create(null); // "y|m" -> net (for selected store)
    var monthlyAllHasData = Object.create(null); // "y|m" -> true if any store had sales in that month

    var totalNet = 0;
    var deviceNet = 0;
    var deviceQty = 0;
    var primaryLatestNetSum = 0; // net of the latest selected primary month (compare tooltip)

    // Single pass over salesDaily
    var salesDaily = dataset.salesDaily;
    for (var i = 0; i < salesDaily.length; i++) {
      var r = salesDaily[i];
      var ry = r[0], rm = r[1], rd = r[2], rStore = r[3];
      var ym = ry * 100 + rm;
      if (ym < minSalesYm) minSalesYm = ym;
      monthlyAllHasData[ry + '|' + rm] = true;

      if (storeId !== -1 && rStore !== storeId) continue;

      var k = ry + '|' + rm + '|' + rd;
      var slot = dailyLookup[k];
      if (!slot) {
        slot = { net: 0, qty: 0, tx: 0 };
        dailyLookup[k] = slot;
      }
      slot.net += r[4];
      slot.qty += r[5];
      slot.tx += r[6];

      var ymKey = ry + '|' + rm;
      monthlyAllLookup[ymKey] = (monthlyAllLookup[ymKey] || 0) + r[4];
      if (ym === primaryLatestYm) {
        primaryLatestNetSum += r[4];
      }

      if (ry === year && monthSet[rm]) {
        var mk = rm + '|' + rd;
        var sDay = selectedDayMap[mk];
        if (!sDay) {
          sDay = { net: 0, qty: 0, tx: 0, devNet: 0, devQty: 0 };
          selectedDayMap[mk] = sDay;
        }
        sDay.net += r[4];
        sDay.qty += r[5];
        sDay.tx += r[6];
        sDay.devQty += r[7];
        sDay.devNet += r[8];
        totalNet += r[4];
        deviceQty += r[7];
        deviceNet += r[8];
      }

      if (ym === compareYm) {
        var cDay = compareDayMap[rd];
        if (!cDay) {
          cDay = { net: 0, devNet: 0, devQty: 0 };
          compareDayMap[rd] = cDay;
        }
        cDay.net += r[4];
        cDay.devNet += r[8];
        cDay.devQty += r[7];
      }
    }

    // Chart 1: Sales by Brand + Static Brand Heatmap accumulation
    var brandNetMap = Object.create(null);
    for (var bi = 0; bi < cfg.SEVEN_BRANDS.length; bi++) {
      brandNetMap[cfg.SEVEN_BRANDS[bi]] = 0;
    }

    // Full-year Store x Month matrix for Static Brand Heatmap; Chart 1 stays filtered
    var hmCellMap = Object.create(null); // storeId|m -> { net, qty }

    var smb = dataset.salesMonthBrand;
    for (var mbi = 0; mbi < smb.length; mbi++) {
      var mbr = smb[mbi];
      if (mbr[0] !== year) continue;

      if (mbr[3] === hmBrandId) {
        var hKey = mbr[2] + '|' + mbr[1];
        var hSlot = hmCellMap[hKey];
        if (!hSlot) {
          hSlot = { net: 0, qty: 0 };
          hmCellMap[hKey] = hSlot;
        }
        hSlot.net += mbr[4];
        hSlot.qty += mbr[5];
      }

      if (!monthSet[mbr[1]]) continue;
      if (storeId !== -1 && mbr[2] !== storeId) continue;

      var bKey = brandById[mbr[3]] ? brandById[mbr[3]].key : '';
      if (brandNetMap[bKey] !== undefined) {
        brandNetMap[bKey] += mbr[4];
      }
    }

    var brandSalesTotal = 0;
    for (var bsi = 0; bsi < cfg.SEVEN_BRANDS.length; bsi++) {
      brandSalesTotal += brandNetMap[cfg.SEVEN_BRANDS[bsi]] || 0;
    }

    var brandSales = cfg.SEVEN_BRANDS.map(function (b) {
      var val = brandNetMap[b] || 0;
      return {
        brand: b,
        value: val,
        sharePct: brandSalesTotal > 0 ? (val / brandSalesTotal) * 100 : 0
      };
    }).sort(function (a, b) {
      return b.value - a.value;
    });

    // Build Static Brand Heatmap data (all stores alphabetical x 12 months Jan-Dec)
    var hmAllMonths = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    var hmStores = [];
    for (var hsi = 0; hsi < storeById.length; hsi++) {
      var stRow = storeById[hsi];
      if (!stRow.hasSales && !stRow.hasTarget) continue;
      hmStores.push({
        id: stRow.id,
        name: stRow.name,
        isActive: storeId === -1 || stRow.id === storeId
      });
    }
    hmStores.sort(function (a, b) {
      return a.name.localeCompare(b.name, 'id');
    });

    var hmCells = [];
    var hmYearMaxVal = 0;
    var hmMinVal = Infinity;
    var hmFilteredTotalNet = 0;
    var yearAvailMonths = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [];
    var yearDataMonthCount = yearAvailMonths.length > 0 ? yearAvailMonths.length : 12;
    var hmYearAvailSet = Object.create(null);
    for (var ymi = 0; ymi < yearAvailMonths.length; ymi++) {
      hmYearAvailSet[yearAvailMonths[ymi]] = true;
    }

    var hmStoreTotals = new Array(hmStores.length);
    var hmStoreQtys = new Array(hmStores.length);
    var hmMonthTotals = new Array(hmAllMonths.length);
    var hmMonthQtys = new Array(hmAllMonths.length);
    var hmMonthActiveStores = new Array(hmAllMonths.length);
    for (var siInit = 0; siInit < hmStores.length; siInit++) {
      hmStoreTotals[siInit] = 0;
      hmStoreQtys[siInit] = 0;
    }
    for (var miInit = 0; miInit < hmAllMonths.length; miInit++) {
      hmMonthTotals[miInit] = 0;
      hmMonthQtys[miInit] = 0;
      hmMonthActiveStores[miInit] = 0;
    }

    for (var sIdx = 0; sIdx < hmStores.length; sIdx++) {
      var sObj = hmStores[sIdx];
      for (var mIdx = 0; mIdx < hmAllMonths.length; mIdx++) {
        var mo = hmAllMonths[mIdx];
        var cell = hmCellMap[sObj.id + '|' + mo];
        var val = cell ? cell.net : 0;
        var qVal = cell ? cell.qty : 0;
        var isCellActive = Boolean(monthSet[mo]) && sObj.isActive;
        // Scale domain strictly reflects regular store x month cells (totals/averages excluded)
        if (val > hmYearMaxVal) hmYearMaxVal = val;
        if (val < hmMinVal) hmMinVal = val;
        if (isCellActive) hmFilteredTotalNet += val;

        hmStoreTotals[sIdx] += val;
        hmStoreQtys[sIdx] += qVal;
        hmMonthTotals[mIdx] += val;
        hmMonthQtys[mIdx] += qVal;
        if (val !== 0) hmMonthActiveStores[mIdx] += 1;

        hmCells.push({
          xIdx: mIdx,
          yIdx: sIdx,
          month: mo,
          storeId: sObj.id,
          storeName: sObj.name,
          value: val,
          qty: qVal,
          isActive: isCellActive
        });
      }
    }

    var hmStoreSummaries = hmStores.map(function (sObj2, idx) {
      var tot = hmStoreTotals[idx] || 0;
      return {
        storeId: sObj2.id,
        storeName: sObj2.name,
        isActive: sObj2.isActive,
        totalNet: tot,
        totalQty: hmStoreQtys[idx] || 0,
        avgNet: yearDataMonthCount > 0 ? tot / yearDataMonthCount : 0
      };
    });

    var hmGrandNet = 0;
    var hmGrandQty = 0;
    var hmMonthSummaries = hmAllMonths.map(function (mo2, idx) {
      var tot = hmMonthTotals[idx] || 0;
      var qTot = hmMonthQtys[idx] || 0;
      hmGrandNet += tot;
      hmGrandQty += qTot;
      return {
        month: mo2,
        label: cfg.MONTH_NAMES_ID[mo2 - 1] || String(mo2),
        fullLabel: cfg.formatMonthYear(year, mo2),
        isActive: Boolean(monthSet[mo2]),
        hasData: Boolean(hmYearAvailSet[mo2]) || tot !== 0,
        totalNet: tot,
        totalQty: qTot,
        activeStoreCount: hmMonthActiveStores[idx] || 0,
        avgNet: hmStores.length > 0 ? tot / hmStores.length : 0
      };
    });

    var hmGrandSummary = {
      totalNet: hmGrandNet,
      totalQty: hmGrandQty,
      yearDataMonthCount: yearDataMonthCount,
      storeCount: hmStores.length,
      avgPerMonth: yearDataMonthCount > 0 ? hmGrandNet / yearDataMonthCount : 0,
      avgPerStore: hmStores.length > 0 ? hmGrandNet / hmStores.length : 0,
      avgPerCell: (hmStores.length * yearDataMonthCount) > 0 ? hmGrandNet / (hmStores.length * yearDataMonthCount) : 0
    };

    // Chart 2: Daily Sales Trend across selectedMonths (supports single or multi-month selection)
    var multiMonthMode = selectedMonths.length > 1;
    var days = [];
    var dateKeys = [];
    var isWeekend = [];
    var weekdayNames = [];
    var seriesA = [];
    var seriesB = [];
    var seriesBDetails = [];
    var seriesC = [];
    var highestDay = null;
    var lowestDay = null;
    var hasAnyTx = false;
    var lastTxIdx = -1;

    for (var mi = 0; mi < selectedMonths.length; mi++) {
      var curM = selectedMonths[mi];
      var dInM = daysInMonthUTC(year, curM);
      var mShort = cfg.MONTH_NAMES_ID[curM - 1] || String(curM);

      var priorMonths = [];
      for (var offset = 1; offset <= 3; offset++) {
        var pm = curM - offset;
        var py = year;
        while (pm <= 0) {
          pm += 12;
          py -= 1;
        }
        if (py * 100 + pm >= minSalesYm) {
          priorMonths.push({ y: py, m: pm, maxDays: daysInMonthUTC(py, pm) });
        }
      }

      for (var day = 1; day <= dInM; day++) {
        var cur = selectedDayMap[curM + '|' + day] || { net: 0, qty: 0, tx: 0, devNet: 0, devQty: 0 };
        var utcDayTrend = new Date(Date.UTC(year, curM - 1, day)).getUTCDay();
        var lbl = multiMonthMode ? (day + ' ' + mShort) : String(day);
        days.push(lbl);
        dateKeys.push({ year: year, month: curM, day: day, label: lbl });
        isWeekend.push(utcDayTrend === 0 || utcDayTrend === 6);
        weekdayNames.push(cfg.WEEKDAY_FULL[(utcDayTrend + 6) % 7]);
        seriesA.push(cur.net);

        var idxGlobal = seriesA.length - 1;
        if (cur.tx > 0) {
          hasAnyTx = true;
          lastTxIdx = idxGlobal;
          if (!highestDay || cur.net > highestDay.value) {
            highestDay = { day: day, year: year, month: curM, value: cur.net, tx: cur.tx, idx: idxGlobal };
          }
          if (!lowestDay || cur.net < lowestDay.value) {
            lowestDay = { day: day, year: year, month: curM, value: cur.net, tx: cur.tx, idx: idxGlobal };
          }
        }

        var priorSum = 0;
        var priorCnt = 0;
        var priorLabels = [];
        for (var pIdx = 0; pIdx < priorMonths.length; pIdx++) {
          var pMo = priorMonths[pIdx];
          if (day <= pMo.maxDays) {
            var pData = dailyLookup[pMo.y + '|' + pMo.m + '|' + day];
            var pVal = pData ? pData.net : 0;
            priorSum += pVal;
            priorCnt++;
            priorLabels.push((cfg.MONTH_NAMES_ID[pMo.m - 1] || pMo.m) + ' ' + pMo.y + ': ' + cfg.formatIDR(pVal));
          }
        }
        seriesB.push(priorCnt > 0 ? priorSum / priorCnt : null);
        seriesBDetails.push({ count: priorCnt, breakdown: priorLabels });

        // Trailing 10-day moving average
        var wStart = Math.max(0, idxGlobal - 9);
        var wSum = 0;
        for (var wi = wStart; wi <= idxGlobal; wi++) {
          wSum += seriesA[wi];
        }
        seriesC.push(wSum / (idxGlobal - wStart + 1));
      }
    }

    // Rev35: cutoff for the actual line only. Future days must not be plotted
    // as zero. Cutoff = last index with a transaction inside the active filter
    // scope (not calendar today), so data uploaded yesterday stops yesterday.
    // Fully elapsed past periods are never truncated (real zero days stay).
    var trendNow = (filters && filters._nowDate instanceof Date) ? filters._nowDate : new Date();
    var trendNowYm = trendNow.getFullYear() * 100 + (trendNow.getMonth() + 1);
    var trendAllMonthsPast = selectedMonths.every(function (sm) {
      return (year * 100 + sm) < trendNowYm;
    });
    var actualCutoffIdx = trendAllMonthsPast ? null : lastTxIdx;

    // Monthly Trend + MoM Growth % across selected months
    var monthlyTrend = selectedMonths.map(function (m) {
      var curNet = monthlyAllLookup[year + '|' + m] || 0;
      var prevM = m - 1;
      var prevY = year;
      if (prevM <= 0) {
        prevM = 12;
        prevY -= 1;
      }
      var hasPrevMonthInDataset = Boolean(monthlyAllHasData[prevY + '|' + prevM]);
      var prevNet = hasPrevMonthInDataset ? (monthlyAllLookup[prevY + '|' + prevM] || 0) : null;
      var momPct = (prevNet != null && prevNet !== 0) ? ((curNet - prevNet) / Math.abs(prevNet)) * 100 : null;
      return {
        year: year,
        month: m,
        label: cfg.MONTH_NAMES_ID[m - 1] || String(m),
        fullLabel: cfg.formatMonthYear(year, m),
        net: curNet,
        prevYear: prevY,
        prevMonth: prevM,
        prevLabel: cfg.formatMonthYear(prevY, prevM),
        prevNet: prevNet,
        momPct: momPct
      };
    });

    // Chart 3: Average by Day of Week (DEVICE only, Mon..Sun).
    // Divisor fix 2026-12-07 (Pak Andri): occurrences count only days covered
    // by data for the selected store, not the full calendar month. A partial
    // month used to divide by 4-5 occurrences per weekday including future
    // days with zero sales, so averages came out far too low and a weekday
    // with no elapsed day yet showed Rp 0 (e.g. Dec 1-6 of 31 days: Monday
    // had 0 occurrences in data but was divided by 4). Same cap-by-max-data
    // rule as computeWindowDaysForPeriod() for runrate.
    var dowBuckets = [];
    for (var wi2 = 0; wi2 < 7; wi2++) {
      dowBuckets.push({
        label: cfg.WEEKDAY_LABELS[wi2],
        fullLabel: cfg.WEEKDAY_FULL[wi2],
        occurrences: 0,
        totalValue: 0,
        totalQty: 0,
        avgValue: 0,
        avgQty: 0
      });
    }
    var dowMaxDay = 0; // m*100+d of the latest day with sales in this store/period
    for (var dk in selectedDayMap) {
      var dp = dk.split('|');
      var dv = Number(dp[0]) * 100 + Number(dp[1]);
      if (dv > dowMaxDay) dowMaxDay = dv;
    }
    for (var mi2 = 0; mi2 < selectedMonths.length; mi2++) {
      var m2 = selectedMonths[mi2];
      var dCount2 = daysInMonthUTC(year, m2);
      for (var day2 = 1; day2 <= dCount2; day2++) {
        // Skip days after the last day covered by data: future days of a
        // partial month must not dilute the average.
        if (dowMaxDay > 0 && (m2 * 100 + day2) > dowMaxDay) continue;
        var utcDay = new Date(Date.UTC(year, m2 - 1, day2)).getUTCDay();
        var monIdx = (utcDay + 6) % 7;
        var sDay2 = selectedDayMap[m2 + '|' + day2];
        dowBuckets[monIdx].occurrences += 1;
        if (sDay2) {
          dowBuckets[monIdx].totalValue += sDay2.devNet;
          dowBuckets[monIdx].totalQty += sDay2.devQty;
        }
      }
    }
    for (var di = 0; di < 7; di++) {
      var occ = dowBuckets[di].occurrences;
      dowBuckets[di].avgValue = occ > 0 ? dowBuckets[di].totalValue / occ : 0;
      dowBuckets[di].avgQty = occ > 0 ? dowBuckets[di].totalQty / occ : 0;
    }

    function summarizeDowRange(indices) {
      var occSum = 0, valSum = 0, qtySum = 0;
      for (var ii = 0; ii < indices.length; ii++) {
        var b = dowBuckets[indices[ii]];
        occSum += b.occurrences;
        valSum += b.totalValue;
        qtySum += b.totalQty;
      }
      return {
        occurrences: occSum,
        totalValue: valSum,
        totalQty: qtySum,
        avgValue: occSum > 0 ? valSum / occSum : 0,
        avgQty: occSum > 0 ? qtySum / occSum : 0
      };
    }

    var dayOfWeekSummary = {
      weekday: summarizeDowRange([0, 1, 2, 3]),
      weekend: summarizeDowRange([4, 5, 6]),
      overall: summarizeDowRange([0, 1, 2, 3, 4, 5, 6])
    };

    /* ---------------------------------------------------------------------
       Rev22: Sales by Week (primary, always returned) + compare period
       (Trend tab). Both reuse the DEVICE-only, cap-at-latest-data-day rule.
       --------------------------------------------------------------------- */
    function buildDowSeries(yearVal, monthVal, dayMap, maxDay) {
      var buckets = [];
      var bi;
      for (bi = 0; bi < 7; bi++) {
        buckets.push({
          label: cfg.WEEKDAY_LABELS[bi],
          fullLabel: cfg.WEEKDAY_FULL[bi],
          occurrences: 0,
          totalValue: 0,
          totalQty: 0,
          avgValue: 0,
          avgQty: 0
        });
      }
      var totalDays = maxDay > 0 ? Math.min(maxDay, daysInMonthUTC(yearVal, monthVal))
        : daysInMonthUTC(yearVal, monthVal);
      for (var dayVal = 1; dayVal <= totalDays; dayVal++) {
        var utcDayVal = new Date(Date.UTC(yearVal, monthVal - 1, dayVal)).getUTCDay();
        var idxVal = (utcDayVal + 6) % 7;
        var entry = dayMap[dayVal];
        buckets[idxVal].occurrences += 1;
        if (entry) {
          buckets[idxVal].totalValue += entry.devNet;
          buckets[idxVal].totalQty += entry.devQty;
        }
      }
      for (bi = 0; bi < 7; bi++) {
        var occVal = buckets[bi].occurrences;
        buckets[bi].avgValue = occVal > 0 ? buckets[bi].totalValue / occVal : 0;
        buckets[bi].avgQty = occVal > 0 ? buckets[bi].totalQty / occVal : 0;
      }
      function sumRange(indices) {
        var occSum = 0, valSum = 0, qtySum = 0;
        for (var ii = 0; ii < indices.length; ii++) {
          var bkt = buckets[indices[ii]];
          occSum += bkt.occurrences;
          valSum += bkt.totalValue;
          qtySum += bkt.totalQty;
        }
        return {
          occurrences: occSum,
          totalValue: valSum,
          totalQty: qtySum,
          avgValue: occSum > 0 ? valSum / occSum : 0,
          avgQty: occSum > 0 ? qtySum / occSum : 0
        };
      }
      return {
        buckets: buckets,
        summary: {
          weekday: sumRange([0, 1, 2, 3]),
          weekend: sumRange([4, 5, 6]),
          overall: sumRange([0, 1, 2, 3, 4, 5, 6])
        },
        maxDay: maxDay,
        totalDays: totalDays,
        hasData: maxDay > 0
      };
    }

    // Sales by Week: latest selected primary month only, Total Net, Mon-Sun
    // weeks clipped to the month. Days after the latest data day are not
    // zero: a fully future week is null and a running week sums elapsed days.
    var weekTotalDays = daysInMonthUTC(year, primaryMonth);
    var weekMaxDay = 0;
    for (var wdk in selectedDayMap) {
      var wdp = wdk.split('|');
      if (Number(wdp[0]) !== primaryMonth) continue;
      var wdv = Number(wdp[1]);
      if (wdv > weekMaxDay) weekMaxDay = wdv;
    }
    var weekBuckets = buildMonthWeekBuckets(year, primaryMonth).map(function (wb) {
      var start = wb.startDay;
      var end = wb.endDay;
      var label = wb.label;
      var startLabel = start + '-' + end + ' ' + (cfg.MONTH_NAMES_ID[primaryMonth - 1] || primaryMonth);
      if (weekMaxDay <= 0 || start > weekMaxDay) {
        return {
          index: wb.index,
          label: label,
          startDay: start,
          endDay: end,
          dayCount: wb.dayCount,
          net: null,
          elapsedDayCount: 0,
          isRunning: false,
          hasElapsed: false,
          rangeLabel: startLabel
        };
      }
      var elapsedEnd = Math.min(end, weekMaxDay);
      var sum = 0;
      // Elapsed days without transactions count as 0 (selectedDayMap is "m|d").
      for (var sd = start; sd <= elapsedEnd; sd++) {
        sum += compareDayNet(selectedDayMap, primaryMonth + '|' + sd);
      }
      return {
        index: wb.index,
        label: label,
        startDay: start,
        endDay: end,
        dayCount: wb.dayCount,
        net: sum,
        elapsedDayCount: elapsedEnd - start + 1,
        isRunning: weekMaxDay >= start && weekMaxDay < end,
        hasElapsed: true,
        rangeLabel: startLabel
      };
    });
    var weeklySales = {
      year: year,
      month: primaryMonth,
      label: cfg.MONTH_NAMES_ID[primaryMonth - 1] || String(primaryMonth),
      fullLabel: cfg.formatMonthYear(year, primaryMonth),
      isMultiMonth: selectedMonths.length > 1,
      monthsLabel: cfg.formatSelectedMonthsLabel(year, selectedMonths),
      latestDataDay: weekMaxDay,
      totalDays: weekTotalDays,
      hasData: weekMaxDay > 0,
      buckets: weekBuckets
    };

    var compare = null;
    if (compareEnabled) {
      var compareFullLabel = cfg.formatMonthYear(compareYear, compareMonth);
      var compareMonthLabel = cfg.MONTH_NAMES_ID[compareMonth - 1] || String(compareMonth);
      var compareHasData = Boolean(monthlyAllHasData[compareYear + '|' + compareMonth]);
      var compareNet = compareHasData ? (monthlyAllLookup[compareYear + '|' + compareMonth] || 0) : null;
      var comparePrev = primaryPrevYm(compareYm);
      var compareHasPrev = Boolean(monthlyAllHasData[comparePrev.y + '|' + comparePrev.m]);
      var comparePrevNet = compareHasPrev ? (monthlyAllLookup[comparePrev.y + '|' + comparePrev.m] || 0) : null;
      var compareMomPct = (compareNet != null && comparePrevNet != null && comparePrevNet !== 0)
        ? ((compareNet - comparePrevNet) / Math.abs(comparePrevNet)) * 100
        : null;

      var compareDowMaxDay = 0;
      for (var cdk in compareDayMap) {
        var cdv = Number(cdk);
        if (cdv > compareDowMaxDay) compareDowMaxDay = cdv;
      }
      var compareDow = buildDowSeries(compareYear, compareMonth, compareDayMap, compareDowMaxDay);

      var primaryLatestNet = primaryLatestNetSum;
      var compareVsPrimaryPct = (compareNet != null && primaryLatestNet !== 0)
        ? ((compareNet - primaryLatestNet) / Math.abs(primaryLatestNet)) * 100
        : null;

      var compareWeekTotalDays = daysInMonthUTC(compareYear, compareMonth);
      var compareWeekBuckets = buildMonthWeekBuckets(compareYear, compareMonth).map(function (cb) {
        var cStart = cb.startDay;
        var cEnd = cb.endDay;
        var cStartLabel = cStart + '-' + cEnd + ' ' + compareMonthLabel;
        if (compareDowMaxDay <= 0 || cStart > compareDowMaxDay) {
          return {
            index: cb.index,
            label: cb.label,
            startDay: cStart,
            endDay: cEnd,
            dayCount: cb.dayCount,
            net: null,
            elapsedDayCount: 0,
            isRunning: false,
            hasElapsed: false,
            rangeLabel: cStartLabel
          };
        }
        var cElapsedEnd = Math.min(cEnd, compareDowMaxDay);
        var cSum = 0;
        for (var csd = cStart; csd <= cElapsedEnd; csd++) {
          cSum += compareDayNet(compareDayMap, csd);
        }
        return {
          index: cb.index,
          label: cb.label,
          startDay: cStart,
          endDay: cEnd,
          dayCount: cb.dayCount,
          net: cSum,
          elapsedDayCount: cElapsedEnd - cStart + 1,
          isRunning: compareDowMaxDay >= cStart && compareDowMaxDay < cEnd,
          hasElapsed: true,
          rangeLabel: cStartLabel
        };
      });

      compare = {
        year: compareYear,
        month: compareMonth,
        label: compareMonthLabel,
        fullLabel: compareFullLabel,
        legendLabel: compareFullLabel + ' (pembanding)',
        hasData: compareHasData,
        net: compareNet,
        prevYear: comparePrev.y,
        prevMonth: comparePrev.m,
        prevLabel: cfg.formatMonthYear(comparePrev.y, comparePrev.m),
        prevNet: comparePrevNet,
        momPct: compareMomPct,
        primaryLatestYm: primaryLatestYm,
        primaryLatestNet: primaryLatestNet,
        vsPrimaryPct: compareVsPrimaryPct,
        latestDataDay: compareDowMaxDay,
        totalDays: compareWeekTotalDays,
        dayOfWeek: compareDow.buckets,
        dayOfWeekSummary: compareDow.summary,
        weeklySales: {
          year: compareYear,
          month: compareMonth,
          fullLabel: compareFullLabel,
          latestDataDay: compareDowMaxDay,
          totalDays: compareWeekTotalDays,
          hasData: compareDowMaxDay > 0,
          buckets: compareWeekBuckets
        }
      };
    }

    var radarDays = [];
    var maxAsp = 0;
    var hasRadarData = false;
    var peakDay = null;
    var lowDay = null;
    var overallAvgAsp = deviceQty > 0 ? deviceNet / deviceQty : 0;
    for (var ri = 0; ri < 7; ri++) {
      var rb = dowBuckets[ri];
      var asp = rb.totalQty > 0 ? rb.totalValue / rb.totalQty : 0;
      var dayObj = {
        label: rb.label,
        fullLabel: rb.fullLabel,
        net: rb.totalValue,
        qty: rb.totalQty,
        asp: asp
      };
      radarDays.push(dayObj);
      if (rb.totalQty > 0) {
        hasRadarData = true;
        if (asp > maxAsp) maxAsp = asp;
        if (!peakDay || asp > peakDay.asp) peakDay = dayObj;
        if (!lowDay || asp < lowDay.asp) lowDay = dayObj;
      }
    }
    if (overallAvgAsp > maxAsp) maxAsp = overallAvgAsp;

    // Chart 4: Attach Rate & Value + Expandable Brand Breakdown for VAS Insurance & Provider
    var accMap = Object.create(null);
    var accTotalQty = 0, accTotalNet = 0;
    var vasInsQty = 0, vasInsNet = 0;
    var vasProvQty = 0, vasProvNet = 0;
    var vasTotalQty = 0, vasTotalNet = 0;

    var smc = dataset.salesMonthCat;
    for (var ci = 0; ci < smc.length; ci++) {
      var cr = smc[ci];
      if (cr[0] !== year || !monthSet[cr[1]]) continue;
      if (storeId !== -1 && cr[2] !== storeId) continue;

      var c3 = cr[3];
      var c2 = cr[4] || 'LAINNYA';
      var cQty = cr[5];
      var cNet = cr[6];

      if (c3 === 1) {
        accTotalQty += cQty;
        accTotalNet += cNet;
        if (!accMap[c2]) accMap[c2] = { name: c2, qty: 0, net: 0 };
        accMap[c2].qty += cQty;
        accMap[c2].net += cNet;
      } else if (c3 === 2) {
        vasTotalQty += cQty;
        vasTotalNet += cNet;
        if (c2 === 'INSURANCE') {
          vasInsQty += cQty;
          vasInsNet += cNet;
        } else {
          vasProvQty += cQty;
          vasProvNet += cNet;
        }
      }
    }

    var insBrandMap = Object.create(null);
    var provBrandMap = Object.create(null);
    var smvb = dataset.salesMonthVasBrand || [];
    for (var vbi = 0; vbi < smvb.length; vbi++) {
      var vbr = smvb[vbi];
      if (vbr[0] !== year || !monthSet[vbr[1]]) continue;
      if (storeId !== -1 && vbr[2] !== storeId) continue;
      var grp = vbr[3]; // 0 = Insurance, 1 = Provider
      var bLabel = brandById[vbr[4]] ? brandById[vbr[4]].key : 'LAINNYA';
      var targetMap = grp === 0 ? insBrandMap : provBrandMap;
      if (!targetMap[bLabel]) targetMap[bLabel] = { brand: bLabel, qty: 0, net: 0 };
      targetMap[bLabel].qty += vbr[5];
      targetMap[bLabel].net += vbr[6];
    }

    function calcAr(qty) {
      return deviceQty > 0 ? (qty / deviceQty) * 100 : 0;
    }

    function buildVasBrands(mapObj) {
      return Object.values(mapObj).map(function (b) {
        return { brand: b.brand, qty: b.qty, net: b.net, ar: calcAr(b.qty) };
      }).sort(function (a, b) {
        return b.qty - a.qty || b.net - a.net;
      });
    }

    var accSubs = Object.keys(accMap).map(function (k) {
      var item = accMap[k];
      return { name: item.name, qty: item.qty, net: item.net, ar: calcAr(item.qty) };
    }).sort(function (a, b) {
      return b.ar - a.ar || b.net - a.net;
    });

    var vasSubs = [];
    if (vasInsQty > 0 || vasInsNet !== 0) {
      vasSubs.push({
        key: 'insurance',
        name: 'Insurance',
        qty: vasInsQty,
        net: vasInsNet,
        ar: calcAr(vasInsQty),
        brands: buildVasBrands(insBrandMap)
      });
    }
    if (vasProvQty > 0 || vasProvNet !== 0) {
      vasSubs.push({
        key: 'provider',
        name: 'Provider',
        qty: vasProvQty,
        net: vasProvNet,
        ar: calcAr(vasProvQty),
        brands: buildVasBrands(provBrandMap)
      });
    }
    vasSubs.sort(function (a, b) { return b.ar - a.ar; });

    // Chart 5: Store Contribution (all stores for Year + selectedMonths, highlighting selected store)
    var storeNetAll = Object.create(null);
    var totalAreaNet = 0;
    for (var sdi = 0; sdi < salesDaily.length; sdi++) {
      var sdr = salesDaily[sdi];
      if (sdr[0] === year && monthSet[sdr[1]]) {
        storeNetAll[sdr[3]] = (storeNetAll[sdr[3]] || 0) + sdr[4];
        totalAreaNet += sdr[4];
      }
    }
    var storeContribution = [];
    for (var si2 = 0; si2 < storeById.length; si2++) {
      var stObj = storeById[si2];
      var sVal = storeNetAll[stObj.id] || 0;
      var isSel = storeId !== -1 && stObj.id === storeId;
      if (sVal !== 0 || isSel) {
        storeContribution.push({
          storeId: stObj.id,
          storeKey: stObj.key,
          storeName: stObj.name,
          value: sVal,
          sharePct: totalAreaNet > 0 ? (sVal / totalAreaNet) * 100 : 0,
          isSelected: isSel
        });
      }
    }
    storeContribution.sort(function (a, b) { return b.value - a.value; });

    // Achievement per Store & Achievement by Brand (summed across selectedMonths)
    var targetByStore = Object.create(null);
    var brandTargetMap = Object.create(null);
    for (var bti = 0; bti < cfg.SEVEN_BRANDS.length; bti++) {
      brandTargetMap[cfg.SEVEN_BRANDS[bti]] = 0;
    }
    var targetedStoreSet = Object.create(null);
    var hasTargetForPeriod = false;
    for (var ti = 0; ti < dataset.targets.length; ti++) {
      var tg = dataset.targets[ti];
      if (tg.year === year && monthSet[tg.month]) {
        hasTargetForPeriod = true;
        targetByStore[tg.storeId] = (targetByStore[tg.storeId] || 0) + tg.totalTarget;
        if (storeId === -1 || tg.storeId === storeId) {
          if (tg.totalTarget > 0) targetedStoreSet[tg.storeId] = true;
          for (var btIdx = 0; btIdx < cfg.SEVEN_BRANDS.length; btIdx++) {
            var brandKey = cfg.SEVEN_BRANDS[btIdx];
            brandTargetMap[brandKey] += tg.brands[brandKey] || 0;
          }
        }
      }
    }

    var achievementRows = [];
    var achActualSum = 0;
    var achTargetSum = 0;
    if (hasTargetForPeriod) {
      for (var asi = 0; asi < storeById.length; asi++) {
        var stItem = storeById[asi];
        if (!stItem.hasSales && !stItem.hasTarget) continue;
        if (storeId !== -1 && stItem.id !== storeId) continue;

        var actual = storeNetAll[stItem.id] || 0;
        var tgt = targetByStore[stItem.id] > 0 ? targetByStore[stItem.id] : null;
        var pct = tgt != null ? (actual / tgt) * 100 : null;
        if (tgt != null) {
          achActualSum += actual;
          achTargetSum += tgt;
        }
        achievementRows.push({
          storeId: stItem.id,
          storeName: stItem.name,
          actual: actual,
          target: tgt,
          achPct: pct
        });
      }
      achievementRows.sort(function (a, b) {
        if (a.achPct == null && b.achPct == null) return b.actual - a.actual;
        if (a.achPct == null) return 1;
        if (b.achPct == null) return -1;
        return b.achPct - a.achPct;
      });
    }

    var brandAchievementRows = [];
    if (hasTargetForPeriod) {
      brandAchievementRows = cfg.SEVEN_BRANDS.map(function (b) {
        var bNet = brandNetMap[b] || 0;
        var bTgt = brandTargetMap[b] > 0 ? brandTargetMap[b] : null;
        return {
          brand: b,
          net: bNet,
          target: bTgt,
          achPct: bTgt != null ? (bNet / bTgt) * 100 : null
        };
      }).sort(function (a, b) {
        if (a.achPct == null && b.achPct == null) return b.net - a.net;
        if (a.achPct == null) return 1;
        if (b.achPct == null) return -1;
        return b.achPct - a.achPct;
      });
    }

    var overallAchPct = null;
    var overallTarget = null;
    if (hasTargetForPeriod && achTargetSum > 0) {
      overallAchPct = (achActualSum / achTargetSum) * 100;
      overallTarget = achTargetSum;
    }

    // Estimasi % Achievement for active current period (hidden for past months)
    var now = (filters && filters._nowDate instanceof Date) ? filters._nowDate : new Date();
    var nowYear = now.getFullYear();
    var nowMonth = now.getMonth() + 1;
    var nowDay = Math.max(1, now.getDate());
    var lastSelectedMo = selectedMonths[selectedMonths.length - 1];
    var isPastPeriod = (year < nowYear) || (year === nowYear && lastSelectedMo < nowMonth);
    var includesCurrentMonth = (year === nowYear) && Boolean(monthSet[nowMonth]);
    var hasFutureMonth = (year > nowYear) || (year === nowYear && lastSelectedMo > nowMonth);

    var estimasiAchPct = null;
    var estimasiMeta = null;
    if (!isPastPeriod && includesCurrentMonth && !hasFutureMonth && overallTarget != null && overallTarget > 0) {
      var elapsedDays = 0;
      var totalPeriodDays = 0;
      for (var emi = 0; emi < selectedMonths.length; emi++) {
        var em = selectedMonths[emi];
        var dim = daysInMonthUTC(year, em);
        totalPeriodDays += dim;
        if (em < nowMonth) {
          elapsedDays += dim;
        } else if (em === nowMonth) {
          elapsedDays += Math.min(nowDay, dim);
        }
      }
      if (elapsedDays > 0 && totalPeriodDays > 0) {
        estimasiAchPct = (((achActualSum / elapsedDays) * totalPeriodDays) / overallTarget) * 100;
        estimasiMeta = {
          elapsedDays: elapsedDays,
          totalDays: totalPeriodDays,
          currentDay: nowDay,
          isMultiMonth: selectedMonths.length > 1
        };
      }
    }

    // Rev23: Daily Target helper - built once per query, reused by the
    // buildDailyTarget() call in the return object below.
    var taskDayLookupBuilt = buildTaskSalesDayLookup(dataset, year, primaryMonth);

    return {
      selectedMonths: selectedMonths,
      hasSalesData: hasAnyTx || totalNet !== 0 || deviceQty !== 0,
      kpis: {
        totalNet: totalNet,
        deviceNet: deviceNet,
        deviceQty: deviceQty,
        overallAchPct: overallAchPct,
        overallTarget: overallTarget,
        remainingTarget: overallTarget != null ? (overallTarget - totalNet) : null,
        estimasiAchPct: estimasiAchPct,
        estimasiMeta: estimasiMeta,
        targetedStoreCount: Object.keys(targetedStoreSet).length,
        monthCount: selectedMonths.length,
        accArPct: calcAr(accTotalQty),
        accNet: accTotalNet,
        vasArPct: calcAr(vasTotalQty),
        vasNet: vasTotalNet
      },
      brandSales: brandSales,
      dailyTrend: {
        multiMonthMode: multiMonthMode,
        days: days,
        dateKeys: dateKeys,
        isWeekend: isWeekend,
        weekdayNames: weekdayNames,
        seriesA: seriesA,
        seriesB: seriesB,
        seriesBDetails: seriesBDetails,
        seriesC: seriesC,
        highestDay: highestDay,
        lowestDay: lowestDay,
        actualCutoffIdx: actualCutoffIdx
      },
      monthlyTrend: monthlyTrend,
      weeklySales: weeklySales,
      compare: compare,
      dayOfWeek: dowBuckets,
      dayOfWeekSummary: dayOfWeekSummary,
      weekdayAsp: {
        hasData: hasRadarData,
        days: radarDays,
        maxAsp: maxAsp,
        overallAvgAsp: overallAvgAsp,
        totalDeviceNet: deviceNet,
        totalDeviceQty: deviceQty,
        peakDay: peakDay,
        lowDay: lowDay
      },
      attachRate: {
        deviceQty: deviceQty,
        acc: { qty: accTotalQty, net: accTotalNet, ar: calcAr(accTotalQty), rows: accSubs },
        vas: { qty: vasTotalQty, net: vasTotalNet, ar: calcAr(vasTotalQty), rows: vasSubs }
      },
      brandHeatmap: {
        brand: hmBrand,
        year: year,
        months: hmAllMonths.map(function (m) {
          return {
            month: m,
            label: cfg.MONTH_NAMES_ID[m - 1] || String(m),
            fullLabel: cfg.formatMonthYear(year, m),
            isActive: Boolean(monthSet[m])
          };
        }),
        stores: hmStores,
        cells: hmCells,
        storeSummaries: hmStoreSummaries,
        monthSummaries: hmMonthSummaries,
        grandSummary: hmGrandSummary,
        maxVal: hmYearMaxVal,
        minVal: Number.isFinite(hmMinVal) ? hmMinVal : 0,
        totalNet: hmFilteredTotalNet,
        activeStoreId: storeId
      },
      storeContribution: {
        totalAreaNet: totalAreaNet,
        selectedStoreName: storeId >= 0 && storeById[storeId] ? storeById[storeId].name : null,
        slices: storeContribution
      },
      achievement: {
        hasTargetForPeriod: hasTargetForPeriod,
        rows: achievementRows
      },
      brandAchievement: {
        hasTargetForPeriod: hasTargetForPeriod,
        rows: brandAchievementRows
      },
      // Rev23: Daily Target (Section 1 "Daily Target" sub-tab). Latest selected
      // primary month only; prior months are read from dataset.salesDaily and,
      // when the parser kept them, from the Task raw-sales rows.
      dailyTarget: buildDailyTarget(dataset, filters, {
        year: year,
        primaryMonth: primaryMonth,
        storeId: storeId,
        selectedDayMap: selectedDayMap,
        taskDayLookup: taskDayLookupBuilt,
        hasTaskLookup: Object.keys(taskDayLookupBuilt).length > 0
      }, dateKeys)
    };
  }

  // Rev23: defensive scan of the Task raw-sales rows kept by the parser.
  // Returns "y|m|d|storeId" -> Total Net for the requested year+month only.
  // Guarded so dashboards running on an older parser/IndexedDB cache simply
  // report no prior-month sales cells instead of throwing.
  function buildTaskSalesDayLookup(dataset, year, month) {
    var lookup = Object.create(null);
    var ar = dataset.salesDailyRaw;
    if (!ar || !ar.length) return lookup;
    for (var i = 0; i < ar.length; i++) {
      var r = ar[i];
      if (!r || r.length < 6) continue;
      var key = r[0] + '|' + r[1] + '|' + r[2] + '|' + r[3];
      lookup[key] = (lookup[key] || 0) + (Number(r[5]) || 0);
    }
    return lookup;
  }

  /* ------------------------------------------------------------------------
     Rev24: Indonesian national holidays + collective leave (cuti bersama).
     Source: Surat Keputusan Bersama (SKB) 3 Menteri - libur nasional dan cuti
     bersama 2025 & 2026. Kept verbatim; do NOT add or remove dates.
       https://www.kemenkopmk.go.id/  (SKB 3 Menteri 2025, incl. the 18 Aug 2025
       cuti bersama amendment)
       https://www.setneg.go.id/     (SKB 3 Menteri 2026)
     Format: 'YYYY-MM-DD': 'Nama libur' - "CB " prefix = cuti bersama.
     Extend this table when the next SKB is issued; years without an entry get
     no holiday weighting (see buildHolidayWeighting).
     ------------------------------------------------------------------------ */
  var HOLIDAY_CALENDAR_ID = {
    // 2025 - 28 dates (18 libur nasional + 10 cuti bersama)
    '2025-01-01': 'Tahun Baru',
    '2025-01-27': 'Isra Mikraj',
    '2025-01-28': 'CB Imlek',
    '2025-01-29': 'Imlek',
    '2025-03-28': 'CB Nyepi',
    '2025-03-29': 'Nyepi',
    '2025-03-31': 'Idulfitri',
    '2025-04-01': 'Idulfitri',
    '2025-04-02': 'CB Idulfitri',
    '2025-04-03': 'CB Idulfitri',
    '2025-04-04': 'CB Idulfitri',
    '2025-04-07': 'CB Idulfitri',
    '2025-04-18': 'Jumat Agung',
    '2025-04-20': 'Paskah',
    '2025-05-01': 'Hari Buruh',
    '2025-05-12': 'Waisak',
    '2025-05-13': 'CB Waisak',
    '2025-05-29': 'Kenaikan Yesus Kristus',
    '2025-05-30': 'CB Kenaikan',
    '2025-06-01': 'Hari Lahir Pancasila',
    '2025-06-06': 'Iduladha',
    '2025-06-09': 'CB Iduladha',
    '2025-06-27': 'Tahun Baru Islam',
    '2025-08-17': 'HUT Kemerdekaan RI',
    '2025-08-18': 'CB Kemerdekaan',
    '2025-09-05': 'Maulid Nabi',
    '2025-12-25': 'Natal',
    '2025-12-26': 'CB Natal',
    // 2026 - 25 dates (17 libur nasional + 8 cuti bersama)
    '2026-01-01': 'Tahun Baru',
    '2026-01-16': 'Isra Mikraj',
    '2026-02-16': 'CB Imlek',
    '2026-02-17': 'Imlek',
    '2026-03-18': 'CB Nyepi',
    '2026-03-19': 'Nyepi',
    '2026-03-20': 'CB Idulfitri',
    '2026-03-21': 'Idulfitri',
    '2026-03-22': 'Idulfitri',
    '2026-03-23': 'CB Idulfitri',
    '2026-03-24': 'CB Idulfitri',
    '2026-04-03': 'Jumat Agung',
    '2026-04-05': 'Paskah',
    '2026-05-01': 'Hari Buruh',
    '2026-05-14': 'Kenaikan Yesus Kristus',
    '2026-05-15': 'CB Kenaikan',
    '2026-05-27': 'Iduladha',
    '2026-05-28': 'CB Iduladha',
    '2026-05-31': 'Waisak',
    '2026-06-01': 'Hari Lahir Pancasila',
    '2026-06-16': 'Tahun Baru Islam',
    '2026-08-17': 'HUT Kemerdekaan RI',
    '2026-08-25': 'Maulid Nabi',
    '2026-12-24': 'CB Natal',
    '2026-12-25': 'Natal'
  };

  // Fallback multiplier when no usable historical sample exists (business
  // floor agreed in the brief, and the upper clamp of every estimate).
  var HOLIDAY_MULTIPLIER_FALLBACK = 1.25;
  var HOLIDAY_MULTIPLIER_MIN = 1.0;
  var HOLIDAY_MULTIPLIER_MAX = 3.0;

  function holidayKeyOf(y, m, d) {
    return y + '-' + (m < 10 ? '0' + m : m) + '-' + (d < 10 ? '0' + d : d);
  }

  function holidayNameOf(y, m, d) {
    return HOLIDAY_CALENDAR_ID[holidayKeyOf(y, m, d)] || null;
  }

  function holidayDatesOfMonth(y, m) {
    var out = [];
    var prefix = y + '-' + (m < 10 ? '0' + m : m) + '-';
    for (var key in HOLIDAY_CALENDAR_ID) {
      if (key.indexOf(prefix) !== 0) continue;
      if (!Object.prototype.hasOwnProperty.call(HOLIDAY_CALENDAR_ID, key)) continue;
      out.push({ day: Number(key.slice(8, 10)), key: key, name: HOLIDAY_CALENDAR_ID[key] });
    }
    out.sort(function (a, b) { return a.day - b.day; });
    return out;
  }

  /* ------------------------------------------------------------------------
     Rev24: Holiday uplift multiplier for the target month.
     Sample = historical day cells strictly BEFORE the target month in the
     dataset (same store selection, only days covered by data). Holiday days
     are compared with the mean of equivalent normal days - same weekday,
     non-holiday, same month position where possible (first/second/... same
     weekday, i.e. day offset 1/8/15/22/29), falling back to every non-holiday
     day of that weekday in the sample.
     Order: (1) store-scoped sample, (2) all-stores sample, (3) 1.25.
     Result is clamped to [1.0, 3.0].
     ------------------------------------------------------------------------ */
  function buildHolidayWeighting(dataset, year, month, storeId, targetYm) {
    var scopedStore = storeId !== -1 && storeId !== -2;
    var samples = {};
    if (scopedStore) {
      samples.scoped = { store: storeId, holidaySum: 0, holidayCnt: 0, normal: {}, normalTot: [], normalCnt: 0 };
    }
    samples.all = { store: -1, holidaySum: 0, holidayCnt: 0, normal: {}, normalTot: [], normalCnt: 0 };

    var salesDaily = dataset.salesDaily || [];
    for (var i = 0; i < salesDaily.length; i++) {
      var r = salesDaily[i];
      if (!r) continue;
      var ry = r[0], rm = r[1], rd = r[2], rStore = r[3];
      if (!(ry * 100 + rm < targetYm)) continue;
      var net = Number(r[4]) || 0;
      if (net < 0) net = 0; // same clamp as the weight sweep
      var isHol = Boolean(holidayNameOf(ry, rm, rd));
      var dow = (new Date(Date.UTC(ry, rm - 1, rd)).getUTCDay() + 6) % 7; // 0 = Senin
      var pos = Math.floor((rd - 1) / 7); // 0..4 = minggu ke-1..ke-5 bulan berjalan
      var slotNames = ['all'];
      if (scopedStore && rStore === storeId) slotNames.push('scoped');
      for (var s = 0; s < slotNames.length; s++) {
        var slot = samples[slotNames[s]];
        if (isHol) {
          slot.holidaySum += net;
          slot.holidayCnt += 1;
        } else {
          var bucket = slot.normal[dow + '|' + pos] || (slot.normal[dow + '|' + pos] = []);
          bucket.push(net);
          slot.normalTot.push(net);
          slot.normalCnt += 1;
        }
      }
    }

    function meanOf(arr) {
      if (!arr || !arr.length) return null;
      var sum = 0;
      for (var k = 0; k < arr.length; k++) sum += arr[k];
      return sum / arr.length;
    }

    function estimate(slot) {
      if (!slot || !(slot.holidayCnt > 0)) return null;
      var holMean = slot.holidaySum / slot.holidayCnt;
      var pool = [];
      for (var d = 0; d < 7; d++) {
        for (var p = 0; p < 5; p++) {
          var m0 = meanOf(slot.normal[d + '|' + p]);
          if (m0 != null) pool.push(m0);
        }
      }
      // Same-weekday / same-month-position normal days (day offset 1/8/15/22/29
      // equivalents) are the baseline; holidays that fall on the 29th+ of a
      // month or a position without normal days still resolve because every
      // normal day lands in exactly one weekday+position bucket.
      var normalMean = meanOf(pool);
      if (normalMean == null) return null;
      if (!(normalMean > 0) || !(holMean > 0)) return null;
      return { ratio: holMean / normalMean, holidayCnt: slot.holidayCnt, normalCnt: slot.normalCnt };
    }

    var scopedEst = scopedStore ? estimate(samples.scoped) : null;
    var allEst = estimate(samples.all);
    var chosen = null;
    var source = 'fallback';
    if (scopedEst) {
      chosen = scopedEst;
      source = 'store';
    } else if (allEst) {
      chosen = allEst;
      source = 'all-stores';
    }

    var raw = chosen ? chosen.ratio : HOLIDAY_MULTIPLIER_FALLBACK;
    var multiplier = Math.min(HOLIDAY_MULTIPLIER_MAX, Math.max(HOLIDAY_MULTIPLIER_MIN, raw));
    var clampNote = '';
    if (chosen && raw > HOLIDAY_MULTIPLIER_MAX) clampNote = 'dibatasi maksimum 3,0x';
    else if (chosen && raw < HOLIDAY_MULTIPLIER_MIN) clampNote = 'dibatasi minimum 1,0x';

    var sourceLabel;
    if (source === 'store') {
      sourceLabel = 'baseline historis toko terpilih';
    } else if (source === 'all-stores') {
      sourceLabel = scopedStore
        ? 'baseline historis gabungan semua toko (sampel toko terpilih belum mencukupi)'
        : 'baseline historis gabungan semua toko';
    } else {
      sourceLabel = 'belum ada sampel historis hari libur yang memadai, memakai nilai baku 1,25x';
    }

    return {
      multi: multiplier,
      rawRatio: chosen ? chosen.ratio : null,
      source: source,
      sourceLabel: sourceLabel,
      clampNote: clampNote,
      holidaySampleDays: chosen ? chosen.holidayCnt : 0,
      normalSampleDays: chosen ? chosen.normalCnt : 0
    };
  }

  /* ------------------------------------------------------------------------
     Rev23: Daily Target (Section 1 "Daily Target" sub-tab)
     Monthly target = Total Target for the LATEST selected primary year+month
     (Target sheet, store filter applies; All Stores = sum of targeted stores).
     It is split across days of that month with weights from the historical
     Total Net contribution of the PRIOR months of the same store selection,
     combining day-of-week and day-of-month patterns:
     weight(day) = mean(total net of the same weekday over prior months)
                 + mean(total net of the same day-of-month over prior months).
     Negative historical days are clamped to 0, so they never pull a weight
     below zero (they are not treated as a counterweight either).
     Weights are normalised so daily targets sum EXACTLY to the monthly target;
     the rounding remainder goes to the last day of the month.
     Fallbacks: weekday-only (day-of-month signal all zero), day-of-month-only
     (weekday signal all zero), uniform (no usable history at all).
     ------------------------------------------------------------------------ */
  function buildDailyTarget(dataset, filters, ctx, dailyTrendDateKeys) {
    var cfg = getConfig();
    var year = ctx.year;
    var month = ctx.primaryMonth;
    var storeId = ctx.storeId;
    var selectedDayMap = ctx.selectedDayMap;
    var daysInMonth = daysInMonthUTC(year, month);

    var monthTarget = 0;
    var targetedStoreCount = 0;
    for (var ti = 0; ti < dataset.targets.length; ti++) {
      var tg = dataset.targets[ti];
      if (tg.year !== year || tg.month !== month) continue;
      if (storeId !== -1 && tg.storeId !== storeId) continue;
      var tgVal = Number(tg.totalTarget) || 0;
      if (tgVal > 0) targetedStoreCount += 1;
      monthTarget += tgVal;
    }

    var storeName = 'All Stores';
    if (storeId >= 0 && dataset.storeList[storeId]) {
      storeName = dataset.storeList[storeId].name;
    }
    var fullLabel = cfg.formatMonthYear(year, month);

    // Elapsed-day rule (same as the DOW divisor fix): a day counts as elapsed
    // when it is covered by data for this store/month, capped at "today" when
    // the month is the current calendar month.
    var latestDataDay = 0;
    for (var dk in selectedDayMap) {
      var dp = dk.split('|');
      if (Number(dp[0]) !== month) continue;
      var dNum = Number(dp[1]);
      if (dNum > latestDataDay) latestDataDay = dNum;
    }
    var now = (filters && filters._nowDate instanceof Date) ? filters._nowDate : new Date();
    var isCurrentMonth = (now.getFullYear() === year) && (now.getMonth() + 1 === month);
    if (isCurrentMonth) {
      latestDataDay = Math.min(latestDataDay, Math.max(1, now.getDate()));
    }
    latestDataDay = Math.min(latestDataDay, daysInMonth);
    var hasElapsed = latestDataDay > 0;

    // Historical Total Net cells (latest day covered by data, per store, per
    // month) for every month BEFORE the target month in the dataset.
    var monthLatestDay = Object.create(null); // "y|m" -> { latest, stores:{} }
    var targetYm = year * 100 + month;
    var salesDaily = dataset.salesDaily || [];
    for (var si = 0; si < salesDaily.length; si++) {
      var sr = salesDaily[si];
      var sYm = sr[0] * 100 + sr[1];
      if (sYm >= targetYm) continue;
      var mKey = sr[0] + '|' + sr[1];
      var mSlot = monthLatestDay[mKey];
      if (!mSlot) {
        mSlot = { latest: 0, stores: Object.create(null) };
        monthLatestDay[mKey] = mSlot;
      }
      // Stores with a history month that is complete on paper (>= 28 days).
      // Partially loaded months cannot be judged per store, so they fall back
      // to the blended lookup instead of silently reading zeros.
      if (sr[2] >= 28) mSlot.stores[sr[3]] = true;
      if (sr[2] > mSlot.latest) mSlot.latest = sr[2];
    }
    var hasScopedStore = storeId !== -1 && storeId !== -2;
    var hasTaskLookup = Boolean(ctx.hasTaskLookup);

    // The Task raw-sales rows currently only carry the target month (the parser
    // trims them to one month). They are therefore used for the elapsed days of
    // the month itself; prior months prefer the same dailyLookup that feeds the
    // Daily Trend card so both views always agree.
    // Fallback day lookup for prior months (only used when the Task raw-sales
    // rows are absent). dailyLookup inside getSection1Data blends every store,
    // so it is never used as the primary source for a specific store selection.
    var fallbackMonthLookup = Object.create(null);
    for (var fi = 0; fi < salesDaily.length; fi++) {
      var fr = salesDaily[fi];
      if (fr[0] * 100 + fr[1] >= targetYm) continue;
      var fKey = fr[0] + '|' + fr[1] + '|' + fr[2];
      fallbackMonthLookup[fKey] = (fallbackMonthLookup[fKey] || 0) + fr[4];
    }

    // Class index: 0..6 = Monday..Sunday. Within a class a raw cell stores
    // { net, cnt } with cnt = historical days accumulated to that class.
    var dowTotals = [];
    var domTotals = [];
    for (var ci = 0; ci < 7; ci++) dowTotals.push({ net: 0, cnt: 0 });
    for (var di = 0; di < 31; di++) domTotals.push({ net: 0, cnt: 0 });

    var priorMonthsUsed = 0;
    var priorDayCellsUsed = 0;

    function sweepMonth(y, m) {
      var mDays = daysInMonthUTC(y, m);
      var latest = 0;
      var storeLookup = null;
      var storeSlots = Object.create(null);
      var dm = y + '|' + m;
      var isTargetMonth = (y === year && m === month);
      var scopedPrior = false;
      if (isTargetMonth) {
        latest = latestDataDay;
        storeLookup = selectedDayMap;
      } else if (monthLatestDay[dm]) {
        latest = Math.min(monthLatestDay[dm].latest, mDays);
        storeSlots = monthLatestDay[dm].stores;
        scopedPrior = hasScopedStore && Boolean(storeSlots[storeId]);
      }
      if (!(latest > 0)) return 0;
      // Task raw-sales rows (same Total Net basis) are used for prior months only
      // when they really cover the selected store, otherwise the shared
      // dailyLookup keeps Daily Trend and Daily Target consistent.
      var useTaskCells = !isTargetMonth && hasTaskLookup && scopedPrior;
      var cells = 0;
      for (var d = 1; d <= Math.min(latest, mDays); d++) {
        var netD = 0;
        var hasStoreCell = hasScopedStore
          ? Boolean(storeSlots[storeId])
          : true;
        if (storeLookup) {
          var dayEntry = storeLookup[m + '|' + d];
          netD = dayEntry ? dayEntry.net : 0;
        } else if (hasStoreCell && useTaskCells) {
          netD = ctx.taskDayLookup[y + '|' + m + '|' + d + '|' + storeId] || 0;
        } else if (hasStoreCell) {
          // Prior months read the same blended dailyLookup as the Daily Trend card.
          var fbKey = y + '|' + m + '|' + d;
          netD = fallbackMonthLookup[fbKey] || 0;
        }
        if (netD < 0) netD = 0; // clamp: negatives never pull a weight down
        var dowIdx = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
        dowTotals[dowIdx].net += netD;
        dowTotals[dowIdx].cnt += 1;
        domTotals[d - 1].net += netD;
        domTotals[d - 1].cnt += 1;
        cells += 1;
      }
      return cells;
    }

    // (a) Prior months of the selected year, then prior months of earlier years.
    var scanYears = [year];
    var datasetYears = (dataset.meta && dataset.meta.years) || [];
    var earlierYears = [];
    for (var yi = 0; yi < datasetYears.length; yi++) {
      if (datasetYears[yi] < year) earlierYears.push(datasetYears[yi]);
    }
    earlierYears.sort(function (a, b) { return b - a; });
    for (var eyi = 0; eyi < earlierYears.length; eyi++) scanYears.push(earlierYears[eyi]);

    for (var syi = 0; syi < scanYears.length; syi++) {
      var scanYear = scanYears[syi];
      for (var sm = 12; sm >= 1; sm--) {
        if (scanYear * 100 + sm >= targetYm) continue;
        var cntCells = sweepMonth(scanYear, sm);
        if (cntCells > 0) {
          if (scanYear === year) priorMonthsUsed += 1;
          priorDayCellsUsed += cntCells;
        }
      }
    }

    var dowMean = dowTotals.map(function (t) { return t.cnt > 0 ? t.net / t.cnt : 0; });
    var domMean = domTotals.map(function (t) { return t.cnt > 0 ? t.net / t.cnt : 0; });

    var dowWeightSum = 0;
    for (var dwi = 0; dwi < 7; dwi++) dowWeightSum += dowMean[dwi];
    var domWeightSum = 0;
    for (var dfi = 0; dfi < 31; dfi++) domWeightSum += domMean[dfi];

    var rawWeights = [];
    var method = 'uniform';
    var methodLabel = 'bobot seragam';
    var totalWeight = 0;
    var wIdx;
    for (var wd = 1; wd <= daysInMonth; wd++) {
      var dowW = (new Date(Date.UTC(year, month - 1, wd)).getUTCDay() + 6) % 7;
      var domW = wd - 1;
      var w = 0;
      if (dowWeightSum > 0 && domWeightSum > 0) {
        w = dowMean[dowW] + domMean[domW];
        method = 'combined';
      } else if (dowWeightSum > 0) {
        w = dowMean[dowW];
        method = 'weekday';
      } else if (domWeightSum > 0) {
        w = domMean[domW];
        method = 'dayofmonth';
      } else {
        // No class has usable history: keep a positive seed so the cell is not
        // blank; the method below then downgrades to 'uniform' and overwrites
        // every weight with 1 anyway.
        w = 1;
      }
      if (!(w > 0)) w = 0;
      rawWeights.push(w);
      totalWeight += w;
    }

    if (method === 'combined') {
      methodLabel = 'bobot gabungan pola hari (Senin-Minggu) dan pola tanggal dari ' +
        (priorMonthsUsed > 0 ? priorMonthsUsed + ' bulan sebelumnya' : 'bulan-bulan historis') +
        (priorDayCellsUsed > 0 ? ' (' + priorDayCellsUsed + ' hari data)' : '');
    } else if (method === 'weekday') {
      methodLabel = 'bobot pola hari saja (data tanggal historis tidak mencukupi)';
    } else if (method === 'dayofmonth') {
      methodLabel = 'bobot pola tanggal saja (data hari historis tidak mencukupi)';
    }

    if (!(totalWeight > 0)) {
      method = 'uniform';
      methodLabel = 'bobot seragam (historis belum tersedia atau seluruhnya nol)';
      for (wIdx = 0; wIdx < daysInMonth; wIdx++) rawWeights[wIdx] = 1;
      totalWeight = daysInMonth;
    }

    // Rev24: holiday weighting. A holiday date of the target month multiplies
    // the existing weekday + day-of-month weight by the holiday uplift derived
    // from the historical baseline (see buildHolidayWeighting). Applied after
    // the uniform fallback so holiday days stay relatively larger even when no
    // history exists; normalisation below still hits the monthly target exactly.
    var holidays = holidayDatesOfMonth(year, month);
    var holidayInfo = null;
    var holidayDayMap = Object.create(null);
    var weightedDayCount = 0;
    if (holidays.length) {
      holidayInfo = buildHolidayWeighting(dataset, year, month, storeId, targetYm);
      var holMulti = holidayInfo.multi;
      for (var hIdx = 0; hIdx < holidays.length; hIdx++) {
        var hDef = holidays[hIdx];
        if (hDef.day > daysInMonth) continue;
        var hDayIdx = hDef.day - 1;
        var baseW = rawWeights[hDayIdx];
        if (!(baseW > 0)) baseW = 1; // uniform months keep a positive base
        rawWeights[hDayIdx] = baseW * holMulti;
        holidayDayMap[hDef.day] = hDef.name;
        weightedDayCount += 1;
      }
      totalWeight = 0;
      for (wIdx = 0; wIdx < daysInMonth; wIdx++) totalWeight += rawWeights[wIdx];
      if (!(totalWeight > 0)) {
        for (wIdx = 0; wIdx < daysInMonth; wIdx++) rawWeights[wIdx] = 1;
        totalWeight = daysInMonth;
        holidayDayMap = Object.create(null);
        weightedDayCount = 0;
        holidayInfo = null;
      }
    }

    var monthTargetRounded = Math.round(monthTarget);
    var cells2 = [];
    var allocatedSum = 0;
    var targetSum = 0;
    var actualMtd = 0;
    var elapsedTargetSum = 0;

    // Rev24: carry-over (sisa target) pass 1. Planned full-month targets are
    // computed first for every day; elapsed days keep them unchanged and the
    // actual MTD is summed here so the future pass can start from the real
    // remaining target.
    var plannedTargets = [];
    var plannedSum = 0;
    for (var pd = 1; pd <= daysInMonth; pd++) {
      var planned;
      if (pd === daysInMonth) {
        planned = monthTargetRounded - plannedSum; // remainder -> last day
      } else {
        planned = Math.round((monthTargetRounded * rawWeights[pd - 1]) / totalWeight);
      }
      plannedSum += planned;
      plannedTargets.push(planned);
      if (hasElapsed && pd <= latestDataDay) {
        var pdEntry = selectedDayMap[month + '|' + pd];
        actualMtd += pdEntry ? pdEntry.net : 0;
        elapsedTargetSum += planned;
      }
    }

    // Rev24 carry-over: remaining target = monthly target - actual MTD over the
    // elapsed days. Future days share it with the SAME weights (weekday + date
    // + holiday uplift) renormalised over future days only. Past days never
    // move. When MTD already covers the target the future snapshots are 0 (no
    // negative figures) and the state is flagged as tercapai.
    var remainTargetExact = hasElapsed ? (monthTargetRounded - actualMtd) : monthTargetRounded;
    var futureTargets = []; // per day 1..daysInMonth; null = not a future day
    var futureDayCount = 0;
    var totalDays2 = daysInMonth;
    var futureWeightSum = 0;
    for (var fw = 0; fw < totalDays2; fw++) {
      futureTargets.push(null);
      var isFutureFw = !(hasElapsed && (fw + 1) <= latestDataDay);
      if (isFutureFw) {
        futureDayCount += 1;
        futureWeightSum += rawWeights[fw];
      }
    }
    var hasFuture = futureDayCount > 0;
    var remainTargetRounded = Math.max(0, Math.round(remainTargetExact));
    var isTargetReached = hasElapsed && remainTargetExact <= 0;
    var futureTargetSum = 0;
    var carryOverActive = hasElapsed && hasFuture;
    if (hasFuture) {
      var fw2 = 0;
      for (var fd = 1; fd <= daysInMonth; fd++) {
        var isFutureFd = !(hasElapsed && fd <= latestDataDay);
        if (!isFutureFd) continue;
        fw2 += 1;
        var fDayTarget;
        if (isTargetReached) {
          fDayTarget = 0;
        } else if (fw2 === futureDayCount) {
          futureTargets[fd - 1] = remainTargetRounded - futureTargetSum; // remainder -> last future day
          futureTargetSum += futureTargets[fd - 1];
          continue;
        } else if (futureWeightSum > 0) {
          fDayTarget = Math.round((remainTargetRounded * rawWeights[fd - 1]) / futureWeightSum);
        } else {
          fDayTarget = Math.round(remainTargetRounded / futureDayCount);
        }
        futureTargets[fd - 1] = fDayTarget;
        futureTargetSum += fDayTarget;
      }
    }
    var staticFutureSum = 0;
    var carryFutureRatio = null;
    if (carryOverActive) {
      for (var sf = 0; sf < totalDays2; sf++) {
        if (futureTargets[sf] == null) continue;
        staticFutureSum += plannedTargets[sf];
      }
      carryFutureRatio = staticFutureSum > 0 ? (futureTargetSum / staticFutureSum) : null;
    }
    var dowLabelOf = function (dayNum) {
      return cfg.WEEKDAY_FULL[(new Date(Date.UTC(year, month - 1, dayNum)).getUTCDay() + 6) % 7];
    };
    var todayDay = (isCurrentMonth && now.getFullYear() === year && now.getMonth() + 1 === month)
      ? now.getDate() : null;

    for (var cd = 1; cd <= daysInMonth; cd++) {
      var plannedTargetCd = plannedTargets[cd - 1];
      var isElapsedCd = hasElapsed && cd <= latestDataDay;
      var isFutureCd = !isElapsedCd;
      var carryTarget = futureTargets[cd - 1];
      var dayTarget = (isFutureCd && carryTarget != null) ? carryTarget : plannedTargetCd;
      var isCarried = isFutureCd && carryTarget != null && carryTarget !== plannedTargetCd;
      targetSum += dayTarget;
      if (isElapsedCd) allocatedSum += dayTarget;

      var dayEntry2 = selectedDayMap[month + '|' + cd];
      var actualDay = dayEntry2 ? dayEntry2.net : 0;
      var isElapsed = isElapsedCd;
      var actualVal = isElapsed ? actualDay : null;
      var achPct = (isElapsed && dayTarget > 0) ? (actualDay / dayTarget) * 100 : null;
      cells2.push({
        day: cd,
        dowIndex: (new Date(Date.UTC(year, month - 1, cd)).getUTCDay() + 6) % 7,
        dowLabel: dowLabelOf(cd),
        weight: rawWeights[cd - 1],
        isHoliday: Boolean(holidayDayMap[cd]),
        holidayName: holidayDayMap[cd] || null,
        target: dayTarget,
        // Planned full-month figure, kept for transparency/tooltips.
        targetPlanned: plannedTargetCd,
        isCarried: isCarried,
        targetRaw: isElapsed
          ? (monthTarget * rawWeights[cd - 1]) / totalWeight
          : (isTargetReached ? 0 : (remainTargetExact * rawWeights[cd - 1]) / (futureWeightSum || 1)),
        isElapsed: isElapsed,
        isFuture: !isElapsed,
        isToday: todayDay === cd,
        actual: actualVal,
        achPct: achPct,
        hasTx: Boolean(dayEntry2 && dayEntry2.tx > 0)
      });
    }

    // Leading blanks so day 1 lands on its Monday-first weekday column.
    var leadingBlanks = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
    var trailingBlanks = (7 - ((leadingBlanks + daysInMonth) % 7)) % 7;
    var weeks = [];
    var cursor = 0;
    while (cursor < cells2.length) {
      weeks.push(cells2.slice(cursor, cursor + 7));
      cursor += 7;
    }

    var hasHistory = method === 'combined' || method === 'weekday' || method === 'dayofmonth';
    var fallbackNote = '';
    if (method === 'weekday') {
      fallbackNote = 'Data tanggal historis belum mencukupi, sehingga target harian hanya dibobot pola hari (Senin-Minggu) dari data yang tersedia.';
    } else if (method === 'dayofmonth') {
      fallbackNote = 'Data hari historis belum mencukupi, sehingga target harian hanya dibobot pola tanggal dari hari yang sudah berjalan.';
    } else if (method === 'uniform') {
      fallbackNote = 'Riwayat penjualan pembanding belum tersedia atau seluruhnya nol, sehingga target bulanan dibagi rata ke seluruh hari (bobot seragam).';
    }

    // Rev26: daily-target line for the Daily Sales Trend chart. The daily chart
    // plots EVERY selected month, while the calendar above covers the latest
    // selected primary month only. Per date key of the displayed trend: same
    // value as that month's calendar cell when it is the calendar month, and a
    // forward extension from the calendar month's effective weight model for
    // any other selected month (labels the chart subtitle accordingly).
    var trendDateKeys = Array.isArray(dailyTrendDateKeys) ? dailyTrendDateKeys : [];
    var hasTargetForTrend = monthTarget > 0; // same rule as the returned hasTarget
    // Weight of a day for the carry-over split of ANOTHER displayed month: the
    // canonical weekday + date weight (mean of the same weekday + mean of the
    // same day-of-month), with the calendar month's own history having no entry
    // for that date. Falls back to a flat weight, which keeps the sum exact.
    function monthWeightOfDayOfYear(tYear, tMonth, tDay) {
      var tDow = (new Date(Date.UTC(tYear, tMonth - 1, tDay)).getUTCDay() + 6) % 7;
      var tDom = tDay - 1;
      var tWeight = 0;
      if (dowWeightSum > 0) tWeight += dowMean[tDow];
      if (domWeightSum > 0) tWeight += domMean[tDom];
      return tWeight > 0 ? tWeight : 1;
    }
    var trendSeries = [];
    var trendDateInfo = [];
    // Carry-over remainder shared per OTHER displayed month (future days only,
    // same rule as the calendar: elapsed days of the calendar month keep their
    // plan, future days carry the remainder), so each month's line sums to the
    // remaining target rather than to a fake monthly figure.
    var otherMonthSplit = Object.create(null);
    for (var tdi = 0; tdi < trendDateKeys.length; tdi++) {
      var tk = trendDateKeys[tdi] || {};
      var tYear = Number(tk.year);
      var tMonth = Number(tk.month);
      var tDay = Number(tk.day);
      var isCalendarMonth = (tYear === year && tMonth === month);
      var tTarget = hasTargetForTrend ? 0 : null;
      var trendExtrapolated = false;
      if (hasTargetForTrend) {
        if (isCalendarMonth) {
          var calCell = cells2[tDay - 1];
          tTarget = calCell && calCell.target != null ? calCell.target : 0;
        } else {
          trendExtrapolated = true;
          var owKey = tYear + '|' + tMonth;
          var owSplit = otherMonthSplit[owKey];
          if (!owSplit) {
            var owDays = daysInMonthUTC(tYear, tMonth);
            var owWeights = [];
            var owWeightSum = 0;
            for (var owd = 1; owd <= owDays; owd++) {
              var owW = monthWeightOfDayOfYear(tYear, tMonth, owd);
              owWeights.push(owW);
              owWeightSum += owW;
            }
            var owTargets = [];
            var owSum = 0;
            for (var owd2 = 1; owd2 <= owDays; owd2++) {
              var owTarget;
              if (owd2 === owDays) {
                owTarget = remainTargetRounded - owSum; // remainder -> last day
              } else {
                owTarget = owWeightSum > 0
                  ? Math.round((remainTargetRounded * owWeights[owd2 - 1]) / owWeightSum)
                  : 0;
              }
              owSum += owTarget;
              owTargets.push(owTarget);
            }
            owSplit = { targets: owTargets, days: owDays };
            otherMonthSplit[owKey] = owSplit;
          }
          tTarget = (tDay >= 1 && tDay <= owSplit.days) ? owSplit.targets[tDay - 1] : 0;
        }
      }
      trendSeries.push(tTarget);
      trendDateInfo.push({
        year: tYear,
        month: tMonth,
        day: tDay,
        isCalendarMonth: isCalendarMonth,
        extrapolated: trendExtrapolated
      });
    }

    // Rev26: weekly target/actual for the "Target per Week" chart. Weeks are the
    // exact MONTH-ONLY buckets of Sales by Week (buildMonthWeekBuckets clips a
    // Mon-Sun week to the month edges, so a week never crosses a month
    // boundary). Target per week = sum of the calendar's effective daily
    // targets for that week. Actual per week = same elapsed-day rule as Sales by
    // Week (days after latestDataDay are not zero, a fully future week is null,
    // the running week sums elapsed days). Achievement compares the elapsed
    // actual with the elapsed part of the week target (the full-week figure is
    // reported separately).
    var dtWeekBuckets = buildMonthWeekBuckets(year, month);
    var dtWeeks = [];
    var dtWeeksTargetSum = 0;
    for (var dtwi = 0; dtwi < dtWeekBuckets.length; dtwi++) {
      var wb = dtWeekBuckets[dtwi];
      var wTarget = 0;
      var wElapsedTarget = 0;
      var wActualSum = 0;
      var wElapsedDayCount = 0;
      for (var wd2 = wb.startDay; wd2 <= wb.endDay; wd2++) {
        if (wd2 > daysInMonth) break;
        var wCell = cells2[wd2 - 1];
        if (wCell) wTarget += wCell.target || 0;
        var wIsElapsed = hasElapsed && wd2 <= latestDataDay;
        if (wIsElapsed) {
          if (wCell) wElapsedTarget += wCell.target || 0;
          wActualSum += wCell ? (wCell.actual || 0) : 0;
          wElapsedDayCount += 1;
        }
      }
      var wHasElapsed = wElapsedDayCount > 0;
      var wIsRunning = wHasElapsed && wElapsedDayCount < wb.dayCount;
      // Fully future week -> null (never a fake 0), same rule as Sales by Week.
      var wActual = wHasElapsed ? wActualSum : null;
      dtWeeksTargetSum += wTarget;
      dtWeeks.push({
        index: wb.index,
        label: wb.label,
        startDay: wb.startDay,
        endDay: wb.endDay,
        dayCount: wb.dayCount,
        rangeLabel: wb.startDay + '-' + wb.endDay + ' ' + (cfg.MONTH_NAMES_ID[month - 1] || month),
        target: wTarget,
        elapsedTarget: wElapsedTarget,
        actual: wActual,
        elapsedDayCount: wElapsedDayCount,
        hasElapsed: wHasElapsed,
        isRunning: wIsRunning,
        achPct: (wHasElapsed && wElapsedTarget > 0 && wActual != null)
          ? (wActual / wElapsedTarget) * 100
          : null,
        achVsFullWeekPct: (wActual != null && wTarget > 0) ? (wActual / wTarget) * 100 : null
      });
    }

    return {
      year: year,
      month: month,
      label: cfg.MONTH_NAMES_ID[month - 1] || String(month),
      fullLabel: fullLabel,
      monthTarget: monthTarget,
      monthTargetRounded: monthTargetRounded,
      targetSum: targetSum,
      targetSumMatches: targetSum === monthTargetRounded,
      targetedStoreCount: targetedStoreCount,
      storeName: storeName,
      storeKey: filters.store || 'ALL',
      hasTarget: monthTarget > 0,
      hasElapsed: hasElapsed,
      latestDataDay: latestDataDay,
      totalDays: daysInMonth,
      todayDay: todayDay,
      isCurrentMonth: isCurrentMonth,
      method: method,
      methodLabel: methodLabel,
      holidays: holidays.map(function (x) { return { day: x.day, name: x.name, key: x.key }; }),
      holidayMonth: holidays.length > 0,
      holidayWeightedDays: weightedDayCount,
      holidayMultiplier: holidayInfo ? holidayInfo.multi : null,
      holidayMultiplierRaw: holidayInfo ? holidayInfo.rawRatio : null,
      holidaySource: holidayInfo ? holidayInfo.source : null,
      holidaySourceLabel: holidayInfo ? holidayInfo.sourceLabel : null,
      holidayClampNote: holidayInfo ? holidayInfo.clampNote : '',
      holidaySampleDays: holidayInfo ? holidayInfo.holidaySampleDays : 0,
      holidayNormalSampleDays: holidayInfo ? holidayInfo.normalSampleDays : 0,
      priorMonthsUsed: priorMonthsUsed,
      priorDayCellsUsed: priorDayCellsUsed,
      hasHistory: hasHistory,
      fallbackNote: fallbackNote,
      allocateTotal: allocatedSum,
      actualMtd: actualMtd,
      elapsedTargetSum: elapsedTargetSum,
      // Rev24 carry-over summary (sisa target).
      staticTargetSum: plannedSum,
      remainTargetExact: remainTargetExact,
      remainTarget: remainTargetRounded,
      isTargetReached: isTargetReached,
      carryOverActive: carryOverActive,
      futureDayCount: futureDayCount,
      futureTargetSum: futureTargetSum,
      staticFutureSum: staticFutureSum,
      carryFutureRatio: carryFutureRatio,
      achievementMtdPct: elapsedTargetSum > 0 ? (actualMtd / elapsedTargetSum) * 100 : null,
      weekdayLabels: cfg.WEEKDAY_FULL.slice(),
      leadingBlanks: leadingBlanks,
      trailingBlanks: trailingBlanks,
      cells: cells2,
      weeks: weeks,
      // Rev26: Daily Sales Trend overlay (one entry per displayed day, null =
      // no monthly target at all) + weekly buckets for the Target per Week card.
      trendTargetSeries: trendSeries,
      trendTargetDates: trendDateInfo,
      trendTargetHasMixedMonths: trendDateInfo.some(function (x) { return !x.isCalendarMonth; }),
      trendTargetMonthLabel: fullLabel,
      weekly: dtWeeks,
      weeklyTargetSum: dtWeeksTargetSum,
      weeklyMatchesTargetSum: dtWeeksTargetSum === targetSum
    };
  }

  /* ------------------------------------------------------------------------
     Section 2: Top SKU (Top 10 Chart + Top 20 Table) + CATEGORY 2 + Weekday ASP Radar
     ------------------------------------------------------------------------ */

  function getSection2AvailableBrands(dataset, filters) {
    var cfg = getConfig();
    var year = Number(filters.year);
    var availMonths = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [1];
    var msel = makeMonthSelection(filters.months || filters.month, availMonths[availMonths.length - 1]);
    var monthSet = msel.set;

    var storeId = getStoreIdByKey(dataset, filters.store || 'ALL');
    var cat2Filter = filters.cat2 && filters.cat2 !== 'ALL' ? cfg.normStr(filters.cat2) : 'ALL';

    var brandIdsSeen = Object.create(null);
    var smbc = dataset.salesMonthBrandCat2 || [];
    for (var i = 0; i < smbc.length; i++) {
      var r = smbc[i];
      if (r[0] !== year || !monthSet[r[1]]) continue;
      if (storeId !== -1 && r[2] !== storeId) continue;
      if (cat2Filter !== 'ALL' && r[4] !== cat2Filter) continue;
      if (r[3] !== -1) brandIdsSeen[r[3]] = true;
    }

    return Object.keys(brandIdsSeen)
      .map(function (idStr) { return dataset.brandList[Number(idStr)]; })
      .filter(Boolean)
      .sort(function (a, b) { return a.key.localeCompare(b.key); });
  }

  function getSection2Data(dataset, filters) {
    var cfg = getConfig();
    var year = Number(filters.year);
    var availMonths = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [1];
    var msel = makeMonthSelection(filters.months || filters.month, availMonths[availMonths.length - 1]);
    var monthSet = msel.set;

    var storeId = getStoreIdByKey(dataset, filters.store || 'ALL');
    var brandId = getBrandIdByKey(dataset, filters.brand || 'ALL');
    var cat2Filter = filters.cat2 && filters.cat2 !== 'ALL' ? cfg.normStr(filters.cat2) : 'ALL';

    var filteredDeviceQty = 0;
    var filteredDeviceNet = 0;
    var smbc = dataset.salesMonthBrandCat2 || [];
    for (var i = 0; i < smbc.length; i++) {
      var mbr = smbc[i];
      if (mbr[0] !== year || !monthSet[mbr[1]]) continue;
      if (storeId !== -1 && mbr[2] !== storeId) continue;
      if (brandId !== -1 && mbr[3] !== brandId) continue;
      if (cat2Filter !== 'ALL' && mbr[4] !== cat2Filter) continue;
      filteredDeviceNet += mbr[5];
      filteredDeviceQty += mbr[6];
    }

    var skuMap = Object.create(null);
    var sms = dataset.salesMonthSku;
    for (var si = 0; si < sms.length; si++) {
      var r = sms[si];
      if (r[0] !== year || !monthSet[r[1]]) continue;
      if (storeId !== -1 && r[2] !== storeId) continue;
      if (brandId !== -1 && r[3] !== brandId) continue;
      if (cat2Filter !== 'ALL' && r[4] !== cat2Filter) continue;

      var skuId = r[5];
      var acc = skuMap[skuId];
      if (!acc) {
        var meta = dataset.skuList[skuId];
        var bName = dataset.brandList[r[3]] ? dataset.brandList[r[3]].key : '';
        acc = {
          skuId: skuId,
          sku: meta ? meta.name : String(skuId),
          brand: bName,
          cat2: r[4] || '',
          qty: 0,
          net: 0
        };
        skuMap[skuId] = acc;
      }
      acc.qty += r[6];
      acc.net += r[7];
    }

    var allSkus = Object.values(skuMap).map(function (item) {
      return {
        sku: item.sku,
        brand: item.brand,
        cat2: item.cat2,
        qty: item.qty,
        net: item.net,
        shareQtyPct: filteredDeviceQty > 0 ? (item.qty / filteredDeviceQty) * 100 : 0,
        shareValPct: filteredDeviceNet > 0 ? (item.net / filteredDeviceNet) * 100 : 0
      };
    });

    var topQty = allSkus.slice().sort(function (a, b) {
      return b.qty - a.qty || b.net - a.net;
    }).slice(0, 20);

    var topValue = allSkus.slice().sort(function (a, b) {
      return b.net - a.net || b.qty - a.qty;
    }).slice(0, 20);

    return {
      selectedMonths: msel.list,
      filteredDeviceQty: filteredDeviceQty,
      filteredDeviceNet: filteredDeviceNet,
      topQty: topQty,
      topValue: topValue
    };
  }

  /* ------------------------------------------------------------------------
     Section 3: Stock Treemap (SKU 2, QTY) & SKU 2 Runrate Panels
     ------------------------------------------------------------------------ */

  function getLatestSalesPeriod(dataset) {
    var years = dataset.meta.years || [];
    if (!years.length) return { year: null, month: null };
    var ly = years[years.length - 1];
    var ms = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[ly]) || [];
    return { year: ly, month: ms.length ? ms[ms.length - 1] : null };
  }

  function computeWindowDaysForPeriod(year, monthsList, maxYmd) {
    var maxParts = maxYmd ? maxYmd.split('-').map(Number) : null;
    var total = 0;
    for (var i = 0; i < monthsList.length; i++) {
      var m = monthsList[i];
      var dim = daysInMonthUTC(year, m);
      if (maxParts && maxParts[0] === year && maxParts[1] === m && maxParts[2] < dim) {
        total += maxParts[2];
      } else {
        total += dim;
      }
    }
    return Math.max(1, total);
  }

  function getSection3Data(dataset, filters) {
    var cfg = getConfig();
    var yearsAvail = dataset.meta.years || [];
    var fallbackYear = yearsAvail.length ? yearsAvail[yearsAvail.length - 1] : 2026;
    var year = Number(filters.year || fallbackYear);
    var availMonths = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [1];
    var msel = makeMonthSelection(filters.months || filters.month, availMonths[availMonths.length - 1]);
    var selectedMonths = msel.list;
    var monthSet = msel.set;

    var brandKey = filters.brand || 'ALL';
    var storeKey = filters.store || 'ALL';
    var storeId = getStoreIdByKey(dataset, storeKey);
    var brandId = getBrandIdByKey(dataset, brandKey);

    // 1. Target reference (summed across selected months for Store & Brand filters)
    var targetTotal = 0;
    var periodFoundInTarget = false;
    for (var ti = 0; ti < dataset.targets.length; ti++) {
      var tg = dataset.targets[ti];
      if (tg.year === year && monthSet[tg.month]) {
        periodFoundInTarget = true;
        if (storeId === -1 || tg.storeId === storeId) {
          if (brandKey === 'ALL') {
            targetTotal += tg.targetDevice || 0;
          } else if (tg.brands && tg.brands[brandKey] !== undefined) {
            targetTotal += tg.brands[brandKey] || 0;
          }
        }
      }
    }

    // 2. Stock Valuation & Treemap grouped by Brand -> SKU 2 (QTY), plus Full SKU stock maps for Runrate
    var totalStockValue = 0;
    var totalStockUnits = 0;
    var totalUnpricedUnits = 0;
    var missingSku2Units = 0;

    var stockBySku2 = Object.create(null); // sku2Id -> qty (treemap & distinct count)
    var stockBySku = Object.create(null); // rrSkuKey -> qty (runrate tables on full SKU basis)
    var stockByCatSku = Object.create(null); // cat2 -> { rrSkuKey -> { skuKey, sku, brand, qty } }
    var treemapBrandMap = Object.create(null); // brandKey -> { name, value, stockValue, childrenMap }
    var skuIdByNormKey = null;

    for (var si = 0; si < dataset.stockAgg.length; si++) {
      var sr = dataset.stockAgg[si];
      if (storeId !== -1 && sr[0] !== storeId) continue;
      if (brandId !== -1 && sr[1] !== brandId) continue;

      var sBrandKey = dataset.brandList[sr[1]] ? dataset.brandList[sr[1]].key : 'LAINNYA';
      var sCat2 = sr[2] || 'LAINNYA';
      var sSkuId = sr[3];
      var sSku2Id = sr[4];
      var units = sr[5];

      totalStockUnits += units;
      if (sSku2Id !== -1) {
        stockBySku2[sSku2Id] = (stockBySku2[sSku2Id] || 0) + units;
      } else {
        missingSku2Units += units;
      }

      // Resolve full SKU key for Runrate tables (fallback to SKU 2 if row has no SKU value)
      var rrSkuKey = '';
      var rrSkuLabel = '';
      if (sSkuId !== -1 && dataset.skuList[sSkuId]) {
        rrSkuKey = 'S:' + sSkuId;
        rrSkuLabel = dataset.skuList[sSkuId].name;
      } else if (sSku2Id !== -1 && dataset.sku2List[sSku2Id]) {
        if (!skuIdByNormKey) {
          skuIdByNormKey = Object.create(null);
          for (var ski = 0; ski < dataset.skuList.length; ski++) {
            if (dataset.skuList[ski]) skuIdByNormKey[dataset.skuList[ski].key] = dataset.skuList[ski].id;
          }
        }
        var s2Obj = dataset.sku2List[sSku2Id];
        var matchedSkuId = skuIdByNormKey[s2Obj.key];
        if (matchedSkuId !== undefined) {
          rrSkuKey = 'S:' + matchedSkuId;
          rrSkuLabel = dataset.skuList[matchedSkuId].name;
        } else {
          rrSkuKey = 'F:' + sSku2Id;
          rrSkuLabel = s2Obj.name;
        }
      }
      if (rrSkuKey) {
        stockBySku[rrSkuKey] = (stockBySku[rrSkuKey] || 0) + units;
        if (cfg.RUNRATE_CATEGORIES.indexOf(sCat2) !== -1) {
          if (!stockByCatSku[sCat2]) stockByCatSku[sCat2] = Object.create(null);
          if (!stockByCatSku[sCat2][rrSkuKey]) {
            stockByCatSku[sCat2][rrSkuKey] = { skuKey: rrSkuKey, sku: rrSkuLabel, brand: sBrandKey, qty: 0 };
          }
          stockByCatSku[sCat2][rrSkuKey].qty += units;
        }
      }

      var unitPrice = sSkuId !== -1 && dataset.skuList[sSkuId] ? dataset.skuList[sSkuId].unitPrice : null;
      var val = 0;
      if (unitPrice != null) {
        val = units * unitPrice;
        totalStockValue += val;
      } else {
        totalUnpricedUnits += units;
      }

      if (units <= 0) continue;
      var sku2Meta = sSku2Id !== -1 ? dataset.sku2List[sSku2Id] : null;
      var sku2Label = sku2Meta ? sku2Meta.name : '(Tanpa SKU 2)';
      var sku2MapKey = sSku2Id !== -1 ? String(sSku2Id) : '__MISSING__';

      if (!treemapBrandMap[sBrandKey]) {
        treemapBrandMap[sBrandKey] = {
          name: sBrandKey,
          value: 0,
          stockValue: 0,
          childrenMap: Object.create(null)
        };
      }
      var brNode = treemapBrandMap[sBrandKey];
      brNode.value += units;
      brNode.stockValue += val;

      if (!brNode.childrenMap[sku2MapKey]) {
        brNode.childrenMap[sku2MapKey] = {
          name: sku2Label,
          brand: sBrandKey,
          cat2: sCat2,
          value: 0,
          stockValue: 0
        };
      }
      brNode.childrenMap[sku2MapKey].value += units;
      brNode.childrenMap[sku2MapKey].stockValue += val;
    }

    var distinctSku2Count = Object.keys(stockBySku2).length;
    var treemapData = Object.values(treemapBrandMap)
      .map(function (bNode) {
        var children = Object.values(bNode.childrenMap)
          .map(function (c) {
            return {
              name: c.name,
              brand: c.brand,
              cat2: c.cat2,
              value: c.value,
              stockValue: c.stockValue,
              sharePct: totalStockUnits > 0 ? (c.value / totalStockUnits) * 100 : 0
            };
          })
          .sort(function (a, b) { return b.value - a.value; });
        return {
          name: bNode.name,
          value: bNode.value,
          stockValue: bNode.stockValue,
          sharePct: totalStockUnits > 0 ? (bNode.value / totalStockUnits) * 100 : 0,
          children: children
        };
      })
      .sort(function (a, b) { return b.value - a.value; });

    // 3. Runrate Tables grouped by full SKU (HP, TABLET, WEARABLE, LAPTOP)
    var latestPeriod = getLatestSalesPeriod(dataset);
    var useDefault3m = selectedMonths.length === 1 &&
      year === latestPeriod.year &&
      selectedMonths[0] === latestPeriod.month &&
      dataset.runrate3mSku &&
      dataset.runrate3mSku.length > 0;

    var catSkuMaps = {};
    for (var ci = 0; ci < cfg.RUNRATE_CATEGORIES.length; ci++) {
      catSkuMaps[cfg.RUNRATE_CATEGORIES[ci]] = Object.create(null);
    }

    var daysWindow = 1;
    var runrateLabel = '';

    if (useDefault3m) {
      daysWindow = dataset.meta.runrateWindow.days || 92;
      runrateLabel = 'Periode runrate 3 bulan terakhir: ' +
        (dataset.meta.runrateWindow.start || '-') + ' s/d ' +
        (dataset.meta.runrateWindow.end || '-') + ' (' + daysWindow + ' hari)';

      var rr = dataset.runrate3mSku;
      for (var rri = 0; rri < rr.length; rri++) {
        var rec = rr[rri];
        if (storeId !== -1 && rec[0] !== storeId) continue;
        if (brandId !== -1 && rec[1] !== brandId) continue;
        var cat2 = rec[2];
        if (!catSkuMaps[cat2]) continue;

        var rSkuId = rec[3];
        var rSkuKey = 'S:' + rSkuId;
        var existing = catSkuMaps[cat2][rSkuKey];
        if (!existing) {
          var metaSku = dataset.skuList[rSkuId];
          var bName2 = dataset.brandList[rec[1]] ? dataset.brandList[rec[1]].key : '';
          existing = {
            skuKey: rSkuKey,
            sku: metaSku ? metaSku.name : String(rSkuId),
            brand: bName2,
            qtyPeriod: 0
          };
          catSkuMaps[cat2][rSkuKey] = existing;
        }
        existing.qtyPeriod += rec[4];
      }
    } else if (selectedMonths.length === 1) {
      // Rolling 3 calendar months ending at selected (year, month)
      var endM = selectedMonths[0];
      var winSet = Object.create(null);
      var winDays = 0;
      var winPairs = [];
      for (var off = 2; off >= 0; off--) {
        var wm = endM - off;
        var wy = year;
        while (wm <= 0) { wm += 12; wy -= 1; }
        winSet[wy + '|' + wm] = true;
        winPairs.push({ y: wy, m: wm });
        winDays += computeWindowDaysForPeriod(wy, [wm], dataset.meta.dateRange.max);
      }
      daysWindow = Math.max(1, winDays);
      var firstWin = winPairs[0];
      var lastWin = winPairs[winPairs.length - 1];
      runrateLabel = 'Runrate 3 bln (' + cfg.MONTH_NAMES_ID[firstWin.m - 1] + ' ' + firstWin.y +
        ' s/d ' + cfg.MONTH_NAMES_ID[lastWin.m - 1] + ' ' + lastWin.y + ', ' + daysWindow + ' hari)';

      var sms = dataset.salesMonthSku || [];
      for (var s2i = 0; s2i < sms.length; s2i++) {
        var sr2 = sms[s2i];
        if (!winSet[sr2[0] + '|' + sr2[1]]) continue;
        if (storeId !== -1 && sr2[2] !== storeId) continue;
        if (brandId !== -1 && sr2[3] !== brandId) continue;
        var c2b = sr2[4];
        if (!catSkuMaps[c2b]) continue;

        var idSku = sr2[5];
        var keySku = 'S:' + idSku;
        var ex2 = catSkuMaps[c2b][keySku];
        if (!ex2) {
          var mObj = dataset.skuList[idSku];
          var b2Name = dataset.brandList[sr2[3]] ? dataset.brandList[sr2[3]].key : '';
          ex2 = {
            skuKey: keySku,
            sku: mObj ? mObj.name : String(idSku),
            brand: b2Name,
            qtyPeriod: 0
          };
          catSkuMaps[c2b][keySku] = ex2;
        }
        ex2.qtyPeriod += sr2[6];
      }
    } else {
      // Multi-month selection: compute runrate directly across the selected months
      daysWindow = computeWindowDaysForPeriod(year, selectedMonths, dataset.meta.dateRange.max);
      runrateLabel = 'Runrate periode terpilih: ' + cfg.formatSelectedMonthsLabel(year, selectedMonths, true) + ' (' + daysWindow + ' hari)';

      var smsm = dataset.salesMonthSku || [];
      for (var m2i = 0; m2i < smsm.length; m2i++) {
        var mr2 = smsm[m2i];
        if (mr2[0] !== year || !monthSet[mr2[1]]) continue;
        if (storeId !== -1 && mr2[2] !== storeId) continue;
        if (brandId !== -1 && mr2[3] !== brandId) continue;
        var c2m = mr2[4];
        if (!catSkuMaps[c2m]) continue;

        var idSkum = mr2[5];
        var keySkum = 'S:' + idSkum;
        var ex2m = catSkuMaps[c2m][keySkum];
        if (!ex2m) {
          var mmObj = dataset.skuList[idSkum];
          var b2mName = dataset.brandList[mr2[3]] ? dataset.brandList[mr2[3]].key : '';
          ex2m = {
            skuKey: keySkum,
            sku: mmObj ? mmObj.name : String(idSkum),
            brand: b2mName,
            qtyPeriod: 0
          };
          catSkuMaps[c2m][keySkum] = ex2m;
        }
        ex2m.qtyPeriod += mr2[6];
      }
    }

    // Union stocked SKUs so live search can inspect slow/zero-sales stock items too
    for (var ucIdx = 0; ucIdx < cfg.RUNRATE_CATEGORIES.length; ucIdx++) {
      var uCat = cfg.RUNRATE_CATEGORIES[ucIdx];
      var catStockMap = stockByCatSku[uCat];
      if (!catStockMap) continue;
      var sKeys = Object.keys(catStockMap);
      for (var sk = 0; sk < sKeys.length; sk++) {
        var skKey = sKeys[sk];
        if (!catSkuMaps[uCat][skKey]) {
          var stEntry = catStockMap[skKey];
          catSkuMaps[uCat][skKey] = {
            skuKey: skKey,
            sku: stEntry.sku,
            brand: stEntry.brand,
            qtyPeriod: 0
          };
        }
      }
    }

    // 4. Previous 30 days daily sales sparklines per full SKU (respecting Brand & Store filters)
    var lastSelMonth = selectedMonths[selectedMonths.length - 1];
    var monthEndUtcMs = Date.UTC(year, lastSelMonth - 1, daysInMonthUTC(year, lastSelMonth));
    var maxDatasetMs = monthEndUtcMs;
    if (dataset.meta.dateRange && dataset.meta.dateRange.max) {
      var mParts = dataset.meta.dateRange.max.split('-').map(Number);
      if (mParts.length === 3) {
        var maxDataUtc = Date.UTC(mParts[0], mParts[1] - 1, mParts[2]);
        if (maxDataUtc < monthEndUtcMs) maxDatasetMs = maxDataUtc;
      }
    }
    var sparkEndMs = maxDatasetMs;
    var sparkStartMs = sparkEndMs - 29 * 86400000;
    var sparkDayCount = 30;
    var sparkDateEnd = new Date(sparkEndMs);
    var sparkDateStart = new Date(sparkStartMs);
    var sparklineWindowLabel =
      cfg.formatShortDate(sparkDateStart.getUTCFullYear(), sparkDateStart.getUTCMonth() + 1, sparkDateStart.getUTCDate()) +
      ' s/d ' +
      cfg.formatShortDate(sparkDateEnd.getUTCFullYear(), sparkDateEnd.getUTCMonth() + 1, sparkDateEnd.getUTCDate());

    var sparkByCatSku = {};
    for (var sci = 0; sci < cfg.RUNRATE_CATEGORIES.length; sci++) {
      sparkByCatSku[cfg.RUNRATE_CATEGORIES[sci]] = Object.create(null);
    }
    var dSkuArr = dataset.salesDailySku || [];
    for (var dsi = 0; dsi < dSkuArr.length; dsi++) {
      var dsr = dSkuArr[dsi];
      if (storeId !== -1 && dsr[3] !== storeId) continue;
      if (brandId !== -1 && dsr[4] !== brandId) continue;
      var sCat = dsr[5];
      if (!sparkByCatSku[sCat]) continue;
      var rowUtcMs = Date.UTC(dsr[0], dsr[1] - 1, dsr[2]);
      if (rowUtcMs < sparkStartMs || rowUtcMs > sparkEndMs) continue;
      var dayIdx = Math.round((rowUtcMs - sparkStartMs) / 86400000);
      if (dayIdx < 0 || dayIdx >= sparkDayCount) continue;
      var sKey = 'S:' + dsr[6];
      var arr = sparkByCatSku[sCat][sKey];
      if (!arr) {
        arr = new Array(sparkDayCount);
        for (var zi = 0; zi < sparkDayCount; zi++) arr[zi] = 0;
        sparkByCatSku[sCat][sKey] = arr;
      }
      arr[dayIdx] += dsr[7];
    }

    var emptySpark = new Array(sparkDayCount);
    for (var ezi = 0; ezi < sparkDayCount; ezi++) emptySpark[ezi] = 0;

    var runrateTables = {};
    for (var cIdx = 0; cIdx < cfg.RUNRATE_CATEGORIES.length; cIdx++) {
      var catKey = cfg.RUNRATE_CATEGORIES[cIdx];
      var list = Object.values(catSkuMaps[catKey])
        .sort(function (a, b) {
          return b.qtyPeriod - a.qtyPeriod || (stockBySku[b.skuKey] || 0) - (stockBySku[a.skuKey] || 0) || a.sku.localeCompare(b.sku);
        })
        .map(function (item) {
          var stock = stockBySku[item.skuKey] || 0;
          var avgDaily = item.qtyPeriod / daysWindow;
          var daysLeft = avgDaily > 0 ? stock / avgDaily : null;
          var status = daysLeft == null ? 'none' : daysLeft < 7 ? 'danger' : daysLeft <= 14 ? 'warning' : 'ok';
          var sparkArr = sparkByCatSku[catKey][item.skuKey] || emptySpark;
          var sparkSum = 0;
          for (var sp = 0; sp < sparkArr.length; sp++) sparkSum += sparkArr[sp];
          return {
            sku: item.sku,
            brand: item.brand,
            qtyPeriod: item.qtyPeriod,
            stock: stock,
            avgDaily: avgDaily,
            daysLeft: daysLeft,
            status: status,
            spark30d: sparkArr,
            spark30dTotal: sparkSum
          };
        });
      runrateTables[catKey] = list;
    }

    return {
      selectedMonths: selectedMonths,
      totalStockValue: totalStockValue,
      totalStockUnits: totalStockUnits,
      totalUnpricedUnits: totalUnpricedUnits,
      missingSku2Units: missingSku2Units,
      distinctSku2Count: distinctSku2Count,
      hasTargetForPeriod: periodFoundInTarget && targetTotal > 0,
      targetTotal: targetTotal > 0 ? targetTotal : null,
      targetCoveragePct: targetTotal > 0 ? (totalStockValue / targetTotal) * 100 : null,
      treemapData: treemapData,
      runrateWindowLabel: runrateLabel,
      sparklineWindowLabel: sparklineWindowLabel,
      runrateTables: runrateTables
    };
  }

  function getSection3BuildingBlockData(dataset, filters) {
    var cfg = getConfig();
    var yearsAvail = dataset.meta.years || [];
    var fallbackYear = yearsAvail.length ? yearsAvail[yearsAvail.length - 1] : 2026;
    var year = Number((filters && filters.year) || fallbackYear);
    var availMonths = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [1];
    var msel = makeMonthSelection(filters && (filters.months || filters.month), availMonths[availMonths.length - 1]);
    var selectedMonths = msel.list;
    var monthSet = msel.set;

    var storeKey = (filters && filters.store) || 'ALL';
    var storeId = getStoreIdByKey(dataset, storeKey);

    /* Rev23 Scope C: brand filter Section 3. Hanya berlaku pada tab Building Block
       (control brand Section 3 disembunyikan di tab Stock). Mode satu brand mengubah
       kandidat blok jadi Top 10 SKU 2 per kontribusi DEVICE pada periode terpilih;
       mode All Brands tetap Top 5 per brand (perilaku lama). */
    var rawBrandKey = filters && filters.brand ? filters.brand : 'ALL';
    var brandId = getBrandIdByKey(dataset, rawBrandKey);
    var isMonobrand = brandId !== -1;
    var monoBrandKey = isMonobrand
      ? (dataset.brandList[brandId] ? dataset.brandList[brandId].key : '')
      : '';

    // 1. Target & Actual per brand for selected months + store (same basis as Section 1)
    var brandTargetMap = Object.create(null);
    var brandActualMap = Object.create(null);
    for (var bi = 0; bi < cfg.SEVEN_BRANDS.length; bi++) {
      var bkInit = cfg.SEVEN_BRANDS[bi];
      brandTargetMap[bkInit] = 0;
      brandActualMap[bkInit] = 0;
    }

    var hasTargetForPeriod = false;
    var targets = dataset.targets || [];
    for (var ti = 0; ti < targets.length; ti++) {
      var tg = targets[ti];
      if (tg.year !== year || !monthSet[tg.month]) continue;
      if (storeId !== -1 && tg.storeId !== storeId) continue;

      var rowHasTarget = (tg.totalTarget || 0) > 0;
      for (var bti = 0; bti < cfg.SEVEN_BRANDS.length; bti++) {
        var bKeyT = cfg.SEVEN_BRANDS[bti];
        var bValT = (tg.brands && tg.brands[bKeyT]) || 0;
        if (bValT > 0) rowHasTarget = true;
        brandTargetMap[bKeyT] += bValT;
      }
      if (rowHasTarget) hasTargetForPeriod = true;
    }

    var smb = dataset.salesMonthBrand || [];
    for (var mbi = 0; mbi < smb.length; mbi++) {
      var mbr = smb[mbi];
      if (mbr[0] !== year || !monthSet[mbr[1]]) continue;
      if (storeId !== -1 && mbr[2] !== storeId) continue;
      var bKeyA = dataset.brandList[mbr[3]] ? dataset.brandList[mbr[3]].key : '';
      if (brandActualMap[bKeyA] !== undefined) {
        brandActualMap[bKeyA] += mbr[4];
      }
    }

    // Rev29: single-brand STORE (SEP/Huawei) also triggers monobrand Top 10,
    // even with brand filter = All. Detection from data: selected store with
    // exactly one brand carrying target in the period (fallback: one brand
    // with actual). Multibrand stores (Blibli) stay Top 5 per brand.
    if (!isMonobrand && storeId !== -1) {
      var brandsWithTarget = cfg.SEVEN_BRANDS.filter(function (bk) { return (brandTargetMap[bk] || 0) > 0; });
      var brandsWithActual = cfg.SEVEN_BRANDS.filter(function (bk) { return (brandActualMap[bk] || 0) > 0; });
      var storeMono = brandsWithTarget.length === 1 ? brandsWithTarget[0]
        : (brandsWithTarget.length === 0 && brandsWithActual.length === 1 ? brandsWithActual[0] : '');
      if (storeMono) { isMonobrand = true; monoBrandKey = storeMono; }
    }

    var deficitBrands = [];
    var deficitBrandSet = Object.create(null);
    for (var dbi = 0; dbi < cfg.SEVEN_BRANDS.length; dbi++) {
      var bKeyD = cfg.SEVEN_BRANDS[dbi];
      var targetVal = brandTargetMap[bKeyD] || 0;
      var actualVal = brandActualMap[bKeyD] || 0;
      var deficitVal = targetVal > 0 ? (targetVal - actualVal) : 0;
      // Mode satu brand: hanya brand terpilih yang bisa menjadi baris kekurangan target.
      var brandSelected = !isMonobrand || bKeyD === monoBrandKey;
      if (brandSelected && targetVal > 0 && deficitVal > 0) {
        deficitBrandSet[bKeyD] = true;
        deficitBrands.push({
          brand: bKeyD,
          target: targetVal,
          actual: actualVal,
          deficit: deficitVal,
          achPct: (actualVal / targetVal) * 100
        });
      }
    }
    deficitBrands.sort(function (a, b) {
      return b.deficit - a.deficit || a.brand.localeCompare(b.brand, 'id');
    });

    // 2. Rolling 90-day window ending the day before the 1st of earliest selected month
    var anchorMonth = selectedMonths[0];
    var anchorStartMs = Date.UTC(year, anchorMonth - 1, 1);
    var winEndMs = anchorStartMs - 86400000;
    var winStartMs = anchorStartMs - 90 * 86400000;
    function utcMsToYmd(utcMs) {
      var d = new Date(utcMs);
      var y = d.getUTCFullYear();
      var m = d.getUTCMonth() + 1;
      var day = d.getUTCDate();
      return y + '-' + (m < 10 ? '0' + m : String(m)) + '-' + (day < 10 ? '0' + day : String(day));
    }
    var windowStartYmd = utcMsToYmd(winStartMs);
    var windowEndYmd = utcMsToYmd(winEndMs);
    var WINDOW_DAYS = 90;
    var WINDOW_MONTH_DIVISOR = 3;
    var priorWindowLabel = cfg.formatShortDateRange(windowStartYmd, windowEndYmd);

    // 3. Available Stock per (brandKey, sku2Id) respecting active Store filter
    var stockByKey = Object.create(null);
    var cat2ByKey = Object.create(null);
    var stockAgg = dataset.stockAgg || [];
    for (var si = 0; si < stockAgg.length; si++) {
      var sr = stockAgg[si];
      if (storeId !== -1 && sr[0] !== storeId) continue;
      if (sr[1] === -1 || sr[4] === -1 || sr[5] <= 0) continue;
      var sBrandKey = dataset.brandList[sr[1]] ? dataset.brandList[sr[1]].key : '';
      if (!sBrandKey) continue;
      var skKey = sBrandKey + '|' + sr[4];
      stockByKey[skKey] = (stockByKey[skKey] || 0) + sr[5];
      if (!cat2ByKey[skKey] && sr[2]) cat2ByKey[skKey] = sr[2];
    }

    // 4. Prior 90-day DEVICE Sales per (brandKey, sku2Id) for deficit brands only
    var sales3mMap = Object.create(null);
    var windowRowCount = 0;
    var dailySku2Cube = dataset.salesDailySku2 || [];
    for (var ci = 0; ci < dailySku2Cube.length; ci++) {
      var r = dailySku2Cube[ci];
      var rowMs = Date.UTC(r[0], r[1] - 1, r[2]);
      if (rowMs < winStartMs || rowMs > winEndMs) continue;
      if (storeId !== -1 && r[3] !== storeId) continue;
      windowRowCount++;
      if (deficitBrands.length === 0) continue;
      if (r[4] === -1 || r[5] === -1) continue;
      var rBrandKey = dataset.brandList[r[4]] ? dataset.brandList[r[4]].key : '';
      if (!deficitBrandSet[rBrandKey]) continue;

      var cKey = rBrandKey + '|' + r[5];
      var acc = sales3mMap[cKey];
      if (!acc) {
        var s2Meta = dataset.sku2List[r[5]];
        acc = {
          key: cKey,
          brand: rBrandKey,
          sku2Id: r[5],
          sku2: s2Meta ? s2Meta.name : String(r[5]),
          sumNet: 0,
          sumQty: 0
        };
        sales3mMap[cKey] = acc;
      }
      acc.sumQty += r[6];
      acc.sumNet += r[7];
    }
    var hasHistoryInWindow = windowRowCount > 0;

    // 4b. Rev23 Scope C (mode satu brand): kontribusi Net DEVICE per SKU 2 pada PERIODE
    // TERPILIH (year + bulan terpilih) + filter toko, untuk peringkat kandidat Top 10.
    var periodNetByKey = Object.create(null);
    if (isMonobrand) {
      for (var pci = 0; pci < dailySku2Cube.length; pci++) {
        var pr = dailySku2Cube[pci];
        if (pr[0] !== year || !monthSet[pr[1]]) continue;
        if (storeId !== -1 && pr[3] !== storeId) continue;
        if (pr[4] === -1 || pr[5] === -1) continue;
        var pBrandKey = dataset.brandList[pr[4]] ? dataset.brandList[pr[4]].key : '';
        if (pBrandKey !== monoBrandKey) continue;
        var pKey = pBrandKey + '|' + pr[5];
        periodNetByKey[pKey] = (periodNetByKey[pKey] || 0) + pr[7];
      }
    }

    // 5. Per-brand candidate sorting, stock capping, top-5 selection & proportional deficit scaling
    //    (mode satu brand: Top 10 per kontribusi DEVICE periode terpilih)
    var TOP_N_PER_BRAND = 5;
    var TOP_N_MONOBRAND = 10;
    var TOLERANCE_PCT_OF_TARGET = 0.05;
    var salesCandidates = Object.values(sales3mMap);
    var brandSummaries = [];
    var allBricks = [];
    var totalDeficit = 0;
    var totalContrib = 0;
    var cappedBlockCount = 0;
    var scaledBrandCount = 0;

    for (var di = 0; di < deficitBrands.length; di++) {
      var db = deficitBrands[di];
      totalDeficit += db.deficit;

      var brandCands = [];
      if (isMonobrand) {
        // Rev23 Scope C: pool kandidat = SKU 2 DEVICE berstok di brand terpilih,
        // diperingkat sum Net DEVICE periode terpilih (year + bulan) + filter toko.
        // 90-day metrics tetap dipakai apa adanya untuk baseQty/baseContrib + scaling.
        for (var msi = 0; msi < salesCandidates.length; msi++) {
          var msc = salesCandidates[msi];
          if (msc.brand !== db.brand) continue;

          var mPeriodNet = periodNetByKey[msc.key];
          if (mPeriodNet === undefined) continue;              // tanpa penjualan DEVICE di periode terpilih
          if (!Number.isFinite(mPeriodNet) || mPeriodNet <= 0) continue;
          var mAvailStock = Math.floor(stockByKey[msc.key] || 0);
          if (mAvailStock <= 0) continue;                      // stok nol tidak boleh ikut kandidat

          var mAvgNet3m = msc.sumNet / WINDOW_MONTH_DIVISOR;
          if (!Number.isFinite(mAvgNet3m) || mAvgNet3m <= 0) continue;
          var mAvgQty3m = msc.sumQty / WINDOW_MONTH_DIVISOR;
          if (!Number.isFinite(mAvgQty3m) || mAvgQty3m <= 0) continue;
          var mAvgUnitPrice = msc.sumQty > 0 ? (msc.sumNet / msc.sumQty) : 0;
          if (!Number.isFinite(mAvgUnitPrice) || mAvgUnitPrice <= 0) continue;
          var mIsCapped = mAvailStock < mAvgQty3m;
          var mBaseQty = mIsCapped ? mAvailStock : mAvgQty3m;
          var mBaseContrib = mIsCapped ? (mAvailStock * mAvgUnitPrice) : mAvgNet3m;
          if (!Number.isFinite(mBaseContrib) || mBaseContrib <= 0) continue;

          brandCands.push({
            brand: db.brand,
            sku2Id: msc.sku2Id,
            sku2: msc.sku2,
            cat2: cat2ByKey[msc.key] || '',
            avgNet3m: mAvgNet3m,
            avgQty3m: mAvgQty3m,
            avgUnitPrice: mAvgUnitPrice,
            stock: mAvailStock,
            isStockCapped: mIsCapped,
            baseQty: mBaseQty,
            baseContrib: mBaseContrib,
            forecastQty: mBaseQty,
            contrib: mBaseContrib,
            periodNet: mPeriodNet
          });
        }

        // Urutan deterministik: Net periode terpilih desc, lalu Qty 90 hari desc, lalu nama SKU 2.
        brandCands.sort(function (a, b) {
          return b.periodNet - a.periodNet ||
            b.avgQty3m - a.avgQty3m ||
            a.sku2.localeCompare(b.sku2, 'id') ||
            a.sku2Id - b.sku2Id;
        });
      } else {
        for (var sci = 0; sci < salesCandidates.length; sci++) {
          var sc = salesCandidates[sci];
          if (sc.brand !== db.brand) continue;
          var availStock = Math.floor(stockByKey[sc.key] || 0);
          if (availStock <= 0) continue;
          var avgNet3m = sc.sumNet / WINDOW_MONTH_DIVISOR;
          if (!Number.isFinite(avgNet3m) || avgNet3m <= 0) continue;

          var avgQty3m = sc.sumQty / WINDOW_MONTH_DIVISOR;
          if (!Number.isFinite(avgQty3m) || avgQty3m <= 0) continue;
          var avgUnitPrice = sc.sumQty > 0 ? (sc.sumNet / sc.sumQty) : 0;
          if (!Number.isFinite(avgUnitPrice) || avgUnitPrice <= 0) continue;
          var isStockCapped = availStock < avgQty3m;
          var baseQty = isStockCapped ? availStock : avgQty3m;
          var baseContrib = isStockCapped ? (availStock * avgUnitPrice) : avgNet3m;
          if (!Number.isFinite(baseContrib) || baseContrib <= 0) continue;

          brandCands.push({
            brand: db.brand,
            sku2Id: sc.sku2Id,
            sku2: sc.sku2,
            cat2: cat2ByKey[sc.key] || '',
            avgNet3m: avgNet3m,
            avgQty3m: avgQty3m,
            avgUnitPrice: avgUnitPrice,
            stock: availStock,
            isStockCapped: isStockCapped,
            baseQty: baseQty,
            baseContrib: baseContrib,
            forecastQty: baseQty,
            contrib: baseContrib
          });
        }

        brandCands.sort(function (a, b) {
          return b.avgNet3m - a.avgNet3m || b.stock - a.stock || a.sku2.localeCompare(b.sku2, 'id');
        });
      }

      var pickLimit = Math.min(brandCands.length, isMonobrand ? TOP_N_MONOBRAND : TOP_N_PER_BRAND);
      var picked = brandCands.slice(0, pickLimit);
      var baseSumS = 0;
      for (var sbi = 0; sbi < picked.length; sbi++) {
        baseSumS += picked[sbi].baseContrib;
      }

      var deficitG = db.deficit;
      var targetT = db.target;
      var tolVal = TOLERANCE_PCT_OF_TARGET * targetT;
      var minAllowed = deficitG - tolVal;
      var maxAllowed = deficitG + tolVal;
      var isScaled = picked.length > 0 && baseSumS > deficitG;
      var scaleFactor = isScaled ? (deficitG / baseSumS) : 1;

      if (isScaled) {
        scaledBrandCount++;
        var totalFinal = 0;
        for (var si2 = 0; si2 < picked.length; si2++) {
          var candItem = picked[si2];
          if (candItem.avgUnitPrice > 0) {
            var rawScaledQty = candItem.baseQty * scaleFactor;
            var roundedQty = Math.min(candItem.stock, Math.max(0, Math.round(rawScaledQty)));
            candItem.forecastQty = roundedQty;
            candItem.contrib = roundedQty * candItem.avgUnitPrice;
          } else {
            candItem.forecastQty = 0;
            candItem.contrib = 0;
          }
          totalFinal += candItem.contrib;
        }

        // Identify largest candidate type by base contribution (with valid unit price)
        var primaryIdx = -1;
        for (var pri = 0; pri < picked.length; pri++) {
          if (picked[pri].avgUnitPrice <= 0) continue;
          if (primaryIdx === -1 ||
            picked[pri].baseContrib > picked[primaryIdx].baseContrib ||
            (picked[pri].baseContrib === picked[primaryIdx].baseContrib && picked[pri].avgNet3m > picked[primaryIdx].avgNet3m)) {
            primaryIdx = pri;
          }
        }

        // Step A: Adjust largest type +/-1 unit first until inside [G - 5%*T, G + 5%*T]
        if (primaryIdx !== -1 && (totalFinal < minAllowed || totalFinal > maxAllowed)) {
          var guardA = 0;
          while ((totalFinal < minAllowed || totalFinal > maxAllowed) && guardA < 100) {
            guardA++;
            var deltaA = totalFinal < minAllowed ? 1 : -1;
            var primaryItem = picked[primaryIdx];
            var nextPrimaryQty = primaryItem.forecastQty + deltaA;
            if (nextPrimaryQty < 0 || nextPrimaryQty > primaryItem.stock) break;
            var nextPrimaryTotal = totalFinal + deltaA * primaryItem.avgUnitPrice;
            if (Math.abs(nextPrimaryTotal - deficitG) < Math.abs(totalFinal - deficitG)) {
              primaryItem.forecastQty = nextPrimaryQty;
              primaryItem.contrib = nextPrimaryQty * primaryItem.avgUnitPrice;
              totalFinal = nextPrimaryTotal;
            } else {
              break;
            }
          }
        }

        // Step B: Fallback across picked types if largest type alone could not enter range
        if (totalFinal < minAllowed || totalFinal > maxAllowed) {
          var guardB = 0;
          while ((totalFinal < minAllowed || totalFinal > maxAllowed) && guardB < 100) {
            guardB++;
            var deltaB = totalFinal < minAllowed ? 1 : -1;
            var bestIdx = -1;
            var bestDist = Math.abs(totalFinal - deficitG);
            var bestInRange = false;
            for (var adjIdx = 0; adjIdx < picked.length; adjIdx++) {
              var adjCand = picked[adjIdx];
              if (adjCand.avgUnitPrice <= 0) continue;
              var nextAdjQty = adjCand.forecastQty + deltaB;
              if (nextAdjQty < 0 || nextAdjQty > adjCand.stock) continue;
              var nextAdjTotal = totalFinal + deltaB * adjCand.avgUnitPrice;
              var nextDist = Math.abs(nextAdjTotal - deficitG);
              var inRange = nextAdjTotal >= minAllowed && nextAdjTotal <= maxAllowed;
              if ((inRange && !bestInRange) || (inRange === bestInRange && nextDist < bestDist)) {
                bestInRange = inRange;
                bestDist = nextDist;
                bestIdx = adjIdx;
              }
            }
            if (bestIdx === -1) break;
            picked[bestIdx].forecastQty += deltaB;
            picked[bestIdx].contrib = picked[bestIdx].forecastQty * picked[bestIdx].avgUnitPrice;
            totalFinal = 0;
            for (var sumIdx = 0; sumIdx < picked.length; sumIdx++) {
              totalFinal += picked[sumIdx].contrib;
            }
          }
        }

        // Step C: Guard against all-zero blocks when a single 1-unit pick fits tolerance better than 0.
        // Rev23 Fix C2 (R2): hanya untuk mode satu brand, fallback ini dibatasi ke kandidat `picked`
        // (Top 10 pilihan) sehingga SKU 2 di luar Top 10 tidak bisa masuk kembali ke blok.
        // Mode All Brands: perilaku lama tidak berubah.
        if (totalFinal <= 0 && picked.length > 0) {
          var stepCSource = isMonobrand ? picked : brandCands;
          var bestZeroIdx = -1;
          var bestZeroDist = deficitG;
          for (var zi = 0; zi < stepCSource.length; zi++) {
            var zCand = stepCSource[zi];
            if (zCand.stock < 1 || zCand.avgUnitPrice <= 0) continue;
            if (zCand.avgUnitPrice > maxAllowed) continue;
            var zDist = Math.abs(zCand.avgUnitPrice - deficitG);
            if (zDist < bestZeroDist) {
              bestZeroDist = zDist;
              bestZeroIdx = zi;
            }
          }
          if (bestZeroIdx !== -1) {
            var zeroTarget = stepCSource[bestZeroIdx];
            zeroTarget.forecastQty = Math.max(1, zeroTarget.forecastQty);
            zeroTarget.contrib = zeroTarget.forecastQty * zeroTarget.avgUnitPrice;
          }
        }
      } else {
        // Unscaled brands: round Qty Forecast to nearest whole unit (min 1 if avgQty3m > 0 & stock > 0)
        for (var ui2 = 0; ui2 < picked.length; ui2++) {
          var uCand = picked[ui2];
          var roundedUnscaled = Math.min(uCand.stock, Math.max(1, Math.round(uCand.baseQty)));
          uCand.forecastQty = roundedUnscaled;
          uCand.contrib = roundedUnscaled * uCand.avgUnitPrice;
        }
      }

      var cumContrib = 0;
      var pickedCount = 0;
      var brandCappedCount = 0;
      for (var pi = 0; pi < picked.length; pi++) {
        var item = picked[pi];
        if (!Number.isFinite(item.contrib) || item.contrib <= 0 || item.forecastQty <= 0) continue;
        cumContrib += item.contrib;
        pickedCount++;
        if (item.isStockCapped) {
          brandCappedCount++;
          cappedBlockCount++;
        }
        allBricks.push({
          brand: item.brand,
          sku2Id: item.sku2Id,
          sku2: item.sku2,
          cat2: item.cat2,
          avgNet3m: item.avgNet3m,
          avgQty3m: item.avgQty3m,
          avgUnitPrice: item.avgUnitPrice,
          stock: item.stock,
          isStockCapped: item.isStockCapped,
          baseQty: item.baseQty,
          baseContrib: item.baseContrib,
          isScaled: isScaled,
          scaleFactor: scaleFactor,
          forecastQty: item.forecastQty,
          effectiveQty: item.forecastQty,
          contrib: item.contrib,
          deficitForBrand: db.deficit,
          shareOfBrandDeficitPct: db.deficit > 0 ? (item.contrib / db.deficit) * 100 : 0,
          shareOfBoardPct: 0
        });
      }
      totalContrib += cumContrib;

      var diffFromDeficit = cumContrib - deficitG;
      var diffPctOfTarget = targetT > 0 ? (Math.abs(diffFromDeficit) / targetT) * 100 : 0;
      var isWithinTolerance = targetT > 0 ? Math.abs(diffFromDeficit) <= tolVal + 1e-6 : true;
      var isFullyCovered = cumContrib > 0 && (isScaled ? isWithinTolerance : cumContrib >= deficitG);

      brandSummaries.push({
        brand: db.brand,
        target: db.target,
        actual: db.actual,
        deficit: db.deficit,
        achPct: db.achPct,
        baseContribTotal: baseSumS,
        contribTotal: cumContrib,
        coveragePct: db.deficit > 0 ? (cumContrib / db.deficit) * 100 : 0,
        blockCount: pickedCount,
        candidateCount: picked.length,
        candidatePoolSize: brandCands.length,
        poolRule: isMonobrand ? 'monobrand-period-net-top10' : 'brand-90d-net-top5',
        cappedCount: brandCappedCount,
        isScaled: isScaled,
        scaleFactor: scaleFactor,
        diffFromDeficit: diffFromDeficit,
        diffPctOfTarget: diffPctOfTarget,
        isWithinTolerance: isWithinTolerance,
        isFullyCovered: isFullyCovered
      });
    }

    allBricks.sort(function (a, b) {
      return b.contrib - a.contrib || b.avgNet3m - a.avgNet3m || a.sku2.localeCompare(b.sku2, 'id');
    });

    for (var bri = 0; bri < allBricks.length; bri++) {
      allBricks[bri].shareOfBoardPct = totalContrib > 0 ? (allBricks[bri].contrib / totalContrib) * 100 : 0;
    }

    var emptyReason = null;
    if (!hasTargetForPeriod) {
      emptyReason = 'no-target';
    } else if (!brandSummaries.length) {
      emptyReason = 'all-achieved';
    } else if (!hasHistoryInWindow) {
      emptyReason = 'no-history';
    } else if (!allBricks.length) {
      emptyReason = 'no-stocked-candidates';
    }

    return {
      selectedMonths: selectedMonths,
      year: year,
      storeKey: storeKey,
      hasTargetForPeriod: hasTargetForPeriod,
      windowStartYmd: windowStartYmd,
      windowEndYmd: windowEndYmd,
      windowDays: WINDOW_DAYS,
      priorDivisor: WINDOW_MONTH_DIVISOR,
      priorWindowLabel: priorWindowLabel,
      brandSummaries: brandSummaries,
      bricks: allBricks,
      totalDeficit: totalDeficit,
      totalContrib: totalContrib,
      overallCoveragePct: totalDeficit > 0 ? (totalContrib / totalDeficit) * 100 : 0,
      cappedBlockCount: cappedBlockCount,
      scaledBrandCount: scaledBrandCount,
      topNPerBrand: TOP_N_PER_BRAND,
      isMonobrand: isMonobrand,
      brandKey: isMonobrand ? monoBrandKey : (rawBrandKey || 'ALL'),
      poolRule: isMonobrand ? 'monobrand-period-net-top10' : 'brand-90d-net-top5',
      topN: isMonobrand ? TOP_N_MONOBRAND : TOP_N_PER_BRAND,
      emptyReason: emptyReason
    };
  }

  /* ------------------------------------------------------------------------
     Section 4: Frontliner (Salesman x Year x Month x SKU 2 Table)
     Supports Global Store filter + Dynamic Brand list per Category 3 + Contribution %
     ------------------------------------------------------------------------ */

  var CAT3_TO_CODE = { DEVICE: 0, ACC: 1, VAS: 2, '#N/A': 3 };

  function getSection4AvailableBrands(dataset, filters) {
    var cfg = getConfig();
    var year = Number(filters.year);
    var availMonths = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [1];
    var msel = makeMonthSelection(filters.months || filters.month, availMonths[availMonths.length - 1]);
    var monthSet = msel.set;
    var storeId = getStoreIdByKey(dataset, filters.store || 'ALL');
    var cat3Key = filters.cat3 ? cfg.normStr(filters.cat3) : 'ALL';
    var targetCat3Code = cat3Key === 'ALL' ? -1 : (CAT3_TO_CODE[cat3Key] !== undefined ? CAT3_TO_CODE[cat3Key] : 3);

    var brandIdsSeen = Object.create(null);
    var cube = dataset.salesSalesmanSku2 || [];
    for (var i = 0; i < cube.length; i++) {
      var r = cube[i];
      if (r[0] !== year || !monthSet[r[1]]) continue;
      if (storeId !== -1 && r[2] !== storeId) continue;
      if (targetCat3Code !== -1 && r[5] !== targetCat3Code) continue;
      if (r[4] !== -1) brandIdsSeen[r[4]] = true;
    }

    return Object.keys(brandIdsSeen)
      .map(function (idStr) { return dataset.brandList[Number(idStr)]; })
      .filter(Boolean)
      .sort(function (a, b) { return a.key.localeCompare(b.key); });
  }

  function getSection4Data(dataset, filters) {
    var cfg = getConfig();
    var year = Number(filters.year);
    var availMonths = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [1];
    var msel = makeMonthSelection(filters.months || filters.month, availMonths[availMonths.length - 1]);
    var monthSet = msel.set;

    var storeId = getStoreIdByKey(dataset, filters.store || 'ALL');
    var brandId = getBrandIdByKey(dataset, filters.brand || 'ALL');
    var cat3Key = filters.cat3 ? cfg.normStr(filters.cat3) : 'ALL';
    var targetCat3Code = cat3Key === 'ALL' ? -1 : (CAT3_TO_CODE[cat3Key] !== undefined ? CAT3_TO_CODE[cat3Key] : 3);

    var aggMap = Object.create(null);
    var totalQty = 0;
    var totalNet = 0;

    var cube = dataset.salesSalesmanSku2 || [];
    for (var i = 0; i < cube.length; i++) {
      var r = cube[i];
      if (r[0] !== year || !monthSet[r[1]]) continue;
      if (storeId !== -1 && r[2] !== storeId) continue;
      if (brandId !== -1 && r[4] !== brandId) continue;
      if (targetCat3Code !== -1 && r[5] !== targetCat3Code) continue;

      var key = r[3] + '|' + r[0] + '|' + r[1] + '|' + r[6];
      var slot = aggMap[key];
      if (!slot) {
        var smObj = dataset.salesmanList[r[3]];
        var sku2Obj = r[6] !== -1 ? dataset.sku2List[r[6]] : null;
        slot = {
          salesman: smObj ? smObj.name : '(Tanpa Salesman)',
          year: r[0],
          month: r[1],
          monthName: cfg.MONTH_NAMES_ID[r[1] - 1] || String(r[1]),
          sku2: sku2Obj ? sku2Obj.name : '-',
          qty: 0,
          net: 0,
          contributionPct: 0
        };
        aggMap[key] = slot;
      }
      slot.qty += r[7];
      slot.net += r[8];
      totalQty += r[7];
      totalNet += r[8];
    }

    var rows = Object.values(aggMap);
    for (var ri = 0; ri < rows.length; ri++) {
      rows[ri].contributionPct = totalNet !== 0 ? (rows[ri].net / totalNet) * 100 : 0;
    }

    return {
      selectedMonths: msel.list,
      rows: rows,
      totalRows: rows.length,
      totalQty: totalQty,
      totalNet: totalNet
    };
  }

  function getSection4AchievementData(dataset, filters) {
    var cfg = getConfig();
    var year = Number(filters.year);
    var availMonths = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [1];
    var msel = makeMonthSelection(filters.months || filters.month, availMonths[availMonths.length - 1]);
    var monthSet = msel.set;
    var storeId = getStoreIdByKey(dataset, filters.store || 'ALL');

    var storeById = Object.create(null);
    for (var sti = 0; sti < dataset.storeList.length; sti++) {
      var stEntry = dataset.storeList[sti];
      storeById[stEntry.id] = stEntry;
    }

    var storeMonthTarget = Object.create(null);
    var hasAnyTargetForPeriod = false;
    for (var ti = 0; ti < dataset.targets.length; ti++) {
      var tg = dataset.targets[ti];
      if (tg.year === year && monthSet[tg.month]) {
        var tmKey = tg.storeId + '|' + tg.month;
        storeMonthTarget[tmKey] = (storeMonthTarget[tmKey] || 0) + tg.totalTarget;
        if ((storeId === -1 || tg.storeId === storeId) && tg.totalTarget > 0) {
          hasAnyTargetForPeriod = true;
        }
      }
    }

    var storeMonthSalesmen = Object.create(null);
    var pairMap = Object.create(null);
    var excludedUnassignedCount = 0;
    var excludedUnassignedNet = 0;

    var cube = dataset.salesSalesmanSku2 || [];
    for (var i = 0; i < cube.length; i++) {
      var r = cube[i];
      if (r[0] !== year || !monthSet[r[1]]) continue;
      if (storeId !== -1 && r[2] !== storeId) continue;

      var smObj = dataset.salesmanList[r[3]];
      // Exclude unassigned rows so they do not dilute real salesmen's divided store targets
      if (!smObj || smObj.key === '(TANPA SALESMAN)') {
        excludedUnassignedCount++;
        excludedUnassignedNet += r[8];
        continue;
      }

      var smMonthKey = r[2] + '|' + r[1];
      if (!storeMonthSalesmen[smMonthKey]) storeMonthSalesmen[smMonthKey] = Object.create(null);
      storeMonthSalesmen[smMonthKey][r[3]] = true;

      var pKey = r[2] + '|' + r[3];
      var slot = pairMap[pKey];
      if (!slot) {
        var stObj = storeById[r[2]];
        slot = {
          storeId: r[2],
          storeName: stObj ? stObj.name : String(r[2]),
          salesmanId: r[3],
          salesman: smObj.name,
          actual: 0,
          activeMonths: Object.create(null)
        };
        pairMap[pKey] = slot;
      }
      slot.actual += r[8];
      slot.activeMonths[r[1]] = true;
    }

    var greenCount = 0;
    var yellowCount = 0;
    var redCount = 0;
    var noTargetCount = 0;
    var totalActual = 0;
    var totalTarget = 0;

    var rows = Object.values(pairMap).map(function (entry) {
      var activeMonthsList = Object.keys(entry.activeMonths);
      var targetSum = 0;
      var hasTarget = false;
      for (var mi = 0; mi < activeMonthsList.length; mi++) {
        var mo = activeMonthsList[mi];
        var key = entry.storeId + '|' + mo;
        var stTgt = storeMonthTarget[key] || 0;
        var smCnt = storeMonthSalesmen[key] ? Object.keys(storeMonthSalesmen[key]).length : 0;
        if (stTgt > 0 && smCnt > 0) {
          targetSum += stTgt / smCnt;
          hasTarget = true;
        }
      }
      var target = hasTarget ? targetSum : null;
      var achPct = (hasTarget && targetSum > 0) ? (entry.actual / targetSum) * 100 : null;
      var tier = cfg.getAchievementTier(achPct);

      totalActual += entry.actual;
      if (target != null) totalTarget += target;
      if (tier === 'green') greenCount++;
      else if (tier === 'yellow') yellowCount++;
      else if (tier === 'red') redCount++;
      else noTargetCount++;

      return {
        rank: 0,
        storeId: entry.storeId,
        storeName: entry.storeName,
        salesmanId: entry.salesmanId,
        salesman: entry.salesman,
        target: target,
        actual: entry.actual,
        achPct: achPct,
        tier: tier
      };
    });

    rows.sort(function (a, b) {
      if (a.achPct == null && b.achPct == null) {
        return b.actual - a.actual || a.salesman.localeCompare(b.salesman, 'id') || a.storeName.localeCompare(b.storeName, 'id');
      }
      if (a.achPct == null) return 1;
      if (b.achPct == null) return -1;
      if (b.achPct !== a.achPct) return b.achPct - a.achPct;
      if (b.actual !== a.actual) return b.actual - a.actual;
      var smCmp = a.salesman.localeCompare(b.salesman, 'id');
      if (smCmp !== 0) return smCmp;
      return a.storeName.localeCompare(b.storeName, 'id');
    });

    for (var ri = 0; ri < rows.length; ri++) {
      rows[ri].rank = ri + 1;
    }

    return {
      selectedMonths: msel.list,
      activeStoreId: storeId,
      activeStoreName: storeId >= 0 && storeById[storeId] ? storeById[storeId].name : 'All Stores',
      hasAnyTargetForPeriod: hasAnyTargetForPeriod,
      rows: rows,
      summary: {
        totalSalesmen: rows.length,
        greenCount: greenCount,
        yellowCount: yellowCount,
        redCount: redCount,
        noTargetCount: noTargetCount,
        totalActual: totalActual,
        totalTarget: totalTarget
      },
      excludedUnassignedCount: excludedUnassignedCount,
      excludedUnassignedNet: excludedUnassignedNet
    };
  }

  /* ------------------------------------------------------------------------
     Section 5: Payment (Monthly Column Chart + Bank Treemap + Top 10 SKU 2 by Order Amount)
     ------------------------------------------------------------------------ */

  function getSection5AvailableBanks(dataset, jenisKey) {
    if (!dataset.meta.hasPaymentSheet || !dataset.paymentAgg || !dataset.paymentAgg.length) {
      return [];
    }
    var allBanks = (dataset.bankList || []).slice();
    if (!jenisKey || jenisKey === 'ALL') {
      return allBanks.sort(function (a, b) { return a.name.localeCompare(b.name); });
    }
    var targetJenisId = getJenisIdByKey(dataset, jenisKey);
    if (targetJenisId < 0) return [];
    var seen = Object.create(null);
    var pAgg = dataset.paymentAgg;
    for (var i = 0; i < pAgg.length; i++) {
      if (pAgg[i][3] === targetJenisId) {
        seen[pAgg[i][4]] = true;
      }
    }
    return Object.keys(seen)
      .map(function (idStr) { return allBanks[Number(idStr)]; })
      .filter(Boolean)
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  function getSection5Data(dataset, filters) {
    var cfg = getConfig();
    if (!dataset.meta.hasPaymentSheet || !dataset.paymentAgg || !dataset.paymentAgg.length) {
      return { hasPaymentSheet: false };
    }

    var fallbackYears = dataset.meta.paymentYears || dataset.meta.years || [];
    var fallbackYear = fallbackYears.length ? fallbackYears[fallbackYears.length - 1] : 2026;
    var year = Number(filters.year || fallbackYear);
    var availMonths = (dataset.meta.paymentMonthsByYear && dataset.meta.paymentMonthsByYear[year]) ||
      (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [1];
    var msel = makeMonthSelection(filters.months || filters.month, availMonths[availMonths.length - 1]);
    var selectedMonths = msel.list;
    var monthSet = msel.set;

    var storeId = getStoreIdByKey(dataset, filters.store || 'ALL');
    var jenisId = getJenisIdByKey(dataset, filters.jenis || 'ALL');
    var bankId = getBankIdByKey(dataset, filters.bank || 'ALL');

    var monthTotals = Object.create(null);
    var monthTxCounts = Object.create(null);
    var bankTotals = Object.create(null);
    var bankTxCounts = Object.create(null);

    var totalAmount = 0;
    var totalTx = 0;

    var pAgg = dataset.paymentAgg;
    for (var i = 0; i < pAgg.length; i++) {
      var r = pAgg[i];
      if (r[0] !== year || !monthSet[r[1]]) continue;
      if (storeId !== -1 && r[2] !== storeId) continue;
      if (jenisId !== -1 && r[3] !== jenisId) continue;
      if (bankId !== -1 && r[4] !== bankId) continue;

      monthTotals[r[1]] = (monthTotals[r[1]] || 0) + r[5];
      monthTxCounts[r[1]] = (monthTxCounts[r[1]] || 0) + r[6];

      bankTotals[r[4]] = (bankTotals[r[4]] || 0) + r[5];
      bankTxCounts[r[4]] = (bankTxCounts[r[4]] || 0) + r[6];

      totalAmount += r[5];
      totalTx += r[6];
    }

    var monthlyBars = selectedMonths.map(function (m) {
      return {
        month: m,
        label: cfg.MONTH_NAMES_ID[m - 1] || String(m),
        fullLabel: cfg.formatMonthYear(year, m),
        amount: monthTotals[m] || 0,
        txCount: monthTxCounts[m] || 0
      };
    });

    var bankList = dataset.bankList || [];
    var positiveSum = 0;
    var negativeBankCount = 0;
    var bankRaw = Object.keys(bankTotals).map(function (bIdStr) {
      var bIdNum = Number(bIdStr);
      var bMeta = bankList[bIdNum];
      var amt = bankTotals[bIdStr];
      if (amt > 0) positiveSum += amt;
      else if (amt < 0) negativeBankCount++;
      return {
        bankId: bIdNum,
        key: bMeta ? bMeta.key : String(bIdNum),
        name: bMeta ? bMeta.name : String(bIdNum),
        amount: amt,
        txCount: bankTxCounts[bIdStr] || 0
      };
    });

    var bankTreemap = bankRaw
      .filter(function (b) { return b.amount > 0; })
      .sort(function (a, b) { return b.amount - a.amount; })
      .map(function (b) {
        return {
          name: b.name,
          value: b.amount,
          txCount: b.txCount,
          sharePct: totalAmount > 0 ? (b.amount / totalAmount) * 100 : (positiveSum > 0 ? (b.amount / positiveSum) * 100 : 0)
        };
      });

    var topBank = bankTreemap.length ? bankTreemap[0] : null;

    // Top 10 SKU 2 by Order Payment Amount (DEVICE join via No Pesanan)
    var sku2AmtMap = Object.create(null);
    var totalAttributedAmount = 0;
    var poCube = dataset.paymentOrderSku2 || [];
    for (var pi = 0; pi < poCube.length; pi++) {
      var pr = poCube[pi];
      if (pr[0] !== year || !monthSet[pr[1]]) continue;
      if (storeId !== -1 && pr[2] !== storeId) continue;
      if (jenisId !== -1 && pr[3] !== jenisId) continue;
      if (bankId !== -1 && pr[4] !== bankId) continue;
      var s2Id = pr[5];
      sku2AmtMap[s2Id] = (sku2AmtMap[s2Id] || 0) + pr[6];
      totalAttributedAmount += pr[6];
    }

    var topSku2Orders = Object.keys(sku2AmtMap)
      .map(function (idStr) {
        var idNum = Number(idStr);
        var meta = idNum !== -1 && dataset.sku2List[idNum] ? dataset.sku2List[idNum] : null;
        var amt = sku2AmtMap[idStr];
        return {
          sku2Id: idNum,
          name: meta ? meta.name : '(Tanpa SKU 2)',
          amount: amt,
          sharePct: totalAttributedAmount > 0 ? (amt / totalAttributedAmount) * 100 : 0
        };
      })
      .filter(function (item) { return item.amount > 0; })
      .sort(function (a, b) { return b.amount - a.amount; })
      .slice(0, 10);

    // Analisa Micro Finance: locked to Jenis = Micro Finance, follows ONLY the
    // global year/month/store scope (Jenis & Nama Bank dropdowns are ignored).
    var microFinance = buildMicroFinanceAnalysis(dataset, {
      year: year,
      selectedMonths: selectedMonths,
      monthSet: monthSet,
      storeId: storeId
    });

    return {
      hasPaymentSheet: true,
      selectedMonths: selectedMonths,
      totalAmount: totalAmount,
      totalTx: totalTx,
      topBank: topBank,
      monthlyBars: monthlyBars,
      bankTreemap: bankTreemap,
      negativeBankCount: negativeBankCount,
      totalAttributedAmount: totalAttributedAmount,
      topSku2Orders: topSku2Orders,
      joinStats: dataset.meta.paymentOrderJoinStats || null,
      microFinance: microFinance
    };
  }

  var MICRO_FINANCE_JENIS_KEY = 'MICRO FINANCE';

  function findJenisByKey(dataset, jenisKey) {
    var list = dataset.jenisList || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === jenisKey) return list[i];
    }
    return null;
  }

  function buildMicroFinanceAnalysis(dataset, scope) {
    var cfg = getConfig();
    var year = scope.year;
    var monthSet = scope.monthSet;
    var storeId = scope.storeId;
    var selectedMonths = scope.selectedMonths || [];

    var mfJenis = findJenisByKey(dataset, MICRO_FINANCE_JENIS_KEY);
    var mfJenisId = mfJenis ? mfJenis.id : -1;

    var mfMonthAmount = Object.create(null);
    var mfMonthTx = Object.create(null);
    var totalMonthAmount = Object.create(null);
    var providerAmount = Object.create(null);
    var providerTx = Object.create(null);
    var storeMfAmount = Object.create(null);
    var storeMfTx = Object.create(null);
    var storeTotalAmount = Object.create(null);

    var totalAmount = 0;
    var totalTx = 0;
    var totalPaymentAmount = 0;

    var bankNameById = buildNameMap(dataset.bankList);
    var storeNameById = buildNameMap(dataset.storeList);
    var pAgg = dataset.paymentAgg || [];
    for (var i = 0; i < pAgg.length; i++) {
      var r = pAgg[i];
      if (r[0] !== year || !monthSet[r[1]]) continue;
      if (storeId !== -1 && r[2] !== storeId) continue;

      var amt = r[5];
      var tx = r[6];
      var isMf = mfJenisId !== -1 && r[3] === mfJenisId;

      totalMonthAmount[r[1]] = (totalMonthAmount[r[1]] || 0) + amt;
      storeTotalAmount[r[2]] = (storeTotalAmount[r[2]] || 0) + amt;
      totalPaymentAmount += amt;

      if (!isMf) continue;

      mfMonthAmount[r[1]] = (mfMonthAmount[r[1]] || 0) + amt;
      mfMonthTx[r[1]] = (mfMonthTx[r[1]] || 0) + tx;

      providerAmount[r[4]] = (providerAmount[r[4]] || 0) + amt;
      providerTx[r[4]] = (providerTx[r[4]] || 0) + tx;

      storeMfAmount[r[2]] = (storeMfAmount[r[2]] || 0) + amt;
      storeMfTx[r[2]] = (storeMfTx[r[2]] || 0) + tx;

      totalAmount += amt;
      totalTx += tx;
    }

    var monthly = selectedMonths.map(function (m) {
      var mfAmount = mfMonthAmount[m] || 0;
      var monthTotal = totalMonthAmount[m] || 0;
      return {
        month: m,
        label: cfg.MONTH_NAMES_ID[m - 1] || String(m),
        fullLabel: cfg.formatMonthYear(year, m),
        mfAmount: mfAmount,
        totalAmount: monthTotal,
        sharePct: monthTotal !== 0 ? (mfAmount / monthTotal) * 100 : 0,
        txCount: mfMonthTx[m] || 0
      };
    });

    // Look masters up by their own id, never by array position: a projected or
    // sparse master list can have fewer slots than the highest id.
    function buildNameMap(list) {
      var map = Object.create(null);
      if (!Array.isArray(list)) {
        if (list && typeof list === 'object') {
          Object.keys(list).forEach(function (k) {
            var entry = list[k];
            if (entry && entry.name != null) map[String(k)] = entry.name;
          });
        }
        return map;
      }
      for (var i = 0; i < list.length; i++) {
        var entry = list[i];
        if (entry && entry.id != null && entry.name != null) map[String(entry.id)] = entry.name;
      }
      return map;
    }

    function nameOf(nameMap, idStr) {
      return nameMap[idStr] || String(idStr);
    }

    var providers = Object.keys(providerAmount)
      .map(function (idStr) {
        var amt = providerAmount[idStr] || 0;
        var tx = providerTx[idStr] || 0;
        return {
          name: nameOf(bankNameById, idStr),
          amount: amt,
          sharePct: totalAmount !== 0 ? (amt / totalAmount) * 100 : 0,
          txCount: tx,
          avgPerTx: tx !== 0 ? amt / tx : 0
        };
      })
      .filter(function (p) { return p.txCount > 0 || p.amount !== 0; })
      .sort(function (a, b) {
        if (b.amount !== a.amount) return b.amount - a.amount;
        return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
      });

    var stores = Object.keys(storeTotalAmount)
      .map(function (idStr) {
        var mfAmount = storeMfAmount[idStr] || 0;
        var storeTotal = storeTotalAmount[idStr] || 0;
        return {
          name: nameOf(storeNameById, idStr),
          mfAmount: mfAmount,
          totalAmount: storeTotal,
          sharePct: storeTotal !== 0 ? (mfAmount / storeTotal) * 100 : 0,
          txCount: storeMfTx[idStr] || 0
        };
      })
      .sort(function (a, b) {
        if (b.sharePct !== a.sharePct) return b.sharePct - a.sharePct;
        if (b.mfAmount !== a.mfAmount) return b.mfAmount - a.mfAmount;
        return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
      });

    // Weekly Micro Finance trend per provider. Requires the paymentWeeklyAgg cube,
    // which is absent from datasets cached before this cube existed.
    var weeklyCube = dataset.paymentWeeklyAgg;
    var hasWeeklyData = Array.isArray(weeklyCube) && weeklyCube.length > 0;
    var weeklyWeeks = [];
    var weeklyProviders = [];

    if (hasWeeklyData) {
      var weekTotalAmount = Object.create(null);
      var weekTotalTx = Object.create(null);
      var provWeekAmount = Object.create(null);
      var provWeekTx = Object.create(null);
      var weekKeysSet = Object.create(null);

      for (var wi = 0; wi < weeklyCube.length; wi++) {
        var wr = weeklyCube[wi];
        if (wr[0] !== year || !monthSet[wr[1]]) continue;
        if (storeId !== -1 && wr[3] !== storeId) continue;
        if (mfJenisId === -1 || wr[4] !== mfJenisId) continue;

        var wKeyStr = wr[2];
        var wBankId = wr[5];
        var wAmt = wr[6];
        var wTx = wr[7];

        weekKeysSet[wKeyStr] = true;
        weekTotalAmount[wKeyStr] = (weekTotalAmount[wKeyStr] || 0) + wAmt;
        weekTotalTx[wKeyStr] = (weekTotalTx[wKeyStr] || 0) + wTx;

        if (!provWeekAmount[wBankId]) {
          provWeekAmount[wBankId] = Object.create(null);
          provWeekTx[wBankId] = Object.create(null);
        }
        provWeekAmount[wBankId][wKeyStr] = (provWeekAmount[wBankId][wKeyStr] || 0) + wAmt;
        provWeekTx[wBankId][wKeyStr] = (provWeekTx[wBankId][wKeyStr] || 0) + wTx;
      }

      weeklyWeeks = Object.keys(weekKeysSet).sort().map(function (key) {
        var startParts = key.split('-').map(Number);
        var startMs = Date.UTC(startParts[0], startParts[1] - 1, startParts[2]);
        var endMs = startMs + 6 * 86400000;
        var endDt = new Date(endMs);
        var endYmd = endDt.getUTCFullYear() + '-' +
          (endDt.getUTCMonth() + 1 < 10 ? '0' : '') + (endDt.getUTCMonth() + 1) + '-' +
          (endDt.getUTCDate() < 10 ? '0' : '') + endDt.getUTCDate();
        return {
          key: key,
          startYmd: key,
          endYmd: endYmd,
          startMs: startMs,
          endMs: endMs,
          label: startParts[2] + ' ' + (cfg.MONTH_NAMES_ID[startParts[1] - 1] || String(startParts[1])),
          fullLabel: cfg.formatShortDateRange(key, endYmd),
          totalAmount: weekTotalAmount[key] || 0,
          totalTx: weekTotalTx[key] || 0
        };
      });

      weeklyProviders = Object.keys(provWeekAmount)
        .map(function (idStr) {
          var rowAmounts = provWeekAmount[idStr];
          var rowTx = provWeekTx[idStr];
          var total = 0;
          var totalTx = 0;
          Object.keys(rowAmounts).forEach(function (k) { total += rowAmounts[k]; });
          Object.keys(rowTx).forEach(function (k) { totalTx += rowTx[k]; });
          return {
            name: nameOf(bankNameById, idStr),
            total: total,
            totalTx: totalTx,
            amounts: weeklyWeeks.map(function (w) { return rowAmounts[w.key] || 0; }),
            txCounts: weeklyWeeks.map(function (w) { return rowTx[w.key] || 0; })
          };
        })
        .filter(function (p) { return p.totalTx > 0 || p.total !== 0; })
        .sort(function (a, b) {
          if (b.total !== a.total) return b.total - a.total;
          return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
        });
    }

    var weekly = {
      hasWeeklyData: hasWeeklyData,
      weeks: weeklyWeeks,
      providers: weeklyProviders
    };

    return {
      totalAmount: totalAmount,
      totalTx: totalTx,
      sharePct: totalPaymentAmount !== 0 ? (totalAmount / totalPaymentAmount) * 100 : 0,
      avgPerTx: totalTx !== 0 ? totalAmount / totalTx : 0,
      monthly: monthly,
      providers: providers,
      stores: stores,
      weekly: weekly,
      totalPaymentAmount: totalPaymentAmount
    };
  }

  /* ------------------------------------------------------------------------
     Section 6: Weekly Analysis (Week-over-Week, Mon-Sun calendar weeks)
     ------------------------------------------------------------------------ */

  function parseYmdUtcMs(ymd) {
    if (!ymd) return null;
    var parts = String(ymd).split('-').map(Number);
    if (parts.length !== 3 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1]) || !Number.isFinite(parts[2])) {
      return null;
    }
    return Date.UTC(parts[0], parts[1] - 1, parts[2]);
  }

  function buildWeeklyMoverRow(opts) {
    var prevNet = opts.prevNet || 0;
    var currNet = opts.currNet || 0;
    var prevQty = opts.prevQty || 0;
    var currQty = opts.currQty || 0;
    if (prevNet === 0 && currNet === 0) return null;

    var deltaNet = currNet - prevNet;
    var isNew = prevNet === 0 && currNet > 0;
    var pctChange = prevNet > 0 ? (deltaNet / prevNet) * 100 : null;
    var direction = deltaNet > 0 ? 'up' : (deltaNet < 0 ? 'down' : 'flat');
    var absMin = opts.absMin || 0;
    var pctMin = opts.pctMin || 25;
    var isSignificant = false;
    if (isNew) {
      isSignificant = currNet >= absMin;
    } else if (pctChange != null) {
      isSignificant = Math.abs(pctChange) >= pctMin && Math.abs(deltaNet) >= absMin;
    } else {
      isSignificant = Math.abs(deltaNet) >= absMin;
    }

    return {
      key: opts.key,
      label: opts.label,
      subLabel: opts.subLabel || '',
      brand: opts.brand || '',
      prevNet: prevNet,
      currNet: currNet,
      prevQty: prevQty,
      currQty: currQty,
      deltaNet: deltaNet,
      pctChange: pctChange,
      isNew: isNew,
      direction: direction,
      isSignificant: isSignificant
    };
  }

  function finalizeMoverGroup(prevMap, currMap, absMin, pctMin) {
    var keySet = Object.create(null);
    var pKeys = Object.keys(prevMap);
    var cKeys = Object.keys(currMap);
    for (var pi = 0; pi < pKeys.length; pi++) keySet[pKeys[pi]] = true;
    for (var ci = 0; ci < cKeys.length; ci++) keySet[cKeys[ci]] = true;

    var allMovers = [];
    var keys = Object.keys(keySet);
    for (var ki = 0; ki < keys.length; ki++) {
      var k = keys[ki];
      var p = prevMap[k];
      var c = currMap[k];
      var meta = c || p;
      var row = buildWeeklyMoverRow({
        key: k,
        label: meta.label,
        subLabel: meta.subLabel || '',
        brand: meta.brand || '',
        prevNet: p ? p.net : 0,
        currNet: c ? c.net : 0,
        prevQty: p ? p.qty : 0,
        currQty: c ? c.qty : 0,
        absMin: absMin,
        pctMin: pctMin
      });
      if (row) allMovers.push(row);
    }

    allMovers.sort(function (a, b) {
      return Math.abs(b.deltaNet) - Math.abs(a.deltaNet) ||
        Math.abs(b.currNet) - Math.abs(a.currNet) ||
        a.label.localeCompare(b.label, 'id');
    });

    var upList = allMovers.filter(function (r) { return r.deltaNet > 0; }).sort(function (a, b) {
      return b.deltaNet - a.deltaNet || b.currNet - a.currNet;
    });
    var downList = allMovers.filter(function (r) { return r.deltaNet < 0; }).sort(function (a, b) {
      return a.deltaNet - b.deltaNet || a.currNet - b.currNet;
    });

    return {
      allMovers: allMovers,
      upList: upList,
      downList: downList
    };
  }

  function getSection6Data(dataset, filters) {
    var cfg = getConfig();
    var th = cfg.WEEKLY_SIGNIFICANT_THRESHOLDS;
    var yearsAvail = dataset.meta.years || [];
    var fallbackYear = yearsAvail.length ? yearsAvail[yearsAvail.length - 1] : 2026;
    var year = Number((filters && filters.year) || fallbackYear);
    var availMonths = (dataset.meta.monthsByYear && dataset.meta.monthsByYear[year]) || [1];
    var msel = makeMonthSelection(filters && (filters.months || filters.month), availMonths[availMonths.length - 1]);
    var selectedMonths = msel.list;
    var monthSet = msel.set;
    var storeKey = (filters && filters.store) || 'ALL';
    var storeId = getStoreIdByKey(dataset, storeKey);

    var storeById = Object.create(null);
    for (var sti = 0; sti < dataset.storeList.length; sti++) {
      storeById[dataset.storeList[sti].id] = dataset.storeList[sti];
    }
    var activeStoreName = storeId >= 0 && storeById[storeId] ? storeById[storeId].name : 'All Stores';

    var weekList = (dataset.weekList || []).slice().sort(function (a, b) {
      return a.startMs - b.startMs;
    });
    var weeklyStore = dataset.weeklyStore || [];
    if (!weekList.length || !weeklyStore.length || weekList.length < 2) {
      return {
        hasEnoughWeeks: false,
        availableWeekCount: weekList.length,
        selectedMonths: selectedMonths,
        activeStoreName: activeStoreName
      };
    }

    var minDatasetMs = parseYmdUtcMs(dataset.meta.dateRange && dataset.meta.dateRange.min);
    var maxDatasetMs = parseYmdUtcMs(dataset.meta.dateRange && dataset.meta.dateRange.max);
    if (minDatasetMs == null) minDatasetMs = weekList[0].startMs;
    if (maxDatasetMs == null) maxDatasetMs = weekList[weekList.length - 1].endMs;

    function isCompleteWeekInDataset(wk) {
      return wk.startMs >= minDatasetMs && wk.endMs <= maxDatasetMs;
    }

    function isCompleteWeekInFilter(wk) {
      if (!isCompleteWeekInDataset(wk)) return false;
      for (var d = 0; d < 7; d++) {
        var dt = new Date(wk.startMs + d * 86400000);
        if (dt.getUTCFullYear() !== year || !monthSet[dt.getUTCMonth() + 1]) {
          return false;
        }
      }
      return true;
    }

    var weeksWithFilterRows = Object.create(null);
    var weeksWithAnyRows = Object.create(null);
    for (var wsi = 0; wsi < weeklyStore.length; wsi++) {
      var wsr = weeklyStore[wsi];
      weeksWithAnyRows[wsr[0]] = true;
      if (wsr[1] === year && monthSet[wsr[2]]) {
        weeksWithFilterRows[wsr[0]] = true;
      }
    }

    var completeInFilter = weekList.filter(function (wk) {
      return weeksWithFilterRows[wk.id] && isCompleteWeekInFilter(wk);
    });

    var currWeek = null;
    var prevWeek = null;
    var usedFallbackWindow = false;
    var fallbackReason = '';

    if (completeInFilter.length >= 2) {
      currWeek = completeInFilter[completeInFilter.length - 1];
      prevWeek = completeInFilter[completeInFilter.length - 2];
    } else {
      usedFallbackWindow = true;
      var lastSelMonth = selectedMonths[selectedMonths.length - 1];
      var selPeriodEndMs = Date.UTC(year, lastSelMonth, 0);
      var capEndMs = Math.min(maxDatasetMs, selPeriodEndMs);

      var completeUpToPeriod = weekList.filter(function (wk) {
        return weeksWithAnyRows[wk.id] && isCompleteWeekInDataset(wk) && wk.endMs <= capEndMs;
      });
      if (completeUpToPeriod.length >= 2) {
        currWeek = completeUpToPeriod[completeUpToPeriod.length - 1];
        prevWeek = completeUpToPeriod[completeUpToPeriod.length - 2];
      } else {
        var completeAll = weekList.filter(function (wk) {
          return weeksWithAnyRows[wk.id] && isCompleteWeekInDataset(wk);
        });
        if (completeAll.length >= 2) {
          currWeek = completeAll[completeAll.length - 1];
          prevWeek = completeAll[completeAll.length - 2];
        } else {
          var activeAll = weekList.filter(function (wk) { return weeksWithAnyRows[wk.id]; });
          if (activeAll.length >= 2) {
            currWeek = activeAll[activeAll.length - 1];
            prevWeek = activeAll[activeAll.length - 2];
          }
        }
      }

      var selLabel = cfg.formatSelectedMonthsLabel(year, selectedMonths, true);
      fallbackReason = 'Periode ' + selLabel + ' memiliki kurang dari 2 pekan kalender penuh (Sen-Min); menampilkan 2 pekan penuh terakhir yang tersedia di data.';
    }

    if (!currWeek || !prevWeek) {
      return {
        hasEnoughWeeks: false,
        availableWeekCount: weekList.length,
        selectedMonths: selectedMonths,
        activeStoreName: activeStoreName
      };
    }

    var currWId = currWeek.id;
    var prevWId = prevWeek.id;

    // 1. Totals, ASP (DEVICE), and Store movers from weeklyStore
    var currTotalNet = 0, prevTotalNet = 0;
    var currTotalQty = 0, prevTotalQty = 0;
    var currDevNet = 0, prevDevNet = 0;
    var currDevQty = 0, prevDevQty = 0;
    var storePrevMap = Object.create(null);
    var storeCurrMap = Object.create(null);

    for (var si = 0; si < weeklyStore.length; si++) {
      var sr = weeklyStore[si];
      var wId = sr[0];
      if (wId !== currWId && wId !== prevWId) continue;
      if (storeId !== -1 && sr[3] !== storeId) continue;

      var stObj = storeById[sr[3]];
      var stKey = String(sr[3]);
      var stName = stObj ? stObj.name : stKey;
      var tMap = wId === currWId ? storeCurrMap : storePrevMap;
      if (!tMap[stKey]) tMap[stKey] = { label: stName, net: 0, qty: 0 };
      tMap[stKey].net += sr[4];
      tMap[stKey].qty += sr[5];

      if (wId === currWId) {
        currTotalNet += sr[4];
        currTotalQty += sr[5];
        currDevNet += sr[7];
        currDevQty += sr[8];
      } else {
        prevTotalNet += sr[4];
        prevTotalQty += sr[5];
        prevDevNet += sr[7];
        prevDevQty += sr[8];
      }
    }

    var totalStats = buildWeeklyMoverRow({
      key: 'TOTAL',
      label: 'Total Net',
      prevNet: prevTotalNet,
      currNet: currTotalNet,
      prevQty: prevTotalQty,
      currQty: currTotalQty,
      absMin: th.totalAbsMin,
      pctMin: th.totalPctMin
    }) || {
      prevNet: 0,
      currNet: 0,
      prevQty: 0,
      currQty: 0,
      deltaNet: 0,
      pctChange: null,
      isNew: false,
      direction: 'flat',
      isSignificant: false
    };

    var currAsp = currDevQty > 0 ? currDevNet / currDevQty : 0;
    var prevAsp = prevDevQty > 0 ? prevDevNet / prevDevQty : 0;
    var aspDelta = currAsp - prevAsp;
    var aspIsNew = prevAsp === 0 && currAsp > 0;
    var aspPct = prevAsp > 0 ? (aspDelta / prevAsp) * 100 : null;
    var aspDirection = aspDelta > 0 ? 'up' : (aspDelta < 0 ? 'down' : 'flat');
    var aspSignificant = aspIsNew
      ? currAsp >= th.aspAbsMin
      : (aspPct != null
          ? (Math.abs(aspPct) >= th.aspPctMin && Math.abs(aspDelta) >= th.aspAbsMin)
          : Math.abs(aspDelta) >= th.aspAbsMin);

    var aspStats = {
      prevAsp: prevAsp,
      currAsp: currAsp,
      deltaAsp: aspDelta,
      pctChange: aspPct,
      isNew: aspIsNew,
      direction: aspDirection,
      isSignificant: aspSignificant,
      prevDevNet: prevDevNet,
      currDevNet: currDevNet,
      prevDevQty: prevDevQty,
      currDevQty: currDevQty,
      qtyDelta: currDevQty - prevDevQty,
      qtyPctChange: prevDevQty > 0 ? ((currDevQty - prevDevQty) / prevDevQty) * 100 : null
    };

    // 2. Brand movers (DEVICE Net)
    var brandPrevMap = Object.create(null);
    var brandCurrMap = Object.create(null);
    var wBrands = dataset.weeklyBrand || [];
    for (var bi = 0; bi < wBrands.length; bi++) {
      var br = wBrands[bi];
      var bwId = br[0];
      if (bwId !== currWId && bwId !== prevWId) continue;
      if (storeId !== -1 && br[3] !== storeId) continue;
      var bMeta = dataset.brandList[br[4]];
      var bKey = bMeta ? bMeta.key : String(br[4]);
      var bMap = bwId === currWId ? brandCurrMap : brandPrevMap;
      if (!bMap[bKey]) bMap[bKey] = { label: bKey, net: 0, qty: 0 };
      bMap[bKey].net += br[5];
      bMap[bKey].qty += br[6];
    }

    // 3. SKU movers (DEVICE Net; uses SKU 2 on new master, fallback to SKU on old master / missing SKU 2)
    var skuPrevMap = Object.create(null);
    var skuCurrMap = Object.create(null);
    var wSkus = dataset.weeklySku || [];
    for (var ski = 0; ski < wSkus.length; ski++) {
      var skr = wSkus[ski];
      var swId = skr[0];
      if (swId !== currWId && swId !== prevWId) continue;
      if (storeId !== -1 && skr[3] !== storeId) continue;

      var refId = skr[5];
      var isFb = skr[6];
      var skuMeta = isFb === 1 ? dataset.skuList[refId] : dataset.sku2List[refId];
      var skuLabel = skuMeta ? skuMeta.name : String(refId);
      var bObj = skr[4] !== -1 ? dataset.brandList[skr[4]] : null;
      var brandLabel = bObj ? bObj.key : '';
      var skuKey = cfg.normStr(skuLabel) || (isFb + ':' + refId);
      var sMap = swId === currWId ? skuCurrMap : skuPrevMap;
      if (!sMap[skuKey]) {
        sMap[skuKey] = { label: skuLabel, subLabel: brandLabel, brand: brandLabel, net: 0, qty: 0 };
      }
      sMap[skuKey].net += skr[7];
      sMap[skuKey].qty += skr[8];
    }

    // 4. Salesman movers (Total Net, excluding unassigned)
    var smPrevMap = Object.create(null);
    var smCurrMap = Object.create(null);
    var smStoreContrib = Object.create(null);
    var wSalesmen = dataset.weeklySalesman || [];
    for (var smi = 0; smi < wSalesmen.length; smi++) {
      var smr = wSalesmen[smi];
      var smWId = smr[0];
      if (smWId !== currWId && smWId !== prevWId) continue;
      if (storeId !== -1 && smr[3] !== storeId) continue;

      var smObj = dataset.salesmanList[smr[4]];
      if (!smObj || smObj.key === '(TANPA SALESMAN)') continue;

      var smKey = String(smr[4]);
      var smMap = smWId === currWId ? smCurrMap : smPrevMap;
      if (!smMap[smKey]) {
        smMap[smKey] = { label: smObj.name, subLabel: '', net: 0, qty: 0 };
      }
      smMap[smKey].net += smr[5];
      smMap[smKey].qty += smr[6];

      if (!smStoreContrib[smKey]) smStoreContrib[smKey] = Object.create(null);
      smStoreContrib[smKey][smr[3]] = (smStoreContrib[smKey][smr[3]] || 0) + Math.abs(smr[5]);
    }

    var smKeysAll = Object.keys(smStoreContrib);
    for (var sci = 0; sci < smKeysAll.length; sci++) {
      var skey = smKeysAll[sci];
      var stCounts = smStoreContrib[skey];
      var stIds = Object.keys(stCounts);
      var bestStId = Number(stIds[0]);
      var bestVal = stCounts[stIds[0]] || 0;
      for (var sj = 1; sj < stIds.length; sj++) {
        if ((stCounts[stIds[sj]] || 0) > bestVal) {
          bestVal = stCounts[stIds[sj]];
          bestStId = Number(stIds[sj]);
        }
      }
      var primaryStName = storeById[bestStId] ? storeById[bestStId].name : '';
      var stTag = stIds.length > 1 ? primaryStName + ' (+' + (stIds.length - 1) + ' toko)' : primaryStName;
      if (smCurrMap[skey]) smCurrMap[skey].subLabel = stTag;
      if (smPrevMap[skey]) smPrevMap[skey].subLabel = stTag;
    }

    var storesGroup = finalizeMoverGroup(storePrevMap, storeCurrMap, th.storeAbsMin, th.pctMin);
    var brandsGroup = finalizeMoverGroup(brandPrevMap, brandCurrMap, th.brandAbsMin, th.pctMin);
    var skusGroup = finalizeMoverGroup(skuPrevMap, skuCurrMap, th.skuAbsMin, th.pctMin);
    var salesmenGroup = finalizeMoverGroup(smPrevMap, smCurrMap, th.salesmanAbsMin, th.pctMin);

    var sigUpCount = 0;
    var sigDownCount = 0;
    var groupsForSig = [skusGroup.allMovers, brandsGroup.allMovers, storesGroup.allMovers, salesmenGroup.allMovers];
    for (var gi = 0; gi < groupsForSig.length; gi++) {
      var grpList = groupsForSig[gi];
      for (var gj = 0; gj < grpList.length; gj++) {
        if (!grpList[gj].isSignificant) continue;
        if (grpList[gj].direction === 'up') sigUpCount++;
        else if (grpList[gj].direction === 'down') sigDownCount++;
      }
    }

    // 5. Auto-generated concise Indonesian narrative summary
    var currRangeLabel = cfg.formatShortDateRange(currWeek.startYmd, currWeek.endYmd);
    var prevRangeLabel = cfg.formatShortDateRange(prevWeek.startYmd, prevWeek.endYmd);
    var narrative = [];

    if (currTotalNet === 0 && prevTotalNet === 0) {
      narrative.push('Tidak terdapat transaksi penjualan pada pekan ' + currRangeLabel + ' maupun ' + prevRangeLabel + ' untuk toko terpilih.');
    } else {
      var totPctStr = totalStats.isNew
        ? 'baru'
        : (totalStats.pctChange != null ? cfg.formatSignedPct(totalStats.pctChange) : cfg.formatCompactIDR(totalStats.deltaNet));
      var totVerb = totalStats.deltaNet > 0 ? 'naik' : (totalStats.deltaNet < 0 ? 'turun' : 'stagnan');
      var s1 = 'Total Net penjualan pekan ' + currRangeLabel + ' mencapai ' + cfg.formatIDR(currTotalNet) +
        ' (' + totVerb + ' ' + totPctStr + ' atau ' + cfg.formatCompactIDR(Math.abs(totalStats.deltaNet)) +
        ' dibanding pekan ' + prevRangeLabel + ' sebesar ' + cfg.formatIDR(prevTotalNet) + ').';
      if (usedFallbackWindow) {
        s1 += ' ' + fallbackReason;
      }
      narrative.push(s1);

      if (currDevQty > 0 || prevDevQty > 0) {
        var aspVerb = aspDelta > 0 ? 'naik' : (aspDelta < 0 ? 'turun' : 'stabil');
        var aspPctTxt = aspIsNew
          ? 'baru'
          : (aspPct != null ? cfg.formatSignedPct(aspPct) : '-');
        narrative.push(
          'ASP DEVICE rata-rata berada di ' + cfg.formatIDR(currAsp) + ' (' + aspVerb + ' ' +
          cfg.formatCompactIDR(Math.abs(aspDelta)) + ' / ' + aspPctTxt + ' dari ' + cfg.formatIDR(prevAsp) +
          '), dengan volume ' + cfg.formatNum(currDevQty) + ' unit (vs ' + cfg.formatNum(prevDevQty) + ' unit pekan lalu).'
        );
      }

      var topBrandUp = brandsGroup.upList[0];
      var topBrandDown = brandsGroup.downList[0];
      var topSkuUp = skusGroup.upList[0];
      var topSkuDown = skusGroup.downList[0];
      var prodParts = [];
      if (topBrandUp) {
        var bUpPct = topBrandUp.isNew ? 'baru' : (topBrandUp.pctChange != null ? cfg.formatSignedPct(topBrandUp.pctChange) : '');
        prodParts.push('Brand DEVICE naik tertinggi adalah ' + topBrandUp.label + ' (+' + cfg.formatCompactIDR(topBrandUp.deltaNet) + (bUpPct ? ', ' + bUpPct : '') + ')');
      }
      if (topBrandDown) {
        var bDnPct = topBrandDown.pctChange != null ? cfg.formatSignedPct(topBrandDown.pctChange) : '';
        prodParts.push('penurunan terbesar di ' + topBrandDown.label + ' (' + cfg.formatCompactIDR(topBrandDown.deltaNet) + (bDnPct ? ', ' + bDnPct : '') + ')');
      }
      var skuParts = [];
      if (topSkuUp) {
        var sUpPct = topSkuUp.isNew ? 'baru' : (topSkuUp.pctChange != null ? cfg.formatSignedPct(topSkuUp.pctChange) : '');
        skuParts.push('SKU paling melonjak: ' + topSkuUp.label + ' (+' + cfg.formatCompactIDR(topSkuUp.deltaNet) + (sUpPct ? ', ' + sUpPct : '') + ')');
      }
      if (topSkuDown) {
        var sDnPct = topSkuDown.pctChange != null ? cfg.formatSignedPct(topSkuDown.pctChange) : '';
        skuParts.push('SKU paling turun: ' + topSkuDown.label + ' (' + cfg.formatCompactIDR(topSkuDown.deltaNet) + (sDnPct ? ', ' + sDnPct : '') + ')');
      }
      if (prodParts.length || skuParts.length) {
        var combinedProd = [];
        if (prodParts.length) combinedProd.push(prodParts.join(', sedangkan ') + '.');
        if (skuParts.length) combinedProd.push(skuParts.join('; ') + '.');
        narrative.push(combinedProd.join(' '));
      }

      var teamParts = [];
      if (storeId === -1) {
        var topStUp = storesGroup.upList[0];
        var topStDown = storesGroup.downList[0];
        if (topStUp) {
          teamParts.push('Toko naik tertinggi: ' + topStUp.label + ' (+' + cfg.formatCompactIDR(topStUp.deltaNet) + ')');
        }
        if (topStDown) {
          teamParts.push('Toko turun terdalam: ' + topStDown.label + ' (' + cfg.formatCompactIDR(topStDown.deltaNet) + ')');
        }
      }
      var topSmUp = salesmenGroup.upList[0];
      var topSmDown = salesmenGroup.downList[0];
      if (topSmUp) {
        teamParts.push('Salesman naik tertinggi: ' + topSmUp.label + ' (+' + cfg.formatCompactIDR(topSmUp.deltaNet) + ')');
      }
      if (topSmDown) {
        teamParts.push('Salesman turun terbesar: ' + topSmDown.label + ' (' + cfg.formatCompactIDR(topSmDown.deltaNet) + ')');
      }
      teamParts.push('Total ' + (sigUpCount + sigDownCount) + ' pergerakan signifikan terdeteksi (' + sigUpCount + ' naik, ' + sigDownCount + ' turun)');
      narrative.push(teamParts.join('. ') + '.');
    }

    return {
      hasEnoughWeeks: true,
      selectedMonths: selectedMonths,
      activeStoreId: storeId,
      activeStoreName: activeStoreName,
      currWeek: currWeek,
      prevWeek: prevWeek,
      currRangeLabel: currRangeLabel,
      prevRangeLabel: prevRangeLabel,
      usedFallbackWindow: usedFallbackWindow,
      fallbackReason: fallbackReason,
      hasData: currTotalNet !== 0 || prevTotalNet !== 0 || currDevQty !== 0 || prevDevQty !== 0,
      totals: totalStats,
      asp: aspStats,
      brands: brandsGroup,
      skus: skusGroup,
      stores: storesGroup,
      salesmen: salesmenGroup,
      significantCounts: {
        up: sigUpCount,
        down: sigDownCount,
        total: sigUpCount + sigDownCount
      },
      thresholds: th,
      narrativeSentences: narrative
    };
  }

  SPVDash.DataEngine = {
    parseWorkbookFile: parseWorkbookFile,
    getSection1Data: getSection1Data,
    getSection2AvailableBrands: getSection2AvailableBrands,
    getSection2Data: getSection2Data,
    getSection3Data: getSection3Data,
    getSection3BuildingBlockData: getSection3BuildingBlockData,
    getSection4Data: getSection4Data,
    getSection4AvailableBrands: getSection4AvailableBrands,
    getSection4AchievementData: getSection4AchievementData,
    getSection5Data: getSection5Data,
    getSection5AvailableBanks: getSection5AvailableBanks,
    getSection6Data: getSection6Data,
    // Rev24: read-only holiday reference (used by tests/verification).
    HOLIDAY_CALENDAR_ID: HOLIDAY_CALENDAR_ID,
    holidayDatesOfMonth: holidayDatesOfMonth
  };
})(typeof window !== 'undefined' ? window : globalThis);
