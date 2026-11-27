/* ==========================================================================
   SPV Sales & Stock Dashboard - IndexedDB Persistence Layer
   Stores pre-aggregated dataset cubes so reloads are instant and stay under quota.
   ========================================================================== */
(function (root) {
  'use strict';

  var SPVDash = (root.SPVDash = root.SPVDash || {});
  var DB_NAME = 'spv_sales_stock_dashboard_db';
  var DB_VERSION = 1;
  var STORE_NAME = 'datasets';
  var RECORD_KEY = 'current_dataset';

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('Browser tidak mendukung IndexedDB untuk menyimpan data.'));
        return;
      }
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function (event) {
        var db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = function (event) {
        resolve(event.target.result);
      };
      req.onerror = function () {
        reject(req.error || new Error('Gagal membuka IndexedDB.'));
      };
    });
  }

  async function saveDataset(dataset) {
    var db = await openDb();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readwrite');
      var store = tx.objectStore(STORE_NAME);
      var req = store.put(dataset, RECORD_KEY);
      req.onerror = function () {
        reject(req.error || new Error('Gagal menulis dataset ke IndexedDB.'));
      };
      tx.oncomplete = function () {
        db.close();
        resolve(true);
      };
      tx.onerror = function () {
        db.close();
        reject(tx.error || new Error('Transaksi IndexedDB gagal.'));
      };
    });
  }

  async function loadDataset() {
    var db = await openDb();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readonly');
      var store = tx.objectStore(STORE_NAME);
      var req = store.get(RECORD_KEY);
      req.onsuccess = function () {
        resolve(req.result || null);
      };
      req.onerror = function () {
        reject(req.error || new Error('Gagal membaca dataset dari IndexedDB.'));
      };
      tx.oncomplete = function () {
        db.close();
      };
    });
  }

  async function clearDataset() {
    var db = await openDb();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readwrite');
      var store = tx.objectStore(STORE_NAME);
      var req = store.delete(RECORD_KEY);
      req.onerror = function () {
        reject(req.error || new Error('Gagal menghapus dataset dari IndexedDB.'));
      };
      tx.oncomplete = function () {
        db.close();
        resolve(true);
      };
    });
  }

  SPVDash.Storage = {
    saveDataset: saveDataset,
    loadDataset: loadDataset,
    clearDataset: clearDataset
  };
})(typeof window !== 'undefined' ? window : globalThis);
