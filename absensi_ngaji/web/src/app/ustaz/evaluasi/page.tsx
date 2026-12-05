'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import { countUniqueAyat, listAbsensi, listHafalan, listSantri, listTarget } from '@/lib/db'
import type { Absensi, Hafalan, Santri, Target } from '@/lib/types'
import {
  buildAbsensiTable,
  buildHafalanTable,
  exportToExcel,
  exportToPDF,
  type ExportTable,
} from '@/lib/export-utils'
import { formatTanggalIndonesia, todayISO } from '@/lib/utils'
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Label,
  PageHeader,
  Spinner,
} from '@/components/ui'
import { SearchableSantriSelector } from '@/components/SearchableSantriSelector'

function firstOfMonth(): string {
  const d = new Date()
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  return `${d.getFullYear()}-${m}-01`
}

interface SummaryRow {
  santri: Santri
  hadir: number
  izin: number
  sakit: number
  alfa: number
  setoran: number
  ayatLancar: number
}

export default function EvaluasiPage() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [santri, setSantri] = useState<Santri[]>([])
  const [absensi, setAbsensi] = useState<Absensi[]>([])
  const [hafalan, setHafalan] = useState<Hafalan[]>([])
  const [targets, setTargets] = useState<Target[]>([])
  const [from, setFrom] = useState(firstOfMonth())
  const [to, setTo] = useState(todayISO())
  const [santriFilter, setSantriFilter] = useState('ALL')

  const reload = useCallback(async () => {
    if (!user) return
    const [s, a, h, t] = await Promise.all([
      listSantri(user.kelasId),
      listAbsensi(user.kelasId),
      listHafalan(user.kelasId),
      listTarget(user.kelasId),
    ])
    setSantri(s)
    setAbsensi(a)
    setHafalan(h)
    setTargets(t)
    setLoading(false)
  }, [user])

  useEffect(() => {
    reload()
  }, [reload])

  const santriMap = useMemo(() => new Map(santri.map((s) => [s.id, s])), [santri])

  const filteredAbsensi = useMemo(
    () =>
      absensi.filter(
        (a) => a.tanggal >= from && a.tanggal <= to && (santriFilter === 'ALL' || a.santri_id === santriFilter)
      ),
    [absensi, from, to, santriFilter]
  )

  const filteredHafalan = useMemo(
    () =>
      hafalan.filter(
        (h) => h.tanggal >= from && h.tanggal <= to && (santriFilter === 'ALL' || h.santri_id === santriFilter)
      ),
    [hafalan, from, to, santriFilter]
  )

  const rows = useMemo<SummaryRow[]>(() => {
    const list = santriFilter === 'ALL' ? santri : santri.filter((s) => s.id === santriFilter)
    return list.map((s) => {
      const abs = filteredAbsensi.filter((a) => a.santri_id === s.id)
      const haf = filteredHafalan.filter((h) => h.santri_id === s.id)
      return {
        santri: s,
        hadir: abs.filter((a) => a.status === 'HADIR').length,
        izin: abs.filter((a) => a.status === 'IZIN').length,
        sakit: abs.filter((a) => a.status === 'SAKIT').length,
        alfa: abs.filter((a) => a.status === 'ALFA').length,
        setoran: haf.length,
        ayatLancar: countUniqueAyat(haf.filter((h) => h.penilaian === 'LANCAR')).lancar,
      }
    })
  }, [santri, santriFilter, filteredAbsensi, filteredHafalan])

  const rangeLabel = `${formatTanggalIndonesia(from)} – ${formatTanggalIndonesia(to)}`

  function summaryTable(): ExportTable {
    return {
      title: 'Evaluasi Santri',
      subtitle: rangeLabel,
      columns: ['No', 'Santri', 'Hadir', 'Izin', 'Sakit', 'Alfa', 'Setoran', 'Ayat Lancar'],
      rows: rows.map((r, i) => [
        String(i + 1),
        r.santri.nama,
        String(r.hadir),
        String(r.izin),
        String(r.sakit),
        String(r.alfa),
        String(r.setoran),
        String(r.ayatLancar),
      ]),
    }
  }

  function handleExportSummary(kind: 'pdf' | 'excel') {
    if (kind === 'pdf') exportToPDF(summaryTable(), 'evaluasi-santri')
    else exportToExcel(summaryTable(), 'evaluasi-santri')
  }

  function handleExportAbsensi(kind: 'pdf' | 'excel') {
    const table = buildAbsensiTable(filteredAbsensi, santriMap, `Laporan Absensi (${rangeLabel})`)
    if (kind === 'pdf') exportToPDF(table, 'evaluasi-absensi')
    else exportToExcel(table, 'evaluasi-absensi')
  }

  function handleExportHafalan(kind: 'pdf' | 'excel') {
    const table = buildHafalanTable(filteredHafalan, santriMap, `Laporan Hafalan (${rangeLabel})`)
    if (kind === 'pdf') exportToPDF(table, 'evaluasi-hafalan')
    else exportToExcel(table, 'evaluasi-hafalan')
  }

  if (loading) return <Spinner label="Memuat evaluasi..." />

  return (
    <div>
      <PageHeader
        title="Evaluasi & Laporan"
        description="Rekap kehadiran, hafalan, dan capaian per santri."
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => handleExportSummary('pdf')} disabled={rows.length === 0}>PDF</Button>
            <Button size="sm" variant="outline" onClick={() => handleExportSummary('excel')} disabled={rows.length === 0}>Excel</Button>
          </>
        }
      />

      <Card className="mb-4">
        <CardContent className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="from">Dari Tanggal</Label>
            <Input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="to">Sampai Tanggal</Label>
            <Input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
            <div>
              <Label htmlFor="santriFilter">Santri</Label>
              <SearchableSantriSelector
                id="santriFilter"
                name="santriFilter"
                value={santriFilter}
                onChange={setSantriFilter}
                items={santri}
                allOption
                placeholder="Cari nama santri..."
              />
            </div>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Rekap per Santri</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <EmptyState title="Belum ada santri" description="Tambahkan santri untuk melihat evaluasi." />
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
                    <tr>
                      <th className="py-2 pr-2">Santri</th>
                      <th className="py-2 pr-2">Hadir</th>
                      <th className="py-2 pr-2">Izin</th>
                      <th className="py-2 pr-2">Sakit</th>
                      <th className="py-2 pr-2">Alfa</th>
                      <th className="py-2 pr-2">Setoran</th>
                      <th className="py-2 pr-2">Ayat Lancar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {rows.map((r) => (
                      <tr key={r.santri.id}>
                        <td className="py-2.5 pr-2 font-medium text-gray-900">{r.santri.nama}</td>
                        <td className="py-2.5 pr-2 text-emerald-700">{r.hadir}</td>
                        <td className="py-2.5 pr-2 text-amber-700">{r.izin}</td>
                        <td className="py-2.5 pr-2 text-blue-700">{r.sakit}</td>
                        <td className="py-2.5 pr-2 text-red-700">{r.alfa}</td>
                        <td className="py-2.5 pr-2 text-gray-700">{r.setoran}</td>
                        <td className="py-2.5 pr-2 text-gray-900">{r.ayatLancar}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="space-y-2 md:hidden">
                {rows.map((r) => (
                  <li key={r.santri.id} className="rounded-lg border border-gray-200 p-3">
                    <p className="text-sm font-medium text-gray-900">{r.santri.nama}</p>
                    <div className="mt-1 grid grid-cols-3 gap-1 text-xs text-gray-600">
                      <span>Hadir: <strong className="text-emerald-700">{r.hadir}</strong></span>
                      <span>Izin: <strong className="text-amber-700">{r.izin}</strong></span>
                      <span>Sakit: <strong className="text-blue-700">{r.sakit}</strong></span>
                      <span>Alfa: <strong className="text-red-700">{r.alfa}</strong></span>
                      <span>Setoran: <strong>{r.setoran}</strong></span>
                      <span>Ayat: <strong>{r.ayatLancar}</strong></span>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Ekspor Absensi</CardTitle>
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" onClick={() => handleExportAbsensi('pdf')} disabled={filteredAbsensi.length === 0}>PDF</Button>
                <Button size="sm" variant="outline" onClick={() => handleExportAbsensi('excel')} disabled={filteredAbsensi.length === 0}>Excel</Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-gray-600">{filteredAbsensi.length} catatan absensi pada rentang ini.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Ekspor Hafalan</CardTitle>
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" onClick={() => handleExportHafalan('pdf')} disabled={filteredHafalan.length === 0}>PDF</Button>
                <Button size="sm" variant="outline" onClick={() => handleExportHafalan('excel')} disabled={filteredHafalan.length === 0}>Excel</Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-gray-600">
              {filteredHafalan.length} setoran hafalan · {targets.length} target terdaftar.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
