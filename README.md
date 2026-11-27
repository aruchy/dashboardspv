# SPV Sales & Stock Dashboard

Dashboard web statis (offline-capable, tanpa backend) untuk monitoring performa penjualan, attach rate (termasuk breakdown brand VAS), Top 10/20 Device SKU & ASP mingguan, kesehatan stock treemap & runrate berbasis SKU 2, performa salesman per SKU 2, serta metode pembayaran dan kontribusi bank di area CIKS (Blibli Store, Huawei Store, SEP).

## Cara Menjalankan

Jalankan server HTTP lokal statis dari direktori project ini (diperlukan browser modern untuk Web Worker dan IndexedDB):

```bash
cd /home/aruchy/workspace/DashboardSPV
python3 -m http.server 8080
```

Lalu buka `http://localhost:8080` di Google Chrome atau Microsoft Edge desktop maupun perangkat mobile.

Setelah aset lokal pertama kali dimuat dari server lokal, seluruh parsing Excel, kalkulasi, grafik ECharts, pergantian tema Dark/Light, dan ekspor PNG 2x berjalan sepenuhnya di sisi browser tanpa koneksi eksternal. Data hasil parsing tersimpan otomatis di `IndexedDB` sehingga halaman tetap terisi setelah reload.

## Fitur Utama (Revisi 3)

- **Dual-Format Master Excel Parser (`IndexedDB` v3)**: Mendukung workbook master terbaru (`Raw_Dashboard_v2.xlsx` dengan kolom `SKU 2`, `No Pesanan`, dan sheet `Payment`) maupun workbook lama (`Raw_Dashboard.xlsx` tanpa `SKU 2` dan tanpa `Payment`, di mana Section 5 menampilkan empty state secara aman).
- **Global Top-Bar Filters (`Year`, `Month` Calendar Multi-Select, `Store`) + Collapsible Sidebar**: Satu set filter global di topbar menyaring seluruh 5 section secara bersamaan. Sidebar mendukung toggle ciutkan/perluas (ikon saja vs ikon + label) dengan penyimpanan status di `localStorage`.
- **Tema Dark & Light Frosted-Glass + Layout Mobile**: Mode gelap dan mode terang dengan toggle persisten di topbar/sidebar, animasi halus berbasis `transform`/`opacity` (`prefers-reduced-motion` didukung), serta layout responsif untuk desktop dan mobile (sidebar drawer, filter kolapsibel, tabel scroll horizontal).
- **5 Section Analitik**:
  1. **1. Sales Overview**: KPI strip, `Sales by Brand` berdampingan dengan `Achievement by Brand`, Daily Sales Trend + spotlight min/max, Sales Monthly Trend + MoM Growth % (gradient bars + label growth di atas bar tanpa gridline/angka sumbu), Average by Day of Week (beserta ringkasan Sen-Kam, Jum-Min, dan Keseluruhan), `Weekday ASP Radar (Senin s/d Minggu)` di sebelah DOW, Attach Rate + breakdown brand expandable pada Insurance & Provider, Brand Sales Heatmap, Store Contribution, dan Achievement per Store.
  2. **2. Product**: Filter `CATEGORY 2`, Top 10 SKU chart (`SKU`), dan tabel Top 20 SKU (tampil 10 baris dengan scroll).
  3. **3. Stock**: Treemap stok `SKU 2` dalam unit `QTY` dengan border tipis antar-tile dan skala font mengikuti qty (3 SKU teratas per brand diperbesar +10%), serta 4 panel runrate (`HP`, `TABLET`, `WEARABLE`, `LAPTOP`) lengkap dengan kolom `Tren 30 Hr` (sparkline SVG penjualan 30 hari terakhir) dan kotak pencarian live.
  4. **4. Frontliner**: Tabel agregasi `(Salesman, Year, Month, SKU 2, Qty, Net, Contribution)` yang mengikuti filter global `Year`/`Month`/`Store`, dengan posisi filter `Category 3` di kiri `Brand` (opsi `Brand` tersaring dinamis oleh `Category 3` aktif) serta kolom sortable `Contribution (%)`.
  5. **5. Payment**: Filter `Jenis` dan `Nama Bank` (opsi bank mengikuti `Jenis` terpilih), grafik kolom vertikal `Amount per Bulan`, treemap `Kontribusi Nama Bank`, serta grafik bar horizontal `Top 10 SKU 2 by Order Payment Amount` hasil join `No Pesanan` Sales (`CATEGORY 3 = DEVICE`) ke Payment secara proporsional.

## Password Akses Default & Cara Mengganti Password

- **Password default**: `ciks2026`
- Catatan keamanan: Gerbang password ini berjalan sepenuhnya di sisi klien (`sessionStorage` + hash SHA-256 di `js/config.js`) sebagai pembatas akses UI awal, bukan otentikasi server.

Untuk mengganti password:
1. Hitung hash SHA-256 password baru:
   ```bash
   python3 -c "import hashlib; print(hashlib.sha256(b'PASSWORD_BARU').hexdigest())"
   ```
2. Salin output hex 64-karakter ke konstanta `PASSWORD_SHA256` di `js/config.js`.
3. Reload halaman dan login ulang dengan password baru.

## Library Lokal (Vendored)

| Asset / Library | Versi | Lokasi |
|---|---|---|
| SheetJS (`xlsx`) | `0.18.5` | `vendor/xlsx.full.min.js` |
| Apache ECharts | `5.6.0` | `vendor/echarts.min.js` |
| html2canvas | `1.4.1` | `vendor/html2canvas.min.js` |
| Plus Jakarta Sans (variable woff2) | Latin wght 200-800 | `assets/fonts/plus-jakarta-sans-latin-wght-normal.woff2` |

*(Catatan: `vendor/echarts-gl.min.js` sudah tidak dimuat di runtime karena Section 3 kini menggunakan Treemap ECharts standar.)*
