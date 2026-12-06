'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import {
  deleteAbsensi,
  ensureSesiForDate,
  listAbsensi,
  listSantri,
  listSesi,
  upsertAbsensi,
} from '@/lib/db'
import type { Absensi, AbsensiStatus, Santri, SesiNgaji } from '@/lib/types'
import { ABSENSI_LABEL, ABSENSI_STATUS } from '@/lib/types'
import { sesiLabel } from '@/lib/sesi'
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
  PageHeader,
  Select,
  Spinner,
} from '@/components/ui'
import { cn } from '@/lib/utils'

const STATUS_COLOR: Record<AbsensiStatus, 'green' | 'yellow' | 'blue' | 'red'> = {
  HADIR: 'green',
  IZIN: 'yellow',
  SAKIT: 'blue',
  ALFA: 'red',
}

const STATUS_ACTIVE: Record<AbsensiStatus, string> = {
  HADIR: 'bg-emerald-600 text-white border-emerald-600',
  IZIN: 'bg-amber-500 text-white border-amber-500',
  SAKIT: 'bg-blue-600 text-white border-blue-600',
  ALFA: 'bg-red-600 text-white border-red-600',
}

export default function AbsensiPage() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [santri, setSantri] = useState<Santri[]>([])
  const [absensi, setAbsensi] = useState<Absensi[]>([])
  const [sesiList, setSesiList] = useState<SesiNgaji[]>([])
  const [tanggal, setTanggal] = useState(todayISO())
  const [selectedSesiId, setSelectedSesiId] = useState('')
  const [marks, setMarks] = useState<Record<string, AbsensiStatus>>({})
  const [filter, setFilter] = useState<AbsensiStatus | 'ALL'>('ALL')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!user) return
    const [s, a, sesi] = await Promise.all([
      listSantri(user.kelasId),
      listAbsensi(user.kelasId),
      listSesi(user.kelasId),
    ])
    setSantri(s)
    setAbsensi(a)
    setSesiList(sesi)
    setLoading(false)
  }, [user])

  useEffect(() => {
    reload()
  }, [reload])

  const sesiHariIni = useMemo(
    () =>
      sesiList
        .filter((s) => s.tanggal === tanggal)
        .sort((a, b) => a.nomor_sesi - b.nomor_sesi),
    [sesiList, tanggal]
  )

  const selectedSesi = useMemo(
    () => sesiHariIni.find((s) => s.id === selectedSesiId) ?? null,
    [sesiHariIni, selectedSesiId]
  )

  // Pilihan sesi selalu valid untuk tanggal yang sedang dibuka.
  useEffect(() => {
    setSelectedSesiId((prev) =>
      sesiHariIni.some((s) => s.id === prev)
        ? prev
        : (sesiHariIni[sesiHariIni.length - 1]?.id ?? '')
    )
  }, [sesiHariIni])

  useEffect(() => {
    const existing = absensi.filter((a) => {
      if (a.tanggal !== tanggal) return false
      return selectedSesiId ? a.sesi_id === selectedSesiId : !a.sesi_id
    })
    const map: Record<string, AbsensiStatus> = {}
    existing.forEach((a) => {
      map[a.santri_id] = a.status
    })
    setMarks(map)
  }, [absensi, tanggal, selectedSesiId])

  const santriMap = useMemo(() => new Map(santri.map((s) => [s.id, s])), [santri])
  const sesiMap = useMemo(() => new Map(sesiList.map((s) => [s.id, s])), [sesiList])

  const dateAbsensi = useMemo(
    () =>
      absensi.filter((a) => {
        if (a.tanggal !== tanggal) return false
        return selectedSesiId ? a.sesi_id === selectedSesiId : !a.sesi_id
      }),
    [absensi, tanggal, selectedSesiId]
  )
  const summary = useMemo(() => {
    const base = { HADIR: 0, IZIN: 0, SAKIT: 0, ALFA: 0 } as Record<AbsensiStatus, number>
    dateAbsensi.forEach((a) => {
      base[a.status] += 1
    })
    return base
  }, [dateAbsensi])

  const history = useMemo(
    () => (filter === 'ALL' ? absensi : absensi.filter((a) => a.status === filter)),
    [absensi, filter]
  )

  function flash(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(null), 3500)
  }

  function setMark(santriId: string, status: AbsensiStatus) {
    setMarks((prev) => ({ ...prev, [santriId]: status }))
  }

  function markAllHadir() {
    const next: Record<string, AbsensiStatus> = { ...marks }
    santri.forEach((s) => {
      next[s.id] = 'HADIR'
    })
    setMarks(next)
  }

  async function handleSave() {
    if (!user) return
    if (santri.length === 0) {
      setError('Belum ada santri. Tambahkan santri terlebih dahulu.')
      return
    }
    const entries = Object.entries(marks)
    if (entries.length === 0) {
      setError('Pilih status minimal untuk satu santri.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      // Absensi baru selalu terhubung ke sesi: sesi terpilih atau Sesi 1 otomatis.
      const sesi = selectedSesi ?? (await ensureSesiForDate(user.kelasId, tanggal))
      for (const [santriId, status] of entries) {
        await upsertAbsensi({
          kelas_id: user.kelasId,
          santri_id: santriId,
          tanggal,
          status,
          sesi_id: sesi.id,
        })
      }
      setSelectedSesiId(sesi.id)
      await reload()
      flash(`Absensi ${formatTanggalIndonesia(tanggal)} (${sesiLabel(sesi)}) tersimpan (${entries.length} santri).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan absensi')
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(a: Absensi) {
    if (!window.confirm('Hapus catatan absensi ini?')) return
    try {
      await deleteAbsensi(a.id)
      await reload()
      flash('Catatan absensi dihapus')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus absensi')
    }
  }

  if (loading) return <Spinner label="Memuat absensi..." />

  return (
    <div>
      <PageHeader title="Absensi" description="Catat kehadiran santri: HADIR, IZIN, SAKIT, ALFA." />

      {notice ? <div className="mb-3"><Alert variant="success">{notice}</Alert></div> : null}
      {error ? <div className="mb-3"><Alert variant="error">{error}</Alert></div> : null}

      <Card className="mb-4">
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="w-full sm:max-w-xs">
              <Label htmlFor="tanggal">Tanggal</Label>
              <Input id="tanggal" type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={markAllHadir} disabled={santri.length === 0}>
                Tandai semua Hadir
              </Button>
              <Button onClick={handleSave} disabled={busy || santri.length === 0}>
                {busy ? 'Menyimpan...' : 'Simpan Absensi'}
              </Button>
            </div>
          </div>

          <div className="mt-3">
            <div>
              <Label htmlFor="sesi">Sesi</Label>
              {sesiHariIni.length === 0 ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Belum ada sesi untuk tanggal ini. Absensi yang disimpan akan membuat Sesi 1 otomatis.
                </p>
              ) : (
                <Select
                  id="sesi"
                  value={selectedSesiId}
                  onChange={(e) => setSelectedSesiId(e.target.value)}
                >
                  {sesiHariIni.map((s) => (
                    <option key={s.id} value={s.id}>
                      {sesiLabel(s)}
                    </option>
                  ))}
                </Select>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {ABSENSI_STATUS.map((s) => (
              <Badge key={s} color={STATUS_COLOR[s]}>
                {ABSENSI_LABEL[s]}: {summary[s]}
              </Badge>
            ))}
            <Badge color="gray">Total santri: {santri.length}</Badge>
          </div>

          {santri.length === 0 ? (
            <div className="mt-3">
              <EmptyState title="Belum ada santri" description="Tambahkan santri terlebih dahulu di menu Santri." />
            </div>
          ) : (
            <ul className="mt-4 space-y-2">
              {santri.map((s) => {
                const current = marks[s.id]
                return (
                  <li key={s.id} className="rounded-lg border border-gray-200 p-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-900">{s.nama}</p>
                        <p className="text-xs text-gray-500">
                          {current ? `Status: ${ABSENSI_LABEL[current]}` : 'Belum ditandai'}
                        </p>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap">
                        {ABSENSI_STATUS.map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setMark(s.id, st)}
                            className={cn(
                              'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                              current === st
                                ? STATUS_ACTIVE[st]
                                : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50'
                            )}
                          >
                            {ABSENSI_LABEL[st]}
                          </button>
                        ))}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle>Riwayat Absensi</CardTitle>
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setFilter('ALL')}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium',
                  filter === 'ALL' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600'
                )}
              >
                Semua
              </button>
              {ABSENSI_STATUS.map((s) => (
                <button
                  key={s}
                  onClick={() => setFilter(s)}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-medium',
                    filter === s ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600'
                  )}
                >
                  {ABSENSI_LABEL[s]}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <EmptyState title="Belum ada riwayat" description="Riwayat absensi akan muncul di sini." />
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
                    <tr>
                      <th className="py-2 pr-2">Santri</th>
                      <th className="py-2 pr-2">Tanggal</th>
                      <th className="py-2 pr-2">Sesi</th>
                      <th className="py-2 pr-2">Status</th>
                      <th className="py-2 pr-2">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {history.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2.5 pr-2 font-medium text-gray-900">{santriMap.get(a.santri_id)?.nama ?? '-'}</td>
                        <td className="py-2.5 pr-2 text-gray-600">{formatTanggalIndonesia(a.tanggal)}</td>
                        <td className="py-2.5 pr-2 text-gray-600">{a.sesi_id && sesiMap.get(a.sesi_id) ? sesiLabel(sesiMap.get(a.sesi_id)) : 'Tanpa Sesi'}</td>
                        <td className="py-2.5 pr-2"><Badge color={STATUS_COLOR[a.status]}>{ABSENSI_LABEL[a.status]}</Badge></td>
                        <td className="py-2.5 pr-2"><Button size="sm" variant="danger" onClick={() => handleDelete(a)}>Hapus</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="space-y-2 md:hidden">
                {history.map((a) => (
                  <li key={a.id} className="rounded-lg border border-gray-200 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-900">{santriMap.get(a.santri_id)?.nama ?? '-'}</p>
                        <p className="text-xs text-gray-500">{formatTanggalIndonesia(a.tanggal)}</p>
                        <p className="text-xs text-gray-400">{a.sesi_id && sesiMap.get(a.sesi_id) ? sesiLabel(sesiMap.get(a.sesi_id)) : 'Tanpa Sesi'}</p>
                      </div>
                      <Badge color={STATUS_COLOR[a.status]}>{ABSENSI_LABEL[a.status]}</Badge>
                    </div>
                    <div className="mt-2 flex justify-end">
                      <Button size="sm" variant="danger" onClick={() => handleDelete(a)}>Hapus</Button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
