'use client'

/*
 * AppShell - kerangka aplikasi responsif.
 * Desktop: sidebar tetap. Mobile: topbar + bottom navigation + drawer.
 */

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '@/lib/AuthContext'
import { isSupabaseConfigured, isOnline as checkOnline, syncNow, SYNC_EVENT } from '@/lib/sync'
import { listPendingOutbox } from '@/lib/db'
import { cn } from '@/lib/utils'
import { Button, Spinner } from '@/components/ui'

interface NavItem {
  href: string
  label: string
  icon: keyof typeof ICONS
}

const NAV: NavItem[] = [
  { href: '/ustaz', label: 'Dashboard', icon: 'home' },
  { href: '/ustaz/santri', label: 'Santri', icon: 'users' },
  { href: '/ustaz/absensi', label: 'Absensi', icon: 'check' },
  { href: '/ustaz/sesi', label: 'Sesi & Rekap', icon: 'calendar' },
  { href: '/ustaz/hafalan', label: 'Hafalan', icon: 'book' },
  { href: '/ustaz/target', label: 'Target', icon: 'target' },
  { href: '/ustaz/profil', label: 'Profil & Akun', icon: 'user' },
  { href: '/ustaz/grafik', label: 'Grafik', icon: 'chart' },
  { href: '/ustaz/evaluasi', label: 'Evaluasi & Laporan', icon: 'report' },
]

const BOTTOM: NavItem[] = [
  { href: '/ustaz', label: 'Dashboard', icon: 'home' },
  { href: '/ustaz/santri', label: 'Santri', icon: 'users' },
  { href: '/ustaz/absensi', label: 'Absensi', icon: 'check' },
  { href: '/ustaz/hafalan', label: 'Hafalan', icon: 'book' },
]

const ICONS = {
  home: 'M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm13 14v-2a4 4 0 0 0-3-3.87M16 3.13A4 4 0 0 1 16 11',
  check: 'M9 11l3 3 8-8M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9',
  calendar: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z',
  target: 'M12 2v3m0 14v3M2 12h3m14 0h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  chart: 'M3 3v18h18M8 17V9m4 8V5m4 12v-6',
  report: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8M8 17h5',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6 6 18',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  sync: 'M21 12a9 9 0 0 1-9 9 9 9 0 0 1-7.5-4M3 12a9 9 0 0 1 9-9 9 9 0 0 1 7.5 4M3 4v4h4M21 20v-4h-4',
} as const

function Icon({ name, className }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('h-5 w-5', className)}
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  )
}

function isActiveHref(href: string, pathname: string): boolean {
  return href === '/ustaz' ? pathname === '/ustaz' : pathname.startsWith(href)
}

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-1">
      {NAV.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          onClick={onNavigate}
          className={cn(
            'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
            isActiveHref(item.href, pathname)
              ? 'bg-emerald-50 text-emerald-700'
              : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
          )}
        >
          <Icon name={item.icon} />
          {item.label}
        </Link>
      ))}
    </nav>
  )
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { user, loading, sessionPresent, authError, refresh, logout } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [online, setOnline] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [pendingCount, setPendingCount] = useState(0)
  const [syncMsg, setSyncMsg] = useState<string | null>(null)
  const [syncVersion, setSyncVersion] = useState(0)

  useEffect(() => {
    // Hanya arahkan ke login bila terbukti tidak ada sesi lokal.
    // Sesi yang ada tetapi belum/gagal dipulihkan tidak boleh memicu redirect.
    if (!loading && !user && !sessionPresent) {
      router.replace('/login')
    }
  }, [loading, user, sessionPresent, router])

  const refreshPending = useCallback(async (ownerId?: string | null) => {
    try {
      const pending = await listPendingOutbox(ownerId)
      setPendingCount(pending.length)
    } catch {
      setPendingCount(0)
    }
  }, [])

  useEffect(() => {
    setOnline(checkOnline())
    refreshPending(user?.id)
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [refreshPending, user?.id])

  useEffect(() => {
    setDrawerOpen(false)
  }, [pathname])

  useEffect(() => {
    const onSynced = () => setSyncVersion((v) => v + 1)
    window.addEventListener(SYNC_EVENT, onSynced)
    return () => window.removeEventListener(SYNC_EVENT, onSynced)
  }, [])

  const handleSync = useCallback(async () => {
    const ownerId = user?.id ?? null
    setSyncing(true)
    setSyncMsg(null)
    try {
      const result = await syncNow()
      setSyncMsg(result.message)
      await refreshPending(ownerId)
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Sinkronisasi gagal')
    } finally {
      setSyncing(false)
      setTimeout(() => setSyncMsg(null), 6000)
    }
  }, [refreshPending, user])

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner label="Memeriksa sesi..." />
      </div>
    )
  }
  if (!user) {
    if (sessionPresent) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
          <div className="w-full max-w-md rounded-xl border border-amber-200 bg-white p-5 shadow-sm">
            <p className="text-base font-semibold text-gray-900">Sesi belum dapat dipulihkan</p>
            <p className="mt-1 text-sm text-gray-600">
              {authError ?? 'Sesi lokal ditemukan, tetapi data akun belum termuat.'}
            </p>
            <p className="mt-1 text-xs text-gray-500">
              Data lokal tidak dihapus. Coba muat ulang sesi, atau keluar untuk masuk kembali.
            </p>
            <div className="mt-4 flex gap-2">
              <Button onClick={() => void refresh()}>Coba Lagi</Button>
              <Button variant="outline" onClick={logout}>
                Keluar
              </Button>
            </div>
          </div>
        </div>
      )
    }
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner label="Mengalihkan ke login..." />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-gray-200 bg-white lg:flex">
        <div className="flex h-16 items-center gap-2 border-b border-gray-100 px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-sm font-bold text-white">AN</div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-gray-900">Absensi Ngaji</p>
            <p className="truncate text-xs text-gray-500">Panel Ustaz</p>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <NavLinks pathname={pathname} />
        </div>
        <div className="border-t border-gray-100 p-3">
          <button
            onClick={logout}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 hover:bg-red-50 hover:text-red-700"
          >
            <Icon name="logout" />
            Keluar
          </button>
        </div>
      </aside>

      {/* Mobile drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-gray-100 px-4">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-sm font-bold text-white">AN</div>
                <p className="text-sm font-semibold text-gray-900">Absensi Ngaji</p>
              </div>
              <button onClick={() => setDrawerOpen(false)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Tutup menu">
                <Icon name="close" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-4">
              <NavLinks pathname={pathname} onNavigate={() => setDrawerOpen(false)} />
            </div>
            <div className="border-t border-gray-100 p-3">
              <button
                onClick={logout}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 hover:bg-red-50 hover:text-red-700"
              >
                <Icon name="logout" />
                Keluar
              </button>
            </div>
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        {/* Topbar */}
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-gray-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <button
            onClick={() => setDrawerOpen(true)}
            className="rounded-lg p-2 text-gray-600 hover:bg-gray-100 lg:hidden"
            aria-label="Buka menu"
          >
            <Icon name="menu" />
          </button>

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-gray-900">{user.name}</p>
            <p className="truncate text-xs text-gray-500">
              {user.kelasNama} · {user.kelasKode} · @{user.username}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={cn(
                'hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium sm:inline-flex',
                online ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
              )}
            >
              <span className={cn('h-2 w-2 rounded-full', online ? 'bg-emerald-500' : 'bg-amber-500')} />
              {online ? 'Online' : 'Offline'}
              {pendingCount > 0 ? ` · ${pendingCount} antre` : ''}
            </span>
            <button
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              title={isSupabaseConfigured() ? 'Sinkronkan ke Supabase' : 'Mode lokal (Supabase belum dikonfigurasi)'}
            >
              <Icon name="sync" className={cn('h-4 w-4', syncing && 'animate-spin')} />
              <span className="hidden sm:inline">Sinkron</span>
            </button>
          </div>
        </header>

        {syncMsg ? (
          <div className="border-b border-blue-100 bg-blue-50 px-4 py-2 text-xs text-blue-800 sm:px-6">{syncMsg}</div>
        ) : null}

        <main key={syncVersion} className="mx-auto w-full max-w-6xl overflow-x-hidden px-4 py-5 pb-24 sm:px-6 lg:pb-8">{children}</main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex items-stretch border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        {BOTTOM.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium',
              isActiveHref(item.href, pathname) ? 'text-emerald-600' : 'text-gray-500'
            )}
          >
            <Icon name={item.icon} className="h-5 w-5" />
            {item.label}
          </Link>
        ))}
        <button
          onClick={() => setDrawerOpen(true)}
          className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-gray-500"
        >
          <Icon name="menu" className="h-5 w-5" />
          Menu
        </button>
      </nav>
    </div>
  )
}
