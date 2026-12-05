# Audit Registrasi & Autentikasi Supabase — Absensi Ngaji Web

Jenis: **AUDIT ONLY**. Tidak ada kode, migrasi, konfigurasi, atau data yang diubah. Tidak ada SQL yang dijalankan, tidak ada akun/data uji dibuat, tidak ada akses ke proyek Supabase produksi, tidak ada secret/password/token yang ditampilkan.

Sumber bukti: kode di `web/src/`, tiga file SQL di `../supabase/`, dan dokumentasi di `web/docs/` serta `.env.example`.

Status: **PASS** = sesuai bukti kode/sql · **FAIL** = tidak sesuai/ada kelemahan nyata · **BLOCKED** = tidak dapat diverifikasi tanpa akses/konfigurasi · **NOT FOUND** = tidak ditemukan di seluruh file yang diperiksa.

## Ringkasan status

| Pertanyaan audit | Status | Bukti singkat |
|---|---|---|
| 1. Alur registrasi UI → Supabase Auth | PASS (kode) / FAIL (keandalan) | `register/page.tsx:30-45` → `auth.ts:187-227` → `cloudSignIn` di `auth.ts:223` dipanggil fire-and-forget |
| 2. Alur login & identitas pengguna | PASS (lokal) / BLOCKED (cloud runtime) | `login/page.tsx:21-33`, `auth.ts:229-240`, `auth.ts:162-181` |
| 3. Trigger/function otomatis buat `public.users` | **NOT FOUND** | Tidak ada `create trigger` / `on auth.users` di ketiga file SQL; hanya `current_ustaz_id()` dan `owns_kelas()` |
| 4. Kode aplikasi membuat profil `public.users` | **FAIL untuk "otomatis saat registrasi"**; PASS sebagai jalur manual | `db.ts:213-227` meng-antrikan `users`; `sync.ts:312-332` upsert saat tombol Sinkron |
| 5. `auth_user_id` ↔ `auth.users.id` | PASS (struktur/kode) / BLOCKED (runtime cloud) | FK `migration:209-212`, unique `migration:308-309`, JWT `sub` `sync.ts:181-192,328` |
| 6. `current_ustaz_id()` memetakan identitas benar | PASS (logika SQL) | `migration:388-419`; memakai `users.auth_user_id = auth.uid()` |
| 7. Risiko akun Auth tanpa profil `public.users` | **FAIL (risiko nyata)** | Tidak ada trigger; token bisa NULL; sinkronisasi menolak push tanpa token (`sync.ts:568-577`) |
| 8. Registrasi butuh konfirmasi email | **BLOCKED (remote)**; dokumen menyatakan harus dimatikan | `.env.example:26-27`, `DEPLOYMENT_GUIDE.md:155-157` |
| 9. RLS & INSERT/SELECT profil | PASS (migrasi) | `migration:462-471`, `549-565` |

## 1. Alur registrasi yang ditemukan

1. `src/app/register/page.tsx:71-131` mengumpulkan `username`, `password`, `name`, `kodeKelas`, `namaKelas`. Validasi minimal 6 karakter password di `register/page.tsx:33-36`.
2. `onSubmit` memanggil `register(form)` (`register/page.tsx:39`) melalui `AuthContext` (`AuthContext.tsx:73-76`), lalu langsung `router.replace('/ustaz')` (`register/page.tsx:40`) tanpa menunggu hasil cloud.
3. `register()` di `src/lib/auth.ts:187-227`:
   - menormalkan username, mengecek duplikat lokal (`:188-198`);
   - membuat `userId` dan `kelasId` lokal dengan `uuid()` (`:200-201`), hash password lokal (`:202`);
   - `saveUser(...)` ke IndexedDB (`:205-212`) dan `saveKelas(...)` dengan `ustaz_id = userId` lokal (`:214-220`);
   - menulis sesi lokal `localStorage["absensi_ngaji_session_v1"]` (`:222`);
   - **memanggil `void cloudSignIn(username, input.password)` tanpa `await`** (`:223`);
   - `buildUstaz()` hanya membaca IndexedDB (`:162-175`, dipanggil `:224`).
4. `cloudSignIn()` (`auth.ts:74-111`):
   - email cloud dibuat deterministik dari username: `cloudEmailForUsername()` di `sync.ts:45-59` (akhir `@ustaz.absensi-ngaji.app`, atau username ber-@ dipakai apa adanya);
   - `supabase.auth.signInWithPassword({email, password})` (`:85`); jika ada `session`, token disimpan (`:86-88`);
   - jika tidak ada session, `supabase.auth.signUp({email, password, options:{emailRedirectTo: origin + '/auth/callback'}})` (`:90-92`);
   - jika `signUp` mengembalikan session → token disimpan (`:97-99`); jika tidak, dicoba `signInWithPassword` lagi (`:101-104`); jika tetap gagal, token dihapus (`:105-106`).
5. Token hanya disimpan bila username sesi lokal sama dengan username yang Login/Register: `storeTokenFor()` `auth.ts:60-65` → `setCloudToken()` `sync.ts:119-129`.
6. Klien Supabase memakai URL + publishable/anon key `NEXT_PUBLIC_*` (`src/utils/supabase/client.ts:3-12`); tidak ada service role key di kode frontend.

**Status alur registrasi:** PASS sebagai alur lokal/offline-first; **FAIL** sebagai jaminan "akun otomatis memiliki profil cloud", karena langkah cloud bersifat best-effort, tanpa `await`, tanpa notifikasi ke UI, dan bergantung pada sesi Auth yang belum tentu terbentuk.

## 2. Alur login dan pengambilan identitas pengguna

- UI login `src/app/login/page.tsx:21-33` memanggil `login(username, password)` (`AuthContext.tsx:68-71`).
- `login()` `auth.ts:229-240`: mencari user di IndexedDB, membandingkan hash SHA-256 lokal (`auth.ts:44-58`), menulis sesi lokal **memakai `user.id` lokal, bukan UID Supabase** (`:235`), lalu `void cloudSignIn(...)` (`:236`).
- Identitas tampilan (`Ustaz`) dibangun hanya dari IndexedDB: `buildUstaz()` `auth.ts:162-175`; `getCurrentUstaz()` `auth.ts:177-181`; tidak ada `auth.getUser()` di jalur ini.
- `src/proxy.ts` menyegarkan sesi SSR Supabase dari cookie, tetapi tidak mengunci route `/ustaz` dan tidak menentukan identitas aplikasi.
- Sesi cloud dipakai ulang hanya jika email sesi Supabase sama dengan `cloudEmailForUsername(username lokal)` — `getAccessToken()` `sync.ts:136-161` (`:146-150`); fallback token lama juga harus memiliki owner yang sama (`:157-160`).
- `jwtSubject()` `sync.ts:181-192` mengambil `sub` dari JWT; inilah yang dipakai sebagai `auth_user_id` saat push.

**Status:** PASS untuk identitas lokal/offline; **BLOCKED** untuk verifikasi identitas cloud runtime (tidak ada akun uji dan tidak mengakses produksi).

## 3 & 4. Mekanisme pembuatan `public.users`

### Trigger/function database

**NOT FOUND.** Pencarian pada seluruh file SQL yang ada hanya menemukan tiga file:

- `../supabase/migrations/20261203_absensi_ngaji_initial_schema.sql`
- `../supabase/migrations/20261205_absensi_ngaji_santri_soft_delete.sql`
- `../supabase/20261202_ustaz_only_migration.sql` (ditandai "LEGACY / JANGAN DIJALANKAN" di baris 2-7)

Tidak ada `create trigger`, `create trigger function`, `after/before insert on`, atau `on auth.users` di ketiga file tersebut. Function yang ada hanya:

- `public.current_ustaz_id()` — `migration:388-399`
- `public.owns_kelas(integer)` — `migration:401-414`

Keduanya **hanya membaca** (`select`/`exists`), bukan membuat profil. Migration soft-delete `20261205...:16-19` hanya menambah kolom `deleted_at` dan menyatakan RLS tidak berubah (`:13`).

### Jalur dari kode aplikasi

Ada jalur, tetapi **tidak otomatis terjadi saat registrasi**:

1. `saveUser()` `db.ts:213-227` menyimpan user ke IndexedDB **dan** menambah item outbox `entity_type: 'users'` dengan `owner_id = user.id` (`:215-226`).
2. `syncOutbox()` `sync.ts:524-617` hanya berjalan saat tombol **Sinkron** ditekan (bukan saat register/login). Ia menolak push bila: Supabase belum dikonfigurasi (`:533-543`), tidak ada sesi (`:544-554`), offline (`:556-567`), **tidak ada access token (`:568-577`)**, atau JWT tidak punya `sub` (`:580-591`).
3. Jika lolos, `pushEntity()` `sync.ts:431-438` memverifikasi payload milik pemilik antrean lalu memanggil `upsertUser()`.
4. `upsertUser()` `sync.ts:312-332` melakukan POST/upsert ke `/rest/v1/users` dengan `auth_user_id = authUserId` (JWT `sub`) dan `on_conflict=auth_user_id` lewat `upsertRow()` (`sync.ts:228-252`).

**Status:** **FAIL** untuk klaim "pembuatan akun otomatis membuat dan menghubungkan data ke `public.users`". **PASS** untuk keberadaan mekanisme upsert profil yang benar, tetapi mekanisme itu baru berjalan setelah sinkronisasi manual dengan token cloud valid.

## 5. Status hubungan `auth.users` ↔ `public.users`

- Kolom `users.auth_user_id uuid` didefinisikan di `migration:28-38`, ditambahkan jika belum ada di `:40`.
- FK: `users.auth_user_id references auth.users(id) on delete set null` — `migration:209-212`.
- Unique index `users_auth_user_id_key` — `migration:308-309`; juga `users_client_id_key` `:311-312`.
- `users.username` bersifat `unique not null` secara global — `migration:32` (dua Ustaz tidak boleh memakai username sama di cloud).
- `kelas.kode_kelas` juga `unique not null` — `migration:48`.
- Nilai `auth_user_id` yang dikirim aplikasi berasal dari JWT `sub` (`sync.ts:181-192`, `:328`), bukan dari ID lokal dan bukan dari perbandingan string.
- `current_ustaz_id()` `migration:388-399` mengembalikan `users.id` (SERIAL) untuk `auth.uid()` (UUID), dan `owns_kelas()` `migration:401-414` memakainya. `security definer` + `search_path` pinned + grant hanya untuk `authenticated` (`:416-419`).

**Status:** PASS untuk struktur dan logika kode. **BLOCKED** untuk pembuktian runtime di cloud (baris profil nyata, `auth.uid()` nyata, dua akun belum dibuat; tidak mengakses produksi).

## 6. Status konfirmasi email

- Tidak ada pengaturan "Confirm email" di kode atau migration — pengaturan tersebut berada di dashboard Supabase.
- Dokumentasi proyek secara konsisten mensyaratkan **Confirm email dimatikan**: `.env.example:26-27`, `docs/DEPLOYMENT_GUIDE.md:155-157`, `docs/LOCAL_SETUP_GUIDE.md:62-63`, `docs/SUPABASE_FINAL_VERIFICATION_REPORT.md:38,44`.
- Alasan: username non-email dipetakan ke email sintetis `@ustaz.absensi-ngaji.app` (`sync.ts:50-59`) yang tidak bisa menerima email verifikasi.
- `src/app/auth/callback/route.ts:13-31` menukar `code` PKCE via `exchangeCodeForSession` (`:25`) dan redirect internal-safe (`:19`); ini penanganan tambahan, bukan pengganti konfigurasi.
- Jika konfirmasi email aktif, `signUp()` mengembalikan user tetapi **tanpa session**; `cloudSignIn()` lalu mencoba `signInWithPassword` lagi (`auth.ts:101-104`) dan gagal, sehingga token kosong dan `public.users` tidak pernah dibuat.
- Catatan sekunder (bukan hasil audit ini): `docs/REVISION_CHART_AND_TWO_ACCOUNT_TEST_REPORT.md:86` merekam pengamatan read-only sebelumnya `mailer_autoconfirm=false` (konfirmasi wajib) pada proyek yang terkonfigurasi. Status konfigurasi remote **tidak diverifikasi ulang** dalam audit ini.

**Status:** **BLOCKED** (konfigurasi remote tidak dapat dicek tanpa akses; produksi tidak disentuh). Dokumentasi menunjukkan prasyarat yang belum terpenuhi.

## 7. RLS dan kebijakan INSERT/SELECT profil

`migration:425-430` mengaktifkan RLS pada enam tabel. Kebijakan `users` (`migration:462-471`):

- `ustaz_can_read_own_profile` — `for select using (auth_user_id = auth.uid())` (`:463-464`)
- `ustaz_can_insert_own_profile` — `for insert with check (auth_user_id = auth.uid())` (`:466-467`)
- `ustaz_can_update_own_profile` — `using` dan `with check` keduanya `auth_user_id = auth.uid()` (`:469-471`)
- Tidak ada policy DELETE untuk `users` (profil tidak dihapus dari klien).

Grant (`migration:549-565`): `anon` dicabut semua hak (`:549-551`); `authenticated` mendapat CRUD pada tabel data (`:553-554`); pada `users` hanya kolom tertentu yang dapat di-SELECT/INSERT/UPDATE (`:557-563`), termasuk `auth_user_id`, `client_id`, `username`, `name`, `kelas_id`, `created_at`. `password_hash` tidak termasuk grant SELECT/INSERT/UPDATE.

Policy kelas memakai `current_ustaz_id()` (`:473-485`); policy santri/absensi/hafalan/target memakai `owns_kelas(kelas_id)` (`:487-541`). Tidak ada `using (true)`.

**Status:** PASS pada level migrasi. Catatan: RLS mengizinkan insert profil hanya jika `auth_user_id = auth.uid()` — ini **selaras** dengan nilai yang dikirim `upsertUser()`, tetapi tetap mengharuskan sesi Auth valid. Pemeriksaan RLS runtime di cloud tetap **BLOCKED**.

## 8. Temuan masalah

| ID | Temuan | Status | Dampak |
|---|---|---|---|
| F1 | Tidak ada trigger/function DB yang membuat `public.users` saat `auth.users` diberi baris baru | **FAIL / NOT FOUND** | Akun Auth bisa ada tanpa profil; `current_ustaz_id()` mengembalikan NULL dan semua policy berbasis kelas menolak |
| F2 | Registrasi UI langsung redirect ke `/ustaz` setelah `void cloudSignIn(...)` (`auth.ts:223`, `register/page.tsx:40`) | **FAIL** | Pengguna mengira akun cloud berhasil, padahal profil bisa tidak pernah terbentuk; tidak ada error/indikator |
| F3 | Jika Confirm email aktif, `signUp` tidak menghasilkan session dan retry login gagal (`auth.ts:97-106`) | **FAIL (remote status BLOCKED)** | Token NULL → `syncOutbox()` menolak push (`sync.ts:568-577`) → `public.users` tidak dibuat |
| F4 | Proses pembuatan profil hanya terjadi lewat tombol Sinkron manual (`sync.ts:524-617`) | **FAIL untuk "otomatis"** | Tanpa klik Sinkron, tidak ada baris `public.users` walaupun akun Auth valid |
| F5 | `getAccessToken()` menolak token jika email sesi Supabase tidak sama persis dengan email sintetis dari username lokal (`sync.ts:146-150`) | PASS sebagai pengaman / risiko operasional | Token valid bisa diabaikan, membuat sinkronisasi gagal tanpa pesan yang jelas |
| F6 | `users.username` dan `kelas.kode_kelas` unik secara global (`migration:32,48`) | PASS (desain) | Dua akun uji harus memakai username dan kode kelas berbeda |
| F7 | `auth_user_id` nullable (`migration:30`); unique index mengizinkan beberapa NULL (`migration:308-309`) | PASS (RLS tidak membocorkan) + risiko operasional | Baris profil tanpa `auth_user_id` tidak terlihat oleh pengguna mana pun; profil menjadi "yatim" |
| F8 | Tidak ada policy DELETE pada `users` (`migration:462-471`) | PASS (by design) | Profil tidak dapat dihapus dari klien; konsisten dengan perlindungan riwayat |

## 9. Kesimpulan: apakah aman membuat dua akun pengujian

**BLOCKED — belum aman.**

- Tidak ada STAGING yang dikonfigurasi; hanya satu proyek Supabase bertipe produksi yang tercatat di dokumentasi, dan audit ini tidak mengaksesnya.
- Tidak ada kunci Admin/Service Role yang sah di environment; pembuatan akun lewat Admin API tidak memungkinkan.
- Registrasi via UI dengan email sintetis tidak akan menghasilkan sesi cloud bila Confirm email aktif; kode/migrasi tidak memiliki trigger cadangan untuk membuat profil.
- Karena itu, dua akun yang dibuat saat ini berisiko hanya menjadi baris `auth.users` tanpa baris `public.users` — hasil pengujian isolasi/sinkronisasi tidak dapat dianggap valid.
- Jika tetap dibuat di produksi, itu melanggar batasan audit ini. Gunakan STAGING setelah prasyarat di bawah terpenuhi.

Status pembuatan dua akun Supabase: **NOT TESTED / BLOCKED**. Tidak ada akun, UID, token, atau data uji yang dibuat dalam audit ini.

## 10. Langkah berikutnya yang direkomendasikan

1. Siapkan proyek Supabase **STAGING** terpisah; jangan pakai produksi untuk akun uji. Terapkan `20261203_absensi_ngaji_initial_schema.sql` lalu `20261205_absensi_ngaji_santri_soft_delete.sql`.
2. Di STAGING, matikan **Confirm email** (atau sediakan inbox email uji yang bisa diverifikasi dan daftarkan `Site URL` + redirect `/auth/callback`).
3. Tambahkan mekanisme pembuatan profil yang **atomik dan otomatis** — misalnya migration baru berisi trigger `after insert on auth.users` yang melakukan `insert into public.users (auth_user_id, username, name, client_id)` dengan nilai dari `new.raw_user_meta_data`/email (idempoten: `on conflict (auth_user_id) do nothing`). Alternatif: tunggu sesi cloud secara eksplisit di `register()` dan lakukan upsert profil sebelum redirect. **Catatan: rekomendasi ini belum diterapkan karena audit-only.**
4. Tampilkan status cloud di UI registrasi/login (mis. "profil cloud belum tersinkron") agar kegagalan tidak disamarkan oleh keberhasilan lokal.
5. Uji dengan dua akun STAGING: verifikasi dua UID `auth.users` berbeda, dua baris `public.users` dengan `auth_user_id` berbeda, `current_ustaz_id()` mengembalikan `users.id` masing-masing, RLS lintas-tenant ditolak, lalu push/pull/sinkronisasi dan pemulihan lintas perangkat.
6. Pastikan username dan kode kelas kedua akun berbeda (constraint global unik).
7. Simpan bukti RLS cloud (`pg_policies`, `pg_tables.rowsecurity`) dan hasil uji dua sesi; jangan mencatat token/secret.

## File/bukti yang diperiksa

- `web/src/app/register/page.tsx`, `web/src/app/login/page.tsx`, `web/src/app/auth/callback/route.ts`
- `web/src/lib/auth.ts`, `web/src/lib/AuthContext.tsx`, `web/src/lib/db.ts`, `web/src/lib/sync.ts`, `web/src/lib/types.ts`
- `web/src/utils/supabase/client.ts`, `web/.env.example`
- `../supabase/migrations/20261203_absensi_ngaji_initial_schema.sql`
- `../supabase/migrations/20261205_absensi_ngaji_santri_soft_delete.sql`
- `../supabase/20261202_ustaz_only_migration.sql` (legacy, tidak dijalankan)
- `web/docs/DEPLOYMENT_GUIDE.md`, `web/docs/LOCAL_SETUP_GUIDE.md`, `web/docs/SUPABASE_FINAL_VERIFICATION_REPORT.md`, `web/docs/REVISION_CHART_AND_TWO_ACCOUNT_TEST_REPORT.md`
