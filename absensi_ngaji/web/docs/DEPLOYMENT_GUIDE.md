# Panduan Deployment — Absensi Ngaji Web (Next.js 16 + Supabase)

Target: aplikasi web PWA **Absensi Ngaji**, Next.js 16.5.0, di-*hosting* besok.
Provider default: **Vercel** (Next.js). Aplikasi **offline-first**; Supabase **opsional**
tetapi diperlukan untuk sinkronisasi cloud & lintas perangkat.

> Status: **SIAP DEPLOY DENGAN CATATAN** (lihat `FINAL_PROGRESS_REPORT.md`).
> Aplikasi **belum** di-deploy ke domain produksi dari environment ini (tidak ada
> akses Vercel). Build produksi lokal **PASS**. Sinkronisasi ke Supabase **BLOCKED**
> sampai migration dijalankan (butuh persetujuan) — aplikasi tetap berfungsi penuh
> secara lokal/offline tanpa Supabase.

---

## 0. Sebelum mulai (sekali)

- Node.js **20+** (Vercel menyediakan; versi Node 20 LTS disarankan; supabase-js
  menyarankan Node 22+ lokal).
- Akses ke repository Git (push branch) **dan** akun **Vercel**.
- (Opsional untuk cloud) akun **Supabase** + **persetujuan Anda** untuk menjalankan
  migration database. **Jangan** jalankan migration ke DB produksi tanpa meninjau SQL
  dulu (lihat §3).

---

## 1. Deploy ke Vercel (langkah manual minimal)

1. Buka https://vercel.com → **Add New → Project**.
2. **Import Git Repository** (push kode proyek ini ke GitHub/GitLab terlebih dahulu).
3. **Root Directory**: pilih **`absensi_ngaji/web`**
   (repo root berisi proyek Flutter; app Next.js ada di subfolder `web`).
   Jika Anda membuat repo baru hanya dari folder `web`, biarkan root `./`.
4. **Framework Preset**: **Next.js** (sudah disetel di `vercel.json`).
   - Build Command: `npm run build`
   - Install Command: `npm ci`
   - Output Directory: `.next`
5. **Environment Variables**: isi sesuai §2. Minimal kosong untuk mode lokal;
   isi Supabase untuk sinkronisasi cloud.
6. **Deploy**. Vercel akan membangun produksi.
7. Vercel otomatis menyediakan **HTTPS** (`https://<nama>.vercel.app`) dan
   **Service Worker** (`/sw.js`) + manifest (`/manifest.webmanifest`) akan aktif
   di HTTPS. **Service worker TIDAK aktif di HTTP non-localhost.**
8. (Opsional) **Custom Domain** → tambahkan di Vercel, atur DNS sesuai instruksi,
   tunggu sertifikat HTTPS. Lalu perbarui Supabase Auth redirect (§4).

### Build lokal untuk verifikasi sebelum push

```powershell
cd "D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web"
npm ci
npx tsc --noEmit
npm run lint
npm run build
npm audit
```

### Tidak ada `localhost` di konfigurasi produksi

Tidak ada hardcode `localhost`. `next.config.ts` tidak mengatur URL. Semua konfigurasi
cloud lewat **environment variable**. Tidak ada secret di bundle frontend
(hanya `NEXT_PUBLIC_*` publishable yang memang disengaja).

---

## 2. Environment Variables (isi di Vercel → Settings → Environment Variables)

Semua variabel bersifat **publishable** (aman di bundle browser). **Jangan** isi
**service role key** / `sb_secret_*` / DB password di sisi frontend.

| Variabel | Wajib? | Nilai |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | untuk sync | `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | untuk sync | key **publishable** (`sb_publishable_*`) atau **anon** JWT |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | alias opsional | sama dengan key di atas; dipakai adapter `sync.ts` bila variabel utama kosong |

- **Tanpa ketiga variabel**, aplikasi tetap **100% lokal/offline**; tombol Sinkron
  melaporkan `Supabase belum dikonfigurasi`. **Tidak ada error.**
- `.env.local` **tidak di-commit** (`.gitignore` `.env*`). Gunakan `.env.example`
  sebagai template. Di Vercel, isi env lewat dashboard, bukan file.
- **Tidak ada** `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, atau
  `sb_secret_*` di mana pun di sisi klien. Kunci service role hanya boleh di
  server-side Supabase (dashboard Supabase), tidak pernah di repo / bundle / `NEXT_PUBLIC_*`.
- Catatan keamanan: `NEXT_PUBLIC_*` akan **masuk ke bundle frontend** — hanya isi
  nilai publishable. Keamanan data tetap ditegakkan oleh **RLS** di Postgres.

### Production vs Staging (tanpa menggandakan source code)

Satu source code dipakai untuk dua environment. `.env.local` yang ada **adalah
Production dan tidak boleh ditimpa**. Untuk pengujian, siapkan project Supabase
terpisah bernama `absensi-ngaji-staging` dan gunakan `.env.staging.example`
sebagai template (tanpa nilai secret):

```powershell
# Di folder web — jangan menyentuh / menimpa .env.local
$env:NEXT_PUBLIC_SUPABASE_URL='<staging-url>'
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='<staging-publishable-key>'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY='<staging-anon-key>'
npm run build
npm run start
```

Variabel process environment lebih diprioritaskan daripada isi `.env.local`, jadi
build dan server di atas memakai **Staging**. `NEXT_PUBLIC_*` di-*inline* saat
`build`, sehingga variabel yang sama harus disetel saat `npm run build`.
Di Vercel gunakan **Environment Variables per Environment** (Production vs
Preview/Staging), bukan file. Jangan commit nilai asli; pola `.env*` sudah
di-ignore. Jangan pernah memakai project Production untuk akun/data uji.

---

## 3. Database Supabase (migration — butuh persetujuan Anda)

Aplikasi berjalan tanpa ini (mode lokal). Untuk sinkronisasi cloud:

**File migration (sudah disiapkan, idempotent, TIDAK merusak data lama, TIDAK
menghapus data, TIDAK membuat tabel drop/destructive):**

```
<repo>/absensi_ngaji/supabase/migrations/20261203_absensi_ngaji_initial_schema.sql
```

**Migration tambahan (additif, opsional tapi disarankan; non-destructive):**

```
<repo>/absensi_ngaji/supabase/migrations/20261205_absensi_ngaji_santri_soft_delete.sql
```

Jalankan `20261205...` **setelah** `20261203...` HANYA jika `20261203` sudah diterapkan
(tabel `public.santri` sudah ada). Kolom `santri` `deleted_at` sudah disertakan di
`20261203` untuk instalasi baru. Keduanya `IF NOT EXISTS`, tanpa DROP/DELETE.

> **JANGAN jalankan migration ke database produksi tanpa meninjau SQL ini dan
> mendapatkan persetujuan Anda.** Aplikasi ini tidak menjalankannya sendiri.

Yang dilakukan migration (aman, `IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`,
`CREATE ... IF NOT EXISTS`, tanpa `DROP TABLE`/`TRUNCATE`/`DELETE` data):

- Tabel `users`, `kelas`, `santri`, `absensi`, `hafalan`, `target`.
- `users.auth_user_id UUID` → FK ke `auth.users(id)`; **UNIQUE** `users_auth_user_id_key`.
  (Mapping eksplisit **BUKAN** membandingkan `serial id` dengan `auth.uid()`.)
- `client_id TEXT` + UNIQUE untuk sinkronisasi idempotent di semua tabel.
- **FK lengkap**: `users.kelas_id→kelas`, `kelas.ustaz_id→users`,
  `santri.kelas_id→kelas`, `absensi.{kelas,santri}_id`, `hafalan.{kelas,santri}_id`,
  `target.{kelas,santri}_id`. Tidak ada hard delete data pengguna.
- Unique natural key: `absensi(kelas_id,santri_id,tanggal)`, `target(santri_id,periode)`,
  `kelas.ustaz_id`, `kelas.kode_kelas` (lihat catatan §6).
- **RLS aktif** di semua tabel; helper `public.current_ustaz_id()` (security definer)
  dan `public.owns_kelas(integer)`.
- Policy per tabel hanya untuk **pemilik** (`ustaz_can_*_own_*`); **anon dicabut**;
  `authenticated` diberi grant terbatas; **`users.password_hash` TIDAK bisa dibaca
  klien** (grant per-kolom).
- `notify pgrst, 'reload schema'`.

### Langkah manual (setelah persetujuan Anda)

1. Supabase Dashboard → **SQL Editor** → tempel **seluruh** isi file → **Run**.
   (atau `supabase db push` dengan CLI bila terpasang.)
2. Jalankan query verifikasi read-only di akhir file; pastikan `rowsecurity = true`
   untuk 6 tabel & policy `ustaz_*` ada.
3. **JANGAN** memakai `supabase/20261202_ustaz_only_migration.sql` (legacy, tidak valid).
4. (Opsional) untuk akun lama tanpa profil cloud, petakan `users.auth_user_id`
   ke UUID auth Anda (aman; **tidak** diotomatisasi). Lihat laporan Supabase.

### Setelah migration — petakan auth_user_id

Setiap akun Ustaz harus punya baris `public.users` dengan `auth_user_id` = UUID
`auth.users.id`. Setelah register/login, aplikasi menunggu sesi Supabase Auth, lalu
membuat/upsert profil dengan `auth_user_id` = JWT `sub` (bukan ID lokal), idempoten,
tanpa `password_hash`. Antrean outbox `users` ditandai selesai agar tidak dikirim dua
kali. Jika profil gagal dibuat, status cloud tidak dilaporkan berhasil. Tidak ada
trigger database yang ditambahkan (satu mekanisme saja). Verifikasi dua akun (§4).

---

## 4. Supabase Auth — konfigurasi produksi

Akun **satu Ustaz = satu akun = satu kelas**. Tidak ada akun santri/wali/admin
operasional. Login utama **tetap lokal** (username+password, offline-first); Supabase
Auth dipakai di latar belakang untuk token sinkronisasi.

1. **Authentication → Providers → Email**: **disable “Confirm email”**.
   (Username non-email dipetakan ke email sintetis `*@ustaz.absensi-ngaji.app`
   yang **tidak bisa menerima konfirmasi**. Atau minta username berupa email asli.)
2. **Authentication → URL Configuration**:
   - **Site URL**: `https://<domain-produksi>` (mis. `https://absensi.vercel.app`
     atau domain kustom Anda). **Bukan localhost** di produksi.
   - **Redirect URLs** tambahkan:
     - `https://<domain-produksi>/auth/callback`
     - `https://<domain-produksi>` (opsional)
     - `http://localhost:3000/auth/callback` (hanya pengembangan)
3. **Callback aplikasi**: route `GET /auth/callback` tersedia
   (`src/app/auth/callback/route.ts`), menukar `code` via `exchangeCodeForSession`
   (PKCE sekali pakai), redirect internal-safe. Flow aplikasi saat ini memakai
   email+password; callback adalah safety net untuk confirm-email/magic-link/OAuth.
4. Secret auth Supabase (`service_role`) **tidak** dipakai sisi klien.
5. `src/proxy.ts` (Next 16 `proxy`, pengganti `middleware`) menyegarkan sesi
   Supabase SSR via `auth.getUser()` pada request (membaca cookie, bukan
   mengandalkan filter frontend); tidak mengunci route aplikasi (offline-first).
6. **RLS tetap penegak keamanan** — jangan bergantung pada filter UI. Verifikasi
   dengan **dua akun nyata** (lihat laporan Supabase; status **BLOCKED** bila
   migration belum dijalankan / tidak ada dua akun).

---

## 5. Sinkronisasi offline-first & keamanan antrean

- **IndexedDB** (`absensi_ngaji_db`) sumber lokal; perubahan → **outbox**.
- **Antrean per akun**: setiap item outbox punya `owner_id` (= id akun Ustaz lokal
  pembuat perubahan). `listPendingOutbox(ownerId)` hanya mengembalikan item milik
  akun aktif; item tanpa `owner_id` **tidak pernah dikirim**.
- **Tidak ada pengiriman lintas akun**: sebelum kirim & per item, sesi aktif
  diperiksa `currentOwnerId() === owner_id`; token cloud dipakai hanya bila
  pemiliknya (`absensi_ngaji_cloud_owner`) == sesi; email sesi Supabase ==
  email sintetis akun; `users` push hanya profil pemilik sendiri; server **RLS**
  menolak sisanya.
- **Logout** membersihkan sesi lokal + token cloud + sesi Supabase; **tidak**
  menghapus data IndexedDB (perlu offline); antrean akun lama tetap `pending`
  dan tidak dikirim sebagai akun lain.
- **Idempotent**: `POST ... on_conflict=...&resolution=merge-duplicates` keyed
  `client_id` / kunci natural; delete `client_id`; retry `failed`/`pending`;
  **tidak ada duplikasi**; pull tidak me-re-enqueue outbox; record lokal tidak
  dihapus karena tidak ada di cloud.
- **Kegagalan jaringan tidak menghapus antrean**; item `failed` bisa `sync_count++`
  & dicoba lagi; data lokal tetap terpakai offline; tombol **Sinkron** menampilkan
  pesan **sesuai hasil** (termasuk mode lokal/offline/tanpa token).
- **Cloud → lokal**: `pullFromCloud` (dijalankan oleh Sinkron setelah push).
  Aturan konflik: perubahan lokal **pending/failed menang**; matching `client_id`/
  kunci natural; **remote-wins** untuk record sama bila tidak ada perubahan lokal;
  record lokal tidak ada di cloud **tidak dihapus**. Lihat `src/lib/sync.ts`.
- **Supabase realtime tidak dipakai**; sinkronisasi manual + (app akan mencoba
  refresh halaman setelah sinkron).

---

## 6. PWA & service worker (produksi)

- `src/app/manifest.ts` → `/manifest.webmanifest`; ikon `public/icons/Icon-192.png`
  & `Icon-512.png` (+ `maskable`); `display: standalone`; `theme_color #107a57`.
- `public/sw.js` + `src/components/PwaRegister.tsx` (produksi). Cache `absensi-ngaji-v3`.
- **App shell offline**: navigasi network-first → cache → `/login`; aset statis
  `/_next/static`, `/icons`, manifest, `/sw.js`, `/favicon.ico` cache-first.
- **Tidak menyimpan data pribadi / respons API di cache**:
  cross-origin (**Supabase**) tidak di-cache; hanya `GET`; `Authorization` tidak
  di-cache; payload **RSC Next.js** tidak di-cache; `/supabase-test` (berisi info
  sesi user) dikecualikan; **data aplikasi di IndexedDB**, bukan Cache Storage.
- **HTTPS** wajib di produksi (Vercel otomatis). Offline hanya setelah sekali
  dibuka online. `crypto.subtle` hanya secure-context; ada fallback hash.
- **Catatan**: `kelas.kode_kelas` saat ini **UNIQUE global** di skema (bukan per
  ustaz); dua Ustaz tidak bisa memakai kode kelas identik saat sinkron cloud.
  (Lihat laporan.) 
- **Hapus santri** = **soft delete** (`deleted_at`; tidak menghapus absensi/hafalan;
  cloud santri tidak dihapus hard; FK `on delete restrict` aman; sync `update`).
  Migration `20261205_absensi_ngaji_santri_soft_delete.sql`.

---

## 7. Pengujian

```powershell
npx tsc --noEmit
npm run lint
npm run build
npm audit
npx playwright test      # e2e (memblokir jaringan Supabase; tidak menyentuh data remote)
```

Status pada environment ini (lihat laporan): TypeScript **PASS**, Lint **PASS**,
Build **PASS**, `npm audit` **0 vulnerability** (sebelumnya 6 high; `next-pwa`
tidak terpakai dilepas; `xlsx`→`@e965/xlsx`), Playwright **8/8 PASS**.
Sinkronisasi ke Supabase nyata **BLOCKED** (migration belum dijalankan; tidak ada
akses admin; tidak ada dua akun nyata). HTTPS domain produksi **NOT TESTED**.
PWA di perangkat fisik **NOT TESTED**.

---

## 8. Checklist terakhir dari Anda (manual, butuh akses Anda)

1. **Push** kode ke Git; **Import** ke Vercel; **Root Directory** `absensi_ngaji/web`.
2. **Isi environment variable** di Vercel (§2): `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (+ alias `NEXT_PUBLIC_SUPABASE_ANON_KEY`),
   **tanpa** service role/secret. Pastikan **tidak** ada `localhost`.
3. **Deploy**; catat URL `https://...`. **Setel domain kustom** (opsional) + DNS.
4. **Supabase Auth**: disable Confirm email; set **Site URL** & **Redirect URLs**
   `https://<domain>/auth/callback` (§4).
5. **Persetujuan + jalankan migration** (§3) di Supabase SQL Editor (setelah
   review). **Tidak** dijalankan otomatis.
6. **Petakan `auth_user_id`** untuk akun lama (bila ada).
7. **Verifikasi nyata dengan dua akun Ustaz** (RLS & sync; lihat laporan).
8. **Verifikasi HTTPS + install PWA + offline** di perangkat nyata; buka `/supabase-test`.

---

*Lihat `LOCAL_SETUP_GUIDE.md`, `FINAL_PROGRESS_REPORT.md`, `SUPABASE_FINAL_VERIFICATION_REPORT.md`.*
