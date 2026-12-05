import { test, expect, type Page } from '@playwright/test'

// Blokir semua jaringan Supabase agar test tidak menyentuh data remote/produksi.
async function blockSupabase(page: Page) {
  await page.route(/supabase\.(co|in|net)/, (route) => route.abort())
  await page.route(/\/rest\/v1\//, (route) => route.abort())
  await page.route(/\/auth\/v1\//, (route) => route.abort())
}

async function readStore(page: Page, store: string): Promise<unknown[]> {
  return page.evaluate(
    (storeName) =>
      new Promise<unknown[]>((resolve, reject) => {
        const req = indexedDB.open('absensi_ngaji_db')
        req.onsuccess = () => {
          const db = req.result
          if (!db.objectStoreNames.contains(storeName)) {
            db.close()
            resolve([])
            return
          }
          const tx = db.transaction(storeName, 'readonly')
          const getAll = tx.objectStore(storeName).getAll()
          getAll.onsuccess = () => {
            db.close()
            resolve(getAll.result as unknown[])
          }
          getAll.onerror = () => {
            db.close()
            reject(getAll.error)
          }
        }
        req.onerror = () => reject(req.error)
      }),
    store
  )
}

async function registerUstaz(page: Page, username: string, password = 'rahasia123', name = 'Ustaz Test') {
  await page.goto('/register')
  await page.locator('#username').fill(username)
  await page.locator('#password').fill(password)
  await page.locator('#name').fill(name)
  await page.locator('#kodeKelas').fill(`KLS-${username.toUpperCase()}`)
  await page.locator('#namaKelas').fill(`Kelas ${name}`)
  await page.getByRole('button', { name: 'Daftar', exact: true }).click()
  await page.waitForURL('**/ustaz', { timeout: 15_000 })
}

async function loginUstaz(page: Page, username: string, password = 'rahasia123') {
  await page.goto('/login')
  await page.locator('#username').fill(username)
  await page.locator('#password').fill(password)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await page.waitForURL('**/ustaz', { timeout: 15_000 })
}

test.beforeEach(async ({ page }) => {
  await blockSupabase(page)
})

test('register lokal, logout, login kembali', async ({ page }) => {
  const username = `ustaz${Date.now().toString(36)}`
  await registerUstaz(page, username)
  await expect(page.getByRole('heading', { name: /Assalamu'alaikum/ })).toBeVisible()

  // logout
  await page.getByRole('button', { name: 'Keluar' }).first().click()
  await page.waitForURL('**/login')
  // sesi dibersihkan
  const session = await page.evaluate(() => window.localStorage.getItem('absensi_ngaji_session_v1'))
  expect(session).toBeNull()

  // login kembali
  await loginUstaz(page, username)
  await expect(page.locator('header').getByText(username)).toBeVisible()
})

test('CRUD santri lokal', async ({ page }) => {
  const username = `crud${Date.now().toString(36)}`
  await registerUstaz(page, username)
  await page.goto('/ustaz/santri')

  await page.locator('#nama').fill('Ahmad Santri')
  await page.locator('#masa_masuk').fill('2026-01-15')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText('Ahmad Santri').first()).toBeVisible()

  // edit
  await page.getByRole('button', { name: 'Edit' }).first().click()
  await page.locator('#edit-nama').fill('Ahmad Santri Jr')
  await page.getByRole('button', { name: 'Simpan' }).click()
  await expect(page.getByText('Ahmad Santri Jr').first()).toBeVisible()

  // hapus
  page.on('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Hapus' }).first().click()
  await expect(page.getByText('Ahmad Santri Jr')).toHaveCount(0)
})

test('outbox punya owner_id pemilik akun', async ({ page }) => {
  const username = `owner${Date.now().toString(36)}`
  await registerUstaz(page, username)
  await page.goto('/ustaz/santri')
  await page.locator('#nama').fill('Santri Owner')
  await page.locator('#masa_masuk').fill('2026-02-01')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText('Santri Owner').first()).toBeVisible()

  const outbox = (await readStore(page, 'outbox')) as { owner_id?: string; entity_type: string }[]
  expect(outbox.length).toBeGreaterThan(0)
  const sessionUserId = await page.evaluate(
    () => (JSON.parse(window.localStorage.getItem('absensi_ngaji_session_v1') ?? '{}') as { userId?: string }).userId
  )
  expect(sessionUserId).toBeTruthy()
  for (const item of outbox) {
    expect(item.owner_id).toBe(sessionUserId)
  }
})

test('offline: data tetap tersimpan + antrean tidak hilang', async ({ page, context }) => {
  const username = `off${Date.now().toString(36)}`
  await registerUstaz(page, username)

  // buka halaman saat online agar app shell di-cache oleh service worker
  await page.goto('/ustaz/santri')
  await page.waitForLoadState('load')
  // beri waktu service worker terpasang
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, null, { timeout: 15_000 }).catch(() => undefined)

  await context.setOffline(true)
  await page.locator('#nama').fill('Santri Offline')
  await page.locator('#masa_masuk').fill('2026-03-01')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText('Santri Offline').first()).toBeVisible()

  // reload saat offline tetap bisa baca data lokal
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Santri Offline').first()).toBeVisible()

  const pendingBefore = (await readStore(page, 'outbox')) as { sync_status: string }[]
  const pendingCountBefore = pendingBefore.filter((i) => i.sync_status === 'pending').length
  expect(pendingCountBefore).toBeGreaterThan(0)

  // klik Sinkron saat offline -> pesan jujur, antrean tidak dihapus
  await page.getByRole('button', { name: 'Sinkron' }).first().click()
  await expect(page.getByText(/tidak ada koneksi internet|ditunda/i)).toBeVisible({ timeout: 10_000 })

  const pendingAfter = (await readStore(page, 'outbox')) as { sync_status: string }[]
  const pendingCountAfter = pendingAfter.filter((i) => i.sync_status === 'pending').length
  expect(pendingCountAfter).toBe(pendingCountBefore)

  await context.setOffline(false)
})

test('pergantian akun tidak mencampur antrean', async ({ page }) => {
  const a = `accA${Date.now().toString(36)}`
  const b = `accB${Date.now().toString(36)}`

  // akun A membuat data (antrean pending karena remote diblokir)
  await registerUstaz(page, a, 'rahasia123', 'Ustaz A')
  await page.goto('/ustaz/santri')
  await page.locator('#nama').fill('Santri Milik A')
  await page.locator('#masa_masuk').fill('2026-01-01')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText('Santri Milik A').first()).toBeVisible()

  const sessionA = await page.evaluate(
    () => (JSON.parse(window.localStorage.getItem('absensi_ngaji_session_v1') ?? '{}') as { userId?: string }).userId
  )
  const outboxBeforeSwitch = (await readStore(page, 'outbox')) as { owner_id?: string; sync_status: string }[]
  const aPendingBefore = outboxBeforeSwitch.filter((i) => i.owner_id === sessionA && i.sync_status === 'pending').length
  expect(aPendingBefore).toBeGreaterThan(0)

  // logout A
  await page.getByRole('button', { name: 'Keluar' }).first().click()
  await page.waitForURL('**/login')
  // token cloud dibersihkan saat logout
  const token = await page.evaluate(() => window.localStorage.getItem('absensi_ngaji_cloud_token'))
  expect(token).toBeNull()

  // daftar akun B
  await registerUstaz(page, b, 'rahasia123', 'Ustaz B')
  const sessionB = await page.evaluate(
    () => (JSON.parse(window.localStorage.getItem('absensi_ngaji_session_v1') ?? '{}') as { userId?: string }).userId
  )
  expect(sessionB).toBeTruthy()
  expect(sessionB).not.toBe(sessionA)

  // data santri A tidak muncul di kelas B
  await page.goto('/ustaz/santri')
  await expect(page.getByText('Santri Milik A')).toHaveCount(0)

  // klik Sinkron sebagai B
  await page.getByRole('button', { name: 'Sinkron' }).first().click()

  // antrean milik A tetap pending, tidak dikirim & tidak disentuh oleh B
  const outboxAfter = (await readStore(page, 'outbox')) as { owner_id?: string; sync_status: string }[]
  const aPendingAfter = outboxAfter.filter((i) => i.owner_id === sessionA && i.sync_status === 'pending').length
  expect(aPendingAfter).toBe(aPendingBefore)
  // tidak ada item milik B yang salah ditandai dari antrean A
  const aSynced = outboxAfter.filter((i) => i.owner_id === sessionA && i.sync_status === 'synced').length
  expect(aSynced).toBe(0)
})

test('absensi, hafalan, target, laporan + outbox owner', async ({ page }) => {
  const username = `full${Date.now().toString(36)}`
  await registerUstaz(page, username)

  // tambah santri
  await page.goto('/ustaz/santri')
  await page.locator('#nama').fill('Santri Penuh')
  await page.locator('#masa_masuk').fill('2026-01-01')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText('Santri Penuh').first()).toBeVisible()

  // absensi
  await page.goto('/ustaz/absensi')
  await page.getByRole('button', { name: 'Tandai semua Hadir' }).click()
  await page.getByRole('button', { name: 'Simpan Absensi' }).click()
  await expect(page.getByText(/Absensi .* tersimpan/)).toBeVisible()

  // hafalan
  await page.goto('/ustaz/hafalan')
  await page.locator('#surah').fill('Al-Fatihah')
  await page.locator('#juz').fill('1')
  await page.locator('#awal').fill('1')
  await page.locator('#akhir').fill('7')
  await page.getByRole('button', { name: 'Simpan Setoran' }).click()
  await expect(page.getByText(/Setoran hafalan tersimpan/)).toBeVisible()

  // target
  await page.goto('/ustaz/target')
  await page.locator('#target').fill('10')
  await page.getByRole('button', { name: 'Simpan Target' }).click()
  await expect(page.getByText(/Target hafalan disimpan/)).toBeVisible()

  // laporan
  await page.goto('/ustaz/evaluasi')
  await expect(page.locator('body')).toContainText('Santri Penuh')

  // semua outbox item punya owner_id pemilik
  const sessionUserId = await page.evaluate(
    () => (JSON.parse(window.localStorage.getItem('absensi_ngaji_session_v1') ?? '{}') as { userId?: string }).userId
  )
  const outbox = (await readStore(page, 'outbox')) as { owner_id?: string; entity_type: string }[]
  const types = new Set(outbox.map((i) => i.entity_type))
  for (const t of ['absensi', 'hafalan', 'target', 'santri']) expect(types.has(t)).toBe(true)
  for (const item of outbox) expect(item.owner_id).toBe(sessionUserId)
})

test('hapus santri (soft delete) tidak merusak riwayat absensi & hafalan', async ({ page }) => {
  const username = `del${Date.now().toString(36)}`
  await registerUstaz(page, username)

  // santri
  await page.goto('/ustaz/santri')
  await page.locator('#nama').fill('Santri Riwayat')
  await page.locator('#masa_masuk').fill('2026-01-01')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText('Santri Riwayat').first()).toBeVisible()

  // absensi
  await page.goto('/ustaz/absensi')
  await page.getByRole('button', { name: 'Tandai semua Hadir' }).click()
  await page.getByRole('button', { name: 'Simpan Absensi' }).click()
  await expect(page.getByText(/tersimpan/)).toBeVisible()

  // hafalan
  await page.goto('/ustaz/hafalan')
  await page.locator('#surah').fill('Al-Fatihah')
  await page.locator('#awal').fill('1')
  await page.locator('#akhir').fill('7')
  await page.getByRole('button', { name: 'Simpan Setoran' }).click()
  await expect(page.getByText(/Setoran hafalan tersimpan/)).toBeVisible()

  const before = {
    absensi: (await readStore(page, 'absensi')).length,
    hafalan: (await readStore(page, 'hafalan')).length,
    santri: (await readStore(page, 'santri')).length,
  }

  // hapus santri (soft delete)
  await page.goto('/ustaz/santri')
  page.on('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Hapus' }).first().click()
  await expect(page.getByText('Santri Riwayat')).toHaveCount(0)

  const after = {
    absensi: (await readStore(page, 'absensi')).length,
    hafalan: (await readStore(page, 'hafalan')).length,
    santri: (await readStore(page, 'santri')).length,
  }
  // riwayat absensi/hafalan utuh; santri record tetap (soft-deleted)
  expect(after.absensi).toBe(before.absensi)
  expect(after.hafalan).toBe(before.hafalan)
  expect(after.santri).toBe(before.santri)
  const santriStore = (await readStore(page, 'santri')) as { deleted_at?: string }[]
  expect(santriStore.some((s) => !!s.deleted_at)).toBe(true)

  // tidak ada outbox 'delete' untuk santri (cloud santri tidak dihapus hard)
  const outbox = (await readStore(page, 'outbox')) as { entity_type: string; operation: string }[]
  expect(outbox.some((i) => i.entity_type === 'santri' && i.operation === 'delete')).toBe(false)
})

test('tidak ada secret di bundle frontend', async ({ page }) => {
  await registerUstaz(page, `sec${Date.now().toString(36)}`)
  const html = await page.content()
  expect(html.toLowerCase()).not.toContain('service_role')
  expect(html).not.toContain('sb_secret_')
})

async function statValue(page: Page, label: string): Promise<number> {
  const text = await page.getByText(label, { exact: true }).locator('..').locator('p').nth(1).innerText()
  return Number(text.trim())
}

async function xAxisLabels(page: Page): Promise<string[]> {
  return page
    .locator('.recharts-wrapper')
    .first()
    .locator('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')
    .allTextContents()
}

test('grafik mengikuti rentang tanggal yang dipilih', async ({ page }) => {
  const username = `graf${Date.now().toString(36)}`
  await registerUstaz(page, username)
  await page.goto('/ustaz/santri')
  await page.locator('#nama').fill('Santri Grafik')
  await page.locator('#masa_masuk').fill('2026-01-01')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText('Santri Grafik').first()).toBeVisible()

  for (const tanggal of ['2026-12-01', '2026-12-03', '2026-11-15']) {
    await page.goto('/ustaz/absensi')
    await page.locator('#tanggal').fill(tanggal)
    await page.getByRole('button', { name: 'Tandai semua Hadir' }).click()
    await page.getByRole('button', { name: 'Simpan Absensi' }).click()
    await expect(page.getByText(/tersimpan/)).toBeVisible()
  }

  await page.goto('/ustaz/hafalan')
  await page.locator('#surah').fill('Al-Fatihah')
  await page.locator('#juz').fill('1')
  await page.locator('#awal').fill('1')
  await page.locator('#akhir').fill('7')
  await page.locator('#tanggal').fill('2026-12-03')
  await page.getByRole('button', { name: 'Simpan Setoran' }).click()
  await expect(page.getByText(/tersimpan/)).toBeVisible()

  const absensiRows = (await readStore(page, 'absensi')) as { tanggal: string }[]
  const hafalanRows = (await readStore(page, 'hafalan')) as { tanggal: string }[]
  const countIn = (rows: { tanggal: string }[], from: string, to: string) =>
    rows.filter((r) => r.tanggal >= from && r.tanggal <= to).length

  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto('/ustaz/grafik')
  await expect(page.locator('#from')).toBeVisible()

  async function setRange(from: string, to: string) {
    await page.locator('#from').fill(from)
    await page.locator('#to').fill(to)
  }

  // 1-7 Desember: harian, 2 absensi dan 1 setoran
  await setRange('2026-12-01', '2026-12-07')
  await expect(page.getByText(/Rentang 2026-12-01 – 2026-12-07 \(7 hari, interval harian\)/)).toBeVisible()
  expect(await statValue(page, 'Catatan Absensi')).toBe(countIn(absensiRows, '2026-12-01', '2026-12-07'))
  expect(await statValue(page, 'Setoran Hafalan')).toBe(countIn(hafalanRows, '2026-12-01', '2026-12-07'))
  let labels = await xAxisLabels(page)
  expect(labels).toContain('1/12')
  expect(labels).toContain('7/12')
  expect(labels).not.toContain('15/11')

  // 1-4 Desember: grafik menyusut, tidak ada data di luar periode
  await setRange('2026-12-01', '2026-12-04')
  await expect(page.getByText(/Rentang 2026-12-01 – 2026-12-04 \(4 hari, interval harian\)/)).toBeVisible()
  expect(await statValue(page, 'Catatan Absensi')).toBe(countIn(absensiRows, '2026-12-01', '2026-12-04'))
  labels = await xAxisLabels(page)
  expect(labels).toContain('1/12')
  expect(labels).toContain('4/12')
  expect(labels).not.toContain('7/12')

  // 1-30 November: data Desember tidak ikut muncul
  await setRange('2026-11-01', '2026-11-30')
  await expect(page.getByText(/Rentang 2026-11-01 – 2026-11-30 \(30 hari, interval harian\)/)).toBeVisible()
  expect(await statValue(page, 'Catatan Absensi')).toBe(countIn(absensiRows, '2026-11-01', '2026-11-30'))
  expect(await statValue(page, 'Setoran Hafalan')).toBe(0)
  labels = await xAxisLabels(page)
  expect(labels.length).toBeGreaterThan(0)
  expect(labels.every((label) => /^\d{1,2}\/11$/.test(label))).toBe(true)
  expect(labels).not.toContain('1/12')

  // Tiga bulan: interval mingguan, label sumbu mengikuti periode
  await setRange('2026-09-01', '2026-11-30')
  await expect(page.getByText(/Rentang 2026-09-01 – 2026-11-30 \(91 hari, interval mingguan\)/)).toBeVisible()
  expect(await statValue(page, 'Catatan Absensi')).toBe(countIn(absensiRows, '2026-09-01', '2026-11-30'))
  labels = await xAxisLabels(page)
  expect(labels.length).toBeGreaterThan(0)
  expect(labels.length).toBeLessThan(30)

  // Satu tahun: interval bulanan
  await setRange('2026-01-01', '2026-12-31')
  await expect(page.getByText(/Rentang 2026-01-01 – 2026-12-31 \(365 hari, interval bulanan\)/)).toBeVisible()
  expect(await statValue(page, 'Catatan Absensi')).toBe(absensiRows.length)
  labels = await xAxisLabels(page)
  expect(labels.length).toBeGreaterThan(0)
  expect(labels.length).toBeLessThanOrEqual(12)
  expect(labels.every((label) => /^\d{2}\/2026$/.test(label))).toBe(true)
  expect(labels).toContain('12/2026')

  // Rentang tanpa data
  await setRange('2024-01-01', '2024-01-31')
  expect(await statValue(page, 'Catatan Absensi')).toBe(0)
  await expect(page.getByText('Belum ada data', { exact: true })).toBeVisible()

  // Rentang terbalik tidak mengubah input dan tidak menampilkan data
  await setRange('2026-12-07', '2026-12-01')
  await expect(page.locator('#from')).toHaveValue('2026-12-07')
  await expect(page.locator('#to')).toHaveValue('2026-12-01')
  await expect(page.getByText('Tanggal awal harus sama atau sebelum tanggal akhir.')).toBeVisible()
  await expect(page.getByText('Rentang tidak valid').first()).toBeVisible()

  // Preset tetap berfungsi dan mengisi tanggal secara nyata
  await page.locator('#range').selectOption('30')
  await expect(page.locator('#from')).not.toHaveValue('2026-12-07')
  await expect(page.locator('#to')).not.toHaveValue('2026-12-01')
  await expect(page.locator('#range')).toHaveValue('30')

  expect(errors).toEqual([])
})
