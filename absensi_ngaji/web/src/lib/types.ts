/*
 * Domain types - Absensi Ngaji Web PWA
 * Satu Ustaz = satu akun = satu kelas. Santri tidak punya akun.
 * Status absensi: HADIR, IZIN, SAKIT, ALFA.
 * Penilaian hafalan: LANCAR, PERLU_DIULANG, BARU.
 */

export type AbsensiStatus = 'HADIR' | 'IZIN' | 'SAKIT' | 'ALFA'
export type Penilaian = 'LANCAR' | 'PERLU_DIULANG' | 'BARU'
export type Periode = 'harian' | 'mingguan' | 'bulanan'
export type SyncStatus = 'pending' | 'synced' | 'failed'
export type Operation = 'insert' | 'update' | 'delete'

export const ABSENSI_STATUS: AbsensiStatus[] = ['HADIR', 'IZIN', 'SAKIT', 'ALFA']

export const ABSENSI_LABEL: Record<AbsensiStatus, string> = {
  HADIR: 'Hadir',
  IZIN: 'Izin',
  SAKIT: 'Sakit',
  ALFA: 'Alfa',
}

export const PENILAIAN_LABEL: Record<Penilaian, string> = {
  LANCAR: 'Lancar',
  PERLU_DIULANG: 'Perlu Diulang',
  BARU: 'Baru Disetorkan',
}

export interface UserRecord {
  id: string
  username: string
  password_hash: string
  name: string
  kelas_id: string
  created_at: string
}

export interface Kelas {
  id: string
  kode_kelas: string
  nama_kelas: string
  ustaz_id: string
  created_at: string
}

export interface Santri {
  id: string
  nama: string
  kelas_id: string
  masa_masuk: string
  jenis_kelamin: 'L' | 'P' | ''
  created_at: string
  /** Soft delete: santri dinonaktifkan tanpa menghapus riwayat absensi/hafalan. */
  deleted_at?: string
}

/**
 * Sesi kegiatan ngaji pada satu tanggal.
 * Satu tanggal boleh memiliki banyak sesi (Sesi 1, 2, 3, ...).
 * `id` adalah ID stabil perangkat (dipakai sebagai `client_id` di cloud).
 */
export interface SesiNgaji {
  id: string
  kelas_id: string
  tanggal: string
  nomor_sesi: number
  keterangan: string
  created_at: string
  updated_at: string
}

export interface Absensi {
  id: string
  kelas_id: string
  santri_id: string
  tanggal: string
  status: AbsensiStatus
  catatan?: string
  created_at: string
  /** Sesi kegiatan pemilik catatan. Data lama tanpa sesi tetap dibaca. */
  sesi_id?: string
}

export interface Hafalan {
  id: string
  kelas_id: string
  santri_id: string
  tanggal: string
  nama_surah: string
  juz: number
  ayat_awal: number
  ayat_akhir: number
  penilaian: Penilaian
  catatan?: string
  created_at: string
  /** Sesi kegiatan pemilik catatan. Data lama tanpa sesi tetap dibaca. */
  sesi_id?: string
}

export interface Target {
  id: string
  kelas_id: string
  santri_id: string
  periode: Periode
  target_ayat: number
  realized_ayat: number
  created_at: string
}

export interface OutboxItem {
  id?: number
  entity_type: 'users' | 'kelas' | 'santri' | 'sesi' | 'absensi' | 'hafalan' | 'target'
  entity_id: string
  operation: Operation
  payload: unknown
  created_at: string
  sync_status: SyncStatus
  sync_count: number
  last_error?: string
  /**
   * Identitas pemilik antrean (id akun Ustaz lokal yang membuat perubahan).
   * Item hanya boleh dikirim saat sesi aktif == owner_id.
   * Item lama tanpa owner_id tidak pernah dikirim (keamanan: bukti kepemilikan tidak ada).
   */
  owner_id?: string
}

export interface Session {
  userId: string
  username: string
  name: string
  kelasId: string
  at: number
}

export interface Ustaz {
  id: string
  username: string
  name: string
  kelasId: string
  kelasKode: string
  kelasNama: string
}

export interface Stats {
  totalSantri: number
  hadirHariIni: number
  izinHariIni: number
  sakitHariIni: number
  alfaHariIni: number
  totalSetoran: number
  setoranHariIni: number
  ayatUnikHariIni: number
  targetAktif: number
}
