'use client'

/*
 * Editor absensi untuk satu sesi ngaji.
 * Satu santri hanya punya satu status per sesi; sesi lain tidak tersentuh.
 */

import { useEffect, useMemo, useState } from 'react'
import { upsertAbsensi } from '@/lib/db'
import type { Absensi, AbsensiStatus, Santri, SesiNgaji } from '@/lib/types'
import { ABSENSI_LABEL, ABSENSI_STATUS } from '@/lib/types'
import { sesiLabel } from '@/lib/sesi'
import { cn } from '@/lib/utils'
import { Alert, Badge, Button, EmptyState } from '@/components/ui'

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

export function SesiAbsensiEditor({
  sesi,
  santri,
  absensi,
  onChanged,
}: {
  sesi: SesiNgaji
  santri: Santri[]
  absensi: Absensi[]
  onChanged: () => Promise<void> | void
}) {
  const [marks, setMarks] = useState<Record<string, AbsensiStatus>>({})
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const map: Record<string, AbsensiStatus> = {}
    for (const a of absensi) {
      if (a.sesi_id === sesi.id) map[a.santri_id] = a.status
    }
    setMarks(map)
  }, [absensi, sesi.id])

  const summary = useMemo(() => {
    const base: Record<AbsensiStatus, number> = { HADIR: 0, IZIN: 0, SAKIT: 0, ALFA: 0 }
    for (const status of Object.values(marks)) base[status] += 1
    return base
  }, [marks])

  function flash(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(null), 3500)
  }

  function markAllHadir() {
    const next: Record<string, AbsensiStatus> = { ...marks }
    for (const s of santri) next[s.id] = 'HADIR'
    setMarks(next)
  }

  async function handleSave() {
    const entries = Object.entries(marks)
    if (entries.length === 0) {
      setError('Pilih status minimal untuk satu santri.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      for (const [santriId, status] of entries) {
        await upsertAbsensi({
          kelas_id: sesi.kelas_id,
          santri_id: santriId,
          tanggal: sesi.tanggal,
          status,
          sesi_id: sesi.id,
        })
      }
      await onChanged()
      flash(`Absensi ${sesiLabel(sesi)} tersimpan (${entries.length} santri).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan absensi')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-testid="sesi-absensi-editor">
      {notice ? <div className="mb-2"><Alert variant="success">{notice}</Alert></div> : null}
      {error ? <div className="mb-2"><Alert variant="error">{error}</Alert></div> : null}

      <div className="flex flex-wrap items-center gap-2">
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
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={markAllHadir}>
              Tandai semua Hadir
            </Button>
            <Button size="sm" onClick={handleSave} disabled={busy}>
              {busy ? 'Menyimpan...' : 'Simpan Absensi'}
            </Button>
          </div>
          <ul className="mt-3 space-y-2">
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
                          onClick={() => setMarks((prev) => ({ ...prev, [s.id]: st }))}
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
        </>
      )}
    </div>
  )
}
