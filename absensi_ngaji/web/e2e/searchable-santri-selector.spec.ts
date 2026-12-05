import { test, expect, type Page } from '@playwright/test'

// Blokir semua jaringan Supabase agar test tidak menyentuh data remote/produksi.
async function blockSupabase(page: Page) {
  await page.route(/supabase\.(co|in|net)/, (route) => route.abort())
  await page.route(/\/rest\/v1\//, (route) => route.abort())
  await page.route(/\/auth\/v1\//, (route) => route.abort())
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

test.beforeEach(async ({ page }) => {
  await blockSupabase(page)
})

test('searchable santri selector: cari, pilih, ganti pilihan, dan kosong', async ({ page }) => {
  const username = `sel${Date.now().toString(36)}`
  await registerUstaz(page, username)

  // tambah dua santri
  await page.goto('/ustaz/santri')
  await page.locator('#nama').fill('Budi Santri')
  await page.locator('#masa_masuk').fill('2026-01-15')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText('Budi Santri').first()).toBeVisible()

  await page.locator('#nama').fill('')
  await page.locator('#nama').fill('Siti Santri')
  await page.locator('#masa_masuk').fill('2026-02-01')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText('Siti Santri').first()).toBeVisible()

  // buka halaman setoran hafalan
  await page.goto('/ustaz/hafalan')

  // cari berdasarkan sebagian nama dan pilih
  const santriInput = page.locator('#santri')
  await santriInput.click()
  await santriInput.fill('Budi')
  await page.getByRole('option', { name: 'Budi Santri' }).click()
  await expect(santriInput).toHaveValue('Budi Santri')

  await page.locator('#surah').fill('Al-Fatihah')
  await page.locator('#juz').fill('1')
  await page.locator('#awal').fill('1')
  await page.locator('#akhir').fill('7')
  await page.getByRole('button', { name: 'Simpan Setoran' }).click()
  await expect(page.getByText(/Setoran hafalan tersimpan/)).toBeVisible()
  await expect(page.getByText('Budi Santri').first()).toBeVisible()

  // ganti pilihan santri
  await santriInput.click()
  await santriInput.fill('Siti')
  await page.getByRole('option', { name: 'Siti Santri' }).click()
  await expect(santriInput).toHaveValue('Siti Santri')

  await page.locator('#surah').fill('')
  await page.locator('#surah').fill('Al-Ikhlas')
  await page.getByRole('button', { name: 'Simpan Setoran' }).click()
  await expect(page.getByText(/Setoran hafalan tersimpan/)).toBeVisible()
  await expect(page.getByText('Siti Santri').first()).toBeVisible()

  // pencarian tanpa hasil
  await santriInput.click()
  await santriInput.fill('zzzxxxnotfound')
  await expect(page.getByText('Santri tidak ditemukan')).toBeVisible()
})

test('searchable santri selector: kosong saat belum ada santri', async ({ page }) => {
  const username = `santriempty${Date.now().toString(36)}`
  await registerUstaz(page, username)

  await page.goto('/ustaz/hafalan')
  await expect(page.getByText('Belum ada santri')).toBeVisible()
})
