/*
 * Helper domain sesi ngaji - Absensi Ngaji Web PWA
 * Label, ringkasan, dan penyusunan baris CSV rekap harian/per sesi.
 */

import type { Absensi, AbsensiStatus, Hafalan, Santri, SesiNgaji } from './types'
import { ABSENSI_LABEL, PENILAIAN_LABEL } from './types'

export const KETERANGAN_SESI_USULAN = [
  "Ba'da Subuh",
  "Ba'da Ashar",
  "Ba'da Maghrib",
  "Ba'da Isya",
  'Pagi',
  'Siang',
  'Sore',
  'Malam',
]

export function sesiLabel(
  sesi: Pick<SesiNgaji, 'nomor_sesi' | 'keterangan'> | null | undefined
): string {
  if (!sesi) return 'Tanpa Sesi'
  return sesi.keterangan ? `Sesi ${sesi.nomor_sesi} - ${sesi.keterangan}` : `Sesi ${sesi.nomor_sesi}`
}

export function sortSesiByNomor(list: SesiNgaji[]): SesiNgaji[] {
  return [...list].sort((a, b) => a.nomor_sesi - b.nomor_sesi)
}

export function emptyStatusCount(): Record<AbsensiStatus, number> {
  return { HADIR: 0, IZIN: 0, SAKIT: 0, ALFA: 0 }
}

export function countStatus(rows: Absensi[]): Record<AbsensiStatus, number> {
  const counts = emptyStatusCount()
  for (const row of rows) counts[row.status] += 1
  return counts
}

export function recordsForSesi(
  absensi: Absensi[],
  hafalan: Hafalan[],
  sesiId: string
): { absensi: Absensi[]; hafalan: Hafalan[] } {
  return {
    absensi: absensi.filter((a) => a.sesi_id === sesiId),
    hafalan: hafalan.filter((h) => h.sesi_id === sesiId),
  }
}

/** `YYYY-MM` -> rentang tanggal awal/akhir bulan. */
export function monthRange(month: string): { from: string; to: string } | null {
  if (!/^\d{4}-\d{2}$/.test(month)) return null
  const [year, mon] = month.split('-').map(Number)
  if (mon < 1 || mon > 12) return null
  const lastDay = new Date(year, mon, 0).getDate()
  return {
    from: `${month}-01`,
    to: `${month}-${String(lastDay).padStart(2, '0')}`,
  }
}

export function enumerateDates(from: string, to: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return []
  const start = new Date(`${from}T00:00:00`)
  const end = new Date(`${to}T00:00:00`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return []
  const dates: string[] = []
  const cursor = new Date(start)
  while (cursor <= end) {
    const m = `${cursor.getMonth() + 1}`.padStart(2, '0')
    const d = `${cursor.getDate()}`.padStart(2, '0')
    dates.push(`${cursor.getFullYear()}-${m}-${d}`)
    cursor.setDate(cursor.getDate() + 1)
  }
  return dates
}

// === CSV rekap ===

export const SESSION_CSV_HEADER = [
  'Tanggal',
  'Nomor Sesi',
  'Keterangan Sesi',
  'Santri',
  'Status Absensi',
  'Surah',
  'Juz',
  'Ayat Awal',
  'Ayat Akhir',
  'Penilaian',
  'Catatan Setoran',
  'Catatan Absensi',
]

export interface SessionExportInput {
  sesi: SesiNgaji[]
  absensi: Absensi[]
  hafalan: Hafalan[]
  santriMap: Map<string, Santri>
}

function rowsForGroup(
  tanggal: string,
  nomor: string,
  keterangan: string,
  abs: Absensi[],
  haf: Hafalan[],
  santriMap: Map<string, Santri>
): string[][] {
  const rows: string[][] = []
  const santriIds = new Set<string>([...abs.map((a) => a.santri_id), ...haf.map((h) => h.santri_id)])
  if (santriIds.size === 0) {
    rows.push([
      tanggal,
      nomor,
      keterangan,
      '-',
      '-',
      '',
      '',
      '',
      '',
      '',
      '',
      'Tidak ada catatan pada sesi ini',
    ])
    return rows
  }

  const nameOf = (id: string) => santriMap.get(id)?.nama ?? '-'
  const sorted = [...santriIds].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'id'))
  for (const santriId of sorted) {
    const absensi = abs.find((a) => a.santri_id === santriId)
    const setoran = haf.filter((h) => h.santri_id === santriId)
    const base = [
      tanggal,
      nomor,
      keterangan,
      nameOf(santriId),
      absensi ? ABSENSI_LABEL[absensi.status] : '-',
    ]
    if (setoran.length === 0) {
      rows.push([...base, '', '', '', '', '', '', absensi?.catatan ?? ''])
      continue
    }
    for (const h of setoran) {
      rows.push([
        ...base,
        h.nama_surah,
        String(h.juz),
        String(h.ayat_awal),
        String(h.ayat_akhir),
        PENILAIAN_LABEL[h.penilaian],
        h.catatan ?? '',
        absensi?.catatan ?? '',
      ])
    }
  }
  return rows
}

/** Baris CSV untuk satu tanggal: seluruh sesi pada tanggal itu, terpisah per sesi. */
export function buildSessionDayRows(tanggal: string, input: SessionExportInput): string[][] {
  const rows: string[][] = [SESSION_CSV_HEADER]
  const daySesi = sortSesiByNomor(input.sesi.filter((s) => s.tanggal === tanggal))
  const known = new Set(daySesi.map((s) => s.id))

  for (const sesi of daySesi) {
    rows.push(
      ...rowsForGroup(
        tanggal,
        String(sesi.nomor_sesi),
        sesi.keterangan,
        input.absensi.filter((a) => a.sesi_id === sesi.id),
        input.hafalan.filter((h) => h.sesi_id === sesi.id),
        input.santriMap
      )
    )
  }

  // Data lama / cloud yang belum memiliki sesi tetap ikut terekspor.
  const orphanAbs = input.absensi.filter(
    (a) => a.tanggal === tanggal && (!a.sesi_id || !known.has(a.sesi_id))
  )
  const orphanHaf = input.hafalan.filter(
    (h) => h.tanggal === tanggal && (!h.sesi_id || !known.has(h.sesi_id))
  )
  if (orphanAbs.length > 0 || orphanHaf.length > 0) {
    rows.push(...rowsForGroup(tanggal, '-', 'Tanpa Sesi', orphanAbs, orphanHaf, input.santriMap))
  }
  return rows
}

/** Baris CSV untuk rentang tanggal (semua sesi, tetap terpisah per sesi). */
export function buildSessionRangeRows(
  from: string,
  to: string,
  input: SessionExportInput
): string[][] {
  const dates = new Set<string>()
  for (const s of input.sesi) if (s.tanggal >= from && s.tanggal <= to) dates.add(s.tanggal)
  for (const a of input.absensi) if (a.tanggal >= from && a.tanggal <= to) dates.add(a.tanggal)
  for (const h of input.hafalan) if (h.tanggal >= from && h.tanggal <= to) dates.add(h.tanggal)

  const rows: string[][] = [SESSION_CSV_HEADER]
  for (const tanggal of [...dates].sort()) {
    rows.push(...buildSessionDayRows(tanggal, input).slice(1))
  }
  return rows
}

/** Baris CSV untuk satu sesi tertentu. */
export function buildSessionSingleRows(sesiId: string, input: SessionExportInput): string[][] {
  const sesi = input.sesi.find((s) => s.id === sesiId)
  if (!sesi) return [SESSION_CSV_HEADER]
  return [
    SESSION_CSV_HEADER,
    ...rowsForGroup(
      sesi.tanggal,
      String(sesi.nomor_sesi),
      sesi.keterangan,
      input.absensi.filter((a) => a.sesi_id === sesi.id),
      input.hafalan.filter((h) => h.sesi_id === sesi.id),
      input.santriMap
    ),
  ]
}
