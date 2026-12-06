'use client'

/*
 * Sesi & Rekap Harian
 * - Satu tanggal boleh punya banyak sesi (Sesi 1, 2, 3, ...).
 * - Absensi & setoran dikelola per sesi, tidak saling menimpa.
 * - Rekap harian, rekap bulanan, riwayat rentang, dan unduh CSV.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import {
  createSesi,
  deleteSesi,
  listAbsensi,
  listHafalan,
  listSantri,
  listSesi,
  updateSesi,
} from '@/lib/db'
import type { Absensi, Hafalan, Santri, SesiNgaji } from '@/lib/types'
import { ABSENSI_LABEL } from '@/lib/types'
import { exportToCSV } from '@/lib/export-utils'
import {
  buildSessionDayRows,
  buildSessionRangeRows,
  buildSessionSingleRows,
  countStatus,
  KETERANGAN_SESI_USULAN,
  monthRange,
  recordsForSesi,
  sesiLabel,
  sortSesiByNomor,
} from '@/lib/sesi'
import { formatTanggalIndonesia, todayISO } from '@/lib/utils'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  Spinner,
} from '@/components/ui'
import { SesiAbsensiEditor } from '@/components/SesiAbsensiEditor'
import { SesiSetoranEditor } from '@/components/SesiSetoranEditor'

function firstOfMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

function shiftDate(tanggal: string, delta: number): string {
  const d = new Date(`${tanggal}T00:00:00`)
  if (Number.isNaN(d.getTime())) return todayISO()
  d.setDate(d.getDate() + delta)
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function StatusBadges({ rows }: { rows: Absensi[] }) {
  const counts = countStatus(rows)
  const colors = { HADIR: 'green', IZIN: 'yellow', SAKIT: 'blue', ALFA: 'red' } as const
  return (
    <>
      {(['HADIR', 'IZIN', 'SAKIT', 'ALFA'] as const).map((status) => (
        <Badge key={status} color={colors[status]}>
          {ABSENSI_LABEL[status]}: {counts[status]}
        </Badge>
      ))}
    </>
  )
}

export default function SesiPage() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [tanggal, setTanggal] = useState(todayISO())
  const [sesiList, setSesiList] = useState<SesiNgaji[]>([])
  const [absensi, setAbsensi] = useState<Absensi[]>([])
  const [hafalan, setHafalan] = useState<Hafalan[]>([])
  const [santri, setSantri] = useState<Santri[]>([])
  const [keterangan, setKeterangan] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [editKeterangan, setEditKeterangan] = useState('')
  const [rangeFrom, setRangeFrom] = useState(firstOfMonth())
  const [rangeTo, setRangeTo] = useState(todayISO())
  const [bulan, setBulan] = useState(todayISO().slice(0, 7))
  const [santriFilter, setSantriFilter] = useState('ALL')

  const reload = useCallback(async () => {
    if (!user) return
    const [s, a, h, st] = await Promise.all([
      listSesi(user.kelasId),
      listAbsensi(user.kelasId),
      listHafalan(user.kelasId),
      listSantri(user.kelasId, true),
    ])
    setSesiList(s)
    setAbsensi(a)
    setHafalan(h)
    setSantri(st)
    setLoading(false)
  }, [user])

  useEffect(() => {
    reload()
  }, [reload])

  useEffect(() => {
    setActiveId(null)
  }, [tanggal])

  const activeSantri = useMemo(() => santri.filter((s) => !s.deleted_at), [santri])
  const santriMap = useMemo(() => new Map(santri.map((s) => [s.id, s])), [santri])
  const sesiHariIni = useMemo(
    () => sortSesiByNomor(sesiList.filter((s) => s.tanggal === tanggal)),
    [sesiList, tanggal]
  )
  const absensiHariIni = useMemo(() => absensi.filter((a) => a.tanggal === tanggal), [absensi, tanggal])
  const hafalanHariIni = useMemo(() => hafalan.filter((h) => h.tanggal === tanggal), [hafalan, tanggal])
  const activeSesi = useMemo(
    () => sesiList.find((s) => s.id === activeId) ?? null,
    [sesiList, activeId]
  )

  useEffect(() => {
    setEditKeterangan(activeSesi?.keterangan ?? '')
  }, [activeSesi])

  const exportInput = useMemo(
    () => ({ sesi: sesiList, absensi, hafalan, santriMap }),
    [sesiList, absensi, hafalan, santriMap]
  )

  const rangeEntries = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rangeFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(rangeTo)) return []
    if (rangeFrom > rangeTo) return []
    return sortSesiByNomor(sesiList)
      .filter((s) => s.tanggal >= rangeFrom && s.tanggal <= rangeTo)
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || a.nomor_sesi - b.nomor_sesi)
  }, [sesiList, rangeFrom, rangeTo])

  const monthly = useMemo(() => {
    const range = monthRange(bulan)
    if (!range) return { range: null, entries: [] as { tanggal: string; sesi: number; absensi: Absensi[]; hafalan: number }[] }
    const map = new Map<string, { tanggal: string; sesi: number; absensi: Absensi[]; hafalan: number }>()
    const get = (d: string) => {
      if (!map.has(d)) map.set(d, { tanggal: d, sesi: 0, absensi: [], hafalan: 0 })
      return map.get(d)!
    }
    for (const s of sesiList) if (s.tanggal >= range.from && s.tanggal <= range.to) get(s.tanggal).sesi += 1
    for (const a of absensi) if (a.tanggal >= range.from && a.tanggal <= range.to) get(a.tanggal).absensi.push(a)
    for (const h of hafalan) if (h.tanggal >= range.from && h.tanggal <= range.to) get(h.tanggal).hafalan += 1
    return { range, entries: [...map.values()].sort((a, b) => a.tanggal.localeCompare(b.tanggal)) }
  }, [sesiList, absensi, hafalan, bulan])

  const monthlyTotals = useMemo(() => {
    const totals = { sesi: 0, hadir: 0, izin: 0, sakit: 0, alfa: 0, setoran: 0 }
    for (const entry of monthly.entries) {
      const counts = countStatus(entry.absensi)
      totals.sesi += entry.sesi
      totals.hadir += counts.HADIR
      totals.izin += counts.IZIN
      totals.sakit += counts.SAKIT
      totals.alfa += counts.ALFA
      totals.setoran += entry.hafalan
    }
    return totals
  }, [monthly])

  const nextNomor = sesiHariIni.length > 0 ? Math.max(...sesiHariIni.map((s) => s.nomor_sesi)) + 1 : 1

  function flash(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(null), 3500)
  }

  async function handleAddSesi(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    setBusy(true)
    setError(null)
    try {
      const created = await createSesi({ kelas_id: user.kelasId, tanggal, keterangan })
      setKeterangan('')
      await reload()
      flash(`${sesiLabel(created)} ditambahkan`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah sesi')
    } finally {
      setBusy(false)
    }
  }

  async function handleUpdateSesi(e: React.FormEvent) {
    e.preventDefault()
    if (!activeSesi) return
    setBusy(true)
    setError(null)
    try {
      await updateSesi(activeSesi.id, { keterangan: editKeterangan })
      await reload()
      flash('Keterangan sesi diperbarui')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui sesi')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteSesi(sesi: SesiNgaji) {
    if (
      !window.confirm(
        `Hapus ${sesiLabel(sesi)}? Sesi hanya dapat dihapus jika tidak memiliki absensi/setoran.`
      )
    ) {
      return
    }
    setError(null)
    try {
      await deleteSesi(sesi.id)
      if (activeId === sesi.id) setActiveId(null)
      await reload()
      flash(`${sesiLabel(sesi)} dihapus`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus sesi')
    }
  }

  function handleExportTanggal() {
    const rows = buildSessionDayRows(tanggal, exportInput)
    if (rows.length <= 1) {
      setError('Tidak ada data untuk diunduh pada tanggal ini')
      return
    }
    exportToCSV(rows, `rekap-sesi-${tanggal}`)
  }

  function handleExportRentang() {
    if (rangeFrom > rangeTo) {
      setError('Tanggal awal harus sama atau sebelum tanggal akhir')
      return
    }
    const rows = buildSessionRangeRows(rangeFrom, rangeTo, exportInput)
    if (rows.length <= 1) {
      setError('Tidak ada data untuk diunduh pada rentang ini')
      return
    }
    exportToCSV(rows, `rekap-sesi-${rangeFrom}_${rangeTo}`)
  }

  function handleExportSesi(sesi: SesiNgaji) {
    exportToCSV(
      buildSessionSingleRows(sesi.id, exportInput),
      `rekap-sesi-${sesi.tanggal}-sesi-${sesi.nomor_sesi}`
    )
  }

  if (loading) return <Spinner label="Memuat sesi ngaji..." />

  return (
    <div>
      <PageHeader
        title="Sesi & Rekap"
        description="Kelola beberapa sesi dalam satu tanggal, absensi, setoran, dan unduh rekap."
        actions={
          <Button size="sm" variant="outline" onClick={handleExportTanggal}>
            Unduh CSV Tanggal Ini
          </Button>
        }
      />

      {notice ? <div className="mb-3"><Alert variant="success">{notice}</Alert></div> : null}
      {error ? <div className="mb-3"><Alert variant="error">{error}</Alert></div> : null}

      <Card className="mb-4">
        <CardContent className="pt-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="w-full sm:max-w-xs">
              <Label htmlFor="tanggalSesi">Tanggal</Label>
              <Input
                id="tanggalSesi"
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setTanggal((d) => shiftDate(d, -1))}>
                Sebelumnya
              </Button>
              <Button size="sm" variant="outline" onClick={() => setTanggal(todayISO())}>
                Hari Ini
              </Button>
              <Button size="sm" variant="outline" onClick={() => setTanggal((d) => shiftDate(d, 1))}>
                Berikutnya
              </Button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Badge color="gray">{sesiHariIni.length} sesi</Badge>
            <StatusBadges rows={absensiHariIni} />
            <Badge color="blue">{hafalanHariIni.length} setoran</Badge>
          </div>
          <p className="mt-2 text-xs text-gray-500">
            {formatTanggalIndonesia(tanggal)} · seluruh sesi pada tanggal ini dihitung terpisah.
          </p>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Tambah Sesi</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAddSesi} className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Label htmlFor="keteranganSesi">Keterangan Sesi (Sesi {nextNomor})</Label>
              <Input
                id="keteranganSesi"
                list="keteranganUsulan"
                placeholder="Contoh: Ba'da Subuh"
                value={keterangan}
                onChange={(e) => setKeterangan(e.target.value)}
              />
              <datalist id="keteranganUsulan">
                {KETERANGAN_SESI_USULAN.map((k) => (
                  <option key={k} value={k} />
                ))}
              </datalist>
              <p className="mt-1 text-xs text-gray-500">
                Nomor sesi otomatis berurutan. Keterangan boleh dikosongkan.
              </p>
            </div>
            <Button type="submit" disabled={busy}>
              {busy ? 'Menyimpan...' : 'Tambah Sesi'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Sesi pada {formatTanggalIndonesia(tanggal)}</CardTitle>
        </CardHeader>
        <CardContent>
          {sesiHariIni.length === 0 ? (
            <EmptyState
              title="Belum ada sesi"
              description="Tambahkan sesi di atas, atau simpan absensi untuk membuat Sesi 1 otomatis."
            />
          ) : (
            <ul className="space-y-3">
              {sesiHariIni.map((s) => {
                const records = recordsForSesi(absensi, hafalan, s.id)
                return (
                  <li
                    key={s.id}
                    data-testid={`sesi-card-${s.nomor_sesi}`}
                    className="rounded-lg border border-gray-200 p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">
                          Sesi {s.nomor_sesi}
                          {s.keterangan ? ` · ${s.keterangan}` : ''}
                        </p>
                        <p className="text-xs text-gray-500">{formatTanggalIndonesia(s.tanggal)}</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => setActiveId(s.id)}>
                          Kelola
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleExportSesi(s)}>
                          CSV
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => handleDeleteSesi(s)}>
                          Hapus
                        </Button>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <StatusBadges rows={records.absensi} />
                      <Badge color="blue">{records.hafalan.length} setoran</Badge>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Riwayat &amp; Unduh Rentang Tanggal</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="rangeFrom">Dari Tanggal</Label>
              <Input id="rangeFrom" type="date" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="rangeTo">Sampai Tanggal</Label>
              <Input id="rangeTo" type="date" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="santriFilter">Filter Santri (riwayat)</Label>
              <Select id="santriFilter" value={santriFilter} onChange={(e) => setSantriFilter(e.target.value)}>
                <option value="ALL">Semua santri</option>
                {santri.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nama}
                    {s.deleted_at ? ' (nonaktif)' : ''}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="mt-3">
            <Button size="sm" variant="outline" onClick={handleExportRentang}>
              Unduh CSV Rentang
            </Button>
          </div>

          <div className="mt-4">
            {rangeEntries.length === 0 ? (
              <p className="text-xs text-gray-500">Tidak ada sesi pada rentang ini.</p>
            ) : (
              <ul className="space-y-2" data-testid="riwayat-rentang">
                {rangeEntries.map((s) => {
                  const records = recordsForSesi(absensi, hafalan, s.id)
                  const detailAbs =
                    santriFilter === 'ALL'
                      ? undefined
                      : records.absensi.find((a) => a.santri_id === santriFilter)
                  const detailHaf =
                    santriFilter === 'ALL'
                      ? []
                      : records.hafalan.filter((h) => h.santri_id === santriFilter)
                  return (
                    <li key={s.id} className="rounded-lg border border-gray-200 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-gray-900">
                          {formatTanggalIndonesia(s.tanggal)} · {sesiLabel(s)}
                        </span>
                        <span className="flex flex-wrap gap-1.5">
                          <StatusBadges rows={records.absensi} />
                          <Badge color="blue">{records.hafalan.length} setoran</Badge>
                        </span>
                      </div>
                      {santriFilter !== 'ALL' ? (
                        <div className="mt-2 rounded-md bg-gray-50 px-2 py-1.5 text-xs text-gray-600">
                          <p className="font-medium text-gray-800">
                            {santriMap.get(santriFilter)?.nama ?? '-'}
                          </p>
                          <p>
                            Absensi:{' '}
                            {detailAbs ? ABSENSI_LABEL[detailAbs.status] : 'tidak tercatat pada sesi ini'}
                          </p>
                          <p>
                            Setoran:{' '}
                            {detailHaf.length === 0
                              ? 'tidak ada'
                              : detailHaf
                                  .map(
                                    (h) =>
                                      `${h.nama_surah} J${h.juz} ${h.ayat_awal}-${h.ayat_akhir}`
                                  )
                                  .join('; ')}
                          </p>
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle>Rekap Bulanan</CardTitle>
            <div className="w-full sm:w-48">
              <Input
                id="bulanRekap"
                type="month"
                value={bulan}
                onChange={(e) => setBulan(e.target.value)}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div data-testid="rekap-bulanan">
          <div className="mb-3 flex flex-wrap gap-1.5">
            <Badge color="gray">{monthlyTotals.sesi} sesi</Badge>
            <Badge color="green">Hadir: {monthlyTotals.hadir}</Badge>
            <Badge color="yellow">Izin: {monthlyTotals.izin}</Badge>
            <Badge color="blue">Sakit: {monthlyTotals.sakit}</Badge>
            <Badge color="red">Alfa: {monthlyTotals.alfa}</Badge>
            <Badge color="gray">{monthlyTotals.setoran} setoran</Badge>
          </div>
          {monthly.entries.length === 0 ? (
            <p className="text-xs text-gray-500">Belum ada data pada bulan ini.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
                  <tr>
                    <th className="py-2 pr-2">Tanggal</th>
                    <th className="py-2 pr-2">Sesi</th>
                    <th className="py-2 pr-2">H</th>
                    <th className="py-2 pr-2">I</th>
                    <th className="py-2 pr-2">S</th>
                    <th className="py-2 pr-2">A</th>
                    <th className="py-2 pr-2">Setoran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {monthly.entries.map((entry) => {
                    const counts = countStatus(entry.absensi)
                    return (
                      <tr key={entry.tanggal}>
                        <td className="py-2 pr-2 text-gray-700">{formatTanggalIndonesia(entry.tanggal)}</td>
                        <td className="py-2 pr-2 text-gray-700">{entry.sesi}</td>
                        <td className="py-2 pr-2 text-emerald-700">{counts.HADIR}</td>
                        <td className="py-2 pr-2 text-amber-700">{counts.IZIN}</td>
                        <td className="py-2 pr-2 text-blue-700">{counts.SAKIT}</td>
                        <td className="py-2 pr-2 text-red-700">{counts.ALFA}</td>
                        <td className="py-2 pr-2 text-gray-700">{entry.hafalan}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          </div>
        </CardContent>
      </Card>

      <Modal
        open={activeSesi !== null}
        title={activeSesi ? sesiLabel(activeSesi) : 'Sesi'}
        onClose={() => setActiveId(null)}
      >
        {activeSesi ? (
          <div className="space-y-5">
            <form onSubmit={handleUpdateSesi} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Label htmlFor="editKeteranganSesi">Keterangan Sesi</Label>
                <Input
                  id="editKeteranganSesi"
                  value={editKeterangan}
                  onChange={(e) => setEditKeterangan(e.target.value)}
                  placeholder="Contoh: Ba'da Ashar"
                />
              </div>
              <Button type="submit" size="sm" variant="outline" disabled={busy}>
                Simpan Keterangan
              </Button>
            </form>

            <div>
              <h4 className="mb-2 text-sm font-semibold text-gray-900">Absensi</h4>
              <SesiAbsensiEditor
                sesi={activeSesi}
                santri={activeSantri}
                absensi={absensi}
                onChanged={reload}
              />
            </div>

            <div>
              <h4 className="mb-2 text-sm font-semibold text-gray-900">Setoran Hafalan</h4>
              <SesiSetoranEditor
                sesi={activeSesi}
                santri={activeSantri}
                hafalan={hafalan}
                onChanged={reload}
              />
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
