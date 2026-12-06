'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import { countUniqueAyat, listAbsensi, listHafalan, listSantri, listSesi, listTarget } from '@/lib/db'
import type { Absensi, Hafalan, Santri, SesiNgaji, Target } from '@/lib/types'
import { ABSENSI_LABEL, PENILAIAN_LABEL } from '@/lib/types'
import { sesiLabel } from '@/lib/sesi'
import {
  buildAbsensiTable,
  buildHafalanTable,
  exportToCSV,
  exportToExcel,
  exportToPDF,
  type ExportTable,
} from '@/lib/export-utils'
import { buildSessionRangeRows } from '@/lib/sesi'
import { formatTanggalIndonesia, todayISO } from '@/lib/utils'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Label,
  PageHeader,
  Select,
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
  const [sesiList, setSesiList] = useState<SesiNgaji[]>([])
  const [from, setFrom] = useState(firstOfMonth())
  const [to, setTo] = useState(todayISO())
  const [santriFilter, setSantriFilter] = useState('ALL')
  const [sesiFilter, setSesiFilter] = useState('ALL')

  const reload = useCallback(async () => {
    if (!user) return
    const [s, a, h, t, sesi] = await Promise.all([
      listSantri(user.kelasId),
      listAbsensi(user.kelasId),
      listHafalan(user.kelasId),
      listTarget(user.kelasId),
      listSesi(user.kelasId),
    ])
    setSantri(s)
    setAbsensi(a)
    setHafalan(h)
    setTargets(t)
    setSesiList(sesi)
    setLoading(false)
  }, [user])

  useEffect(() => {
    reload()
  }, [reload])

  const santriMap = useMemo(() => new Map(santri.map((s) => [s.id, s])), [santri])
  const sesiMap = useMemo(() => new Map(sesiList.map((s) => [s.id, s])), [sesiList])

  const filteredAbsensi = useMemo(
    () =>
      absensi.filter(
        (a) =>
          a.tanggal >= from &&
          a.tanggal <= to &&
          (santriFilter === 'ALL' || a.santri_id === santriFilter) &&
          (sesiFilter === 'ALL' || a.sesi_id === sesiFilter)
      ),
    [absensi, from, to, santriFilter, sesiFilter]
  )

  const filteredHafalan = useMemo(
    () =>
      hafalan.filter(
        (h) =>
          h.tanggal >= from &&
          h.tanggal <= to &&
          (santriFilter === 'ALL' || h.santri_id === santriFilter) &&
          (sesiFilter === 'ALL' || h.sesi_id === sesiFilter)
      ),
    [hafalan, from, to, santriFilter, sesiFilter]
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
    const table = buildAbsensiTable(filteredAbsensi, santriMap, `Laporan Absensi (${rangeLabel})`, sesiMap)
    if (kind === 'pdf') exportToPDF(table, 'evaluasi-absensi')
    else exportToExcel(table, 'evaluasi-absensi')
  }

  function handleExportHafalan(kind: 'pdf' | 'excel') {
    const table = buildHafalanTable(filteredHafalan, santriMap, `Laporan Hafalan (${rangeLabel})`, sesiMap)
    if (kind === 'pdf') exportToPDF(table, 'evaluasi-hafalan')
    else exportToExcel(table, 'evaluasi-hafalan')
  }

  function handleExportCSV() {
    const usedSesi = new Set(
      [...filteredAbsensi.map((a) => a.sesi_id), ...filteredHafalan.map((h) => h.sesi_id)].filter(
        (id): id is string => Boolean(id)
      )
    )
    const hasFilter = santriFilter !== 'ALL' || sesiFilter !== 'ALL'
    const sesiForCsv = sesiList.filter(
      (s) =>
        s.tanggal >= from &&
        s.tanggal <= to &&
        (!hasFilter || usedSesi.has(s.id))
    )
    const rows = buildSessionRangeRows(from, to, {
      sesi: sesiForCsv,
      absensi: filteredAbsensi,
      hafalan: filteredHafalan,
      santriMap,
    })
    exportToCSV(rows, `rekap-sesi-${from}_${to}`)
  }

  if (loading) return <Spinner label="Memuat evaluasi..." />

  return (
    <div>
      <PageHeader
        title="Evaluasi & Laporan"
        description="Rekap kehadiran, hafalan, dan capaian per santri."
        actions={
          <>
            <Button size="sm" variant="outline" onClick={handleExportCSV} disabled={filteredAbsensi.length === 0 && filteredHafalan.length === 0}>CSV</Button>
            <Button size="sm" variant="outline" onClick={() => handleExportSummary('pdf')} disabled={rows.length === 0}>PDF</Button>
            <Button size="sm" variant="outline" onClick={() => handleExportSummary('excel')} disabled={rows.length === 0}>Excel</Button>
          </>
        }
      />

      <Card className="mb-4">
        <CardContent className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-4">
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
            <div>
              <Label htmlFor="sesiFilter">Sesi</Label>
              <Select id="sesiFilter" value={sesiFilter} onChange={(e) => setSesiFilter(e.target.value)}>
                <option value="ALL">Semua sesi</option>
                {[...sesiList]
                  .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || a.nomor_sesi - b.nomor_sesi)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatTanggalIndonesia(s.tanggal)} · {sesiLabel(s)}
                    </option>
                  ))}
              </Select>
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

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Riwayat Detail (rentang &amp; filter aktif)</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-sm font-medium text-gray-700">
                Absensi ({filteredAbsensi.length})
              </p>
              {filteredAbsensi.length === 0 ? (
                <p className="text-xs text-gray-500">Tidak ada catatan absensi.</p>
              ) : (
                <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {filteredAbsensi.map((a) => (
                    <li key={a.id} className="rounded-lg border border-gray-200 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-gray-900">
                          {santriMap.get(a.santri_id)?.nama ?? '-'}
                        </span>
                        <Badge
                          color={
                            a.status === 'HADIR'
                              ? 'green'
                              : a.status === 'IZIN'
                                ? 'yellow'
                                : a.status === 'SAKIT'
                                  ? 'blue'
                                  : 'red'
                          }
                        >
                          {ABSENSI_LABEL[a.status]}
                        </Badge>
                      </div>
                      <p className="mt-1 text-gray-500">
                        {formatTanggalIndonesia(a.tanggal)} ·{' '}
                        {a.sesi_id && sesiMap.get(a.sesi_id)
                          ? sesiLabel(sesiMap.get(a.sesi_id))
                          : 'Tanpa Sesi'}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-gray-700">
                Setoran Hafalan ({filteredHafalan.length})
              </p>
              {filteredHafalan.length === 0 ? (
                <p className="text-xs text-gray-500">Tidak ada catatan setoran.</p>
              ) : (
                <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {filteredHafalan.map((h) => (
                    <li key={h.id} className="rounded-lg border border-gray-200 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-gray-900">
                          {santriMap.get(h.santri_id)?.nama ?? '-'}
                        </span>
                        <Badge color={h.penilaian === 'LANCAR' ? 'green' : h.penilaian === 'PERLU_DIULANG' ? 'yellow' : 'blue'}>
                          {PENILAIAN_LABEL[h.penilaian]}
                        </Badge>
                      </div>
                      <p className="mt-1 text-gray-500">
                        {formatTanggalIndonesia(h.tanggal)} ·{' '}
                        {h.sesi_id && sesiMap.get(h.sesi_id) ? sesiLabel(sesiMap.get(h.sesi_id)) : 'Tanpa Sesi'}
                      </p>
                      <p className="mt-1 text-gray-600">
                        {h.nama_surah} · Juz {h.juz} · Ayat {h.ayat_awal}-{h.ayat_akhir}
                        {h.catatan ? ` · ${h.catatan}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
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
