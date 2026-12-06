import { test, expect, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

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

async function registerUstaz(
  page: Page,
  username: string,
  password = 'rahasia123',
  name = 'Ustaz Test'
) {
  await page.goto('/register')
  await page.locator('#username').fill(username)
  await page.locator('#password').fill(password)
  await page.locator('#name').fill(name)
  await page.locator('#kodeKelas').fill(`KLS-${username.toUpperCase()}`)
  await page.locator('#namaKelas').fill(`Kelas ${name}`)
  await page.getByRole('button', { name: 'Daftar', exact: true }).click()
  await page.waitForURL('**/ustaz', { timeout: 15_000 })
}

async function addSantri(page: Page, nama: string) {
  await page.goto('/ustaz/santri')
  await page.locator('#nama').fill(nama)
  await page.locator('#masa_masuk').fill('2026-01-01')
  await page.getByRole('button', { name: 'Tambah Santri' }).click()
  await expect(page.getByText(nama).first()).toBeVisible()
}

const TANGGAL = '2026-12-01'

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function openSesiPage(page: Page, tanggal: string) {
  await page.goto('/ustaz/sesi')
  await page.locator('#tanggalSesi').fill(tanggal)
}

async function addSesi(page: Page, keterangan: string) {
  await page.locator('#keteranganSesi').fill(keterangan)
  await page.getByRole('button', { name: 'Tambah Sesi' }).click()
  await expect(
    page.getByText(new RegExp(`Sesi \\d+ · ${escapeRe(keterangan)}`)).first()
  ).toBeVisible()
}

async function openKelola(page: Page, nomor: number): Promise<Locator> {
  await page.getByTestId(`sesi-card-${nomor}`).getByRole('button', { name: 'Kelola' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  return dialog
}

async function markAbsensi(dialog: Locator, santri: string, status: string) {
  const editor = dialog.getByTestId('sesi-absensi-editor')
  await editor.locator('li', { hasText: santri }).getByRole('button', { name: status, exact: true }).click()
  await editor.getByRole('button', { name: 'Simpan Absensi' }).click()
  await expect(editor.getByText(/tersimpan/)).toBeVisible()
}

async function addSetoran(
  dialog: Locator,
  input: { surah: string; juz?: string; awal?: string; akhir?: string; catatan?: string }
) {
  const editor = dialog.getByTestId('sesi-setoran-editor')
  await editor.locator('#setoran-surah').fill(input.surah)
  if (input.juz) await editor.locator('#setoran-juz').fill(input.juz)
  if (input.awal) await editor.locator('#setoran-awal').fill(input.awal)
  if (input.akhir) await editor.locator('#setoran-akhir').fill(input.akhir)
  if (input.catatan) await editor.locator('#setoran-catatan').fill(input.catatan)
  await editor.getByRole('button', { name: 'Simpan Setoran Sesi' }).click()
  await expect(editor.getByText(/Setoran hafalan tersimpan/)).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await blockSupabase(page)
})

test('satu tanggal tiga sesi: absensi & setoran tidak saling menimpa', async ({ page }) => {
  const username = `sesi${Date.now().toString(36)}`
  await registerUstaz(page, username)
  await addSantri(page, 'Santri Sesi')
  await openSesiPage(page, TANGGAL)
  await addSesi(page, "Ba'da Subuh")
  await addSesi(page, "Ba'da Ashar")
  await addSesi(page, "Ba'da Maghrib")
  await expect(page.locator('[data-testid^="sesi-card-"]')).toHaveCount(3)

  let dialog = await openKelola(page, 1)
  await markAbsensi(dialog, 'Santri Sesi', 'Hadir')
  await addSetoran(dialog, { surah: 'Al-Fatihah', juz: '1', awal: '1', akhir: '7' })
  await dialog.getByRole('button', { name: 'Tutup' }).click()

  dialog = await openKelola(page, 2)
  await markAbsensi(dialog, 'Santri Sesi', 'Izin')
  await addSetoran(dialog, { surah: 'Al-Ikhlas', awal: '1', akhir: '4' })
  await dialog.getByRole('button', { name: 'Tutup' }).click()

  const sesiRows = (await readStore(page, 'sesi')) as { id: string; nomor_sesi: number }[]
  const absRows = (await readStore(page, 'absensi')) as {
    sesi_id?: string
    status: string
    santri_id: string
  }[]
  const hafRows = (await readStore(page, 'hafalan')) as { sesi_id?: string; nama_surah: string }[]
  expect(sesiRows).toHaveLength(3)

  const sesi1 = sesiRows.find((s) => s.nomor_sesi === 1)!
  const sesi2 = sesiRows.find((s) => s.nomor_sesi === 2)!
  expect(absRows.filter((a) => a.sesi_id === sesi1.id)).toHaveLength(1)
  expect(absRows.filter((a) => a.sesi_id === sesi1.id)[0].status).toBe('HADIR')
  expect(absRows.filter((a) => a.sesi_id === sesi2.id)).toHaveLength(1)
  expect(absRows.filter((a) => a.sesi_id === sesi2.id)[0].status).toBe('IZIN')
  expect(hafRows.filter((h) => h.sesi_id === sesi1.id)[0].nama_surah).toBe('Al-Fatihah')
  expect(hafRows.filter((h) => h.sesi_id === sesi2.id)[0].nama_surah).toBe('Al-Ikhlas')

  // Reload: semua data tetap tersimpan dan tampil per sesi.
  await page.reload()
  await page.locator('#tanggalSesi').fill(TANGGAL)
  await expect(page.getByTestId('sesi-card-1')).toContainText('Hadir: 1')
  await expect(page.getByTestId('sesi-card-1')).toContainText('1 setoran')
  await expect(page.getByTestId('sesi-card-2')).toContainText('Izin: 1')
  await expect(page.getByTestId('sesi-card-2')).toContainText('1 setoran')
})

test('unduh CSV satu tanggal memuat tiga sesi terpisah dan escaping benar', async ({ page }) => {
  const username = `csv${Date.now().toString(36)}`
  await registerUstaz(page, username)
  await addSantri(page, 'Santri CSV')
  await openSesiPage(page, TANGGAL)
  await addSesi(page, `Ba'da Subuh, "Pagi"`)
  await addSesi(page, "Ba'da Ashar")
  await addSesi(page, "Ba'da Maghrib")

  let dialog = await openKelola(page, 1)
  await markAbsensi(dialog, 'Santri CSV', 'Hadir')
  await addSetoran(dialog, {
    surah: 'Al-Fatihah',
    awal: '1',
    akhir: '7',
    catatan: 'Catatan, "penting"\nbaris dua',
  })
  await dialog.getByRole('button', { name: 'Tutup' }).click()

  dialog = await openKelola(page, 2)
  await markAbsensi(dialog, 'Santri CSV', 'Izin')
  await dialog.getByRole('button', { name: 'Tutup' }).click()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Unduh CSV Tanggal Ini' }).click(),
  ])
  const path = test.info().outputPath('rekap-sesi.csv')
  await download.saveAs(path)
  const csv = readFileSync(path, 'utf8')

  expect(csv.charCodeAt(0)).toBe(0xfeff) // BOM agar Excel membaca UTF-8
  expect(csv).toContain('2026-12-01,1,"Ba\'da Subuh, ""Pagi"""')
  expect(csv).toContain("2026-12-01,2,Ba'da Ashar")
  expect(csv).toContain("2026-12-01,3,Ba'da Maghrib")
  expect(csv).toContain('Hadir')
  expect(csv).toContain('Izin')
  expect(csv).toContain('Al-Fatihah')
  expect(csv).toContain('"Catatan, ""penting""\nbaris dua"')
  expect(csv).toContain('Tidak ada catatan pada sesi ini')
})

test('filter rentang tanggal dan rekap bulanan menghitung semua sesi', async ({ page }) => {
  const username = `rng${Date.now().toString(36)}`
  await registerUstaz(page, username)
  await addSantri(page, 'Santri Rentang')

  await openSesiPage(page, '2026-12-01')
  await addSesi(page, 'Sesi Awal')
  let dialog = await openKelola(page, 1)
  await markAbsensi(dialog, 'Santri Rentang', 'Hadir')
  await dialog.getByRole('button', { name: 'Tutup' }).click()

  await page.locator('#tanggalSesi').fill('2026-12-05')
  await addSesi(page, 'Sesi Akhir')
  dialog = await openKelola(page, 1)
  await markAbsensi(dialog, 'Santri Rentang', 'Izin')
  await dialog.getByRole('button', { name: 'Tutup' }).click()

  await page.locator('#rangeFrom').fill('2026-12-01')
  await page.locator('#rangeTo').fill('2026-12-02')
  const riwayat = page.getByTestId('riwayat-rentang')
  await expect(riwayat).toContainText('Sesi Awal')
  await expect(riwayat).not.toContainText('Sesi Akhir')

  await page.locator('#bulanRekap').fill('2026-12')
  const monthly = page.getByTestId('rekap-bulanan')
  await expect(monthly).toContainText('1 Desember 2026')
  await expect(monthly).toContainText('5 Desember 2026')
  await expect(monthly).toContainText('Hadir: 1')
  await expect(monthly).toContainText('Izin: 1')

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Unduh CSV Rentang' }).click(),
  ])
  const path = test.info().outputPath('rekap-rentang.csv')
  await download.saveAs(path)
  const csv = readFileSync(path, 'utf8')
  expect(csv).toContain('2026-12-01')
  expect(csv).not.toContain('2026-12-05')
})

test('data lokal lama (v2) tetap terbaca dan dimigrasikan ke sesi historis', async ({ page }) => {
  await page.goto('/login')
  const legacy = {
    user: {
      id: 'u-legacy',
      username: 'legacyustaz',
      password_hash: 'x',
      name: 'Ustaz Legacy',
      kelas_id: 'k-legacy',
      created_at: '2026-01-01T00:00:00.000Z',
    },
    kelas: {
      id: 'k-legacy',
      kode_kelas: 'KLS-LEGACY',
      nama_kelas: 'Kelas Legacy',
      ustaz_id: 'u-legacy',
      created_at: '2026-01-01T00:00:00.000Z',
    },
    santri: {
      id: 's-legacy',
      nama: 'Santri Legacy',
      kelas_id: 'k-legacy',
      masa_masuk: '2026-01-01',
      jenis_kelamin: 'L',
      created_at: '2026-01-01T00:00:00.000Z',
    },
    absensi: {
      id: 'k-legacy-s-legacy-2026-12-01',
      kelas_id: 'k-legacy',
      santri_id: 's-legacy',
      tanggal: '2026-12-01',
      status: 'HADIR',
      created_at: '2026-12-01T08:00:00.000Z',
    },
    hafalan: {
      id: 'h-legacy',
      kelas_id: 'k-legacy',
      santri_id: 's-legacy',
      tanggal: '2026-12-01',
      nama_surah: 'Al-Fatihah',
      juz: 1,
      ayat_awal: 1,
      ayat_akhir: 7,
      penilaian: 'LANCAR',
      created_at: '2026-12-01T08:05:00.000Z',
    },
    session: {
      userId: 'u-legacy',
      username: 'legacyustaz',
      name: 'Ustaz Legacy',
      kelasId: 'k-legacy',
      at: Date.now(),
    },
  }

  await page.evaluate(async (data) => {
    const DB = 'absensi_ngaji_db'
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(DB)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
      req.onblocked = () => resolve()
    })
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB, 2)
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
    const tx = db.transaction(['users', 'kelas', 'santri', 'absensi', 'hafalan'], 'readwrite')
    tx.objectStore('users').put(data.user)
    tx.objectStore('kelas').put(data.kelas)
    tx.objectStore('santri').put(data.santri)
    tx.objectStore('absensi').put(data.absensi)
    tx.objectStore('hafalan').put(data.hafalan)
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    localStorage.setItem('absensi_ngaji_session_v1', JSON.stringify(data.session))
  }, legacy)

  await page.goto('/ustaz/sesi')
  await page.locator('#tanggalSesi').fill('2026-12-01')
  const card = page.getByTestId('sesi-card-1')
  await expect(card).toBeVisible()
  await expect(card).toContainText('Hadir: 1')
  await expect(card).toContainText('1 setoran')

  const sesiRows = (await readStore(page, 'sesi')) as { id: string; keterangan: string }[]
  expect(sesiRows).toHaveLength(1)
  expect(sesiRows[0].id).toBe('legacy-k-legacy-2026-12-01')
  expect(sesiRows[0].keterangan).toBe('')
  const absRows = (await readStore(page, 'absensi')) as { sesi_id?: string }[]
  expect(absRows.every((r) => r.sesi_id === sesiRows[0].id)).toBe(true)
  const hafRows = (await readStore(page, 'hafalan')) as { sesi_id?: string }[]
  expect(hafRows.every((r) => r.sesi_id === sesiRows[0].id)).toBe(true)
})

test('data sesi tidak terlihat antar Ustaz pada perangkat yang sama', async ({ page }) => {
  const stamp = Date.now().toString(36)
  await registerUstaz(page, `isoA${stamp}`, 'rahasia123', 'Ustaz A')
  await openSesiPage(page, TANGGAL)
  await addSesi(page, 'Sesi Milik A')
  await page.getByRole('button', { name: 'Keluar' }).first().click()
  await page.waitForURL('**/login')

  await registerUstaz(page, `isoB${stamp}`, 'rahasia123', 'Ustaz B')
  await openSesiPage(page, TANGGAL)
  await expect(page.getByText('Sesi Milik A')).toHaveCount(0)
  await addSesi(page, 'Sesi Milik B')

  const session = await page.evaluate(
    () =>
      JSON.parse(window.localStorage.getItem('absensi_ngaji_session_v1') ?? '{}') as {
        kelasId?: string
      }
  )
  const rows = (await readStore(page, 'sesi')) as { kelas_id: string; keterangan: string }[]
  const visibleForB = rows.filter((r) => r.kelas_id === session.kelasId)
  expect(visibleForB.map((r) => r.keterangan)).toEqual(['Sesi Milik B'])
})

test('cegah duplikasi sesi, absensi, dan setoran', async ({ page }) => {
  const username = `dup${Date.now().toString(36)}`
  await registerUstaz(page, username)
  await addSantri(page, 'Santri Dup')
  await openSesiPage(page, TANGGAL)
  await addSesi(page, 'Sesi Uji')

  // Keterangan sesi yang sama pada tanggal yang sama ditolak.
  await page.locator('#keteranganSesi').fill('Sesi Uji')
  await page.getByRole('button', { name: 'Tambah Sesi' }).click()
  await expect(
    page.getByText('Sesi dengan keterangan yang sama sudah ada pada tanggal ini')
  ).toBeVisible()
  await expect(page.locator('[data-testid^="sesi-card-"]')).toHaveCount(1)

  await addSesi(page, 'Sesi Uji 2')
  await expect(page.locator('[data-testid^="sesi-card-"]')).toHaveCount(2)

  const dialog = await openKelola(page, 1)
  await markAbsensi(dialog, 'Santri Dup', 'Hadir')
  await markAbsensi(dialog, 'Santri Dup', 'Alfa')

  const setoran = dialog.getByTestId('sesi-setoran-editor')
  await setoran.locator('#setoran-surah').fill('Al-Fatihah')
  await setoran.getByRole('button', { name: 'Simpan Setoran Sesi' }).click()
  await expect(setoran.getByText(/Setoran hafalan tersimpan/)).toBeVisible()
  await setoran.locator('#setoran-surah').fill('Al-Fatihah')
  await setoran.getByRole('button', { name: 'Simpan Setoran Sesi' }).click()
  await expect(setoran.getByText('Setoran yang sama sudah tercatat pada sesi ini')).toBeVisible()
  await dialog.getByRole('button', { name: 'Tutup' }).click()

  const sesiRows = (await readStore(page, 'sesi')) as { id: string; nomor_sesi: number }[]
  expect(new Set(sesiRows.map((s) => s.nomor_sesi)).size).toBe(sesiRows.length)

  const sesi1 = sesiRows.find((s) => s.nomor_sesi === 1)!
  const absRows = (await readStore(page, 'absensi')) as { sesi_id?: string; status: string }[]
  const abs1 = absRows.filter((a) => a.sesi_id === sesi1.id)
  expect(abs1).toHaveLength(1)
  expect(abs1[0].status).toBe('ALFA')

  const hafRows = (await readStore(page, 'hafalan')) as { sesi_id?: string }[]
  expect(hafRows.filter((h) => h.sesi_id === sesi1.id)).toHaveLength(1)
})

test('offline: sesi & absensi tersimpan, antrean tidak hilang, data bertahan setelah reload', async ({
  page,
  context,
}) => {
  const username = `offsesi${Date.now().toString(36)}`
  await registerUstaz(page, username)
  await addSantri(page, 'Santri Offline')
  await page.goto('/ustaz/sesi')
  await page.waitForLoadState('load')
  await page
    .waitForFunction(() => navigator.serviceWorker?.controller !== null, null, { timeout: 15_000 })
    .catch(() => undefined)

  await context.setOffline(true)
  await addSesi(page, 'Sesi Offline')
  const dialog = await openKelola(page, 1)
  await markAbsensi(dialog, 'Santri Offline', 'Hadir')
  await dialog.getByRole('button', { name: 'Tutup' }).click()

  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('sesi-card-1')).toContainText('Hadir: 1')

  const pendingBefore = (await readStore(page, 'outbox')) as {
    sync_status: string
    entity_type: string
  }[]
  expect(pendingBefore.some((i) => i.entity_type === 'sesi' && i.sync_status === 'pending')).toBe(true)
  const countBefore = pendingBefore.filter((i) => i.sync_status === 'pending').length

  await page.getByRole('button', { name: 'Sinkron' }).first().click()
  await expect(page.getByText(/tidak ada koneksi internet|ditunda/i)).toBeVisible({ timeout: 10_000 })

  const pendingAfter = (await readStore(page, 'outbox')) as { sync_status: string }[]
  expect(pendingAfter.filter((i) => i.sync_status === 'pending').length).toBe(countBefore)
  await context.setOffline(false)
})

test('halaman Absensi: tanpa tombol Tambah Sesi, dropdown sesi tetap berfungsi', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', (e) => pageErrors.push(e.message))

  const username = `absui${Date.now().toString(36)}`
  await registerUstaz(page, username)
  await addSantri(page, 'Santri UI')

  // Dua sesi dibuat lewat menu Sesi Ngaji.
  await openSesiPage(page, TANGGAL)
  await addSesi(page, "Ba'da Subuh")
  await addSesi(page, "Ba'da Ashar")

  let dialog = await openKelola(page, 1)
  await markAbsensi(dialog, 'Santri UI', 'Hadir')
  await dialog.getByRole('button', { name: 'Tutup' }).click()
  dialog = await openKelola(page, 2)
  await markAbsensi(dialog, 'Santri UI', 'Izin')
  await dialog.getByRole('button', { name: 'Tutup' }).click()

  // Halaman Absensi: tombol Tambah Sesi tidak ada, dropdown sesi tetap ada.
  await page.goto('/ustaz/absensi')
  await page.locator('#tanggal').fill(TANGGAL)
  await expect(page.locator('#sesi')).toBeVisible()
  await expect(page.locator('#keteranganSesiAbsensi')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Tambah Sesi' })).toHaveCount(0)
  await expect(page.locator('#sesi option')).toHaveCount(2)
  await expect(page.locator('#sesi')).toContainText("Ba'da Subuh")
  await expect(page.locator('#sesi')).toContainText("Ba'da Ashar")

  // Memilih sesi memuat status absensi sesi tersebut.
  await page.locator('#sesi').selectOption({ label: "Sesi 1 - Ba'da Subuh" })
  await expect(page.getByText('Status: Hadir')).toBeVisible()
  await page.locator('#sesi').selectOption({ label: "Sesi 2 - Ba'da Ashar" })
  await expect(page.getByText('Status: Izin')).toBeVisible()

  // Menyimpan absensi tetap berhasil.
  await page.getByRole('button', { name: 'Alfa', exact: true }).first().click()
  await page.getByRole('button', { name: 'Simpan Absensi' }).click()
  await expect(page.getByText(/tersimpan/)).toBeVisible()

  // Sesi baru dari menu Sesi Ngaji muncul di dropdown setelah halaman dimuat ulang.
  await openSesiPage(page, TANGGAL)
  await addSesi(page, "Ba'da Maghrib")
  await page.goto('/ustaz/absensi')
  await page.locator('#tanggal').fill(TANGGAL)
  await expect(page.locator('#sesi option')).toHaveCount(3)
  await expect(page.locator('#sesi')).toContainText("Ba'da Maghrib")

  // Sesi dan data absensi lama tetap utuh.
  const sesiRows = (await readStore(page, 'sesi')) as { nomor_sesi: number }[]
  expect(sesiRows).toHaveLength(3)
  const absRows = (await readStore(page, 'absensi')) as { sesi_id?: string; status: string }[]
  expect(absRows.length).toBeGreaterThanOrEqual(2)

  expect(pageErrors).toEqual([])
})
