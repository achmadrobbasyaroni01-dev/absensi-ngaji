/*
 * Sync adapter - Absensi Ngaji Web PWA
 *
 * Skema cloud final memakai:
 * - users.id / kelas.id / ... : SERIAL (tetap kompatibel dengan Flutter)
 * - users.auth_user_id       : UUID milik Supabase Auth
 * - *.client_id              : ID stabil dari perangkat (UUID/composite lokal)
 *
 * Outbox menyimpan ID lokal. Saat upload, adapter:
 * 1. memetakan auth.uid() -> public.users.auth_user_id;
 * 2. memetakan kelas_id/santri_id lokal -> ID SERIAL server;
 * 3. mengirim client_id, bukan id SERIAL.
 *
 * Tanpa sesi Supabase Auth yang valid, sinkronisasi tidak dipaksakan:
 * aplikasi tetap berjalan penuh secara lokal/offline.
 */

import { createClient } from '@/utils/supabase/client'
import { currentOwnerId, db, listPendingOutbox, updateOutbox, STORE } from './db'
import type {
  Absensi,
  AbsensiStatus,
  Hafalan,
  Kelas,
  OutboxItem,
  Penilaian,
  Santri,
  SesiNgaji,
  Target,
  UserRecord,
} from './types'

const TOKEN_KEY = 'absensi_ngaji_cloud_token'
const OWNER_KEY = 'absensi_ngaji_cloud_owner'
const STATUS_KEY = 'absensi_ngaji_cloud_status_v1'
const LOCAL_SESSION_KEY = 'absensi_ngaji_session_v1'

export type CloudAuthState =
  | 'connected'
  | 'confirm-email'
  | 'failed'
  | 'offline'
  | 'unconfigured'
  | 'profile-failed'

export interface CloudAuthStatus {
  state: CloudAuthState
  message: string
}

export function setCloudStatus(status: CloudAuthStatus): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STATUS_KEY, JSON.stringify(status))
  } catch {
    // localStorage tidak tersedia; status hanya bersifat informatif.
  }
}

export function clearCloudStatus(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(STATUS_KEY)
  } catch {
    // abaikan
  }
}

export function getCloudStatus(): CloudAuthStatus | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STATUS_KEY)
    return raw ? (JSON.parse(raw) as CloudAuthStatus) : null
  } catch {
    return null
  }
}

function shortHash(value: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/**
 * Supabase Auth membutuhkan email. Username lokal tetap menjadi
 * kredensial utama; email sintetis hanya dipakai untuk identitas cloud.
 * Username yang sudah berformat email dipakai apa adanya.
 */
export function cloudEmailForUsername(username: string): string {
  const normalized = username.trim().toLowerCase()
  if (normalized.includes('@')) return normalized
  const slug =
    normalized
      .replace(/[^a-z0-9._+-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'ustaz'
  return `${slug}.${shortHash(normalized)}@ustaz.absensi-ngaji.app`
}

interface LocalSession {
  userId?: string
  username?: string
  kelasId?: string
}

function readLocalSession(): LocalSession | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LOCAL_SESSION_KEY)
    if (!raw) return null
    return JSON.parse(raw) as LocalSession
  } catch {
    return null
  }
}

function localSessionUsername(): string | null {
  const s = readLocalSession()
  return typeof s?.username === 'string' ? s.username.toLowerCase() : null
}

/** Sesi masih milik pemilik antrean yang sama? Cegah pengiriman lintas akun. */
function sessionMatchesOwner(ownerId: string): boolean {
  return currentOwnerId() === ownerId
}

export function getSupabaseConfig(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null
  return { url: url.replace(/\/$/, ''), anonKey }
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null
}

export function getCloudToken(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function getCloudOwner(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(OWNER_KEY)
  } catch {
    return null
  }
}

export function setCloudToken(token: string | null, owner?: string | null): void {
  if (typeof window === 'undefined') return
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token)
    if (owner) window.localStorage.setItem(OWNER_KEY, owner.trim().toLowerCase())
    else window.localStorage.removeItem(OWNER_KEY)
  } else {
    window.localStorage.removeItem(TOKEN_KEY)
    window.localStorage.removeItem(OWNER_KEY)
  }
}

export function isOnline(): boolean {
  if (typeof navigator === 'undefined') return true
  return navigator.onLine !== false
}

async function getAccessToken(): Promise<string | null> {
  if (typeof window === 'undefined') return null
  const localUser = localSessionUsername()
  if (!localUser) return null

  try {
    if (isSupabaseConfigured()) {
      const supabase = createClient()
      const { data } = await supabase.auth.getSession()
      const session = data.session
      const expectedEmail = cloudEmailForUsername(localUser)
      const sessionEmail = session?.user?.email?.toLowerCase()
      if (session?.access_token && sessionEmail === expectedEmail) {
        setCloudToken(session.access_token, localUser)
        return session.access_token
      }
    }
  } catch {
    // Jaringan/konfigurasi bermasalah; coba token terakhir.
  }

  const token = getCloudToken()
  const owner = getCloudOwner()
  if (token && owner === localUser) return token
  return null
}

async function updateUserKelas(
  config: Config,
  token: string,
  userId: number,
  kelasId: number
): Promise<void> {
  // Kolom opsional; kegagalan tidak memblokir sinkronisasi inti.
  try {
    await fetch(`${config.url}/rest/v1/users?id=eq.${userId}`, {
      method: 'PATCH',
      headers: headers(config, token),
      body: JSON.stringify({ kelas_id: kelasId }),
    })
  } catch {
    // abaikan; relasi kelas.ustaz_id tetap otoritatif untuk RLS
  }
}

function jwtSubject(token: string): string | null {
  try {
    const part = token.split('.')[1]
    if (!part) return null
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
    const payload = JSON.parse(atob(padded)) as { sub?: unknown }
    return typeof payload.sub === 'string' ? payload.sub : null
  } catch {
    return null
  }
}

interface SyncContext {
  userId: number | null
  kelasId: number | null
  santriByClient: Map<string, number>
  sesiByClient: Map<string, number>
  sesiSchema: boolean
}

interface Config {
  url: string
  anonKey: string
}

/**
 * Tabel sesi_ngaji baru ada setelah migration 20261206 diterapkan.
 * Probe sekali per sesi; kegagalan jaringan tidak di-cache agar bisa
 * dicoba lagi saat koneksi pulih.
 */
let sesiSchemaAvailable: boolean | null = null

async function hasSesiSchema(config: Config, token: string): Promise<boolean> {
  if (sesiSchemaAvailable !== null) return sesiSchemaAvailable
  try {
    const res = await fetch(`${config.url}/rest/v1/sesi_ngaji?select=id&limit=1`, {
      headers: headers(config, token),
    })
    // Hanya hasil positif yang di-cache: setelah migration diterapkan,
    // sinkronisasi berikutnya bisa langsung mendeteksi tabel tanpa reload.
    if (res.ok) sesiSchemaAvailable = true
    return res.ok
  } catch {
    return false
  }
}

/** Nama tabel cloud untuk sebuah entity outbox (`sesi` -> `sesi_ngaji`). */
function tableForEntity(entityType: OutboxItem['entity_type']): string {
  return entityType === 'sesi' ? 'sesi_ngaji' : entityType
}

function headers(config: Config, token: string): Record<string, string> {
  return {
    apikey: config.anonKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
}

async function selectRows<T>(
  config: Config,
  token: string,
  path: string
): Promise<T[]> {
  const res = await fetch(`${config.url}/rest/v1/${path}`, {
    headers: headers(config, token),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`GET ${path.split('?')[0]} gagal (${res.status}) ${text.slice(0, 160)}`)
  }
  return (await res.json()) as T[]
}

async function upsertRow(
  config: Config,
  token: string,
  table: string,
  payload: Record<string, unknown>,
  onConflict: string
): Promise<Record<string, unknown>> {
  const res = await fetch(
    `${config.url}/rest/v1/${table}?on_conflict=${onConflict}&select=id`,
    {
      method: 'POST',
      headers: {
        ...headers(config, token),
        Prefer: 'resolution=merge-duplicates,return=representation',
      },
      body: JSON.stringify(payload),
    }
  )
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`POST ${table} gagal (${res.status}) ${text.slice(0, 180)}`)
  }
  const rows = (await res.json().catch(() => [])) as Record<string, unknown>[]
  return rows[0] ?? {}
}

/**
 * Memastikan baris public.users ada segera setelah sesi Supabase Auth valid.
 * Identitas memakai JWT `sub` (auth.users.id), bukan ID lokal IndexedDB.
 * Idempoten: profil yang sudah ada tidak ditimpa; tidak mengirim password_hash.
 */
export async function ensureUserProfile(
  token: string,
  profile: { userId: string; username: string; name: string }
): Promise<{ ok: boolean; authUserId: string | null; error?: string }> {
  const config = getSupabaseConfig()
  if (!config) return { ok: false, authUserId: null, error: 'Supabase belum dikonfigurasi' }
  const authUserId = jwtSubject(token)
  if (!authUserId) return { ok: false, authUserId: null, error: 'Token tidak memiliki identitas user (sub)' }

  try {
    const existing = await selectRows<{ id: number }>(
      config,
      token,
      `users?select=id&auth_user_id=eq.${encodeURIComponent(authUserId)}&limit=1`
    )
    if (existing.length > 0) return { ok: true, authUserId }

    await upsertRow(
      config,
      token,
      'users',
      {
        auth_user_id: authUserId,
        username: profile.username.trim().toLowerCase(),
        name: profile.name.trim(),
      },
      'auth_user_id'
    )
    return { ok: true, authUserId }
  } catch (err) {
    return {
      ok: false,
      authUserId,
      error: err instanceof Error ? err.message : 'Gagal membuat profil cloud',
    }
  }
}

async function deleteByClientId(
  config: Config,
  token: string,
  entityType: OutboxItem['entity_type'],
  clientId: string
): Promise<void> {
  const table = tableForEntity(entityType)
  const res = await fetch(
    `${config.url}/rest/v1/${table}?client_id=eq.${encodeURIComponent(clientId)}`,
    { method: 'DELETE', headers: headers(config, token) }
  )
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`DELETE ${table} gagal (${res.status}) ${text.slice(0, 180)}`)
  }
}

function numberId(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

async function loadContext(
  config: Config,
  token: string,
  authUserId: string
): Promise<SyncContext> {
  const users = await selectRows<{ id: number }>(
    config,
    token,
    `users?select=id&auth_user_id=eq.${encodeURIComponent(authUserId)}&limit=1`
  )
  const userId = users[0]?.id ?? null
  let kelasId: number | null = null
  const santriByClient = new Map<string, number>()
  const sesiByClient = new Map<string, number>()
  const sesiSchema = await hasSesiSchema(config, token)

  if (userId) {
    const kelas = await selectRows<{ id: number }>(
      config,
      token,
      `kelas?select=id&ustaz_id=eq.${userId}&limit=1`
    )
    kelasId = kelas[0]?.id ?? null
  }

  if (kelasId) {
    const santri = await selectRows<{ id: number; client_id: string | null }>(
      config,
      token,
      `santri?select=id,client_id&kelas_id=eq.${kelasId}`
    )
    for (const row of santri) {
      if (row.client_id) santriByClient.set(row.client_id, row.id)
    }
    if (sesiSchema) {
      const sesi = await selectRows<{ id: number; client_id: string | null }>(
        config,
        token,
        `sesi_ngaji?select=id,client_id&kelas_id=eq.${kelasId}`
      )
      for (const row of sesi) {
        if (row.client_id) sesiByClient.set(row.client_id, row.id)
      }
    }
  }

  return { userId, kelasId, santriByClient, sesiByClient, sesiSchema }
}

async function upsertUser(
  config: Config,
  token: string,
  ctx: SyncContext,
  authUserId: string,
  payload: unknown
): Promise<void> {
  const p = payload as Partial<UserRecord>
  const username = String(p.username ?? '').trim().toLowerCase()
  const name = String(p.name ?? '').trim()
  if (!username || !name) throw new Error('Payload users tidak lengkap')

  const row = await upsertRow(
    config,
    token,
    'users',
    { auth_user_id: authUserId, client_id: String(p.id ?? '') || null, username, name },
    'auth_user_id'
  )
  ctx.userId = numberId(row.id) ?? ctx.userId
}

async function upsertKelas(
  config: Config,
  token: string,
  ctx: SyncContext,
  payload: unknown
): Promise<void> {
  if (!ctx.userId) {
    throw new Error('Profil users belum tersinkron; kelas menunggu antrean users.')
  }
  const p = payload as Partial<Kelas>
  const kodeKelas = String(p.kode_kelas ?? '').trim()
  const namaKelas = String(p.nama_kelas ?? '').trim()
  if (!kodeKelas || !namaKelas) throw new Error('Payload kelas tidak lengkap')

  const row = await upsertRow(
    config,
    token,
    'kelas',
    {
      client_id: String(p.id ?? '') || null,
      ustaz_id: ctx.userId,
      kode_kelas: kodeKelas,
      nama_kelas: namaKelas,
    },
    'ustaz_id'
  )
  ctx.kelasId = numberId(row.id) ?? ctx.kelasId
  // Relasi FK users.kelas_id di server (opsional; RLS tetap memakai kelas.ustaz_id).
  if (ctx.userId && ctx.kelasId) await updateUserKelas(config, token, ctx.userId, ctx.kelasId)
}

async function upsertSantri(
  config: Config,
  token: string,
  ctx: SyncContext,
  payload: unknown
): Promise<void> {
  if (!ctx.kelasId) {
    throw new Error('Kelas belum tersinkron; santri menunggu antrean kelas.')
  }
  const p = payload as Partial<Santri>
  const clientId = String(p.id ?? '')
  const nama = String(p.nama ?? '').trim()
  const masaMasuk = String(p.masa_masuk ?? '')
  if (!clientId || !nama || !masaMasuk) throw new Error('Payload santri tidak lengkap')

  const row = await upsertRow(
    config,
    token,
    'santri',
    {
      client_id: clientId,
      kelas_id: ctx.kelasId,
      nama,
      masa_masuk: masaMasuk,
      jenis_kelamin: p.jenis_kelamin || null,
      deleted_at: p.deleted_at ?? null,
    },
    'client_id'
  )
  const id = numberId(row.id)
  if (id) ctx.santriByClient.set(clientId, id)
}

async function resolveSantriId(
  config: Config,
  token: string,
  ctx: SyncContext,
  clientId: string
): Promise<number> {
  const cached = ctx.santriByClient.get(clientId)
  if (cached) return cached
  if (!ctx.kelasId) throw new Error('Kelas belum tersinkron')

  const rows = await selectRows<{ id: number }>(
    config,
    token,
    `santri?select=id&client_id=eq.${encodeURIComponent(clientId)}&kelas_id=eq.${ctx.kelasId}&limit=1`
  )
  const id = rows[0]?.id
  if (!id) throw new Error('Santri belum tersinkron; tunggu antrean santri.')
  ctx.santriByClient.set(clientId, id)
  return id
}

async function upsertSesi(
  config: Config,
  token: string,
  ctx: SyncContext,
  payload: unknown
): Promise<void> {
  if (!ctx.sesiSchema) {
    throw new Error(
      'Tabel sesi_ngaji belum ada di Supabase. Terapkan migration 20261206_absensi_ngaji_sesi_ngaji.sql.'
    )
  }
  if (!ctx.kelasId) {
    throw new Error('Kelas belum tersinkron; sesi menunggu antrean kelas.')
  }
  const p = payload as Partial<SesiNgaji>
  const clientId = String(p.id ?? '')
  const tanggal = String(p.tanggal ?? '')
  const nomor = Number(p.nomor_sesi)
  if (!clientId || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !Number.isInteger(nomor) || nomor < 1) {
    throw new Error('Payload sesi tidak lengkap')
  }

  const row = await upsertRow(
    config,
    token,
    'sesi_ngaji',
    {
      client_id: clientId,
      kelas_id: ctx.kelasId,
      tanggal,
      nomor_sesi: nomor,
      keterangan: String(p.keterangan ?? ''),
      updated_at: p.updated_at ?? new Date().toISOString(),
    },
    'client_id'
  )
  const id = numberId(row.id)
  if (id) ctx.sesiByClient.set(clientId, id)
}

async function resolveSesiId(
  config: Config,
  token: string,
  ctx: SyncContext,
  clientId: string
): Promise<number> {
  const cached = ctx.sesiByClient.get(clientId)
  if (cached) return cached
  if (!ctx.kelasId) throw new Error('Kelas belum tersinkron')

  const rows = await selectRows<{ id: number }>(
    config,
    token,
    `sesi_ngaji?select=id&client_id=eq.${encodeURIComponent(clientId)}&kelas_id=eq.${ctx.kelasId}&limit=1`
  )
  const id = rows[0]?.id
  if (!id) throw new Error('Sesi belum tersinkron; tunggu antrean sesi.')
  ctx.sesiByClient.set(clientId, id)
  return id
}

async function pushEntity(
  config: Config,
  token: string,
  authUserId: string,
  ctx: SyncContext,
  item: OutboxItem
): Promise<void> {
  if (item.operation === 'delete') {
    await deleteByClientId(config, token, item.entity_type, item.entity_id)
    return
  }

  if (item.entity_type === 'sesi') {
    await upsertSesi(config, token, ctx, item.payload)
    return
  }

  if (item.entity_type === 'users') {
    // Hanya profil pemilik sesi yang boleh dipush; tidak pernah menimpa profil akun lain.
    const p = item.payload as Partial<UserRecord>
    if (String(p.id ?? '') !== item.owner_id) {
      throw new Error('Payload users bukan milik pemilik antrean; dilewati.')
    }
    await upsertUser(config, token, ctx, authUserId, item.payload)
    return
  }
  if (item.entity_type === 'kelas') {
    await upsertKelas(config, token, ctx, item.payload)
    return
  }
  if (item.entity_type === 'santri') {
    await upsertSantri(config, token, ctx, item.payload)
    return
  }

  if (!ctx.kelasId) throw new Error('Kelas belum tersinkron')
  const kelasId = ctx.kelasId

  if (item.entity_type === 'absensi') {
    const p = item.payload as Absensi
    const santriId = await resolveSantriId(config, token, ctx, p.santri_id)
    const sesiId =
      p.sesi_id && ctx.sesiSchema
        ? await resolveSesiId(config, token, ctx, p.sesi_id)
        : null
    await upsertRow(
      config,
      token,
      'absensi',
      {
        client_id: p.id,
        kelas_id: kelasId,
        santri_id: santriId,
        ...(sesiId ? { sesi_id: sesiId } : {}),
        tanggal: p.tanggal,
        status: p.status,
        catatan: p.catatan ?? null,
      },
      // client_id unik; kunci natural lama (kelas,santri,tanggal) tidak lagi
      // berlaku setelah satu tanggal boleh memiliki beberapa sesi.
      'client_id'
    )
    return
  }

  if (item.entity_type === 'hafalan') {
    const p = item.payload as Hafalan
    const santriId = await resolveSantriId(config, token, ctx, p.santri_id)
    const sesiId =
      p.sesi_id && ctx.sesiSchema
        ? await resolveSesiId(config, token, ctx, p.sesi_id)
        : null
    await upsertRow(
      config,
      token,
      'hafalan',
      {
        client_id: p.id,
        kelas_id: kelasId,
        santri_id: santriId,
        ...(sesiId ? { sesi_id: sesiId } : {}),
        tanggal: p.tanggal,
        nama_surah: p.nama_surah,
        juz: p.juz,
        ayat_awal: p.ayat_awal,
        ayat_akhir: p.ayat_akhir,
        penilaian: p.penilaian,
        catatan: p.catatan ?? null,
      },
      'client_id'
    )
    return
  }

  const p = item.payload as Target
  const santriId = await resolveSantriId(config, token, ctx, p.santri_id)
  await upsertRow(
    config,
    token,
    'target',
    {
      client_id: p.id,
      kelas_id: kelasId,
      santri_id: santriId,
      periode: p.periode,
      target_ayat: p.target_ayat,
      realized_ayat: p.realized_ayat,
    },
    'santri_id,periode'
  )
}

export interface SyncResult {
  configured: boolean
  online: boolean
  hasToken: boolean
  total: number
  synced: number
  failed: number
  message: string
}

export async function syncOutbox(): Promise<SyncResult> {
  const config = getSupabaseConfig()
  const online = isOnline()

  // Identitas pemilik antrean diambil dari sesi aktif, bukan dari filter UI.
  const ownerId = currentOwnerId()
  const pending = await listPendingOutbox(ownerId)
  const total = pending.length

  if (!config) {
    return {
      configured: false,
      online,
      hasToken: false,
      total,
      synced: 0,
      failed: 0,
      message: 'Supabase belum dikonfigurasi — data tersimpan lokal (mode offline).',
    }
  }
  if (!ownerId) {
    return {
      configured: true,
      online,
      hasToken: false,
      total: 0,
      synced: 0,
      failed: 0,
      message: 'Tidak ada sesi Ustaz aktif. Antrean tidak dikirim.',
    }
  }

  const token = await getAccessToken()
  if (!online) {
    return {
      configured: true,
      online,
      hasToken: Boolean(token),
      total,
      synced: 0,
      failed: 0,
      message: 'Tidak ada koneksi internet — sinkronisasi ditunda; antrean tetap tersimpan.',
    }
  }
  if (!token) {
    return {
      configured: true,
      online,
      hasToken: false,
      total,
      synced: 0,
      failed: 0,
      message: 'Butuh sesi login Supabase (access token) untuk sinkronisasi. Data tetap aman di lokal.',
    }
  }

  const authUserId = jwtSubject(token)
  if (!authUserId) {
    return {
      configured: true,
      online,
      hasToken: true,
      total,
      synced: 0,
      failed: 0,
      message: 'Access token Supabase tidak memiliki identitas user (sub). Silakan login ulang.',
    }
  }

  // Akun bisa berganti saat menunggu token. Jangan kirim antrean akun lain.
  if (!sessionMatchesOwner(ownerId)) {
    return {
      configured: true,
      online,
      hasToken: true,
      total,
      synced: 0,
      failed: 0,
      message: 'Sesi akun berubah selama sinkronisasi. Antrean tidak dikirim; coba lagi.',
    }
  }

  // Tidak ada yang perlu di-push: jangan panggil skema remote; biarkan pull (syncNow) berjalan.
  if (total === 0) {
    return {
      configured: true,
      online,
      hasToken: true,
      total: 0,
      synced: 0,
      failed: 0,
      message: 'Tidak ada data menunggu sinkronisasi.',
    }
  }

  let ctx: SyncContext
  try {
    ctx = await loadContext(config, token, authUserId)
  } catch (err) {
    return {
      configured: true,
      online,
      hasToken: true,
      total,
      synced: 0,
      failed: total,
      message: `Gagal membaca skema Supabase: ${
        err instanceof Error ? err.message : 'tidak diketahui'
      }`,
    }
  }

  // Hentikan seluruh antrean bila sesi berganti selama memuat konteks.
  if (!sessionMatchesOwner(ownerId)) {
    return {
      configured: true,
      online,
      hasToken: true,
      total,
      synced: 0,
      failed: 0,
      message: 'Sesi akun berubah selama sinkronisasi. Antrean tidak dikirim; coba lagi.',
    }
  }

  let synced = 0
  let failed = 0
  for (const item of pending) {
    // Pemeriksaan ulang per item: sesi harus masih pemilik antrean ini.
    if (!sessionMatchesOwner(ownerId) || item.owner_id !== ownerId) {
      break
    }
    try {
      await pushEntity(config, token, authUserId, ctx, item)
      if (item.id !== undefined) {
        await updateOutbox(item.id, {
          sync_status: 'synced',
          sync_count: 0,
          last_error: undefined,
        })
      }
      synced++
    } catch (err) {
      failed++
      // Kegagalan jaringan/server TIDAK menghapus antrean; bisa dicoba lagi.
      if (item.id !== undefined) {
        await updateOutbox(item.id, {
          sync_status: 'failed',
          sync_count: (item.sync_count ?? 0) + 1,
          last_error: err instanceof Error ? err.message : 'Gagal sinkronisasi',
        })
      }
    }
  }

  return {
    configured: true,
    online,
    hasToken: true,
    total,
    synced,
    failed,
    message: `Sinkronisasi selesai: ${synced} berhasil, ${failed} gagal dari ${total} item.`,
  }
}

// ============================================================
// CLOUD → LOCAL (pull / merge)
// ============================================================

/** Event yang dipancarkan setelah sinkronisasi (push+pull) selesai. */
export const SYNC_EVENT = 'absensi-ngaji-synced'

export interface PullResult {
  pulled: number
  skippedPending: number
  message: string
}

interface RemoteKelas {
  id: number
  client_id: string | null
  kode_kelas: string
  nama_kelas: string
  ustaz_id: number | null
  created_at?: string | null
}
interface RemoteSantri {
  id: number
  client_id: string | null
  nama: string
  kelas_id: number
  masa_masuk: string
  jenis_kelamin: string | null
  created_at?: string | null
  deleted_at?: string | null
}
interface RemoteAbsensi {
  id: number
  client_id: string | null
  kelas_id: number
  santri_id: number
  sesi_id?: number | null
  tanggal: string
  status: string
  catatan: string | null
  created_at?: string | null
}
interface RemoteHafalan {
  id: number
  client_id: string | null
  kelas_id: number
  santri_id: number
  sesi_id?: number | null
  tanggal: string
  nama_surah: string
  juz: number
  ayat_awal: number
  ayat_akhir: number
  penilaian: string
  catatan: string | null
  created_at?: string | null
}
interface RemoteSesi {
  id: number
  client_id: string | null
  kelas_id: number
  tanggal: string
  nomor_sesi: number
  keterangan: string | null
  created_at?: string | null
  updated_at?: string | null
}
interface RemoteTarget {
  id: number
  client_id: string | null
  kelas_id: number
  santri_id: number
  periode: string
  target_ayat: number
  realized_ayat: number
  created_at?: string | null
}

function pendingKeysOf(pending: OutboxItem[]): Set<string> {
  return new Set(pending.map((i) => `${i.entity_type}:${i.entity_id}`))
}

/**
 * Aturan konflik (berdasarkan struktur data yang ada):
 * 1. Item yang masih pending/failed di antrean lokal (milik akun ini) MENANG —
 *    data lokal tidak ditimpa; perubahan lokal akan dipush ke cloud.
 * 2. Identitas record: `client_id` (id stabil perangkat); fallback `cloud-*-<id server>`.
 *    Matching absensi memakai kunci natural unik (kelas+santri+tanggal);
 *    target memakai (santri+periode); kelas saya dipetakan ke kelas lokal aktif.
 * 3. Untuk record sama, nilai remote (cloud) menimpa nilai lokal ("remote wins")
 *    bila tidak ada perubahan lokal pending. Pull bersifat idempotent.
 * 4. Record lokal yang tidak ada di cloud TIDAK dihapus (anti kehilangan data).
 */
export async function pullFromCloud(): Promise<PullResult> {
  const base: PullResult = { pulled: 0, skippedPending: 0, message: '' }
  const config = getSupabaseConfig()
  if (!config) return { ...base, message: 'Supabase belum dikonfigurasi.' }
  if (!isOnline()) return { ...base, message: 'Tidak ada koneksi internet.' }

  const session = readLocalSession()
  const ownerId = session?.userId ?? null
  const localKelasId = session?.kelasId ?? null
  if (!ownerId || !localKelasId) return { ...base, message: 'Tidak ada sesi Ustaz aktif.' }

  const token = await getAccessToken()
  if (!token) return { ...base, message: 'Butuh sesi login Supabase untuk menarik data.' }
  const authUserId = jwtSubject(token)
  if (!authUserId) return { ...base, message: 'Token tidak memiliki identitas user.' }
  if (!sessionMatchesOwner(ownerId)) return { ...base, message: 'Sesi akun berubah; pull dibatalkan.' }

  let ctx: SyncContext
  try {
    ctx = await loadContext(config, token, authUserId)
  } catch (err) {
    return { ...base, message: `Gagal membaca skema Supabase: ${err instanceof Error ? err.message : 'tidak diketahui'}` }
  }
  if (!ctx.kelasId) return { ...base, message: 'Kelas cloud belum tersinkron.' }
  if (!ctx.userId) return { ...base, message: 'Profil cloud belum tersinkron.' }
  const kelasServerId = ctx.kelasId
  const userServerId = ctx.userId

  const pending = pendingKeysOf(await listPendingOutbox(ownerId))
  let pulled = 0
  let skippedPending = 0

  const putRaw = async (store: (typeof STORE)[keyof typeof STORE], value: unknown) => {
    await db.put(store, value) // TIDAK menulis outbox (hindari loop sync)
  }

  // ---- KELAS (satu kelas per Ustaz; petakan ke kelas lokal aktif) ----
  // kelas.ustaz_id mereferensi users.id (= users server id), bukan kelas.id.
  const remoteKelas = await selectRows<RemoteKelas>(
    config, token, `kelas?select=*&ustaz_id=eq.${userServerId}`
  ).catch(() => [] as RemoteKelas[])

  const kelasIdMap = new Map<number, string>() // remote kelas.id -> local kelas id
  const localKelas = await db.get<Kelas>(STORE.KELAS, localKelasId)
  for (const rk of remoteKelas) {
    kelasIdMap.set(rk.id, localKelasId)
    if (pending.has(`kelas:${localKelasId}`)) { skippedPending++; continue }
    const merged: Kelas = {
      id: localKelasId,
      kode_kelas: rk.kode_kelas || localKelas?.kode_kelas || '-',
      nama_kelas: rk.nama_kelas || localKelas?.nama_kelas || '-',
      ustaz_id: ownerId,
      created_at: localKelas?.created_at ?? rk.created_at ?? new Date().toISOString(),
    }
    await putRaw(STORE.KELAS, merged)
    pulled++
  }
  kelasIdMap.set(kelasServerId, localKelasId) // kelas server saya -> kelas lokal saya

  const mapKelas = (remoteKelasId: number | null | undefined): string =>
    (remoteKelasId != null ? kelasIdMap.get(remoteKelasId) : undefined) ?? localKelasId

  // ---- SANTRI ----
  const remoteKelasIds = new Set<number>([kelasServerId, ...remoteKelas.map((k) => k.id)])
  const santriIdMap = new Map<number, string>() // remote santri.id -> local santri id
  const existingSantri = (await db.getAll<Santri>(STORE.SANTRI)).filter((s) => s.kelas_id === localKelasId)
  const existingSantriById = new Map(existingSantri.map((s) => [s.id, s]))

  for (const rkId of remoteKelasIds) {
    const remoteSantri = await selectRows<RemoteSantri>(
      config, token, `santri?select=*&kelas_id=eq.${rkId}`
    ).catch(() => [] as RemoteSantri[])

    for (const rs of remoteSantri) {
      const localId = rs.client_id ?? `cloud-santri-${rs.id}`
      santriIdMap.set(rs.id, localId)
      if (rs.client_id) santriIdMap.set(rs.id, rs.client_id)
      if (pending.has(`santri:${localId}`)) { skippedPending++; continue }
      const prev = existingSantriById.get(localId)
      const merged: Santri = {
        id: localId,
        nama: rs.nama,
        kelas_id: mapKelas(rs.kelas_id),
        masa_masuk: rs.masa_masuk ? rs.masa_masuk.slice(0, 10) : (prev?.masa_masuk ?? new Date().toISOString().slice(0, 10)),
        jenis_kelamin: rs.jenis_kelamin === 'L' || rs.jenis_kelamin === 'P' ? rs.jenis_kelamin : '',
        created_at: prev?.created_at ?? rs.created_at ?? new Date().toISOString(),
        deleted_at: rs.deleted_at ?? undefined,
      }
      await putRaw(STORE.SANTRI, merged)
      pulled++
    }
  }

  const mapSantri = (remoteSantriId: number | null | undefined): string | null => {
    if (remoteSantriId == null) return null
    return santriIdMap.get(remoteSantriId) ?? null
  }

  // ---- SESI ----
  const sesiIdMap = new Map<number, string>() // remote sesi.id -> local sesi id
  if (ctx.sesiSchema) {
    const remoteSesi = await selectRows<RemoteSesi>(
      config, token, `sesi_ngaji?select=*&kelas_id=eq.${kelasServerId}`
    ).catch(() => [] as RemoteSesi[])
    const existingSesi = new Map((await db.getAll<SesiNgaji>(STORE.SESI)).map((s) => [s.id, s]))

    for (const rs of remoteSesi) {
      const tanggal = rs.tanggal.slice(0, 10)
      const nomor = rs.nomor_sesi ?? 1
      const kelasLocal = mapKelas(rs.kelas_id)
      // Sesi historis hasil backfill SQL tidak punya client_id. Petakan ke sesi
      // legacy lokal yang deterministik agar catatan lama tidak terduplikasi.
      const legacyMatch = rs.client_id
        ? undefined
        : [...existingSesi.values()].find(
            (s) => s.kelas_id === kelasLocal && s.tanggal === tanggal && s.nomor_sesi === nomor
          )
      const localId = rs.client_id ?? legacyMatch?.id ?? `cloud-sesi-${rs.id}`
      sesiIdMap.set(rs.id, localId)
      if (pending.has(`sesi:${localId}`)) { skippedPending++; continue }
      const prev = existingSesi.get(localId)
      const merged: SesiNgaji = {
        id: localId,
        kelas_id: kelasLocal,
        tanggal,
        nomor_sesi: nomor,
        keterangan: rs.keterangan ?? prev?.keterangan ?? '',
        created_at: prev?.created_at ?? rs.created_at ?? new Date().toISOString(),
        updated_at: rs.updated_at ?? prev?.updated_at ?? rs.created_at ?? new Date().toISOString(),
      }
      await putRaw(STORE.SESI, merged)
      existingSesi.set(localId, merged)
      pulled++
    }
  }

  const mapSesi = (remoteSesiId: number | null | undefined): string | undefined => {
    if (remoteSesiId == null) return undefined
    return sesiIdMap.get(remoteSesiId)
  }

  // ---- ABSENSI ----
  const remoteAbsensi = await selectRows<RemoteAbsensi>(
    config, token, `absensi?select=*&kelas_id=eq.${kelasServerId}`
  ).catch(() => [] as RemoteAbsensi[])
  const allLocalAbsensi = await db.getAll<Absensi>(STORE.ABSENSI)
  const existingAbsensi = new Map(allLocalAbsensi.map((a) => [a.id, a]))
  // Kunci (sesi+santri) untuk mempertahankan ID lama saat data cloud dipetakan.
  const absensiBySesiSantri = new Map(
    allLocalAbsensi
      .filter((a) => a.sesi_id)
      .map((a) => [`${a.sesi_id}|${a.santri_id}`, a] as const)
  )
  const ABSENSI_STATUS_SET = new Set(['HADIR', 'IZIN', 'SAKIT', 'ALFA'])

  for (const ra of remoteAbsensi) {
    const kelasLocal = mapKelas(ra.kelas_id)
    const santriLocal = mapSantri(ra.santri_id)
    if (!santriLocal) continue // santri belum terpetakan; biarkan untuk pull berikutnya
    const tanggal = ra.tanggal.slice(0, 10)
    const sesiLocal = mapSesi(ra.sesi_id)
    const matched = sesiLocal ? absensiBySesiSantri.get(`${sesiLocal}|${santriLocal}`) : undefined
    const localId =
      matched?.id ??
      (sesiLocal
        ? `${kelasLocal}-${sesiLocal}-${santriLocal}`
        : `${kelasLocal}-${santriLocal}-${tanggal}`)
    if (pending.has(`absensi:${localId}`)) { skippedPending++; continue }
    const prev = existingAbsensi.get(localId)
    const status = (ABSENSI_STATUS_SET.has(ra.status) ? ra.status : 'HADIR') as AbsensiStatus
    const merged: Absensi = {
      id: localId,
      kelas_id: kelasLocal,
      santri_id: santriLocal,
      tanggal,
      status,
      catatan: ra.catatan ?? undefined,
      sesi_id: sesiLocal ?? prev?.sesi_id,
      created_at: prev?.created_at ?? ra.created_at ?? new Date().toISOString(),
    }
    await putRaw(STORE.ABSENSI, merged)
    existingAbsensi.set(localId, merged)
    if (merged.sesi_id) absensiBySesiSantri.set(`${merged.sesi_id}|${santriLocal}`, merged)
    pulled++
  }

  // ---- HAFALAN ----
  const remoteHafalan = await selectRows<RemoteHafalan>(
    config, token, `hafalan?select=*&kelas_id=eq.${kelasServerId}`
  ).catch(() => [] as RemoteHafalan[])
  const PENILAIAN_SET = new Set(['LANCAR', 'PERLU_DIULANG', 'BARU'])
  const existingHafalan = new Map((await db.getAll<Hafalan>(STORE.HAFALAN)).map((h) => [h.id, h]))

  for (const rh of remoteHafalan) {
    const kelasLocal = mapKelas(rh.kelas_id)
    const santriLocal = mapSantri(rh.santri_id)
    if (!santriLocal) continue
    const localId = rh.client_id ?? `cloud-hafalan-${rh.id}`
    if (pending.has(`hafalan:${localId}`)) { skippedPending++; continue }
    const prev = existingHafalan.get(localId)
    const merged: Hafalan = {
      id: localId,
      kelas_id: kelasLocal,
      santri_id: santriLocal,
      tanggal: rh.tanggal.slice(0, 10),
      nama_surah: rh.nama_surah,
      juz: rh.juz,
      ayat_awal: rh.ayat_awal,
      ayat_akhir: rh.ayat_akhir,
      penilaian: (PENILAIAN_SET.has(rh.penilaian) ? rh.penilaian : 'BARU') as Penilaian,
      catatan: rh.catatan ?? undefined,
      sesi_id: mapSesi(rh.sesi_id) ?? prev?.sesi_id,
      created_at: prev?.created_at ?? rh.created_at ?? new Date().toISOString(),
    }
    await putRaw(STORE.HAFALAN, merged)
    pulled++
  }

  // ---- TARGET ----
  const remoteTarget = await selectRows<RemoteTarget>(
    config, token, `target?select=*&kelas_id=eq.${kelasServerId}`
  ).catch(() => [] as RemoteTarget[])
  const PERIODE_SET = new Set(['harian', 'mingguan', 'bulanan'])
  const existingTarget = new Map((await db.getAll<Target>(STORE.TARGET)).map((t) => [t.id, t]))

  for (const rt of remoteTarget) {
    const kelasLocal = mapKelas(rt.kelas_id)
    const santriLocal = mapSantri(rt.santri_id)
    if (!santriLocal) continue
    if (!PERIODE_SET.has(rt.periode)) continue
    const localId = `${santriLocal}-${rt.periode}`
    if (pending.has(`target:${localId}`)) { skippedPending++; continue }
    const prev = existingTarget.get(localId)
    const merged: Target = {
      id: localId,
      kelas_id: kelasLocal,
      santri_id: santriLocal,
      periode: rt.periode as Target['periode'],
      target_ayat: Math.max(0, rt.target_ayat ?? 0),
      realized_ayat: Math.max(0, rt.realized_ayat ?? 0),
      created_at: prev?.created_at ?? rt.created_at ?? new Date().toISOString(),
    }
    await putRaw(STORE.TARGET, merged)
    pulled++
  }

  // Hentikan bila sesi berganti di tengah pull.
  if (!sessionMatchesOwner(ownerId)) return { pulled, skippedPending, message: 'Sesi akun berubah; hasil pull dibatalkan sebagian.' }

  return { pulled, skippedPending, message: `Menarik ${pulled} data dari cloud (${skippedPending} dilewati karena perubahan lokal belum terkirim).` }
}

/** Sinkron penuh dua arah: push antrean milik akun ini, lalu pull cloud → lokal. */
export async function syncNow(): Promise<SyncResult & { pulled: number }> {
  const push = await syncOutbox()

  let pull: PullResult = { pulled: 0, skippedPending: 0, message: '' }
  // Pull independen dari jumlah antrean; pullFromCloud memverifikasi token sendiri.
  if (push.configured && push.online) {
    pull = await pullFromCloud().catch((err): PullResult => ({
      pulled: 0,
      skippedPending: 0,
      message: `Pull gagal: ${err instanceof Error ? err.message : 'tidak diketahui'}`,
    }))
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT))
  }

  const message = [push.message, pull.pulled > 0 || pull.skippedPending > 0 ? pull.message : '']
    .filter(Boolean)
    .join(' ')

  return { ...push, pulled: pull.pulled, message: message || push.message }
}
