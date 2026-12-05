import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Pengujian nyata terhadap Supabase STAGING. URL/key dibaca dari file lokal
// environment dan TIDAK dicetak. Akun uji memakai username unik, bukan ustad_emil.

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
const production = readEnv('.env.local')
const API_URL = (staging.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '')
const API_KEY =
  staging.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || staging.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''

function authHeaders(token: string) {
  return { apikey: API_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
}

function jwtSub(token: string): string {
  const part = token.split('.')[1]
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')).sub as string
}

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

test('akun lokal lama dipulihkan ke Staging tanpa kehilangan data atau mencampur akun', async ({
  browser,
}) => {
  test.skip(!API_URL || !API_KEY, 'Konfigurasi Staging tidak tersedia')

  const stamp = Date.now().toString(36)
  const userA = `recovera${stamp}`
  const userB = `recoverb${stamp}`
  const codeA = `KLS-RA${stamp.toUpperCase()}`
  const codeB = `KLS-RB${stamp.toUpperCase()}`

  const contextA = await browser.newContext()
  const pageA = await contextA.newPage()

  // Fase 1: daftar lokal tanpa cloud (mensimulasikan akun lama yang belum punya Auth).
  await contextA.route(/supabase\.(co|in|net)/, (route) => route.abort())
  await contextA.route(/\/auth\/v1\//, (route) => route.abort())
  await contextA.route(/\/rest\/v1\//, (route) => route.abort())
  await registerUI(pageA, userA, codeA)
  await addData(pageA)

  const sessionBefore = await pageA.evaluate(() =>
    JSON.parse(localStorage.getItem('absensi_ngaji_session_v1') || '{}')
  )
  const outboxBefore = await readStore(pageA, 'outbox')
  const usersBefore = (await readStore(pageA, 'users')).length
  const santriBefore = (await readStore(pageA, 'santri')).length
  const absensiBefore = (await readStore(pageA, 'absensi')).length
  const hafalanBefore = (await readStore(pageA, 'hafalan')).length
  const targetBefore = (await readStore(pageA, 'target')).length
  expect(
    outboxBefore.some((i) => i.entity_type === 'users' && i.sync_status === 'pending')
  ).toBe(true)

  // Fase 2: logout, buka jaringan ke Staging, login dengan password lokal yang sama.
  await pageA.getByRole('button', { name: 'Keluar' }).first().click()
  await pageA.waitForURL('**/login')
  await contextA.unrouteAll()

  let sawStagingHost = false
  let sawProductionHost = false
  contextA.on('request', (request) => {
    if (!/(\/auth\/v1\/|\/rest\/v1\/)/.test(request.url())) return
    const prodUrl = (production.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '')
    if (request.url().startsWith(API_URL)) sawStagingHost = true
    if (prodUrl && request.url().startsWith(prodUrl)) sawProductionHost = true
  })

  await pageA.locator('#username').fill(userA)
  await pageA.locator('#password').fill('rahasia123')
  await pageA.getByRole('button', { name: 'Masuk', exact: true }).click()
  await pageA.waitForURL('**/ustaz', { timeout: 25_000 })
  await expect(pageA.getByText('Akun cloud aktif dan profil tersinkron.')).toBeVisible({
    timeout: 25_000,
  })
  expect(sawStagingHost).toBe(true)
  expect(sawProductionHost).toBe(false)

  const sessionAfter = await pageA.evaluate(() =>
    JSON.parse(localStorage.getItem('absensi_ngaji_session_v1') || '{}')
  )
  expect(sessionAfter.userId).toBe(sessionBefore.userId)
  expect(sessionAfter.kelasId).toBe(sessionBefore.kelasId)

  const tokenA = await pageA.evaluate(() =>
    localStorage.getItem('absensi_ngaji_cloud_token') || ''
  )
  expect(tokenA.length).toBeGreaterThan(0)
  const subA = jwtSub(tokenA)

  const profileRes = await contextA.request.get(
    `${API_URL}/rest/v1/users?select=id,auth_user_id,username&auth_user_id=eq.${encodeURIComponent(
      subA
    )}`,
    { headers: authHeaders(tokenA) }
  )
  expect(profileRes.ok()).toBe(true)
  const profiles = (await profileRes.json()) as { id: number; auth_user_id: string; username: string }[]
  expect(profiles).toHaveLength(1)
  expect(profiles[0].username.toLowerCase()).toBe(userA.toLowerCase())
  expect(profiles[0].auth_user_id).toBe(subA)

  const rpcRes = await contextA.request.get(`${API_URL}/rest/v1/rpc/current_ustaz_id`, {
    headers: authHeaders(tokenA),
  })
  expect(rpcRes.ok()).toBe(true)
  expect(await rpcRes.json()).toBe(profiles[0].id)

  const outboxAfterLogin = await readStore(pageA, 'outbox')
  expect(
    outboxAfterLogin.some((i) => i.entity_type === 'users' && i.sync_status === 'synced')
  ).toBe(true)

  await pageA.getByRole('button', { name: 'Sinkron' }).first().click()
  await expect(pageA.getByText(/Sinkronisasi selesai/)).toBeVisible({ timeout: 30_000 })

  const outboxAfterSync = await readStore(pageA, 'outbox')
  expect(outboxAfterSync).toHaveLength(outboxBefore.length)
  expect(
    outboxAfterSync.some(
      (i) => i.owner_id === sessionBefore.userId && i.sync_status === 'pending'
    )
  ).toBe(false)
  expect(
    outboxAfterSync.some((i) => i.owner_id === sessionBefore.userId && i.sync_status === 'failed')
  ).toBe(false)
  expect((await readStore(pageA, 'users')).length).toBe(usersBefore)
  expect((await readStore(pageA, 'santri')).length).toBe(santriBefore)
  expect((await readStore(pageA, 'absensi')).length).toBe(absensiBefore)
  expect((await readStore(pageA, 'hafalan')).length).toBe(hafalanBefore)
  expect((await readStore(pageA, 'target')).length).toBe(targetBefore)

  // Akun B: context terpisah, cloud langsung, untuk uji isolasi RLS nyata.
  const contextB = await browser.newContext()
  const pageB = await contextB.newPage()
  await registerUI(pageB, userB, codeB)
  await expect(pageB.getByText('Akun cloud aktif dan profil tersinkron.')).toBeVisible({
    timeout: 25_000,
  })
  await addData(pageB)
  await pageB.getByRole('button', { name: 'Sinkron' }).first().click()
  await expect(pageB.getByText(/Sinkronisasi selesai/)).toBeVisible({ timeout: 30_000 })

  const tokenB = await pageB.evaluate(() =>
    localStorage.getItem('absensi_ngaji_cloud_token') || ''
  )
  expect(tokenB.length).toBeGreaterThan(0)

  const aSeesB = await contextA.request.get(
    `${API_URL}/rest/v1/kelas?select=id&kode_kelas=eq.${encodeURIComponent(codeB)}`,
    { headers: authHeaders(tokenA) }
  )
  expect(aSeesB.ok()).toBe(true)
  expect(await aSeesB.json()).toHaveLength(0)

  const bSeesB = await contextB.request.get(
    `${API_URL}/rest/v1/kelas?select=id&kode_kelas=eq.${encodeURIComponent(codeB)}`,
    { headers: authHeaders(tokenB) }
  )
  expect(bSeesB.ok()).toBe(true)
  expect(await bSeesB.json()).toHaveLength(1)

  const anonRes = await contextA.request.get(`${API_URL}/rest/v1/kelas?select=id`, {
    headers: { apikey: API_KEY },
  })
  expect([401, 403]).toContain(anonRes.status())

  await contextA.close()
  await contextB.close()
})
