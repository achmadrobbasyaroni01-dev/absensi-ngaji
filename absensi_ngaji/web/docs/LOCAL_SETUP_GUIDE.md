# Panduan Menjalankan Lokal — Absensi Ngaji (Web PWA)

## Prasyarat
- Node.js 20+ dan npm (disarankan Node 22 LTS; supabase-js menyarankan Node 22+)
- Browser modern (Chrome/Edge/Safari/Firefox) dengan IndexedDB

## Instalasi
```powershell
cd web
npm ci      # atau npm install
```

## Mode lokal (default, tanpa Supabase)
```powershell
npm run dev
```
Buka `http://localhost:3000`.

1. Klik **Daftar Ustaz** lalu isi username, password (min. 6 karakter), nama, kode & nama kelas.
2. Satu akun Ustaz = satu kelas. Santri tidak memiliki akun.
3. Semua data (akun, kelas, santri, absensi, hafalan, target) tersimpan di **IndexedDB**
   perangkat; perubahan masuk **outbox** per akun. Aplikasi berjalan penuh **offline**.

## Build & mode produksi
```powershell
npm run build
npm run start
```
Buka `http://localhost:3000`. Service worker + manifest aktif di **produksi**
(`npm start`; tidak di `npm run dev`); PWA offline setelah sekali dibuka online.
Di hosting, gunakan **HTTPS** (service worker + `crypto.subtle` butuh secure context;
ada fallback hash untuk HTTP non-secure, tapi produksi = HTTPS).

## Pemeriksaan kualitas
```powershell
npx tsc --noEmit
npm run lint
npm run build
npm audit
```

## Pengujian otomatis (Playwright)
```powershell
npx playwright test
```
`@playwright/test` terpasang; `playwright.config.ts` memakai **Chrome sistem**
(`channel: chrome`, tanpa download browser); `e2e/smoke.spec.ts` **memblokir jaringan
Supabase** (tidak menyentuh data remote). Jalankan setelah `npm run build`.

## Mengaktifkan Supabase (opsional)
1. Salin `.env.example` menjadi `.env.local`. **Jangan** commit `.env.local` (`.env*` di-ignore).
2. Isi `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   (key **publishable** `sb_publishable_*` atau anon; alias `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
   **JANGAN** isi service role / `sb_secret_*`. `NEXT_PUBLIC_*` masuk bundle frontend;
   keamanan data ditegakkan **RLS**. Tidak ada secret sisi klien.
3. Terapkan migration **yang benar** (setelah persetujuan; **tidak** dijalankan otomatis):
   `../supabase/migrations/20261203_absensi_ngaji_initial_schema.sql`
   melalui Supabase SQL Editor/CLI. **Jangan** memakai
   `../supabase/20261202_ustaz_only_migration.sql` (legacy, tidak valid).
   Detail + persetujuan: `docs/DEPLOYMENT_GUIDE.md` §3.
4. Petakan `users.auth_user_id` ke UUID `auth.users.id` (RLS `current_ustaz_id()`).
5. **Auth**: disable “Confirm email” (email sintetis tidak bisa konfirmasi) atau
   username=email; Site URL + Redirect URLs `https://<domain>/auth/callback`
   (lokal `http://localhost:3000/auth/callback`).
6. SSR: `src/utils/supabase/{server,client,middleware}.ts`; **`src/proxy.ts`**
   (Next16 `proxy`, pengganti `middleware`) menyegarkan sesi `auth.getUser()`.
   `GET /auth/callback` = `exchangeCodeForSession`. `GET /supabase-test` memeriksa koneksi.

### Login lokal vs sesi Supabase
- **Login utama tetap username/password lokal** (offline-first). Cloud **opsional**.
- Register/login menunggu hasil cloud Auth, lalu **membuat/upsert `public.users`
  langsung** dengan `auth_user_id` = JWT `sub` (idempoten, tanpa `password_hash`).
  Registrasi cloud hanya dinyatakan berhasil bila profil terbentuk.
- Status cloud (connected / confirm-email / failed / offline / unconfigured /
  profile-failed) disimpan di `localStorage["absensi_ngaji_cloud_status_v1"]`
  dan ditampilkan sebagai banner di dashboard. Login lokal tetap berjalan saat offline.
- Token disimpan `localStorage["absensi_ngaji_cloud_token"]`, pemilik
  `localStorage["absensi_ngaji_cloud_owner"]`. **Token hanya dipakai bila pemilik==sesi.**
- **Outbox per akun**: `owner_id`; `listPendingOutbox(ownerId)`; **tidak ada pengiriman
  lintas akun**; **logout/ganti akun tidak mencampur**; antrean tidak hilang.
- **Sinkronisasi dua arah**: `syncNow()` = push antrean milik akun + `pullFromCloud`
  (cloud→lokal, idempoten, konflik per aturan data yang ada; perubahan lokal
  pending menang; remote-wins; record lokal tidak dihapus). Klik **Sinkron**;
  pesan **sesuai hasil**. Tanpa token/konfigurasi → mode lokal jujur.
- Sync butuh **tabel migration + sesi Auth valid**; jika remote 404/tidak ada
  tabel → **BLOCKED**; aplikasi tetap penuh lokal.
- **Service worker**: app shell offline; **tidak** menyimpan respons Supabase /
  data pribadi / `Authorization` / `/supabase-test` / RSC di cache publik; data di IndexedDB.

> Status remote: **tidak di-commit konfigurasi**; di environment sebelumnya remote
> dapat dijangkau tapi tabel app **404 `PGRST205`** (migration belum diterapkan;
> tidak ada akses admin). Sinkronisasi nyata **BLOCKED** sampai migration + dua
> akun diuji. Lihat `docs/SUPABASE_FINAL_VERIFICATION_REPORT.md`.

## Deployment produksi
Lihat **`docs/DEPLOYMENT_GUIDE.md`**. Ringkas: **Vercel** default; Root Directory
`absensi_ngaji/web`; env §2; `vercel.json`; **tanpa secret**; **tanpa localhost**;
migration hanya setelah persetujuan; HTTPS; Supabase redirect `/auth/callback`;
service worker + PWA. **Belum di-deploy** dari environment ini.

## Reset data lokal
Browser DevTools → Application → **IndexedDB** → hapus database `absensi_ngaji_db`.
Hapus juga localStorage:
- `absensi_ngaji_session_v1` (sesi lokal)
- `absensi_ngaji_cloud_token` (token cloud)
- `absensi_ngaji_cloud_owner` (pemilik token cloud)
- `sb-<project-ref>-auth-token*` (sesi supabase-js)
dan Cache Storage `absensi-ngaji-*` bila ingin reset PWA.
**Reset lokal tidak menghapus data cloud.**

## Struktur singkat
```
src/app/                 route App Router
  login, register        autentikasi Ustaz
  auth/callback          Supabase PKCE callback
  ustaz/                 dashboard, santri, absensi, hafalan, target, grafik, evaluasi, profil
  supabase-test          diagnosa koneksi (tidak di-cache SW)
  manifest.ts            manifest PWA -> /manifest.webmanifest
src/lib/
  db.ts                  IndexedDB + outbox (per akun) + repositori + countUniqueAyat
  auth.ts                register/login/logout + hash + sesi cloud opsional
  sync.ts                outbox push + pull cloud→lokal + mapping ID + konflik
  export-utils.ts        ekspor PDF (jsPDF) & Excel (@e965/xlsx)
src/components/          AppShell, UI kit, PwaRegister
src/proxy.ts             Next16 proxy + sesi Supabase SSR
src/utils/supabase/      helper SSR
public/sw.js             service worker (cache aman)
public/icons/            ikon PWA 192 & 512
docs/DEPLOYMENT_GUIDE.md
supabase/migrations/20261203_absensi_ngaji_initial_schema.sql (folder repo `supabase/`)
```

## Aturan bisnis yang dijaga
- Satu Ustaz = satu akun = satu kelas; santri tanpa akun; tidak ada admin/wali.
- Status absensi `HADIR/IZIN/SAKIT/ALFA`.
- Penilaian `LANCAR/PERLU_DIULANG/BARU`; `PERLU_DIULANG` bukan lancar; ayat unik
  tidak dihitung ganda; realisasi target dari ayat unik `LANCAR`; satu target per santri+periode.
- Juz 1–30; `ayat_akhir >= ayat_awal`.
- Keamanan cloud = **RLS** + `current_ustaz_id()` + `users.auth_user_id`; tidak
  bergantung filter frontend; `password_hash` tidak dikirim/terbaca cloud.
