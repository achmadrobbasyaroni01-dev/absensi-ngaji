'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import {
  countUniqueAyat,
  createHafalan,
  deleteHafalan,
  ensureSesiForDate,
  listHafalan,
  listSantri,
  listSesi,
} from '@/lib/db'
import type { Hafalan, Penilaian, Santri, SesiNgaji } from '@/lib/types'
import { PENILAIAN_LABEL } from '@/lib/types'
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
  Textarea,
} from '@/components/ui'
import { SearchableSantriSelector } from '@/components/SearchableSantriSelector'

interface FormState {
  santri_id: string
  tanggal: string
  nama_surah: string
  juz: string
  ayat_awal: string
  ayat_akhir: string
  penilaian: Penilaian
  catatan: string
}

const EMPTY: FormState = {
  santri_id: '',
  tanggal: todayISO(),
  nama_surah: '',
  juz: '1',
  ayat_awal: '1',
  ayat_akhir: '1',
  penilaian: 'LANCAR',
  catatan: '',
}

const PENILAIAN_COLOR: Record<Penilaian, 'green' | 'yellow' | 'blue'> = {
  LANCAR: 'green',
  PERLU_DIULANG: 'yellow',
  BARU: 'blue',
}

export default function HafalanPage() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [santri, setSantri] = useState<Santri[]>([])
  const [hafalan, setHafalan] = useState<Hafalan[]>([])
  const [sesiList, setSesiList] = useState<SesiNgaji[]>([])
  const [selectedSesiId, setSelectedSesiId] = useState('')
  const [form, setForm] = useState<FormState>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!user) return
    const [s, h, sesi] = await Promise.all([
      listSantri(user.kelasId),
      listHafalan(user.kelasId),
      listSesi(user.kelasId),
    ])
    setSantri(s)
    setHafalan(h)
    setSesiList(sesi)
    setForm((prev) => ({ ...prev, santri_id: prev.santri_id || s[0]?.id || '' }))
    setLoading(false)
  }, [user])

  useEffect(() => {
    reload()
  }, [reload])

  const santriMap = useMemo(() => new Map(santri.map((s) => [s.id, s])), [santri])
  const sesiMap = useMemo(() => new Map(sesiList.map((s) => [s.id, s])), [sesiList])
  const formSesi = useMemo(
    () =>
      sesiList
        .filter((s) => s.tanggal === form.tanggal)
        .sort((a, b) => a.nomor_sesi - b.nomor_sesi),
    [sesiList, form.tanggal]
  )

  useEffect(() => {
    setSelectedSesiId((prev) =>
      formSesi.some((s) => s.id === prev) ? prev : (formSesi[formSesi.length - 1]?.id ?? '')
    )
  }, [formSesi])
  const unique = useMemo(() => countUniqueAyat(hafalan), [hafalan])
  const uniqueLancar = useMemo(() => countUniqueAyat(hafalan.filter((h) => h.penilaian === 'LANCAR')), [hafalan])

  function flash(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(null), 3500)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    setError(null)
    const ayatAwal = parseInt(form.ayat_awal, 10)
    const ayatAkhir = parseInt(form.ayat_akhir, 10)
    const juz = parseInt(form.juz, 10)
    if (!form.santri_id) return setError('Pilih santri')
    if (!form.nama_surah.trim()) return setError('Nama surah wajib diisi')
    if (!Number.isFinite(ayatAwal) || !Number.isFinite(ayatAkhir) || ayatAwal < 1 || ayatAkhir < ayatAwal) {
      return setError('Rentang ayat tidak valid (ayat akhir ≥ ayat awal, minimal 1)')
    }
    if (!Number.isFinite(juz) || juz < 1 || juz > 30) return setError('Juz harus antara 1 dan 30')

    setBusy(true)
    try {
      // Setoran baru selalu terhubung ke sesi: sesi terpilih atau Sesi 1 otomatis.
      const sesi =
        formSesi.find((s) => s.id === selectedSesiId) ??
        (await ensureSesiForDate(user.kelasId, form.tanggal))
      await createHafalan({
        kelas_id: user.kelasId,
        santri_id: form.santri_id,
        tanggal: form.tanggal,
        nama_surah: form.nama_surah,
        juz,
        ayat_awal: ayatAwal,
        ayat_akhir: ayatAkhir,
        penilaian: form.penilaian,
        catatan: form.catatan.trim() || undefined,
        sesi_id: sesi.id,
      })
      setSelectedSesiId(sesi.id)
      setForm((prev) => ({ ...EMPTY, santri_id: prev.santri_id, tanggal: todayISO() }))
      await reload()
      flash('Setoran hafalan tersimpan')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan setoran')
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(h: Hafalan) {
    if (!window.confirm('Hapus setoran hafalan ini?')) return
    try {
      await deleteHafalan(h.id)
      await reload()
      flash('Setoran dihapus')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus setoran')
    }
  }

  if (loading) return <Spinner label="Memuat hafalan..." />

  return (
    <div>
      <PageHeader title="Setoran Hafalan" description="Catat setoran, penilaian, dan progres ayat." />

      {notice ? <div className="mb-3"><Alert variant="success">{notice}</Alert></div> : null}
      {error ? <div className="mb-3"><Alert variant="error">{error}</Alert></div> : null}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-gray-500">Total Setoran</p>
          <p className="mt-2 text-2xl font-bold text-gray-900">{hafalan.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-gray-500">Ayat Unik</p>
          <p className="mt-2 text-2xl font-bold text-blue-600">{unique.total}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-gray-500">Ayat Lancar</p>
          <p className="mt-2 text-2xl font-bold text-emerald-600">{uniqueLancar.lancar}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-gray-500">Perlu Diulang</p>
          <p className="mt-2 text-2xl font-bold text-amber-600">{hafalan.filter((h) => h.penilaian === 'PERLU_DIULANG').length}</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:order-2">
          <CardHeader>
            <CardTitle>Catat Setoran</CardTitle>
          </CardHeader>
          <CardContent>
            {santri.length === 0 ? (
              <EmptyState title="Belum ada santri" description="Tambahkan santri terlebih dahulu." />
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                <div>
                  <Label htmlFor="santri">Santri</Label>
                  <SearchableSantriSelector
                    id="santri"
                    name="santri"
                    value={form.santri_id}
                    onChange={(santriId) => setForm((p) => ({ ...p, santri_id: santriId }))}
                    items={santri}
                    required
                    error={error}
                  />
                </div>
                <div>
                  <Label htmlFor="tanggal">Tanggal</Label>
                  <Input id="tanggal" type="date" value={form.tanggal} onChange={(e) => setForm((p) => ({ ...p, tanggal: e.target.value }))} required />
                </div>
                <div>
                  <Label htmlFor="sesiHafalan">Sesi</Label>
                  {formSesi.length === 0 ? (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      Belum ada sesi pada tanggal ini. Sesi 1 dibuat otomatis saat menyimpan.
                    </p>
                  ) : (
                    <Select
                      id="sesiHafalan"
                      value={selectedSesiId}
                      onChange={(e) => setSelectedSesiId(e.target.value)}
                    >
                      {formSesi.map((s) => (
                        <option key={s.id} value={s.id}>
                          {sesiLabel(s)}
                        </option>
                      ))}
                    </Select>
                  )}
                </div>
                <div>
                  <Label htmlFor="surah">Nama Surah</Label>
                  <Input id="surah" placeholder="Contoh: Al-Fatihah" value={form.nama_surah} onChange={(e) => setForm((p) => ({ ...p, nama_surah: e.target.value }))} required />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Label htmlFor="juz">Juz</Label>
                    <Input id="juz" type="number" min={1} max={30} value={form.juz} onChange={(e) => setForm((p) => ({ ...p, juz: e.target.value }))} required />
                  </div>
                  <div>
                    <Label htmlFor="awal">Ayat Awal</Label>
                    <Input id="awal" type="number" min={1} value={form.ayat_awal} onChange={(e) => setForm((p) => ({ ...p, ayat_awal: e.target.value }))} required />
                  </div>
                  <div>
                    <Label htmlFor="akhir">Ayat Akhir</Label>
                    <Input id="akhir" type="number" min={1} value={form.ayat_akhir} onChange={(e) => setForm((p) => ({ ...p, ayat_akhir: e.target.value }))} required />
                  </div>
                </div>
                <div>
                  <Label htmlFor="penilaian">Penilaian</Label>
                  <Select id="penilaian" value={form.penilaian} onChange={(e) => setForm((p) => ({ ...p, penilaian: e.target.value as Penilaian }))}>
                    <option value="LANCAR">Lancar</option>
                    <option value="PERLU_DIULANG">Perlu Diulang</option>
                    <option value="BARU">Baru Disetorkan</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="catatan">Catatan</Label>
                  <Textarea id="catatan" rows={2} placeholder="Catatan (opsional)" value={form.catatan} onChange={(e) => setForm((p) => ({ ...p, catatan: e.target.value }))} />
                </div>
                <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Setoran'}</Button>
              </form>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2 lg:order-1">
          <CardHeader>
            <CardTitle>Riwayat Setoran</CardTitle>
          </CardHeader>
          <CardContent>
            {hafalan.length === 0 ? (
              <EmptyState title="Belum ada setoran" description="Setoran hafalan akan muncul di sini." />
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
                      <tr>
                        <th className="py-2 pr-2">Santri</th>
                        <th className="py-2 pr-2">Tanggal</th>
                        <th className="py-2 pr-2">Sesi</th>
                        <th className="py-2 pr-2">Surah</th>
                        <th className="py-2 pr-2">Ayat</th>
                        <th className="py-2 pr-2">Penilaian</th>
                        <th className="py-2 pr-2">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {hafalan.map((h) => (
                        <tr key={h.id}>
                          <td className="py-2.5 pr-2 font-medium text-gray-900">{santriMap.get(h.santri_id)?.nama ?? '-'}</td>
                          <td className="py-2.5 pr-2 text-gray-600">{formatTanggalIndonesia(h.tanggal)}</td>
                          <td className="py-2.5 pr-2 text-gray-600">{h.sesi_id && sesiMap.get(h.sesi_id) ? sesiLabel(sesiMap.get(h.sesi_id)) : 'Tanpa Sesi'}</td>
                          <td className="py-2.5 pr-2 text-gray-600">{h.nama_surah}</td>
                          <td className="py-2.5 pr-2 text-gray-600">J{h.juz} · {h.ayat_awal}-{h.ayat_akhir}</td>
                          <td className="py-2.5 pr-2"><Badge color={PENILAIAN_COLOR[h.penilaian]}>{PENILAIAN_LABEL[h.penilaian]}</Badge></td>
                          <td className="py-2.5 pr-2"><Button size="sm" variant="danger" onClick={() => handleDelete(h)}>Hapus</Button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="space-y-2 md:hidden">
                  {hafalan.map((h) => (
                    <li key={h.id} className="rounded-lg border border-gray-200 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-gray-900">{santriMap.get(h.santri_id)?.nama ?? '-'}</p>
                          <p className="text-xs text-gray-500">{h.nama_surah} · Juz {h.juz} · Ayat {h.ayat_awal}-{h.ayat_akhir}</p>
                          <p className="text-xs text-gray-400">{formatTanggalIndonesia(h.tanggal)}</p>
                          <p className="text-xs text-gray-400">{h.sesi_id && sesiMap.get(h.sesi_id) ? sesiLabel(sesiMap.get(h.sesi_id)) : 'Tanpa Sesi'}</p>
                        </div>
                        <Badge color={PENILAIAN_COLOR[h.penilaian]}>{PENILAIAN_LABEL[h.penilaian]}</Badge>
                      </div>
                      {h.catatan ? <p className="mt-2 text-xs text-gray-500">{h.catatan}</p> : null}
                      <div className="mt-2 flex justify-end">
                        <Button size="sm" variant="danger" onClick={() => handleDelete(h)}>Hapus</Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
