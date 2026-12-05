'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import {
  countUniqueAyat,
  listAbsensi,
  listHafalan,
  listPendingOutbox,
  listSantri,
  listTarget,
  todayStr,
} from '@/lib/db'
import { getCloudStatus, isSupabaseConfigured, type CloudAuthStatus } from '@/lib/sync'
import type { Absensi, Hafalan, Santri, Target } from '@/lib/types'
import { ABSENSI_LABEL } from '@/lib/types'
import { formatTanggalIndonesia } from '@/lib/utils'
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  Spinner,
  StatCard,
} from '@/components/ui'

const QUICK_LINKS = [
  { href: '/ustaz/absensi', label: 'Catat Absensi', desc: 'HADIR / IZIN / SAKIT / ALFA' },
  { href: '/ustaz/santri', label: 'Kelola Santri', desc: 'Tambah, ubah, hapus santri' },
  { href: '/ustaz/hafalan', label: 'Setoran Hafalan', desc: 'Catat setoran & penilaian' },
  { href: '/ustaz/target', label: 'Target Hafalan', desc: 'Harian, mingguan, bulanan' },
]

const STATUS_COLOR = {
  HADIR: 'green',
  IZIN: 'yellow',
  SAKIT: 'blue',
  ALFA: 'red',
} as const

export default function DashboardPage() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [santri, setSantri] = useState<Santri[]>([])
  const [absensi, setAbsensi] = useState<Absensi[]>([])
  const [hafalan, setHafalan] = useState<Hafalan[]>([])
  const [target, setTarget] = useState<Target[]>([])
  const [pending, setPending] = useState(0)
  const [cloudStatus, setCloudStatus] = useState<CloudAuthStatus | null>(null)

  useEffect(() => {
    setCloudStatus(getCloudStatus())
  }, [])

  useEffect(() => {
    if (!user) return
    let active = true
    ;(async () => {
      const [s, a, h, t, p] = await Promise.all([
        listSantri(user.kelasId),
        listAbsensi(user.kelasId),
        listHafalan(user.kelasId),
        listTarget(user.kelasId),
        listPendingOutbox(user.id),
      ])
      if (!active) return
      setSantri(s)
      setAbsensi(a)
      setHafalan(h)
      setTarget(t)
      setPending(p.length)
      setLoading(false)
    })()
    return () => {
      active = false
    }
  }, [user])

  const today = todayStr()

  const stats = useMemo(() => {
    const todayAbs = absensi.filter((a) => a.tanggal === today)
    const count = (status: Absensi['status']) => todayAbs.filter((a) => a.status === status).length
    const todayHafalan = hafalan.filter((h) => h.tanggal === today)
    const unique = countUniqueAyat(hafalan.filter((h) => h.penilaian === 'LANCAR'))
    return {
      totalSantri: santri.length,
      hadir: count('HADIR'),
      izin: count('IZIN'),
      sakit: count('SAKIT'),
      alfa: count('ALFA'),
      totalSetoran: hafalan.length,
      setoranHariIni: todayHafalan.length,
      ayatLancarUnik: unique.lancar,
      targetAktif: target.length,
      sudahAbsenHariIni: todayAbs.length,
    }
  }, [absensi, hafalan, santri, target, today])

  const santriMap = useMemo(() => new Map(santri.map((s) => [s.id, s])), [santri])
  const recentAbsensi = useMemo(() => absensi.slice(0, 6), [absensi])

  if (loading) {
    return <Spinner label="Memuat dashboard..." />
  }

  return (
    <div>
      <PageHeader
        title={`Assalamu'alaikum, ${user?.name ?? 'Ustaz'}`}
        description={`${user?.kelasNama ?? ''} · ${user?.kelasKode ?? ''}`}
      />

      {cloudStatus && cloudStatus.state !== 'offline' && cloudStatus.state !== 'unconfigured' ? (
        <div
          className={
            cloudStatus.state === 'connected'
              ? 'mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800'
              : 'mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800'
          }
        >
          {cloudStatus.message}
        </div>
      ) : null}

      {!isSupabaseConfigured() ? (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Mode lokal aktif — semua data tersimpan di perangkat ini (offline-first). Supabase belum dikonfigurasi.
          {pending > 0 ? ` ${pending} perubahan menunggu sinkronisasi.` : ''}
        </div>
      ) : pending > 0 ? (
        <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
          {pending} perubahan menunggu sinkronisasi ke Supabase.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Total Santri" value={stats.totalSantri} />
        <StatCard label="Hadir Hari Ini" value={stats.hadir} accent="emerald" hint={`${stats.sudahAbsenHariIni} tercatat hari ini`} />
        <StatCard label="Setoran Hari Ini" value={stats.setoranHariIni} accent="blue" hint={`${stats.totalSetoran} total setoran`} />
        <StatCard label="Ayat Lancar (unik)" value={stats.ayatLancarUnik} accent="amber" hint="Tanpa duplikasi ayat" />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Izin" value={stats.izin} accent="amber" />
        <StatCard label="Sakit" value={stats.sakit} accent="blue" />
        <StatCard label="Alfa" value={stats.alfa} accent="red" />
        <StatCard label="Target Aktif" value={stats.targetAktif} accent="gray" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Absensi Terbaru</CardTitle>
              <Link href="/ustaz/absensi" className="text-sm font-medium text-emerald-700 hover:underline">
                Lihat semua
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {recentAbsensi.length === 0 ? (
              <EmptyState
                title="Belum ada absensi"
                description="Mulai catat kehadiran santri hari ini."
                action={
                  <Link href="/ustaz/absensi" className="text-sm font-medium text-emerald-700 hover:underline">
                    Catat absensi
                  </Link>
                }
              />
            ) : (
              <ul className="divide-y divide-gray-100">
                {recentAbsensi.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-gray-900">{santriMap.get(a.santri_id)?.nama ?? 'Santri'}</p>
                      <p className="text-xs text-gray-500">{formatTanggalIndonesia(a.tanggal)}</p>
                    </div>
                    <Badge color={STATUS_COLOR[a.status]}>{ABSENSI_LABEL[a.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Aksi Cepat</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {QUICK_LINKS.map((q) => (
              <Link
                key={q.href}
                href={q.href}
                className="block rounded-lg border border-gray-200 px-3 py-2.5 hover:border-emerald-300 hover:bg-emerald-50/50"
              >
                <p className="text-sm font-medium text-gray-900">{q.label}</p>
                <p className="text-xs text-gray-500">{q.desc}</p>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
