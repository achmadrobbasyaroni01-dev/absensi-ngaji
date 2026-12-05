# Laporan Pemulihan Password Lokal - Absensi Ngaji Web

## Objective

Implementasikan pemulihan password lokal untuk akun Ubadan (ustad) di aplikasi PWA
Next.js `absensi_ngaji` web, tanpa kehilangan data, dengan perubahan minimal dan
terfokus, serta dokumentasi hasil pengujian.

## Latar Belakang

Login lokal memakai IndexedDB (`absensi_ngaji_db` v2). Ketika Ubadan lupa password,
tidak ada jalur pemulihan lokal. Recovery flow baru menambahkan:

1. Snapshot lokal (backup) sebelum password diubah.
2. Verifikasi backup dapat dibaca.
3. Hash password baru (algoritma sama dengan login: SHA-256 via WebCrypto + fallback).
4. Hanya `password_hash` pengguna yang diupdate; identitas akun tidak berubah.

## Perubahan

- `src/lib/backup.ts` (baru): `LocalBackup`, `BACKUP_KEY_PREFIX`, `localBackupKey`,
  `snapshotBackupData`, `readLocalBackup`, `createLocalBackup`, `updateUserPasswordHash`,
  `findAccountByUsername`, `recoverPassword`.
- `src/lib/auth.ts`: `hashPassword` kini diekspor agar recovery module bisa memakai
  algoritma hash yang sama.
- `src/app/login/page.tsx`: menambahkan link "Pemulihan Akun Lokal" ke `/login/recover`.
- `src/app/login/recover/page.tsx` (baru): halaman pemulihan dengan alur
  `lookup` -> `confirm` -> `done`, termasuk peringatan akses perangkat.
- `e2e/local-password-recovery.spec.ts` (baru): pengujian end-to-end recovery.

## Skema Backup

- Key: `absensi_ngaji_backup_v1_<username>`.
- Isi: `{ username, created_at, data: { users, kelas, santri, absensi, hafalan, target, outbox } }`.
- `createLocalBackup`: snapshot semua store; jika backup sudah ada, kembalikan yang lama
  (tidak overwrite).
- `readLocalBackup`: baca dan validasi (`data` harus ada); null jika gagal.
- Recovery wajib: backup sukses dibaca -> hash baru -> update hash -> return identitas.

## Hasil Pengujian

- `npx tsc --noEmit`: PASS.
- `npm run lint`: PASS (0 error).
- `npm run build`: PASS; route `/login/recover` terbentuk.
- `npx playwright test e2e/local-password-recovery.spec.ts`: PASS (1 passed, ~32s).

Verifikasi pada akun uji (`recoverp<stamp>`, kode kelas `KLS-RP<stamp>`):

1. Register lokal via UI (cloud di-block) + tambah data santri/absensi/hafalan/target.
2. Jalur pemulihan via `/login/recover`: username -> konfirmasi -> password baru -> sukses.
3. State `users` setelah recovery: `id`, `kelas_id`, `name`, `created_at` tetap sama;
   `password_hash` berubah (hash baru valid).
4. `outbox` dan jumlah data santri/absensi/hafalan/target tidak berubah.
5. Login dengan password lama ditolak (`Username atau password salah`).
6. Login dengan password baru sukses lokal, session `userId`/`kelasId` konsisten.
7. Login online (cloud) diverifikasi pada flow terpisah via
   `e2e/local-account-recovery.spec.ts` (login -> cloud connected -> staging).

## Langkah Pemulihan Manual (ustad_emil)

1. Buka halaman `/login`.
2. Klik "Pemulihan Akun Lokal".
3. Isi username `ustad_emil`, klik "Lanjutkan Pemulihan".
4. Konfirmasi username, isi password baru + konfirmasi password baru.
5. Klik "Perbarui Password".
6. Selesai -> klik "Ke Halaman Login" -> login dengan password baru.

## Catatan Keamanan

- Recovery hanya membuktikan akses ke perangkat/browser tempat akun lokal tersimpan.
  Ini bukan bukti identitas pemilik akun.
- Setelah recovery, akun cloud (Supabase Auth) tidak dihapus; profil cloud tidak
  dihapus/dibuat ulang; sinkronisasi cloud dapat dilakukan via login berikutnya.
- Tidak ada perubahan schema, RLS, atau produksi.
