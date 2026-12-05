# Verifikasi Akhir Pemilihan Environment Staging

Proyek: `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web`

Tidak ada nilai URL, API key, password, atau secret yang dicetak di terminal maupun laporan ini. Semua pembuktian dilakukan dengan perbandingan boolean terhadap isi file environment.

Status: **PASS** = dibuktikan · **FAIL** = diuji dan gagal · **BLOCKED** = tidak dapat diverifikasi.

## 1. Penyebab masalah (berdasarkan kode dan pengujian)

1. Pesan `Environments: .env.local` dari `next build` **bukan** bukti bahwa nilai Production dipakai. Next.js/@next/env mencatat semua file `.env*` yang ditemukan dan mencetak path-nya. Kode pemuatan ada di `node_modules/@next/env/dist/index.js:1` (`loadEnvConfig` → `loadedEnvFiles.push({ path, ... })`).
2. Urutan prioritas didokumentasikan di `node_modules/next/dist/docs/app/guides/environment-variables.md:281-289`: `process.env` → `.env.$(NODE_ENV).local` → `.env.local` → `.env.$(NODE_ENV)` → `.env`.
3. Mekanisme aktual di `@next/env`: fungsi `expand()` memakai nilai `process.env` yang sudah ada sebagai prioritas saat meng-interpolasi setiap file, lalu menulisnya kembali. Karena launcher menetapkan ketiga kunci Supabase di `process.env`, nilai dari `.env.local` tidak menimpa nilai Staging. Ini dibuktikan oleh pindaian bundle: URL/key Staging ada, URL/key Production tidak ada.
4. **Risiko nyata yang ditemukan:** launcher lama hanya menghapus kunci dari `process.env` lalu mengisi kunci yang ada di file Staging. Jika satu kunci tidak ada di `.env.staging.local` (misalnya `NEXT_PUBLIC_SUPABASE_ANON_KEY` kosong), Next.js akan mengisinya dari `.env.local` lewat urutan muat di atas — fallback diam-diam ke Production.
5. Risiko kedua: tidak ada penanda yang memastikan `next start` memakai environment yang sama dengan `next build`.

Jadi penyebab utama bukan "Next menimpa Staging dengan Production", melainkan **(a)** pesan diagnostik yang menyesatkan dan **(b)** absennya validasi kelengkapan + penanda environment pada launcher.

## 2. File yang diubah

| File | Perubahan |
|---|---|
| `scripts/run-with-env.ps1` | Validasi wajib `NEXT_PUBLIC_SUPABASE_URL` dan salah satu kunci publishable/anon; alias timbal-balik publishable↔anon agar ketiga kunci selalu berasal dari environment terpilih; menetapkan ketiga kunci ke `process.env`; menolak start bila penanda build tidak cocok; menulis penanda `.next/absensi-env` setelah build sukses; pesan error tanpa nilai kredensial |
| `docs/STAGING_ENV_FINAL_VERIFICATION.md` | Laporan ini |

Tidak diubah: `.env.local` Production, `.env.staging.local`, `.env.staging.example`, `.gitignore`, `next.config.ts`, source code aplikasi, migration, RLS, autentikasi, UI, dan fitur.

## 3. Perbaikan launcher

- `-Environment staging` → hanya membaca `.env.staging.local`; `-Environment production` → hanya `.env.local`.
- Sebelum menjalankan perintah, semua tiga kunci Supabase dihapus dari `process.env`, lalu diisi hanya dari file terpilih. Karena publishable/anon saling di-alias, tidak ada kunci yang kosong sehingga Next.js tidak punya celah mengambil nilai dari `.env.local`.
- Jika URL kosong atau kedua kunci kosong: launcher `throw` dengan pesan menyebut **nama variabel** dan "Tidak ada fallback ke environment lain", lalu exit code 1 — sebelum `npm run ...` dipanggil.
- Setelah `build` sukses, ditulis penanda non-rahasia `.next/absensi-env` berisi `staging`/`production`. `start` membandingkan penanda dengan `-Environment`; beda → gagal dengan pesan jelas.

## 4. Hasil verifikasi

| Pemeriksaan | Status | Bukti (tanpa nilai) |
|---|---|---|
| Build Staging via launcher | **PASS** | exit 0, TypeScript selesai, 16 route |
| URL Staging ter-inline di bundle | **PASS** | `staging_url_in_bundle: True` |
| Key Staging ter-inline di bundle | **PASS** | `staging_key_in_bundle: True` |
| URL Production tidak di bundle | **PASS** | `production_url_in_bundle: False` |
| Key Production tidak di bundle | **PASS** | `production_key_in_bundle: False` |
| Anon key Production tidak di bundle | **PASS** | `production_anon_in_bundle: False` |
| Penanda build | **PASS** | `marker: staging` |
| Start Staging via launcher | **PASS** | `GET /login` → HTTP 200 |
| JS yang disajikan memakai Staging | **PASS** | 9 chunk: URL/key Staging ada, Production tidak ada |
| Start dengan environment beda ditolak | **PASS** | `-Environment production -Command start` saat marker `staging` → exit 1, pesan menyebut ketidaksesuaian |
| Konfigurasi Staging tidak lengkap ditolak | **PASS** | file staging sementara tanpa URL → exit 1, pesan menyebut `NEXT_PUBLIC_SUPABASE_URL` dan "Tidak ada fallback"; file asli dipulihkan |
| `.env.local` Production tidak berubah | **PASS** | Hash SHA-256 identik sebelum dan sesudah seluruh pengujian |
| File Staging pulih setelah uji negatif | **PASS** | URL dan publishable terdeteksi tidak kosong |
| Server dihentikan setelah verifikasi | **PASS** | port 3000 tidak listening |
| Uji akun/RLS/sinkronisasi cloud | **BLOCKED** | Di luar ruang lingkup; tidak ada akun dibuat |

Tidak ada FAIL dalam verifikasi konfigurasi environment ini.

## 5. Perintah yang terverifikasi

```powershell
# Build Staging
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-with-env.ps1 -Environment staging -Command build

# Start Staging (mensyaratkan penanda build = staging)
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-with-env.ps1 -Environment staging -Command start
```

Untuk Production: `-Environment production -Command build` lalu `-Environment production -Command start`. Jangan menjalankan `npm run start` langsung setelah build via launcher, karena penanda tidak akan diverifikasi.

## 6. Kesimpulan

Pemilihan environment **PASS dan eksplisit**: build dan start Staging terbukti memakai kredensial Staging saja; kredensial Production tidak masuk bundle; fallback diam-diam dinonaktifkan lewat validasi; ketidaksesuaian build/start ditolak. Pesan `Environments: .env.local` tetap muncul karena Next.js hanya mendaftarkan file yang ditemukan, dan telah dibuktikan tidak mencerminkan nilai yang dipakai.
