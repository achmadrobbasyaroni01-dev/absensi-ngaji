-- ============================================================
-- Absensi Ngaji - additive: sesi ngaji per tanggal
-- File: supabase/migrations/20261206_absensi_ngaji_sesi_ngaji.sql
--
-- Jalankan SETELAH 20261203_absensi_ngaji_initial_schema.sql dan
-- 20261205_absensi_ngaji_santri_soft_delete.sql.
--
-- Keamanan:
--   * TIDAK ada DROP TABLE / TRUNCATE / DELETE data.
--   * Hanya CREATE TABLE/INDEX/COLUMN IF NOT EXISTS dan backfill.
--   * Absensi/hafalan lama diberi sesi historis "Sesi 1" (keterangan kosong)
--     per (kelas_id, tanggal). Tidak mengarang keterangan/waktu kegiatan.
--   * Index unik absensi lama diganti index per sesi agar satu santri boleh
--     punya status berbeda pada sesi berbeda di tanggal yang sama.
--   * FK sesi memakai ON DELETE RESTRICT: riwayat tidak bisa hilang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. TABEL SESI + KOLOM RELASI (idempotent)
-- ------------------------------------------------------------

create table if not exists public.sesi_ngaji (
  id serial primary key,
  client_id text,
  kelas_id integer not null,
  tanggal date not null,
  nomor_sesi integer not null check (nomor_sesi >= 1),
  keterangan text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.absensi add column if not exists sesi_id integer;
alter table public.hafalan add column if not exists sesi_id integer;

create unique index if not exists sesi_ngaji_client_id_key
  on public.sesi_ngaji (client_id);
create unique index if not exists sesi_ngaji_kelas_tanggal_nomor_key
  on public.sesi_ngaji (kelas_id, tanggal, nomor_sesi);
create index if not exists idx_sesi_ngaji_kelas_tanggal
  on public.sesi_ngaji (kelas_id, tanggal);

-- ------------------------------------------------------------
-- 2. BACKFILL DATA LAMA (hanya baris tanpa sesi)
-- ------------------------------------------------------------
-- Satu sesi historis per (kelas, tanggal) yang sudah punya catatan.
-- Keterangan sengaja kosong karena tidak pernah tercatat sebelumnya.

insert into public.sesi_ngaji (kelas_id, tanggal, nomor_sesi, keterangan)
select l.kelas_id, l.tanggal, 1, ''
from (
  select kelas_id, tanggal from public.absensi where sesi_id is null
  union
  select kelas_id, tanggal from public.hafalan where sesi_id is null
) l
where not exists (
  select 1 from public.sesi_ngaji s
  where s.kelas_id = l.kelas_id
    and s.tanggal = l.tanggal
    and s.nomor_sesi = 1
);

update public.absensi a
set sesi_id = s.id
from public.sesi_ngaji s
where a.sesi_id is null
  and s.kelas_id = a.kelas_id
  and s.tanggal = a.tanggal
  and s.nomor_sesi = 1;

update public.hafalan h
set sesi_id = s.id
from public.sesi_ngaji s
where h.sesi_id is null
  and s.kelas_id = h.kelas_id
  and s.tanggal = h.tanggal
  and s.nomor_sesi = 1;

-- ------------------------------------------------------------
-- 3. FOREIGN KEY (tanpa menghapus constraint lama)
-- ------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sesi_ngaji'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (kelas_id)%'
  ) then
    alter table public.sesi_ngaji
      add constraint sesi_ngaji_kelas_id_fkey
      foreign key (kelas_id) references public.kelas(id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.absensi'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (sesi_id)%'
  ) then
    alter table public.absensi
      add constraint absensi_sesi_id_fkey
      foreign key (sesi_id) references public.sesi_ngaji(id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.hafalan'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (sesi_id)%'
  ) then
    alter table public.hafalan
      add constraint hafalan_sesi_id_fkey
      foreign key (sesi_id) references public.sesi_ngaji(id) on delete restrict;
  end if;
end
$$;

-- ------------------------------------------------------------
-- 4. KEUNIKAN ABSENSI PER SESI
-- ------------------------------------------------------------
-- Index lama (kelas_id, santri_id, tanggal) menghalangi dua sesi pada
-- tanggal yang sama. Setelah backfill semua baris punya sesi, index itu
-- diganti index (sesi_id, santri_id). Index lama untuk baris tanpa sesi
-- dipertahankan agar klien lama tetap aman.

do $$
begin
  if exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'absensi_kelas_santri_tanggal_key'
  ) then
    execute 'drop index public.absensi_kelas_santri_tanggal_key';
    raise notice 'absensi_kelas_santri_tanggal_key diganti index per sesi.';
  end if;
end
$$;

do $$
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'absensi_sesi_santri_key'
  ) then
    begin
      create unique index absensi_sesi_santri_key
        on public.absensi (sesi_id, santri_id) where sesi_id is not null;
    exception when unique_violation then
      raise notice 'absensi_sesi_santri_key tidak dibuat: ada data duplikat.';
    end;
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'absensi_kelas_santri_tanggal_legacy_key'
  ) then
    begin
      create unique index absensi_kelas_santri_tanggal_legacy_key
        on public.absensi (kelas_id, santri_id, tanggal) where sesi_id is null;
    exception when unique_violation then
      raise notice 'absensi_kelas_santri_tanggal_legacy_key tidak dibuat: ada data duplikat.';
    end;
  end if;
end
$$;

create index if not exists idx_absensi_sesi_id on public.absensi (sesi_id);
create index if not exists idx_hafalan_sesi_id on public.hafalan (sesi_id);

-- ------------------------------------------------------------
-- 5. INTEGRITAS: sesi harus milik kelas yang sama
-- ------------------------------------------------------------
-- Mencegah absensi/hafalan kelas A menunjuk sesi kelas B.

create or replace function public.validate_sesi_kelas()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.sesi_id is not null then
    if not exists (
      select 1 from public.sesi_ngaji s
      where s.id = new.sesi_id and s.kelas_id = new.kelas_id
    ) then
      raise exception 'sesi_id % bukan milik kelas %', new.sesi_id, new.kelas_id;
    end if;
  end if;
  return new;
end
$$;

revoke all on function public.validate_sesi_kelas() from public;

drop trigger if exists absensi_validate_sesi on public.absensi;
create trigger absensi_validate_sesi
  before insert or update of sesi_id, kelas_id on public.absensi
  for each row execute function public.validate_sesi_kelas();

drop trigger if exists hafalan_validate_sesi on public.hafalan;
create trigger hafalan_validate_sesi
  before insert or update of sesi_id, kelas_id on public.hafalan
  for each row execute function public.validate_sesi_kelas();

-- ------------------------------------------------------------
-- 6. RLS SESI (Ustaz pemilik kelas)
-- ------------------------------------------------------------

alter table public.sesi_ngaji enable row level security;

drop policy if exists "ustaz_can_read_own_sesi" on public.sesi_ngaji;
drop policy if exists "ustaz_can_insert_own_sesi" on public.sesi_ngaji;
drop policy if exists "ustaz_can_update_own_sesi" on public.sesi_ngaji;
drop policy if exists "ustaz_can_delete_own_sesi" on public.sesi_ngaji;

create policy "ustaz_can_read_own_sesi" on public.sesi_ngaji
  for select using (public.owns_kelas(kelas_id));

create policy "ustaz_can_insert_own_sesi" on public.sesi_ngaji
  for insert with check (public.owns_kelas(kelas_id));

create policy "ustaz_can_update_own_sesi" on public.sesi_ngaji
  for update using (public.owns_kelas(kelas_id))
  with check (public.owns_kelas(kelas_id));

create policy "ustaz_can_delete_own_sesi" on public.sesi_ngaji
  for delete using (public.owns_kelas(kelas_id));

revoke all on public.sesi_ngaji from anon;
grant select, insert, update, delete on public.sesi_ngaji to authenticated;
grant usage, select on sequence public.sesi_ngaji_id_seq to authenticated;

-- Supabase PostgREST reload schema
notify pgrst, 'reload schema';

-- ------------------------------------------------------------
-- 7. VERIFIKASI (read-only; tidak mengubah data)
-- ------------------------------------------------------------
-- select count(*) filter (where sesi_id is null) as absensi_tanpa_sesi
-- from public.absensi;
-- select count(*) filter (where sesi_id is null) as hafalan_tanpa_sesi
-- from public.hafalan;
-- select kelas_id, tanggal, nomor_sesi, keterangan
-- from public.sesi_ngaji order by tanggal, nomor_sesi limit 20;
