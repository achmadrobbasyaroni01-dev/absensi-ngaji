# Laporan Setup Environment Supabase Staging

Proyek: `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web`

Ruang lingkup: konfigurasi environment saja. Tidak ada perubahan database/migration/RLS/autentikasi/UI/fitur aplikasi. Tidak ada akun pengujian yang dibuat. Nilai URL, API key, password, dan secret **tidak ditampilkan** di terminal maupun laporan ini.

Status: **PASS** = diverifikasi · **FAIL** = gagal · **BLOCKED** = tidak dapat diverifikasi.

## 1. Audit cara aplikasi membaca environment variable

| File | Baris | Temuan |
|---|---|---|
| `src/utils/supabase/client.ts` | 3-12 | Browser client membaca `NEXT_PUBLIC_SUPABASE_URL`, lalu `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| `src/utils/supabase/server.ts` | 4-14 | Server client memakai pasangan variabel yang sama |
| `src/utils/supabase/middleware.ts` | 4-16 | Request cookie bridge memakai pasangan variabel yang sama |
| `src/lib/sync.ts` | 88-99 (`getSupabaseConfig`) | Adapter REST memakai `process.env` untuk URL + publishable/anon key |
| `src/proxy.ts` | 5-17 | Memanggil `createClient(request)`; tidak ada env hardcode |
| `next.config.ts` | 1-13 | Tidak ada URL/key yang ditanam; tidak ada perubahan diperlukan |
| `package.json` | scripts | `next dev/build/start` standar; tidak ada pemilih environment eksplisit sebelum perubahan |

Dokumentasi Next.js yang terpasang (`node_modules/next/dist/docs/app/guides/environment-variables.md:281-289`) menyatakan urutan prioritas: **`process.env`** → `.env.$(NODE_ENV).local` → `.env.local` → `.env.$(NODE_ENV)` → `.env`. Jadi variabel yang disetel di `process.env` sebelum `next build`/`next start` mengalahkan nilai di `.env.local`.

## 2. File yang diperiksa dan diubah

Diperiksa: `.env.example`, `.env.local`, `.env.staging.example`, `.gitignore`, `next.config.ts`, `package.json`, `playwright.config.ts`, seluruh file env-reading di atas.

Diubah/ditambah:

| File | Perubahan |
|---|---|
| `.env.staging.local` | **Baru, gitignored.** Berisi kredensial Staging yang sebelumnya tersimpan di `.env.staging.example`. Nilai tidak ditampilkan. |
| `.env.staging.example` | **Dikosongkan** menjadi template tanpa nilai; instruksi diubah memakai launcher script. |
| `.gitignore` | Menambahkan entri eksplisit `.env.staging.local` (`:36`) selain pola `.env*` yang sudah ada. |
| `scripts/run-with-env.ps1` | **Baru.** Launcher: menghapus 3 variabel Supabase dari `process.env`, mengisi hanya dari file environment yang dipilih (`staging` → `.env.staging.local`; `production` → `.env.local`), lalu menjalankan perintah npm. |
| `docs/STAGING_ENV_SETUP_REPORT.md` | Laporan ini. |

Tidak ada perubahan pada `.env.local` Production (hash SHA-256 sebelum dan sesudah seluruh pekerjaan identik), tidak ada perubahan source code aplikasi, migration, skema, RLS, autentikasi, atau UI.

Catatan: saat audit ditemukan `.env.staging.example` berisi nilai Staging nyata. Nilai tersebut dipindahkan ke `.env.staging.local` yang di-ignore, lalu template dikosongkan. Tidak ada nilai yang dicetak.

## 3. Mekanisme pemilihan environment

`scripts/run-with-env.ps1` menerima `-Environment staging|production` dan `-Command dev|build|start|lint|test|test:rls`. Untuk Staging skrip hanya membaca `.env.staging.local`; `next build` dan `next start` tetap berjalan normal dengan variabel tersebut sudah ada di `process.env`, sehingga nilai Production dari `.env.local` kalah prioritasnya.

Karena `NEXT_PUBLIC_*` di-inline saat build, **build dan start harus sama-sama memakai launcher Staging**. Menjalankan `npm run build` biasa akan menghasilkan bundle Production.

## 4. Hasil verifikasi

| Pemeriksaan | Status | Bukti |
|---|---|---|
| `.env.staging.local` masuk `.gitignore` | **PASS** | `git check-ignore .env.staging.local` menghasilkan path (True) |
| `.env.local` Production tidak berubah | **PASS** | Hash SHA-256 sebelum = sesudah seluruh operasi |
| `.env.staging.example` tidak mengandung nilai | **PASS** | Seluruh baris `NEXT_PUBLIC_SUPABASE_*` kosong |
| Build Staging berhasil | **PASS** | `next build` via launcher staging: compiled, TypeScript, 16 route, exit 0 |
| URL Staging ter-inline di bundle | **PASS** | Pindai `.next` (tanpa `.next/cache`): ditemukan |
| Key Staging ter-inline di bundle | **PASS** | Pindai `.next`: ditemukan |
| URL Production tidak ikut ter-inline | **PASS** | Pindai `.next`: tidak ditemukan |
| Key Production tidak ikut ter-inline | **PASS** | Pindai `.next`: tidak ditemukan |
| Startup Staging merespons | **PASS** | `GET /login` → HTTP 200 |
| JS yang disajikan server memakai Staging | **PASS** | 9 chunk `/_next/static/**.js` diperiksa: URL/key Staging ada, Production tidak ada |
| Server dihentikan setelah verifikasi | **PASS** | Port 3000 tidak lagi listening |
| Koneksi/RLS/akun Staging | **BLOCKED / NOT TESTED** | Di luar ruang lingkup tugas ini; tidak ada akun dibuat |

Catatan transparansi: pindaian pertama menemukan nilai Production di direktori `.next/dev/**` (artifact lama dari sesi `next dev`, bukan hasil build Staging). Direktori `.next` dibersihkan, build Staging diulang, dan pindaian ulang menunjukkan tidak ada nilai Production. Next.js tetap mencantumkan teks `Environments: .env.local` saat build (deteksi keberadaan file), tetapi nilai file tersebut tidak dipakai karena `process.env` diprioritaskan dan dibuktikan tidak muncul di bundle maupun JS yang disajikan.

## 5. Perintah PowerShell untuk menjalankan Staging

Dari folder `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web`:

```powershell
# 1) Build dengan konfigurasi Staging
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-with-env.ps1 -Environment staging -Command build

# 2) Jalankan server dengan konfigurasi Staging yang sama
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-with-env.ps1 -Environment staging -Command start

# Opsi pengembangan (bukan produksi):
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-with-env.ps1 -Environment staging -Command dev
```

Untuk Production, gunakan perintah biasa (`npm run build`, `npm run start`) yang membaca `.env.local`, atau launcher dengan `-Environment production`. Jangan mencampur: build Production lalu start Staging (atau sebaliknya) akan menghasilkan `NEXT_PUBLIC_*` yang tidak konsisten.

## 6. Kesimpulan

Konfigurasi environment Staging **PASS** dan siap dipakai: `.env.staging.local` terpisah, ter-ignore, dan terbukti dipakai oleh build/server tanpa kredensial Production ikut ter-inline. `.env.local` Production tidak diubah. Pekerjaan lebih lanjut (akun uji, RLS cloud, sinkronisasi) tetap **BLOCKED/NOT TESTED** sesuai batasan tugas ini.
