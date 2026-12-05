# Audit Bug: Username Dianggap Sudah Terdaftar (`Ustad_emil`)

Proyek: `D:\kuliah\Pemograman Beriorentas Objek\absensi_ngaji\web`

AUDIT SAJA. Tidak ada kode, database, environment, RLS, skema, atau data pengguna yang diubah. Tidak ada akun uji dibuat. Nilai kredensial tidak ditampilkan.

Status: **CONFIRMED** = terbukti dari kode/pengujian · **SUSPECTED** = dugaan belum terbukti · **NOT TESTED** = belum diuji.

## Kesimpulan awal

**CONFIRMED:** Pesan `Username sudah terdaftar` berasal **hanya** dari pemeriksaan duplikat di **IndexedDB lokal**, bukan dari Supabase Auth maupun tabel `public.users`. Karena pemeriksaan terjadi sebelum ada panggilan cloud, gagalnya pendaftaran ini tidak menulis apa pun ke Supabase — sehingga Table Editor di kedua project kosong adalah hal yang konsisten, bukan kontradiksi.

## 1. Alur pemeriksaan username dari UI sampai sumber data

1. `src/app/register/page.tsx:30-45` — `onSubmit` memanggil `register(form)` (`:39`) lalu redirect. `catch` menampilkan `err.message` apa adanya (`:41-42`).
2. `src/lib/AuthContext.tsx:73-76` — wrapper `register` meneruskan ke `registerFn` dari `src/lib/auth.ts`.
3. `src/lib/auth.ts:264` — `register(input)`:
   - `:265` `const username = input.username.trim().toLowerCase()`
   - `:266-271` validasi wajib dan spasi
   - **`:272` `const existing = await getUserByUsername(username)`**
   - **`:273-275` `if (existing) throw new Error('Username sudah terdaftar')`**
   - `:277-299` baru setelah itu dibuat user/kelas lokal, sesi lokal, dan `:300` `runCloudAuth(...)`.
4. `src/lib/db.ts:226-228` — `getUserByUsername(username)` = `db.get<UserRecord>(STORE.USERS, username.toLowerCase())`.
5. `src/lib/db.ts:88-94` — `db.get` = `withStore(..., 'readonly', s => s.get(key))`; `withStore` (`:71-85`) hanya membuka IndexedDB `absensi_ngaji_db`.
6. `src/lib/db.ts:33-34,57` — database `absensi_ngaji_db` versi 2; store `users` dibuat dengan **keyPath `username`**.

Sumber data yang sebenarnya diperiksa: **IndexedDB store `users`, kunci = username lowercase**. Tidak ada query Supabase pada jalur ini.

## 2. Lokasi semua kemunculan pesan

Pencelian seluruh `src/**/*.{ts,tsx}` hanya menemukan satu pembangkit pesan:
- `src/lib/auth.ts:274` — `throw new Error('Username sudah terdaftar')`.

Tidak ada varian pesan serupa di `sync.ts`, `auth.ts` cloud, atau halaman lain. Pesan Supabase cloud yang ada bersifat generik, mis. `Registrasi cloud gagal; data tetap tersimpan lokal.` (`auth.ts` `cloudSignIn`), bukan "Username sudah terdaftar".

## 3. Sumber pemeriksaan duplikat

| Sumber | Digunakan? | Bukti |
|---|---|---|
| Supabase Auth (`signUp`/`signInWithPassword`) | **TIDAK** untuk cek duplikat | `cloudSignIn` dipanggil di `auth.ts:300`, **setelah** throw di `:274` |
| Tabel `public.users` / REST Supabase | **TIDAK** untuk cek duplikat | Tidak ada `selectRows('users...')` di jalur registrasi sebelum throw; yang ada hanya `ensureUserProfile` setelah sesi cloud valid (`sync.ts`) |
| IndexedDB `absensi_ngaji_db` → store `users` | **YA, satu-satunya** | `auth.ts:272` → `db.ts:226-228` → `db.ts:92-94` |
| Cache browser / Service Worker | **TIDAK** | `public/sw.js:1-16` menyatakan hanya app shell yang di-cache; data di IndexedDB; cross-origin dan `/supabase-test` tidak di-cache |

Status: **CONFIRMED**.

## 4. Normalisasi username

- `auth.ts:265`: `trim().toLowerCase()` → `Ustad_emil` menjadi `ustad_emil`; ` Ustad_emil ` juga menjadi `ustad_emil`.
- `db.ts:227`: lowercase lagi saat lookup (`username.toLowerCase()`).
- `auth.ts:269-271`: spasi di tengah ditolak; underscore dipertahankan (bukan spasi).

Jadi `Ustad_emil`, `ustad_emil`, `USTAD_EMIL`, dan varian dengan spasi awal/akhir semuanya menunjuk ke **kunci IndexedDB yang sama**: `ustad_emil`.

Status: **CONFIRMED**.

## 5. Kondisi yang menyebabkan pesan muncul

Pesan muncul **jika dan hanya jika** `getUserByUsername('ustad_emil')` mengembalikan objek (truthy), yaitu ada baris di store IndexedDB `users` dengan key `ustad_emil`. Tidak ada kondisi lain yang menghasilkan string tersebut.

- Jika IndexedDB gagal dibuka/transaksi error, `db.get` **menolak** dengan error seperti `Gagal membuka IndexedDB` / `Operasi IndexedDB gagal` / `Transaksi dibatalkan` (`db.ts:44,66,82-83`) — UI akan menampilkan error itu, **bukan** "Username sudah terdaftar".
- Jika RLS/permission/Network Supabase gagal, error muncul dari `cloudSignIn` dengan pesan generik, **bukan** pesan ini.
- Karena throw di `auth.ts:274` terjadi sebelum `saveUser`/`runCloudAuth`, **tidak ada percobaan signUp REST/Auth sama sekali** pada attempt yang gagal.

Status: **CONFIRMED**.

## 6. Indikasi masalah IndexedDB vs Supabase

- **IndexedDB — SUSPECTED (sumber masalah):** kemungkinan besar browser/profile yang dipakai memiliki catatan lokal lama `ustad_emil` di `absensi_ngaji_db → users` (dari pendaftaran lokal sebelumnya, sesi lama, atau data yang belum dihapus). Catatan lokal ini **tidak otomatis hilang** saat session/token dihapus atau saat project Supabase diganti. Dokumentasi reset lokal memang menyebut penghapusan manual database IndexedDB `absensi_ngaji_db` dan localStorage (`docs/LOCAL_SETUP_GUIDE.md:97-104`).
- **Supabase — CONFIRMED bukan penyebab pesan ini:** Table Editor kosong tidak memengaruhi cek ini; tidak ada query cloud sebelum throw. Jika memang ada akun Auth dengan email sintetis, error yang muncul juga akan berbeda.
- **Playwright MCP (read-only):** context browser baru yang diperiksa menunjukkan `dbOpened: true`, `stores: []`, `usernames: []`, `targetPresent: false`, `sessionPresent: false`, `cloudTokenPresent: false`. Ini **bukan** browser asli pengguna, sehingga keberadaan `ustad_emil` di browser pengguna **NOT TESTED**.

## 7. Environment Staging vs Production

- Penanda build `.next/absensi-env` = `staging`; file `.env.staging.local` ada; hash `.env.local` Production identik dengan awal audit. Server yang merespons di `localhost:3000` menyajikan JS yang mengandung URL Staging dan bukan URL Production (pemeriksaan boolean, tanpa mencetak nilai).
- Namun **environment tidak relevan** terhadap pesan ini: input `Ustad_emil` ditolak di IndexedDB sebelum kode Supabase apa pun dijalankan. Mengganti Staging↔Production tidak akan mengubah perilaku tersebut.

Status: **CONFIRMED** (environment terpilih Staging, tetapi bukan akar masalah).

## 8. Registrasi offline vs online

Pemeriksaan duplikat **sama persis** untuk online dan offline: `auth.ts:272` selalu dijalankan lebih dulu dan hanya membaca IndexedDB. Tidak ada cabang kode berbeda untuk offline. `offline-first` berarti cloud opsional; tidak berarti cek username lokal dinonaktifkan.

Status: **CONFIRMED**.

## 9. Cara mereproduksi tanpa mengubah data

1. Buka browser yang sama saat error muncul → DevTools → **Application → IndexedDB → `absensi_ngaji_db` → `users`**.
2. Cari apakah ada key `ustad_emil` (atau `USTAD_EMIL`). **Hanya membaca**; jangan hapus/ubah.
3. Buka tab Network, coba daftar lagi dengan `Ustad_emil`. Jika pesan muncul tanpa permintaan `/auth/v1/signup` atau `/rest/v1/users`, itu membuktikan sumbernya lokal.
4. Uji pembanding **di browser profil sementara/throwaway** (bukan data pengguna): daftarkan username yang benar-benar belum ada di IndexedDB profil itu — pendaftaran akan lolos dari cek duplikat lokal. Ini tidak menyentuh data pengguna asli.
5. Alternatif read-only: di Console browser jalankan pemeriksaan IndexedDB `get('ustad_emil')` pada store `users` (tanpa `put`/`delete`).

## 10. Status temuan

| Temuan | Status |
|---|---|
| Satu-satunya sumber pesan = `auth.ts:274` | CONFIRMED |
| Sumber data = IndexedDB `users` (`db.ts:226-228,92-94`) | CONFIRMED |
| Tidak ada cek duplikat via Supabase Auth / `public.users` | CONFIRMED |
| Normalisasi `Ustad_emil` → `ustad_emil` konsisten | CONFIRMED |
| Error IndexedDB/RLS/Network tidak menghasilkan pesan ini | CONFIRMED |
| Throw terjadi sebelum panggilan cloud ⇒ Table Editor tetap kosong | CONFIRMED |
| Environment aktif = Staging, tetapi tidak relevan | CONFIRMED |
| Cek offline = cek online (sama) | CONFIRMED |
| Catatan lokal `ustad_emil` ada di browser pengguna | SUSPECTED |
| Konfirmasi langsung di browser pengguna | NOT TESTED |
| Keberadaan akun Supabase Auth dengan email sintetis | NOT TESTED |
| Perbaikan/penanganan bug | NOT TESTED (audit saja, tidak diperbaiki) |

## 11. Catatan untuk perbaikan (belum diterapkan)

Tidak ada perubahan kode dalam audit ini. Jika disetujui kemudian, arah perbaikan yang perlu dipertimbangkan: bedakan error "username lokal sudah ada" dari "akun cloud sudah ada", beri pesan yang menyebut bahwa yang ditemukan adalah **data lokal di perangkat ini**, dan sediakan jalur pemulihan/link ke akun lokal tersebut — tanpa menghapus data pengguna. Ini **rekomendasi**, bukan hasil audit.
