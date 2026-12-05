'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useAuth } from '@/lib/AuthContext'
import { listAbsensi, listHafalan, listSantri } from '@/lib/db'
import type { Absensi, Hafalan, Santri } from '@/lib/types'
import { ABSENSI_LABEL, ABSENSI_STATUS } from '@/lib/types'
import { PageHeader, Card, CardContent, CardHeader, CardTitle, Spinner, Select, Input, Label, EmptyState, StatCard } from '@/components/ui'

const STATUS_COLORS: Record<string, string> = {
  HADIR: '#059669',
  IZIN: '#f59e0b',
  SAKIT: '#2563eb',
  ALFA: '#dc2626',
}

function toDateKey(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function lastNDays(n: number): string[] {
  const days: string[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    days.push(toDateKey(d))
  }
  return days
}

function shortLabel(tanggal: string): string {
  const d = new Date(`${tanggal}T00:00:00`)
  if (Number.isNaN(d.getTime())) return tanggal
  return `${d.getDate()}/${d.getMonth() + 1}`
}

function enumerateDays(from: string, to: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return []
  const start = new Date(`${from}T00:00:00`)
  const end = new Date(`${to}T00:00:00`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return []
  const days: string[] = []
  const cursor = new Date(start)
  while (cursor <= end) {
    days.push(toDateKey(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return days
}

type Bucket = { label: string; dates: string[] }

function buildBuckets(days: string[]): Bucket[] {
  if (days.length === 0) return []
  if (days.length <= 62) return days.map((d) => ({ label: shortLabel(d), dates: [d] }))
  if (days.length <= 180) {
    const buckets: Bucket[] = []
    for (let i = 0; i < days.length; i += 7) {
      const group = days.slice(i, i + 7)
      buckets.push({ label: shortLabel(group[0]), dates: group })
    }
    return buckets
  }
  const buckets: Bucket[] = []
  for (const d of days) {
    const label = `${d.slice(5, 7)}/${d.slice(0, 4)}`
    const last = buckets[buckets.length - 1]
    if (last && last.label === label) last.dates.push(d)
    else buckets.push({ label, dates: [d] })
  }
  return buckets
}

export default function GrafikPage() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [absensi, setAbsensi] = useState<Absensi[]>([])
  const [hafalan, setHafalan] = useState<Hafalan[]>([])
  const [santri, setSantri] = useState<Santri[]>([])
  const [range, setRange] = useState('7')
  const [from, setFrom] = useState(() => lastNDays(7)[0])
  const [to, setTo] = useState(() => lastNDays(7)[6])

  function applyPreset(value: string) {
    setRange(value)
    if (value === 'custom') return
    const days = lastNDays(Number(value))
    setFrom(days[0])
    setTo(days[days.length - 1])
  }

  const reload = useCallback(async () => {
    if (!user) return
    const [a, h, s] = await Promise.all([
      listAbsensi(user.kelasId),
      listHafalan(user.kelasId),
      listSantri(user.kelasId),
    ])
    setAbsensi(a)
    setHafalan(h)
    setSantri(s)
    setLoading(false)
  }, [user])

  useEffect(() => {
    reload()
  }, [reload])

  const days = useMemo(() => enumerateDays(from, to), [from, to])
  const buckets = useMemo(() => buildBuckets(days), [days])
  const intervalLabel = days.length <= 62 ? 'harian' : days.length <= 180 ? 'mingguan' : 'bulanan'

  const absensiData = useMemo(() => {
    return buckets.map((bucket) => {
      const rows = absensi.filter((a) => bucket.dates.includes(a.tanggal))
      const entry: Record<string, string | number> = { tanggal: bucket.label }
      ABSENSI_STATUS.forEach((st) => {
        entry[ABSENSI_LABEL[st]] = rows.filter((r) => r.status === st).length
      })
      return entry
    })
  }, [absensi, buckets])

  const hafalanData = useMemo(() => {
    return buckets.map((bucket) => ({
      tanggal: bucket.label,
      Setoran: hafalan.filter((h) => bucket.dates.includes(h.tanggal)).length,
    }))
  }, [hafalan, buckets])

  const statusTotals = useMemo(() => {
    return ABSENSI_STATUS.map((st) => ({
      name: ABSENSI_LABEL[st],
      value: absensi.filter((a) => days.includes(a.tanggal) && a.status === st).length,
      status: st,
    })).filter((d) => d.value > 0)
  }, [absensi, days])

  const totals = useMemo(() => {
    const inRange = absensi.filter((a) => days.includes(a.tanggal))
    return {
      records: inRange.length,
      hadir: inRange.filter((a) => a.status === 'HADIR').length,
      setoran: hafalan.filter((h) => days.includes(h.tanggal)).length,
      lancar: hafalan.filter((h) => days.includes(h.tanggal) && h.penilaian === 'LANCAR').length,
    }
  }, [absensi, hafalan, days])

  if (loading) return <Spinner label="Memuat grafik..." />

  return (
    <div>
      <PageHeader
        title="Grafik & Statistik"
        description="Visualisasi absensi dan setoran hafalan dari data aktual."
      />

      <Card className="mb-4">
        <CardContent className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="from">Dari Tanggal</Label>
            <Input id="from" type="date" value={from} onChange={(e) => { setRange('custom'); setFrom(e.target.value) }} />
          </div>
          <div>
            <Label htmlFor="to">Sampai Tanggal</Label>
            <Input id="to" type="date" value={to} onChange={(e) => { setRange('custom'); setTo(e.target.value) }} />
          </div>
          <div>
            <Label htmlFor="range">Rentang Cepat</Label>
            <Select id="range" value={range} onChange={(e) => applyPreset(e.target.value)}>
              <option value="7">7 hari terakhir</option>
              <option value="14">14 hari terakhir</option>
              <option value="30">30 hari terakhir</option>
              <option value="custom">Manual</option>
            </Select>
          </div>
        </CardContent>
      </Card>

      {days.length === 0 && (
        <p className="mb-4 text-xs text-red-600">Tanggal awal harus sama atau sebelum tanggal akhir.</p>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Catatan Absensi" value={totals.records} hint={`${from} – ${to}`} />
        <StatCard label="Hadir" value={totals.hadir} accent="emerald" />
        <StatCard label="Setoran Hafalan" value={totals.setoran} accent="blue" />
        <StatCard label="Setoran Lancar" value={totals.lancar} accent="amber" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Tren Absensi</CardTitle>
          </CardHeader>
          <CardContent>
            {buckets.length === 0 ? (
              <EmptyState title="Rentang tidak valid" description="Perbaiki tanggal awal dan akhir untuk menampilkan grafik." />
            ) : (
              <div className="h-64 w-full sm:h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={absensiData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="tanggal" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    {ABSENSI_STATUS.map((st) => (
                      <Bar key={st} dataKey={ABSENSI_LABEL[st]} stackId="a" fill={STATUS_COLORS[st]} radius={[0, 0, 0, 0]} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Komposisi Kehadiran</CardTitle>
          </CardHeader>
          <CardContent>
            {statusTotals.length === 0 ? (
              <EmptyState title="Belum ada data" description="Belum ada absensi pada rentang ini." />
            ) : (
              <div className="h-64 w-full sm:h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={statusTotals} dataKey="value" nameKey="name" cx="50%" cy="45%" outerRadius={80} label={(entry) => `${entry.name}: ${entry.value}`}>
                      {statusTotals.map((entry) => (
                        <Cell key={entry.status} fill={STATUS_COLORS[entry.status]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Tren Setoran Hafalan</CardTitle>
          </CardHeader>
          <CardContent>
            {buckets.length === 0 ? (
              <EmptyState title="Rentang tidak valid" description="Perbaiki tanggal awal dan akhir untuk menampilkan grafik." />
            ) : (
              <div className="h-64 w-full sm:h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={hafalanData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="tanggal" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Line type="monotone" dataKey="Setoran" stroke="#2563eb" strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <p className="mt-3 text-xs text-gray-500">
        Rentang {from} – {to} ({days.length} hari, interval {intervalLabel}). Total santri terdaftar: {santri.length}. Data dihitung langsung dari catatan absensi &amp; hafalan tersimpan.
      </p>
    </div>
  )
}
