/*
 * Export utilities - Absensi Ngaji Web PWA
 * PDF memakai jsPDF, Excel memakai SheetJS (@e965/xlsx, fork maintained SheetJS 0.20.x).
 */

import { jsPDF } from 'jspdf'
import * as XLSX from '@e965/xlsx'
import { downloadBlob, formatTanggalIndonesia, sanitizeFilename } from './utils'
import type { Absensi, Hafalan, Santri, Target } from './types'
import { ABSENSI_LABEL, PENILAIAN_LABEL } from './types'

export interface ExportTable {
  title: string
  subtitle?: string
  columns: string[]
  rows: string[][]
}

export function exportToPDF(table: ExportTable, filename: string): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 14
  let y = 20

  doc.setFontSize(15)
  doc.text(table.title, margin, y)
  y += 7
  if (table.subtitle) {
    doc.setFontSize(10)
    doc.setTextColor(90)
    doc.text(table.subtitle, margin, y)
    doc.setTextColor(0)
    y += 8
  } else {
    y += 4
  }

  const usable = pageWidth - margin * 2
  const colWidth = usable / Math.max(table.columns.length, 1)
  const rowHeight = 8

  const drawHeader = () => {
    doc.setFontSize(9)
    doc.setFillColor(16, 122, 87)
    doc.setTextColor(255, 255, 255)
    doc.rect(margin, y, usable, rowHeight, 'F')
    table.columns.forEach((col, i) => {
      doc.text(String(col).slice(0, 24), margin + i * colWidth + 2, y + 5.5)
    })
    y += rowHeight
    doc.setTextColor(0)
  }

  drawHeader()

  doc.setFontSize(8)
  table.rows.forEach((row, idx) => {
    if (y > 275) {
      doc.addPage()
      y = 20
      drawHeader()
      doc.setFontSize(8)
    }
    if (idx % 2 === 0) {
      doc.setFillColor(244, 245, 247)
      doc.rect(margin, y, usable, rowHeight, 'F')
    }
    row.forEach((cell, i) => {
      doc.text(String(cell).slice(0, 26), margin + i * colWidth + 2, y + 5.5)
    })
    doc.setDrawColor(225)
    doc.line(margin, y + rowHeight, margin + usable, y + rowHeight)
    y += rowHeight
  })

  if (table.rows.length === 0) {
    doc.setFontSize(9)
    doc.setTextColor(120)
    doc.text('Tidak ada data.', margin, y + 6)
  }

  doc.save(`${sanitizeFilename(filename)}.pdf`)
}

export function exportToExcel(table: ExportTable, filename: string): void {
  const aoa: (string | number)[][] = [[table.title], []]
  if (table.subtitle) aoa.push([table.subtitle])
  aoa.push(table.columns)
  table.rows.forEach((row) => aoa.push(row))
  const worksheet = XLSX.utils.aoa_to_sheet(aoa)
  worksheet['!cols'] = table.columns.map((c) => ({ wch: Math.max(12, c.length + 2) }))
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Laporan')
  const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  downloadBlob(blob, `${sanitizeFilename(filename)}.xlsx`)
}

// === Builders ===

export function buildAbsensiTable(
  absensi: Absensi[],
  santriMap: Map<string, Santri>,
  title = 'Laporan Absensi'
): ExportTable {
  const rows = absensi.map((a, i) => [
    String(i + 1),
    santriMap.get(a.santri_id)?.nama ?? '-',
    formatTanggalIndonesia(a.tanggal),
    ABSENSI_LABEL[a.status],
    a.catatan ?? '-',
  ])
  return { title, columns: ['No', 'Santri', 'Tanggal', 'Status', 'Catatan'], rows }
}

export function buildHafalanTable(
  hafalan: Hafalan[],
  santriMap: Map<string, Santri>,
  title = 'Laporan Hafalan'
): ExportTable {
  const rows = hafalan.map((h, i) => [
    String(i + 1),
    santriMap.get(h.santri_id)?.nama ?? '-',
    formatTanggalIndonesia(h.tanggal),
    h.nama_surah,
    String(h.juz),
    `${h.ayat_awal}-${h.ayat_akhir}`,
    PENILAIAN_LABEL[h.penilaian],
  ])
  return {
    title,
    columns: ['No', 'Santri', 'Tanggal', 'Surah', 'Juz', 'Ayat', 'Penilaian'],
    rows,
  }
}

export function buildTargetTable(
  targets: Target[],
  santriMap: Map<string, Santri>,
  title = 'Laporan Target Hafalan'
): ExportTable {
  const rows = targets.map((t, i) => {
    const sisa = Math.max(0, t.target_ayat - t.realized_ayat)
    return [
      String(i + 1),
      santriMap.get(t.santri_id)?.nama ?? '-',
      t.periode,
      String(t.target_ayat),
      String(t.realized_ayat),
      String(sisa),
      t.realized_ayat >= t.target_ayat ? 'Tercapai' : 'Belum Tercapai',
    ]
  })
  return {
    title,
    columns: ['No', 'Santri', 'Periode', 'Target', 'Realisasi', 'Sisa', 'Status'],
    rows,
  }
}
