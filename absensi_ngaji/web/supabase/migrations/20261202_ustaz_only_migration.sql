-- ============================================================
-- LEGACY / JANGAN DIJALANKAN
-- File ini memiliki urutan FK yang salah, INDEX di dalam
-- CREATE TABLE, dan policy INTEGER = UUID. Gunakan:
--   supabase/migrations/20261203_absensi_ngaji_initial_schema.sql
-- File ini dipertahankan hanya sebagai riwayat.
-- ============================================================

-- SQL Migration for Absensi Ngaji Fase A
-- Ustaz-only implementation: satu akun Ustaz = satu kelas

-- Tabel users - hanya Ustaz
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  name VARCHAR(100) NOT NULL,
  kelas_id INTEGER,
  created_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (kelas_id) REFERENCES kelas(id)
);

-- Tabel kelas - satu Ustaz punya satu kelas
CREATE TABLE IF NOT EXISTS kelas (
  id SERIAL PRIMARY KEY,
  kode_kelas VARCHAR(20) UNIQUE NOT NULL,
  nama_kelas VARCHAR(50) NOT NULL,
  ustaz_id INTEGER UNIQUE,
  created_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (ustaz_id) REFERENCES users(id)
);

-- Tabel santri - terkelas di bawah Ustaz
CREATE TABLE IF NOT EXISTS santri (
  id SERIAL PRIMARY KEY,
  nama VARCHAR(100) NOT NULL,
  kelas_id INTEGER NOT NULL,
  masa_masuk DATE NOT NULL,
  jenis_kelamin VARCHAR(10),
  created_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (kelas_id) REFERENCES kelas(id)
);

-- Tabel absensi - 4 status: HADIR, IZIN, SAKIT, ALFA
CREATE TABLE IF NOT EXISTS absensi (
  id SERIAL PRIMARY KEY,
  kelas_id INTEGER NOT NULL,
  santri_id INTEGER NOT NULL,
  tanggal DATE NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('HADIR','IZIN','SAKIT','ALFA')),
  catatan TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  FOREIGN KEY (kelas_id) REFERENCES kelas(id),
  FOREIGN KEY (santri_id) REFERENCES santri(id),
  UNIQUE (kelas_id, santri_id, tanggal)
);

-- Row Level Security (RLS) Policies
-- These policies ensure Ustaz-only access

-- Users table: Ustaz bisa melihat data dirinya sendiri
CREATE POLICY "ustaz_can_read_own_profile" ON users
  FOR SELECT USING (auth.uid()::text = id::text);

-- Kelas table: Ustaz bisa membaca/ mengubah kelasnya sendiri
CREATE POLICY "ustaz_can_read_own_kelas" ON kelas
  FOR SELECT USING (auth.uid()::text = ustaz_id::text);

CREATE POLICY "ustaz_can_update_own_kelas" ON kelas
  FOR UPDATE USING (auth.uid()::text = ustaz_id::text);

-- Santri table: Ustaz bisa CRUD santri di kelasnya
CREATE POLICY "ustaz_can_read_own_santri" ON santri
  FOR SELECT USING (EXISTS (SELECT 1 FROM kelas WHERE kelas.id = kelas_id AND ustaz_id = auth.uid()));

CREATE POLICY "ustaz_can_insert_own_santri" ON santri
  FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM kelas WHERE kelas.id = kelas_id AND ustaz_id = auth.uid()));

CREATE POLICY "ustaz_can_update_own_santri" ON santri
  FOR UPDATE USING (EXISTS (SELECT 1 FROM kelas WHERE kelas.id = kelas_id AND ustaz_id = auth.uid()));

CREATE POLICY "ustaz_can_delete_own_santri" ON santri
  FOR DELETE USING (EXISTS (SELECT 1 FROM kelas WHERE kelas.id = kelas_id AND ustaz_id = auth.uid()));

-- Absensi table: Ustaz bisa CRUD absensi kelasnya
CREATE POLICY "ustaz_can_read_own_absensi" ON absensi
  FOR SELECT USING (EXISTS (SELECT 1 FROM kelas WHERE kelas.id = kelas_id AND ustaz_id = auth.uid()));

CREATE POLICY "ustaz_can_insert_own_absensi" ON absensi
  FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM kelas WHERE kelas.id = kelas_id AND ustaz_id = auth.uid()));

CREATE POLICY "ustaz_can_update_own_absensi" ON absensi
  FOR UPDATE USING (EXISTS (SELECT 1 FROM kelas WHERE kelas.id = kelas_id AND ustaz_id = auth.uid()));

CREATE POLICY "ustaz_can_delete_own_absensi" ON absensi
  FOR DELETE USING (EXISTS (SELECT 1 FROM kelas WHERE kelas.id = kelas_id AND ustaz_id = auth.uid()));

-- Komentar
-- Policy ini menghapaksn akses publik ke seluruh tabel.
-- Setiap policy di atas memerlukan bahwa user yang autentikasi
-- memiliki uid yang cocok dengan ustaz_id di tabel kelas.