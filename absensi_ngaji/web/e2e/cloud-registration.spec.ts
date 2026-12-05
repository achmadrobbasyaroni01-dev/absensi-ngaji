import { test, expect, type Page } from '@playwright/test'

// CATATAN: test di file ini adalah pengujian LOKAL / SIMULASI dengan route mock.
// Tidak ada akun Supabase nyata yang dibuat; bukan bukti RLS/sinkronisasi cloud.

async function blockCloud(page: Page) {
  await page.route(/supabase\.(co|in|net)/, (route) => route.abort())
  await page.route(/\/auth\/v1\//, (route) => route.abort())
  await page.route(/\/rest\/v1\//, (route) => route.abort())
}

async function readStore(page: Page, store: string): Promise<unknown[]> {
  return page.evaluate(
    (name) =>
      new Promise<unknown[]>((resolve, reject) => {
        const req = indexedDB.open('absensi_ngaji_db')
        req.onsuccess = () => {
          const db = req.result
          if (!db.objectStoreNames.contains(name)) {
            db.close()
            resolve([])
            return
          }
          const data = db.transaction(name, 'readonly').objectStore(name).getAll()
          data.onsuccess = () => {
            resolve(data.result as unknown[])
            db.close()
          }
          data.onerror = () => {
            reject(data.error)
            db.close()
          }
        }
        req.onerror = () => reject(req.error)
      }),
    store
  )
}

async function register(page: Page, username: string, kode: string) {
  await page.goto('/register')
  await page.locator('#username').fill(username)
  await page.locator('#password').fill('rahasia123')
  await page.locator('#name').fill(`Ustaz ${username}`)
  await page.locator('#kodeKelas').fill(kode)
  await page.locator('#namaKelas').fill(`Kelas ${username}`)
  await page.getByRole('button', { name: 'Daftar', exact: true }).click()
  await page.waitForURL('**/ustaz', { timeout: 20_000 })
}

test('registrasi lokal tetap berhasil dan status cloud dilaporkan jujur saat gagal', async ({ page }) => {
  await blockCloud(page)
  await register(page, `offline${Date.now().toString(36)}`, `KLS-OFF${Date.now().toString(36)}`)

  await expect(page.getByText('Memuat dashboard...')).toHaveCount(0)
  await expect(page.getByText(/Registrasi cloud gagal|Autentikasi cloud gagal/)).toBeVisible()

  const status = await page.evaluate(() =>
    window.localStorage.getItem('absensi_ngaji_cloud_status_v1')
  )
  expect(status).toContain('failed')
  expect(status).not.toContain('connected')

  const users = (await readStore(page, 'users')) as { username: string; password_hash: string }[]
  const outbox = (await readStore(page, 'outbox')) as {
    entity_type: string
    sync_status: string
  }[]
  expect(users.some((u) => u.username.startsWith('offline'))).toBe(true)
  expect(users.every((u) => typeof u.password_hash === 'string')).toBe(true)
  expect(outbox.some((i) => i.entity_type === 'users' && i.sync_status === 'pending')).toBe(true)
})

test('profil cloud dibuat dari JWT sub dan tidak mengirim password_hash (simulasi)', async ({
  page,
}) => {
  const authUid = '11111111-1111-4111-8111-111111111111'
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const jwt = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
    sub: authUid,
    role: 'authenticated',
    aud: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.signature`

  const postedBodies: string[] = []
  await page.route(/supabase\.(co|in|net)/, (route) => route.abort())
  await page.route(/\/auth\/v1\/token/, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access_token: jwt,
        token_type: 'bearer',
        expires_in: 3600,
        refresh_token: 'mock-refresh-token',
        user: {
          id: authUid,
          aud: 'authenticated',
          role: 'authenticated',
          email: 'mock@ustaz.absensi-ngaji.app',
          app_metadata: {},
          user_metadata: {},
          created_at: new Date().toISOString(),
        },
      }),
    })
  )
  await page.route(/\/rest\/v1\/users/, (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    }
    if (route.request().method() === 'POST') {
      postedBodies.push(route.request().postData() ?? '')
      return route.fulfill({ status: 201, contentType: 'application/json', body: '[{"id":1}]' })
    }
    return route.abort()
  })

  const username = `mock${Date.now().toString(36)}`
  await register(page, username, `KLS-MOCK${Date.now().toString(36)}`)

  await expect(page.getByText('Akun cloud aktif dan profil tersinkron.')).toBeVisible()
  const status = await page.evaluate(() =>
    JSON.parse(window.localStorage.getItem('absensi_ngaji_cloud_status_v1') ?? '{}')
  )
  expect(status.state).toBe('connected')
  expect(postedBodies.length).toBe(1)
  expect(postedBodies[0]).toContain(`"auth_user_id":"${authUid}"`)
  expect(postedBodies[0]).toContain(`"username":"${username}"`)
  expect(postedBodies[0]).not.toContain('password_hash')

  const session = await page.evaluate(() =>
    JSON.parse(window.localStorage.getItem('absensi_ngaji_session_v1') ?? '{}')
  )
  expect(postedBodies[0]).not.toContain(`"client_id":"${session.userId}"`)

  const outbox = (await readStore(page, 'outbox')) as {
    entity_type: string
    sync_status: string
  }[]
  expect(outbox.some((i) => i.entity_type === 'users' && i.sync_status === 'synced')).toBe(true)
  expect(outbox.some((i) => i.entity_type === 'users' && i.sync_status === 'pending')).toBe(false)
})

test('dua context browser terpisah memiliki data lokal yang tidak saling terlihat', async ({
  browser,
}) => {
  const stamp = Date.now().toString(36)
  const contexts = [await browser.newContext(), await browser.newContext()]
  try {
    for (let i = 0; i < contexts.length; i++) {
      const page = await contexts[i].newPage()
      await blockCloud(page)
      await register(page, `ctx${i}${stamp}`, `KLS-CTX${i}${stamp.toUpperCase()}`)
      await page.goto('/ustaz/santri')
      await page.locator('#nama').fill(`Santri Context ${i}`)
      await page.locator('#masa_masuk').fill('2026-01-01')
      await page.getByRole('button', { name: 'Tambah Santri' }).click()
      await expect(page.getByText(`Santri Context ${i}`, { exact: true }).first()).toBeVisible()
    }

    const pageA = contexts[0].pages()[0]
    const pageB = contexts[1].pages()[0]
    await pageA.waitForTimeout(300)
    await pageB.waitForTimeout(300)
    expect(await pageA.getByText('Santri Context 1', { exact: true }).count()).toBe(0)
    expect(await pageB.getByText('Santri Context 0', { exact: true }).count()).toBe(0)
  } finally {
    await contexts[0].close()
    await contexts[1].close()
  }
})
