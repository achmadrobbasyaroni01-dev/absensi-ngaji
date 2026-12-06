import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

const MIGRATION = 'D:/kuliah/Pemograman Beriorentas Objek/absensi_ngaji/supabase/migrations/20261203_absensi_ngaji_initial_schema.sql'
const MIGRATION_2 = 'D:/kuliah/Pemograman Beriorentas Objek/absensi_ngaji/supabase/migrations/20261205_absensi_ngaji_santri_soft_delete.sql'
const MIGRATION_3 = 'D:/kuliah/Pemograman Beriorentas Objek/absensi_ngaji/supabase/migrations/20261206_absensi_ngaji_sesi_ngaji.sql'
// PGlite tidak menyertakan pgcrypto; schema tidak memakai fungsi pgcrypto.
const sql = readFileSync(MIGRATION, 'utf8').replace(/create extension if not exists pgcrypto;/i, '')
const sql2 = readFileSync(MIGRATION_2, 'utf8')
const sql3 = readFileSync(MIGRATION_3, 'utf8')

const db = new PGlite()

const UUID_A = '11111111-1111-1111-1111-111111111111'
const UUID_B = '22222222-2222-2222-2222-222222222222'

let failures = 0
function check(name, cond, detail = '') {
  if (cond) console.log('PASS', name)
  else { failures++; console.log('FAIL', name, detail) }
}

async function q(query, params) {
  const res = await db.query(query, params)
  return res.rows
}

async function main() {
  // ---- Supabase-like stubs (auth schema) ----
  await db.exec(`
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key);
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create role anon nologin;
    create role authenticated nologin;
    grant usage on schema public to anon, authenticated;
    grant usage on schema auth to anon, authenticated;
  `)

  await db.exec(`insert into auth.users (id) values ('${UUID_A}'), ('${UUID_B}');`)

  // ---- run actual migration ----
  try {
    await db.exec(sql); await db.exec(sql2); await db.exec(sql3)
    check('migration applies cleanly (no error)', true)
  } catch (e) {
    check('migration applies cleanly (no error)', false, String(e.message || e))
    console.log(String(e))
    process.exit(1)
  }

  // idempotent re-run
  try { await db.exec(sql); await db.exec(sql2); await db.exec(sql3); check('migration re-runnable (idempotent)', true) }
  catch (e) { check('migration re-runnable (idempotent)', false, String(e.message || e)) }

  // tables exist
  const tables = (await q(`select table_name from information_schema.tables where table_schema='public' order by table_name`)).map(r => r.table_name)
  for (const t of ['users','kelas','santri','sesi_ngaji','absensi','hafalan','target'])
    check(`table public.${t} exists (not 404 PGRST205)`, tables.includes(t), tables.join(','))

  // RLS enabled
  const rls = await q(`select tablename, rowsecurity from pg_tables where schemaname='public'`)
  for (const t of ['users','kelas','santri','sesi_ngaji','absensi','hafalan','target'])
    check(`RLS enabled on ${t}`, rls.find(r => r.tablename === t)?.rowsecurity === true)

  // current_ustaz_id exists
  const fn = await q(`select proname from pg_proc where proname='current_ustaz_id'`)
  check('current_ustaz_id() exists', fn.length > 0)
  const fn2 = await q(`select proname from pg_proc where proname='owns_kelas'`)
  check('owns_kelas() exists', fn2.length > 0)

  // auth_user_id FK + unique
  const cols = await q(`select column_name from information_schema.columns where table_schema='public' and table_name='users'`)
  check('users.auth_user_id column', cols.some(c => c.column_name === 'auth_user_id'))
  check('users.password_hash NOT directly readable note', cols.some(c => c.column_name === 'password_hash')) // column exists but grant blocks read

  // ---- become authenticated user A ----
  await db.exec(`set role authenticated;`)
  await db.exec(`select set_config('request.jwt.claim.sub', '${UUID_A}', false);`)

  // A inserts own profile
  await q(`insert into public.users (auth_user_id, username, name) values ($1, 'ustazA', 'Ustaz A')`, [UUID_A])
  const aUserId = (await q(`select id from public.users where auth_user_id=$1`, [UUID_A]))[0].id
  check('A can insert+read own users profile', aUserId != null)
  check('current_ustaz_id() = A users.id', (await q(`select public.current_ustaz_id() as id`))[0].id === aUserId)

  // A creates kelas + santri + sesi + absensi + hafalan + target
  const aKelas = (await q(`insert into public.kelas (client_id, kode_kelas, nama_kelas, ustaz_id) values ('kA','KA','Kelas A',$1) returning id`, [aUserId]))[0].id
  const aSantri = (await q(`insert into public.santri (client_id, nama, kelas_id, masa_masuk) values ('sA','Santri A',$1,'2026-01-01') returning id`, [aKelas]))[0].id
  const aSesi = (await q(`insert into public.sesi_ngaji (client_id, kelas_id, tanggal, nomor_sesi, keterangan) values ('sesiA',$1,'2026-12-04',1,'Ba''da Subuh') returning id`, [aKelas]))[0].id
  await q(`insert into public.absensi (client_id, kelas_id, santri_id, sesi_id, tanggal, status) values ('abA',$1,$2,$3,'2026-12-04','HADIR')`, [aKelas, aSantri, aSesi])
  await q(`insert into public.hafalan (client_id, kelas_id, santri_id, sesi_id, tanggal, nama_surah, juz, ayat_awal, ayat_akhir, penilaian) values ('hA',$1,$2,$3,'2026-12-04','Al-Fatihah',1,1,7,'LANCAR')`, [aKelas, aSantri, aSesi])
  await q(`insert into public.target (client_id, kelas_id, santri_id, periode, target_ayat, realized_ayat) values ('tA',$1,$2,'harian',10,0)`, [aKelas, aSantri])
  check('A can insert own kelas/santri/sesi/absensi/hafalan/target', true)

  const aSees = await q(`select (select count(*)::int from public.kelas) k, (select count(*)::int from public.santri) s, (select count(*)::int from public.sesi_ngaji) ses, (select count(*)::int from public.absensi) a, (select count(*)::int from public.hafalan) h, (select count(*)::int from public.target) t`)
  check('A sees only own rows', aSees[0].k === 1 && aSees[0].s === 1 && aSees[0].ses === 1 && aSees[0].a === 1 && aSees[0].h === 1 && aSees[0].t === 1, JSON.stringify(aSees))

  // A cannot read password_hash
  try { await q(`select password_hash from public.users limit 1`); check('password_hash read blocked', false) }
  catch { check('password_hash read blocked', true) }

  // ---- become authenticated user B ----
  await db.exec(`select set_config('request.jwt.claim.sub', '${UUID_B}', false);`)
  await q(`insert into public.users (auth_user_id, username, name) values ($1, 'ustazB', 'Ustaz B')`, [UUID_B])
  const bUserId = (await q(`select id from public.users where auth_user_id=$1`, [UUID_B]))[0].id
  const bKelas = (await q(`insert into public.kelas (client_id, kode_kelas, nama_kelas, ustaz_id) values ('kB','KB','Kelas B',$1) returning id`, [bUserId]))[0].id
  const bSantri = (await q(`insert into public.santri (client_id, nama, kelas_id, masa_masuk) values ('sB','Santri B',$1,'2026-01-01') returning id`, [bKelas]))[0].id
  const bSesi = (await q(`insert into public.sesi_ngaji (client_id, kelas_id, tanggal, nomor_sesi, keterangan) values ('sesiB',$1,'2026-12-04',1,'Ba''da Ashar') returning id`, [bKelas]))[0].id
  await q(`insert into public.absensi (client_id, kelas_id, santri_id, sesi_id, tanggal, status) values ('abB',$1,$2,$3,'2026-12-04','IZIN')`, [bKelas, bSantri, bSesi])
  await q(`insert into public.hafalan (client_id, kelas_id, santri_id, sesi_id, tanggal, nama_surah, juz, ayat_awal, ayat_akhir, penilaian) values ('hB',$1,$2,$3,'2026-12-04','Al-Baqarah',1,1,5,'BARU')`, [bKelas, bSantri, bSesi])
  await q(`insert into public.target (client_id, kelas_id, santri_id, periode, target_ayat, realized_ayat) values ('tB',$1,$2,'harian',5,0)`, [bKelas, bSantri])

  // ---- CROSS-TENANT ISOLATION TESTS (as B vs A data) ----
  check('B cannot read A users row', (await q(`select count(*)::int c from public.users where auth_user_id=$1`, [UUID_A]))[0].c === 0)
  check('B cannot read A kelas', (await q(`select count(*)::int c from public.kelas where id=$1`, [aKelas]))[0].c === 0)
  check('B cannot read A santri', (await q(`select count(*)::int c from public.santri where id=$1`, [aSantri]))[0].c === 0)
  check('B cannot read A sesi', (await q(`select count(*)::int c from public.sesi_ngaji where id=$1`, [aSesi]))[0].c === 0)
  check('B cannot read A absensi', (await q(`select count(*)::int c from public.absensi where kelas_id=$1`, [aKelas]))[0].c === 0)
  check('B cannot read A hafalan', (await q(`select count(*)::int c from public.hafalan where kelas_id=$1`, [aKelas]))[0].c === 0)
  check('B cannot read A target', (await q(`select count(*)::int c from public.target where kelas_id=$1`, [aKelas]))[0].c === 0)
  check('B sees only own kelas (1)', (await q(`select count(*)::int c from public.kelas`))[0].c === 1)
  check('B sees only own sesi (1)', (await q(`select count(*)::int c from public.sesi_ngaji`))[0].c === 1)

  // B cannot UPDATE A rows
  const upK = await q(`update public.kelas set nama_kelas='HACK' where id=$1 returning id`, [aKelas])
  check('B cannot update A kelas', upK.length === 0)
  const upS = await q(`update public.santri set nama='HACK' where id=$1 returning id`, [aSantri])
  check('B cannot update A santri', upS.length === 0)
  const upSes = await q(`update public.sesi_ngaji set keterangan='HACK' where id=$1 returning id`, [aSesi])
  check('B cannot update A sesi', upSes.length === 0)
  const upA = await q(`update public.absensi set status='ALFA' where kelas_id=$1 returning id`, [aKelas])
  check('B cannot update A absensi', upA.length === 0)
  const upH = await q(`update public.hafalan set penilaian='BARU' where kelas_id=$1 returning id`, [aKelas])
  check('B cannot update A hafalan', upH.length === 0)
  const upT = await q(`update public.target set target_ayat=0 where kelas_id=$1 returning id`, [aKelas])
  check('B cannot update A target', upT.length === 0)
  const upU = await q(`update public.users set name='HACK' where auth_user_id=$1 returning id`, [UUID_A])
  check('B cannot update A users', upU.length === 0)

  // B cannot DELETE A rows
  check('B cannot delete A kelas', (await q(`delete from public.kelas where id=$1 returning id`, [aKelas])).length === 0)
  check('B cannot delete A santri', (await q(`delete from public.santri where id=$1 returning id`, [aSantri])).length === 0)
  check('B cannot delete A sesi', (await q(`delete from public.sesi_ngaji where id=$1 returning id`, [aSesi])).length === 0)
  check('B cannot delete A absensi', (await q(`delete from public.absensi where kelas_id=$1 returning id`, [aKelas])).length === 0)
  check('B cannot delete A hafalan', (await q(`delete from public.hafalan where kelas_id=$1 returning id`, [aKelas])).length === 0)
  check('B cannot delete A target', (await q(`delete from public.target where kelas_id=$1 returning id`, [aKelas])).length === 0)

  // B cannot INSERT into A's kelas
  let insertBlocked = false
  try { await q(`insert into public.santri (client_id, nama, kelas_id, masa_masuk) values ('x','x',$1,'2026-01-01')`, [aKelas]) } catch { insertBlocked = true }
  check('B cannot insert santri into A kelas', insertBlocked)
  insertBlocked = false
  try { await q(`insert into public.absensi (client_id, kelas_id, santri_id, tanggal, status) values ('x',$1,$2,'2026-12-04','HADIR')`, [aKelas, aSantri]) } catch { insertBlocked = true }
  check('B cannot insert absensi into A kelas', insertBlocked)
  insertBlocked = false
  try { await q(`insert into public.hafalan (client_id, kelas_id, santri_id, tanggal, nama_surah, juz, ayat_awal, ayat_akhir, penilaian) values ('x',$1,$2,'2026-12-04','x',1,1,1,'BARU')`, [aKelas, aSantri]) } catch { insertBlocked = true }
  check('B cannot insert hafalan into A kelas', insertBlocked)
  insertBlocked = false
  try { await q(`insert into public.sesi_ngaji (client_id, kelas_id, tanggal, nomor_sesi) values ('x',$1,'2026-12-04',9)`, [aKelas]) } catch { insertBlocked = true }
  check('B cannot insert sesi into A kelas', insertBlocked)

  // B cannot insert kelas with ustaz_id = A
  insertBlocked = false
  try { await q(`insert into public.kelas (client_id, kode_kelas, nama_kelas, ustaz_id) values ('x','X','X',$1)`, [aUserId]) } catch { insertBlocked = true }
  check('B cannot insert kelas with ustaz_id=A', insertBlocked)

  // B cannot escalate own auth_user_id
  insertBlocked = false
  try { await q(`update public.users set auth_user_id=$1 where auth_user_id=$2`, [UUID_A, UUID_B]) } catch { insertBlocked = true }
  check('B cannot re-point own auth_user_id to A', insertBlocked)

  // B current_ustaz_id = B
  check('current_ustaz_id() = B for B', (await q(`select public.current_ustaz_id() id`))[0].id === bUserId)

  // ---- back as A: verify A data unharmed ----
  await db.exec(`select set_config('request.jwt.claim.sub', '${UUID_A}', false);`)
  const aKelasRow = (await q(`select nama_kelas from public.kelas where id=$1`, [aKelas]))[0]
  check('A kelas unharmed', aKelasRow?.nama_kelas === 'Kelas A')
  check('A santri unharmed', (await q(`select nama from public.santri where id=$1`, [aSantri]))[0]?.nama === 'Santri A')
  check('A sesi unharmed', (await q(`select keterangan from public.sesi_ngaji where id=$1`, [aSesi]))[0]?.keterangan === "Ba'da Subuh")
  check('A absensi unharmed', (await q(`select status from public.absensi where kelas_id=$1`, [aKelas]))[0]?.status === 'HADIR')
  check('A hafalan unharmed', (await q(`select penilaian from public.hafalan where kelas_id=$1`, [aKelas]))[0]?.penilaian === 'LANCAR')
  check('A target unharmed', (await q(`select target_ayat::int from public.target where kelas_id=$1`, [aKelas]))[0]?.target_ayat === 10)
  check('A cannot see B', (await q(`select count(*)::int c from public.kelas where id=$1`, [bKelas]))[0].c === 0)

  // ---- anon role: no access ----
  await db.exec(`reset role;`)
  await db.exec(`set role anon;`)
  await db.exec(`select set_config('request.jwt.claim.sub', '', false);`)
  try { const r = await q(`select count(*)::int c from public.users`); check('anon no users access', r[0].c === 0, JSON.stringify(r)) }
  catch { check('anon no users access', true) }
  try { const r = await q(`select count(*)::int c from public.kelas`); check('anon no kelas access', r[0].c === 0, JSON.stringify(r)) }
  catch { check('anon no kelas access', true) }
  check('anon current_ustaz_id() null', (await q(`select public.current_ustaz_id() id`).catch(() => [{ id: null }]))[0].id === null)

  // ---- FK integrity ----
  await db.exec(`reset role;`)
  let fkBlocked = false
  try { await db.exec(`insert into public.santri (nama, kelas_id, masa_masuk) values ('orphan', 999999, '2026-01-01')`) } catch { fkBlocked = true }
  check('FK santri.kelas_id enforced', fkBlocked)

  // ---- IDEMPOTENT SYNC (upsert = no duplication) ----
  // Cocokkan on_conflict + resolution=merge-duplicates yang dipakai src/lib/sync.ts.
  const k = aKelas

  const upsertSantri = `insert into public.santri (client_id, nama, kelas_id, masa_masuk, jenis_kelamin, deleted_at)
    values ('idem-s','Santri Idem',${k},'2026-01-01',null,null)
    on conflict (client_id) do update set nama=excluded.nama, kelas_id=excluded.kelas_id, masa_masuk=excluded.masa_masuk, jenis_kelamin=excluded.jenis_kelamin, deleted_at=excluded.deleted_at`
  await db.exec(upsertSantri); await db.exec(upsertSantri); await db.exec(upsertSantri)
  check('santri client_id upsert no dup', (await q(`select count(*)::int c from public.santri where client_id='idem-s'`))[0].c === 1)

  const sIdem = (await q(`select id from public.santri where client_id='idem-s'`))[0].id
  const upsertAbs = `insert into public.absensi (client_id, kelas_id, santri_id, sesi_id, tanggal, status)
    values ('idem-a',${k},${sIdem},${aSesi},'2026-12-04','HADIR')
    on conflict (client_id) do update set status=excluded.status, sesi_id=excluded.sesi_id`
  await db.exec(upsertAbs); await db.exec(upsertAbs.replace("'HADIR'", "'IZIN'")); await db.exec(upsertAbs)
  const absCnt = (await q(`select count(*)::int c from public.absensi where santri_id=${sIdem} and sesi_id=${aSesi}`))[0].c
  check('absensi client_id upsert no dup', absCnt === 1, 'count=' + absCnt)
  check('absensi upsert keeps latest', (await q(`select status from public.absensi where santri_id=${sIdem} and sesi_id=${aSesi}`))[0].status === 'HADIR')

  // Satu santri hanya boleh satu absensi per sesi (index parsial).
  let sesiSantriDup = false
  try { await db.exec(`insert into public.absensi (client_id, kelas_id, santri_id, sesi_id, tanggal, status) values ('dup-a',${k},${sIdem},${aSesi},'2026-12-04','ALFA')`) } catch { sesiSantriDup = true }
  check('absensi unik per sesi+santri', sesiSantriDup)

  const upsertHaf = `insert into public.hafalan (client_id, kelas_id, santri_id, tanggal, nama_surah, juz, ayat_awal, ayat_akhir, penilaian)
    values ('idem-h',${k},${sIdem},'2026-12-04','Al-Fatihah',1,1,7,'LANCAR')
    on conflict (client_id) do update set penilaian=excluded.penilaian`
  await db.exec(upsertHaf); await db.exec(upsertHaf.replace("'LANCAR'", "'BARU'")); await db.exec(upsertHaf)
  check('hafalan client_id upsert no dup', (await q(`select count(*)::int c from public.hafalan where client_id='idem-h'`))[0].c === 1)

  const upsertTgt = `insert into public.target (client_id, kelas_id, santri_id, periode, target_ayat, realized_ayat)
    values ('idem-t',${k},${sIdem},'harian',10,0)
    on conflict (santri_id, periode) do update set target_ayat=excluded.target_ayat, realized_ayat=excluded.realized_ayat`
  await db.exec(upsertTgt); await db.exec(upsertTgt.replace('10,0', '10,5')); await db.exec(upsertTgt)
  check('target santri+periode upsert no dup', (await q(`select count(*)::int c from public.target where santri_id=${sIdem} and periode='harian'`))[0].c === 1)

  // ---- SANTRI SOFT-DELETE: riwayat absensi/hafalan tidak merusak; FK aman ----
  await db.exec(`update public.santri set deleted_at=now() where id=${sIdem}`)
  check('soft-delete santri tidak hapus riwayat absensi', (await q(`select count(*)::int c from public.absensi where santri_id=${sIdem}`))[0].c >= 1)
  check('soft-delete santri tidak hapus riwayat hafalan', (await q(`select count(*)::int c from public.hafalan where santri_id=${sIdem}`))[0].c >= 1)
  check('santri record tetap ada (soft-deleted)', (await q(`select count(*)::int c from public.santri where id=${sIdem}`))[0].c === 1)
  // santri soft-deleted tidak bisa dihapus hard karena FK restrict (riwayat aman)
  let hardDelBlocked = false
  try { await db.exec(`delete from public.santri where id=${sIdem}`) } catch { hardDelBlocked = true }
  check('hard delete santri diblokir FK (riwayat aman)', hardDelBlocked)

  // ---- SESI: FK restrict, backfill idempotent, integritas lintas Ustaz ----
  let sesiDeleteBlocked = false
  try { await db.exec(`delete from public.sesi_ngaji where id=${aSesi}`) } catch { sesiDeleteBlocked = true }
  check('sesi dengan riwayat tidak bisa dihapus (FK restrict)', sesiDeleteBlocked)

  const legacySantri = (await q(`insert into public.santri (client_id, nama, kelas_id, masa_masuk) values ('legacy-s','Santri Legacy',${aKelas},'2026-01-01') returning id`))[0].id
  await db.exec(`insert into public.absensi (client_id, kelas_id, santri_id, tanggal, status) values ('legacy-a',${aKelas},${legacySantri},'2026-11-01','IZIN')`)
  check('baris lama boleh tanpa sesi', (await q(`select count(*)::int c from public.absensi where client_id='legacy-a' and sesi_id is null`))[0].c === 1)
  await db.exec(sql3)
  check('backfill memberi sesi pada data lama', (await q(`select count(*)::int c from public.absensi where client_id='legacy-a' and sesi_id is not null`))[0].c === 1)
  check('backfill hanya satu sesi per tanggal', (await q(`select count(*)::int c from public.sesi_ngaji where kelas_id=${aKelas} and tanggal='2026-11-01'`))[0].c === 1)
  await db.exec(sql3)
  check('backfill idempotent', (await q(`select count(*)::int c from public.sesi_ngaji where kelas_id=${aKelas} and tanggal='2026-11-01'`))[0].c === 1)

  let crossSesiBlocked = false
  try { await db.exec(`insert into public.absensi (client_id, kelas_id, santri_id, sesi_id, tanggal, status) values ('cross-a',${aKelas},${aSantri},${bSesi},'2026-12-06','HADIR')`) } catch { crossSesiBlocked = true }
  check('absensi tidak boleh menunjuk sesi Ustaz lain', crossSesiBlocked)

  await db.close()
  console.log('\n' + (failures === 0 ? 'ALL CHECKS PASSED' : failures + ' FAILURES'))
  process.exit(failures === 0 ? 0 : 1)
}

main().catch(e => { console.error('FATAL', e); process.exit(1) })
