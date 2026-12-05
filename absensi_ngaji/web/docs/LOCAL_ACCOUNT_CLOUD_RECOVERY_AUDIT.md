# Audit & Uji Pemulihan Akun Lokal ke Supabase Staging

Proyek: `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web`

Tidak ada perubahan pada akun `ustad_emil`, IndexedDB pengguna, Production, RLS, skema, atau konfigurasi environment. Tidak ada password hash, token, API key, atau secret yang ditampilkan. Pengujian cloud memakai **dua akun uji unik di Staging** (`recovera<stamp>` dan `recoverb<stamp>`), bukan akun pengguna.

Status: **PASS** = diuji dengan bukti · **FAIL** = diuji dan gagal · **BLOCKED** = terhalang · **NOT TESTED** = belum diuji.

## 1. Ringkasan

Kode yang ada sudah menyediakan jalur pemulihan yang aman: **logout lalu login lagi dengan username dan password lokal yang benar** memicu `runCloudAuth`, membuat akun Supabase Auth jika belum ada, lalu membuat/upsert `public.users` dengan `auth_user_id` = JWT `sub`. Tidak diperlukan perbaikan kode produksi. Satu-satunya perubahan adalah penambahan test regresi nyata terhadap Staging.

Akun `ustad_emil` sendiri **tidak disentuh**, jadi keberhasilan pemulihan pada akun tersebut **NOT TESTED**; hasil di bawah membuktikan mekanismenya pada akun uji dengan kondisi awal yang setara (akun lokal ada, akun cloud belum ada).

## 2. File yang diperiksa

| File | Baris | Temuan |
|---|---|---|
| `src/lib/auth.ts` | 306-321 | `login()` mencari user di IndexedDB, verifikasi hash lokal, menulis sesi lokal dengan `user.id`, lalu `await runCloudAuth(...)` |
| `src/lib/auth.ts` | 98-145 | `cloudSignIn()`: `signInWithPassword` → jika gagal `signUp` → jika tanpa session retry → status `connected`/`confirm-email`/`failed`; token disimpan hanya jika username sesi cocok |
| `src/lib/auth.ts` | 151-188 | `completeCloudAuth()`/`runCloudAuth()`: hanya `connected` setelah `ensureUserProfile()` berhasil; outbox `users` ditandai selesai |
| `src/lib/sync.ts` | 301-337 | `ensureUserProfile()`: SELECT by `auth_user_id`, upsert `users` dengan `auth_user_id` = JWT `sub`, tanpa `password_hash`, tidak menimpa profil yang ada |
| `src/lib/sync.ts` | 360-417 | `loadContext()` memetakan `auth.uid()` → `users.id` (serial cloud) → `kelas.id`; `upsertUser()`/`upsertKelas()` memakai ID cloud, bukan ID lokal |
| `src/lib/db.ts` | 33-34,57 | IndexedDB `absensi_ngaji_db` v2, store `users` keyPath `username` |
| `src/lib/db.ts` | 234-247 | `saveUser()` menyimpan user lokal dan men-antrikan `users` dengan `owner_id = user.id` |
| `src/lib/db.ts` | 204-222 | `markOutboxSynced()` menandai antrean agar profil tidak dikirim dua kali |
| `src/lib/sync.ts` | 609-773,1049-1071 | `syncOutbox()` push per-owner dengan urutan users→kelas→…; `syncNow()` = push lalu pull |
| `public/sw.js` | 1-16 | Cache hanya app shell; data pengguna di IndexedDB, bukan Cache Storage |

Tidak ada mekanisme login cloud yang menggantikan identitas lokal; ID lokal (`user.id`, `kelas_id`) tetap dipakai untuk IndexedDB dan `owner_id`, sedangkan cloud memakai `users.id` SERIAL + `auth_user_id` UUID.

## 3. Jalur pemulihan yang dibuktikan

1. Akun lokal ada di `users` IndexedDB dengan username, nama, hash password, `kelas_id`, `created_at`.
2. Pengguna **logout** lalu **login** dengan username + password lokal yang benar.
3. `login()` (`auth.ts:306`) memverifikasi hash lokal — login lokal tetap berhasil walau cloud belum ada.
4. `runCloudAuth()` (`auth.ts:313`, `:182`) → `cloudSignIn()`:
   - `signInWithPassword` dengan email sintetis deterministik;
   - jika belum ada akun Auth, `signUp` (Confirm Email Staging sudah dinonaktifkan) menghasilkan session;
   - token disimpan dengan `owner` = username sesi lokal.
5. `completeCloudAuth()` → `ensureUserProfile()` membuat `public.users` dengan `auth_user_id` = JWT `sub`; profil yang sudah ada tidak ditimpa; `password_hash` tidak dikirim.
6. Antrean `users` ditandai `synced`; tombol **Sinkron** mendorong kelas/santri/absensi/hafalan/target dan melakukan pull idempoten.

Status: **PASS** (dibuktikan dengan akun uji Staging).

## 4. File yang diubah

Hanya `e2e/local-account-recovery.spec.ts` (baru): pengujian pemulihan dengan dua akun uji dan Staging nyata. Tidak ada perubahan kode aplikasi, migration, RLS, UI, atau environment.

## 5. Hasil pengujian nyata di Staging

| Pemeriksaan | Status | Bukti |
|---|---|---|
| Akun uji A dibuat **hanya lokal** (semua request Supabase diblokir) | PASS | Outbox memiliki item `users` berstatus `pending`; tidak ada akun cloud yang dibuat pada fase ini |
| Data santri, absensi, hafalan, target dibuat saat lokal | PASS | UI menyimpan data; outbox berisi entity terkait |
| Logout → jaringan dibuka → login dengan password lokal yang sama | PASS | `runCloudAuth` berhasil; status `connected` |
| Permintaan Auth/REST hanya ke host Staging | PASS | `sawStagingHost: true`, `sawProductionHost: false` (perbandingan boolean, tanpa mencetak URL) |
| Profil `public.users` terbentuk | PASS | REST dengan token A mengembalikan tepat 1 baris; `username` cocok; `auth_user_id` = JWT `sub` |
| `current_ustaz_id()` sesuai profil | PASS | RPC cloud mengembalikan `users.id` yang sama dengan baris profil |
| ID lokal tidak berubah | PASS | `session.userId` dan `kelasId` sebelum = sesudah login |
| Outbox `users` tidak dikirim dua kali | PASS | Status `synced` setelah profil dibuat; jumlah item outbox sebelum = sesudah Sinkron |
| Sinkronisasi push/pull | PASS | Pesan "Sinkronisasi selesai"; tidak ada item `pending`/`failed` milik akun A |
| Tidak ada duplikasi/kehilangan data lokal | PASS | Jumlah users/santri/absensi/hafalan/target sebelum = sesudah sinkronisasi |
| Akun uji B di context terpisah | PASS | Akun cloud aktif + profil tersinkron; data B tidak muncul di A |
| Isolasi RLS cloud (bukan PGlite) | PASS | Token A tidak melihat `kelas` B; token B melihat 1 `kelas` miliknya; anon ditolak (401/403) |
| Regresi seluruh test | PASS | `npx tsc --noEmit` PASS; `npm run lint` PASS; Playwright **13/13 PASS** |
| `.env.local` Production tidak berubah | PASS | Hash SHA-256 identik sebelum/sesudah |
| Build/start memakai Staging | PASS | Penanda `.next/absensi-env = staging`; server dihentikan setelah uji |

Test dijalankan terhadap server Staging yang dimulai via `scripts/run-with-env.ps1 -Environment staging`. `playwright.config.ts` menggunakan `reuseExistingServer: true`, sehingga seluruh suite memakai server Staging yang sama.

## 6. Keterkaitan ID dan risiko duplikasi

- ID lokal `user.id` (UUID IndexedDB) **tidak pernah** dipakai sebagai `auth_user_id` cloud. `ensureUserProfile` memakai JWT `sub` (`sync.ts:307,323`).
- `kelas.ustaz_id` di cloud merujuk `users.id` SERIAL hasil `loadContext()` (`sync.ts:370,378,439`), bukan ID lokal.
- `client_id` lokal dipakai untuk pencocokan santri/hafalan/target; upsert memakai `on_conflict` + `resolution=merge-duplicates`, sehingga pengulangan sinkronisasi tidak menambah baris.
- `current_ustaz_id()` memetakan `auth.uid()` → `users.auth_user_id` → `users.id`; ini dibuktikan di cloud dengan RPC pada akun uji.
- Profil yang sudah ada tidak ditimpa oleh `ensureUserProfile` (SELECT lebih dulu), sehingga login ulang tidak membuat akun cloud duplikat.

Status: **PASS**.

## 7. Batasan dan hal yang belum diuji

| Hal | Status | Catatan |
|---|---|---|
| Pemulihan langsung pada akun `ustad_emil` | **NOT TESTED** | Akun pengguna tidak disentuh sesuai aturan; prosedurnya sama dengan akun uji |
| Pemulihan perangkat baru tanpa IndexedDB | **NOT TESTED** | Arsitektur offline-first menjadikan IndexedDB otoritatif; perangkat baru perlu akun lokal dibuat/dipulihkan lebih dulu |
| Password lokal berbeda dari password Auth cloud | **NOT TESTED** | Jika Auth sudah ada dengan password berbeda, `signUp` gagal dan status menjadi `failed`; perlu reset password cloud |
| Username sudah dipakai UID cloud lain | **NOT TESTED** | `users.username` unik global; benturan menghasilkan status `profile-failed` |
| Perubahan Production | **TIDAK DILAKUKAN** | Hash environment Production identik; tidak ada akun/data di Production |

## 8. Prosedur aman untuk `ustad_emil` (belum dijalankan)

1. Pastikan server berjalan dengan environment Staging.
2. Di browser yang menyimpan akun lokal `ustad_emil`, **Keluar**, lalu **Masuk** lagi dengan username dan password lokal yang benar.
3. Jika banner `Akun cloud aktif dan profil tersinkron.` muncul, klik **Sinkron** sekali.
4. Jika muncul `Registrasi cloud gagal...`, periksa apakah akun Auth dengan email sintetis sudah ada dengan password berbeda; jangan menghapus data lokal.
5. Jika muncul `Login Supabase berhasil tetapi profil cloud gagal dibuat...`, periksa benturan `username` di Staging.

Tidak ada penghapusan IndexedDB, reset akun, atau perubahan data lama yang disarankan.

## 9. Kesimpulan

Mekanisme pemulihan akun lokal lama ke Supabase Staging **PASS** pada level kode dan pengujian nyata dengan akun uji: login lokal tetap berfungsi, akun Auth/Profil cloud terbentuk aman, ID terpetakan benar, sinkronisasi idempoten, data tidak hilang/duplikat, dan isolasi RLS cloud terbukti. Tidak ada perbaikan kode produksi yang diperlukan; perubahan terbatas pada test regresi. Penerapan pada akun `ustad_emil` tetap **NOT TESTED** karena akun tersebut tidak boleh diubah dalam audit ini.
