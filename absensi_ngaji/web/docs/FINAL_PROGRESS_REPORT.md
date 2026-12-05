# LAPORAN PROGRES AKHIR — ABSENSI NGAJI WEB

**Tanggal:** 2026-12-04
**Lokasi:** `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web`
**Stack:** Next.js 16.5.0 (App Router, `proxy`), TypeScript strict, Tailwind CSS v4,
IndexedDB, Supabase (opsional), PWA
**Status format:** `PASS` / `FAIL` / `BLOCKED` / `NOT TESTED`

> **Status hosting: SIAP DEPLOY DENGAN CATATAN** — build produksi, typecheck,
> lint, `npm audit` (0 vuln), PWA, dan pengujian lokal/offline **PASS**;
> **BELUM di-deploy** (tidak ada akses Vercel); sinkronisasi ke Supabase nyata
> **BLOCKED** sampai migration dijalankan (**butuh persetujuan**) & dua akun
> nyata diuji; **tidak ada masalah keamanan kritis** terbuka. Lihat `docs/DEPLOYMENT_GUIDE.md`.

---

## A. Perubahan konkret sesi ini (dari kondisi sebelumnya)

### Prioritas A — keamanan & pemisahan data
- `src/lib/types.ts`: `OutboxItem.owner_id`.
- `src/lib/db.ts`: `currentOwnerId()`; `enqueue(..., ownerId?)`; **`listPendingOutbox(ownerId)`**
  hanya item milik akun + status pending/failed + **owner wajib**; pemilik eksplisit
  (`users`→user.id, `kelas`→ustaz_id).
- `src/lib/sync.ts`: anti lintas-akun berlapis; `sessionMatchesOwner`; `users` push
  hanya pemilik; **`updateUserKelas`** (PATCH `users.kelas_id`); token owner + sesi
  cloud + JWT `sub` + RLS.
- `src/lib/auth.ts`: `emailRedirectTo=/auth/callback`.
- `src/app/auth/callback/route.ts`: **PKCE `exchangeCodeForSession`**, redirect
  internal-safe. `src/app/supabase-test` tetap; tidak di-cache SW.
- `src/proxy.ts` (**Next16 `middleware`→`proxy`**), sesi Supabase SSR `auth.getUser()`.
- Skema (sudah ada, ditinjau ulang, **tidak diubah**):
  `supabase/migrations/20261203_absensi_ngaji_initial_schema.sql` — RLS 6 tabel,
  `current_ustaz_id()`, `owns_kelas`, `users.auth_user_id`, FK, unique, per-kolom grant,
  `password_hash` tak terbaca, anon dicabut, **non-destructive**, **belum dijalankan**.

### Prioritas B — outbox & sinkronisasi dua arah
- Antrean **per akun**; tidak mencampur logout/ganti akun; **logout membersihkan token**
  (data lokal per akun tidak dicampur; antrean tidak dikirim sebagai akun lain).
- **Idempoten**: merge-duplicates keyed `client_id`/natural key; retry `failed`/`pending`;
  tidak ada duplikasi; tidak ada penghapusan antrean saat jaringan gagal; status
  **Sinkron** jujur.
- **Cloud → lokal `pullFromCloud`** + **`syncNow()`** (push+pull). Konflik:
  perubahan lokal pending menang; matching `client_id`/natural key; remote-wins;
  record lokal tidak ada cloud tidak dihapus; pull tidak re-enqueue. (Lihat sync.ts.)
- `src/components/AppShell.tsx`: `syncNow`, pending count per `user.id`, **remount
  konten setelah sinkron** (`SYNC_EVENT`), pesan hasil.
- `src/app/ustaz/page.tsx`: `listPendingOutbox(user.id)`.

### Prioritas C — dependency
- `npm audit` sebelumnya **6 high severity**; sekarang **0 vulnerabilities**.
  - Dilepas **`next-pwa`** (**tidak terpakai**; PWA manual `public/sw.js`; rantai
    serialize-javascript RCE/XSS → workbox → next-pwa) — **5** vuln hilang.
  - `xlsx` (**prototype pollution GHSA-4r6h-8v6p-xvw6** + **ReDoS GHSA-5pgg-2g8v-p4x9**,
    tidak ada fix npm; aplikasi hanya **menulis** spreadsheet, tidak parsing input
    tak tepercaya) → **`@e965/xlsx@0.20.3`** (fork SheetJS maintained, API kompatibel;
    perbaikan prototype-pollution/ReDoS upstream). `src/lib/export-utils.ts` hanya
    ganti import; PDF/Excel tetap.
- Tidak memakai `npm audit fix --force`. TypeScript/lint/build dijalankan ulang **PASS**.
- (Tidak memalsukan hasil; warning ERESOLVE peer eslint-config-next vs eslint 10
  **pre-existing**, tidak fatal.)

### Prioritas D — PWA & hosting
- `src/app/manifest.ts` valid; ikon `public/icons/Icon-192.png` & `Icon-512.png`
  (+maskable; PNG valid); `theme_color`, `start_url`, `scope`, `standalone`.
- `public/sw.js` **ditulis ulang aman** (cache `absensi-ngaji-v3`): app shell offline;
  `/login` precache; static cache-first; navigasi network-first→fallback;
  **cross-origin Supabase tidak di-cache**; hanya GET; `Authorization` tidak di-cache;
  **RSC Next.js tidak di-cache**; `/supabase-test` dikecualikan; **data pribadi di
  IndexedDB**, bukan cache publik. `src/components/PwaRegister.tsx` produksi.
- `src/proxy.ts` matcher; tidak ada localhost hardcode; **tidak ada secret di bundle**
  (scan `.next`, `NEXT_PUBLIC_*` publishable only); `.env*` gitignore; `.env.example`
  diperbarui.
- **`vercel.json`** + **`docs/DEPLOYMENT_GUIDE.md`** (Vercel default; Root Directory
  `absensi_ngaji/web`; env; migration+persetujuan; redirect `/auth/callback`; HTTPS;
  no provider/access di env → **tidak di-deploy**).

### Pengujian (Playwright + build)
- `@playwright/test` ditambahkan (dev); `playwright.config.ts` + `e2e/smoke.spec.ts`
  (**memblokir jaringan Supabase**; tidak menyentuh data remote). **7/7 PASS** pada
  produksi `npm start`: register/logout/login; CRUD santri; **outbox owner_id**;
  **offline tulis + reload + antrean tidak hilang + Sinkron offline jujur**;
  **pergantian akun tidak mencampur**; absensi/hafalan/target/laporan + owner;
  **tidak ada secret di bundle**.
- **`npx tsc --noEmit` PASS; `npm run lint` PASS; `npm run build` PASS** (16 route);
  `npm audit` **0**.

---

## B. Fitur yang sudah selesai & tidak disentuh (jangan rebuild)

Auth lokal + cloud opsional; dashboard; CRUD kelas/santri; absensi + riwayat;
setoran hafalan + ayat unik; target + realisasi otomatis; grafik; evaluasi/laporan
PDF(jsPDF)+Excel; profil; offline-first IndexedDB; outbox; sinkronisasi Supabase
(push+pull); PWA; tanpa role baru/fitur wali. **Tidak ada migration destruktif.**

---

## C. Hasil pengujian (status)

| Area | Status |
|---|---|
| TypeScript `npx tsc --noEmit` | PASS |
| Lint `npm run lint` | PASS |
| Build produksi `npm run build` | PASS (16 route) |
| `npm audit` | PASS (0; sebelumnya 6 high) |
| Playwright e2e (lokal/offline/owner/switch/secret) | PASS (7/7) |
| Login lokal / logout / login kembali | PASS |
| CRUD santri | PASS |
| Absensi / hafalan / target / laporan | PASS (lokal) |
| Offline write + reload + antrean tidak hilang | PASS |
| Sinkron offline jujur | PASS |
| Outbox per akun + tidak lintas akun | PASS (lokal) |
| Tidak ada secret di bundle | PASS |
| **Supabase remote / migration diterapkan** | BLOCKED (404 `PGRST205`; tidak ada admin; **persetujuan diperlukan**) |
| **RLS runtime dua akun nyata** | BLOCKED (migration belum; tidak ada dua akun; struktur ditinjau PASS) |
| **Sync push/pull nyata ke Supabase** | BLOCKED (tabel belum; tidak dapat dibuktikan no-dup DB) |
| **Cloud→lokal pull nyata** | NOT TESTED runtime (implementasi + logic; butuh DB nyata) |
| Supabase “Confirm email” | NOT TESTED / manual |
| **HTTPS domain produksi** | NOT TESTED (tidak ada domain; Vercel akan HTTPS) |
| **PWA install/offline perangkat fisik** | NOT TESTED (offline shell PASS `npm start` lokal) |
| **Deployment ke Vercel** | NOT TESTED (tidak ada akses; **tidak di-claim deployed**) |
| Konflik multi-device sama akun | NOT TESTED |
| Absensi hafalan target cloud no-dup | BLOCKED (upsert idempotent; DB belum) |

---

## D. Masalah yang masih tersisa (jujur, hanya yang belum selesai)

1. **Migration belum dijalankan di Supabase produksi** (butuh persetujuan + admin).
   RLS belum bisa diverifikasi runtime dua akun. **Tidak ada klaim multi-tenant
   terverifikasi.** (Severity: blocks cloud sync; **lokal aman**.)
2. **Belum di-deploy** ke Vercel/domain (tidak ada akses). Perlu manual §DEPLOYMENT_GUIDE.
3. **`kelas.kode_kelas` UNIQUE global** (skema) — dua Ustaz kode kelas sama gagal sync
   cloud. (Perlu migration terpisah + review data; tidak diubah.)
4. **`santri delete`** (diperbaiki): **soft delete** `deleted_at`; riwayat absensi/hafalan
   tidak dihapus; cloud santri tidak dihapus hard; FK aman. (Sesi lanjutan 2026-12-04.)
5. **Konflik multi-device sama akun** belum diuji; aturan konflik per-account
   (bukan CRDT realtime); Supabase realtime tidak dipakai.
6. **PWA offline perangkat fisik + HTTPS** belum diuji; service worker hanya produksi;
   `crypto.subtle` fallback untuk HTTP non-secure (tidak dipakai di produksi HTTPS).
7. **Supabase “Confirm email”** + email sintetis: disable manual atau username=email.
8. **Keamanan auth lokal** existing (SHA-256 `username:password`, `password_hash` di
   IndexedDB; tidak diubah; cloud = Supabase Auth + RLS). Token di localStorage
   (standard supabase-js); RLS tetap.
9. **Warning pre-existing**: ERESOLVE peer `eslint-config-next@16.5.0` vs `eslint@10`
   (non-fatal); Next16 `middleware`→`proxy` **sudah dimigrasi**.
10. **Pengembangan berikutnya (non-blocking, di luar scope)**: realtime Supabase,
    cross-device kelas.client_id convergence, `santri delete` cloud cascade policy,
    `kode_kelas` per-ustaz unique, unit test merge, audit otomatis CI.

---

## E. Langkah manual dari Anda (hanya yang benar-benar butuh akses Anda)

Lihat `docs/DEPLOYMENT_GUIDE.md` §8. Ringkas:

1. Push ke Git; **Import Vercel**; **Root Directory `absensi_ngaji/web`**.
2. **Isi env** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   (+alias `NEXT_PUBLIC_SUPABASE_ANON_KEY`); **tanpa service role/secret**; tanpa localhost.
3. **Deploy**; set domain HTTPS.
4. Supabase Auth: **disable Confirm email**; **Site URL** + **Redirect URLs**
   `https://<domain>/auth/callback`.
5. **Persetujuan + jalankan migration** `20261203_absensi_ngaji_initial_schema.sql`
   (review SQL; **tidak** diotomatisasi; **tidak** merusak data). Jalankan query
   read-only verifikasi. Petakan `auth_user_id` akun lama.
6. **Verifikasi nyata dua akun Ustaz** (RLS + sync no-dup); uji offline + Sinkron
   berulang; **uji PWA HTTPS + install perangkat**.

---

## F. Kesimpulan

**SIAP DEPLOY DENGAN CATATAN.** Semua yang bisa dikerjakan tanpa akses eksternal
telah dikerjakan & diuji (build/TS/lint/audit/PWA/offline/lokal/antrean per akun).
Tidak ada masalah keamanan kritis terbuka. **Belum di-deploy**, **migration belum
dijalankan**, **RLS/sync nyata BLOCKED** tanpa akses admin + persetujuan + dua akun.
Bukan klaim “aplikasi siap digunakan publik cloud”.
