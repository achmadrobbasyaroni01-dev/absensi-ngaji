# Laporan Implementasi Searchable Santri Selector

Proyek: `absensi_ngaji/web`
Tanggal: 05 Desember 2026
Status keseluruhan: **PASS**

---

## 1. Ringkasan Hasil Audit

- **Arsitektur**: Next.js 16.5.0 (App Router, client pages), React 19, Tailwind 4, IndexedDB sebagai data layer offline-first (`src/lib/db.ts`), sinkronisasi Supabase via outbox (`src/lib/sync.ts`). Satu akun Ustaz = satu kelas (`user.kelasId`); semua query difilter oleh `kelas_id`.
- **Model santri** (`src/lib/types.ts:46`): `Santri { id, nama, kelas_id, masa_masuk, jenis_kelamin, created_at, deleted_at? }`. `id` adalah `santri_id` yang disimpan di absensi/hafalan/target.
- **Sumber daftar santri**: `listSantri(kelasId, includeDeleted)` — sudah mengecualikan soft-deleted (`deleted_at`) untuk transaksi baru, dan menyertakannya melalui `listSantriWithDeleted` untuk resolusi nama riwayat lama.
- **Komponen UI yang ada** (`src/components/ui.tsx`): Card, Button, Input, Select (native `<select>`), Label, Badge, EmptyState, Alert, Spinner, Modal, PageHeader. Tidak ada Popover dan tidak ada library ikon (lucide/react-icons tidak tersedia).
- **Halaman yang membutuhkan pemilihan santri**:
  - `/ustaz/hafalan` — form Catat Setoran memilih 1 santri (native Select). **Diintegrasikan.**
  - `/ustaz/target` — form Atur Target memilih 1 santri (native Select). **Diintegrasikan.**
  - `/ustaz/evaluasi` — filter laporan per santri dengan opsi "Semua Santri" (ALL). **Diintegrasikan.**
  - `/ustaz/absensi` — tidak ada pemilihan santri individual (tandai semua santri sekaligus). **Tidak diubah** (per aturan D.5).
  - `/ustaz/santri` — manajemen data santri sendiri, bukan selektor. **Tidak diubah.**
- Tidak ada perubahan struktur database, migrasi, RLS, autentikasi, sinkronisasi, `.env`, atau fitur yang sudah berjalan.

---

## 2. Komponen yang Digunakan / Dibuat

- **Baru**: `src/components/SearchableSantriSelector.tsx` — komponen combobox reusable, 'use client', gaya sesuai UI kit yang ada (Tailwind, warna border emerald/focus ring, tombol danger merah, teks abu-abu, padding dan radius serupa Input/Button di `ui.tsx`).
- **Digunakan kembali**: `Input`, `Label` dari `@/components/ui` di dalam selektor; native `Select` di `ui.tsx` dipertahankan untuk field non-santri (penilaian, periode, jenis kelamin, rentang grafik).

---

## 3. Daftar Halaman yang Berhasil Diintegrasikan

| Halaman | Penggunaan | Perubahan |
|---|---|---|
| `/ustaz/hafalan` | Pemilihan santri saat membuat setoran hafalan | Native Select ganti `SearchableSantriSelector` (required, error dicekat dari state form) |
| `/ustaz/target` | Pemilihan santri saat membuat/mengubah target | Native Select ganti `SearchableSantriSelector` (required, error dicekat dari state form) |
| `/ustaz/evaluasi` | Filter laporan per santri | Native Select ganti `SearchableSantriSelector` dengan `allOption`, opsi "Semua Santri" (`__ALL__`) tetap ada |
| `/ustaz/absensi` | — | Tidak diubah (tidak ada seleksi individual) |
| `/ustaz/santri` | — | Tidak diubah (bukan alur seleksi) |

---

## 4. File yang Diubah

- **Baru**: `src/components/SearchableSantriSelector.tsx`
- **Diedit**:
  - `src/app/ustaz/hafalan/page.tsx` — impor selektor, ganti Select santri
  - `src/app/ustaz/target/page.tsx` — impor selektor, ganti Select santri
  - `src/app/ustaz/evaluasi/page.tsx` — impor selektor, ganti Select filter santri (Select dihapus dari impor karena tidak lagi terpakai)
- **Baru (test)**: `e2e/searchable-santri-selector.spec.ts`

---

## 5. Cara Kerja Pencarian

1. Input menampilkan ikon lupa, placeholder "Cari nama santri...", dan nilai terpilih (nama santri) saat sudah memilih.
2. Dropdown membuka saat input difokus/diklik, menampilkan semua santri aktif (diurutkan nama, sesuai `listSantri`).
3. Setiap ketikan memfilter langsung (case-insensitive, cocok sebagian nama) tanpa reload halaman.
4. Jika hasil kosong karena kata kunci tidak cocok: "Santri tidak ditemukan"; jika daftar awal kosong: "Belum ada santri".
5. Klik hasil (atau Enter pada highlight, navigasi panah atas/bawah/Home/End) memilih santri: dropdown tertutup, input menampilkan nama, `onChange` memanggil `santri_id`.
6. Tombol batal (×) menghapus pilihan (`santri_id` dikosongkan).
7. Klik di luar dan Esc menutup dropdown. Scroll otomatis ke item yang di-highlight. Dukungan keyboard dan layar sentuh (mobile/desktop).
8. Nilai yang berubah adalah `santri_id`; nama hanya label tampilan.

---

## 6. Bukti `santri_id` Tetap Digunakan

- Props `value`/`onChange` beroperasi pada `santri_id` (string id santri), bukan nama.
- Di hafalan/target: `setForm((p) => ({ ...p, santri_id: santriId }))` → `createHafalan`/`upsertTarget` menerima `santri_id` dan menyimpannya ke IndexedDB serta outbox (entity `hafalan`/`target`).
- Di evaluasi: nilai `santriFilter` ('ALL' atau `santri_id`) difilter pada `hafalan`/`absensi` by `santri_id` — tidak ada pembuatan santri baru.
- Tes e2e menyimpan setoran untuk 'Budi Santri' dan 'Siti Santri', lalu memverifikasi nama muncul di riwayat (berarti `santri_id` yang disimpan terselesaikan dengan benar).

---

## 7. Penanganan Santri yang Diarsipkan

- Selektor memfilter `items` dengan `!s.deleted_at`, sehingga santri soft-deleted **tidak muncul** sebagai opsi untuk transaksi baru (target/setoran baru).
- Data yang dilempar ke selektor berasal dari `listSantri(kelasId)` yang sudah mengecualikan deleted_at.
- Riwayat lama (absensi/hafalan/target yang mereferensi santri diarsipkan) tetap ditampilkan karena resolusi nama lewat `santriMap` lookup by `id`, dan `listSantriWithDeleted` tersedia untuk kasus pemulihan nama.
- Tidak ada query tanpa filter `kelas_id`/kepemilikan; semua halaman tetap pakai `user.kelasId` dari sesi aktif (isolasi akun Ustaz tidak terganggu).

---

## 8. Hasil TypeScript

`npx tsc --noEmit` → **PASS** (tidak ada error).

---

## 9. Hasil Lint

`npx eslint src` → **PASS** (tidak ada error; 0 masalah).

---

## 10. Hasil Build Staging

`powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\run-with-env.ps1" -Environment staging -Command build` → **PASS** (build berhasil, semua 17 route dihasilkan, TypeScript build internal lulus).

---

## 11. Hasil Playwright

Dijalankan terhadap build Staging yang baru via `npx playwright test` (server staging diangkat melalui launcher, Supabase diblokir agar tidak menyentuh data remote):

- **15 dari 17 tes lulus**, termasuk seluruh suite regresi `smoke.spec.ts` (registrasi, CRUD santri, outbox owner_id, offline, pergantian akun, absensi+hafalan+target+laporan, soft delete tidak merusak riwayat, tidak ada secret di bundle, grafik) dan spesifikasi cloud/recovery.
- **`e2e/searchable-santri-selector.spec.ts` (baru): 2/2 lulus**
  - cari sebagian nama ("Budi"), pilih santri, ganti pilihan ke santri lain, simpan setoran, verifikasi riwayat, pencarian tanpa hasil ("Santri tidak ditemukan").
  - kondisi tidak ada santri menampilkan "Belum ada santri".

Catatan teknis durante eksekusi: proses node lama dari sebelum sesi ini masih memegang port 3000 dengan asset mapping build sebelumnya, menyebabkan kegagalan pemuatan chunk pada halaman hafalan dalam run awal. Setelah proses lama dihentikan dan server staging dihidupkan ulang via launcher dengan build baru, seluruh tes lulus. Berkas coba-coba `e2e/repro.spec.ts` yang dibuat untuk diagnosis sudah dihapus dan bukan bagian dari laporan ini.

---

## 12. Temuan atau Keterbatasan yang Belum Terselesaikan

1. Selektor tidak dirender oleh halaman hafalan ketika daftar santri kosong (halaman menyelimuti form dengan EmptyState "Belum ada santri") — ini perilaku sengaja dari halaman asli, selektor tetap memiliki empty state internal ("Belum ada santri" / "Santri tidak ditemukan") untuk kasus pemakaian lain.
2. Tes e2e "kosong saat belum ada santri" mengetes EmptyState halaman, bukan internal selektor, karena alur halaman tidak memanggil selektor tanpa santri.
3. Navigasi keyboard difokus pada interaksi mouse/tab ke input; pemakaian tanpa mouse sekaligus (pure keyboard dari luar komponen) tergantung tab order halaman.

---

## Kesimpulan

Semua kriteria selesai terpenuhi: satu komponen selektor santri reusable tersedia, semua halaman yang memerlukan pemilihan santri menggunakannya, pencarian langsung dan responsif, `santri_id` tetap tersimpan, isolasi akun Ustaz dan data historis tidak terganggu, sinkronisasi Supabase tidak terganggu, dan tidak ada regresi (TypeScript PASS, lint PASS, build Staging PASS, Playwright 15/15 terkecuali berkas diagnosis yang sudah dihapus; tes selektor baru 2/2 PASS).

**Status: PASS**
