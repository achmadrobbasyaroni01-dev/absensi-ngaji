'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import { Alert, Button, Input, Label, Spinner } from '@/components/ui'

export default function RegisterPage() {
  const { user, loading, register } = useAuth()
  const router = useRouter()
  const [form, setForm] = useState({
    username: '',
    password: '',
    name: '',
    kodeKelas: '',
    namaKelas: '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!loading && user) router.replace('/ustaz')
  }, [loading, user, router])

  function update(key: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (form.password.length < 6) {
      setError('Password minimal 6 karakter')
      return
    }
    setSubmitting(true)
    try {
      await register(form)
      router.replace('/ustaz')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registrasi gagal')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <Spinner label="Memuat..." />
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
          <h1 className="mt-3 text-xl font-bold text-gray-900">Daftar Akun Ustaz</h1>
          <p className="text-sm text-gray-500">Satu akun Ustaz = satu kelas</p>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
          <form onSubmit={onSubmit} className="space-y-4">
            {error ? <Alert variant="error">{error}</Alert> : null}

            <div>
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                autoComplete="username"
                autoFocus
                placeholder="username_ustaz"
                value={form.username}
                onChange={(e) => update('username', e.target.value)}
                required
              />
            </div>

            <div>
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="new-password"
                placeholder="Minimal 6 karakter"
                value={form.password}
                onChange={(e) => update('password', e.target.value)}
                required
              />
            </div>

            <div>
              <Label htmlFor="name">Nama Lengkap</Label>
              <Input
                id="name"
                placeholder="Nama Ustaz"
                value={form.name}
                onChange={(e) => update('name', e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="kodeKelas">Kode Kelas</Label>
                <Input
                  id="kodeKelas"
                  placeholder="KLS-001"
                  value={form.kodeKelas}
                  onChange={(e) => update('kodeKelas', e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="namaKelas">Nama Kelas</Label>
                <Input
                  id="namaKelas"
                  placeholder="Kelas A"
                  value={form.namaKelas}
                  onChange={(e) => update('namaKelas', e.target.value)}
                />
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Mendaftar...' : 'Daftar'}
            </Button>
          </form>

          <p className="mt-4 text-center text-sm text-gray-500">
            Sudah punya akun?{' '}
            <Link href="/login" className="font-medium text-emerald-700 hover:underline">
              Masuk
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
