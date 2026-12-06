'use client'

/*
 * Editor setoran hafalan untuk satu sesi ngaji.
 * Setoran sesi 1 dan sesi 2 adalah catatan terpisah (tidak saling menimpa).
 */

import { useEffect, useState } from 'react'
import { createHafalan, deleteHafalan } from '@/lib/db'
import type { Hafalan, Penilaian, Santri, SesiNgaji } from '@/lib/types'
import { PENILAIAN_LABEL } from '@/lib/types'
import { formatTanggalIndonesia } from '@/lib/utils'
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Input,
  Label,
  Select,
  Textarea,
} from '@/components/ui'

const PENILAIAN_COLOR: Record<Penilaian, 'green' | 'yellow' | 'blue'> = {
  LANCAR: 'green',
  PERLU_DIULANG: 'yellow',
  BARU: 'blue',
}

interface FormState {
  santri_id: string
  nama_surah: string
  juz: string
  ayat_awal: string
  ayat_akhir: string
  penilaian: Penilaian
  catatan: string
}

const EMPTY: FormState = {
  santri_id: '',
  nama_surah: '',
  juz: '1',
  ayat_awal: '1',
  ayat_akhir: '1',
  penilaian: 'LANCAR',
  catatan: '',
}

export function SesiSetoranEditor({
  sesi,
  santri,
  hafalan,
  onChanged,
}: {
  sesi: SesiNgaji
  santri: Santri[]
  hafalan: Hafalan[]
  onChanged: () => Promise<void> | void
}) {
  const [form, setForm] = useState<FormState>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setForm((prev) => ({ ...prev, santri_id: prev.santri_id || santri[0]?.id || '' }))
  }, [santri])

  const santriMap = new Map(santri.map((s) => [s.id, s]))
  const list = hafalan
    .filter((h) => h.sesi_id === sesi.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  function flash(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(null), 3500)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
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
      await createHafalan({
        kelas_id: sesi.kelas_id,
        santri_id: form.santri_id,
        tanggal: sesi.tanggal,
        nama_surah: form.nama_surah,
        juz,
        ayat_awal: ayatAwal,
        ayat_akhir: ayatAkhir,
        penilaian: form.penilaian,
        catatan: form.catatan.trim() || undefined,
        sesi_id: sesi.id,
      })
      setForm((prev) => ({ ...EMPTY, santri_id: prev.santri_id }))
      await onChanged()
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
      await onChanged()
      flash('Setoran dihapus')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus setoran')
    }
  }

  return (
    <div data-testid="sesi-setoran-editor">
      {notice ? <div className="mb-2"><Alert variant="success">{notice}</Alert></div> : null}
      {error ? <div className="mb-2"><Alert variant="error">{error}</Alert></div> : null}

      {santri.length === 0 ? (
        <EmptyState title="Belum ada santri" description="Tambahkan santri terlebih dahulu." />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-2">
          <div>
            <Label htmlFor="setoran-santri">Santri</Label>
            <Select
              id="setoran-santri"
              value={form.santri_id}
              onChange={(e) => setForm((p) => ({ ...p, santri_id: e.target.value }))}
            >
              {santri.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nama}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="setoran-surah">Nama Surah</Label>
            <Input
              id="setoran-surah"
              placeholder="Contoh: Al-Fatihah"
              value={form.nama_surah}
              onChange={(e) => setForm((p) => ({ ...p, nama_surah: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor="setoran-juz">Juz</Label>
              <Input
                id="setoran-juz"
                type="number"
                min={1}
                max={30}
                value={form.juz}
                onChange={(e) => setForm((p) => ({ ...p, juz: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="setoran-awal">Ayat Awal</Label>
              <Input
                id="setoran-awal"
                type="number"
                min={1}
                value={form.ayat_awal}
                onChange={(e) => setForm((p) => ({ ...p, ayat_awal: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="setoran-akhir">Ayat Akhir</Label>
              <Input
                id="setoran-akhir"
                type="number"
                min={1}
                value={form.ayat_akhir}
                onChange={(e) => setForm((p) => ({ ...p, ayat_akhir: e.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="setoran-penilaian">Penilaian</Label>
            <Select
              id="setoran-penilaian"
              value={form.penilaian}
              onChange={(e) => setForm((p) => ({ ...p, penilaian: e.target.value as Penilaian }))}
            >
              <option value="LANCAR">Lancar</option>
              <option value="PERLU_DIULANG">Perlu Diulang</option>
              <option value="BARU">Baru Disetorkan</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="setoran-catatan">Catatan</Label>
            <Textarea
              id="setoran-catatan"
              rows={2}
              placeholder="Catatan (opsional)"
              value={form.catatan}
              onChange={(e) => setForm((p) => ({ ...p, catatan: e.target.value }))}
            />
          </div>
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? 'Menyimpan...' : 'Simpan Setoran Sesi'}
          </Button>
        </form>
      )}

      <div className="mt-4">
        <p className="mb-2 text-sm font-medium text-gray-700">
          Setoran pada sesi ini ({list.length})
        </p>
        {list.length === 0 ? (
          <p className="text-xs text-gray-500">Belum ada setoran pada sesi ini.</p>
        ) : (
          <ul className="space-y-2">
            {list.map((h) => (
              <li key={h.id} className="rounded-lg border border-gray-200 p-3" data-testid="setoran-item">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-900">
                      {santriMap.get(h.santri_id)?.nama ?? '-'}
                    </p>
                    <p className="text-xs text-gray-500">
                      {h.nama_surah} · Juz {h.juz} · Ayat {h.ayat_awal}-{h.ayat_akhir}
                    </p>
                    <p className="text-xs text-gray-400">{formatTanggalIndonesia(h.tanggal)}</p>
                    {h.catatan ? <p className="mt-1 text-xs text-gray-500">{h.catatan}</p> : null}
                  </div>
                  <Badge color={PENILAIAN_COLOR[h.penilaian]}>{PENILAIAN_LABEL[h.penilaian]}</Badge>
                </div>
                <div className="mt-2 flex justify-end">
                  <Button size="sm" variant="danger" onClick={() => handleDelete(h)}>
                    Hapus
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
