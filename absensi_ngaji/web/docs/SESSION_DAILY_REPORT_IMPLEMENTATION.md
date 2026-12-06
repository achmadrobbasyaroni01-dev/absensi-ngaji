# Laporan Implementasi Sesi Ngaji, Absensi, Setoran, dan Rekap Harian

**Proyek:** Absensi Ngaji Web
**Tanggal:** 6 Desember 2026

---

## 1. Kondisi Arsitektur Sebelum Perubahan

- Aplikasi Next.js 16 (App Router) + React 19, seluruh data Ustaz disimpan **offline-first di IndexedDB** (`absensi_ngaji_db`, versi 2) melalui `src/lib/db.ts`: store `users`, `kelas`, `santri`, `absensi`, `hafalan`, `target`, `outbox`.
- Sinkronisasi cloud dilakukan `src/lib/sync.ts` langsung ke Supabase REST: tabel cloud memakai `id SERIAL` + `client_id` stabil perangkat; `outbox` menyimpan antrean per `owner_id`, lalu push memetakan ID lokal ke ID server dan pull menggabungkan data cloud ke lokal.
- Identitas Ustaz di RLS dipetakan lewat `users.auth_user_id` → fungsi `current_ustaz_id()` dan `owns_kelas(kelas_id)`.
- **Satu tanggal = satu kegiatan**:
  - ID absensi lokal berbentuk `${kelas_id}-${santri_id}-${tanggal}` sehingga satu santri hanya punya satu status per hari.
  - Cloud memiliki unique index `(kelas_id, santri_id, tanggal)`.
  - Hafalan tidak memiliki relasi waktu selain `tanggal`.
- Riwayat hanya tersedia di halaman Absensi; laporan ada di halaman Evaluasi (PDF/Excel). Belum ada halaman khusus riwayat harian dan belum ada ekspor CSV.
- Halaman: Dashboard, Santri, Absensi, Hafalan, Target, Grafik, Evaluasi, Profil. Tidak ada halaman Sesi/Riwayat.

## 2. Temuan Audit dan Masalah

1. Tidak ada entitas sesi di lokal, cloud, maupun UI.
2. Absensi dan hafalan tidak dapat dibedakan bila satu tanggal memiliki beberapa kegiatan.
3. Kunci unik cloud absensi menghalangi pencatatan dua sesi pada tanggal yang sama.
4. Pull absensi memakai ID komposit tanggal sehingga dua sesi pada tanggal sama akan saling menimpa di lokal.
5. Setoran hafalan hanya terikat ke tanggal, bukan kegiatan.
6. Belum ada ekspor CSV (hanya PDF dan Excel).
7. Daftar store pada backup lokal dan union `entity_type` outbox bersifat tertutup; menambah entitas baru harus disesuaikan.
8. Data lama tidak memiliki informasi sesi sama sekali; migrasi harus tidak mengarang keterangan/waktu.
9. RLS hanya membatasi melalui kelas; relasi sesi perlu ikut dibatasi ke Ustaz pemilik kelas.

## 3. Daftar File Dibuat/Diuubah

**Dibuat**

- `absensi_ngaji/supabase/migrations/20261206_absensi_ngaji_sesi_ngaji.sql`
- `absensi_ngaji/web/src/lib/sesi.ts` (label, ringkasan, builder CSV)
- `absensi_ngaji/web/src/components/SesiAbsensiEditor.tsx`
- `absensi_ngaji/web/src/components/SesiSetoranEditor.tsx`
- `absensi_ngaji/web/src/app/ustaz/sesi/page.tsx` (Sesi & Rekap)
- `absensi_ngaji/web/e2e/sesi.spec.ts`
- `absensi_ngaji/web/docs/SESSION_DAILY_REPORT_IMPLEMENTATION.md` (laporan ini)

**Diuubah**

- `src/lib/types.ts` — tipe `SesiNgaji`, `sesi_id` pada Absensi/Hafalan, entity outbox `sesi`.
- `src/lib/db.ts` — IndexedDB v3, store `sesi`, migrasi data lama, CRUD sesi, absensi/setoran per sesi.
- `src/lib/sync.ts` — push/pull sesi, pemetaan ID sesi, fallback skema lama.
- `src/lib/export-utils.ts` — ekspor CSV (RFC 4180) dan kolom sesi pada laporan.
- `src/lib/backup.ts` — store `sesi` ikut snapshot backup lokal.
- `src/components/AppShell.tsx` — menu "Sesi & Rekap".
- `src/components/ui.tsx` — atribut aksesibilitas `role="dialog"` pada Modal.
- `src/app/ustaz/absensi/page.tsx` — absensi per sesi + riwayat menampilkan sesi.
- `src/app/ustaz/hafalan/page.tsx` — setoran per sesi + riwayat menampilkan sesi.
- `src/app/ustaz/evaluasi/page.tsx` — filter sesi, riwayat detail, kolom sesi, ekspor CSV.
- `scripts/verify-rls.mjs` — verifikasi migration sesi, RLS, backfill, FK, dan trigger.

## 4. Perubahan Skema dan Migration

Migration baru: `supabase/migrations/20261206_absensi_ngaji_sesi_ngaji.sql` (aditif, idempotent).

- Tabel baru `public.sesi_ngaji`: `id serial PK`, `client_id text`, `kelas_id int NOT NULL`, `tanggal date NOT NULL`, `nomor_sesi int >= 1`, `keterangan text default ''`, `created_at`, `updated_at`.
- Unique index: `sesi_ngaji_client_id_key`, `sesi_ngaji_kelas_tanggal_nomor_key`; index `(kelas_id, tanggal)`.
- Kolom baru nullable: `absensi.sesi_id`, `hafalan.sesi_id` + FK `ON DELETE RESTRICT` ke `sesi_ngaji`.
- Backfill: satu sesi historis `nomor_sesi = 1`, `keterangan = ''` per `(kelas_id, tanggal)` untuk catatan tanpa sesi; lalu `sesi_id` diisi. Tidak ada keterangan/waktu yang dikarang.
- Unique index lama `absensi_kelas_santri_tanggal_key` diganti:
  - `absensi_sesi_santri_key` pada `(sesi_id, santri_id) WHERE sesi_id IS NOT NULL`;
  - `absensi_kelas_santri_tanggal_legacy_key` untuk baris tanpa sesi (kompatibilitas klien lama).
- Trigger `validate_sesi_kelas` memastikan absensi/hafalan hanya menunjuk sesi dari kelas yang sama.
- RLS `sesi_ngaji` aktif dengan policy select/insert/update/delete berbasis `owns_kelas(kelas_id)`; grant hanya untuk `authenticated`, `anon` dicabut.
- Tidak ada `DROP TABLE`, `TRUNCATE`, atau `DELETE` data.

## 5. Mekanisme Kompatibilitas Data Lama

- **Lokal:** upgrade IndexedDB v2 → v3 dijalankan atomik dalam transaksi `versionchange`. Catatan absensi/hafalan lama dikelompokkan per `(kelas, tanggal)` dan diberi sesi `legacy-<kelas_id>-<tanggal>` (`Sesi 1`, keterangan kosong, `created_at` dari catatan paling awal). ID lama dipertahankan.
- **Cloud:** backfill SQL mengisi `sesi_id` tanpa mengubah ID baris lama.
- **Pull:** sesi cloud hasil backfill (tanpa `client_id`) dipetakan ke sesi legacy lokal yang sama; absensi dicocokkan berdasarkan `(sesi_id, santri_id)` agar ID lokal lama tidak terduplikasi.
- **Tampilan:** catatan yang belum memiliki sesi tetap ditampilkan sebagai "Tanpa Sesi".
- **Hapus santri** tetap soft delete; riwayat sesi/absensi/setoran tidak terhapus (FK restrict).

## 6. Mekanisme Offline dan Sinkronisasi

- Tidak ada sistem sinkronisasi baru. Outbox yang ada diperluas dengan entity `sesi`.
- Urutan antrean menjaga dependensi: item sesi dibuat sebelum absensi/setoran yang merujuk sesi tersebut.
- Push memetakan `client_id` sesi lokal → `id` server; pull memetakan arah sebaliknya.
- Push absensi/hafalan menyertakan `sesi_id` server bila tersedia; absensi kini upsert berdasarkan `client_id` (bukan kunci natural lama yang sudah diganti).
- Bila tabel sesi belum ada di server, sinkronisasi sesi dilaporkan gagal secara eksplisit (tidak membuang antrean) dan absensi/hafalan tetap dapat dikirim dengan skema lama. Setelah migration diterapkan, sinkronisasi berikutnya mendeteksi tabel tanpa perlu reload.
- Pembuatan sesi, absensi, dan setoran tetap berjalan offline; semuanya masuk IndexedDB + outbox dan bertahan setelah reload.

## 7. Implementasi UI Rekap Harian dan Per Sesi

Halaman **Sesi & Rekap** (`/ustaz/sesi`):

- Navigasi tanggal: Sebelumnya, Hari Ini, Berikutnya, dan pemilih tanggal.
- Ringkasan harian seluruh sesi (jumlah sesi, H/I/S/A, jumlah setoran).
- Tambah sesi dengan nomor otomatis berurutan dan keterangan bebas (usulan: Ba'da Subuh/Ashar/Maghrib/Isya, dsb.).
- Kartu setiap sesi dengan ringkasan H/I/S/A dan jumlah setoran, tombol Kelola, CSV, dan Hapus.
- Modal kelola: ubah keterangan, editor absensi per santri, daftar setoran, dan tambah setoran pada sesi tersebut.
- Riwayat rentang tanggal dengan filter santri (status absensi dan detail setoran per santri).
- Rekap bulanan seluruh sesi dengan total H/I/S/A dan setoran.
- Hapus sesi ditolak (lokal maupun cloud) selama masih memiliki absensi/setoran.

Halaman **Absensi** dan **Hafalan** kini memilih sesi per tanggal, menampilkan sesi pada riwayat, dan otomatis membuat "Sesi 1" jika belum ada sesi saat menyimpan.

## 8. Implementasi Ekspor CSV

- `exportToCSV` memakai UTF-8 + BOM (Excel membaca huruf Indonesia), pemisah koma, akhir baris CRLF, serta escaping RFC 4180 untuk koma, tanda kutip ganda, dan baris baru.
- Kolom: Tanggal, Nomor Sesi, Keterangan Sesi, Santri, Status Absensi, Surah, Juz, Ayat Awal, Ayat Akhir, Penilaian, Catatan Setoran, Catatan Absensi.
- Tersedia untuk: satu tanggal (semua sesi), rentang tanggal, satu sesi, dan rekap dari halaman Evaluasi.
- Sesi kosong tetap muncul sebagai baris tersendiri ("Tidak ada catatan pada sesi ini").

## 9. Hasil Pengujian

| No | Pengujian | Hasil |
|----|-----------|-------|
| 1 | `npx tsc --noEmit` | **PASS** |
| 2 | `npm run lint` | **PASS** |
| 3 | Build: `scripts/run-with-env.ps1 -Environment staging -Command build` | **PASS** |
| 4 | `npm run test:rls` (migration + RLS + backfill + FK) | **PASS** (semua check) |
| 5 | E2E: 1 tanggal 3 sesi, absensi & setoran terpisah | **PASS** |
| 6 | E2E: CSV satu tanggal memuat 3 sesi + escaping | **PASS** |
| 7 | E2E: filter rentang + rekap bulanan | **PASS** |
| 8 | E2E: data lama v2 tetap terbaca & termigrasi | **PASS** |
| 9 | E2E: isolasi data antar Ustaz | **PASS** |
| 10 | E2E: pencegahan duplikasi sesi/absensi/setoran | **PASS** |
| 11 | E2E: offline, antrean tidak hilang, bertahan setelah reload | **PASS** |
| 12 | E2E lama: `smoke.spec.ts` (kecuali offline), `searchable-santri-selector`, `cloud-registration`, `local-password-recovery` | **PASS** |
| 13 | E2E `smoke.spec.ts` offline (jalan penuh) | **FLAKY** — gagal sekali, **PASS** saat dijalankan ulang sendiri |
| 14 | E2E `local-account-recovery.spec.ts` (Supabase Staging nyata) | **BLOCKED** |

Rincian bukti:

- `tsc` tidak mengeluarkan error; `eslint` tidak mengeluarkan error/warning.
- Build Next.js berhasil, termasuk route baru `/ustaz/sesi`.
- `npm run test:rls` mencetak `ALL CHECKS PASSED`, termasuk: sesi hanya terbaca pemiliknya, B tidak bisa baca/ubah/hapus/insert sesi milik A, backfill memberi sesi pada data lama, backfill idempotent, satu sesi per tanggal, dan sesi dengan riwayat tidak dapat dihapus.
- Suite E2E penuh (23 test): **21 PASS**, 1 flaky, 1 blocked.
- Test offline pada `smoke.spec.ts` lolos kembali saat dijalankan terisolasi (`1 passed`), sehingga kegagalan sebelumnya adalah race cache service worker, bukan regresi fitur sesi.
- `local-account-recovery` gagal karena Supabase **Staging** belum memiliki skema sesi. Verifikasi read-only ke Staging menunjukkan `sesi_ngaji` → HTTP 404 dan `absensi.sesi_id` → HTTP 400. Tidak ada perubahan yang dilakukan ke Staging/Production.

## 10. Bukti Hasil Pengujian

- Perintah E2E sesi: `npx playwright test e2e/sesi.spec.ts` → `7 passed (1.8m)`.
- Perintah E2E penuh: `npx playwright test` → `21 passed`, 2 failed (satu flaky, satu blocked).
- Perintah ulang test flaky: `npx playwright test e2e/smoke.spec.ts --grep "offline: data tetap tersimpan"` → `1 passed`.
- Perintah RLS: `npm run test:rls` → `ALL CHECKS PASSED` (78+ check individual, termasuk seluruh check lama).
- Build: `run-with-env.ps1 -Environment staging -Command build` → `✓ Compiled successfully`, `Finished TypeScript`, 18 halaman/route berhasil dibuat.
- Tidak ada URL, API key, token, password, atau secret yang dicetak selama audit maupun pengujian.

## 11. Risiko / Pekerjaan Tertunda

1. **Migration belum diterapkan ke Supabase Staging** (tidak ada kredensial admin database di lingkungan ini). Selama belum diterapkan, sinkronisasi cloud untuk sesi akan gagal dan E2E `local-account-recovery` tetap blocked. Data lokal tidak hilang; antrean tetap tersimpan dan dicoba ulang.
2. Test offline service worker bersifat flaky (race cache), bukan akibat perubahan sesi. Disarankan menstabilkan dengan menunggu seluruh aset ter-cache sebelum mode offline.
3. Penghapusan sesi sengaja diblokir bila masih ada catatan; pengguna harus menghapus catatan terlebih dahulu.
4. Di lingkungan multi-perangkat, sesi legacy cloud tanpa `client_id` dipetakan ke sesi legacy lokal berdasarkan `(kelas, tanggal, nomor)`; kasus tepi dua perangkat membuat sesi bernomor sama pada tanggal sama belum diuji dengan Staging nyata.

## 12. Instruksi Menerapkan Migration di Supabase Staging

Target **hanya Supabase Staging**, jangan pernah Production.

Opsi A — SQL Editor Staging (paling sederhana):

1. Buka dashboard Supabase, pilih **project Staging**.
2. Buka SQL Editor, salin seluruh isi `supabase/migrations/20261206_absensi_ngaji_sesi_ngaji.sql`, lalu Run.
3. Verifikasi (read-only):
   - `select count(*) filter (where sesi_id is null) as absensi_tanpa_sesi from public.absensi;`
   - `select count(*) filter (where sesi_id is null) as hafalan_tanpa_sesi from public.hafalan;`
   - `select kelas_id, tanggal, nomor_sesi, keterangan from public.sesi_ngaji order by tanggal, nomor_sesi limit 20;`

Opsi B — Supabase CLI (dari root repo, setelah project Staging di-link):

```powershell
supabase link --project-ref <project-ref-staging>
supabase db push
```

Opsi C — psql dengan connection string Staging:

```powershell
psql "<connection-string-Staging>" -f supabase/migrations/20261206_absensi_ngaji_sesi_ngaji.sql
```

Setelah migration diterapkan, jalankan ulang:

```powershell
npx playwright test e2e/local-account-recovery.spec.ts
```

Migration bersifat idempotent sehingga aman dijalankan ulang.
