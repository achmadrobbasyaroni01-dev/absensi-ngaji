'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import { Alert, Button, Input, Label, Spinner } from '@/components/ui'

export default function LoginPage() {
  const { user, loading, login, sessionPresent, authError, refresh, logout } = useAuth()
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!loading && user) router.replace('/ustaz')
  }, [loading, user, router])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await login(username, password)
      router.replace('/ustaz')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login gagal')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner label="Memeriksa sesi..." />
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-emerald-50 to-gray-50 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-lg font-bold text-white">
            AN
          </div>
          <h1 className="mt-3 text-xl font-bold text-gray-900">Absensi Ngaji</h1>
          <p className="text-sm text-gray-500">Masuk sebagai Ustaz</p>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
          {sessionPresent && !user ? (
            <div className="mb-4">
              <Alert variant="warning">
                <p>{authError ?? 'Sesi lokal ditemukan tetapi belum dapat dipulihkan.'}</p>
                <div className="mt-2 flex gap-3 text-xs font-medium">
                  <button type="button" onClick={() => void refresh()} className="underline">
                    Coba Lagi
                  </button>
                  <button type="button" onClick={logout} className="underline">
                    Keluar
                  </button>
                </div>
              </Alert>
            </div>
          ) : null}
          <form onSubmit={onSubmit} className="space-y-4">
            {error ? <Alert variant="error">{error}</Alert> : null}

            <div>
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                autoComplete="username"
                autoFocus
                placeholder="username_ustaz"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>

            <div>
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Masuk...' : 'Masuk'}
            </Button>
          </form>

          <p className="mt-4 text-center text-sm text-gray-500">
            Belum punya akun?{' '}
            <Link href="/register" className="font-medium text-emerald-700 hover:underline">
              Daftar Ustaz
            </Link>
            {' '}
            <Link href="/login/recover" className="font-medium text-emerald-700 hover:underline">
              Pemulihan Akun Lokal
            </Link>
          </p>
        </div>

        <p className="mt-4 text-center text-xs text-gray-400">
          Berjalan offline-first. Data tersimpan di perangkat ini.
        </p>
      </div>
    </div>
  )
}
