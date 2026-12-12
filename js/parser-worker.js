/* ==========================================================================
   SPV Sales & Stock Dashboard - Fast Native ZIP+OOXML Parser & Pre-Aggregator v2
   Supports both Raw_Dashboard_v2.xlsx (SKU 2 + Payment) and legacy Raw_Dashboard.xlsx.
   ========================================================================== */
(function (root) {
  'use strict';

  var isWorker = typeof importScripts === 'function' && typeof window === 'undefined';
  var workerXlsxLoaded = false;

  function ensureXlsx(xlsxLib) {
    if (xlsxLib) return xlsxLib;
    if (isWorker) {
      if (!workerXlsxLoaded && typeof self.XLSX === 'undefined') {
        importScripts('../vendor/xlsx.full.min.js');
        workerXlsxLoaded = true;
      }
      return self.XLSX;
    }
    return root.XLSX;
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

  function toNum(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    if (val == null || val === '') return 0;
    var s = String(val).trim();
    if (s === '' || s === '#N/A' || s.toUpperCase() === 'NULL') return 0;
    var n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatYmd(y, m, d) {
    return y + '-' + pad2(m) + '-' + pad2(d);
  }

  function getCalendarWeekInfo(utcMs) {
    var dow = (new Date(utcMs).getUTCDay() + 6) % 7; // 0=Mon..6=Sun
    var monMs = utcMs - dow * 86400000;
    var sunMs = monMs + 6 * 86400000;
    var monDt = new Date(monMs);
    var sunDt = new Date(sunMs);
    var startYmd = formatYmd(monDt.getUTCFullYear(), monDt.getUTCMonth() + 1, monDt.getUTCDate());
    var endYmd = formatYmd(sunDt.getUTCFullYear(), sunDt.getUTCMonth() + 1, sunDt.getUTCDate());
    return {
      key: startYmd,
      startYmd: startYmd,
      endYmd: endYmd,
      startMs: monMs,
      endMs: sunMs
    };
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

  var BANK_DISPLAY_MAP = {
    BCA: 'BCA', BRI: 'BRI', BNI: 'BNI', BSI: 'BSI', UOB: 'UOB', DBS: 'DBS',
    HCI: 'HCI', AEON: 'AEON', HSBC: 'HSBC', YUP: 'YUP', MNC: 'MNC', QRIS: 'QRIS',
    'OCBC NISP': 'OCBC NISP', 'CIMB NIAGA': 'CIMB Niaga', MANDIRI: 'Mandiri',
    CASH: 'Cash', DEBIT: 'Debit', KREDIVO: 'Kredivo', INDODANA: 'Indodana',
    AKULAKU: 'Akulaku', PERMATA: 'Permata', DANAMON: 'Danamon', MEGA: 'Mega',
    MAYBANK: 'Maybank', PANIN: 'Panin', SINARMAS: 'Sinarmas', MAYAPADA: 'Mayapada',
    JENIUS: 'Jenius', 'BLIBLI INSTORE': 'Blibli Instore', 'TRADE IN': 'Trade in',
    'FINANCE +': 'Finance +', 'BANK ASING': 'Bank Asing', CNC: 'C&C', 'C&C': 'C&C',
    '0': '0 (Unknown)'
  };

  function formatBankLabel(raw) {
    var s = cleanDisplay(raw);
    if (!s) return '(Kosong)';
    var u = s.toUpperCase();
    return BANK_DISPLAY_MAP[u] || s;
  }

  function parseExcelDateUTC(val) {
    if (val == null || val === '') return null;
    if (typeof val === 'number' && Number.isFinite(val)) {
      var ms = Math.round((val - 25569) * 86400000);
      var dt = new Date(ms);
      if (Number.isNaN(dt.getTime())) return null;
      return {
        y: dt.getUTCFullYear(),
        m: dt.getUTCMonth() + 1,
        d: dt.getUTCDate(),
        utcMs: Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate())
      };
    }
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      return {
        y: val.getUTCFullYear(),
        m: val.getUTCMonth() + 1,
        d: val.getUTCDate(),
        utcMs: Date.UTC(val.getUTCFullYear(), val.getUTCMonth(), val.getUTCDate())
      };
    }
    var s = String(val).trim();
    if (/^\d+(\.\d+)?$/.test(s)) {
      return parseExcelDateUTC(Number(s));
    }
    var isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (isoMatch) {
      var iy = Number(isoMatch[1]), im = Number(isoMatch[2]), id = Number(isoMatch[3]);
      return { y: iy, m: im, d: id, utcMs: Date.UTC(iy, im - 1, id) };
    }
    var dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (dmyMatch) {
      var dd = Number(dmyMatch[1]), dm = Number(dmyMatch[2]), dy = Number(dmyMatch[3]);
      return { y: dy, m: dm, d: dd, utcMs: Date.UTC(dy, dm - 1, dd) };
    }
    var parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
      return {
        y: parsed.getUTCFullYear(),
        m: parsed.getUTCMonth() + 1,
        d: parsed.getUTCDate(),
        utcMs: Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate())
      };
    }
    return null;
  }

  /* ------------------------------------------------------------------------
     Native ZIP Reader using DecompressionStream('deflate-raw')
     ------------------------------------------------------------------------ */

  function indexZipCentralDirectory(u8) {
    if (typeof DecompressionStream === 'undefined' || typeof Response === 'undefined') {
      return null;
    }
    if (u8.length < 22 || u8[0] !== 0x50 || u8[1] !== 0x4b) return null;

    var eocd = -1;
    var minOff = Math.max(0, u8.length - 65557);
    for (var i = u8.length - 22; i >= minOff; i--) {
      if (u8[i] === 0x50 && u8[i + 1] === 0x4b && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) {
        eocd = i;
        break;
      }
    }
    if (eocd === -1) return null;

    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var cdCount = dv.getUint16(eocd + 10, true);
    var cdSize = dv.getUint32(eocd + 12, true);
    var cdOff = dv.getUint32(eocd + 16, true);
    if (cdCount === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) return null;
    if (cdOff + cdSize > u8.length) return null;

    var dec = new TextDecoder('utf-8');
    var entries = Object.create(null);
    var ptr = cdOff;
    for (var idx = 0; idx < cdCount; idx++) {
      if (ptr + 46 > u8.length) return null;
      if (dv.getUint32(ptr, true) !== 0x02014b50) return null;
      var compMethod = dv.getUint16(ptr + 10, true);
      var compSize = dv.getUint32(ptr + 20, true);
      var uncompSize = dv.getUint32(ptr + 24, true);
      var nameLen = dv.getUint16(ptr + 28, true);
      var extraLen = dv.getUint16(ptr + 30, true);
      var commLen = dv.getUint16(ptr + 32, true);
      var localOff = dv.getUint32(ptr + 42, true);
      if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOff === 0xffffffff) return null;
      if (compMethod !== 0 && compMethod !== 8) return null;

      var rawName = dec.decode(u8.subarray(ptr + 46, ptr + 46 + nameLen));
      entries[rawName.replace(/^\/+/, '').toLowerCase()] = {
        compMethod: compMethod,
        compSize: compSize,
        localOff: localOff
      };
      ptr += 46 + nameLen + extraLen + commLen;
    }

    async function readTextEntry(pathTarget) {
      var key = pathTarget.replace(/^\/+/, '').toLowerCase();
      var e = entries[key];
      if (!e) return '';
      if (dv.getUint32(e.localOff, true) !== 0x04034b50) {
        throw new Error('Corrupt local ZIP header');
      }
      var lNameLen = dv.getUint16(e.localOff + 26, true);
      var lExtraLen = dv.getUint16(e.localOff + 28, true);
      var dataStart = e.localOff + 30 + lNameLen + lExtraLen;
      var slice = u8.subarray(dataStart, dataStart + e.compSize);
      if (e.compMethod === 0) {
        return new TextDecoder('utf-8').decode(slice);
      }
      var ds = new DecompressionStream('deflate-raw');
      var writer = ds.writable.getWriter();
      writer.write(slice);
      writer.close();
      var ab = await new Response(ds.readable).arrayBuffer();
      return new TextDecoder('utf-8').decode(ab);
    }

    return {
      has: function (pathTarget) {
        return Boolean(entries[pathTarget.replace(/^\/+/, '').toLowerCase()]);
      },
      readText: readTextEntry
    };
  }

  /* ------------------------------------------------------------------------
     Fast XML / OOXML Helpers
     ------------------------------------------------------------------------ */

  var ENTITY_RE = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g;
  function unescapeXml(str) {
    if (!str || str.indexOf('&') === -1) return str;
    return str.replace(ENTITY_RE, function (m) {
      if (m === '&amp;') return '&';
      if (m === '&lt;') return '<';
      if (m === '&gt;') return '>';
      if (m === '&quot;') return '"';
      if (m === '&apos;') return "'";
      if (m[2] === 'x' || m[2] === 'X') {
        return String.fromCodePoint(parseInt(m.slice(3, -1), 16));
      }
      return String.fromCodePoint(parseInt(m.slice(2, -1), 10));
    });
  }

  function colLettersToIndex(str, start, end) {
    var col = 0;
    for (var i = start; i < end; i++) {
      var code = str.charCodeAt(i);
      if (code >= 65 && code <= 90) {
        col = col * 26 + (code - 64);
      } else {
        break;
      }
    }
    return col - 1;
  }

  function getZipXmlCfb(cfb, pathTarget) {
    var normTarget = pathTarget.replace(/^\/+/, '').toLowerCase();
    var dec = new TextDecoder('utf-8');
    for (var i = 0; i < cfb.FullPaths.length; i++) {
      var p = cfb.FullPaths[i].replace(/^Root Entry\//i, '').replace(/^\/+/, '').toLowerCase();
      if (p === normTarget) {
        var entry = cfb.FileIndex[i];
        if (!entry || !entry.content) return '';
        var bytes = entry.content instanceof Uint8Array ? entry.content : new Uint8Array(entry.content);
        return dec.decode(bytes);
      }
    }
    return '';
  }

  function getAttr(tagText, attrRegex) {
    var m = tagText.match(attrRegex);
    return m ? unescapeXml(m[1]) : '';
  }

  function parseWorkbookTargets(wbXml, relsXml) {
    var relMap = Object.create(null);
    var relRe = /<Relationship\b[^>]*>/g;
    var rm;
    while ((rm = relRe.exec(relsXml)) !== null) {
      var tag = rm[0];
      var id = getAttr(tag, /\bId="([^"]*)"/);
      var target = getAttr(tag, /\bTarget="([^"]*)"/);
      if (id && target) {
        var clean = target.replace(/^\/+/, '');
        if (!clean.toLowerCase().startsWith('xl/')) clean = 'xl/' + clean;
        relMap[id] = clean;
      }
    }

    var sheetMap = Object.create(null);
    var shRe = /<sheet\b[^>]*>/g;
    var sm;
    while ((sm = shRe.exec(wbXml)) !== null) {
      var sTag = sm[0];
      var name = getAttr(sTag, /\bname="([^"]*)"/);
      var rid = getAttr(sTag, /\b(?:r:id|id)="([^"]*)"/);
      if (name && rid && relMap[rid]) {
        sheetMap[normStr(name)] = { name: name, path: relMap[rid] };
      }
    }
    return sheetMap;
  }

  function parseSharedStrings(sstXml) {
    var sst = [];
    if (!sstXml) return sst;
    var pos = 0;
    while (true) {
      var siStart = sstXml.indexOf('<si', pos);
      if (siStart === -1) break;
      var gt = sstXml.indexOf('>', siStart);
      if (gt === -1) break;
      if (sstXml.charCodeAt(gt - 1) === 47) {
        sst.push('');
        pos = gt + 1;
        continue;
      }
      var siEnd = sstXml.indexOf('</si>', gt + 1);
      if (siEnd === -1) break;

      var chunk = sstXml.slice(gt + 1, siEnd);
      if (chunk.indexOf('<rPh') !== -1) {
        chunk = chunk.replace(/<rPh[\s\S]*?<\/rPh>/g, '');
      }
      var txt = '';
      var tPos = 0;
      while (true) {
        var tOpen = chunk.indexOf('<t', tPos);
        if (tOpen === -1) break;
        var nextCh = chunk.charCodeAt(tOpen + 2);
        if (nextCh !== 62 && nextCh !== 32) {
          tPos = tOpen + 2;
          continue;
        }
        var tGt = chunk.indexOf('>', tOpen);
        if (tGt === -1) break;
        if (chunk.charCodeAt(tGt - 1) === 47) {
          tPos = tGt + 1;
          continue;
        }
        var tClose = chunk.indexOf('</t>', tGt + 1);
        if (tClose === -1) break;
        txt += chunk.slice(tGt + 1, tClose);
        tPos = tClose + 4;
      }
      sst.push(unescapeXml(txt));
      pos = siEnd + 5;
    }
    return sst;
  }

  function extractInlineText(cellBody) {
    var txt = '';
    var tPos = 0;
    while (true) {
      var tOpen = cellBody.indexOf('<t', tPos);
      if (tOpen === -1) break;
      var nextCh = cellBody.charCodeAt(tOpen + 2);
      if (nextCh !== 62 && nextCh !== 32) {
        tPos = tOpen + 2;
        continue;
      }
      var tGt = cellBody.indexOf('>', tOpen);
      if (tGt === -1) break;
      if (cellBody.charCodeAt(tGt - 1) === 47) {
        tPos = tGt + 1;
        continue;
      }
      var tClose = cellBody.indexOf('</t>', tGt + 1);
      if (tClose === -1) break;
      txt += cellBody.slice(tGt + 1, tClose);
      tPos = tClose + 4;
    }
    return unescapeXml(txt);
  }

  function decodeCellBody(cellAttrs, cellBody, sst) {
    var tType = '';
    var tIdx = cellAttrs.indexOf('t="');
    if (tIdx !== -1) {
      var tEnd = cellAttrs.indexOf('"', tIdx + 3);
      if (tEnd !== -1) tType = cellAttrs.slice(tIdx + 3, tEnd);
    }

    if (tType === 'inlineStr') {
      return extractInlineText(cellBody);
    }

    var vStart = cellBody.indexOf('<v>');
    if (vStart === -1) {
      var vOpen = cellBody.indexOf('<v ');
      if (vOpen !== -1) {
        var vGt = cellBody.indexOf('>', vOpen);
        if (vGt !== -1 && cellBody.charCodeAt(vGt - 1) !== 47) {
          vStart = vGt - 2;
        }
      }
    }
    if (vStart === -1) return null;
    var valStart = vStart + 3;
    var vEnd = cellBody.indexOf('</v>', valStart);
    if (vEnd === -1) return null;
    var raw = cellBody.slice(valStart, vEnd);

    if (tType === 's') {
      var si = Number(raw);
      return Number.isFinite(si) && si >= 0 && si < sst.length ? sst[si] : '';
    }
    if (tType === 'str') {
      return unescapeXml(raw);
    }
    if (tType === 'e') {
      return raw || '#N/A';
    }
    if (tType === 'b') {
      return raw === '1' ? 1 : 0;
    }
    var num = Number(raw);
    return raw !== '' && Number.isFinite(num) ? num : raw;
  }

  function scanSheetXml(xml, sst, requiredCols, optionalCols, sheetLabel, onRow, onProgressTick) {
    optionalCols = optionalCols || [];
    var headerBuilt = false;
    var colToSlot = [];
    var allCols = requiredCols.concat(optionalCols);
    var slotsLen = allCols.length;
    var slots = new Array(slotsLen);
    var rowCount = 0;
    var presentOptional = Object.create(null);

    var pos = xml.indexOf('<sheetData');
    if (pos === -1) pos = 0;

    while (true) {
      var rStart = xml.indexOf('<row', pos);
      if (rStart === -1) break;
      var nextChar = xml.charCodeAt(rStart + 4);
      if (nextChar !== 32 && nextChar !== 62) {
        pos = rStart + 4;
        continue;
      }
      var rGt = xml.indexOf('>', rStart);
      if (rGt === -1) break;
      if (xml.charCodeAt(rGt - 1) === 47) {
        pos = rGt + 1;
        continue;
      }
      var rEnd = xml.indexOf('</row>', rGt + 1);
      if (rEnd === -1) break;

      if (!headerBuilt) {
        var hdrMap = Object.create(null);
        var hPos = rGt + 1;
        var hSeq = 0;
        var foundAnyHeader = false;

        while (hPos < rEnd) {
          var cStart = xml.indexOf('<c', hPos);
          if (cStart === -1 || cStart >= rEnd) break;
          var cNext = xml.charCodeAt(cStart + 2);
          if (cNext !== 32 && cNext !== 62) {
            hPos = cStart + 2;
            continue;
          }
          var cGt = xml.indexOf('>', cStart);
          if (cGt === -1 || cGt >= rEnd) break;
          if (xml.charCodeAt(cGt - 1) === 47) {
            hSeq++;
            hPos = cGt + 1;
            continue;
          }
          var cEnd = xml.indexOf('</c>', cGt + 1);
          if (cEnd === -1 || cEnd > rEnd) break;

          var cAttrs = xml.slice(cStart + 2, cGt);
          var rAttrIdx = cAttrs.indexOf('r="');
          var colIdx = rAttrIdx !== -1 ? colLettersToIndex(cAttrs, rAttrIdx + 3, cAttrs.length) : hSeq;
          hSeq = colIdx + 1;

          var hVal = decodeCellBody(cAttrs, xml.slice(cGt + 1, cEnd), sst);
          var hKey = normStr(hVal);
          if (hKey && hdrMap[hKey] === undefined) {
            hdrMap[hKey] = colIdx;
            foundAnyHeader = true;
          }
          hPos = cEnd + 4;
        }

        if (foundAnyHeader) {
          var missing = [];
          var maxCol = 0;
          for (var i = 0; i < requiredCols.length; i++) {
            var reqKey = normStr(requiredCols[i]);
            if (hdrMap[reqKey] === undefined) {
              missing.push(requiredCols[i]);
            } else if (hdrMap[reqKey] > maxCol) {
              maxCol = hdrMap[reqKey];
            }
          }
          if (missing.length > 0) {
            throw new Error('Sheet "' + sheetLabel + '" kekurangan kolom wajib: ' + missing.join(', '));
          }
          for (var oi = 0; oi < optionalCols.length; oi++) {
            var optName = optionalCols[oi];
            var optKey = normStr(optName);
            var exists = hdrMap[optKey] !== undefined;
            presentOptional[optName] = exists;
            if (exists && hdrMap[optKey] > maxCol) {
              maxCol = hdrMap[optKey];
            }
          }
          colToSlot = new Array(maxCol + 1);
          for (var ci = 0; ci <= maxCol; ci++) colToSlot[ci] = -1;
          for (var ri = 0; ri < allCols.length; ri++) {
            var mappedCol = hdrMap[normStr(allCols[ri])];
            if (mappedCol !== undefined) {
              colToSlot[mappedCol] = ri;
            }
          }
          headerBuilt = true;
        }
      } else {
        for (var si = 0; si < slotsLen; si++) slots[si] = null;
        var hasVal = false;
        var dPos = rGt + 1;
        var dSeq = 0;

        while (dPos < rEnd) {
          var dcStart = xml.indexOf('<c', dPos);
          if (dcStart === -1 || dcStart >= rEnd) break;
          var dcNext = xml.charCodeAt(dcStart + 2);
          if (dcNext !== 32 && dcNext !== 62) {
            dPos = dcStart + 2;
            continue;
          }
          var dcGt = xml.indexOf('>', dcStart);
          if (dcGt === -1 || dcGt >= rEnd) break;
          var isSelfClosed = xml.charCodeAt(dcGt - 1) === 47;

          var dColIdx = -1;
          var drIdx = xml.indexOf('r="', dcStart + 2);
          if (drIdx !== -1 && drIdx < dcGt) {
            dColIdx = colLettersToIndex(xml, drIdx + 3, dcGt);
          } else {
            dColIdx = dSeq;
          }
          dSeq = dColIdx + 1;

          if (isSelfClosed) {
            dPos = dcGt + 1;
            continue;
          }

          var dcEnd = xml.indexOf('</c>', dcGt + 1);
          if (dcEnd === -1 || dcEnd > rEnd) break;

          var slotIdx = dColIdx >= 0 && dColIdx < colToSlot.length ? colToSlot[dColIdx] : -1;
          if (slotIdx !== -1) {
            var val = decodeCellBody(xml.slice(dcStart + 2, dcGt), xml.slice(dcGt + 1, dcEnd), sst);
            if (val !== null && val !== '') {
              slots[slotIdx] = val;
              hasVal = true;
            }
          }
          dPos = dcEnd + 4;
        }

        if (hasVal) {
          rowCount++;
          onRow(slots, presentOptional);
          if (onProgressTick && (rowCount % 18000 === 0)) {
            onProgressTick(rowCount);
          }
        }
      }

      pos = rEnd + 6;
    }

    if (!headerBuilt) {
      throw new Error('Sheet "' + sheetLabel + '" kosong atau tidak memiliki baris header.');
    }
    return { rowCount: rowCount, presentOptional: presentOptional };
  }

  /* ------------------------------------------------------------------------
     Fallback SheetJS 0.18.5 Dense-Mode Helpers (non-OOXML spreadsheets)
     ------------------------------------------------------------------------ */

  function cellValDense(cell) {
    if (!cell) return null;
    if (cell.t === 'e') return cell.w || '#N/A';
    return cell.v !== undefined ? cell.v : (cell.w !== undefined ? cell.w : null);
  }

  function readDenseRowsFallback(sheet, XLSX) {
    if (sheet && Array.isArray(sheet['!data'])) return sheet['!data'];
    if (sheet && Array.isArray(sheet[0])) {
      var denseArr = [];
      for (var k in sheet) {
        if (k.charCodeAt(0) !== 33 && /^\d+$/.test(k)) {
          denseArr[Number(k)] = sheet[k];
        }
      }
      return denseArr;
    }
    var ref = sheet['!ref'];
    if (!ref) return [];
    var rows = [];
    var range = XLSX.utils.decode_range(ref);
    for (var R = range.s.r; R <= range.e.r; R++) {
      var rowArr = [];
      for (var C = range.s.c; C <= range.e.c; C++) {
        rowArr[C] = sheet[XLSX.utils.encode_cell({ r: R, c: C })];
      }
      rows[R] = rowArr;
    }
    return rows;
  }

  function scanDenseSheetFallback(rows, requiredCols, optionalCols, sheetLabel, onRow) {
    optionalCols = optionalCols || [];
    var allCols = requiredCols.concat(optionalCols);
    var headerRow = rows[0] || [];
    var map = Object.create(null);
    for (var c = 0; c < headerRow.length; c++) {
      var h = normStr(cellValDense(headerRow[c]));
      if (h && map[h] === undefined) map[h] = c;
    }
    var missing = [];
    var colIdxs = [];
    for (var i = 0; i < requiredCols.length; i++) {
      var k = normStr(requiredCols[i]);
      if (map[k] === undefined) missing.push(requiredCols[i]);
      else colIdxs.push(map[k]);
    }
    if (missing.length > 0) {
      throw new Error('Sheet "' + sheetLabel + '" kekurangan kolom wajib: ' + missing.join(', '));
    }
    var presentOptional = Object.create(null);
    for (var oi = 0; oi < optionalCols.length; oi++) {
      var optName = optionalCols[oi];
      var optKey = normStr(optName);
      var exists = map[optKey] !== undefined;
      presentOptional[optName] = exists;
      colIdxs.push(exists ? map[optKey] : -1);
    }
    var slots = new Array(allCols.length);
    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      if (!row) continue;
      var hasVal = false;
      for (var j = 0; j < colIdxs.length; j++) {
        var cIdx = colIdxs[j];
        var v = cIdx >= 0 ? cellValDense(row[cIdx]) : null;
        slots[j] = v;
        if (v !== null && String(v).trim() !== '') hasVal = true;
      }
      if (hasVal) onRow(slots, presentOptional);
    }
    return { presentOptional: presentOptional };
  }

  /* ------------------------------------------------------------------------
     Main Async Parse & Pre-Aggregate Entry Point
     ------------------------------------------------------------------------ */

  async function parseArrayBuffer(arrayBuffer, fileName, onProgress, xlsxLib) {
    var emit = typeof onProgress === 'function' ? onProgress : function () {};
    emit(8, 'Mengekstrak file workbook Excel...');

    var bytes = new Uint8Array(arrayBuffer);
    var salesCols = ['Nama Toko', 'Created on', 'Brand', 'Quantity', 'Net', 'SKU', 'CATEGORY 2', 'CATEGORY 3', 'Salesman'];
    var salesOptCols = ['SKU 2', 'No Pesanan'];
    var stockCols = ['Warehouse Name', 'Brand', 'Available Quantity', 'SKU', 'CATEGORY 2', 'CATEGORY 3'];
    var stockOptCols = ['SKU 2'];
    var targetCols = [
      'Period', 'Store Name', 'Total Target', 'Target Device', 'Target ACC', 'Target VAS',
      'APPLE', 'SAMSUNG', 'HUAWEI', 'OPPO', 'VIVO', 'XIAOMI', 'INFINIX'
    ];
    var paymentCols = ['Namatoko', 'Payment Date', 'Amount', 'Jenis', 'Nama Bank'];
    var paymentOptCols = ['Tahun', 'Bulan', 'No Pesanan'];

    var mode = '';
    var xmlBundle = null;
    var wbFallback = null;
    var fbSheetNames = Object.create(null);
    var hasPaymentSheet = false;

    // Path 1: Native parallel ZIP DecompressionStream (fastest in Chrome/Edge/Node)
    var zipReader = indexZipCentralDirectory(bytes);
    if (zipReader && zipReader.has('xl/workbook.xml') && zipReader.has('xl/_rels/workbook.xml.rels')) {
      try {
        emit(14, 'Membuka arsip XLSX dengan akselerasi native...');
        var metaXmls = await Promise.all([
          zipReader.readText('xl/workbook.xml'),
          zipReader.readText('xl/_rels/workbook.xml.rels')
        ]);
        var sheetTargets = parseWorkbookTargets(metaXmls[0], metaXmls[1]);
        var missNative = [];
        if (!sheetTargets.SALES) missNative.push('Sales');
        if (!sheetTargets.STOCK) missNative.push('Stock');
        if (!sheetTargets.TARGET) missNative.push('Target');
        if (missNative.length > 0) {
          throw new Error('Sheet wajib tidak ditemukan: ' + missNative.join(', ') + '. File harus memiliki sheet Sales, Stock, dan Target.');
        }
        hasPaymentSheet = Boolean(sheetTargets.PAYMENT);
        emit(22, 'Mendekompresi sheet secara paralel...');
        var jobs = [
          zipReader.has('xl/sharedStrings.xml') ? zipReader.readText('xl/sharedStrings.xml') : Promise.resolve(''),
          zipReader.readText(sheetTargets.SALES.path),
          zipReader.readText(sheetTargets.STOCK.path),
          zipReader.readText(sheetTargets.TARGET.path)
        ];
        if (hasPaymentSheet) {
          jobs.push(zipReader.readText(sheetTargets.PAYMENT.path));
        }
        var inflated = await Promise.all(jobs);
        xmlBundle = {
          sstXml: inflated[0],
          salesXml: inflated[1],
          stockXml: inflated[2],
          targetXml: inflated[3],
          paymentXml: hasPaymentSheet ? inflated[4] : ''
        };
        mode = 'xml';
      } catch (nativeErr) {
        if (nativeErr && nativeErr.message && nativeErr.message.indexOf('Sheet wajib') !== -1) {
          throw nativeErr;
        }
        mode = '';
      }
    }

    // Path 2: SheetJS CFB fallback
    if (!mode) {
      var XLSX = ensureXlsx(xlsxLib);
      if (typeof XLSX === 'undefined') {
        throw new Error('Library SheetJS (xlsx) gagal dimuat. Reload halaman.');
      }

      if (XLSX.CFB && typeof XLSX.CFB.read === 'function') {
        try {
          var cfb = XLSX.CFB.read(bytes, { type: 'array' });
          var wbXml = getZipXmlCfb(cfb, 'xl/workbook.xml');
          var relsXml = getZipXmlCfb(cfb, 'xl/_rels/workbook.xml.rels');
          if (wbXml && relsXml) {
            var cfbTargets = parseWorkbookTargets(wbXml, relsXml);
            var missCfb = [];
            if (!cfbTargets.SALES) missCfb.push('Sales');
            if (!cfbTargets.STOCK) missCfb.push('Stock');
            if (!cfbTargets.TARGET) missCfb.push('Target');
            if (missCfb.length > 0) {
              throw new Error('Sheet wajib tidak ditemukan: ' + missCfb.join(', ') + '. File harus memiliki sheet Sales, Stock, dan Target.');
            }
            hasPaymentSheet = Boolean(cfbTargets.PAYMENT);
            xmlBundle = {
              sstXml: getZipXmlCfb(cfb, 'xl/sharedStrings.xml'),
              salesXml: getZipXmlCfb(cfb, cfbTargets.SALES.path),
              stockXml: getZipXmlCfb(cfb, cfbTargets.STOCK.path),
              targetXml: getZipXmlCfb(cfb, cfbTargets.TARGET.path),
              paymentXml: hasPaymentSheet ? getZipXmlCfb(cfb, cfbTargets.PAYMENT.path) : ''
            };
            mode = 'xml';
          }
        } catch (cfbErr) {
          if (cfbErr && cfbErr.message && cfbErr.message.indexOf('Sheet wajib') !== -1) {
            throw cfbErr;
          }
          mode = '';
        }
      }

      // Path 3: Full SheetJS read fallback
      if (!mode) {
        emit(25, 'Membaca workbook dengan SheetJS...');
        wbFallback = XLSX.read(bytes, {
          type: 'array',
          dense: true,
          cellDates: false,
          cellHTML: false,
          cellFormula: false,
          cellStyles: false
        });
        for (var si0 = 0; si0 < wbFallback.SheetNames.length; si0++) {
          var sn0 = wbFallback.SheetNames[si0];
          fbSheetNames[normStr(sn0)] = sn0;
        }
        var missFb = [];
        if (!fbSheetNames.SALES) missFb.push('Sales');
        if (!fbSheetNames.STOCK) missFb.push('Stock');
        if (!fbSheetNames.TARGET) missFb.push('Target');
        if (missFb.length > 0) {
          throw new Error('Sheet wajib tidak ditemukan: ' + missFb.join(', ') + '. File harus memiliki sheet Sales, Stock, dan Target.');
        }
        hasPaymentSheet = Boolean(fbSheetNames.PAYMENT);
        mode = 'dense';
      }
    }

    // Shared dictionaries
    var storeList = [];
    var storeMap = Object.create(null);
    function getOrCreateStore(rawName, sourceFlag) {
      var key = normStr(rawName);
      if (!key) return -1;
      var id = storeMap[key];
      if (id === undefined) {
        id = storeList.length;
        storeMap[key] = id;
        storeList.push({
          id: id,
          key: key,
          name: cleanDisplay(rawName),
          hasSales: false,
          hasStock: false,
          hasTarget: false,
          hasPayment: false
        });
      }
      if (sourceFlag) storeList[id][sourceFlag] = true;
      return id;
    }

    var brandList = [];
    var brandMap = Object.create(null);
    function getOrCreateBrand(rawBrand) {
      var key = normStr(rawBrand);
      if (!key) return -1;
      var id = brandMap[key];
      if (id === undefined) {
        id = brandList.length;
        brandMap[key] = id;
        brandList.push({ id: id, key: key, name: cleanDisplay(rawBrand) });
      }
      return id;
    }

    var skuList = [];
    var skuMap = Object.create(null);
    function getOrCreateSku(rawSku, brandId, cat2) {
      var key = normStr(rawSku);
      var id = skuMap[key];
      if (id === undefined) {
        id = skuList.length;
        skuMap[key] = id;
        skuList.push({
          id: id,
          key: key,
          name: cleanDisplay(rawSku),
          brandId: brandId,
          cat2: cat2,
          totalNet: 0,
          totalQty: 0,
          hasSalesRow: false,
          unitPrice: null
        });
      } else {
        if (skuList[id].brandId === -1 && brandId !== -1) skuList[id].brandId = brandId;
        if (!skuList[id].cat2 && cat2) skuList[id].cat2 = cat2;
      }
      return id;
    }

    var sku2List = [];
    var sku2Map = Object.create(null);
    function getOrCreateSku2(rawSku2, brandId, cat2) {
      var key = normStr(rawSku2);
      var id = sku2Map[key];
      if (id === undefined) {
        id = sku2List.length;
        sku2Map[key] = id;
        sku2List.push({
          id: id,
          key: key,
          name: cleanDisplay(rawSku2),
          brandId: brandId,
          cat2: cat2
        });
      } else {
        if (sku2List[id].brandId === -1 && brandId !== -1) sku2List[id].brandId = brandId;
        if (!sku2List[id].cat2 && cat2) sku2List[id].cat2 = cat2;
      }
      return id;
    }

    var salesmanList = [];
    var salesmanMap = Object.create(null);
    function getOrCreateSalesman(rawSalesman) {
      var disp = cleanDisplay(rawSalesman) || '(Tanpa Salesman)';
      var key = normStr(disp);
      var id = salesmanMap[key];
      if (id === undefined) {
        id = salesmanList.length;
        salesmanMap[key] = id;
        salesmanList.push({ id: id, key: key, name: disp });
      }
      return id;
    }

    var jenisList = [];
    var jenisMap = Object.create(null);
    function getOrCreateJenis(rawJenis) {
      var disp = formatJenisLabel(rawJenis);
      var key = normStr(rawJenis) || '(KOSONG)';
      var id = jenisMap[key];
      if (id === undefined) {
        id = jenisList.length;
        jenisMap[key] = id;
        jenisList.push({ id: id, key: key, name: disp });
      }
      return id;
    }

    var bankList = [];
    var bankMap = Object.create(null);
    function getOrCreateBank(rawBank) {
      var disp = formatBankLabel(rawBank);
      var key = normStr(rawBank) || '(KOSONG)';
      var id = bankMap[key];
      if (id === undefined) {
        id = bankList.length;
        bankMap[key] = id;
        bankList.push({ id: id, key: key, name: disp });
      }
      return id;
    }

    var salesRowCount = 0;
    var giftRowCount = 0;
    var giftNonZeroNetCount = 0;
    var naNonGiftCount = 0;
    var naNonGiftNonZeroCount = 0;
    var missingSkuSalesCount = 0;
    var missingSkuDeviceCount = 0;
    var missingSku2DeviceCount = 0;
    var negativeNetCount = 0;
    var badSalesDateCount = 0;
    var hasSku2Sales = false;

    var minDateMs = Infinity;
    var maxDateMs = -Infinity;
    var minYmd = '';
    var maxYmd = '';

    var dailyMap = Object.create(null);
    var monthBrandMap = Object.create(null);
    var monthBrandCat2Map = Object.create(null);
    var monthCatMap = Object.create(null);
    var monthVasBrandMap = Object.create(null);
    var monthDowDevMap = Object.create(null);
    var monthSkuMap = Object.create(null);
    var dailySkuMap = Object.create(null);
    var dailySku2Map = Object.create(null);
    var salesmanSku2Map = Object.create(null);
    var weekList = [];
    var weekMap = Object.create(null);
    function getOrCreateWeek(utcMs) {
      var info = getCalendarWeekInfo(utcMs);
      var id = weekMap[info.key];
      if (id === undefined) {
        id = weekList.length;
        weekMap[info.key] = id;
        weekList.push({
          id: id,
          key: info.key,
          startYmd: info.startYmd,
          endYmd: info.endYmd,
          startMs: info.startMs,
          endMs: info.endMs
        });
      }
      return id;
    }
    var weeklyStoreMap = Object.create(null);
    var weeklyBrandMap = Object.create(null);
    var weeklySkuMap = Object.create(null);
    var weeklySalesmanMap = Object.create(null);
    var yearsSet = Object.create(null);
    var monthsByYearSet = Object.create(null);
    var deviceCat2Set = Object.create(null);
    var deviceDateSkuRecords = [];
    var devOrdersMap = Object.create(null);
    var totalDeviceRowsForJoin = 0;

    function handleSalesRow(slots, presentOpt) {
      salesRowCount++;
      var dt = parseExcelDateUTC(slots[1]);
      if (!dt) {
        badSalesDateCount++;
        return;
      }

      if (dt.utcMs < minDateMs) {
        minDateMs = dt.utcMs;
        minYmd = formatYmd(dt.y, dt.m, dt.d);
      }
      if (dt.utcMs > maxDateMs) {
        maxDateMs = dt.utcMs;
        maxYmd = formatYmd(dt.y, dt.m, dt.d);
      }

      yearsSet[dt.y] = true;
      if (!monthsByYearSet[dt.y]) monthsByYearSet[dt.y] = Object.create(null);
      monthsByYearSet[dt.y][dt.m] = true;

      var storeId = getOrCreateStore(slots[0], 'hasSales');
      var brandId = getOrCreateBrand(slots[2]);
      var qty = toNum(slots[3]);
      var net = toNum(slots[4]);
      var rawSku = slots[5];
      var skuMissing = isMissingSku(rawSku);
      var cat2 = normStr(slots[6]);
      var cat3 = normStr(slots[7]);
      var salesmanId = getOrCreateSalesman(slots[8]);

      var colHasSku2 = Boolean(presentOpt && presentOpt['SKU 2']);
      if (colHasSku2) hasSku2Sales = true;
      var rawSku2 = colHasSku2 ? slots[9] : rawSku;
      var sku2Missing = isMissingSku(rawSku2);

      if (net < 0) negativeNetCount++;
      if (skuMissing) missingSkuSalesCount++;

      // Raw CATEGORY 3 code for Section 4 filtering (matches Excel column directly)
      var rawCat3Code = 3; // #N/A / other
      if (cat3 === 'DEVICE') rawCat3Code = 0;
      else if (cat3 === 'ACC') rawCat3Code = 1;
      else if (cat3 === 'VAS') rawCat3Code = 2;

      // Track raw DEVICE rows by No Pesanan for Section 5 Payment-Order join
      if (rawCat3Code === 0) {
        totalDeviceRowsForJoin++;
        var hasOrdCol = Boolean(presentOpt && presentOpt['No Pesanan']);
        var ordNo = hasOrdCol ? cleanDisplay(slots[10]) : '';
        if (ordNo) {
          var joinSku2Id = sku2Missing ? -1 : getOrCreateSku2(rawSku2, brandId, cat2);
          if (!devOrdersMap[ordNo]) devOrdersMap[ordNo] = [];
          devOrdersMap[ordNo].push({ sku2Id: joinSku2Id, net: net });
        }
      }

      var cat3Code = 4;
      if (cat2 === 'GIFT') {
        cat3Code = 3;
        giftRowCount++;
        if (net !== 0) giftNonZeroNetCount++;
      } else if (cat3 === 'DEVICE') {
        cat3Code = 0;
      } else if (cat3 === 'ACC') {
        cat3Code = 1;
      } else if (cat3 === 'VAS') {
        cat3Code = 2;
      } else {
        cat3Code = 4;
        naNonGiftCount++;
        if (net !== 0) naNonGiftNonZeroCount++;
      }

      // Section 4 Salesman x Year x Month x Store x Brand x Category3 x SKU 2 cube
      var s4Sku2Id = sku2Missing ? -1 : getOrCreateSku2(rawSku2, brandId, cat2);
      var s4Key = dt.y + '|' + dt.m + '|' + storeId + '|' + salesmanId + '|' + brandId + '|' + rawCat3Code + '|' + s4Sku2Id;
      var s4Agg = salesmanSku2Map[s4Key];
      if (!s4Agg) {
        s4Agg = [dt.y, dt.m, storeId, salesmanId, brandId, rawCat3Code, s4Sku2Id, 0, 0];
        salesmanSku2Map[s4Key] = s4Agg;
      }
      s4Agg[7] += qty;
      s4Agg[8] += net;

      var dKey = dt.y + '|' + dt.m + '|' + dt.d + '|' + storeId;
      var dAgg = dailyMap[dKey];
      if (!dAgg) {
        dAgg = [dt.y, dt.m, dt.d, storeId, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        dailyMap[dKey] = dAgg;
      }
      dAgg[4] += net;
      dAgg[5] += qty;
      dAgg[6] += 1;

      // Weekly (Monday-Sunday) cubes for Section 6
      var weekId = getOrCreateWeek(dt.utcMs);
      var wsKey = weekId + '|' + dt.y + '|' + dt.m + '|' + storeId;
      var wsAgg = weeklyStoreMap[wsKey];
      if (!wsAgg) {
        wsAgg = [weekId, dt.y, dt.m, storeId, 0, 0, 0, 0, 0];
        weeklyStoreMap[wsKey] = wsAgg;
      }
      wsAgg[4] += net;
      wsAgg[5] += qty;
      wsAgg[6] += 1;

      var wsmKey = weekId + '|' + dt.y + '|' + dt.m + '|' + storeId + '|' + salesmanId;
      var wsmAgg = weeklySalesmanMap[wsmKey];
      if (!wsmAgg) {
        wsmAgg = [weekId, dt.y, dt.m, storeId, salesmanId, 0, 0];
        weeklySalesmanMap[wsmKey] = wsmAgg;
      }
      wsmAgg[5] += net;
      wsmAgg[6] += qty;

      if (cat3Code === 0) {
        dAgg[7] += qty;
        dAgg[8] += net;
        wsAgg[7] += net;
        wsAgg[8] += qty;
        if (cat2) deviceCat2Set[cat2] = true;

        var utcDow = (new Date(dt.utcMs).getUTCDay() + 6) % 7; // 0=Mon..6=Sun
        var dowKey = dt.y + '|' + dt.m + '|' + utcDow + '|' + storeId + '|' + brandId + '|' + cat2;
        var dowAgg = monthDowDevMap[dowKey];
        if (!dowAgg) {
          dowAgg = [dt.y, dt.m, utcDow, storeId, brandId, cat2, 0, 0];
          monthDowDevMap[dowKey] = dowAgg;
        }
        dowAgg[6] += net;
        dowAgg[7] += qty;

        if (brandId !== -1) {
          var mbKey = dt.y + '|' + dt.m + '|' + storeId + '|' + brandId;
          var mbAgg = monthBrandMap[mbKey];
          if (!mbAgg) {
            mbAgg = [dt.y, dt.m, storeId, brandId, 0, 0];
            monthBrandMap[mbKey] = mbAgg;
          }
          mbAgg[4] += net;
          mbAgg[5] += qty;

          var mbcKey = dt.y + '|' + dt.m + '|' + storeId + '|' + brandId + '|' + cat2;
          var mbcAgg = monthBrandCat2Map[mbcKey];
          if (!mbcAgg) {
            mbcAgg = [dt.y, dt.m, storeId, brandId, cat2, 0, 0];
            monthBrandCat2Map[mbcKey] = mbcAgg;
          }
          mbcAgg[5] += net;
          mbcAgg[6] += qty;

          var wbKey = weekId + '|' + dt.y + '|' + dt.m + '|' + storeId + '|' + brandId;
          var wbAgg = weeklyBrandMap[wbKey];
          if (!wbAgg) {
            wbAgg = [weekId, dt.y, dt.m, storeId, brandId, 0, 0];
            weeklyBrandMap[wbKey] = wbAgg;
          }
          wbAgg[5] += net;
          wbAgg[6] += qty;
        }

        var skuId = -1;
        if (skuMissing) {
          missingSkuDeviceCount++;
        } else {
          skuId = getOrCreateSku(rawSku, brandId, cat2);
          skuList[skuId].hasSalesRow = true;
          skuList[skuId].totalNet += net;
          skuList[skuId].totalQty += qty;

          var msKey = dt.y + '|' + dt.m + '|' + storeId + '|' + brandId + '|' + cat2 + '|' + skuId;
          var msAgg = monthSkuMap[msKey];
          if (!msAgg) {
            msAgg = [dt.y, dt.m, storeId, brandId, cat2, skuId, 0, 0];
            monthSkuMap[msKey] = msAgg;
          }
          msAgg[6] += qty;
          msAgg[7] += net;
        }

        var devSku2Id = -1;
        if (sku2Missing) {
          missingSku2DeviceCount++;
        } else {
          devSku2Id = getOrCreateSku2(rawSku2, brandId, cat2);
        }

        if (devSku2Id !== -1 && brandId !== -1) {
          var ds2Key = dt.y + '|' + dt.m + '|' + dt.d + '|' + storeId + '|' + brandId + '|' + devSku2Id;
          var ds2Agg = dailySku2Map[ds2Key];
          if (!ds2Agg) {
            ds2Agg = [dt.y, dt.m, dt.d, storeId, brandId, devSku2Id, 0, 0];
            dailySku2Map[ds2Key] = ds2Agg;
          }
          ds2Agg[6] += qty;
          ds2Agg[7] += net;
        }

        // Section 3 Runrate & 30d sparkline on full SKU basis (fallback to SKU 2 only if SKU missing)
        var rrSkuId = skuId !== -1 ? skuId : (!sku2Missing ? getOrCreateSku(rawSku2, brandId, cat2) : -1);
        if (rrSkuId !== -1) {
          var dsKey = dt.y + '|' + dt.m + '|' + dt.d + '|' + storeId + '|' + brandId + '|' + cat2 + '|' + rrSkuId;
          var dsAgg = dailySkuMap[dsKey];
          if (!dsAgg) {
            dsAgg = [dt.y, dt.m, dt.d, storeId, brandId, cat2, rrSkuId, 0];
            dailySkuMap[dsKey] = dsAgg;
          }
          dsAgg[7] += qty;

          deviceDateSkuRecords.push(dt.utcMs, storeId, brandId, cat2, rrSkuId, qty);
        }

        // Section 6 Weekly SKU movers (SKU 2 on new master, fallback to full SKU if SKU 2 missing / old master)
        if (devSku2Id !== -1 || skuId !== -1) {
          var wIsFallback = devSku2Id !== -1 ? 0 : 1;
          var wRefId = devSku2Id !== -1 ? devSku2Id : skuId;
          var wkSkuKey = weekId + '|' + dt.y + '|' + dt.m + '|' + storeId + '|' + brandId + '|' + wIsFallback + '|' + wRefId;
          var wkSkuAgg = weeklySkuMap[wkSkuKey];
          if (!wkSkuAgg) {
            wkSkuAgg = [weekId, dt.y, dt.m, storeId, brandId, wRefId, wIsFallback, 0, 0];
            weeklySkuMap[wkSkuKey] = wkSkuAgg;
          }
          wkSkuAgg[7] += net;
          wkSkuAgg[8] += qty;
        }
      } else if (cat3Code === 1) {
        dAgg[9] += qty;
        dAgg[10] += net;
      } else if (cat3Code === 2) {
        dAgg[11] += qty;
        dAgg[12] += net;

        var vasGroup = cat2 === 'INSURANCE' ? 0 : 1;
        var vasBrandId = brandId !== -1 ? brandId : getOrCreateBrand('LAINNYA');
        var vbKey = dt.y + '|' + dt.m + '|' + storeId + '|' + vasGroup + '|' + vasBrandId;
        var vbAgg = monthVasBrandMap[vbKey];
        if (!vbAgg) {
          vbAgg = [dt.y, dt.m, storeId, vasGroup, vasBrandId, 0, 0];
          monthVasBrandMap[vbKey] = vbAgg;
        }
        vbAgg[5] += qty;
        vbAgg[6] += net;
      }

      if (cat3Code <= 2) {
        var mcKey = dt.y + '|' + dt.m + '|' + storeId + '|' + cat3Code + '|' + cat2;
        var mcAgg = monthCatMap[mcKey];
        if (!mcAgg) {
          mcAgg = [dt.y, dt.m, storeId, cat3Code, cat2, 0, 0];
          monthCatMap[mcKey] = mcAgg;
        }
        mcAgg[5] += qty;
        mcAgg[6] += net;
      }
    }

    var stockRowCount = 0;
    var stockAvailableUnits = 0;
    var stockNonDeviceCount = 0;
    var stockMissingSkuCount = 0;
    var stockMissingSku2Units = 0;
    var stockZeroQtyCount = 0;
    var hasSku2Stock = false;
    var stockAggMap = Object.create(null);

    function handleStockRow(slots, presentOpt) {
      stockRowCount++;
      var sStoreId = getOrCreateStore(slots[0], 'hasStock');
      var sBrandId = getOrCreateBrand(slots[1]);
      var availQty = toNum(slots[2]);
      var sRawSku = slots[3];
      var sSkuMissing = isMissingSku(sRawSku);
      var sCat2 = normStr(slots[4]);
      var sCat3 = normStr(slots[5]);

      var colHasSku2 = Boolean(presentOpt && presentOpt['SKU 2']);
      if (colHasSku2) hasSku2Stock = true;
      var sRawSku2 = colHasSku2 ? slots[6] : sRawSku;
      var sSku2Missing = isMissingSku(sRawSku2);

      if (availQty === 0) stockZeroQtyCount++;
      if (sSkuMissing) stockMissingSkuCount++;
      if (sCat3 !== 'DEVICE') {
        stockNonDeviceCount++;
        return;
      }

      stockAvailableUnits += availQty;
      if (sSku2Missing) stockMissingSku2Units += availQty;

      var sSkuId = sSkuMissing ? -1 : getOrCreateSku(sRawSku, sBrandId, sCat2);
      var sSku2Id = sSku2Missing ? -1 : getOrCreateSku2(sRawSku2, sBrandId, sCat2);
      var saKey = sStoreId + '|' + sBrandId + '|' + sCat2 + '|' + sSkuId + '|' + sSku2Id;
      var saAgg = stockAggMap[saKey];
      if (!saAgg) {
        saAgg = [sStoreId, sBrandId, sCat2, sSkuId, sSku2Id, 0];
        stockAggMap[saKey] = saAgg;
      }
      saAgg[5] += availQty;
    }

    var targetRowCount = 0;
    var targets = [];
    var targetPeriodsSet = Object.create(null);

    function handleTargetRow(slots) {
      targetRowCount++;
      var tDt = parseExcelDateUTC(slots[0]);
      if (!tDt) return;
      var tStoreId = getOrCreateStore(slots[1], 'hasTarget');

      targetPeriodsSet[tDt.y + '-' + pad2(tDt.m)] = { year: tDt.y, month: tDt.m };
      targets.push({
        year: tDt.y,
        month: tDt.m,
        storeId: tStoreId,
        totalTarget: toNum(slots[2]),
        targetDevice: toNum(slots[3]),
        targetAcc: toNum(slots[4]),
        targetVas: toNum(slots[5]),
        brands: {
          APPLE: toNum(slots[6]),
          SAMSUNG: toNum(slots[7]),
          HUAWEI: toNum(slots[8]),
          OPPO: toNum(slots[9]),
          VIVO: toNum(slots[10]),
          XIAOMI: toNum(slots[11]),
          INFINIX: toNum(slots[12])
        }
      });
    }

    var paymentRowCount = 0;
    var paymentTotalAmount = 0;
    var paymentNegativeCount = 0;
    var paymentBadDateCount = 0;
    var paymentYearsSet = Object.create(null);
    var paymentMonthsByYearSet = Object.create(null);
    var paymentAggMap = Object.create(null);
    var paymentWeeklyAggMap = Object.create(null);
    var matchedPayRows = [];
    var matchedOrderSet = Object.create(null);

    function handlePaymentRow(slots, presentOpt) {
      paymentRowCount++;
      var dt = parseExcelDateUTC(slots[1]);
      if (!dt) {
        paymentBadDateCount++;
        return;
      }
      var pStoreId = getOrCreateStore(slots[0], 'hasPayment');
      var amount = toNum(slots[2]);
      if (amount < 0) paymentNegativeCount++;
      paymentTotalAmount += amount;

      var jenisId = getOrCreateJenis(slots[3]);
      var bankId = getOrCreateBank(slots[4]);

      paymentYearsSet[dt.y] = true;
      if (!paymentMonthsByYearSet[dt.y]) paymentMonthsByYearSet[dt.y] = Object.create(null);
      paymentMonthsByYearSet[dt.y][dt.m] = true;

      var pKey = dt.y + '|' + dt.m + '|' + pStoreId + '|' + jenisId + '|' + bankId;
      var pAgg = paymentAggMap[pKey];
      if (!pAgg) {
        pAgg = [dt.y, dt.m, pStoreId, jenisId, bankId, 0, 0];
        paymentAggMap[pKey] = pAgg;
      }
      pAgg[5] += amount;
      pAgg[6] += 1;

      // Weekly cube row: [year, month, weekStartYmd, storeId, jenisId, bankId, amount, txCount]
      // Week = Monday-start calendar week (Mon-Sun). All jenis are aggregated here;
      // the Micro Finance scope is applied later by the data engine.
      var weekStartYmd = getCalendarWeekInfo(dt.utcMs).key;
      var wKey = dt.y + '|' + dt.m + '|' + weekStartYmd + '|' + pStoreId + '|' + jenisId + '|' + bankId;
      var wAgg = paymentWeeklyAggMap[wKey];
      if (!wAgg) {
        wAgg = [dt.y, dt.m, weekStartYmd, pStoreId, jenisId, bankId, 0, 0];
        paymentWeeklyAggMap[wKey] = wAgg;
      }
      wAgg[6] += amount;
      wAgg[7] += 1;

      var hasPayOrd = Boolean(presentOpt && presentOpt['No Pesanan']);
      var payOrdNo = hasPayOrd ? cleanDisplay(slots[7]) : '';
      if (payOrdNo && devOrdersMap[payOrdNo]) {
        matchedOrderSet[payOrdNo] = true;
        matchedPayRows.push([payOrdNo, dt.y, dt.m, pStoreId, jenisId, bankId, amount]);
      }
    }

    if (mode === 'xml') {
      emit(30, 'Membaca kamus string bersama (Shared Strings)...');
      var sst = parseSharedStrings(xmlBundle.sstXml);
      xmlBundle.sstXml = '';

      emit(40, 'Mengolah sheet Sales...');
      scanSheetXml(
        xmlBundle.salesXml,
        sst,
        salesCols,
        salesOptCols,
        'Sales',
        handleSalesRow,
        function (cnt) {
          emit(Math.min(70, 40 + Math.round((cnt / 85000) * 30)), 'Mengolah Sales (' + cnt.toLocaleString('id-ID') + ' baris)...');
        }
      );
      xmlBundle.salesXml = '';

      emit(74, 'Mengolah sheet Stock...');
      scanSheetXml(xmlBundle.stockXml, sst, stockCols, stockOptCols, 'Stock', handleStockRow);
      xmlBundle.stockXml = '';

      emit(79, 'Mengolah sheet Target...');
      scanSheetXml(xmlBundle.targetXml, sst, targetCols, [], 'Target', handleTargetRow);
      xmlBundle.targetXml = '';

      if (hasPaymentSheet && xmlBundle.paymentXml) {
        emit(83, 'Mengolah sheet Payment...');
        scanSheetXml(
          xmlBundle.paymentXml,
          sst,
          paymentCols,
          paymentOptCols,
          'Payment',
          handlePaymentRow,
          function (cnt) {
            emit(Math.min(91, 83 + Math.round((cnt / 40000) * 8)), 'Mengolah Payment (' + cnt.toLocaleString('id-ID') + ' baris)...');
          }
        );
        xmlBundle.paymentXml = '';
      }
    } else {
      var XlsxRef = ensureXlsx(xlsxLib);
      emit(42, 'Mengolah sheet Sales...');
      scanDenseSheetFallback(readDenseRowsFallback(wbFallback.Sheets[fbSheetNames.SALES], XlsxRef), salesCols, salesOptCols, 'Sales', handleSalesRow);
      emit(72, 'Mengolah sheet Stock...');
      scanDenseSheetFallback(readDenseRowsFallback(wbFallback.Sheets[fbSheetNames.STOCK], XlsxRef), stockCols, stockOptCols, 'Stock', handleStockRow);
      emit(79, 'Mengolah sheet Target...');
      scanDenseSheetFallback(readDenseRowsFallback(wbFallback.Sheets[fbSheetNames.TARGET], XlsxRef), targetCols, [], 'Target', handleTargetRow);
      if (hasPaymentSheet && fbSheetNames.PAYMENT) {
        emit(85, 'Mengolah sheet Payment...');
        scanDenseSheetFallback(readDenseRowsFallback(wbFallback.Sheets[fbSheetNames.PAYMENT], XlsxRef), paymentCols, paymentOptCols, 'Payment', handlePaymentRow);
      }
    }

    var zeroQtySkus = [];
    for (var si = 0; si < skuList.length; si++) {
      var skuItem = skuList[si];
      if (skuItem.totalQty > 0 && skuItem.totalNet > 0) {
        skuItem.unitPrice = skuItem.totalNet / skuItem.totalQty;
      } else {
        skuItem.unitPrice = null;
        if (skuItem.hasSalesRow && skuItem.totalQty <= 0) zeroQtySkus.push(skuItem.name);
      }
    }

    emit(93, 'Menghitung runrate 3 bulan terakhir (SKU)...');
    var runrateWindow = { start: '', end: '', days: 0 };
    var runrateMap = Object.create(null);
    if (Number.isFinite(maxDateMs)) {
      var maxDt = new Date(maxDateMs);
      var endY = maxDt.getUTCFullYear();
      var endM = maxDt.getUTCMonth() + 1;
      var endD = maxDt.getUTCDate();
      var startCandidate = new Date(Date.UTC(endY, (endM - 1) - 3, endD + 1));
      var startMs = startCandidate.getTime();
      var daysInWindow = Math.round((maxDateMs - startMs) / 86400000) + 1;
      runrateWindow = {
        start: formatYmd(startCandidate.getUTCFullYear(), startCandidate.getUTCMonth() + 1, startCandidate.getUTCDate()),
        end: maxYmd,
        days: Math.max(1, daysInWindow)
      };

      for (var ri = 0; ri < deviceDateSkuRecords.length; ri += 6) {
        var rMs = deviceDateSkuRecords[ri];
        if (rMs >= startMs && rMs <= maxDateMs) {
          var rStore = deviceDateSkuRecords[ri + 1];
          var rBrand = deviceDateSkuRecords[ri + 2];
          var rCat2 = deviceDateSkuRecords[ri + 3];
          var rSku = deviceDateSkuRecords[ri + 4];
          var rQty = deviceDateSkuRecords[ri + 5];
          var rrKey = rStore + '|' + rBrand + '|' + rCat2 + '|' + rSku;
          var rrAgg = runrateMap[rrKey];
          if (!rrAgg) {
            rrAgg = [rStore, rBrand, rCat2, rSku, 0];
            runrateMap[rrKey] = rrAgg;
          }
          rrAgg[4] += rQty;
        }
      }
    }

    emit(95, 'Menggabungkan Payment ke SKU 2 DEVICE (No Pesanan)...');
    var matchedOrdersList = Object.keys(matchedOrderSet);
    var matchedDeviceRowsCount = 0;
    var orderWeightsByNo = Object.create(null);
    for (var moi = 0; moi < matchedOrdersList.length; moi++) {
      var ordKey = matchedOrdersList[moi];
      var lines = devOrdersMap[ordKey];
      matchedDeviceRowsCount += lines.length;
      var sumNet = 0, posSum = 0, negSum = 0;
      for (var li = 0; li < lines.length; li++) {
        var ln = lines[li].net;
        sumNet += ln;
        if (ln > 0) posSum += ln;
        else if (ln < 0) negSum += ln;
      }
      var skuWeightMap = Object.create(null);
      if (sumNet > 0 && posSum > 0) {
        for (var li2 = 0; li2 < lines.length; li2++) {
          if (lines[li2].net > 0) {
            var sk1 = String(lines[li2].sku2Id);
            skuWeightMap[sk1] = (skuWeightMap[sk1] || 0) + (lines[li2].net / posSum);
          }
        }
      } else if (sumNet < 0 && negSum < 0) {
        var absNeg = Math.abs(negSum);
        for (var li3 = 0; li3 < lines.length; li3++) {
          if (lines[li3].net < 0) {
            var sk2 = String(lines[li3].sku2Id);
            skuWeightMap[sk2] = (skuWeightMap[sk2] || 0) + (Math.abs(lines[li3].net) / absNeg);
          }
        }
      } else {
        var eqW = 1 / lines.length;
        for (var li4 = 0; li4 < lines.length; li4++) {
          var sk3 = String(lines[li4].sku2Id);
          skuWeightMap[sk3] = (skuWeightMap[sk3] || 0) + eqW;
        }
      }
      var wKeys = Object.keys(skuWeightMap);
      orderWeightsByNo[ordKey] = wKeys.map(function (k) {
        return { sku2Id: Number(k), w: skuWeightMap[k] };
      });
    }

    var paymentOrderSku2Map = Object.create(null);
    for (var mri = 0; mri < matchedPayRows.length; mri++) {
      var pr = matchedPayRows[mri];
      var wList = orderWeightsByNo[pr[0]];
      if (!wList) continue;
      for (var wi = 0; wi < wList.length; wi++) {
        var wItem = wList[wi];
        var poKey = pr[1] + '|' + pr[2] + '|' + pr[3] + '|' + pr[4] + '|' + pr[5] + '|' + wItem.sku2Id;
        var poAgg = paymentOrderSku2Map[poKey];
        if (!poAgg) {
          poAgg = [pr[1], pr[2], pr[3], pr[4], pr[5], wItem.sku2Id, 0];
          paymentOrderSku2Map[poKey] = poAgg;
        }
        poAgg[6] += pr[6] * wItem.w;
      }
    }

    var paymentOrderJoinStats = {
      totalDeviceRows: totalDeviceRowsForJoin,
      matchedDeviceRows: matchedDeviceRowsCount,
      matchedOrders: matchedOrdersList.length,
      unmatchedDeviceRows: Math.max(0, totalDeviceRowsForJoin - matchedDeviceRowsCount)
    };

    var years = Object.keys(yearsSet).map(Number).sort(function (a, b) { return a - b; });
    var monthsByYear = {};
    for (var yi = 0; yi < years.length; yi++) {
      var yr = years[yi];
      monthsByYear[yr] = Object.keys(monthsByYearSet[yr]).map(Number).sort(function (a, b) { return a - b; });
    }
    var paymentYears = Object.keys(paymentYearsSet).map(Number).sort(function (a, b) { return a - b; });
    var paymentMonthsByYear = {};
    for (var pyi = 0; pyi < paymentYears.length; pyi++) {
      var pyr = paymentYears[pyi];
      paymentMonthsByYear[pyr] = Object.keys(paymentMonthsByYearSet[pyr]).map(Number).sort(function (a, b) { return a - b; });
    }

    var targetPeriods = Object.keys(targetPeriodsSet)
      .sort()
      .map(function (k) { return targetPeriodsSet[k]; });

    var storesWithoutTarget = storeList
      .filter(function (s) { return s.hasSales && !s.hasTarget; })
      .map(function (s) { return s.name; });

    var unpricedUnitsTotal = 0;
    var stockAggArr = Object.values(stockAggMap);
    for (var ui = 0; ui < stockAggArr.length; ui++) {
      var stRow = stockAggArr[ui];
      var sid = stRow[3];
      if (sid === -1 || skuList[sid].unitPrice == null) {
        unpricedUnitsTotal += stRow[5];
      }
    }

    var deviceCat2List = Object.keys(deviceCat2Set).sort();

    var warnings = [];
    if (!hasSku2Sales || !hasSku2Stock) {
      warnings.push('Format master lama terdeteksi (kolom SKU 2 tidak ditemukan pada ' +
        (!hasSku2Sales && !hasSku2Stock ? 'Sales & Stock' : (!hasSku2Sales ? 'Sales' : 'Stock')) +
        '): tampilan SKU 2 otomatis menggunakan kolom SKU.');
    }
    if (!hasPaymentSheet) {
      warnings.push('Sheet Payment tidak ditemukan pada workbook ini (Section 5 Payment menampilkan status kosong).');
    }
    if (giftRowCount > 0) {
      warnings.push(
        'Ditemukan ' + giftRowCount.toLocaleString('id-ID') + ' baris GIFT (dikecualikan dari Attach Rate' +
        (giftNonZeroNetCount > 0 ? '; ' + giftNonZeroNetCount + ' baris memiliki Net != 0' : '') + ').'
      );
    }
    if (naNonGiftCount > 0) {
      warnings.push(
        'Ditemukan ' + naNonGiftCount.toLocaleString('id-ID') + ' baris Sales non-GIFT dengan CATEGORY 3 = #N/A (' +
        naNonGiftNonZeroCount.toLocaleString('id-ID') + ' baris Net != 0 dihitung di Total Net, dikeluarkan dari split DEVICE/ACC/VAS).'
      );
    }
    if (missingSkuSalesCount > 0) {
      warnings.push(
        'Missing SKU di Sales: ' + missingSkuSalesCount.toLocaleString('id-ID') + ' total baris (' +
        missingSkuDeviceCount.toLocaleString('id-ID') + ' baris DEVICE tanpa SKU; ' +
        missingSku2DeviceCount.toLocaleString('id-ID') + ' baris DEVICE tanpa SKU 2).'
      );
    }
    if (negativeNetCount > 0) {
      warnings.push(
        'Ditemukan ' + negativeNetCount.toLocaleString('id-ID') + ' baris Net negatif di Sales (retur/refund) yang ikut di-netting.'
      );
    }
    if (storesWithoutTarget.length > 0) {
      warnings.push('Toko tanpa baris Target: ' + storesWithoutTarget.join(', ') + '.');
    }
    if (stockNonDeviceCount > 0 || stockMissingSkuCount > 0 || stockZeroQtyCount > 0 || unpricedUnitsTotal > 0 || stockMissingSku2Units > 0) {
      warnings.push(
        'Catatan Stock: ' + stockNonDeviceCount + ' baris bukan DEVICE, ' +
        stockMissingSkuCount + ' baris missing SKU, ' +
        stockMissingSku2Units + ' unit tanpa SKU 2, ' +
        stockZeroQtyCount + ' baris Qty=0, dan ' +
        unpricedUnitsTotal + ' unit belum memiliki harga jual historis.'
      );
    }
    if (paymentNegativeCount > 0) {
      warnings.push('Sheet Payment: ' + paymentNegativeCount.toLocaleString('id-ID') + ' baris bernilai Amount negatif ikut di-netting.');
    }
    if (paymentBadDateCount > 0) {
      warnings.push('Sheet Payment: ' + paymentBadDateCount + ' baris dengan tanggal tidak valid dilewati.');
    }
    if (hasPaymentSheet && paymentOrderJoinStats.unmatchedDeviceRows > 0) {
      warnings.push(
        'Join Payment x SKU 2 DEVICE (No Pesanan): ' +
        paymentOrderJoinStats.matchedDeviceRows.toLocaleString('id-ID') + ' dari ' +
        paymentOrderJoinStats.totalDeviceRows.toLocaleString('id-ID') +
        ' baris DEVICE cocok dengan sheet Payment (' +
        paymentOrderJoinStats.unmatchedDeviceRows.toLocaleString('id-ID') + ' baris tidak memiliki No Pesanan di Payment dan dikecualikan).'
      );
    }
    if (zeroQtySkus.length > 0) {
      warnings.push('Terdapat ' + zeroQtySkus.length + ' SKU DEVICE dengan akumulasi Qty Sales <= 0 (' + zeroQtySkus.join(', ') + '), dikecualikan dari unit price.');
    }
    if (badSalesDateCount > 0) {
      warnings.push('Terdapat ' + badSalesDateCount + ' baris Sales dengan tanggal tidak valid yang dilewati.');
    }

    emit(98, 'Menyimpan ringkasan teragregasi...');

    return {
      version: 5,
      meta: {
        fileName: fileName || 'Raw_Dashboard_v2.xlsx',
        uploadedAt: new Date().toISOString(),
        hasSku2: hasSku2Sales && hasSku2Stock,
        hasSku2Sales: hasSku2Sales,
        hasSku2Stock: hasSku2Stock,
        hasPaymentSheet: hasPaymentSheet,
        rowCounts: {
          sales: salesRowCount,
          stock: stockRowCount,
          target: targetRowCount,
          payment: paymentRowCount
        },
        paymentTotalAmount: paymentTotalAmount,
        paymentOrderJoinStats: paymentOrderJoinStats,
        stockAvailableUnits: stockAvailableUnits,
        stockMissingSku2Units: stockMissingSku2Units,
        unpricedUnitsTotal: unpricedUnitsTotal,
        distinctSkuCount: skuList.length,
        distinctSku2Count: sku2List.length,
        storeCountSales: storeList.filter(function (s) { return s.hasSales; }).length,
        storeCountTarget: storeList.filter(function (s) { return s.hasTarget; }).length,
        targetMonthCount: targetPeriods.length,
        dateRange: { min: minYmd, max: maxYmd },
        runrateWindow: runrateWindow,
        years: years,
        monthsByYear: monthsByYear,
        paymentYears: paymentYears,
        paymentMonthsByYear: paymentMonthsByYear,
        targetPeriods: targetPeriods,
        deviceCat2List: deviceCat2List,
        storesWithoutTarget: storesWithoutTarget,
        warnings: warnings
      },
      storeList: storeList,
      brandList: brandList,
      skuList: skuList,
      sku2List: sku2List,
      salesmanList: salesmanList,
      jenisList: jenisList,
      bankList: bankList,
      salesDaily: Object.values(dailyMap),
      salesMonthBrand: Object.values(monthBrandMap),
      salesMonthBrandCat2: Object.values(monthBrandCat2Map),
      salesMonthCat: Object.values(monthCatMap),
      salesMonthVasBrand: Object.values(monthVasBrandMap),
      salesMonthDowDev: Object.values(monthDowDevMap),
      salesMonthSku: Object.values(monthSkuMap),
      salesDailySku: Object.values(dailySkuMap),
      salesDailySku2: Object.values(dailySku2Map),
      salesSalesmanSku2: Object.values(salesmanSku2Map),
      runrate3mSku: Object.values(runrateMap),
      weekList: weekList,
      weeklyStore: Object.values(weeklyStoreMap),
      weeklyBrand: Object.values(weeklyBrandMap),
      weeklySku: Object.values(weeklySkuMap),
      weeklySalesman: Object.values(weeklySalesmanMap),
      stockAgg: stockAggArr,
      targets: targets,
      paymentAgg: Object.values(paymentAggMap),
      paymentWeeklyAgg: Object.values(paymentWeeklyAggMap),
      paymentOrderSku2: Object.values(paymentOrderSku2Map)
    };
  }

  if (isWorker) {
    self.onmessage = async function (event) {
      try {
        var payload = event.data || {};
        var dataset = await parseArrayBuffer(
          payload.arrayBuffer,
          payload.fileName,
          function (pct, message) {
            self.postMessage({ type: 'progress', pct: pct, message: message });
          }
        );
        self.postMessage({ type: 'done', dataset: dataset });
      } catch (err) {
        self.postMessage({ type: 'error', message: err && err.message ? err.message : String(err) });
      }
    };
  } else {
    var SPVDash = (root.SPVDash = root.SPVDash || {});
    SPVDash.ParserCore = {
      parseArrayBuffer: parseArrayBuffer
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
