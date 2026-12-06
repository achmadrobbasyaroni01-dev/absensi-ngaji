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
  SesiNgaji,
  Target,
  UserRecord,
} from './types'

export const STORE = {
  USERS: 'users',
  KELAS: 'kelas',
  SANTRI: 'santri',
  SESI: 'sesi',
  ABSENSI: 'absensi',
  HAFALAN: 'hafalan',
  TARGET: 'target',
  OUTBOX: 'outbox',
} as const

export type StoreName = (typeof STORE)[keyof typeof STORE]

const DB_NAME = 'absensi_ngaji_db'
// v3: menambah store `sesi` + memigrasikan absensi/hafalan lama ke sesi historis.
const DB_VERSION = 3

let dbPromise: Promise<IDBDatabase> | null = null

export function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof indexedDB !== 'undefined'
}

/**
 * Batas aman agar loading tidak pernah menggantung tanpa akhir.
 * Ini BUKAN mekanisme logout: sesi lokal tidak diubah saat database
 * gagal dibuka; pengguna mendapat pesan error dan tombol Coba Lagi.
 */
const DB_OPEN_TIMEOUT_MS = 15_000

export function openDB(): Promise<IDBDatabase> {
  if (!isBrowser()) {
    return Promise.reject(new Error('IndexedDB hanya tersedia di browser'))
  }
  if (dbPromise) return dbPromise

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false

    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(watchdog)
      fn()
    }

    const fail = (message: string) => {
      finish(() => {
        // Jangan simpan promise gagal: "Coba Lagi" harus bisa membuka ulang.
        dbPromise = null
        reject(new Error(message))
      })
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION)

    const watchdog = setTimeout(() => {
      fail(
        'Pembukaan database lokal terlalu lama. Tutup tab aplikasi lain yang masih terbuka, lalu klik Coba Lagi.'
      )
    }, DB_OPEN_TIMEOUT_MS)

    req.onupgradeneeded = (event) => {
      const db = req.result
      const create = (name: string, keyPath = 'id', autoIncrement = false) => {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath, autoIncrement })
        }
      }
      create(STORE.USERS, 'username')
      create(STORE.KELAS)
      create(STORE.SANTRI)
      create(STORE.SESI)
      create(STORE.ABSENSI)
      create(STORE.HAFALAN)
      create(STORE.TARGET)
      create(STORE.OUTBOX, 'id', true)

      // Upgrade v2 -> v3: catatan lama tanpa sesi diberi sesi historis default
      // (Sesi 1, keterangan kosong). Tidak ada data yang dihapus.
      if (event.oldVersion < 3 && req.transaction) {
        migrateLegacyRecordsToSesi(req.transaction)
      }
    }

    // Upgrade menunggu koneksi versi lama (tab/jendela lain) ditutup.
    // Tanpa handler ini request tidak pernah selesai -> "Memeriksa sesi" macet.
    req.onblocked = () => {
      fail(
        'Database lokal sedang dipakai tab atau jendela aplikasi lain versi lama. Tutup tab tersebut, lalu klik Coba Lagi.'
      )
    }

    req.onsuccess = () => {
      const database = req.result
      if (settled) {
        // Permintaan sudah dilaporkan gagal (blocked/timeout): jangan bocorkan koneksi.
        database.close()
        return
      }
      settled = true
      clearTimeout(watchdog)
      // Tab lain ingin melakukan upgrade: lepaskan koneksi agar tidak deadlock.
      database.onversionchange = () => {
        database.close()
        dbPromise = null
      }
      resolve(database)
    }

    req.onerror = () => {
      finish(() => {
        dbPromise = null
        reject(req.error ?? new Error('Gagal membuka IndexedDB'))
      })
    }
  })
  return dbPromise
}

interface LegacyRecord {
  id: string
  kelas_id?: string
  tanggal?: string
  sesi_id?: string
  created_at?: string
}

/**
 * Migrasi data lokal lama ke model sesi. Dijalankan di dalam transaksi
 * `versionchange` sehingga atomik: semua catatan lama mendapat `sesi_id`
 * dari sesi historis yang dibuat deterministik per (kelas, tanggal).
 * Keterangan sengaja dikosongkan karena tidak pernah tercatat sebelumnya.
 */
function migrateLegacyRecordsToSesi(tx: IDBTransaction): void {
  const sesiStore = tx.objectStore(STORE.SESI)
  const absStore = tx.objectStore(STORE.ABSENSI)
  const hafStore = tx.objectStore(STORE.HAFALAN)
  const groups = new Map<string, { id: string; kelas_id: string; tanggal: string; at: string }>()
  const absRows: LegacyRecord[] = []
  const hafRows: LegacyRecord[] = []
  let remaining = 2

  const collect = (row: LegacyRecord) => {
    if (!row || !row.kelas_id || !row.tanggal || row.sesi_id) return
    const key = `${row.kelas_id}|${row.tanggal}`
    const at = row.created_at ?? new Date().toISOString()
    const prev = groups.get(key)
    if (!prev) {
      groups.set(key, {
        id: `legacy-${row.kelas_id}-${row.tanggal}`,
        kelas_id: row.kelas_id,
        tanggal: row.tanggal,
        at,
      })
    } else if (at < prev.at) {
      prev.at = at
    }
  }

  const finish = () => {
    remaining--
    if (remaining > 0) return
    for (const g of groups.values()) {
      const sesi: SesiNgaji = {
        id: g.id,
        kelas_id: g.kelas_id,
        tanggal: g.tanggal,
        nomor_sesi: 1,
        keterangan: '',
        created_at: g.at,
        updated_at: g.at,
      }
      sesiStore.put(sesi)
    }
    const rewrite = (store: IDBObjectStore, rows: LegacyRecord[]) => {
      for (const row of rows) {
        if (!row || !row.kelas_id || !row.tanggal || row.sesi_id) continue
        store.put({ ...row, sesi_id: `legacy-${row.kelas_id}-${row.tanggal}` })
      }
    }
    rewrite(absStore, absRows)
    rewrite(hafStore, hafRows)
  }

  const absReq = absStore.getAll()
  absReq.onsuccess = () => {
    absRows.push(...(absReq.result as LegacyRecord[]))
    absRows.forEach(collect)
    finish()
  }
  const hafReq = hafStore.getAll()
  hafReq.onsuccess = () => {
    hafRows.push(...(hafReq.result as LegacyRecord[]))
    hafRows.forEach(collect)
    finish()
  }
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

// === Sesi Ngaji ===

export async function listSesi(kelasId: string): Promise<SesiNgaji[]> {
  const all = await db.getAll<SesiNgaji>(STORE.SESI)
  return all
    .filter((s) => s.kelas_id === kelasId)
    .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || a.nomor_sesi - b.nomor_sesi)
}

export async function listSesiByTanggal(kelasId: string, tanggal: string): Promise<SesiNgaji[]> {
  const all = await listSesi(kelasId)
  return all.filter((s) => s.tanggal === tanggal).sort((a, b) => a.nomor_sesi - b.nomor_sesi)
}

export function getSesiById(id: string): Promise<SesiNgaji | undefined> {
  return db.get<SesiNgaji>(STORE.SESI, id)
}

/**
 * Membuat sesi baru pada satu tanggal. Nomor sesi otomatis berurutan.
 * Sesi ganda tidak disengaja dicegah: nomor unik per tanggal dan
 * keterangan (jika diisi) tidak boleh sama pada tanggal yang sama.
 */
export async function createSesi(input: {
  kelas_id: string
  tanggal: string
  keterangan?: string
  nomor_sesi?: number
}): Promise<SesiNgaji> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.tanggal)) {
    throw new Error('Tanggal sesi tidak valid')
  }
  const existing = await listSesiByTanggal(input.kelas_id, input.tanggal)
  const keterangan = (input.keterangan ?? '').trim()
  if (
    keterangan &&
    existing.some((s) => s.keterangan.trim().toLowerCase() === keterangan.toLowerCase())
  ) {
    throw new Error('Sesi dengan keterangan yang sama sudah ada pada tanggal ini')
  }
  const nomor =
    input.nomor_sesi ?? (existing.length > 0 ? Math.max(...existing.map((s) => s.nomor_sesi)) + 1 : 1)
  if (!Number.isInteger(nomor) || nomor < 1) throw new Error('Nomor sesi tidak valid')
  if (existing.some((s) => s.nomor_sesi === nomor)) {
    throw new Error(`Sesi nomor ${nomor} sudah ada pada tanggal ini`)
  }

  const now = nowISO()
  const sesi: SesiNgaji = {
    id: uuid(),
    kelas_id: input.kelas_id,
    tanggal: input.tanggal,
    nomor_sesi: nomor,
    keterangan,
    created_at: now,
    updated_at: now,
  }
  await db.put(STORE.SESI, sesi)
  await enqueue('sesi', sesi.id, 'insert', sesi)
  return sesi
}

export async function updateSesi(
  id: string,
  patch: { keterangan?: string; nomor_sesi?: number }
): Promise<SesiNgaji> {
  const existing = await getSesiById(id)
  if (!existing) throw new Error('Sesi tidak ditemukan')
  const siblings = (await listSesiByTanggal(existing.kelas_id, existing.tanggal)).filter(
    (s) => s.id !== id
  )
  const keterangan =
    patch.keterangan !== undefined ? patch.keterangan.trim() : existing.keterangan
  if (
    keterangan &&
    siblings.some((s) => s.keterangan.trim().toLowerCase() === keterangan.toLowerCase())
  ) {
    throw new Error('Sesi dengan keterangan yang sama sudah ada pada tanggal ini')
  }
  const nomor = patch.nomor_sesi ?? existing.nomor_sesi
  if (!Number.isInteger(nomor) || nomor < 1) throw new Error('Nomor sesi tidak valid')
  if (siblings.some((s) => s.nomor_sesi === nomor)) {
    throw new Error(`Sesi nomor ${nomor} sudah ada pada tanggal ini`)
  }
  const updated: SesiNgaji = {
    ...existing,
    keterangan,
    nomor_sesi: nomor,
    updated_at: nowISO(),
  }
  await db.put(STORE.SESI, updated)
  await enqueue('sesi', id, 'update', updated)
  return updated
}

/**
 * Hapus sesi hanya jika tidak memiliki absensi/setoran.
 * Riwayat yang masih terhubung tidak boleh hilang tanpa disengaja.
 */
export async function deleteSesi(id: string): Promise<void> {
  const sesi = await getSesiById(id)
  if (!sesi) return
  const absensi = (await db.getAll<Absensi>(STORE.ABSENSI)).filter((a) => a.sesi_id === id)
  const hafalan = (await db.getAll<Hafalan>(STORE.HAFALAN)).filter((h) => h.sesi_id === id)
  if (absensi.length > 0 || hafalan.length > 0) {
    throw new Error(
      `Sesi tidak dapat dihapus: masih memiliki ${absensi.length} absensi dan ${hafalan.length} setoran. ` +
        'Hapus catatan tersebut terlebih dahulu agar riwayat tidak hilang.'
    )
  }
  await db.delete(STORE.SESI, id)
  await enqueue('sesi', id, 'delete', { id })
}

/**
 * Sesi default untuk sebuah tanggal: sesi bernomor terbesar bila ada,
 * atau sesi baru "Sesi 1" (keterangan kosong, tidak mengarang kegiatan).
 */
export async function ensureSesiForDate(kelas_id: string, tanggal: string): Promise<SesiNgaji> {
  const existing = await listSesiByTanggal(kelas_id, tanggal)
  if (existing.length > 0) return existing[existing.length - 1]
  return createSesi({ kelas_id, tanggal, keterangan: '' })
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
  sesi_id?: string
}): Promise<Absensi> {
  // Satu absensi per santri per SESI. Catatan lama tanpa sesi tetap dicari
  // dengan kunci lama (kelas+santri+tanggal) agar tidak terduplikasi saat diedit.
  const all = await db.getAll<Absensi>(STORE.ABSENSI)
  const existing = input.sesi_id
    ? all.find((a) => a.sesi_id === input.sesi_id && a.santri_id === input.santri_id)
    : all.find(
        (a) =>
          !a.sesi_id &&
          a.kelas_id === input.kelas_id &&
          a.santri_id === input.santri_id &&
          a.tanggal === input.tanggal
      )
  const id =
    existing?.id ??
    (input.sesi_id
      ? `${input.kelas_id}-${input.sesi_id}-${input.santri_id}`
      : `${input.kelas_id}-${input.santri_id}-${input.tanggal}`)
  const record: Absensi = {
    id,
    kelas_id: input.kelas_id,
    santri_id: input.santri_id,
    tanggal: input.tanggal,
    status: input.status,
    catatan: input.catatan,
    sesi_id: input.sesi_id ?? existing?.sesi_id,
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
  sesi_id?: string
}): Promise<Hafalan> {
  const namaSurah = input.nama_surah.trim()
  // Cegah setoran identik tercatat dua kali pada sesi (atau tanggal) yang sama.
  const all = await db.getAll<Hafalan>(STORE.HAFALAN)
  const duplicate = all.some(
    (h) =>
      h.santri_id === input.santri_id &&
      h.nama_surah.trim().toLowerCase() === namaSurah.toLowerCase() &&
      h.juz === input.juz &&
      h.ayat_awal === input.ayat_awal &&
      h.ayat_akhir === input.ayat_akhir &&
      h.penilaian === input.penilaian &&
      (input.sesi_id ? h.sesi_id === input.sesi_id : !h.sesi_id && h.tanggal === input.tanggal)
  )
  if (duplicate) {
    throw new Error('Setoran yang sama sudah tercatat pada sesi ini')
  }
  const record: Hafalan = {
    id: uuid(),
    created_at: nowISO(),
    ...input,
    nama_surah: namaSurah,
  }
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
