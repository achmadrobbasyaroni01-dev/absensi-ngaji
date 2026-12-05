'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import { changePassword, updateProfile } from '@/lib/auth'
import { isSupabaseConfigured } from '@/lib/sync'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  PageHeader,
  Spinner,
} from '@/components/ui'

export default function ProfilPage() {
  const { user, loading, refresh, logout } = useAuth()
  const router = useRouter()
  const [profile, setProfile] = useState({ name: '', kodeKelas: '', namaKelas: '' })
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const [savingPw, setSavingPw] = useState(false)
  const [pwMsg, setPwMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (user) {
      setProfile({ name: user.name, kodeKelas: user.kelasKode, namaKelas: user.kelasNama })
    }
  }, [user])

  if (loading) return <Spinner label="Memuat profil..." />
  if (!user) return null

  async function handleProfile(e: React.FormEvent) {
    e.preventDefault()
    setProfileMsg(null)
    setSavingProfile(true)
    try {
      await updateProfile({ userId: user!.id, ...profile })
      await refresh()
      setProfileMsg({ type: 'success', text: 'Profil berhasil diperbarui' })
    } catch (err) {
      setProfileMsg({ type: 'error', text: err instanceof Error ? err.message : 'Gagal memperbarui profil' })
    } finally {
      setSavingProfile(false)
    }
  }

  async function handlePassword(e: React.FormEvent) {
    e.preventDefault()
    setPwMsg(null)
    if (pw.next.length < 6) {
      setPwMsg({ type: 'error', text: 'Password baru minimal 6 karakter' })
      return
    }
    if (pw.next !== pw.confirm) {
      setPwMsg({ type: 'error', text: 'Konfirmasi password tidak cocok' })
      return
    }
    setSavingPw(true)
    try {
      await changePassword({ userId: user!.id, currentPassword: pw.current, newPassword: pw.next })
      setPw({ current: '', next: '', confirm: '' })
      setPwMsg({ type: 'success', text: 'Password berhasil diubah' })
    } catch (err) {
      setPwMsg({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengubah password' })
    } finally {
      setSavingPw(false)
    }
  }

  function handleLogout() {
    logout()
    router.replace('/login')
  }

  return (
    <div>
      <PageHeader title="Profil & Pengaturan" description="Kelola data akun Ustaz dan kelas." />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Data Akun & Kelas</CardTitle>
          </CardHeader>
          <CardContent>
            {profileMsg ? (
              <div className="mb-3">
                <Alert variant={profileMsg.type === 'success' ? 'success' : 'error'}>{profileMsg.text}</Alert>
              </div>
            ) : null}
            <form onSubmit={handleProfile} className="space-y-3">
              <div>
                <Label>Username</Label>
                <Input value={user.username} disabled />
              </div>
              <div>
                <Label htmlFor="name">Nama Ustaz</Label>
                <Input id="name" value={profile.name} onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))} required />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="kode">Kode Kelas</Label>
                  <Input id="kode" value={profile.kodeKelas} onChange={(e) => setProfile((p) => ({ ...p, kodeKelas: e.target.value }))} />
                </div>
                <div>
                  <Label htmlFor="namaKelas">Nama Kelas</Label>
                  <Input id="namaKelas" value={profile.namaKelas} onChange={(e) => setProfile((p) => ({ ...p, namaKelas: e.target.value }))} />
                </div>
              </div>
              <Button type="submit" disabled={savingProfile}>{savingProfile ? 'Menyimpan...' : 'Simpan Perubahan'}</Button>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Status Aplikasi</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-gray-600">
              <div className="flex items-center justify-between">
                <span>Mode data</span>
                <Badge color={isSupabaseConfigured() ? 'green' : 'yellow'}>
                  {isSupabaseConfigured() ? 'Supabase + lokal' : 'Lokal (offline)'}
                </Badge>
              </div>
              <p className="text-xs text-gray-500">
                Data tersimpan di IndexedDB perangkat ini. Sinkronisasi hanya aktif bila env Supabase diisi.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Ubah Password</CardTitle>
            </CardHeader>
            <CardContent>
              {pwMsg ? (
                <div className="mb-3">
                  <Alert variant={pwMsg.type === 'success' ? 'success' : 'error'}>{pwMsg.text}</Alert>
                </div>
              ) : null}
              <form onSubmit={handlePassword} className="space-y-3">
                <div>
                  <Label htmlFor="cur">Password Saat Ini</Label>
                  <Input id="cur" type="password" value={pw.current} onChange={(e) => setPw((p) => ({ ...p, current: e.target.value }))} required />
                </div>
                <div>
                  <Label htmlFor="next">Password Baru</Label>
                  <Input id="next" type="password" value={pw.next} onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))} required />
                </div>
                <div>
                  <Label htmlFor="confirm">Konfirmasi Password Baru</Label>
                  <Input id="confirm" type="password" value={pw.confirm} onChange={(e) => setPw((p) => ({ ...p, confirm: e.target.value }))} required />
                </div>
                <Button type="submit" variant="secondary" className="w-full" disabled={savingPw}>
                  {savingPw ? 'Menyimpan...' : 'Ubah Password'}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Button variant="outline" className="w-full" onClick={handleLogout}>Keluar</Button>
        </div>
      </div>
    </div>
  )
}
