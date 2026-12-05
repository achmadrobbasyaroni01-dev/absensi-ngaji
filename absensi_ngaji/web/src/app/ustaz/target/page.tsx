'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import {
  countUniqueAyat,
  deleteTarget,
  listHafalan,
  listSantri,
  listTarget,
  updateTargetRealisasi,
  upsertTarget,
} from '@/lib/db'
import type { Hafalan, Periode, Santri, Target } from '@/lib/types'
import { buildTargetTable, exportToExcel, exportToPDF } from '@/lib/export-utils'
import { cn } from '@/lib/utils'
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
import { SearchableSantriSelector } from '@/components/SearchableSantriSelector'

const PERIODE_LABEL: Record<Periode, string> = {
  harian: 'Harian',
  mingguan: 'Mingguan',
  bulanan: 'Bulanan',
}

const EMPTY = { santri_id: '', periode: 'mingguan' as Periode, target_ayat: '10' }

export default function TargetPage() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [santri, setSantri] = useState<Santri[]>([])
  const [targets, setTargets] = useState<Target[]>([])
  const [hafalan, setHafalan] = useState<Hafalan[]>([])
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!user) return
    const [s, t, h] = await Promise.all([
      listSantri(user.kelasId),
      listTarget(user.kelasId),
      listHafalan(user.kelasId),
    ])
    setSantri(s)
    setHafalan(h)
    setForm((prev) => ({ ...prev, santri_id: prev.santri_id || s[0]?.id || '' }))

    const synced = await Promise.all(
      t.map(async (target) => {
        const realized = countUniqueAyat(
          h.filter((x) => x.santri_id === target.santri_id && x.penilaian === 'LANCAR')
        ).lancar
        if (realized !== target.realized_ayat) {
          await updateTargetRealisasi(target.id, realized)
          return { ...target, realized_ayat: realized }
        }
        return target
      })
    )
    setTargets(synced)
    setLoading(false)
  }, [user])

  useEffect(() => {
    reload()
  }, [reload])

  const santriMap = useMemo(() => new Map(santri.map((s) => [s.id, s])), [santri])

  function flash(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(null), 3500)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    setError(null)
    if (!form.santri_id) return setError('Pilih santri')
    const target = parseInt(form.target_ayat, 10)
    if (!Number.isFinite(target) || target < 1) return setError('Target ayat minimal 1')

    const realized = countUniqueAyat(
      hafalan.filter((x) => x.santri_id === form.santri_id && x.penilaian === 'LANCAR')
    ).lancar

    setBusy(true)
    try {
      await upsertTarget({
        kelas_id: user.kelasId,
        santri_id: form.santri_id,
        periode: form.periode,
        target_ayat: target,
        realized_ayat: realized,
      })
      await reload()
      flash('Target hafalan disimpan')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan target')
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(t: Target) {
    if (!window.confirm(`Hapus target ${PERIODE_LABEL[t.periode]} untuk ${santriMap.get(t.santri_id)?.nama ?? 'santri'}?`)) return
    try {
      await deleteTarget(t.id)
      await reload()
      flash('Target dihapus')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus target')
    }
  }

  function handleExport(kind: 'pdf' | 'excel') {
    const table = buildTargetTable(targets, santriMap)
    if (kind === 'pdf') exportToPDF(table, 'laporan-target-hafalan')
    else exportToExcel(table, 'laporan-target-hafalan')
  }

  if (loading) return <Spinner label="Memuat target..." />

  return (
    <div>
      <PageHeader
        title="Target Hafalan"
        description="Realisasi dihitung otomatis dari ayat unik berstatus Lancar."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => handleExport('pdf')} disabled={targets.length === 0}>PDF</Button>
            <Button variant="outline" size="sm" onClick={() => handleExport('excel')} disabled={targets.length === 0}>Excel</Button>
          </>
        }
      />

      {notice ? <div className="mb-3"><Alert variant="success">{notice}</Alert></div> : null}
      {error ? <div className="mb-3"><Alert variant="error">{error}</Alert></div> : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:order-2">
          <CardHeader>
            <CardTitle>Atur Target</CardTitle>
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
                  <Label htmlFor="periode">Periode</Label>
                  <Select id="periode" value={form.periode} onChange={(e) => setForm((p) => ({ ...p, periode: e.target.value as Periode }))}>
                    <option value="harian">Harian</option>
                    <option value="mingguan">Mingguan</option>
                    <option value="bulanan">Bulanan</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="target">Target Ayat</Label>
                  <Input
                    id="target"
                    type="number"
                    min={1}
                    value={form.target_ayat}
                    onChange={(e) => setForm((p) => ({ ...p, target_ayat: e.target.value }))}
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan Target'}</Button>
              </form>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2 lg:order-1">
          <CardHeader>
            <CardTitle>Daftar Target</CardTitle>
          </CardHeader>
          <CardContent>
            {targets.length === 0 ? (
              <EmptyState title="Belum ada target" description="Atur target hafalan untuk santri Anda." />
            ) : (
              <ul className="space-y-3">
                {targets.map((t) => {
                  const pct = t.target_ayat > 0 ? Math.min(100, Math.round((t.realized_ayat / t.target_ayat) * 100)) : 0
                  const done = t.realized_ayat >= t.target_ayat
                  return (
                    <li key={t.id} className="rounded-lg border border-gray-200 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-gray-900">{santriMap.get(t.santri_id)?.nama ?? '-'}</p>
                          <p className="text-xs text-gray-500">
                            Target {PERIODE_LABEL[t.periode]} · {t.realized_ayat}/{t.target_ayat} ayat
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge color={done ? 'green' : 'yellow'}>{done ? 'Tercapai' : `${pct}%`}</Badge>
                          <Button size="sm" variant="danger" onClick={() => handleDelete(t)}>Hapus</Button>
                        </div>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100">
                        <div
                          className={cn('h-full rounded-full transition-all', done ? 'bg-emerald-500' : 'bg-amber-500')}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
