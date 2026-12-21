# Absensi Ngaji — Web (Next.js PWA)

Aplikasi web absensi kegiatan ngaji offline-first untuk Ustaz. Satu akun Ustaz
mengelola satu kelas; santri tidak memiliki akun. Seluruh data aplikasi tersimpan di
IndexedDB perangkat dan dapat disinkronkan ke Supabase secara opsional.

## Prasyarat

- Node.js 20+ (disarankan 22 LTS) dan npm
- Browser modern dengan IndexedDB
- (Opsional) proyek Supabase untuk sinkronisasi cloud

## Instalasi dan Menjalankan

```bash
npm ci
npm run dev
```

Buka <http://localhost:3000>. Tanpa konfigurasi Supabase, aplikasi berjalan penuh
secara lokal/offline.

Build produksi:

```bash
npm run build
npm run start
```

Service worker dan manifest PWA aktif pada build produksi (bukan `npm run dev`).

## Script

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Menjalankan server pengembangan |
| `npm run build` | Build produksi |
| `npm run start` | Menjalankan hasil build produksi |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Pemeriksaan tipe TypeScript |
| `npm run test` | Pengujian end-to-end Playwright (butuh Chrome dan build) |
| `npm run test:rls` | Verifikasi migration dan RLS memakai PGlite (lokal, offline) |

## Environment Variables

Semua variabel bersifat publishable dan masuk ke bundle frontend.

| Variabel | Keterangan |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL proyek Supabase, contoh `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key (`sb_publishable_*`) atau anon key |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Alias opsional untuk key di atas |

- Salin `.env.example` menjadi `.env.local`. File `.env.local` diabaikan `.gitignore`.
- Tanpa variabel tersebut aplikasi tetap berjalan 100% lokal.
- Jangan menaruh service role key atau `sb_secret_*` di variabel `NEXT_PUBLIC_*`.
- Untuk menguji environment staging tanpa menimpa `.env.local`, salin
  `.env.staging.example` menjadi `.env.staging.local`, lalu jalankan
  `scripts/run-with-env.ps1 -Environment staging -Command <dev|build|start|lint|test|test:rls>`.

## Database Supabase (Opsional)

Migration berada di `supabase/migrations/` dan diterapkan berurutan:

1. `20261203_absensi_ngaji_initial_schema.sql` — skema awal, RLS, policy, dan grant.
2. `20261205_absensi_ngaji_santri_soft_delete.sql` — kolom soft delete santri.
3. `20261206_absensi_ngaji_sesi_ngaji.sql` — tabel sesi kegiatan ngaji.

Terapkan melalui Supabase SQL Editor atau `supabase db push`. Migration bersifat
idempoten (`IF NOT EXISTS`) dan tidak menghapus data.

Konfigurasi Supabase Auth:

- Nonaktifkan "Confirm email" (username non-email dipetakan ke email sintetis), atau
  gunakan username berupa email asli.
- Site URL: `https://<domain-produksi>`.
- Redirect URL: `https://<domain-produksi>/auth/callback` dan
  `http://localhost:3000/auth/callback` untuk pengembangan.
- Jangan gunakan service role key di klien; keamanan data ditegakkan oleh RLS
  (`current_ustaz_id()`, `users.auth_user_id`).

## Arsitektur Singkat

```
src/app/                 Route App Router
  login, register        Autentikasi Ustaz
  auth/callback          Callback Supabase PKCE
  ustaz/                 Dashboard, santri, absensi, sesi, hafalan, target, grafik, evaluasi, profil
  supabase-test          Diagnosa koneksi Supabase
  manifest.ts            Manifest PWA -> /manifest.webmanifest
src/lib/
  db.ts                  IndexedDB, repositori, outbox per akun
  auth.ts                Register/login/logout, hash password, sesi cloud opsional
  sync.ts                Push outbox + pull cloud, mapping ID, penanganan konflik
  backup.ts              Backup dan pemulihan akun lokal
  export-utils.ts        Ekspor PDF (jsPDF), Excel (@e965/xlsx), CSV
  sesi.ts                Logika sesi kegiatan
src/components/          AppShell, komponen UI, PWA
src/proxy.ts             Proxy Next 16 + penyegaran sesi Supabase SSR
src/utils/supabase/      Helper Supabase (client/server/middleware)
public/sw.js             Service worker (cache app shell)
public/icons/            Ikon PWA 192 dan 512
supabase/migrations/     Migration database
e2e/                     Pengujian Playwright
scripts/                 verify-rls.mjs, run-with-env.ps1
```

## Alur Data dan Sinkronisasi

- Sumber data lokal: IndexedDB `absensi_ngaji_db`.
- Setiap perubahan lokal dicatat di outbox dengan `owner_id` akun pembuat.
- Item outbox hanya dikirim saat akun aktif sama dengan `owner_id`; tidak ada
  pengiriman lintas akun.
- `syncNow()` mengirim antrean lalu menarik perubahan cloud secara idempoten.
- Token cloud disimpan di localStorage dan hanya dipakai oleh pemiliknya.
- Tanpa token atau konfigurasi Supabase, aplikasi berjalan penuh secara lokal.

## Aturan Bisnis

- Satu Ustaz = satu akun = satu kelas; santri tidak memiliki akun.
- Status absensi: `HADIR`, `IZIN`, `SAKIT`, `ALFA`.
- Penilaian hafalan: `LANCAR`, `PERLU_DIULANG`, `BARU`.
- `PERLU_DIULANG` tidak dihitung lancar; ayat unik tidak dihitung ganda.
- Realisasi target dihitung dari ayat unik berstatus `LANCAR`; satu target per
  santri per periode.
- Juz 1–30; `ayat_akhir >= ayat_awal`.

## PWA

- Manifest dihasilkan `src/app/manifest.ts` pada `/manifest.webmanifest`.
- Service worker `public/sw.js` didaftarkan oleh `PwaRegister` dan aktif pada build
  produksi (HTTPS atau localhost).
- Service worker hanya menyimpan app shell; respons Supabase, `/supabase-test`, dan
  permintaan ber-`Authorization` tidak di-cache.

## Deployment

Disarankan Vercel dengan Root Directory `absensi_ngaji/web`. Konfigurasi build
tersedia di `vercel.json` (`installCommand: npm ci`, `buildCommand: npm run build`).
Isi environment variables melalui dashboard Vercel.
