import { test, expect, type Page } from '@playwright/test'

// Blokir semua jaringan Supabase agar test tidak menyentuh data remote/produksi.
async function blockSupabase(page: Page) {
  await page.route(/supabase\.(co|in|net)/, (route) => route.abort())
  await page.route(/\/rest\/v1\//, (route) => route.abort())
  await page.route(/\/auth\/v1\//, (route) => route.abort())
}

async function registerUstaz(page: Page, username: string, password = 'rahasia123') {
  await page.goto('/register')
  await page.locator('#username').fill(username)
  await page.locator('#password').fill(password)
  await page.locator('#name').fill('Ustaz Auth Test')
  await page.locator('#kodeKelas').fill(`KLS-${username.toUpperCase()}`)
  await page.locator('#namaKelas').fill('Kelas Auth Test')
  await page.getByRole('button', { name: 'Daftar', exact: true }).click()
  await page.waitForURL('**/ustaz', { timeout: 15_000 })
}

/**
 * Menyiapkan IndexedDB versi 2 dan MEMEGANG koneksinya (meniru tab lama yang
 * masih terbuka). Upgarde ke v3 oleh tab lain akan berstatus "blocked".
 */
async function seedV2AndHold(page: Page) {
  await page.goto('/login')
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('absensi_ngaji_db', 2)
      req.onupgradeneeded = () => {
        const d = req.result
        d.createObjectStore('users', { keyPath: 'username' })
        d.createObjectStore('kelas', { keyPath: 'id' })
        d.createObjectStore('santri', { keyPath: 'id' })
        d.createObjectStore('absensi', { keyPath: 'id' })
        d.createObjectStore('hafalan', { keyPath: 'id' })
        d.createObjectStore('target', { keyPath: 'id' })
        d.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    ;(window as unknown as { __blockingDb: IDBDatabase }).__blockingDb = db
    const now = new Date().toISOString()
    const tx = db.transaction(['users', 'kelas'], 'readwrite')
    tx.objectStore('users').put({
      id: 'u-block',
      username: 'emil',
      password_hash: 'x',
      name: 'Ustaz Blocked',
      kelas_id: 'k-block',
      created_at: now,
    })
    tx.objectStore('kelas').put({
      id: 'k-block',
      kode_kelas: 'KLS-BLOCK',
      nama_kelas: 'Kelas Block',
      ustaz_id: 'u-block',
      created_at: now,
    })
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    localStorage.setItem(
      'absensi_ngaji_session_v1',
      JSON.stringify({
        userId: 'u-block',
        username: 'emil',
        name: 'Ustaz Blocked',
        kelasId: 'k-block',
        at: Date.now(),
      })
    )
  })
}

test.beforeEach(async ({ page }) => {
  await blockSupabase(page)
})

test('sesi aktif: semua menu, bolak-balik, reload, dan Supabase tidak tersedia', async ({ page }) => {
  const username = `auth${Date.now().toString(36)}`
  await registerUstaz(page, username)

  const sessionBefore = await page.evaluate(() =>
    localStorage.getItem('absensi_ngaji_session_v1')
  )
  expect(sessionBefore).toBeTruthy()

  const menus: [string, string][] = [
    ['Absensi', '/ustaz/absensi'],
    ['Sesi & Rekap', '/ustaz/sesi'],
    ['Hafalan', '/ustaz/hafalan'],
    ['Target', '/ustaz/target'],
    ['Evaluasi & Laporan', '/ustaz/evaluasi'],
    ['Grafik', '/ustaz/grafik'],
    ['Santri', '/ustaz/santri'],
    ['Dashboard', '/ustaz'],
    ['Absensi', '/ustaz/absensi'],
    ['Hafalan', '/ustaz/hafalan'],
  ]
  for (const [label, path] of menus) {
    await page.getByRole('link', { name: label, exact: true }).first().click()
    await expect(page).toHaveURL(new RegExp(`${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`))
    await expect(page.locator('header')).toBeVisible()
    await expect(page.locator('#username')).toHaveCount(0)
  }

  // Reload pada salah satu menu: sesi tetap aktif.
  await page.getByRole('link', { name: 'Sesi & Rekap', exact: true }).first().click()
  await expect(page).toHaveURL(/\/ustaz\/sesi$/)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sesi & Rekap' })).toBeVisible()
  const sessionAfter = await page.evaluate(() =>
    localStorage.getItem('absensi_ngaji_session_v1')
  )
  expect(sessionAfter).toBe(sessionBefore)
  await expect(page.locator('#username')).toHaveCount(0)
})

test('logout mengakhiri sesi dan halaman Ustaz tanpa login dialihkan ke login', async ({
  page,
}) => {
  await registerUstaz(page, `out${Date.now().toString(36)}`)
  await page.getByRole('button', { name: 'Keluar' }).first().click()
  await page.waitForURL('**/login')
  expect(await page.evaluate(() => localStorage.getItem('absensi_ngaji_session_v1'))).toBeNull()

  await page.goto('/ustaz/absensi')
  await page.waitForURL('**/login')
  await expect(page.locator('#username')).toBeVisible()
})

test('sesi ada tetapi data akun hilang: tidak redirect berulang dan bisa keluar', async ({
  page,
}) => {
  await registerUstaz(page, `broken${Date.now().toString(36)}`)
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('absensi_ngaji_session_v1') ?? '{}')
    localStorage.setItem(
      'absensi_ngaji_session_v1',
      JSON.stringify({ ...raw, userId: 'user-yang-tidak-ada' })
    )
  })

  await page.goto('/ustaz/absensi')
  await expect(page.getByText('Sesi belum dapat dipulihkan')).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/ustaz/absensi')
  await expect(page.locator('#username')).toHaveCount(0)

  await page.getByRole('button', { name: 'Keluar' }).click()
  await page.waitForURL('**/login')
  expect(await page.evaluate(() => localStorage.getItem('absensi_ngaji_session_v1'))).toBeNull()
})

test('navigasi gagal tidak menyajikan halaman login untuk rute lain', async ({
  page,
  context,
}) => {
  await registerUstaz(page, `sw${Date.now().toString(36)}`)
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, null, {
    timeout: 15_000,
  })

  await context.setOffline(true)
  // Rute ini belum pernah dibuka: RSC gagal -> Next jatuh ke navigasi browser.
  await page.getByRole('link', { name: 'Evaluasi & Laporan', exact: true }).first().click()

  await expect(page.getByText('Sedang offline')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('#username')).toHaveCount(0)
  await expect(page.getByText('Masuk sebagai Ustaz')).toHaveCount(0)
  await context.setOffline(false)
})

test('upgrade database diblokir tab lain: loading berakhir, sesi tidak hilang, bisa dipulihkan', async ({
  page,
  context,
}) => {
  await seedV2AndHold(page)
  const pageB = await context.newPage()
  await pageB.goto('/ustaz')

  // Loading TIDAK boleh menggantung: error jelas + tombol Coba Lagi.
  await expect(pageB.getByText('Sesi belum dapat dipulihkan')).toBeVisible({ timeout: 15_000 })
  await expect(pageB.getByText(/Database lokal sedang dipakai tab/)).toBeVisible()
  expect(new URL(pageB.url()).pathname).toBe('/ustaz')
  await expect(pageB.locator('#username')).toHaveCount(0)

  // Sesi lokal tidak dihapus dan tidak diubah menjadi logout.
  expect(
    await pageB.evaluate(() => localStorage.getItem('absensi_ngaji_session_v1'))
  ).toBeTruthy()

  // Tutup koneksi versi lama, lalu Coba Lagi memulihkan sesi.
  await page.evaluate(() => {
    ;(window as unknown as { __blockingDb: IDBDatabase }).__blockingDb.close()
  })
  await pageB.waitForTimeout(700)
  await pageB.getByRole('button', { name: 'Coba Lagi' }).click()
  await expect(pageB.getByRole('heading', { name: /Assalamu'alaikum/ })).toBeVisible({
    timeout: 15_000,
  })
  await expect(pageB.locator('#username')).toHaveCount(0)
})
