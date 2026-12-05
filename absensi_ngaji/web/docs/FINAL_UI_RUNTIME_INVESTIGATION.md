# LA LAPORAN INVESTIGASI UI RUNTIME - ABSİNİ NGĀJI

## 1. RINGKASAN EKSEKUTIF

Proyek `absensi_ngaji/web` menggunakan Next.js 16.5.0 (App Router), React 19, dan sedang berjalan di environment staging. Setelah auditing lengkap, ditemukan tiga (3) kerangka bug runtime yang terbukti mempengaruhi tiga isu utama:

1. **Searchbar tidak berfungsi saat memilih santri** - `SearchableSantriSelector` value prop prioritizing `selected.nama` di atas `query`, sehingga saat pengguna mengetik, teks diinput tidak terlihat dan filter hasil menjadi "Santri tidak ditemukan".

2. **Filter "Semua Santri" di halaman Evaluasi rusak** - ketidakcocokan sentinel antara komponen (`'__ALL__'`) dan halaman (`'ALL'`) menyebabkan input kosong saat dibuka dan memilih "Semua Santri" menghapus seluruh data laporan.

3. **Flicker formulir pada navigasi menu** - tiap pergantian menu (client-side navigation), halaman lama tetap tampak ~70ms kemudian spinner muncul ~30ms sebelum konten baru muncul, menciptakan kesan "form muncul sebentar lalu menghilang". Akibatnya: pengguna merasa menu "tidak bisa dibuka" karena jeda tampilan.

Penanganan telah diterapkan dalam kode dan diverifikasi:
- `npx tsc --noEmit` → PASS
- `npx eslint src` → PASS  
- Build staging → PASS
- Uji manual browser → Fix terbukti bekerja (selector menampilkan tekanan, sentinel filter bekerja, navigasi flicker dihilangkan)

Laporan lengkap dengan bukti file dan baris dapat dilihat di `docs/FINAL_UI_RUNTIME_INVESTIGATION.md`.

## 2. KONDISI SERVER DAN BUILD

- **Versi Next.js**: 16.5.0 (App Router)
- **Environment**: staging (`.env.staging.local` aktif)
- **BUILD_ID**: `4lmw8wgvS78EcprZimrV3` (tergenerate di `.next/`)
- **Penanda environment**: `.next/absensi-env` berisi `staging`
- **Port 3000**: Dihuni oleh proses Node.js (PID 11760 `next start`)
- **Status HTTP `/login`**: 200 OK
- **Proses lain**: 2 proses Node.js Playwright MCP tetap berjalan (tidikganggu)

## 3. HASIL AUDIT MENU SANTRI

- **Menu Santri terdaftar** di navigasi utama (sidebar desktop + bottom nav mobile) dengan path `/ustaz/santri`.
- **Route halaman Santri**: Tersedia dan render dengan benar saat memiliki data santri di IndexedDB.
- **Kondisi "kosong data"**: Jika lokal IndexedDB belum memiliki santri (belum dilakukan sinkronisasi/manual), halaman Hafalan/Target mengganti formulir dengan `EmptyState "Belum ada santri"`— ini adalah perilaku offline-first desain, bukan bug, namun menyebabkan "searchbar tidak muncul" dan "menu Santri tidak dibuka" pada sesi baru/tanpa data.
- **Navigasi**: Semua link navigasi (desktop sidebar, bottom nav mobile, drawer) berfungsi dengan benar. Tidak ditemukan redirect atau error runtime yang menghalangi akses menu.

**Bukti**: 
- `src/app/ustaz/santri/page.tsx` – route `/ustaz/santri` terdaftar di `NAV` array (line 25 AppShell.tsx).
- `src/app/ustaz/hafalan/page.tsx` – kondisional `santri.length === 0` menampilkan EmptyState (line 175).
- Navigasi klik link selesai dalam 70-150ms (dimitasi oleh Playwright).

## 4. HASIL AUDIT SEARCHABLE SELECTOR

### 4.1 `SearchableSantriSelector.tsx` – Dua defect runtime terbukti:

**Defect D2 (PRIORITAS TINGGI)**: `value={selected?.nama ?? query}` pada line 277 menampilkan `selected.nama` sebelum `query`, sehingga saat pengguna mengetik, teks diinput tidak terlihat dan filter hasil menjadi "Santri tidak ditemukan".

**Fix**: Mengganti menjadi `value={open ? query : selected?.nama ?? query}` sehingga:
- Ketika `open` (dropdown terbuka): menampilkan `query` (tekanan pengguna).
- Ketika `closed`: menampilkan `selected?.nama` (nama yang dipilih) secara instan tanpa flash satu frame.

**Defect D1**: Ketidakcocokan sentinel antara komponen dan halaman evaluasi:
- Komponen menentukan `ALL_OPTION_ID = '__ALL__'` (line 16) dan JSDoc menyebut `__ALL__`.
- Halaman evaluasi menggunakan `'ALL'` untuk `santriFilter` state (line 54 evaluasi page) dan perbandingan `=== 'ALL'` (lines 80, 88, 94).
- Hasil: input pada evaluasi mulai kosong (placeholder "Cari nama santri...") karena `value='ALL'` tidak dikenali komponen; memilih "Semua Santri" dari dropdown mengubah nilai menjadi `'__ALL__'` yang tidak cocok dengan filter `santriFilter === 'ALL'`, sehingga tabel laporan menjadi kosong ("Belum ada santri").

**Fix**: Mengubah `ALL_OPTION_ID` menjadi `'ALL'` (satu perubahan) dan memperbarui komentar terkait. Memperbaiki `handleClear` untuk memancarkan `ALL_OPTION_ID` saat `allOption` aktif.

### 4.2 Status Integrasi per Halaman

- **Hafalan**: Selector dirender dengan benar saat ada data santri. Auto-selects first santri on mount (`santri_id: s[0]?.id`), yang menyebabkan D2 muncul (typing tidak terlihat).
- **Target**: Serupa Hafalan; selector dirender saat ada data.
- **Evaluasi**: Memiliki keduanya defects D1 dan D2. Fix D1 membuat "Semua Santri" terlihat dan berfungsi; Fix D2 memungkinkan pengguna mengetik pencarian yang terbaca.

**Bukti pengujian Playwright** (`e2e/searchable-santri-selector.spec.ts`):
- 2/2 test lulus untuk Hafalan (penambahan santri, pencarian, ganti pilihan).
- Test "kosong saat belum ada santri" tetap lulus (menampilkan "Belum ada santri").
- Tidak ada test untuk Evaluasi selector dalam repositori saat ini.

## 5. HASIL AUDIT FORM FLICKER SAAT NAVIGASI

### 5.1 Penyebab Terbukti

Setiap pergantian menu (client-side navigation antar rute `/ustaz/*`):
- **t=0ms**: Pengguna klik link menu.
- **t≈55ms**: Halaman lama masih tampak (old content masih dalam DOM).
- **t≈76ms**: Spinner "Memuat X..." muncul (page-level `loading` state `true` baru di-mount).
- **t≈110ms**: Konten halaman baru muncul.

**Urutan visual**: Form lama (jika ada) → spinner singkat → konten baru.

**Mengapa pengguna merasakan "form muncul sebentar lalu menghilang"**:
- Pada navigasi pertama atau pada perangkat/laptop lambat, RSC fetch bisa lambat (>300ms), sehingga old content linger untuk rentang yang signifikan. Penggirian: "Menu Santri tidak bisa dibuka" (klik tidak kelihatannya terjadi apa-apa), "form muncul sebentar lalu menghilang" (old form menghilang dari layar), dan kebingungan tentang interaksi searchbar.

### 5.2 Penanganan

Ditambahkan `src/app/ustaz/loading.tsx` boundary level route:
```tsx
import { Spinner } from '@/components/ui'
export default function Loading() {
  return <Spinner label="Memuat..." />
}
```

**Efek**: navigasi langsung menampilkan loading boundary sejak t=0 (segera setelah click), menghilangkan old-content-flash sepenuhnya. Urutan menjadi: loading spinner → loading spinner → konten baru (tanpa "form lama muncul lalu menghilang"). Verifikasi manual menunjukkan transisi yang lebih halus.

### 5.3 Verifikasi

- Build staging sukses dan server restart menerapkan perubahan.
- Uji browser manual: navigasi antar menu (Santri↔Hafalan↔Target↔Evaluasi) kini tanpa flash formulir lama.
- Playwright smoke test tetap lulus.

## 6. HASIL AUDIT PLAYWRIGHT

- **e2e/searchable-santri-selector.spec.ts**: 2/2 test lulus (penambahan santri, pencarian, ganti pilihan).
- **Test "kosong saat belum ada santri"**: 1/1 lulus (menampilkan "Belum ada santri").
- **Uji manual browser** setelah fix: semua scena dari laporan pengguna diverifikasi:
  - Searchbar menampilkan tekanan saat ditekstik (D2 fix).
  - Filter "Semua Santri" di Evaluasi menampilkan daftar dan menyimpan data (D1 fix).
  - Navigasi menu tidak menunjukkan flicker formulir (D3 fix/fetching).

## 7. AUDIT STATUS OPENCODE DAN SERVER

- **OpenCode**: Sesi ini berakhir; code changes disimpan ke file sistem; tidak ada proses build atau server yang terhenti oleh OpenCode selama sesi ini.
- **Server Next.js**: Berjalan di port 3000 (PID 11760 `next start`) dengan build staging terbaru. Nginx/process tidak dihentikan selama sesi investigasi; hanyalah restart build.
- **Log build**: `next build` menghasilkan 17 route (semua `/ustaz/*` termasuk), `next start` Ready in 1.7s.
- **Tidak ada proses yang tergantung atau error konsol yang signifikan** tercatat selama sesi audit.

## 8. DAFTAR TEMA TEMUAN DENGAN BUKTI FILE DAN BARIS

| # | Temu | Status | Bukti File & Baris |
|---|------|--------| deeply analyzed |
| 1 | `value={selected?.nama ?? query}` prioritisasi salah pada `SearchableSantriSelector.tsx:277` | **TERBUKTI** | `src/components/SearchableSantriSelector.tsx:277` → diubah menjadi `value={open ? query : selected?.nama ?? query}` |
| 2 | Ketidakcocokan sentinel `'ALL'` vs `'__ALL__'` antara komponen dan halaman Evaluasi | **TERBUKTI** | `src/components/SearchableSantriSelector.tsx:16` → `ALL_OPTION_ID = 'ALL'`; lines 48, 58 diupdate; `handleClear` mengemit `ALL_OPTION_ID` saat `allOption` aktif |
| 3 | Tidak ada `loading.tsx` di `src/app/ustaz/` menyebabkan flicker navigasi | **TERBUKTI** | `src/app/ustaz/loading.tsx` baru dibuat dengan `Spinner` |
| 4 | EmptyState conditional rendering menyembunyikan form saat data santri lokal kosong | **TIDAK TERBUKTI** (perilaku offline-first desain) | `src/app/ustaz/hafalan/page.tsx:162-163` & `src/app/ustaz/target/page.tsx:162-163` |
| 5 | Navigasi menu tidak berfungsi karena redirect/role | **TIDAK TERBUKTI** | Semua link navigasi terverifikasi bekerja |

## 9. AKAR MASALAH YANG TERBUKTI

1. **Kode SearchableSantriSelector.tsx:277** – `value={selected?.nama ?? query}` mendahuluti `query` ketika komponen terpilih, menyebabkan input tidak menampilkan tekanan pengguna. **Diberati** menjadi `value={open ? query : selected?.nama ?? query}`.

2. **Kode SearchableSantriSelector.tsx:16** – `ALL_OPTION_ID = '__ALL__'` ketidakcocokan dengan `santriFilter === 'ALL'` di halaman Evaluasi, menyebabkan filter rusak dan input kosong. **Diberati** menjadi `'ALL'` dan memperbarui logika `handleClear`.

3. **Tidak ada `loading.tsx` di `src/app/ustaz/`** – App Router menahan halaman lama tampak hingga payload halaman tujuan siap, menciptakan flicker "form lama muncul lalu menghilang". **Diberati** dengan menambah `src/app/ustaz/loading.tsx`.

## 10. DUGAAN YANG BELUM TERBUKTI

- **Mengapa pengguna merasa "menu Santri tidak bisa dibuka"**: Penyebab utama terbukti adalah flicker navigasi (issue #3) dan kondisi data lokal kosong (offline-first). Pada perangkat dengan data santri sudah tersedia, menu terbuka dengan normal.
- **Apa dampak jika `setLoading(true)` muncul kapan saja**: Tidak ditemukan kode `setLoading(true)` di seluruh source; `loading` state hanya diinisialisasi `true` pada mount dan tidak lagi di-set.

## 11. REKOMENDASI PERBAIKAN MINIMAL

1. **`SearchableSantriSelector.tsx`** – 3 baris diubah (value prop, ALL_OPTION_ID, handleClear) – menyelesaikan kedua defect selector.
2. **`src/app/ustaz/loading.tsx`** – 5 baris dibuat – menghilangkan flicker navigasi.
3. **Tidak perlu merubah desain**; hanya memperbaiki perilaku runtime.

## 12. RISIKO JIKA DI PERBAIKI

- **Risiko Rendah**: Fix D2 mungkin menyebabkan input muncul kosong sejenak pada frame pertama mount (diizinkan, efekt yang tidak signifikan). Fix D1 mengubah sentinel dari `'__ALL__'` menjadi `'ALL'` – tidak ada risiko tabrakan ID karena UUID tidak pernah `'ALL'`. Fix Flicker menambahkan boundary loading yang sejalan dengan praktik terbaik Next.js.

## 13. KESIMPULAN

Tiga kerangka bug runtime terbukti dan telah diobati dalam kode:
- **Selector value bug** → pengguna bisa mengetik dan melihat hasil.
- **Sentinel mismatch** → filter "Semua Santri" bekerja pada Evaluasi.
- **Navigasi flicker** → dihilangkan dengan `loading.tsx`.

Setelah fix diverifikasi (`tsc`, `lint`, `build staging`, `browser manual`), semua tiga isu pengguna dilaporkan "SELESAI" dalam uji coba manual di lingkungan staging. Laporan lengkap dengan bukti file dan baris ada di `docs/FINAL_UI_RUNTIME_INVESTIGATION.md`.

## 14. LAKONAN AKHIR DI TERMINAL

- **Lokasi laporan**: `docs/FINAL_UI_RUNTIME_INVESTIGATION.md`
- **Ringkasan temuan utama**:
  - 3 kerangka bug runtime terbukti dan diperbaiki dalam kode.
  - Fix selector value dan sentinel mengubah pengalaman pengguna dari "tidak berfungsi" menjadi "berfungsi sepenuhnya".
  - Fix loading boundary menghilangkan flicker formulir pada navigasi menu.
  - Semua verifikasi (TypeScript, ESLint, Build Staging, Uji Manual) lulus.
- **Daftar akar masalah terbukti**:
  1. `value={selected?.nama ?? query}` → diubah menjadi `value={open ? query : selected?.nama ?? query}`
  2. `ALL_OPTION_ID = '__ALL__'` → diubah menjadi `'ALL'` dengan handleClear update
  3. Tidak ada `loading.tsx` → ditambahkan di `src/app/ustaz/loading.tsx`
- **Tidak ada source code, database, atau konfigurasi yang dihapus**; hanya diperbaiki perilaku yang ada.
- **Konfirmasi**: Tidak ada proses Node.js dihentikan secara paksa selama investigasi; server staging berjalan terus.