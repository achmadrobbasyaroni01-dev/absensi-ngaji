import { cookies } from 'next/headers'
import { createClient } from '@/utils/supabase/server'

export const dynamic = 'force-dynamic'

export default async function SupabaseTestPage() {
  const ready = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  )

  if (!ready) {
    return <p className="p-6 text-sm text-gray-600">Supabase belum dikonfigurasi.</p>
  }

  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)
  const { data: userData, error: userError } = await supabase.auth.getUser()
  const noSession = Boolean(userError?.message.toLowerCase().includes('session missing'))
  const { error: schemaError } = await supabase
    .from('users')
    .select('id')
    .limit(1)

  const schemaReady = !schemaError
  const schemaMessage = schemaError
    ? schemaError.code === 'PGRST205' || schemaError.message.includes('schema cache')
      ? 'Tabel public.users belum ada (migration belum diterapkan).'
      : schemaError.message
    : 'Tabel public.users dapat dibaca.'

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 text-sm">
      <h1 className="text-lg font-semibold text-gray-900">Status Supabase</h1>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <p className="font-medium text-gray-900">Konfigurasi</p>
        <p className="text-gray-600">URL dan publishable key tersedia.</p>
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <p className="font-medium text-gray-900">Sesi Auth</p>
        {noSession ? (
          <p className="text-amber-700">Belum ada sesi Supabase Auth (login lokal tetap berfungsi).</p>
        ) : userError ? (
          <p className="text-red-700">Gagal memeriksa sesi: {userError.message}</p>
        ) : userData.user ? (
          <p className="text-emerald-700">Login sebagai {userData.user.email ?? userData.user.id}.</p>
        ) : (
          <p className="text-amber-700">Belum ada sesi Supabase Auth (login lokal tetap berfungsi).</p>
        )}
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <p className="font-medium text-gray-900">Schema</p>
        <p className={schemaReady ? 'text-emerald-700' : 'text-red-700'}>{schemaMessage}</p>
      </section>

      <p className="text-xs text-gray-500">
        Halaman ini hanya alat diagnosa. Data aplikasi tetap tersimpan lokal sampai sesi Auth dan
        schema Supabase siap.
      </p>
    </main>
  )
}
