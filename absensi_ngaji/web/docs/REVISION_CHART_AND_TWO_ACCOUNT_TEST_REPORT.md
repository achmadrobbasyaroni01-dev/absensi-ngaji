# Laporan Revisi: Grafik Rentang Waktu & Pengujian Dua Akun Ustaz

Tanggal pengujian: 4 Desember 2026 (sesi browser MCP menunjukkan 3 Desember 2026 UTC).
Proyek: `absensi_ngaji/web`. Sumber kebenaran: kode aktual, IndexedDB aktual, migrasi SQL aktual, dan browser melalui MCP Playwright.

Status: **PASS** = diuji dengan bukti · **FAIL** = diuji tetapi gagal · **BLOCKED** = terhalang akses/konfigurasi · **NOT TESTED** = belum dijalankan.

---

## 1. Ringkasan masalah

- Grafik tidak dapat menampilkan rentang tanggal arbitrer (mis. 1–7 Desember, 1–30 November, 1–4 Desember, tiga bulan). Filter yang ada hanya tiga preset "N hari terakhir" yang selalu berakhir hari ini.
- Diperlukan pembuktian dua akun Ustaz dengan data terisolasi dan tersinkronisasi ke Supabase.
- Lingkungan hanya memiliki satu proyek Supabase bertipe produksi; tidak ada STAGING dan tidak ada kunci Admin/Service Role. Sesuai aturan, tidak ada akun atau data uji cloud yang dibuat di produksi.

## 2. Penyebab grafik tidak mengikuti rentang tanggal

Penyebab utama: `src/app/ustaz/grafik/page.tsx` hanya memiliki state `range` (`'7' | '14' | '30'`) dan `days = lastNDays(Number(range))`. `lastNDays` selalu membangun deretan tanggal dari `today-(N-1)` sampai `today`, sehingga tidak ada jalur untuk memilih tanggal awal/akhir historis. Tidak ada `type="date"`, tidak ada state `from`/`to`, dan tidak ada query/agregasi yang menerima argumen tanggal.

Audit juga memastikan:
- Tidak ada pengelompokan mingguan yang di-hardcode. Angka `7` hanya merupakan nilai default preset, bukan bucketing mingguan.
- `reload` memuat seluruh baris kelas dari IndexedDB (`listAbsensi`, `listHafalan`, `listSantri`) tanpa argumen tanggal; agregasi dilakukan di client. Karena itu filter tidak perlu mengubah query database — cukup mengubah deretan tanggal yang dipakai agregasi.
- Dependency array `useMemo` sudah benar (`[range]` sebelumnya, `[from, to]` sekarang); perubahan filter langsung merender ulang tanpa reload halaman.
- Kolom `tanggal` di migrasi bertipe `date` (bukan `timestamptz`), jadi `slice(0, 10)` saat pull tidak menyebabkan pergeseran UTC→lokal. Tidak ada perbaikan zona waktu yang diperlukan.

## 3. File yang diperiksa

- `src/app/ustaz/grafik/page.tsx` — komponen grafik, state filter, agregasi.
- `src/components/ui.tsx` — `Select`, `Input`, `Label`, `StatCard`, `EmptyState`, `PageHeader`.
- `src/app/ustaz/evaluasi/page.tsx` — pola filter `from`/`to` yang sudah ada (dijadikan acuan konsistensi UI).
- `src/lib/db.ts`, `src/lib/types.ts`, `src/lib/sync.ts` — sumber data, owner/outbox, push/pull, idempotensi.
- `src/lib/auth.ts`, `src/lib/AuthContext.tsx`, `src/app/login/page.tsx`, `src/app/register/page.tsx`, `src/app/auth/callback/route.ts` — alur auth lokal & cloud.
- `src/utils/supabase/{client,server,middleware}.ts`, `src/proxy.ts`, `.env.example` — konfigurasi Supabase (nilai secret tidak dibaca/ditampilkan).
- `../supabase/migrations/20261203_absensi_ngaji_initial_schema.sql`, `../supabase/migrations/20261205_absensi_ngaji_santri_soft_delete.sql`, `../supabase/20261202_ustaz_only_migration.sql` (legacy, tidak dijalankan).
- `e2e/smoke.spec.ts`, `playwright.config.ts`, `scripts/verify-rls.mjs`, `package.json`, dokumentasi yang sudah ada di `docs/`.

## 4. File yang diubah

- `src/app/ustaz/grafik/page.tsx` — perbaikan rentang tanggal (satu halaman saja).
- `e2e/smoke.spec.ts` — penambahan satu test regresi grafik multi-rentang.
- `docs/REVISION_CHART_AND_TWO_ACCOUNT_TEST_REPORT.md` — laporan ini.
- `docs/chart-initial.png`, `docs/chart-dec-1-7.png` — bukti screenshot Playwright.

Tidak ada perubahan pada skema database, migrasi, kebijakan RLS, `db.ts`, `sync.ts`, `auth.ts`, atau konfigurasi Supabase. Tidak ada kredensial yang ditambahkan ke repository.

## 5. Perbaikan grafik yang dilakukan

- Menambahkan state `from` dan `to` (default: 7 hari terakhir) serta opsi preset "Manual" pada `Select` yang sudah ada. Preset 7/14/30 tetap berfungsi dan kini mengisi nilai `from`/`to` secara nyata.
- Menambahkan dua input `type="date"` ("Dari Tanggal", "Sampai Tanggal") di kartu filter bergaya sama dengan halaman Evaluasi. Mengubah input apa pun langsung mengubah rentang; pilihan pengguna tidak dikoreksi/ditimpa.
- `enumerateDays(from, to)` membangun deretan tanggal inklusif dengan konstruksi `YYYY-MM-DD` lokal (konsisten dengan `todayISO()` dan `tanggal` bertipe `date`).
- Bucketing adaptif `buildBuckets`: ≤62 hari → harian; 63–180 hari → mingguan (grup 7 hari); >180 hari → bulanan. Label sumbu mengikuti bucket (`d/m` untuk harian/mingguan, `mm/yyyy` untuk bulanan), sehingga tidak ada label duplikat dan tidak ada tampilan mingguan yang dipaksakan.
- Semua grafik dan statistik ("Tren Absensi", "Komposisi Kehadiran", "Tren Setoran Hafalan", empat `StatCard`) kini memakai `days`/`buckets` yang sama; tidak ada data di luar periode.
- Hint `StatCard` dan teks footer menampilkan rentang aktual, jumlah hari, dan interval; footer tidak lagi menyatakan "7 hari terakhir" secara tetap.
- Rentang terbalik/valid kosong menampilkan peringatan dan `EmptyState` "Rentang tidak valid" tanpa mengubah nilai input; tidak ada error console.

## 6. Hasil pengujian setiap rentang tanggal

Data uji nyata dibuat melalui UI di browser MCP (bukan data dummy): 3 catatan absensi pada 1 Des 2026, 3 Des 2026, 15 Nov 2026, serta 1 setoran hafalan pada 3 Des 2026, untuk satu santri lokal. Angka diverifikasi terhadap isi IndexedDB dan terhadap tooltip batang grafik.

| Rentang | Interval & label sumbu | Angka grafik vs data aktual | Status |
|---|---|---|---|
| 1–7 Des 2026 | harian, 7 label `1/12` … `7/12` | 2 absensi, 1 hafalan; tooltip `1/12 Hadir:1`, `3/12 Hadir:1`; 2 batang hijau | PASS |
| 1–4 Des 2026 | harian, 4 label `1/12` … `4/12` | 2 absensi, 1 hafalan; batang 15/11 tidak muncul | PASS |
| 1–30 Nov 2026 | harian, label hanya November (`3/11` … `30/11`, recharts menyembunyikan sebagian tick) | 1 absensi (15/11), 0 hafalan; tooltip `15/11 Hadir:1`; tidak ada data Desember | PASS |
| 1 Sep–30 Nov 2026 | mingguan, label `1/9` … `24/11` | 1 absensi, 0 hafalan; 13 bucket mingguan, tick ditampilkan sebagian | PASS |
| 1 Jan–31 Des 2026 | bulanan, label `02/2026` … `12/2026` | 3 absensi, 1 hafalan; tidak ada label harian | PASS |
| 1–31 Jan 2024 (tanpa data) | harian, label Januari 2024 | 0 absensi, 0 hafalan; `EmptyState` "Belum ada data" muncul | PASS |
| 7 Des → 1 Des (terbalik) | 0 hari, grafik tidak dirender | Input tetap `2026-12-07` / `2026-12-01`; peringatan + 2× `EmptyState` "Rentang tidak valid"; 0 data | PASS |
| Preset "30 hari terakhir" | mengisi `from`/`to` otomatis | Nilai input berubah dari rentang terbalik; `range = '30'` | PASS |

## 7. Hasil pengujian melalui Playwright

- `npx tsc --noEmit` — PASS (tanpa output error).
- `npm run lint` — PASS.
- `npm run build` — PASS (Next.js 16.5.0, 16 route berhasil di-generate).
- `npm test` (Playwright, Chrome headless, server Next.js mode produksi di `http://localhost:3000`) — **9/9 test PASS**, termasuk 8 test lama yang tidak diubah dan test regresi grafik baru. Test baru membandingkan angka statistik dengan hasil filter langsung pada store IndexedDB serta memeriksa label sumbu.
- MCP Playwright: halaman grafik dibuka, screenshot kondisi awal diambil, rentang diubah 6 kali, label sumbu/statistik/tooltip diperiksa, dan `pageerror` tidak ditemukan. Screenshot: `docs/chart-initial.png`, `docs/chart-dec-1-7.png`.
- Console MCP: dua error `net::ERR_FAILED` pada endpoint Supabase `/auth/v1/token` dan `/auth/v1/signup` — keduanya berasal dari **route blockade yang sengaja dipasang** agar test lokal tidak menyentuh proyek produksi. Tidak ada error grafik/React.
- `npm run test:rls` (PGlite = PostgreSQL nyata, bukan mock) — **semua assertion PASS**: migrasi idempoten, RLS aktif di 6 tabel, helper `current_ustaz_id()`/`owns_kelas()`, isolasi lintas-tenant baca/ubah/hapus/insert, anon ditolak, FK, dan upsert idempoten. Ini adalah bukti **logika SQL lokal**, bukan bukti RLS cloud.

## 8. Apakah dua akun Supabase benar-benar dibuat

**TIDAK — BLOCKED.** Tidak ada akun Supabase Auth baru yang dibuat. Alasan:
- Hanya satu URL Supabase yang dikonfigurasi (project ref `xzaa****`, disamarkan) dan dokumentasi proyek menyebutnya produksi; tidak ada file/env STAGING.
- Tidak ada kunci Service Role / Admin API di environment; hanya URL + publishable/anon key (nilai tidak ditampilkan).
- Auth settings cloud (GET read-only): `disable_signup=false`, `mailer_autoconfirm=false` → konfirmasi email wajib. Alamat email sintetis aplikasi (`@ustaz.absensi-ngaji.app`) tidak dapat menerima email verifikasi, sehingga pendaftaran cloud tidak dapat diselesaikan tanpa akses email/admin.
- Sesuai aturan, tidak ada akun/data uji yang dibuat di proyek produksi.

Dua akun **lokal** diuji melalui UI MCP: `mcpgrafik01` dan `mcpgrafik02` dengan UID lokal berbeda (bukan UID Supabase). Akun B tidak melihat santri A; setelah login ulang akun A melihat santri A dan tidak melihat santri B. Status: **PASS untuk isolasi lokal/IndexedDB**, **BUKAN bukti multi-user cloud**.

## 9. UID kedua akun dalam bentuk yang disamarkan

- UID Supabase Auth A: **tidak ada** (BLOCKED).
- UID Supabase Auth B: **tidak ada** (BLOCKED).
- Akun lokal A (username, bukan UID cloud): `mcp********01`.
- Akun lokal B (username, bukan UID cloud): `mcp********02`; identifier sesi lokal berbentuk UUID (contoh `e478…a2b`) juga disamarkan dan tidak boleh dianggap sebagai UID Supabase.

## 10. Hasil pengujian isolasi data

- Isolasi lokal (UI + IndexedDB): **PASS** — pergantian akun tidak mencampur data; `owner_id` antrean mengikuti akun aktif (test lama + pemeriksaan MCP).
- Isolasi RLS logika SQL (PGlite, dua UID sintetis): **PASS** — A/B tidak dapat membaca, mengubah, menghapus, atau menyisipkan data ke kelas milik pihak lain; anon ditolak.
- Isolasi data antar dua sesi Supabase Auth asli: **BLOCKED / NOT TESTED** — tidak ada akun cloud uji.

## 11. Hasil pengujian RLS cloud

- Koneksi REST dengan anon key tanpa token: `GET /rest/v1/users?select=id&limit=0` → **HTTP 401** (tidak ada baris diambil). Ini menunjukkan akses anon ditolak di cloud. **PASS** untuk pemeriksaan anon.
- RLS lintas-tenant di cloud dengan dua token pengguna berbeda: **BLOCKED** — membutuhkan dua akun cloud dan token akses; token tidak boleh dicatat di laporan.
- Status RLS aktual (`pg_tables.rowsecurity`, `pg_policies`) tidak dapat diverifikasi tanpa akses Admin/SQL di proyek cloud; bukti yang ada berasal dari file migrasi dan PGlite.

## 12. Hasil pengujian sinkronisasi

- Offline → antrean: **PASS (lokal)** — test `offline: data tetap tersimpan + antrean tidak hilang` dan test perpindahan akun lolos; perubahan offline tetap di IndexedDB dan `sync_status = pending` tidak dihapus saat klik "Sinkron" dalam kondisi offline.
- Idempotensi/retry/konflik di tingkat kode dan PGlite: **PASS (logika)** — `on_conflict`/natural key, `sync_count`, dan aturan local-wins saat pending serta remote-wins otherwise.
- Push ke Supabase, retry nyata, penanganan konflik lintas-perangkat, dan duplikasi di cloud: **NOT TESTED / BLOCKED** — tidak ada STAGING dan tidak ada akun cloud. Tidak ada klaim keberhasilan sinkronisasi cloud.

## 13. Hasil pengujian pemulihan data

- Pemulihan dari IndexedDB setelah login ulang akun lokal: **PASS (lokal)**.
- Pemulihan dari Supabase di browser/perangkat lain: **BLOCKED / NOT TESTED** — mensyaratkan dua akun cloud dan pengiriman data nyata ke cloud.

## 14. Pengujian yang belum dapat dilakukan

1. Pembuatan dua akun Supabase Auth dengan UID berbeda (STAGING tidak tersedia; Admin API tidak tersedia).
2. Verifikasi email/Site URL/Redirect URL untuk pendaftaran cloud (`mailer_autoconfirm=false`).
3. Isolasi baca/ubah/hapus lintas-tenant memakai dua token cloud asli.
4. Push/pull cloud, offline→online drain antrean, retry, idempotensi, konflik, dan deteksi duplikasi di cloud.
5. Pemulihan data lintas browser/perangkat dari cloud.
6. Verifikasi `rowsecurity`/`pg_policies` langsung di database cloud.

## 15. Hambatan dan tindakan manual yang diperlukan

- Menyediakan proyek **Supabase STAGING** beserta env URL + publishable key yang terpisah dari produksi, dan (jika diperlukan) kunci Admin API yang dikelola di sisi server—bukan di frontend.
- Memilih salah satu: nonaktifkan konfirmasi email di STAGING untuk email uji, atau sediakan inbox email uji yang dapat diverifikasi, serta daftarkan `Site URL` dan redirect `/auth/callback`.
- Mengapply kedua migrasi di `../supabase/migrations/` ke STAGING dan memverifikasi RLS melalui SQL Admin.
- Setelah itu, ulangi Bagian B Tahap 2–4 dengan dua akun cloud dan dua sesi autentikasi; jangan gunakan proyek produksi.

## 16. Kesimpulan kesiapan aplikasi

- **Grafik rentang waktu: SIAP (PASS).** Filter tanggal kini benar-benar menentukan data, label sumbu, interval, dan statistik; terbukti pada 8 skenario melalui Playwright otomatis maupun MCP Playwright dengan perbandingan terhadap data aktual.
- **Dukungan multi-user cloud: BELUM TERBUKTI (BLOCKED).** Kode dan migrasi menunjukkan desain isolasi yang benar, dan pengujian lokal/PGlite lolos, tetapi tidak ada bukti dua akun Supabase asli, RLS cloud lintas-tenant, sinkronisasi cloud, atau pemulihan lintas perangkat. Status aplikasi untuk klaim "multi-user Supabase": **BLOCKED**, bukan PASS.
- Tidak ada data produksi yang diubah/dihapus; tidak ada kredensial rahasia yang ditampilkan atau disimpan di repository.
