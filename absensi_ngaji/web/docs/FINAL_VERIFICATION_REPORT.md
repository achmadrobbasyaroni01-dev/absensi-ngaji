# Laporan Verifikasi Akhir — Absensi Ngaji Web PWA

**Tanggal:** 2026-12-03  
**Lokasi:** `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web`

## Ringkasan
Web dibangun ulang dengan Next.js App Router + TypeScript + Tailwind CSS v4,
mempertahankan aturan bisnis dan fitur, tanpa mengubah proyek Flutter sumber.
Integrasi Supabase kini mencakup helper SSR, sesi Auth opsional, dan adapter
sinkronisasi berbasis `auth_user_id`/`client_id`.

## Hasil pemeriksaan terbaru
| Pemeriksaan | Perintah | Hasil |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | `PASS`, tanpa error |
| Lint | `npm run lint` | `PASS`, tanpa error/warning |
| Build produksi | `npm run build` | `PASS`, Next.js 16.5.0, 15 route |
| Dev server | `GET /login` | `PASS`, HTTP 200 |
| Sync tanpa token | klik Sinkron | `PASS`, pesan “Butuh sesi login Supabase...” |
| Token milik akun lain | token + owner berbeda | `PASS`, token diabaikan |
| Token owner cocok, JWT invalid | token palsu | `PASS`, pesan “tidak memiliki identitas user” |
| Sync ke tabel remote | — | `BLOCKED`, semua tabel REST 404 |
| RLS nyata | — | `NOT TESTED` / `BLOCKED` |

## Verifikasi fungsional (browser, Playwright)
- Registrasi Ustaz baru → diarahkan ke dashboard.
- Login, logout, login ulang dengan password baru (ubah password) → berhasil.
- Data bertahan setelah reload dan logout (IndexedDB + sesi localStorage).
- Tambah/edit/hapus santri; pencarian santri.
- Absensi: tandai semua Hadir, ubah satu menjadi Izin, simpan, tampil di riwayat.
- Hafalan: setoran `LANCAR` (Al-Fatihah 1–7) dan `PERLU_DIULANG` (Al-Baqarah 1–5);
  ayat unik dihitung benar (7 lancar, 12 total unik).
- Target: target 10 ayat → realisasi otomatis 7 ayat (70%) dari data hafalan.
- Grafik: tren absensi, komposisi kehadiran, tren setoran tampil (recharts).
- Evaluasi: rekap per santri akurat; ekspor Excel & PDF menghasilkan file
  (`evaluasi-santri.xlsx`, `evaluasi-santri.pdf`).
- Profil: ubah nama/kelas dan password; status mode data ditampilkan jujur.
- Responsif: tanpa overflow horizontal pada 320 px, 375 px, dan 1366 px.
- Offline data: menulis absensi saat offline berhasil (IndexedDB).
- PWA produksi (`next start`): service worker aktif, `/login` tetap terbuka saat offline.
- Console browser: tidak ada error pada alur utama yang diuji; hanya
  `net::ERR_FAILED` dari request Supabase yang sengaja di-abort saat uji offline.

## Perubahan Supabase terbaru
- `src/utils/supabase/{server,client,middleware}.ts` + `src/middleware.ts`:
  helper SSR dan refresh sesi.
- `src/app/supabase-test/page.tsx`: pemeriksa koneksi server.
- `src/lib/auth.ts`:
  - auth lokal tetap menjadi sumber login/offline;
  - setelah login/register lokal, sesi Supabase Auth dicoba di latar belakang
    sehingga login lokal tidak diblokir bila cloud lambat/offline;
  - username non-email dipetakan ke email sintetis deterministik;
  - token cloud disimpan bersama pemiliknya agar tidak dipakai akun lain;
  - logout menghapus sesi cloud + token;
  - ubah password menyelaraskan password cloud bila memungkinkan.
- `src/lib/sync.ts`:
  - memakai access token Supabase;
  - decode `sub` JWT → `auth.uid()`;
  - resolve `auth_user_id` → `users.id` → `kelas.ustaz_id`;
  - resolve `santri.id` dari `client_id`;
  - mengirim `client_id`, bukan UUID ke SERIAL;
  - conflict target natural dan delete berbasis `client_id`.

## Fitur yang tersedia
- Autentikasi Ustaz (hash SHA-256, fallback non-secure context), sesi persisten.
- Dashboard statistik aktual (santri, kehadiran hari ini, setoran, ayat unik).
- CRUD santri (satu kelas per Ustaz).
- Absensi per tanggal + riwayat + filter status.
- Setoran hafalan dengan validasi rentang ayat/juz, penilaian, catatan.
- Target hafalan harian/mingguan/bulanan dengan realisasi otomatis.
- Grafik & evaluasi; ekspor PDF dan Excel.
- Profil, ubah kelas, ubah password, logout.
- PWA: manifest, ikon 192/512, service worker, offline-first.

## Batasan yang diketahui (jujur)
- Tabel remote belum dapat diakses: `users`, `kelas`, `santri`, `absensi`,
  `hafalan`, `target`, `todos` → 404 / `PGRST205`.
- Migration sudah diperbaiki tetapi **belum diterapkan** karena tidak ada
  Supabase CLI/psql/DB password/service role/access token.
- Sinkronisasi penuh memerlukan tabel remote + sesi Auth. Tanpa itu aplikasi
  tetap 100% lokal dan tombol Sinkron melaporkan alasannya.
- Jika “Confirm email” Supabase aktif, email sintetis tidak bisa dikonfirmasi;
  disable opsi tersebut atau gunakan username berupa email.
- Instalasi PWA di perangkat fisik/HTTPS belum diuji (diuji via `localhost`).
- `crypto.subtle` hanya tersedia pada secure context; pada HTTP LAN dipakai
  fallback hash.
- `npm audit` masih melaporkan `6 high severity vulnerabilities`.

## File utama
- `src/lib/db.ts` — IndexedDB, outbox, repositori, `countUniqueAyat`.
- `src/lib/auth.ts` — register/login/logout, profil, password, sesi cloud opsional.
- `src/lib/sync.ts` — sinkronisasi Supabase REST + mapping ID.
- `src/lib/export-utils.ts` — ekspor PDF/Excel.
- `src/components/AppShell.tsx` — shell responsif + guard + indikator sinkron.
- `src/app/ustaz/*` — dashboard, santri, absensi, hafalan, target, grafik, evaluasi, profil.
- `src/app/manifest.ts`, `public/sw.js`, `public/icons/*` — PWA.
- `src/utils/supabase/*`, `src/middleware.ts`, `src/app/supabase-test/page.tsx` — helper SSR Supabase.
- `../docs/SUPABASE_FINAL_VERIFICATION_REPORT.md` — status Supabase terbaru.
- `../docs/DATABASE_MIGRATION_PLAN.md` — langkah menerapkan migration.
