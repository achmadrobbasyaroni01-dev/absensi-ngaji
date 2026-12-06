-- ============================================================
-- Absensi Ngaji - safe additive: santri soft delete (preserve riwayat)
-- File: supabase/migrations/20261205_absensi_ngaji_santri_soft_delete.sql
--
-- Jalankan SETELAH 20261203_absensi_ngaji_initial_schema.sql
-- HANYA jika project sudah menerapkan migration awal (tabel sudah ada).
--
-- Keamanan:
--   * TIDAK DROP TABLE / TRUNCATE / DELETE data.
--   * Hanya ADD COLUMN IF NOT EXISTS (non-destructive, idempotent).
--   * Tidak menghapus absensi/hafalan; FK on delete restrict tetap melindungi.
--   * Kolom baru nullable; data lama tidak berubah.
--   * RLS tidak berubah (santri tetap `owns_kelas`).
-- ============================================================

alter table public.santri add column if not exists deleted_at timestamptz;

-- Supabase PostgREST reload schema
notify pgrst, 'reload schema';
