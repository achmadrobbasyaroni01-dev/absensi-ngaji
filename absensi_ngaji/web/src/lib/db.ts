/*
 * IndexedDB data layer - Absensi Ngaji Web PWA
 * Offline-first: semua data disimpan lokal, perubahan masuk outbox untuk sinkronisasi.
 * Stores: users, kelas, santri, absensi, hafalan, target, outbox
 */

import type {
  Absensi,
  AbsensiStatus,
  Hafalan,
  Kelas,
  Operation,
  OutboxItem,
  Penilaian,
  Periode,
  Santri,
  Target,
  UserRecord,
} from './types'

export const STORE = {
  USERS: 'users',
  KELAS: 'kelas',
  SANTRI: 'santri',
  ABSENSI: 'absensi',
  HAFALAN: 'hafalan',
  TARGET: 'target',
  OUTBOX: 'outbox',
} as const

export type StoreName = (typeof STORE)[keyof typeof STORE]

const DB_NAME = 'absensi_ngaji_db'
const DB_VERSION = 2

let dbPromise: Promise<IDBDatabase> | null = null

export function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof indexedDB !== 'undefined'
}

export function openDB(): Promise<IDBDatabase> {
  if (!isBrowser()) {
    return Promise.reject(new Error('IndexedDB hanya tersedia di browser'))
  }
  if (dbPromise) return dbPromise

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      const create = (name: string, keyPath = 'id', autoIncrement = false) => {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath, autoIncrement })
        }
      }
      create(STORE.USERS, 'username')
      create(STORE.KELAS)
      create(STORE.SANTRI)
      create(STORE.ABSENSI)
      create(STORE.HAFALAN)
      create(STORE.TARGET)
      create(STORE.OUTBOX, 'id', true)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Gagal membuka IndexedDB'))
  })
  return dbPromise
}

function withStore<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  run: (objectStore: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode)
        const req = run(tx.objectStore(store))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error ?? new Error('Operasi IndexedDB gagal'))
        tx.onabort = () => reject(tx.error ?? new Error('Transaksi dibatalkan'))
      })
  )
}

export const db = {
  getAll<T>(store: StoreName): Promise<T[]> {
    return withStore<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>)
  },
  get<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
    return withStore<T | undefined>(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>)
  },
  put<T>(store: StoreName, value: T): Promise<IDBValidKey> {
    return withStore<IDBValidKey>(store, 'readwrite', (s) => s.put(value))
  },
  add<T>(store: StoreName, value: T): Promise<IDBValidKey> {
    return withStore<IDBValidKey>(store, 'readwrite', (s) => s.add(value))
  },
  delete(store: StoreName, key: IDBValidKey): Promise<undefined> {
    return withStore<undefined>(store, 'readwrite', (s) => s.delete(key))
  },
  clear(store: StoreName): Promise<undefined> {
    return withStore<undefined>(store, 'readwrite', (s) => s.clear())
  },
}

// === Helpers ===

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export function nowISO(): string {
  return new Date().toISOString()
}

export function todayStr(): string {
  const d = new Date()
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

// === Outbox ===

const LOCAL_SESSION_KEY = 'absensi_ngaji_session_v1'

/**
 * Pemilik antrean outbox = id akun Ustaz lokal yang sedang aktif.
 * Membaca sesi lokal langsung (bukan hanya filter UI) agar item
 * tidak bisa "pindah akun" saat logout/ganti akun.
 */
export function currentOwnerId(): string | null {
  if (!isBrowser()) return null
  try {
    const raw = window.localStorage.getItem(LOCAL_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { userId?: unknown }
    return typeof parsed.userId === 'string' && parsed.userId ? parsed.userId : null
  } catch {
    return null
  }
}

export async function enqueue(
  entity_type: OutboxItem['entity_type'],
  entity_id: string,
  operation: Operation,
  payload: unknown,
  ownerId?: string | null
): Promise<void> {
  const owner = ownerId ?? currentOwnerId() ?? undefined
  const item: OutboxItem = {
    entity_type,
    entity_id,
    operation,
    payload,
    created_at: nowISO(),
    sync_status: 'pending',
    sync_count: 0,
    owner_id: owner,
  }
  await db.add(STORE.OUTBOX, item)
}

export async function listOutbox(): Promise<OutboxItem[]> {
  const all = await db.getAll<OutboxItem>(STORE.OUTBOX)
  return all.sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
}

/**
 * Antrean pending/failed HANYA milik pemilik `ownerId`.
 * Item tanpa `owner_id` tidak pernah dikembalikan (tidak dapat dibuktikan pemiliknya).
 */
export async function listPendingOutbox(ownerId?: string | null): Promise<OutboxItem[]> {
  if (!ownerId) return []
  const all = await listOutbox()
  return all.filter(
    (i) =>
      (i.sync_status === 'pending' || i.sync_status === 'failed') &&
      typeof i.owner_id === 'string' &&
      i.owner_id === ownerId
  )
  // Catatan: item 'failed' ikut dicoba lagi pada sinkronisasi berikutnya;
  // item yang gagal tidak pernah dihapus karena kegagalan jaringan.
}

export async function updateOutbox(id: number, patch: Partial<OutboxItem>): Promise<void> {
  const existing = await db.get<OutboxItem>(STORE.OUTBOX, id)
  if (!existing) return
  await db.put(STORE.OUTBOX, { ...existing, ...patch, id })
}

/** Tandai antrean entity sudah tersinkron agar tidak dikirim dua kali. */
export async function markOutboxSynced(
  entityType: OutboxItem['entity_type'],
  ownerId: string
): Promise<number> {
  const all = await listOutbox()
  let marked = 0
  for (const item of all) {
    if (
      item.id !== undefined &&
      item.entity_type === entityType &&
      item.owner_id === ownerId &&
      (item.sync_status === 'pending' || item.sync_status === 'failed')
    ) {
      await updateOutbox(item.id, { sync_status: 'synced', sync_count: 0, last_error: undefined })
      marked++
    }
  }
  return marked
}

// === Users ===

export function getUserByUsername(username: string): Promise<UserRecord | undefined> {
  return db.get<UserRecord>(STORE.USERS, username.toLowerCase())
}

export function listUsers(): Promise<UserRecord[]> {
  return db.getAll<UserRecord>(STORE.USERS)
}

export async function saveUser(user: UserRecord): Promise<void> {
  await db.put(STORE.USERS, user)
  await enqueue(
    'users',
    user.id,
    'insert',
    {
      id: user.id,
      username: user.username,
      name: user.name,
      kelas_id: user.kelas_id,
    },
    user.id
  )
}





// === Kelas ===

export function getKelasById(id: string): Promise<Kelas | undefined> {
  return db.get<Kelas>(STORE.KELAS, id)
}

export function listKelas(): Promise<Kelas[]> {
  return db.getAll<Kelas>(STORE.KELAS)
}

export async function saveKelas(kelas: Kelas): Promise<void> {
  await db.put(STORE.KELAS, kelas)
  await enqueue('kelas', kelas.id, 'insert', kelas, kelas.ustaz_id || currentOwnerId())
}

// === Santri ===

export async function listSantri(kelasId: string, includeDeleted = false): Promise<Santri[]> {
  const all = await db.getAll<Santri>(STORE.SANTRI)
  return all
    .filter((s) => s.kelas_id === kelasId && (includeDeleted || !s.deleted_at))
    .sort((a, b) => a.nama.localeCompare(b.nama, 'id'))
}

/** Semua santri di kelas termasuk soft-deleted (untuk resolusi nama riwayat). */
export async function listSantriWithDeleted(kelasId: string): Promise<Santri[]> {
  return listSantri(kelasId, true)
}

export async function createSantri(input: {
  nama: string
  kelas_id: string
  masa_masuk: string
  jenis_kelamin: 'L' | 'P' | ''
}): Promise<Santri> {
  const santri: Santri = {
    id: uuid(),
    nama: input.nama.trim(),
    kelas_id: input.kelas_id,
    masa_masuk: input.masa_masuk,
    jenis_kelamin: input.jenis_kelamin,
    created_at: nowISO(),
  }
  await db.put(STORE.SANTRI, santri)
  await enqueue('santri', santri.id, 'insert', santri)
  return santri
}

export async function updateSantri(
  id: string,
  patch: Pick<Santri, 'nama' | 'masa_masuk' | 'jenis_kelamin'>
): Promise<void> {
  const existing = await db.get<Santri>(STORE.SANTRI, id)
  if (!existing) throw new Error('Santri tidak ditemukan')
  const updated: Santri = { ...existing, ...patch, nama: patch.nama.trim() }
  await db.put(STORE.SANTRI, updated)
  await enqueue('santri', id, 'update', updated)
}

/**
 * Hapus santri = SOFT DELETE.
 * Riwayat absensi & hafalan TIDAK dihapus; santri tetap ada (ditandai `deleted_at`)
 * agar nama terus terselesaikan & FK cloud `on delete restrict` aman.
 * Sync mengirim `update` (bukan `delete`); cloud santri tidak dihapus hard.
 */
export async function deleteSantri(id: string): Promise<void> {
  const existing = await db.get<Santri>(STORE.SANTRI, id)
  if (!existing) return
  if (existing.deleted_at) return // sudah soft-deleted
  const updated: Santri = { ...existing, deleted_at: nowISO() }
  await db.put(STORE.SANTRI, updated)
  await enqueue('santri', id, 'update', updated)
}

// === Absensi ===

export async function listAbsensi(kelasId: string): Promise<Absensi[]> {
  const all = await db.getAll<Absensi>(STORE.ABSENSI)
  return all
    .filter((a) => a.kelas_id === kelasId)
    .sort((a, b) => b.tanggal.localeCompare(a.tanggal))
}

export async function upsertAbsensi(input: {
  kelas_id: string
  santri_id: string
  tanggal: string
  status: AbsensiStatus
  catatan?: string
}): Promise<Absensi> {
  const id = `${input.kelas_id}-${input.santri_id}-${input.tanggal}`
  const existing = await db.get<Absensi>(STORE.ABSENSI, id)
  const record: Absensi = {
    id,
    kelas_id: input.kelas_id,
    santri_id: input.santri_id,
    tanggal: input.tanggal,
    status: input.status,
    catatan: input.catatan,
    created_at: existing?.created_at ?? nowISO(),
  }
  await db.put(STORE.ABSENSI, record)
  await enqueue('absensi', id, existing ? 'update' : 'insert', record)
  return record
}

export async function deleteAbsensi(id: string): Promise<void> {
  await db.delete(STORE.ABSENSI, id)
  await enqueue('absensi', id, 'delete', { id })
}

// === Hafalan ===

export async function listHafalan(kelasId: string): Promise<Hafalan[]> {
  const all = await db.getAll<Hafalan>(STORE.HAFALAN)
  return all
    .filter((h) => h.kelas_id === kelasId)
    .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.created_at.localeCompare(a.created_at))
}

export async function createHafalan(input: {
  kelas_id: string
  santri_id: string
  tanggal: string
  nama_surah: string
  juz: number
  ayat_awal: number
  ayat_akhir: number
  penilaian: Penilaian
  catatan?: string
}): Promise<Hafalan> {
  const record: Hafalan = { id: uuid(), created_at: nowISO(), ...input, nama_surah: input.nama_surah.trim() }
  await db.put(STORE.HAFALAN, record)
  await enqueue('hafalan', record.id, 'insert', record)
  return record
}

export async function deleteHafalan(id: string): Promise<void> {
  await db.delete(STORE.HAFALAN, id)
  await enqueue('hafalan', id, 'delete', { id })
}

/**
 * Hitung ayat unik yang disetorkan dengan penilaian LANCAR.
 * Ayat yang sama tidak dihitung dua kali (menggunakan set "surah:juz:ayat").
 * Riwayat setoran ayat yang sama tetap boleh disimpan (record tidak dihapus).
 */
export function countUniqueAyat(hafalan: Hafalan[]): { total: number; lancar: number } {
  const lancarAyat = new Set<string>()
  const allAyat = new Set<string>()
  for (const h of hafalan) {
    const start = Math.min(h.ayat_awal, h.ayat_akhir)
    const end = Math.max(h.ayat_awal, h.ayat_akhir)
    for (let a = start; a <= end; a++) {
      const key = `${h.nama_surah.trim().toLowerCase()}:${h.juz}:${a}`
      allAyat.add(key)
      if (h.penilaian === 'LANCAR') lancarAyat.add(key)
    }
  }
  return { total: allAyat.size, lancar: lancarAyat.size }
}

// === Target ===

export async function listTarget(kelasId: string): Promise<Target[]> {
  const all = await db.getAll<Target>(STORE.TARGET)
  return all.filter((t) => t.kelas_id === kelasId)
}

export async function upsertTarget(input: {
  kelas_id: string
  santri_id: string
  periode: Periode
  target_ayat: number
  realized_ayat?: number
}): Promise<Target> {
  const id = `${input.santri_id}-${input.periode}`
  const existing = await db.get<Target>(STORE.TARGET, id)
  const record: Target = {
    id,
    kelas_id: input.kelas_id,
    santri_id: input.santri_id,
    periode: input.periode,
    target_ayat: input.target_ayat,
    realized_ayat: input.realized_ayat ?? existing?.realized_ayat ?? 0,
    created_at: existing?.created_at ?? nowISO(),
  }
  await db.put(STORE.TARGET, record)
  await enqueue('target', id, existing ? 'update' : 'insert', record)
  return record
}

export async function updateTargetRealisasi(id: string, realized: number): Promise<void> {
  const existing = await db.get<Target>(STORE.TARGET, id)
  if (!existing) return
  const updated: Target = { ...existing, realized_ayat: Math.max(0, realized) }
  await db.put(STORE.TARGET, updated)
  await enqueue('target', id, 'update', updated)
}

export async function deleteTarget(id: string): Promise<void> {
  await db.delete(STORE.TARGET, id)
  await enqueue('target', id, 'delete', { id })
}
