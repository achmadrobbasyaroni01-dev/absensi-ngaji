# Laporan Final: Perbaikan Registrasi, Supabase Staging, dan Uji Dua Akun Ustaz

Proyek: `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web`
Batasan: tidak ada SQL produksi yang dijalankan, tidak ada akun/data uji yang dibuat di Production, tidak ada secret/password/token yang dicatat, tidak ada perubahan arsitektur atau UI di luar status autentikasi.

Status: **PASS** = diuji dengan bukti · **FAIL** = diuji dan gagal · **BLOCKED** = terhalang akses/konfigurasi · **NOT TESTED** = belum dijalankan.

## 1. Ringkasan perubahan

- `cloudSignIn()` sekarang **di-await** dari `register()` dan `login()`; hasil cloud tidak lagi dibuang dengan `void`.
- Registrasi cloud hanya dinyatakan berhasil setelah **profil `public.users` terbentuk** dengan `auth_user_id` = **JWT `sub`**.
- Status cloud (`connected`, `confirm-email`, `failed`, `offline`, `unconfigured`, `profile-failed`) disimpan di `localStorage` dan ditampilkan sebagai banner di dashboard.
- Profil dibuat/upsert idempoten, tanpa `password_hash`, tanpa ID lokal sebagai `auth_user_id`; antrean outbox `users` ditandai selesai agar tidak ada dua mekanisme yang saling menimpa.
- Arsitektur offline-first, IndexedDB, outbox, dan mekanisme Sinkron dipertahankan; registrasi/login lokal tetap berjalan saat offline.
- Pemisahan Production/Staging disiapkan lewat variabel environment process + template `.env.staging.example`; `.env.local` Production **tidak disentuh**.
- Tidak ada trigger database baru: mekanisme pembuatan profil ada satu saja di kode aplikasi.

## 2. Daftar file yang diubah

| File | Perubahan |
|---|---|
| `src/lib/auth.ts` | `cloudSignIn()` mengembalikan status; `completeCloudAuth()`/`runCloudAuth()`; `register()`/`login()` await cloud; `logout()` membersihkan status; `cloudUpdatePassword()` menyesuaikan tipe hasil |
| `src/lib/sync.ts` | Tipe/status cloud (`setCloudStatus`, `getCloudStatus`, `clearCloudStatus`); `ensureUserProfile()` upsert idempoten via JWT `sub` |
| `src/lib/db.ts` | `markOutboxSynced()` untuk menandai antrean `users` setelah profil dibuat langsung |
| `src/app/ustaz/page.tsx` | Banner status cloud di dashboard |
| `e2e/cloud-registration.spec.ts` | Baru: status cloud gagal, simulasi payload JWT `sub`, dua context terpisah |
| `e2e/smoke.spec.ts` | Satu assertion lama diperbaiki (pencarian username di `<header>`), bukan penghapusan test |
| `.env.staging.example` | Baru: template kosong untuk Staging (tanpa nilai secret) |
| `docs/DEPLOYMENT_GUIDE.md` | Dokumentasi switching Production/Staging + mekanisme profil baru |
| `docs/LOCAL_SETUP_GUIDE.md` | Dokumentasi status cloud dan upsert profil saat register/login |
| `docs/FINAL_REGISTRATION_AND_TWO_ACCOUNT_TEST_REPORT.md` | Laporan ini |

Tidak ada perubahan pada migration SQL yang sudah ada, tidak ada migration baru, tidak ada perubahan skema/RLS.

## 3. Perbaikan registrasi dan login

Sebelum: `auth.ts:223` memanggil `void cloudSignIn(...)`, UI langsung redirect; `signUp()` tanpa session menghasilkan token kosong dan tidak ada profil.

Sesudah:

1. `register()` `src/lib/auth.ts:264` membuat user/kelas lokal dan sesi lokal seperti sebelumnya, lalu `await runCloudAuth(...)` (`:182`) — **PASS** secara lokal.
2. `cloudSignIn()` `auth.ts:98`:
   - `signInWithPassword` terlebih dahulu;
   - jika tidak ada session, `signUp` dengan `emailRedirectTo=/auth/callback`;
   - jika `signUp.error` → status `failed`;
   - jika tetap tanpa session → status `confirm-email` dengan pesan bahwa email belum diverifikasi dan profil belum terbentuk;
   - token hanya disimpan bila username sesi lokal cocok (`storeTokenFor`, `auth.ts:60-65`).
3. `completeCloudAuth()` `auth.ts:151` hanya mengembalikan `connected` setelah `ensureUserProfile()` berhasil; jika gagal → `profile-failed`.
4. `login()` `auth.ts:306` juga await cloud, tetapi kegagalan cloud **tidak memblokir** login lokal — **PASS**.
5. Dashboard `src/app/ustaz/page.tsx:118-127` menampilkan pesan status; logout menghapus status (`auth.ts:323`).

Status: **PASS** (kode + test lokal/simulasi). **NOT TESTED** untuk perilaku cloud nyata tanpa Staging.

## 4. Mekanisme pembuatan `public.users`

`ensureUserProfile()` `src/lib/sync.ts:301`:

- Mengambil `authUserId` dari JWT `sub` (`jwtSubject`, `sync.ts:181-192`), bukan `user.id` lokal IndexedDB.
- SELECT dulu berdasarkan `auth_user_id`; jika baris sudah ada, langsung sukses (tidak menimpa data perangkat lain).
- Jika belum ada, POST/upsert ke `/rest/v1/users` dengan `on_conflict=auth_user_id` dan `resolution=merge-duplicates` (`upsertRow`, `sync.ts:228-252`), payload hanya `auth_user_id`, `username`, `name`. **`password_hash` tidak dikirim.**
- `markOutboxSynced('users', userId)` `src/lib/db.ts:204` menandai item outbox `users` menjadi `synced`, sehingga `syncOutbox()` tidak mengirim ulang profil yang sama.
- Tidak ada trigger DB ditambahkan; migration lama tetap dipakai apa adanya.

Status: **PASS** sebagai mekanisme kode (terbukti lewat test simulasi); **BLOCKED** untuk eksekusi terhadap Supabase Staging nyata.

## 5. Bukti pemetaan `auth_user_id`

- Test simulasi `e2e/cloud-registration.spec.ts:74` menyuntik JWT dengan `sub = 1111…1111` (disamarkan), lalu memverifikasi body POST `/rest/v1/users` mengandung `"auth_user_id":"1111…1111"`, tidak mengandung `password_hash`, dan tidak mengandung ID sesi lokal.
- Migration struktur: FK `users.auth_user_id → auth.users(id)` (`20261203_absensi_ngaji_initial_schema.sql:209-212`), unique index `users_auth_user_id_key` (`:308-309`), `current_ustaz_id()` memetakan `auth.uid()` ke `users.id` (`:388-399`).
- Test PGlite `npm run test:rls` memverifikasi `current_ustaz_id() = A/B` untuk dua UUID berbeda — **simulasi PGlite, bukan cloud**.

Status: **PASS** (kode/struktur/simulasi); **BLOCKED** (runtime Supabase Staging).

## 6. Konfigurasi Production dan Staging tanpa membocorkan secret

Hanya nama variabel yang dipolek: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Nilai tidak ditampilkan.

- `.env.local` yang ada tetap **Production** dan tidak diubah/ditimpa.
- `.env.staging.example` berisi nama variabel dengan nilai kosong; tidak ada kunci service role/`sb_secret_*`.
- Switching: set ketiga variabel sebagai process environment di PowerShell, lalu `npm run build` dan `npm run start` (variabel process menggantikan nilai `.env.local`; `NEXT_PUBLIC_*` di-inline saat build). Di Vercel gunakan Environment Variables per environment.
- `.env*` sudah di-ignore; tidak ada kunci yang masuk source code.

Status: **PASS** (dokumentasi & template). **BLOCKED** untuk membuktikan build/server benar-benar memakai Staging karena kredensial Staging belum tersedia.

## 7. Status migration dan RLS Staging

- File migration yang tersedia: `../supabase/migrations/20261203_absensi_ngaji_initial_schema.sql` dan `20261205_absensi_ngaji_santri_soft_delete.sql`. Tidak diubah, tidak dijalankan ke Production maupun Staging dari environment ini.
- `npm run test:rls` (PGlite, PostgreSQL nyata lokal): **semua assertion PASS** — migrasi idempoten, RLS aktif di 6 tabel, `current_ustaz_id()`/`owns_kelas()`, isolasi lintas-tenant baca/ubah/hapus/insert, anon ditolak, FK, upsert idempoten, soft delete. Ini **simulasi lokal**, bukan RLS cloud.
- Tidak ada project `absensi-ngaji-staging` yang dapat dibuat/dikonfigurasi dari environment ini; tidak ada akses Admin API Supabase.

Status: **BLOCKED** (Staging). **PASS** (simulasi PGlite lokal).

## 8. Identitas pengujian (label A/B)

| Label | Sumber | Identitas | Password/token |
|---|---|---|---|
| A | Context browser lokal terpisah (simulasi) | username lokal `ctx0<stamp>`, UID Supabase **tidak ada** | tidak dicatat |
| B | Context browser lokal terpisah (simulasi) | username lokal `ctx1<stamp>`, UID Supabase **tidak ada** | tidak dicatat |
| Profil (simulasi payload) | JWT buatan test | `sub = 1111…1111` (bukan akun nyata) | tidak dicatat |

Dua akun Supabase Auth nyata: **BLOCKED / NOT TESTED**. Tidak ada UID Auth A/B yang dibuat atau disamarkan karena tidak ada akun sama sekali.

## 9. Hasil uji isolasi data dua akun

- **PASS (lokal/simulasi):** `e2e/cloud-registration.spec.ts:146` memakai dua `BrowserContext` terpisah; A hanya melihat santri A, B hanya melihat santri B.
- **PASS (lokal):** test lama `pergantian akun tidak mencampur antrean` (`e2e/smoke.spec.ts:156`) tetap lolos; `owner_id` mengikuti akun aktif.
- **PASS (simulasi PGlite):** RLS menolak cross-tenant read/update/delete/insert untuk dua UUID.
- **BLOCKED:** isolasi dengan dua sesi Supabase Auth nyata di cloud; belum ada Staging/akun.

## 10. Hasil uji push, pull, dan pemulihan lintas perangkat

- **PASS (lokal):** outbox offline tetap tersimpan; `syncOutbox()` menolak push tanpa token dan saat offline; test `offline: data tetap tersimpan + antrean tidak hilang` lolos.
- **PASS (simulasi):** profil `public.users` di-upsert dari JWT `sub`; antrean `users` ditandai `synced`, tidak duplikat.
- **BLOCKED / NOT TESTED:** push/pull ke Supabase Staging nyata, retry jaringan nyata, konflik dua perangkat, pemulihan data saat login ulang di browser/perangkat lain, dan duplikasi setelah sinkronisasi berulang di cloud. Tidak ada klaim keberhasilan cloud.

## 11. Hasil TypeScript, ESLint, build, dan Playwright

| Pemeriksaan | Hasil |
|---|---|
| `npx tsc --noEmit` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run build` | **PASS** (Next.js 16.5.0, 16 route) |
| `npm test` | **PASS 12/12** (8 test lama + test grafik + 3 test baru) |
| `npm run test:rls` | **PASS** (semua assertion PGlite) |
| Test cloud Staging dengan akun nyata | **BLOCKED / NOT TESTED** |

Catatan: satu assertion test lama diperbaiki menjadi `page.locator('header').getByText(username)` karena setelah perubahan timing render muncul dua elemen yang cocok; ini memperketat locator, bukan melemahkan test.

## 12. Kendala yang membutuhkan tindakan manual pengguna

1. Buat project Supabase terpisah bernama `absensi-ngaji-staging`; jangan pakai project Production yang sudah ada.
2. Terapkan kedua migration di Staging via SQL Editor/CLI (`20261203...` lalu `20261205...`), lalu verifikasi `pg_tables.rowsecurity` dan `pg_policies`.
3. Atur autentikasi Staging: matikan **Confirm email** untuk email sintetis `@ustaz.absensi-ngaji.app`, **atau** sediakan dua email uji yang benar-benar bisa menerima verifikasi. Set `Site URL` dan Redirect URLs termasuk `http://localhost:3000/auth/callback` untuk pengujian lokal.
4. Berikan URL Staging + publishable/anon key **melalui environment process** (atau `.env.staging.local` yang tidak di-commit). Jangan pernah memberikan service role key ke frontend/repo.
5. Sediakan dua username dan kode kelas yang berbeda (keduanya punya constraint unik global: `users.username`, `kelas.kode_kelas`), lalu ulangi D.1–D.13 dengan dua sesi nyata dan jalankan Uji RLS cloud menggunakan dua UID Auth asli.
6. Setelah itu, lakukan verifikasi push/pull, retry, idempotensi, konflik, dan pemulihan lintas browser/perangkat pada Staging.

## 13. Kesimpulan kesiapan aplikasi

- **Registrasi/login offline-first + status cloud: PASS** (kode, build, dan test lokal/simulasi).
- **Pembuatan profil `public.users` via JWT `sub`: PASS pada level kode/simulasi; BLOCKED pada level cloud.**
- **Dua akun Supabase Staging, RLS cloud, sinkronisasi cloud, dan pemulihan lintas perangkat: BLOCKED / NOT TESTED.**
- Kriteria "selesai" **belum terpenuhi**: prasyarat manual Staging belum disediakan, sehingga tidak ada bukti nyata bahwa dua ustaz dapat memakai aplikasi dengan data terisolasi dan tersinkronisasi di cloud.
- Aplikasi tetap aman digunakan secara lokal/offline; Production tidak disentuh sama sekali dalam pekerjaan ini.
