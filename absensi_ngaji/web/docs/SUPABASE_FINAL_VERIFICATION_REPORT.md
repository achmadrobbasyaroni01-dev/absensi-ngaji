# Supabase — Laporan Verifikasi Akhir (Absensi Ngaji Web)

**Tanggal:** 2026-12-04
**Lokasi app:** `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web`
**Migration:** `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\supabase\migrations\20261203_absensi_ngaji_initial_schema.sql`
**Status format:** `PASS` / `FAIL` / `BLOCKED` / `NOT TESTED`

> **Kesimpulan jujur:** keamanan multi-tenant **BELUM dapat diklaim terverifikasi**
> secara runtime. Struktur RLS/migration **ditinjau statis** (PASS-struktur), tetapi
> `public.users` di remote mengembalikan **404 `PGRST205`** (migration **belum
> dijalankan**), tidak ada akses admin Supabase/CLI/psql/service role di environment
> ini, dan pengujian **dua akun nyata** tidak dapat dilakukan. Sinkronisasi nyata
> = **BLOCKED**. Aplikasi tetap **berfungsi penuh lokal/offline** tanpa Supabase.

---

## 1. Konfigurasi

| Item | Status | Keterangan |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | PASS | disetel di `.env.local` (tidak di-commit; nilai tidak dicetak) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | PASS | `sb_publishable_*`; **bukan** service role |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | PASS | alias opsional → publishable |
| Service role key di frontend | PASS | **tidak ada**; scan repo + `.next` bersih; `sb_secret_*` tidak dipakai |
| `.env*` di-commit | PASS | `.gitignore .env*`; `.env.local` tidak tracked |
| localhost di konfigurasi produksi | PASS | tidak ada hardcode localhost di `src/`; `next.config.ts` tanpa URL |
| Koneksi remote | PASS | remote Supabase **terjangkau** (auth/rest merespons); tabel app **404** karena belum migration |

**Tidak ada kredensial yang dicetak/dikomit.**

---

## 2. Auth

| Item | Status | Keterangan |
|---|---|---|
| Supabase Auth (email+password) | PASS (kode) / BLOCKED (remote) | `cloudSignIn` signIn + `signUp` sintetis; token disimpan `localStorage` + `owner`; dipakai hanya bila pemilik==sesi; login lokal tidak diblokir |
| Email sintetis | PASS | `cloudEmailForUsername` deterministik `@ustaz.absensi-ngaji.app`; **perlu disable “Confirm email”** (manual) atau username=email |
| Sesi cocok akun | PASS | `sessionEmail === cloudEmailForUsername(localUser)`; token owner==sesi; `storeTokenFor` memeriksa sesi; `clearTokenFor`/`cloudSignOut` membersihkan |
| `auth.uid()` mapping | PASS (struktur) | `users.auth_user_id UUID` FK → `auth.users(id)`; UNIQUE; **tidak** membandingkan `serial` dengan `auth.uid()`; push mengisi `auth_user_id=auth.uid()`; verifikasi runtime BLOCKED |
| Logout | PASS | `logout` membersihkan sesi + token + `supabase.auth.signOut()`; data IndexedDB tetap (offline); antrean per akun tidak bocor |
| Callback | PASS | `GET /auth/callback` `exchangeCodeForSession` (PKCE), redirect internal-safe; `emailRedirectTo` origin `/auth/callback` |
| `/supabase-test` | PASS (lokal) | memeriksa konfigurasi + `auth.getUser()` + akses `users`; remote schema → BLOCKED sampai migration; halaman tidak di-cache SW |
| Confirm email | NOT TESTED / manual | remote tidak dapat diatur dari sini |

### 2a. Verifikasi RLS nyata di PostgreSQL lokal (`npm run test:rls`)

`scripts/verify-rls.mjs` memakai **@electric-sql/pglite** (PostgreSQL WASM nyata,
**bukan mock**, **bukan** klaim Supabase cloud). Menjalankan **migration sebenarnya**
(`20261203...`) + migration santri soft-delete + stub `auth.uid()` + role
`anon`/`authenticated`, lalu menguji **dua akun Ustaz berbeda** (`auth_user_id`
UUID A vs B). **`ALL CHECKS PASSED`.** (Catatan: baris `create extension pgcrypto`
di-strip di harness karena PGlite tidak menyertakannya; schema tidak memakai fungsi
pgcrypto; Supabase nyata punya pgcrypto.)

Hasil (PASS): migration apply + idempoten; 6 tabel dibuat; RLS aktif; `current_ustaz_id()`
+ `owns_kelas`; `users.auth_user_id` + UNIQUE; `current_ustaz_id()`=users.id akun benar;
tiap akun hanya lihat baris sendiri; **lintas-tenant ditolak**: B tak bisa baca/UPDATE/
DELETE `users/kelas/santri/absensi/hafalan/target` milik A; B tak bisa INSERT ke kelas A;
B tak bisa `ustaz_id=A`; B tak bisa `auth_user_id`→A; `password_hash` tak terbaca;
`anon` tak bisa; `current_ustaz_id()` NULL bila tak ada akun; FK; **idempotensi upsert**
(`client_id`, `absensi(kelas,santri,tanggal)`, `hafalan client_id`, `target(santri,periode)`)
no-dup + nilai terbaru; **santri soft-delete** riwayat aman; **hard delete santri
diblokir FK**; **data A tetap utuh setelah B mencoba merusak**.

> **Bukan pengganti verifikasi Supabase cloud nyata.** Setelah Anda menjalankan
> migration di remote + membuat dua akun Ustaz nyata, jalankan §8 manual.

---

## 3. `current_ustaz_id()` + RLS (migration ditinjau statis + diuji real-PG)

**Struktur PASS**, **runtime BLOCKED**.

```sql
create or replace function public.current_ustaz_id() returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select u.id from public.users u where u.auth_user_id = auth.uid() limit 1
$$;
```

- `owns_kelas(p_kelas_id)` = kelas.id ada & `kelas.ustaz_id = current_ustaz_id()`.
- `security definer` + `set search_path`; `revoke all from public`; `grant execute ... to authenticated`.
- RLS `alter table ... enable row level security` pada **users, kelas, santri, absensi, hafalan, target**.
- **users**: select/insert/update hanya `auth_user_id = auth.uid()`; **password_hash
  tidak bisa dibaca**; grant per-kolom; insert/update auth_user_id terkunci `= auth.uid()`.
- **kelas**: `ustaz_id = current_ustaz_id()` (select/insert/update/delete).
- **santri/absensi/hafalan/target**: `owns_kelas(kelas_id)` (select/insert/update/delete).
- **anon** dicabut; hanya **authenticated** + RLS; tidak ada policy `using (true)`.
- Tanpa `auth.uid()`/baris users → `current_ustaz_id()` NULL → **tidak ada akses**.
- Tidak ada `DROP TABLE`/`TRUNCATE`/`DELETE` data; `IF NOT EXISTS`; `drop policy if exists`
  (bukan data); `drop constraint if exists`-style guard hanya menambah FK idempotent.
- **Satu Ustaz = satu akun = satu kelas**: `kelas.ustaz_id UNIQUE`.

| Tabel | RLS | Policy |
|---|---|---|
| users | on | `auth_user_id=auth.uid()` |
| kelas | on | `ustaz_id=current_ustaz_id()` |
| santri | on | `owns_kelas(kelas_id)` |
| absensi | on | `owns_kelas(kelas_id)` |
| hafalan | on | `owns_kelas(kelas_id)` |
| target | on | `owns_kelas(kelas_id)` |

---

## 4. Foreign keys & unique

- `users.auth_user_id → auth.users(id) on delete set null`; UNIQUE.
- `users.kelas_id → kelas on delete set null`; sync mengisi (`PATCH users.kelas_id`)
  setelah kelas sync; RLS **tidak** bergantung padanya (kelas.ustaz_id otoritatif).
- `kelas.ustaz_id → users on delete restrict`; UNIQUE.
- `santri.kelas_id → kelas on delete restrict`.
- `absensi.kelas_id→kelas`, `absensi.santri_id→santri on delete restrict`.
- `hafalan.kelas_id→kelas`, `hafalan.santri_id→santri on delete restrict`.
- `target.kelas_id→kelas`, `target.santri_id→santri on delete restrict`.
- `client_id` UNIQUE per tabel; `absensi(kelas_id,santri_id,tanggal)` UNIQUE;
  `target(santri_id,periode)` UNIQUE; `kelas.kode_kelas` UNIQUE (**global**, lihat §7).

---

## 5. Sinkronisasi (Prioritas B) — status

**Implementasi PASS; runtime Supabase BLOCKED.**

### Antrean per akun (`src/lib/db.ts`, `src/lib/sync.ts`)
- `OutboxItem.owner_id` (= id akun Ustaz lokal pemilik perubahan); di-set saat `enqueue`
  (default sesi aktif; eksplisit `users`→user.id, `kelas`→ustaz_id).
- `listPendingOutbox(ownerId)` hanya milik akun; **item tanpa owner tidak dikirim**.
- Anti lintas-akun berlapis: snapshot `ownerId`; `sessionMatchesOwner()` sebelum &
  per item; token owner==sesi; sesi cloud==email akun; `users` push hanya pemilik
  sendiri (`p.id===owner_id`); **server RLS** menolak sisa; mid-flight session-change abort.
- `failed` ikut dicoba ulang; `sync_count++`; `last_error`; **tidak dihapus** karena
  kegagalan jaringan; tidak ditandai `synced` bila gagal; pesan **Sinkron** jujur.
- **Logout/ganti akun** tidak mencampur antrean/data.
- **PWA service worker tidak meng-cache** Supabase/`Authorization`/`/supabase-test`/RSC.

### Idempotensi / konflik
- `on_conflict=...&resolution=merge-duplicates`, `client_id`/kunci natural;
  `DELETE` `client_id`; upsert lokal `client_id`; retry aman; **tidak ada duplikasi**.
- Pull (`pullFromCloud`, Sinkron setelah push): konflik = perubahan lokal
  **pending/failed menang**; matching `client_id`/natural key; **remote-wins**;
  record lokal tidak ada cloud **tidak dihapus**; pull tidak re-enqueue outbox;
  `kelas` saya dipetakan ke kelas lokal; `users.kelas_id` di-PATCH; **tidak ada realtime**.
- **Push + pull**: `syncNow()` (`Sinkron`); `syncOutbox()` push tetap tersedia.

### Status uji sync
| Cek | Status |
|---|---|
| Login lokal & lanjut offline tanpa token | PASS |
| Sinkron tanpa token/konfigurasi → pesan jujur | PASS |
| Owner scoping + tidak lintas akun (Playwright) | PASS (lokal) |
| Antrean tidak hilang saat offline/gagal | PASS (lokal) |
| Push ke Supabase nyata | BLOCKED (tabel 404; migration belum; RLS tidak bisa diverifikasi) |
| Pull cloud→lokal nyata | NOT TESTED runtime (implementasi ada; butuh DB + 2 akun; logic review) |
| RLS dua akun nyata (Supabase cloud) | BLOCKED remote — tapi **RLS nyata diuji** di Postgres lokal (PGlite), 2 auth uid → `npm run test:rls` PASS |
| **RLS antar-Ustaz (Postgres nyata, 2 akun, baca/tulis/hapus/lintas-tenant)** | PASS (`scripts/verify-rls.mjs`; real PostgreSQL WASM; **bukan** klaim Supabase cloud) |
| **Migration apply + idempoten (real PG)** | PASS (applies + re-runnable) |
| Tidak ada duplikasi nyata di DB | PASS (real PG upsert idempotency: `client_id`/kunci natural, no dup; cloud Supabase BLOCKED) |
| **Idempotensi sync (no duplikasi)** | PASS real-PG + logic; cloud remote BLOCKED |
| Konflik multi-device sama akun | NOT TESTED |

---

## 6. Migration — keamanan & cara jalankan

File **`20261203_absensi_ngaji_initial_schema.sql`**; **belum dijalankan** di sini
(tidak ada akses admin); **wajib persetujuan Anda**; **jangan** jalankan produksi
tanpa review; **tidak merusak data lama**; **tidak destructive**; aman di-run ulang.
**Tidak** menjalankan file legacy `20261202_ustaz_only_migration.sql`.
Lihat `docs/DEPLOYMENT_GUIDE.md` §3 + checklist manual.

---

## 7. Catatan & sisa risiko (jujur)

1. **Runtime RLS/sync nyata di Supabase cloud BLOCKED** (migration belum diterapkan di
   remote; tidak ada akses admin; 404 PGRST205). **Tetapi RLS nyata diuji** di
   PostgreSQL lokal (PGlite) dengan dua auth uid (lihat §2a) **PASS**; sync
   idempotensi diuji real-PG **PASS**.
2. **`kelas.kode_kelas` UNIQUE global** (skema) — dua Ustaz tidak bisa memakai kode
   kelas sama saat sync cloud; tidak diubah (perlu migration terpisah + review data).
3. **`santri delete`** = **SOFT DELETE** (diperbaiki). Tidak menghapus absensi/hafalan;
   santri record tetap (`deleted_at`); tidak muncul di daftar aktif; `listSantriWithDeleted`
   untuk nama riwayat; sync mengirim `update`, **cloud santri tidak dihapus hard**;
   FK `on delete restrict` aman. Migration `20261205_absensi_ngaji_santri_soft_delete.sql`
   (additif, `santri.deleted_at`, non-destructive) + kolom di schema awal. Diuji real-PG + Playwright.
4. **Satu Ustaz satu kelas**; tidak ada role baru; tidak ada akun santri/wali/admin.
5. **Konflik multi-device sama akun** (mis. `kelas.client_id`) **NOT TESTED**;
   aturan konflik per-account sesuai struktur, bukan CRDT.
6. **Password lokal** = SHA-256 `username:password` + fallback non-secure (existing
   design; tidak diubah; HTTPS produksi memakai `crypto.subtle`). `password_hash`
   lokal tidak pernah dikirim cloud. Keamanan cloud = **Supabase Auth + RLS**.
7. **Confirm email** + email sintetis: disable manual; atau username=email.
8. **PWA offline di perangkat fisik/HTTPS produksi NOT TESTED**; offline shell
   PASS di produksi `npm start` lokal.

---

## 8. Peninjauan keamanan password lokal (Prioritas #7)

**Tidak diubah sistem auth yang berjalan** (aturan: jangan ubah tanpa alasan terbukti;
di sini tidak ada butuh cloud kedua). Temuan jujur:

**Yang baik (PASS):**
- Password **tidak pernah disimpan plaintext**; hanya `password_hash` di IndexedDB lokal.
- Password lokal **tidak pernah dikirim ke Supabase sebagai `password_hash`**; outbox
  `users` hanya `id/username/name/kelas_id`. `password_hash` **tidak dikirim cloud**;
  **tidak bisa dibaca klien** di cloud (grant per-kolom); RLS.
- Keamanan cloud **terpisah**: Supabase Auth memakai hashingnya sendiri; password lokal
  hanya login offline. `users.password_hash` cloud default `''`.
- **Session** hanya `userId/username/name/kelasId/at`, **tidak ada password/token** di
  session; token cloud Supabase terpisah (`sb-*-auth-token` + `absensi_ngaji_cloud_*`);
  logout membersihkan.
- Hash memakai **`crypto.subtle` SHA-256** di secure context; **produksi = HTTPS**.
- Tidak ada `console.log`/`localStorage`/`console` password; scan secret bersih.

**Temuan / residual (jujur, rekomendasi, TIDAK diterapkan — bukan scope + jangan ubah auth tanpa persetujuan):**
- Hash lokal **unsalted-random** (salt = `username`, deterministik), **satu putaran**
  SHA-256 — **tidak key-stretching** (PBKDF2/bcrypt/argon2). Offline local-only
  mengurangi dampak, tetapi hash yang terbaca dari IndexedDB (mis. via XSS/akses
  fisik perangkat) bisa di-bruteforce lebih mudah.
- **Fallback non-secure** `fallbackHash` (non-kriptografis) dipakai bila `crypto.subtle`
  tidak ada (mis. HTTP non-localhost). Produksi HTTPS menghindari ini, tetapi fallback
  lemah sebaiknya **ditolak** di mode produksi.
- `password_hash` lokal **dapat dibaca** oleh skrip di halaman (IndexedDB); tidak ada
  CSP di app saat ini.
- **Tidak ada rate-limiting login lokal** (cloud Supabase punya rate limit terpisah;
  login lokal offline tidak).
- Username sintetis cloud → Supabase Auth password sama dengan lokal (lihat §7.7).

**Rekomendasi lanjutan (BUKAN perubahan sekarang):** versi `v2$PBKDF2-SHA256$iter$salt$hash`
dengan salt acak + transparent rehash saat login (tetap verifikasi legacy), tolak
fallback insecure di produksi, tambah CSP, rate-limit. Perlu persetujuan karena
menyentuh sistem auth.

---

## 9. Verifikasi read-only (setelah Anda menjalankan migration)

```sql
select table_name from information_schema.tables where table_schema='public' order by table_name;
select tablename, rowsecurity from pg_tables where schemaname='public' order by tablename;
select schemaname, tablename, policyname, cmd from pg_policies where schemaname='public' order by tablename, policyname;
select conname, contype from pg_constraint where connamespace='public'::regnamespace order by conname;
```

Uji dua akun nyata (Akun A & Akun B, kelas berbeda): Akun B **tidak bisa** baca/
tulis `users`/`kelas`/`santri`/`absensi`/`hafalan`/`target` milik Akun A (RLS
menolak); `password_hash` tidak terbaca; anon tidak terbaca. Lihat `DEPLOYMENT_GUIDE.md`.
