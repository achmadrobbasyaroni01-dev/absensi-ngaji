# Investigasi & Perbaikan Redirect Loop Autentikasi

**Proyek:** Absensi Ngaji Web (`absensi_ngaji/web`)
**Tanggal:** 6 Desember 2026
**Status akhir:** mekanisme loop yang terbukti sudah diperbaiki & diuji; kondisi persis akun `ustad_emil` di browser pengguna **tidak dapat diverifikasi** dari lingkungan ini (lihat bagian 6).

---

## 1. Penyebab Berdasarkan Bukti Kode & Pengujian

### 1.1 Mekanisme loop yang berhasil direproduksi (PASS)

Ada dua bagian kode yang bila digabung menghasilkan gejala "menu → login → dashboard":

1. `public/sw.js` (sebelum perbaikan) menyajikan **shell `/login` untuk navigasi apa pun yang gagal**, bukan hanya untuk URL `/login`:
   ```js
   const shell = await caches.match('/login')
   if (shell) return shell
   ```
   `/login` selalu di-precache, sehingga selalu tersedia.
2. `src/app/login/page.tsx` otomatis me-redirect ke dashboard bila sesi lokal ada:
   ```tsx
   useEffect(() => {
     if (!loading && user) router.replace('/ustaz')
   }, [loading, user, router])
   ```

Ketika sebuah navigasi menu gagal (RSC fetch gagal, server sedang restart/offline, dsb.), Next.js jatuh ke navigasi browser penuh. Service worker lalu mengembalikan HTML `/login` untuk rute menu tersebut. Halaman login berjalan dengan sesi Emil yang valid, lalu me-redirect ke `/ustaz` (dashboard). Setiap perpindahan menu berikutnya mengulang siklus yang sama.

**Bukti reproduksi (sebelum perbaikan, Playwright, offline):**
- Console: `Failed to fetch RSC payload for http://localhost:3000/ustaz/evaluasi. Falling back to browser navigation. TypeError: Failed to fetch`
- Rangkaian navigasi berulang: `NAV /ustaz` berkali-kali.
- Kondisi akhir: URL `/ustaz` tetapi isi halaman adalah form login ("Masuk sebagai Ustaz").

### 1.2 Kelemahan logika redirect yang ditemukan (dan diperbaiki)

- `AuthProvider` tidak membedakan **"tidak ada sesi"** dari **"sesi ada tetapi data akun gagal dimuat"**. Bila `getCurrentUstaz()` mengembalikan `null`, `AppShell` langsung redirect ke `/login`, sementara halaman login dengan state yang sama bisa redirect balik ke `/ustaz` pada siklus berikutnya.
- `AuthProvider` tidak memiliki `try/catch/finally` pada pemulihan awal. Bila IndexedDB melempar error (mis. upgrade diblokir tab lain), promise reject dan `loading` tidak pernah menjadi `false` (macet selamanya).
- `refresh()` dapat mengubah `user` menjadi `null` tanpa memperbarui status sesi, sehingga guard bisa melempar pengguna ke login padahal sesi lokal masih ada.

### 1.3 Yang TIDAK terbukti bermasalah

- Supabase tidak tersedia **tidak** membatalkan sesi lokal: login/registrasi lokal tetap berhasil dan menu tetap dapat dibuka (diuji dengan seluruh request Supabase diblokir).
- Navigasi normal online (termasuk dengan sesi Supabase Auth nyata di Staging dan proxy aktif) tidak menghasilkan redirect: 10 perpindahan menu + reload berhasil tanpa pernah masuk `/login`.
- Logout benar-benar menghapus sesi lokal (`absensi_ngaji_session_v1` menjadi `null`).

## 2. File yang Diubah dan Alasannya

| File | Perubahan | Alasan |
|---|---|---|
| `public/sw.js` | Fallback navigasi kini hanya menyajikan cache untuk **URL yang sama**; jika tidak ada, tampilkan halaman offline netral. Tidak lagi menyajikan shell `/login` untuk rute lain. Cache dinaikkan ke `absensi-ngaji-v4`. | Menghapus mekanisme yang terbukti memunculkan halaman login di rute menu lalu memantul ke dashboard. |
| `src/lib/AuthContext.tsx` | Menambah `sessionPresent` dan `authError`; pemulihan awal memakai `try/catch/finally`; `refresh()` memperbarui status sesi; `logout()` membersihkan status. | Membedakan "belum login" dari "sesi ada tetapi belum/gagal dipulihkan"; mencegah loading macet dan redirect dini. |
| `src/components/AppShell.tsx` | Redirect ke `/login` hanya bila `!loading && !user && !sessionPresent`. Bila sesi ada tetapi user gagal dimuat, tampilkan kartu "Sesi belum dapat dipulihkan" dengan tombol **Coba Lagi** dan **Keluar**. | Tidak ada lagi ping-pong `/ustaz` ↔ `/login`; pengguna tidak dianggap belum login saat pemulihan gagal. |
| `src/app/login/page.tsx` | Menampilkan peringatan + aksi Coba Lagi/Keluar bila sesi lokal ada tetapi gagal dipulihkan. Redirect ke dashboard tetap hanya saat `user` benar-benar ada. | Konsistensi status & pemulihan tanpa menghapus sesi. |
| `e2e/auth-session.spec.ts` | Baru: 4 test autentikasi/navigasi. | Bukti regresi. |
| `docs/AUTH_REDIRECT_LOOP_INVESTIGATION.md` | Laporan ini. | Dokumentasi. |

Tidak ada perubahan pada: `src/lib/auth.ts` (logika login/logout sudah benar), skema/migration database, `.env.local`, `.env.staging.local`, konfigurasi Supabase, akun Emil, atau IndexedDB.

## 3. Hasil Setiap Pengujian

| No | Pengujian | Status |
|---|---|---|
| 1 | `npx tsc --noEmit` | **PASS** |
| 2 | `npm run lint` | **PASS** |
| 3 | Build via `scripts/run-with-env.ps1 -Environment staging -Command build` | **PASS** |
| 4 | E2E `auth-session.spec.ts` (4 test) | **PASS** 4/4 |
| 5 | Sesi aktif: buka Dashboard → Absensi → Sesi & Rekap → Hafalan → Target → Evaluasi → Grafik → Santri → Dashboard → Absensi → Hafalan, bolak-balik, tanpa ke `/login` | **PASS** |
| 6 | Reload pada menu Sesi & Rekap; sesi (`absensi_ngaji_session_v1`) tetap sama persis | **PASS** |
| 7 | Logout: kembali ke `/login`, sesi lokal `null` | **PASS** |
| 8 | Pengguna belum login membuka `/ustaz/absensi` → dialihkan ke `/login` | **PASS** |
| 9 | Sesi ada tetapi data akun hilang: tidak redirect berulang, tampil status error, tombol Keluar kembali ke login | **PASS** |
| 10 | Navigasi gagal (offline) tidak lagi menyajikan halaman login untuk rute lain; tampil "Sedang offline", tanpa form login | **PASS** |
| 11 | Supabase tidak tersedia (semua request diblokir): sesi lokal & menu tetap berfungsi | **PASS** |
| 12 | E2E `sesi.spec.ts` (regresi fitur sesi) | **PASS** 7/7 |
| 13 | E2E `smoke.spec.ts` (termasuk offline) | **PASS** 9/9 |
| 14 | E2E penuh: 27 test | **26 PASS, 1 BLOCKED** |
| 15 | `local-account-recovery.spec.ts` (Supabase Staging nyata) | **BLOCKED** |

Catatan BLOCKED: test tersebut memerlukan tabel `sesi_ngaji` di Supabase Staging. Migration belum diterapkan di Staging (belum ada kredensial admin database di lingkungan ini; hal ini sudah tercatat pada laporan fitur sesi). Kegagalannya adalah sinkronisasi belum selesai, bukan redirect autentikasi. Setelah migration diterapkan ke Staging, test ini harus dijalankan ulang.

## 4. Console / Network Error yang Ditemukan

Sebelum perbaikan (reproduksi offline):
- `Failed to fetch RSC payload for http://localhost:3000/ustaz/evaluasi. Falling back to browser navigation. TypeError: Failed to fetch`
- Respons `504` untuk chunk yang belum ter-cache.
- Navigasi berulang ke `/ustaz` setelah halaman login me-redirect.

Setelah perbaikan:
- Tidak ada lagi halaman login yang disajikan untuk rute menu; test memastikan tidak ada `#username` maupun teks "Masuk sebagai Ustaz".

## 5. Jaminan Data & Batasan yang Dipatuhi

- Tidak ada akun, IndexedDB, atau data absensi/hafalan/santri/target/sesi yang dihapus.
- Tidak ada migration/DDL yang dijalankan dan tidak ada konfigurasi Supabase yang diubah.
- Tidak ada UI yang dibangun ulang; perubahan hanya pada guard autentikasi dan fallback service worker.
- Offline-first, outbox, sinkronisasi, dan kompatibilitas data lama tetap utuh (seluruh test lama dan test sesi tetap PASS).

## 6. Hal yang Belum Berhasil Diverifikasi

1. **Kondisi persis akun `ustad_emil` di browser pengguna.** Saya tidak memiliki akses ke profil browser/IndexedDB akun tersebut. Mekanisme loop yang terbukti sudah diperbaiki, tetapi saya tidak dapat menyatakan kondisi Emil sendiri sudah pulih tanpa pengujian di perangkatnya.
2. **Sinkronisasi sesi ke Supabase Staging** masih terblokir sampai migration sesi diterapkan.
3. **Verifikasi keutuhan data Emil** hanya dapat dilakukan di perangkatnya (tidak ada data yang dihapus oleh perubahan ini; kode tidak memiliki jalur penghapusan data pengguna).
4. Bila gejala masih muncul setelah deploy, langkah diagnosis: buka DevTools → Application → Service Workers, pastikan service worker aktif adalah versi baru (`absensi-ngaji-v4`), lalu periksa console/network saat perpindahan menu.

## 7. Kesimpulan

Mekanisme login ↔ dashboard yang terbukti (service worker menyajikan `/login` untuk rute lain + redirect otomatis halaman login) sudah dihapus dan diuji. Guard autentikasi kini tidak pernah menganggap loading atau sesi yang gagal dipulihkan sebagai "belum login", sehingga tidak ada redirect berulang ke halaman login. Perpindahan seluruh menu, reload, logout, akses tanpa login, dan mode tanpa Supabase terbukti berjalan sesuai target.
