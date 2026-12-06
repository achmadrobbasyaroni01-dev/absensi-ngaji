# Investigasi & Perbaikan: "Memeriksa sesi" Menggantung

**Proyek:** Absensi Ngaji Web (`absensi_ngaji/web`)
**Tanggal:** 6 Desember 2026
**Status:** penyebab terbukti dan diperbaiki; seluruh E2E (28) PASS. Kondisi browser pengguna tidak dapat direproduksi langsung (lihat bagian 6).

---

## 1. Gejala

Halaman menampilkan "Memeriksa sesi" dan tidak pernah selesai (>10 menit). Sebelumnya muncul pola dashboard → login → dashboard saat berpindah menu.

## 2. Penyebab Berdasarkan Bukti

### 2.1 Akar masalah: `openDB()` tidak pernah resolve saat upgrade diblokir

`src/lib/db.ts` membuka IndexedDB versi 3. Jika tab/jendela lain masih memegang koneksi versi lama (v2), browser mengirim event **`blocked`** ke permintaan upgrade. Kode lama tidak memiliki `req.onblocked` maupun `database.onversionchange`, sehingga:

- permintaan `indexedDB.open()` tidak pernah `success`/`error`;
- `openDB()` menggantung;
- `getCurrentUstaz()` → `listUsers()` → `db.getAll()` menggantung;
- `AuthProvider` menunggu selamanya dan `loading` tetap `true`;
- AppShell/login terus menampilkan "Memeriksa sesi...".

Ini bukan dugaan: saya reproduksi deterministik dengan dua halaman pada satu browser context. Halaman A membuka IndexedDB versi 2 dan **mempertahankan koneksinya** (meniru tab lama), halaman B membuka `/ustaz` dengan sesi lokal tersimpan.

**Bukti sebelum perbaikan (build lama):**
```
BODY_B Memeriksa sesi...
URL_B http://localhost:3000/ustaz
```
Setelah 6 detik masih loading; tanpa intervensi akan berlangsung tanpa batas.

### 2.2 Faktor yang memperkuat

- `AuthProvider` pada versi sebelumnya tidak selalu menyelesaikan `loading` bila promise pemulihan menggantung (kini sudah memakai `try/catch/finally`, tetapi `finally` tetap tidak berjalan jika operasi IndexedDB tidak pernah resolve).
- Koneksi DB lama tidak dilepas saat tab lain ingin upgrade (`versionchange`), sehingga deadlock bisa bertahan sampai tab lama ditutup.

### 2.3 Yang terbukti TIDAK bermasalah

- `AuthProvider` tidak memanggil Supabase saat memulihkan sesi; penentuan status login sepenuhnya lokal (localStorage + IndexedDB).
- Pembacaan sesi lokal (`getSession`) sinkron dan tidak menggantung.
- Supabase tidak tersedia tidak membatalkan sesi lokal.

## 3. Instrumentasi / Diagnosis

Diagnosis dilakukan sementara dengan reproducer Playwright dua halaman dan pengamatan state UI + durasi; tidak ada log permanen yang ditambahkan ke aplikasi produksi. Tidak ada password, hash, token, API key, atau data sensitif yang dicetak.

Catatan durasi:
- Sebelum perbaikan: setelah **6.000 ms** halaman B masih "Memeriksa sesi..." (tidak pernah selesai).
- Sesudah perbaikan: kartu error muncul dalam beberapa detik (test penuh termasuk pemulihan selesai dalam **4,5 detik**), lalu "Coba Lagi" berhasil membuka dashboard.

## 4. Perbaikan

File: `src/lib/db.ts` (`openDB`)

- **`req.onblocked`**: permintaan di-reject dengan pesan jelas: database sedang dipakai tab/jendela lain versi lama; pengguna diminta menutup tab tersebut lalu "Coba Lagi". Ini event-driven, bukan timeout buta.
- **`database.onversionchange`**: koneksi ditutup dan `dbPromise` direset agar tab lain dapat melakukan upgrade (mencegah deadlock antartab).
- **Batas aman 15 detik**: bila pembukaan benar-benar tidak selesai, promise di-reject (bukan logout). Sesi lokal tidak diubah.
- `dbPromise` direset saat gagal sehingga tombol **Coba Lagi** benar-benar mencoba ulang.
- Jika permintaan yang sudah dilaporkan gagal ternyata berhasil kemudian, koneksinya ditutup (tidak bocor).

UI error + retry sudah tersedia dari perbaikan sebelumnya:
- `AppShell`: kartu "Sesi belum dapat dipulihkan" + tombol **Coba Lagi** dan **Keluar**, tanpa redirect ke login.
- Halaman login: peringatan sesi gagal dipulihkan + aksi yang sama.

Tidak ada sesi baru yang dibuat otomatis, tidak ada sesi yang dihapus, dan tidak ada data lokal yang dihapus.

## 5. Hasil Pengujian

| No | Pengujian | Hasil |
|---|---|---|
| 1 | `npx tsc --noEmit` | **PASS** |
| 2 | `npm run lint` | **PASS** |
| 3 | Build via `scripts/run-with-env.ps1 -Environment staging -Command build` | **PASS** |
| 4 | Upgrade DB diblokir tab lain: loading berakhir dengan error jelas | **PASS** |
| 5 | Sesi lokal tidak hilang saat DB gagal dibuka (tidak logout otomatis) | **PASS** |
| 6 | Setelah tab lama ditutup, "Coba Lagi" memulihkan sesi → dashboard | **PASS** |
| 7 | Sesi aktif: seluruh menu bolak-balik tanpa ke login | **PASS** |
| 8 | Reload pada menu mempertahankan sesi | **PASS** |
| 9 | Logout kembali ke login dan menghapus sesi lokal | **PASS** |
| 10 | Pengguna belum login dialihkan ke login | **PASS** |
| 11 | Navigasi gagal tidak menyajikan halaman login untuk rute lain | **PASS** |
| 12 | Supabase tidak tersedia: sesi lokal & menu tetap berjalan | **PASS** |
| 13 | E2E penuh: 28 test (auth, sesi, smoke, cloud, recovery) | **28 PASS** |

Catatan pengujian: pada satu percobaan, suite sempat gagal karena proses `next start` lama dari run sebelumnya masih hidup dan menyajikan build usang (gejala: halaman berhenti di "Memuat..."). Setelah proses lama dihentikan, seluruh test PASS. Ini masalah lingkungan pengujian, bukan aplikasi.

## 6. Belum Berhasil Diverifikasi

1. **Browser/akun Emil langsung.** Saya tidak memiliki akses ke profil browser atau IndexedDB akun tersebut, sehingga kondisi persisnya (mis. berapa tab lama yang terbuka) tidak dapat direproduksi dari lingkungan ini. Yang dibuktikan adalah mekanisme penyebabnya (upgrade diblokir) secara deterministik.
2. **Keutuhan data Emil** hanya dapat dicek di perangkatnya. Perubahan ini tidak menghapus data apa pun; tidak ada kode yang menghapus IndexedDB/sesi.
3. Bila gejala masih muncul di perangkat pengguna: tutup semua tab/jendela aplikasi lama, muat ulang; pastikan service worker terbaru aktif, lalu gunakan tombol **Coba Lagi**. Jika tetap gagal, pesan error kini menyebutkan penyebabnya.

## 7. Kesimpulan

Penyebab utama loading tanpa akhir adalah `openDB()` yang tidak menangani upgrade IndexedDB yang diblokir koneksi lama. Perbaikan menangani `blocked`, `versionchange`, dan batas aman tanpa mengubah sesi menjadi logout; sesi tetap utuh dan dapat dipulihkan dengan tombol Coba Lagi. Seluruh pengujian otomatis (TypeScript, lint, build Staging, dan 28 E2E) PASS.
