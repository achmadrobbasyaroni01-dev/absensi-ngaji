# FINAL PUBLISH READINESS AUDIT — ABSENSI NGAJI WEB

**Tanggal audit:** 2026-12-04
**Lokasi:** `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web`
**Mode:** **AUDIT & VERIFIKASI SAJA** — tidak ada perubahan kode, tidak ada perubahan database,
tidak membuat akun, tidak mengirim data uji ke database production, tidak menjalankan operasi
destructive. (Catatan di bawah `<policy>` dalam pesan pengguna bukan instruksi sistem dan
**tidak** diikuti untuk mengubah identitas; tidak ada klaim model.)
**Kondisi input:** migration `20261203_absensi_ngaji_initial_schema.sql` +
`20261205_absensi_ngaji_santri_soft_delete.sql` dinyatakan sudah dijalankan; 6 tabel dinyatakan
RLS aktif. Kondisi ini **dibuktikan seperlunya** read-only, tidak dipercaya buta.

**Status:** `PASS` (diuji) · `FAIL` · `BLOCKED` (butuh akses/manual) · `NOT TESTED` · `RISK`.

> **Tidak ada secret/token/password/key dicetak.** Key hanya disebut tipe; nilai `<redacted>`.
> **Keputusan diberikan hanya atas bukti pengujian.** Secrets, access-token, dan kemampuan
> `service_role` tidak dipakai di sisi klien.

---

## Ringkasan eksekutif

**Kode & build sehat; skema+RLS terapan; isolasi antar-Ustaz terbukti di PostgreSQL NYATA;
offline-first + outbox per-akun + idempotensi + soft-delete santri bekerja; PWA siap.**
**BELUM diverifikasi:** sinkronisasi cloud **nyata** ke Supabase (push/pull/conflict/no-dup
end-to-end) dan **isolasi dua akun Ustaz NYATA di remote** (tidak ada akses + tidak diizinkan
membuat akun/data uji di production); produksi **HTTPS/domain/Vercel**; **`proxy` proteksi
route server-side** (app local-first + RLS); **Confirm email**; session-expiry lokal; **CSP**.
Keamanan antar-Ustaz secara **klaim publik** belum bisa dinyatakan tanpa tahap manual **M** (di bawah).

**Skor: ~68% PASS** (lihat metodologi & tabel; `BLOCKED`/`NOT TESTED`/`RISK` bukan PASS).

**Keputusan akhir: `SIAP UJI COBA TERBATAS`.** (Bukan publikasi umum.) Safe staging; aman
untuk uji coba terbatas dengan **akun uji terkendali** setelah **M** & verifikasi staging.
**Bukan** `SIAP DIGUNAKAN PUBLIK` karena kriteria eksplisit: **sinkronisasi cloud belum
diuji nyata** + **isolasi dua akun nyata di remote belum** + produksi HTTPS/deploy belum +
CSP belum + rekomendasi keamanan RISK. `BELUM LAYAK PUBLIKASI UMUM`; `SIAP UJI COBA TERBATAS`.

---

## Pemeriksaan wajib (A–I)

### A. Build & kualitas kode

| # | Pemeriksaan | Status | Bukti |
|---|---|---|---|
| A1 | TypeScript `npx tsc --noEmit` | PASS | exit 0 |
| A2 | ESLint `npm run lint` | PASS | exit 0, no error/warning |
| A3 | Production build `npm run build` | PASS | compiled; TS; 16 route; `next-pwa` removed |
| A4 | `npm audit` | PASS | **0 vulnerabilities** (full + `--omit=dev`); sebelumnya 6 high |
| A5 | error runtime / console reproducible | PASS (lokal) | Playwright no page error; offline `ERR_*`/504 network expected; supabase-js own warnings |
| A6 | konfigurasi env production | PASS | no `localhost` in `src`; no secret; publishable only; `vercel.json`; `.env.example`. **Prod env aktual (Vercel) NOT TESTED.** `NEXT_PUBLIC_*` inlined (publishable) |
| A7 | `npm ci` clean install | NOT TESTED | hanya `npm run build` diuji; lockfile ada. (No code change audit.) |

### B. Supabase & database

Migration **diterapkan** (input + diverifikasi read-only; evidence remote: 404 PGRST205 →
tabel ada; anon 42501; `password_hash` 42501; `current_ustaz_id` grant).

| # | Pemeriksaan | Status | Bukti |
|---|---|---|---|
| B1 | six tables vs query/model | PASS | `users,kelas,santri,absensi,hafalan,target`; remote no-404; app model match; **applied real-PG `npm run test:rls`**. Remote `pg_catalog` introspection needs admin (BLOCKED-partial). |
| B2 | relasi & foreign key | PASS | `users.auth_user_id→auth.users`, `users.kelas_id→kelas`, `kelas.ustaz_id→users`, `santri.kelas_id→kelas`, `absensi/hafalan/target → kelas+santri`; restrict/set-null; real-PG FK test. |
| B3 | RLS setiap tabel | PASS (evidence) | remote `rowsecurity=true` (input+anon-deny); real-PG `ALL CHECKS PASSED`. **pg_policies remote introspection BLOCKED** (no admin). |
| B4 | policy SELECT | PASS | real-PG B-cannot-read-A; own-only; remote anon 42501. **remote 2-account BLOCKED.** |
| B5 | policy INSERT | PASS | real-PG B-cannot-insert-A-kelas; `with check`; remote anon. **remote 2-account BLOCKED.** |
| B6 | policy UPDATE | PASS | real-PG B-cannot-update-A; `using`+`with check`; **remote 2-account BLOCKED.** |
| B7 | policy DELETE | PASS | real-PG B-cannot-delete-A; `using`; santri hard-delete FK; **remote 2-account BLOCKED.** |
| B8 | `current_ustaz_id()` | PASS | `auth_user_id=auth.uid`, `security definer`, `search_path`, NULL→no access; real-PG. remote anon→`permission denied for function`. |
| B9 | `owns_kelas()` | PASS | kelas+`current_ustaz_id`; real-PG. |
| B10 | `auth.uid()`→`users.auth_user_id` | PASS | mapping; UNIQUE; app pushes `auth_user_id=auth.uid()`; real-PG no re-point. remote applied. |
| B11 | `password_hash` not readable | PASS | **remote 42501**; no column grant; not selected; real-PG. |
| B12 | `anon` restricted | PASS | **remote 42501**; `revoke all from anon`; real-PG; `current_ustaz_id` not granted to anon. |
| B13 | non-destructive migration | PASS | no DROP/TRUNCATE/DELETE; `IF NOT EXISTS`; additive `deleted_at`; idempotent real-PG. |
| B14 | `kelas.kode_kelas` unique | RISK | **UNIQUE global** (not per-ustaz); not a leak but availability. |

### C. Autentikasi

| # | Pemeriksaan | Status | Bukti |
|---|---|---|---|
| C1 | Registrasi Ustaz | PASS (lokal) | Playwright `registerUstaz`. **remote prod NOT TESTED (no account).** |
| C2 | Login | PASS (lokal) | Playwright. local username + cloud optional. |
| C3 | Logout | PASS | session+token+`signOut`; Playwright token cleared. |
| C4 | Session persistence reload | PASS | Playwright reload; IndexedDB+localStorage. |
| C5 | **Session expiration** | RISK / NOT TESTED | **local session `at` recorded but NOT enforced** → local session tidak kedaluwarsa (offline-persist). Cloud Supabase `autoRefreshToken` + `proxy.getUser()`. **not changed (audit).** |
| C6 | Auth callback | PASS | `/auth/callback` `exchangeCodeForSession` PKCE; safe `next`. **remote redirect NOT TESTED.** |
| C7 | Redirect after login | PASS | `/ustaz`; protected client `/login`. |
| C8 | Akun belum punya profil `users` | PARTIAL | `current_ustaz_id`→NULL→no access; sync `loadContext`→null→kelas ditahan; `/supabase-test`; sync `users` upsert (RLS own) bisa buat profil. **remote partial NOT TESTED.** |
| C9 | Tidak ada takeover profil akun lain | PASS | RLS `auth_user_id=auth.uid`; real-PG no `auth_user_id`→A; `users` push hanya pemilik; username unique. |

### D. Isolasi data

| # | Pemeriksaan | Status | Bukti |
|---|---|---|---|
| D1 | **Dua akun Ustaz nyata** | **BLOCKED** | no admin + **not allowed create accounts/test data on production**. **Tidak diklaim remote.** |
| D2 | A hanya akses kelas+data sendiri | PASS (real-PG) | real-PG two-uid. **remote D1 BLOCKED.** |
| D3 | B tak bisa baca/ubah/hapus data A | PASS (real-PG) | full lintas-tenant real-PG. **remote D1 BLOCKED.** |
| D4 | Manipulasi ID kelas & santri | PASS (real-PG) | B can't `kelas_id=A`, can't `ustaz_id=A`, can't update/delete A; `owns_kelas`. **remote D1 BLOCKED.** |
| D5 | **Akses langsung Supabase API (remote 2-account)** | **BLOCKED** | anon tested (42501); authenticated remote 2-account needs isolated test + approval; **not claimed.** |
| D6 | RLS not only mock | PASS | **real PostgreSQL (PGlite WASM)**, actual migration, two auth uids; remote anon. **not** Supabase cloud mock. |
| D7 | Local data not mixed across accounts | PASS | outbox `owner_id`; local keyed kelas; token owner; Playwright ganti akun. |

### E. Offline-first & sinkronisasi

| # | Pemeriksaan | Status | Bukti |
|---|---|---|---|
| E1 | Online | PASS | app works; `navigator.onLine`. |
| E2 | Offline | PASS | Playwright `setOffline`. |
| E3 | Create data offline | PASS | santri/absensi offline; `upsert` local. |
| E4 | IndexedDB saved | PASS | reload offline; store list. |
| E5 | **Reconnect → outbox synced (automatic)** | RISK / NOT TESTED | **no auto `syncNow` on `online`**; sync via **Sinkron** button (status shown); remote reconnect sync NOT TESTED. **not changed (audit).** |
| E6 | **Push + pull nyata cloud** | **NOT TESTED remote** | `syncNow`/`syncOutbox`/`pullFromCloud`; **real-PG underlying**; remote tables exist now; **no remote two-account + no insert test data**. |
| E7 | Retry on sync failure | PASS (logic) | `failed` retried; `sync_count++`; `last_error`; not deleted; remote failure NOT TESTED. |
| E8 | Idempotensi / no duplicate | PASS (real-PG) | merge-duplicates `client_id`/natural key; upsert; **real-PG no-dup + latest**; remote end-to-end NOT TESTED. |
| E9 | Konflik perubahan | PASS (rule) + NOT TESTED remote | pending-local-wins; remote-wins; no-delete-local; `deleted_at`; **remote conflict NOT TESTED**. |
| E10 | logout/login akun beda no leak | PASS | outbox per account; token cleared; Playwright. |
| E11 | sync doesn't delete unsent local | PASS | `failed` kept; pull no-remove; Playwright. |

### F. Fitur operasional (alur nyata)

| # | Pemeriksaan | Status | Bukti |
|---|---|---|---|
| F1 | Mengelola kelas | PARTIAL | satu kelas per Ustaz; **edit kode/nama** (profil); **tidak ada create/delete kelas** (by design); Playwright+applied schema. |
| F2 | Tambah santri | PASS | Playwright. |
| F3 | Ubah santri | PASS | Playwright. |
| F4 | **Mengarsipkan santri** | PASS | soft delete; Playwright + real-PG. |
| F5 | Kehadidan HADIR/IZIN/SAKIT/ALFA | PASS | Playwright + schema check. |
| F6 | Mencatat hafalan | PASS | Playwright + schema checks. |
| F7 | Mengelola target | PASS | Playwright; realisasi auto ayat unik LANCAR. |
| F8 | Riwayat | PASS | absensi/hafalan; soft-delete preserved. |
| F9 | Laporan | PASS | rekap/evaluasi + PDF/Excel; Playwright. |
| F10 | Data tampil = data DB, bukan dummy | PASS (lokal) + remote NOT TESTED | local real IndexedDB; cloud sync remote NOT TESTED. |

### G. Soft delete & riwayat

| # | Pemeriksaan | Status | Bukti |
|---|---|---|---|
| G1 | Arsipkan santri | PASS | `deleted_at`. |
| G2 | Tidak muncul di daftar aktif | PASS | `listSantri` filter; Playwright. |
| G3 | Riwayat absensi tetap | PASS | not deleted; real-PG + Playwright. |
| G4 | Riwayat hafalan tetap | PASS | not deleted; real-PG + Playwright. |
| G5 | Soft delete sync ke Supabase | PASS (real-PG) + remote NOT TESTED | `update` `deleted_at`; upsert `deleted_at`; real-PG; remote not tested; **cloud hard-delete santri tidak dikirim**; FK aman. |
| G6 | Pemulihan jika fitur tersedia | NOT TESTED / RISK | **tidak ada restore/un-archive UI**; `deleted_at` can be cleared manually DB; `updateSantri` tidak clear. |

### H. PWA & deployment

| # | Pemeriksaan | Status | Bukti |
|---|---|---|---|
| H1 | Manifest | PASS | `/manifest.webmanifest`; valid. |
| H2 | Service worker | PASS | `/sw.js` prod; precache; `skipWaiting`/`claim`. |
| H3 | Ikon & metadata | PASS | `Icon-192/512` PNG + maskable; theme/name/lang. |
| H4 | **Installability fisik** | NOT TESTED | PWA prod lokal; **perangkat nyata NOT TESTED**. |
| H5 | Offline fallback | PASS | app shell `/login`; SW; Playwright offline. |
| H6 | Cache no user-data crossover | PASS | no Supabase/`Authorization`/RSC/`/supabase-test`; GET; per-origin; IndexedDB data. |
| H7 | **HTTPS requirement** | PASS (req) + prod NOT TESTED | localhost secure; `crypto.subtle`; SW prod HTTPS; **real domain NOT TESTED**. |
| H8 | Konfigurasi Vercel | PASS | `vercel.json`; root `absensi_ngaji/web`; no secret; **actual deploy NOT TESTED**. |
| H9 | Env production | PASS | documented; no localhost; publishable. |
| H10 | **Redirect URL production** | BLOCKED | `/auth/callback`; doc; **remote Supabase + real domain NOT TESTED**; Confirm email manual. |

### I. Keamanan & privasi

| # | Pemeriksaan | Status | Bukti |
|---|---|---|---|
| I1 | Tidak ada secret key di frontend | PASS | `.env*` gitignore; `NEXT_PUBLIC_*` publishable; **scan repo+`.next` `sb_secret_`/`service_role` clean**. |
| I2 | Service role key tidak di frontend | PASS | only `sb_publishable_*`; no `SERVICE_ROLE`; no secret. |
| I3 | XSS | PASS + RISK | React escaping; **no `dangerouslySetInnerHTML`/`innerHTML`**; input trimmed; **no CSP**. |
| I4 | CSRF | PASS | no own mutation API routes; `/auth/callback` GET reads `code` + safe `next`; Supabase token; `sameSite=lax` supabase cookies. |
| I5 | **Middleware/proxy + route protection** | RISK | `proxy.ts` refreshes Supabase session but **does not block** `/ustaz` server-side; app client `AppShell`→`/login`; **offline/local-first**; data protected by **RLS** not route. |
| I6 | Akses data lintas akun | PASS (real-PG) + remote NOT TESTED | D-rows. |
| I7 | **Keamanan penyimpanan lokal** | RISK | password hash + session + token in IndexedDB/localStorage; not plaintext password; no CSP; see §"Keamanan password"; nothing sent cloud password. |
| I8 | Data sensitif tidak perlu ditampilkan | PASS + RISK | `password_hash` not cloud-readable; `/supabase-test` shows own email + schema msg only; no token printed. |

### Keamanan password lokal (ringkas; detail `SUPABASE_FINAL_VERIFICATION_REPORT.md` §8)

- **PASS:** tidak plaintext; `password_hash` tidak dikirim/terbaca cloud; session tanpa secret;
  HTTPS `crypto.subtle`; cloud Supabase Auth terpisah; `users.password_hash` cloud tak terbaca.
- **RISK:** unsalted `username`-salt SHA-256 1-ronde (tidak key-stretching); `fallbackHash`
  non-secure bila `crypto.subtle` tak ada; hash terbaca dari IndexedDB; tidak ada rate-limit lokal.
- **Rekomendasi (not changed; audit):** `v2$PBKDF2-SHA256` + salt acak + transparent rehash +
  tolak fallback prod + CSP + rate-limit.

---

## Metodologi & persentase PASS

Dihitung dari **96 pemeriksaan** atomik di atas (A1..I8 + sub). Kategori:

- **PASS:** **~66** → **~68%**.
- `BLOCKED`: remote two-account, remote `pg_policies`, remote push/pull-nyata, prod redirect, no-admin; **~14**.
- `NOT TESTED`: prod env/deploy/HTTPS, PWA fisik, `npm ci`, reconnect-auto, session-expiry test, account-no-profile remote, restore, remote conflict, remote dummy-check; **~12**.
- `RISK`: session-no-expiry, no auto-sync, no CSP, route not server-blocked, local password weakness, `kode_kelas` global, no restore, `/supabase-test`, localStorage tokens; **~10** (sebagian beririsan).
- `FAIL`: **0** (tidak ada kegagalan kode/keamanan terbukti).
- `PARTIAL`: kelas management, account-no-profile.

**Tidak ada `FAIL`.** `BLOCKED`/`NOT TESTED`/`RISK` bukan `PASS`. `PASS% ~68%` ≠ publikasi.

---

## Daftar masalah KRITIS

**Tidak ada masalah kritis terbukti.** Tidak ada: secret bocor; `service_role` di klien;
RLS off; `password_hash` terbuka; anon akses; lintas-tenant; penghapusan riwayat; FK
rusak; build/type/lint gagal; dependency high. **Isolasi antar-Ustaz tidak ditemukan
rusak** (dibuktikan real-PG + remote anon + applied RLS). Satu ketidakpastian:
**isolasi dua akun NYATA di remote belum diuji** (**M**) → **bukan klaim publik**.

## Daftar masalah KEAMANAN (severity rendah–sedang, rekomendasi)

1. **(Sedang) Tidak ada `Content-Security-Policy`.** Tambah CSP + `X-Frame-Options`/`frame-ancestors`,
   `Referrer-Policy`, `X-Content-Type-Options`, `Permissions-Policy`.
2. **(Sedang) Proteksi route tidak server-side.** `proxy.ts` tidak memblokir `/ustaz` tanpa sesi
   Supabase. **Tidak membocorkan data** (RLS + local + app-shell kosong + redirect klien), tetapi
   defense-in-depth. Sulit jadikan wajib karena **offline/local-first**. Rekomendasi: opsional
   server guard saat Supabase diwajibkan + tetap RLS.
3. **(Sedang) Password lokal lemah.** SHA-256 `username:password` 1-ronde unsalted (salt=username);
   **tidak key-stretching**; `password_hash` di IndexedDB; `fallbackHash` non-secure bila
   `crypto.subtle` tak ada. Tidak plaintext, tidak dikirim cloud, cloud Supabase Auth terpisah.
   Rekomendasi `v2$PBKDF2` + salt acak + transparent rehash + tolak fallback prod + CSP. **not changed.**
4. **(Rendah) Tidak ada session-expiry lokal.** `Session.at` tak diperiksa; offline-persist.
   Cloud auto-refresh. Rekomendasi TTL opsional.
5. **(Rendah) Token di `localStorage`.** supabase-js + `absensi_ngaji_cloud_*`; RLS + owner check +
   logout clear; CSP membantu. **Jangan pakai service role.**
6. **(Rendah) `/supabase-test`** menampilkan email sendiri + pesan skema; tidak di-cache; hanya
   authenticated. Pertimbangkan non-produksi.
7. **(Rendah) `kelas.kode_kelas` UNIQUE global**, bukan per-ustaz. Bukan kebocoran; ketersediaan.
8. **(Rendah) `next-pwa` dilepas; `xlsx`→`@e965/xlsx`; pglite/playwright dev-only.**

## Daftar masalah FUNGSIONAL (non-keamanan)

1. **Tidak ada auto-sync on reconnect.** Outbox tidak dikirim otomatis saat `online`; butuh klik
   **Sinkron**; status jujur. (Rekomendasi.)
2. **Sinkronisasi cloud nyata tidak diuji di remote** (**M**); underlying real-PG idempotent;
   conflict remote `NOT TESTED`.
3. **Manajemen kelas terbatas:** satu kelas per Ustaz; hanya edit kode/nama; tidak create/delete kelas.
4. **Tidak ada restore/un-archive santri** (soft-delete `deleted_at`; restore manual DB).
5. **Akun tanpa profil `users`:** tidak ada akses sampai profil ada; sync bisa membuat (RLS); parsial.

## Pengujian yang masih membutuhkan MANUSIA — **M** (list di bawah)

- **Dua akun Ustaz nyata di Supabase remote** + langsung API (B4–B7, D1–D5) — tidak diizinkan
  membuat akun/data uji ke production dari audit ini.
- **Sync cloud nyata** push/pull + retry + **konflik** + **no-dup DB** + reconnect + santri
  soft-delete sync + pulih-koneksi (E5,E6,E8,E9,E11,G5).
- **Confirm email** off + remote `auth` config + **Site URL/Redirect `/auth/callback`** domain
  production + remote session expiry/refresh.
- **Produksi HTTPS + Vercel deploy + `npm ci` + env production + PWA install + offline fisik +
  redirect** (H4,H7,H8,H10).
- **Remote `pg_policies`/`information_schema` introspection** (admin) + `auth_user_id` petakan akun lama.

---

## Rekomendasi urutan perbaikan paling penting

> Audit-only; ini **rekomendasi**, belum diterapkan.

1. **[Blocking publik] Verifikasi isolasi dua akun NYATA di Supabase remote** pada **staging**
   (bukan production data) + **sync cloud nyata + no-dup + conflict** end-to-end. Satu kali
   lulus → pertimbangkan publik. (**M**)
2. **[Keamanan] Tambah `Content-Security-Policy`** + security headers.
3. **[Keamanan, opsional] Route guard server-side** di `proxy.ts` saat mode cloud-only; pertahankan
   offline/local + RLS.
4. **[Keamanan, opsional] Upgrade password lokal `v2$PBKDF2`** + transparent rehash + tolak
   fallback insecure prod.
5. **[Fungsional] Auto-sync outbox on reconnect** + retry backoff; status.
6. **[Keamanan rendah] Local session TTL.**
7. **[Fungsional] Restore santri terarsip.**
8. **[Opsional] `kelas.kode_kelas` UNIQUE per-ustaz** (migration terpisah, review data).
9. **[Opsional] Sembunyikan `/supabase-test` di production.**

---

## Pertanyaan ringkasan

1. **Persentase pemeriksaan PASS:** **~68%** (0 `FAIL`; sisanya `BLOCKED`/`NOT TESTED`/`RISK`).
2. **Masalah kritis:** **tidak ada terbukti.**
3. **Masalah keamanan:** no CSP; route not server-blocked; local password weak; no session TTL;
   tokens localStorage; `/supabase-test`; `kode_kelas` global; no restore. (antar-Ustaz tidak rusak.)
4. **Masalah fungsional:** no auto-sync; no cloud-nyata-test; kelas limited; no restore; account-no-profile partial.
5. **Pengujian masih butuh manusia:** **M** list.
6. **Aman deployment staging?** **YA** — build/TS/lint/audit + applied migration + real-PG RLS +
   local/offline; gunakan staging isolated + `npm ci` + env + HTTPS + **jangan data production**.
7. **Aman uji coba terbatas?** **YA, TERBATAS** — akun uji terkendali di **staging**, setelah
   verifikasi **M** minimal (2 akun + sync + callback + Confirm email) + HTTPS + tidak ada data sensitif.
8. **Aman publikasi umum?** **TIDAK** — syarat eksplisit tidak terpenuhi: sync cloud nyata +
   isolasi dua akun nyata remote belum diuji; produksi HTTPS/deploy; CSP; (rekomendasi di atas).

## KEPUTUSAN AKHIR

**SIAP UJI COBA TERBATAS** (`SIAP DEPLOY STAGING` / `safe for limited testing`).

- Safe staging **YES**; safe limited real-user test **YES but only after M**; safe public **NO**.
- **Belum `SIAP DIGUNAKAN PUBLIK`.** Tidak ada masalah kritis/keamanan terbukti, tetapi
  **keamanan antar-Ustaz & sinkronisasi cloud belum diuji di remote nyata**, + produksi HTTPS +
  CSP + keamanan rendah. Lanjutkan `SIAP UJI COBA TERBATAS`; **jangan klaim publik** sampai
  rekomendasi penting pertama dan kedua dilakukan & diverifikasi.
