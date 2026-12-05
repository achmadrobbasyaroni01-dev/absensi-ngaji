import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

function readEnv(file: string): Record<string, string> {
  const out: Record<string, string> = {}
  const text = readFileSync(join(process.cwd(), file), 'utf8')
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(NEXT_PUBLIC_[A-Z0-9_]+)\s*=\s*(.*)$/)
    if (!match) continue
    out[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, '')
  }
  return out
}

const staging = readEnv('.env.staging.local')
const API_URL = (staging.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '')
const API_KEY = staging.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || staging.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''

async function readStore(page: Page, store: string): Promise<Record<string, unknown>[]> {
  return page.evaluate(
    (name) =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const req = indexedDB.open('absensi_ngaji_db')
        req.onsuccess = () => {
          const db = req.result
          const data = db.transaction(name, 'readonly').objectStore(name).getAll()
          data.onsuccess = () => {
            resolve(data.result as Record<string, unknown>[])
            db.close()
          }
          data.onerror = () => reject(data.error)
        }
        req.onerror = () => reject(req.error)
      }),
    store
  )
}

async function registerUI(page: Page, username: string, kode: string) {
  await page.goto('/register')
  await page.locator('#username').fill(username)
  await page.locator('#password').fill('rahasia123')
  await page.locator('#name').fill(`Ustaz ${username}`)
  await page.locator('#kodeKelas').fill(kode)
  await page.locator('#namaKelas').fill(`Kelas ${username}`)
  await page.getByRole('button', { name: 'Daftar', exact: true }).click()
  await page.waitForURL('**/ustaz', { timeout: 25_000 })
}

async function addData(page: Page) {
  await page.goto('/ustaz/santri')
  await page.locator('#nama').fill('Santri Recovery')
  await page.locator('#masa_masuk').fill('2026-01-01')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText('Santri Recovery', { exact: true }).first()).toBeVisible()

  await page.goto('/ustaz/absensi')
  await page.getByRole('button', { name: 'Tandai semua Hadir' }).click()
  await page.getByRole('button', { name: 'Simpan Absensi' }).click()
  await expect(page.getByText(/tersimpan/)).toBeVisible()

  await page.goto('/ustaz/hafalan')
  await page.locator('#surah').fill('Al-Fatihah')
  await page.locator('#juz').fill('1')
  await page.locator('#awal').fill('1')
  await page.locator('#akhir').fill('7')
  await page.getByRole('button', { name: 'Simpan Setoran' }).click()
  await expect(page.getByText(/tersimpan/)).toBeVisible()

  await page.goto('/ustaz/target')
  await page.locator('#target').fill('10')
  await page.getByRole('button', { name: 'Simpan Target' }).click()
  await expect(page.getByText(/disimpan/)).toBeVisible()
}

test('pemulihan password lokal: data akun identitas tetap, hash berubah, login lama ditolak', async ({
  browser,
}) => {
  test.skip(!API_URL || !API_KEY, 'Konfigurasi Staging tidak tersedia')

  const stamp = Date.now().toString(36)
  const user = `recoverp${stamp}`
  const code = `KLS-RP${stamp.toUpperCase()}`
  const passwordLama = 'rahasia123'
  const passwordBaru = 'rahasia456'

  const context = await browser.newContext()
  const page = await context.newPage()
  await context.route(/supabase\.(co|in|net)/, (route) => route.abort())
  await context.route(/\/auth\/v1\//, (route) => route.abort())
  await context.route(/\/rest\/v1\//, (route) => route.abort())

  await registerUI(page, user, code)
  await addData(page)

  const userBefore = (await readStore(page, 'users')).find(
    (u) => (u as { username?: string }).username === user.toLowerCase()
  ) as Record<string, unknown> | undefined
  expect(userBefore).toBeTruthy()

  const sessionBefore = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('absensi_ngaji_session_v1') || '{}')
  )
  const outboxBefore = await readStore(page, 'outbox')
  const santriBefore = (await readStore(page, 'santri')).length
  const absensiBefore = (await readStore(page, 'absensi')).length
  const hafalanBefore = (await readStore(page, 'hafalan')).length
  const targetBefore = (await readStore(page, 'target')).length

  await page.getByRole('button', { name: 'Keluar' }).first().click()
  await page.waitForURL('**/login')

  // Fase pemulihan: /login -> /login/recover -> konfirmasi -> perbarui -> sukses.
  await page.goto('/login/recover')
  await page.locator('#username').fill(user)
  await page.getByRole('button', { name: 'Lanjutkan Pemulihan' }).click()
  const recoverButton = page.getByRole('button', { name: 'Perbarui Password' })
  await expect(recoverButton).toBeVisible({ timeout: 20_000 })
  await page.locator('#konfirmasi').fill(user)
  await page.locator('#new-password').fill(passwordBaru)
  await page.locator('#confirm-password').fill(passwordBaru)
  await recoverButton.click()
  await expect(
    page
      .getByText('Password lokal berhasil diperbarui. Silakan login kembali dengan password baru.')
      .first()
  ).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Ke Halaman Login' }).click()
  await page.waitForURL('**/login')

  // Verifikasi state lokal setelah pemulihan.
  const usersAfter = await readStore(page, 'users')
  const userAfter = usersAfter.find(
    (u) => (u as { username?: string }).username === user.toLowerCase()
  ) as Record<string, unknown> | undefined
  expect(userAfter).toBeTruthy()
  expect(userAfter?.id).toBe(userBefore?.id)
  expect(userAfter?.kelas_id).toBe(userBefore?.kelas_id)
  expect(userAfter?.name).toBe(userBefore?.name)
  expect(userAfter?.created_at).toBe(userBefore?.created_at)
  expect(userAfter?.password_hash).not.toBe(userBefore?.password_hash)

  const outboxAfter = await readStore(page, 'outbox')
  expect(outboxAfter.length).toBe(outboxBefore.length)

  expect((await readStore(page, 'santri')).length).toBe(santriBefore)
  expect((await readStore(page, 'absensi')).length).toBe(absensiBefore)
  expect((await readStore(page, 'hafalan')).length).toBe(hafalanBefore)
  expect((await readStore(page, 'target')).length).toBe(targetBefore)

  // Login lama harus ditolak, login baru harus sukses lokal.
  await page.goto('/login')
  await page.locator('#username').fill(user)
  await page.locator('#password').fill(passwordLama)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await expect(page.getByText('Username atau password salah')).toBeVisible({ timeout: 20_000 })

  await page.locator('#password').fill(passwordBaru)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await page.waitForURL('**/ustaz', { timeout: 25_000 })

  const sessionAfter = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('absensi_ngaji_session_v1') || '{}')
  )
  expect(sessionAfter.userId).toBe(sessionBefore.userId)
  expect(sessionAfter.kelasId).toBe(sessionBefore.kelasId)

  await context.close()
})
