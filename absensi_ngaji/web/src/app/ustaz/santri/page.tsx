'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/lib/AuthContext'
import {
  createSantri,
  deleteSantri,
  listSantri,
  updateSantri,
} from '@/lib/db'
import type { Santri } from '@/lib/types'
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
  Modal,
  PageHeader,
  Select,
  Spinner,
} from '@/components/ui'

interface FormState {
  nama: string
  masa_masuk: string
  jenis_kelamin: 'L' | 'P' | ''
}

const EMPTY: FormState = { nama: '', masa_masuk: todayISO(), jenis_kelamin: '' }

const AVATAR_TONES = ['bg-emerald-100 text-emerald-700', 'bg-blue-100 text-blue-700', 'bg-amber-100 text-amber-700', 'bg-purple-100 text-purple-700']

export default function SantriPage() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [santri, setSantri] = useState<Santri[]>([])
  const [search, setSearch] = useState('')
  const [form, setForm] = useState<FormState>(EMPTY)
  const [editing, setEditing] = useState<Santri | null>(null)
  const [editForm, setEditForm] = useState<FormState>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!user) return
    const data = await listSantri(user.kelasId)
    setSantri(data)
    setLoading(false)
  }, [user])

  useEffect(() => {
    reload()
  }, [reload])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return santri
    return santri.filter((s) => s.nama.toLowerCase().includes(q))
  }, [santri, search])

  function flash(msg: string) {
    setNotice(msg)
    setTimeout(() => setNotice(null), 3500)
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    setError(null)
    if (!form.nama.trim()) {
      setError('Nama santri wajib diisi')
      return
    }
    setBusy(true)
    try {
      await createSantri({ ...form, kelas_id: user.kelasId })
      setForm({ ...EMPTY, masa_masuk: todayISO() })
      await reload()
      flash('Santri berhasil ditambahkan')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah santri')
    } finally {
      setBusy(false)
    }
  }

  function openEdit(s: Santri) {
    setEditing(s)
    setEditForm({ nama: s.nama, masa_masuk: s.masa_masuk, jenis_kelamin: s.jenis_kelamin })
    setError(null)
  }

  async function handleEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editing) return
    if (!editForm.nama.trim()) {
      setError('Nama santri wajib diisi')
      return
    }
    setBusy(true)
    try {
      await updateSantri(editing.id, editForm)
      setEditing(null)
      await reload()
      flash('Data santri diperbarui')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui santri')
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(s: Santri) {
    if (!window.confirm(`Hapus santri "${s.nama}"? Data absensi & hafalan terkait tidak ikut terhapus.`)) return
    try {
      await deleteSantri(s.id)
      await reload()
      flash('Santri dihapus')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus santri')
    }
  }

  if (loading) return <Spinner label="Memuat santri..." />

  return (
    <div>
      <PageHeader title="Data Santri" description="Kelola santri di kelas Anda." />

      {notice ? <div className="mb-3"><Alert variant="success">{notice}</Alert></div> : null}
      {error ? <div className="mb-3"><Alert variant="error">{error}</Alert></div> : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:order-2">
          <CardHeader>
            <CardTitle>Tambah Santri</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAdd} className="space-y-3">
              <div>
                <Label htmlFor="nama">Nama Santri</Label>
                <Input
                  id="nama"
                  placeholder="Nama lengkap"
                  value={form.nama}
                  onChange={(e) => setForm((p) => ({ ...p, nama: e.target.value }))}
                  required
                />
              </div>
              <div>
                <Label htmlFor="masa_masuk">Masa Masuk</Label>
                <Input
                  id="masa_masuk"
                  type="date"
                  value={form.masa_masuk}
                  onChange={(e) => setForm((p) => ({ ...p, masa_masuk: e.target.value }))}
                  required
                />
              </div>
              <div>
                <Label htmlFor="jk">Jenis Kelamin</Label>
                <Select
                  id="jk"
                  value={form.jenis_kelamin}
                  onChange={(e) => setForm((p) => ({ ...p, jenis_kelamin: e.target.value as FormState['jenis_kelamin'] }))}
                >
                  <option value="">Pilih</option>
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </Select>
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? 'Menyimpan...' : 'Tambah Santri'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2 lg:order-1">
          <CardHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle>Daftar Santri {santri.length > 0 ? `(${santri.length})` : ''}</CardTitle>
              <div className="w-full sm:w-56">
                <Input
                  placeholder="Cari nama santri..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {filtered.length === 0 ? (
              <EmptyState
                title={santri.length === 0 ? 'Belum ada santri' : 'Tidak ditemukan'}
                description={santri.length === 0 ? 'Tambahkan santri pertama lewat formulir.' : 'Coba kata kunci lain.'}
              />
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
                      <tr>
                        <th className="py-2 pr-2">Santri</th>
                        <th className="py-2 pr-2">Masa Masuk</th>
                        <th className="py-2 pr-2">L/P</th>
                        <th className="py-2 pr-2">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {filtered.map((s, i) => (
                        <tr key={s.id}>
                          <td className="py-2.5 pr-2">
                            <div className="flex items-center gap-2">
                              <span className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold ${AVATAR_TONES[i % AVATAR_TONES.length]}`}>
                                {s.nama.slice(0, 1).toUpperCase()}
                              </span>
                              <span className="font-medium text-gray-900">{s.nama}</span>
                            </div>
                          </td>
                          <td className="py-2.5 pr-2 text-gray-600">{formatTanggalIndonesia(s.masa_masuk)}</td>
                          <td className="py-2.5 pr-2 text-gray-600">{s.jenis_kelamin === 'L' ? 'Laki-laki' : s.jenis_kelamin === 'P' ? 'Perempuan' : '-'}</td>
                          <td className="py-2.5 pr-2">
                            <div className="flex gap-2">
                              <Button size="sm" variant="outline" onClick={() => openEdit(s)}>Edit</Button>
                              <Button size="sm" variant="danger" onClick={() => handleDelete(s)}>Hapus</Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <ul className="space-y-2 md:hidden">
                  {filtered.map((s, i) => (
                    <li key={s.id} className="rounded-lg border border-gray-200 p-3">
                      <div className="flex items-start gap-3">
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${AVATAR_TONES[i % AVATAR_TONES.length]}`}>
                          {s.nama.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-gray-900">{s.nama}</p>
                          <p className="text-xs text-gray-500">Masuk {formatTanggalIndonesia(s.masa_masuk)}</p>
                          <p className="text-xs text-gray-500">{s.jenis_kelamin === 'L' ? 'Laki-laki' : s.jenis_kelamin === 'P' ? 'Perempuan' : 'Jenis kelamin belum diisi'}</p>
                        </div>
                        <Badge color="gray">{s.jenis_kelamin || '?'}</Badge>
                      </div>
                      <div className="mt-3 flex gap-2">
                        <Button size="sm" variant="outline" className="flex-1" onClick={() => openEdit(s)}>Edit</Button>
                        <Button size="sm" variant="danger" className="flex-1" onClick={() => handleDelete(s)}>Hapus</Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Modal
        open={editing !== null}
        title="Edit Santri"
        onClose={() => setEditing(null)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditing(null)}>Batal</Button>
            <Button form="edit-santri" type="submit" disabled={busy}>{busy ? 'Menyimpan...' : 'Simpan'}</Button>
          </div>
        }
      >
        <form id="edit-santri" onSubmit={handleEdit} className="space-y-3">
          <div>
            <Label htmlFor="edit-nama">Nama Santri</Label>
            <Input
              id="edit-nama"
              value={editForm.nama}
              onChange={(e) => setEditForm((p) => ({ ...p, nama: e.target.value }))}
              required
            />
          </div>
          <div>
            <Label htmlFor="edit-masuk">Masa Masuk</Label>
            <Input
              id="edit-masuk"
              type="date"
              value={editForm.masa_masuk}
              onChange={(e) => setEditForm((p) => ({ ...p, masa_masuk: e.target.value }))}
              required
            />
          </div>
          <div>
            <Label htmlFor="edit-jk">Jenis Kelamin</Label>
            <Select
              id="edit-jk"
              value={editForm.jenis_kelamin}
              onChange={(e) => setEditForm((p) => ({ ...p, jenis_kelamin: e.target.value as FormState['jenis_kelamin'] }))}
            >
              <option value="">Pilih</option>
              <option value="L">Laki-laki</option>
              <option value="P">Perempuan</option>
            </Select>
          </div>
        </form>
      </Modal>
    </div>
  )
}
