/*
 * Auth - Absensi Ngaji Web PWA
 * Login utama: lokal (offline-first) memakai IndexedDB.
 * Username dipetakan ke identitas internal. Password di-hash sebelum disimpan.
 * Jika Supabase dikonfigurasi, sesi Supabase Auth dicoba secara opsional untuk
 * mendapatkan access token sinkronisasi. Kegagalan cloud tidak memblokir login lokal.
 */

import { createClient } from '@/utils/supabase/client'
import {
  getKelasById,
  getUserByUsername,
  markOutboxSynced,
  nowISO,
  saveKelas,
  saveUser,
  uuid,
} from './db'
import {
  clearCloudStatus,
  cloudEmailForUsername,
  ensureUserProfile,
  getSupabaseConfig,
  setCloudStatus,
  setCloudToken,
  type CloudAuthStatus,
  type CloudAuthState,
} from './sync'
import type { Session, Ustaz } from './types'

const SESSION_KEY = 'absensi_ngaji_session_v1'

export interface RegisterInput {
  username: string
  password: string
  name: string
  kodeKelas: string
  namaKelas: string
}

function fallbackHash(value: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x1000193
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i)
    h1 ^= c
    h1 = Math.imul(h1, 0x01000193)
    h2 = Math.imul(h2 ^ c, 0x85ebca6b)
  }
  const toHex = (n: number) => (n >>> 0).toString(16).padStart(8, '0')
  return `${toHex(h1)}${toHex(h2)}${(value.length * 2654435761).toString(16)}`
}

export async function hashPassword(username: string, password: string): Promise<string> {
  const raw = `${username.toLowerCase()}:${password}`
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const data = new TextEncoder().encode(raw)
      const digest = await crypto.subtle.digest('SHA-256', data)
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    }
  } catch {
    // crypto.subtle tidak tersedia (mis. HTTP non-localhost) -> pakai fallback
  }
  return fallbackHash(raw)
}

function storeTokenFor(username: string, token: string): boolean {
  const session = getSession()
  if (!session || session.username !== username.trim().toLowerCase()) return false
  setCloudToken(token, username)
  return true
}

function clearTokenFor(username: string): void {
  const session = getSession()
  if (!session || session.username === username.trim().toLowerCase()) {
    setCloudToken(null)
  }
}

export interface CloudSignInResult extends CloudAuthStatus {
  token: string | null
  authUserId: string | null
}

function cloudResult(
  state: CloudAuthState,
  message: string,
  token: string | null = null,
  authUserId: string | null = null
): CloudSignInResult {
  return { state, message, token, authUserId }
}

async function cloudSignIn(username: string, password: string): Promise<CloudSignInResult> {
  if (!getSupabaseConfig()) {
    clearTokenFor(username)
    return cloudResult('unconfigured', 'Supabase belum dikonfigurasi — data tersimpan lokal.')
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return cloudResult('offline', 'Tidak ada koneksi internet — data tersimpan lokal.')
  }

  try {
    const supabase = createClient()
    const email = cloudEmailForUsername(username)

    const signIn = await supabase.auth.signInWithPassword({ email, password })
    let token = signIn.data.session?.access_token ?? null

    if (!token) {
      const emailRedirectTo =
        typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : undefined
      const signUp = await supabase.auth.signUp({ email, password, options: { emailRedirectTo } })
      if (signUp.error) {
        clearTokenFor(username)
        return cloudResult('failed', 'Registrasi cloud gagal; data tetap tersimpan lokal.')
      }
      token = signUp.data.session?.access_token ?? null
      if (!token) {
        const retry = await supabase.auth.signInWithPassword({ email, password })
        token = retry.data.session?.access_token ?? null
        if (!token) {
          clearTokenFor(username)
          return cloudResult(
            'confirm-email',
            'Akun Supabase Auth dibuat tetapi email belum diverifikasi; profil cloud belum terbentuk.'
          )
        }
      }
    }

    if (!storeTokenFor(username, token)) {
      clearTokenFor(username)
      return cloudResult('failed', 'Sesi akun berubah saat autentikasi cloud; antrean tidak dikirim.')
    }
    return cloudResult('connected', 'Sesi Supabase aktif.', token)
  } catch {
    clearTokenFor(username)
    return cloudResult('failed', 'Autentikasi cloud gagal; data tetap tersimpan lokal.')
  }
}

/**
 * Sesi Auth saja belum cukup: profil public.users harus terbentuk sebelum
 * registrasi cloud dinyatakan berhasil. Upsert memakai JWT sub dan idempoten.
 */
async function completeCloudAuth(
  result: CloudSignInResult,
  profile: { userId: string; username: string; name: string }
): Promise<CloudSignInResult> {
  if (result.state !== 'connected' || !result.token) {
    setCloudStatus({ state: result.state, message: result.message })
    return result
  }

  const ensured = await ensureUserProfile(result.token, profile)
  if (!ensured.ok) {
    const failed = cloudResult(
      'profile-failed',
      'Login Supabase berhasil tetapi profil cloud gagal dibuat; sinkronisasi belum aktif.'
    )
    setCloudStatus(failed)
    return failed
  }

  // Profil sudah dibuat langsung; antrean users tidak perlu dikirim ulang.
  await markOutboxSynced('users', profile.userId).catch(() => undefined)
  const connected = cloudResult(
    'connected',
    'Akun cloud aktif dan profil tersinkron.',
    result.token,
    ensured.authUserId
  )
  setCloudStatus(connected)
  return connected
}

async function runCloudAuth(
  username: string,
  password: string,
  profile: { userId: string; username: string; name: string }
): Promise<CloudSignInResult> {
  return completeCloudAuth(await cloudSignIn(username, password), profile)
}

async function cloudUpdatePassword(
  username: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const signedIn = await cloudSignIn(username, currentPassword)
  if (signedIn.state !== 'connected') return
  try {
    const supabase = createClient()
    await supabase.auth.updateUser({ password: newPassword })
  } catch {
    // Password lokal sudah diperbarui; cloud dapat diselaraskan saat login berikutnya.
  }
}

function cloudSignOut(): void {
  setCloudToken(null)
  if (!getSupabaseConfig()) return
  void (async () => {
    try {
      const supabase = createClient()
      await supabase.auth.signOut()
    } catch {
      // Offline: sesi lokal dan token sudah dibersihkan.
    }
  })()
}

export function getSession(): Session | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    return JSON.parse(raw) as Session
  } catch {
    return null
  }
}

function setSession(session: Session): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

export function clearSession(): void {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem(SESSION_KEY)
}

async function buildUstaz(userId: string): Promise<Ustaz | null> {
  const users = await import('./db').then((m) => m.listUsers())
  const user = users.find((u) => u.id === userId)
  if (!user) return null
  const kelas = await getKelasById(user.kelas_id)
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    kelasId: user.kelas_id,
    kelasKode: kelas?.kode_kelas ?? '-',
    kelasNama: kelas?.nama_kelas ?? '-',
  }
}

export async function getCurrentUstaz(): Promise<Ustaz | null> {
  const session = getSession()
  if (!session) return null
  return buildUstaz(session.userId)
}

export async function isAuthenticated(): Promise<boolean> {
  return (await getCurrentUstaz()) !== null
}

export async function register(input: RegisterInput): Promise<Ustaz> {
  const username = input.username.trim().toLowerCase()
  if (!username || !input.password || !input.name.trim()) {
    throw new Error('Username, password, dan nama wajib diisi')
  }
  if (username.includes(' ')) {
    throw new Error('Username tidak boleh mengandung spasi')
  }
  const existing = await getUserByUsername(username)
  if (existing) {
    throw new Error('Username sudah terdaftar')
  }

  const userId = uuid()
  const kelasId = uuid()
  const passwordHash = await hashPassword(username, input.password)
  const createdAt = nowISO()

  await saveUser({
    id: userId,
    username,
    password_hash: passwordHash,
    name: input.name.trim(),
    kelas_id: kelasId,
    created_at: createdAt,
  })

  await saveKelas({
    id: kelasId,
    kode_kelas: input.kodeKelas.trim() || `KLS-${userId.slice(0, 4).toUpperCase()}`,
    nama_kelas: input.namaKelas.trim() || `Kelas ${input.name.trim()}`,
    ustaz_id: userId,
    created_at: createdAt,
  })

  setSession({ userId, username, name: input.name.trim(), kelasId, at: Date.now() })
  await runCloudAuth(username, input.password, { userId, username, name: input.name.trim() })
  const ustaz = await buildUstaz(userId)
  if (!ustaz) throw new Error('Gagal membuat akun')
  return ustaz
}

export async function login(username: string, password: string): Promise<Ustaz> {
  const normalized = username.trim().toLowerCase()
  const user = await getUserByUsername(normalized)
  if (!user) throw new Error('Username atau password salah')
  const hash = await hashPassword(normalized, password)
  if (hash !== user.password_hash) throw new Error('Username atau password salah')
  setSession({ userId: user.id, username: user.username, name: user.name, kelasId: user.kelas_id, at: Date.now() })
  await runCloudAuth(normalized, password, {
    userId: user.id,
    username: user.username,
    name: user.name,
  })
  const ustaz = await buildUstaz(user.id)
  if (!ustaz) throw new Error('Gagal memuat akun')
  return ustaz
}

export function logout(): void {
  clearSession()
  clearCloudStatus()
  cloudSignOut()
}

export async function updateProfile(input: {
  userId: string
  name: string
  kodeKelas: string
  namaKelas: string
}): Promise<Ustaz> {
  const users = await import('./db').then((m) => m.listUsers())
  const user = users.find((u) => u.id === input.userId)
  if (!user) throw new Error('Akun tidak ditemukan')
  if (!input.name.trim()) throw new Error('Nama wajib diisi')

  const updated = { ...user, name: input.name.trim() }
  await saveUser(updated)

  const kelas = await getKelasById(user.kelas_id)
  if (kelas) {
    await saveKelas({
      ...kelas,
      kode_kelas: input.kodeKelas.trim() || kelas.kode_kelas,
      nama_kelas: input.namaKelas.trim() || kelas.nama_kelas,
    })
  }

  const session = getSession()
  if (session && session.userId === user.id) {
    setSession({ ...session, name: updated.name })
  }

  const ustaz = await buildUstaz(user.id)
  if (!ustaz) throw new Error('Gagal memuat akun')
  return ustaz
}

export async function changePassword(input: {
  userId: string
  currentPassword: string
  newPassword: string
}): Promise<void> {
  if (input.newPassword.length < 6) throw new Error('Password baru minimal 6 karakter')
  const users = await import('./db').then((m) => m.listUsers())
  const user = users.find((u) => u.id === input.userId)
  if (!user) throw new Error('Akun tidak ditemukan')

  const currentHash = await hashPassword(user.username, input.currentPassword)
  if (currentHash !== user.password_hash) throw new Error('Password saat ini salah')

  const newHash = await hashPassword(user.username, input.newPassword)
  await saveUser({ ...user, password_hash: newHash })
  void cloudUpdatePassword(user.username, input.currentPassword, input.newPassword)
}
