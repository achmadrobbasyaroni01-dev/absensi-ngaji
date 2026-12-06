-- ============================================================
-- Absensi Ngaji - FINAL idempotent schema + Auth/RLS repair
-- File: supabase/migrations/20261203_absensi_ngaji_initial_schema.sql
--
-- Jalankan file ini di Supabase SQL Editor (role postgres) atau
-- melalui `supabase db push`. File ini menggantikan file lama
-- 20261202_ustaz_only_migration.sql yang TIDAK valid untuk dijalankan:
--   * FK users.kelas_id dibuat sebelum tabel kelas ada;
--   * policy membandingkan INTEGER ustaz_id dengan UUID auth.uid();
--   * INDEX ditulis di dalam CREATE TABLE (bukan sintaks PostgreSQL).
--
-- Prinsip:
--   * Tidak ada DROP TABLE / TRUNCATE / DELETE data.
--   * Semua CREATE TABLE memakai IF NOT EXISTS.
--   * Kolom baru ditambahkan dengan ADD COLUMN IF NOT EXISTS.
--   * Identitas Auth dipetakan lewat public.users.auth_user_id UUID,
--     BUKAN dengan membandingkan SERIAL/INTEGER ke auth.uid().
--   * client_id adalah ID stabil dari perangkat untuk sinkronisasi;
--     id SERIAL tetap dipertahankan untuk kompatibilitas Flutter.
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- 1. TABEL DASAR
-- ------------------------------------------------------------

create table if not exists public.users (
  id serial primary key,
  auth_user_id uuid,
  client_id text,
  username varchar(255) unique not null,
  -- Cloud memakai Supabase Auth; hash lokal tidak perlu dikirim ke server.
  password_hash varchar(255) default '',
  name varchar(100) not null,
  kelas_id integer,
  created_at timestamptz not null default now()
);

alter table public.users add column if not exists auth_user_id uuid;
alter table public.users add column if not exists client_id text;
alter table public.users alter column password_hash drop not null;
alter table public.users alter column password_hash set default '';

create table if not exists public.kelas (
  id serial primary key,
  client_id text,
  kode_kelas varchar(20) unique not null,
  nama_kelas varchar(50) not null,
  ustaz_id integer unique,
  created_at timestamptz not null default now()
);

alter table public.kelas add column if not exists client_id text;

create table if not exists public.santri (
  id serial primary key,
  client_id text,
  nama varchar(100) not null,
  kelas_id integer not null,
  masa_masuk date not null,
  jenis_kelamin varchar(10),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

alter table public.santri add column if not exists client_id text;
alter table public.santri add column if not exists deleted_at timestamptz;

create table if not exists public.absensi (
  id serial primary key,
  client_id text,
  kelas_id integer not null,
  santri_id integer not null,
  tanggal date not null,
  status varchar(10) not null check (status in ('HADIR', 'IZIN', 'SAKIT', 'ALFA')),
  catatan text,
  created_at timestamptz not null default now()
);

alter table public.absensi add column if not exists client_id text;

create table if not exists public.hafalan (
  id serial primary key,
  client_id text,
  kelas_id integer not null,
  santri_id integer not null,
  tanggal date not null,
  nama_surah varchar(100) not null,
  juz integer not null check (juz between 1 and 30),
  ayat_awal integer not null check (ayat_awal >= 1),
  ayat_akhir integer not null check (ayat_akhir >= ayat_awal),
  penilaian varchar(20) not null default 'BARU'
    check (penilaian in ('LANCAR', 'PERLU_DIULANG', 'BARU')),
  catatan text,
  created_at timestamptz not null default now()
);

alter table public.hafalan add column if not exists client_id text;

create table if not exists public.target (
  id serial primary key,
  client_id text,
  kelas_id integer not null,
  santri_id integer not null,
  periode varchar(20) not null check (periode in ('harian', 'mingguan', 'bulanan')),
  target_ayat integer not null default 0 check (target_ayat >= 0),
  realized_ayat integer not null default 0 check (realized_ayat >= 0),
  created_at timestamptz not null default now()
);

alter table public.target add column if not exists client_id text;

-- CHECK constraints juga ditambahkan bila tabel sudah ada dari migration lama.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.absensi'::regclass and conname = 'absensi_status_check'
  ) then
    alter table public.absensi
      add constraint absensi_status_check
      check (status in ('HADIR', 'IZIN', 'SAKIT', 'ALFA'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.hafalan'::regclass and conname = 'hafalan_juz_check'
  ) then
    alter table public.hafalan
      add constraint hafalan_juz_check check (juz between 1 and 30);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.hafalan'::regclass and conname = 'hafalan_ayat_awal_check'
  ) then
    alter table public.hafalan
      add constraint hafalan_ayat_awal_check check (ayat_awal >= 1);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.hafalan'::regclass and conname = 'hafalan_ayat_akhir_check'
  ) then
    alter table public.hafalan
      add constraint hafalan_ayat_akhir_check check (ayat_akhir >= ayat_awal);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.hafalan'::regclass and conname = 'hafalan_penilaian_check'
  ) then
    alter table public.hafalan
      add constraint hafalan_penilaian_check
      check (penilaian in ('LANCAR', 'PERLU_DIULANG', 'BARU'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.target'::regclass and conname = 'target_periode_check'
  ) then
    alter table public.target
      add constraint target_periode_check
      check (periode in ('harian', 'mingguan', 'bulanan'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.target'::regclass and conname = 'target_target_ayat_check'
  ) then
    alter table public.target
      add constraint target_target_ayat_check check (target_ayat >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.target'::regclass and conname = 'target_realized_ayat_check'
  ) then
    alter table public.target
      add constraint target_realized_ayat_check check (realized_ayat >= 0);
  end if;
end
$$;

-- ------------------------------------------------------------
-- 2. FOREIGN KEY (idempotent, tanpa menghapus constraint lama)
-- ------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.users'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (kelas_id)%'
  ) then
    alter table public.users
      add constraint users_kelas_id_fkey
      foreign key (kelas_id) references public.kelas(id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.users'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (auth_user_id)%'
  ) then
    alter table public.users
      add constraint users_auth_user_id_fkey
      foreign key (auth_user_id) references auth.users(id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.kelas'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (ustaz_id)%'
  ) then
    alter table public.kelas
      add constraint kelas_ustaz_id_fkey
      foreign key (ustaz_id) references public.users(id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.santri'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (kelas_id)%'
  ) then
    alter table public.santri
      add constraint santri_kelas_id_fkey
      foreign key (kelas_id) references public.kelas(id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.absensi'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (kelas_id)%'
  ) then
    alter table public.absensi
      add constraint absensi_kelas_id_fkey
      foreign key (kelas_id) references public.kelas(id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.absensi'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (santri_id)%'
  ) then
    alter table public.absensi
      add constraint absensi_santri_id_fkey
      foreign key (santri_id) references public.santri(id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.hafalan'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (kelas_id)%'
  ) then
    alter table public.hafalan
      add constraint hafalan_kelas_id_fkey
      foreign key (kelas_id) references public.kelas(id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.hafalan'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (santri_id)%'
  ) then
    alter table public.hafalan
      add constraint hafalan_santri_id_fkey
      foreign key (santri_id) references public.santri(id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.target'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (kelas_id)%'
  ) then
    alter table public.target
      add constraint target_kelas_id_fkey
      foreign key (kelas_id) references public.kelas(id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.target'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) like '%FOREIGN KEY (santri_id)%'
  ) then
    alter table public.target
      add constraint target_santri_id_fkey
      foreign key (santri_id) references public.santri(id) on delete restrict;
  end if;
end
$$;

-- ------------------------------------------------------------
-- 3. UNIQUE / INDEX (dibuat di luar CREATE TABLE)
-- ------------------------------------------------------------

create unique index if not exists users_auth_user_id_key
  on public.users (auth_user_id);

create unique index if not exists users_client_id_key
  on public.users (client_id);

create unique index if not exists kelas_client_id_key
  on public.kelas (client_id);

create unique index if not exists santri_client_id_key
  on public.santri (client_id);

create unique index if not exists absensi_client_id_key
  on public.absensi (client_id);

create unique index if not exists hafalan_client_id_key
  on public.hafalan (client_id);

create unique index if not exists target_client_id_key
  on public.target (client_id);

do $$
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'kelas_ustaz_id_key'
  ) then
    begin
      create unique index kelas_ustaz_id_key on public.kelas (ustaz_id);
    exception when unique_violation then
      raise notice 'kelas_ustaz_id_key tidak dibuat: ada ustaz_id duplikat.';
    end;
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'absensi_kelas_santri_tanggal_key'
  ) then
    begin
      create unique index absensi_kelas_santri_tanggal_key
        on public.absensi (kelas_id, santri_id, tanggal);
    exception when unique_violation then
      raise notice 'absensi_kelas_santri_tanggal_key tidak dibuat: ada data duplikat.';
    end;
  end if;

  -- Satu target per santri+periode sesuai id lokal `${santri_id}-${periode}`
  -- pada aplikasi Web. Jangan tambah constraint lain yang memblokir
  -- beberapa target jika model aplikasi berubah.
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = 'target_santri_periode_key'
  ) then
    begin
      create unique index target_santri_periode_key
        on public.target (santri_id, periode);
    exception when unique_violation then
      raise notice 'target_santri_periode_key tidak dibuat: ada data duplikat.';
    end;
  end if;
end
$$;

create index if not exists idx_users_kelas_id on public.users (kelas_id);
create index if not exists idx_santri_kelas_id on public.santri (kelas_id);
create index if not exists idx_absensi_kelas_tanggal on public.absensi (kelas_id, tanggal);
create index if not exists idx_hafalan_kelas_santri on public.hafalan (kelas_id, santri_id);
create index if not exists idx_hafalan_tanggal on public.hafalan (tanggal);
create index if not exists idx_hafalan_penilaian on public.hafalan (penilaian);
create index if not exists idx_target_kelas_santri on public.target (kelas_id, santri_id);
create index if not exists idx_target_periode on public.target (periode);

-- ------------------------------------------------------------
-- 4. IDENTITAS USTAZ UNTUK RLS
-- ------------------------------------------------------------
-- auth.uid() adalah UUID. users.id adalah SERIAL (INTEGER).
-- Jangan membandingkan keduanya. Mapping eksplisit ada di
-- users.auth_user_id. Fungsi ini mengembalikan users.id milik
-- pengguna Auth yang sedang login, atau NULL.

create or replace function public.current_ustaz_id()
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.id
  from public.users u
  where u.auth_user_id = auth.uid()
  limit 1
$$;

create or replace function public.owns_kelas(p_kelas_id integer)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.kelas k
    where k.id = p_kelas_id
      and k.ustaz_id = public.current_ustaz_id()
  )
$$;

revoke all on function public.current_ustaz_id() from public;
revoke all on function public.owns_kelas(integer) from public;
grant execute on function public.current_ustaz_id() to authenticated;
grant execute on function public.owns_kelas(integer) to authenticated;

-- ------------------------------------------------------------
-- 5. RLS
-- ------------------------------------------------------------

alter table public.users enable row level security;
alter table public.kelas enable row level security;
alter table public.santri enable row level security;
alter table public.absensi enable row level security;
alter table public.hafalan enable row level security;
alter table public.target enable row level security;

-- Hapus policy lama dengan nama yang sama (bukan data).
drop policy if exists "ustaz_can_read_own_profile" on public.users;
drop policy if exists "ustaz_can_insert_own_profile" on public.users;
drop policy if exists "ustaz_can_update_own_profile" on public.users;

drop policy if exists "ustaz_can_read_own_kelas" on public.kelas;
drop policy if exists "ustaz_can_insert_own_kelas" on public.kelas;
drop policy if exists "ustaz_can_update_own_kelas" on public.kelas;
drop policy if exists "ustaz_can_delete_own_kelas" on public.kelas;

drop policy if exists "ustaz_can_read_own_santri" on public.santri;
drop policy if exists "ustaz_can_insert_own_santri" on public.santri;
drop policy if exists "ustaz_can_update_own_santri" on public.santri;
drop policy if exists "ustaz_can_delete_own_santri" on public.santri;

drop policy if exists "ustaz_can_read_own_absensi" on public.absensi;
drop policy if exists "ustaz_can_insert_own_absensi" on public.absensi;
drop policy if exists "ustaz_can_update_own_absensi" on public.absensi;
drop policy if exists "ustaz_can_delete_own_absensi" on public.absensi;

drop policy if exists "ustaz_can_read_own_hafalan" on public.hafalan;
drop policy if exists "ustaz_can_insert_own_hafalan" on public.hafalan;
drop policy if exists "ustaz_can_update_own_hafalan" on public.hafalan;
drop policy if exists "ustaz_can_delete_own_hafalan" on public.hafalan;

drop policy if exists "ustaz_can_read_own_target" on public.target;
drop policy if exists "ustaz_can_insert_own_target" on public.target;
drop policy if exists "ustaz_can_update_own_target" on public.target;
drop policy if exists "ustaz_can_delete_own_target" on public.target;

-- users: hanya profil milik auth.uid()
create policy "ustaz_can_read_own_profile" on public.users
  for select using (auth_user_id = auth.uid());

create policy "ustaz_can_insert_own_profile" on public.users
  for insert with check (auth_user_id = auth.uid());

create policy "ustaz_can_update_own_profile" on public.users
  for update using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());

-- kelas: hanya kelas milik Ustaz yang login
create policy "ustaz_can_read_own_kelas" on public.kelas
  for select using (ustaz_id = public.current_ustaz_id());

create policy "ustaz_can_insert_own_kelas" on public.kelas
  for insert with check (ustaz_id = public.current_ustaz_id());

create policy "ustaz_can_update_own_kelas" on public.kelas
  for update using (ustaz_id = public.current_ustaz_id())
  with check (ustaz_id = public.current_ustaz_id());

create policy "ustaz_can_delete_own_kelas" on public.kelas
  for delete using (ustaz_id = public.current_ustaz_id());

-- santri
create policy "ustaz_can_read_own_santri" on public.santri
  for select using (public.owns_kelas(kelas_id));

create policy "ustaz_can_insert_own_santri" on public.santri
  for insert with check (public.owns_kelas(kelas_id));

create policy "ustaz_can_update_own_santri" on public.santri
  for update using (public.owns_kelas(kelas_id))
  with check (public.owns_kelas(kelas_id));

create policy "ustaz_can_delete_own_santri" on public.santri
  for delete using (public.owns_kelas(kelas_id));

-- absensi
create policy "ustaz_can_read_own_absensi" on public.absensi
  for select using (public.owns_kelas(kelas_id));

create policy "ustaz_can_insert_own_absensi" on public.absensi
  for insert with check (public.owns_kelas(kelas_id));

create policy "ustaz_can_update_own_absensi" on public.absensi
  for update using (public.owns_kelas(kelas_id))
  with check (public.owns_kelas(kelas_id));

create policy "ustaz_can_delete_own_absensi" on public.absensi
  for delete using (public.owns_kelas(kelas_id));

-- hafalan
create policy "ustaz_can_read_own_hafalan" on public.hafalan
  for select using (public.owns_kelas(kelas_id));

create policy "ustaz_can_insert_own_hafalan" on public.hafalan
  for insert with check (public.owns_kelas(kelas_id));

create policy "ustaz_can_update_own_hafalan" on public.hafalan
  for update using (public.owns_kelas(kelas_id))
  with check (public.owns_kelas(kelas_id));

create policy "ustaz_can_delete_own_hafalan" on public.hafalan
  for delete using (public.owns_kelas(kelas_id));

-- target
create policy "ustaz_can_read_own_target" on public.target
  for select using (public.owns_kelas(kelas_id));

create policy "ustaz_can_insert_own_target" on public.target
  for insert with check (public.owns_kelas(kelas_id));

create policy "ustaz_can_update_own_target" on public.target
  for update using (public.owns_kelas(kelas_id))
  with check (public.owns_kelas(kelas_id));

create policy "ustaz_can_delete_own_target" on public.target
  for delete using (public.owns_kelas(kelas_id));

-- ------------------------------------------------------------
-- 6. GRANT
-- ------------------------------------------------------------
-- Anonim tidak diberi hak tabel privat. Hanya authenticated yang
-- mendapat akses; RLS tetap membatasi baris.

revoke all on public.users, public.kelas, public.santri, public.absensi,
  public.hafalan, public.target from anon;
revoke all on all sequences in schema public from anon;

grant select, insert, update, delete on public.kelas, public.santri,
  public.absensi, public.hafalan, public.target to authenticated;

-- users: password_hash tidak boleh terbaca klien. Grant per-kolom.
revoke all on public.users from authenticated;
grant select (id, auth_user_id, client_id, username, name, kelas_id, created_at)
  on public.users to authenticated;
grant insert (auth_user_id, client_id, username, name, kelas_id, created_at)
  on public.users to authenticated;
grant update (auth_user_id, client_id, username, name, kelas_id)
  on public.users to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- Supabase PostgREST perlu reload schema setelah perubahan DDL.
notify pgrst, 'reload schema';

-- ------------------------------------------------------------
-- 7. VERIFIKASI (read-only; tidak mengubah data)
-- ------------------------------------------------------------
-- select table_name from information_schema.tables
-- where table_schema = 'public' order by table_name;
--
-- select tablename, rowsecurity from pg_tables
-- where schemaname = 'public' order by tablename;
--
-- select schemaname, tablename, policyname, cmd
-- from pg_policies where schemaname = 'public'
-- order by tablename, policyname;
--
-- select column_name, data_type, is_nullable
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'users'
-- order by ordinal_position;
