import { type NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { cookies } from 'next/headers'

/**
 * Callback untuk alur Supabase Auth berbasis redirect (confirm email, magic link, OAuth).
 * Login utama aplikasi tetap lokal (username/password); rute ini hanya melengkapi
 * konfigurasi Site URL / Redirect URLs Supabase untuk domain produksi.
 *
 * Keamanan: tidak ada token/secret yang diterima lewat query manual; sesi ditukar
 * oleh supabase-js via `exchangeCodeForSession` dengan kode sekali pakai (PKCE).
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const next = url.searchParams.get('next') ?? '/ustaz'

  // Hanya izinkan redirect internal (mencegah open redirect).
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/ustaz'

  if (code) {
    try {
      const cookieStore = await cookies()
      const supabase = createClient(cookieStore)
      await supabase.auth.exchangeCodeForSession(code)
    } catch {
      // Gagal tukar kode: tetap arahkan; sesi lokal tetap berjalan offline-first.
    }
  }

  return NextResponse.redirect(new URL(safeNext, url.origin))
}
