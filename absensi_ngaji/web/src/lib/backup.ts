/*
 * Local backup and password recovery helpers - Absensi Ngaji Web PWA
 * Snapshot lokal sebelum pemulihan; hanya hash password yang dibuat ulang.
 */

import { db, getUserByUsername, nowISO, STORE } from "./db"
import { hashPassword } from "./auth"
import type { UserRecord } from "./types"

const BACKUP_KEY_PREFIX = "absensi_ngaji_backup_v1_"

export interface LocalBackup {
  username: string
  created_at: string
  data: Record<string, unknown[]>
}

export function localBackupKey(username: string): string {
  return `${BACKUP_KEY_PREFIX}${username.trim().toLowerCase()}`
}

async function snapshotBackupData(): Promise<Record<string, unknown[]>> {
  const stores = [STORE.USERS, STORE.KELAS, STORE.SANTRI, STORE.SESI, STORE.ABSENSI, STORE.HAFALAN, STORE.TARGET, STORE.OUTBOX]
  const data: Record<string, unknown[]> = {}
  for (const store of stores) {
    try {
      data[store] = await db.getAll(store)
    } catch {
      data[store] = []
    }
  }
  return data
}

export function readLocalBackup(username: string): LocalBackup | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(localBackupKey(username))
    if (!raw) return null
    const parsed = JSON.parse(raw) as LocalBackup
    if (!parsed || typeof parsed !== "object" || !parsed.data) return null
    return parsed
  } catch {
    return null
  }
}

export async function createLocalBackup(username: string): Promise<LocalBackup> {
  const normalized = username.trim().toLowerCase()
  const snapshot: LocalBackup = {
    username: normalized,
    created_at: nowISO(),
    data: await snapshotBackupData(),
  }
  if (typeof window !== "undefined") {
    const key = localBackupKey(normalized)
    const existingRaw = window.localStorage.getItem(key)
    if (existingRaw) {
      const existing = JSON.parse(existingRaw) as LocalBackup
      if (existing && typeof existing === "object" && existing.data) return existing
    }
    window.localStorage.setItem(key, JSON.stringify(snapshot))
  }
  const stored = readLocalBackup(normalized)
  if (!stored) throw new Error("Backup lokal tidak dapat dibaca setelah disimpan")
  return stored
}

export async function updateUserPasswordHash(username: string, passwordHash: string): Promise<void> {
  const user = await getUserByUsername(username)
  if (!user) throw new Error("Akun tidak ditemukan")
  const updated: UserRecord = { ...user, password_hash: passwordHash }
  await db.put(STORE.USERS, updated)
}

export async function findAccountByUsername(username: string): Promise<UserRecord | null> {
  const normalized = username.trim().toLowerCase()
  const user = await getUserByUsername(normalized)
  return user ?? null
}

export async function recoverPassword(input: {
  username: string
  newPassword: string
  confirmPassword: string
}): Promise<{ userId: string; username: string; name: string; kelasId: string }> {
  const username = input.username.trim().toLowerCase()
  if (input.newPassword.length < 6) throw new Error("Password baru minimal 6 karakter")
  if (input.newPassword !== input.confirmPassword) throw new Error("Konfirmasi password tidak cocok")

  const user = await getUserByUsername(username)
  if (!user) throw new Error("Username tidak ditemukan")

  await createLocalBackup(username)
  const verified = readLocalBackup(username)
  if (!verified || verified.username !== username) {
    throw new Error("Backup lokal sebelum pemulihan tidak dapat dibaca; pemulihan dibatalkan")
  }

  const newHash = await hashPassword(username, input.newPassword)
  await updateUserPasswordHash(username, newHash)

  return { userId: user.id, username: user.username, name: user.name, kelasId: user.kelas_id }
}
