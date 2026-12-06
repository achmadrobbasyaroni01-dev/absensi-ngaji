'use client'

/*
 * AuthProvider - mengelola sesi Ustaz di sisi klien.
 *
 * Prinsip:
 * - `loading` berarti status belum diketahui; halaman TIDAK boleh
 *   menganggapnya sebagai "belum login".
 * - `sessionPresent` berarti ada sesi lokal tersimpan (localStorage),
 *   terlepas dari berhasil/tidaknya pemulihan data akun dari IndexedDB.
 * - Kegagalan memulihkan sesi tidak menghapus data dan tidak boleh
 *   memicu redirect berulang ke halaman login.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  clearSession,
  getCurrentUstaz,
  getSession,
  login as loginFn,
  logout as logoutFn,
  register as registerFn,
  type RegisterInput,
} from './auth'
import type { Ustaz } from './types'

interface AuthContextValue {
  user: Ustaz | null
  loading: boolean
  /** Ada sesi lokal tersimpan, walau data akunnya belum berhasil dimuat. */
  sessionPresent: boolean
  /** Pesan bila sesi ada tetapi gagal dipulihkan (data tidak dihapus). */
  authError: string | null
  login: (username: string, password: string) => Promise<void>
  register: (input: RegisterInput) => Promise<void>
  logout: () => void
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Ustaz | null>(null)
  const [loading, setLoading] = useState(true)
  const [sessionPresent, setSessionPresent] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const session = getSession()
    setSessionPresent(Boolean(session))
    if (!session) {
      setUser(null)
      setAuthError(null)
      return
    }
    try {
      const ustaz = await getCurrentUstaz()
      if (ustaz) {
        setUser(ustaz)
        setAuthError(null)
      } else {
        setUser(null)
        setAuthError('Sesi lokal ditemukan, tetapi data akun tidak ada di perangkat ini.')
      }
    } catch (err) {
      setUser(null)
      setAuthError(err instanceof Error ? err.message : 'Gagal memulihkan sesi lokal')
    }
  }, [])

  useEffect(() => {
    let mounted = true
    ;(async () => {
      if (!getSession()) {
        if (mounted) setLoading(false)
        return
      }
      if (mounted) setSessionPresent(true)
      try {
        const ustaz = await getCurrentUstaz()
        if (!mounted) return
        setUser(ustaz)
        if (!ustaz) {
          setAuthError('Sesi lokal ditemukan, tetapi data akun tidak ada di perangkat ini.')
        }
      } catch (err) {
        if (mounted) {
          setAuthError(err instanceof Error ? err.message : 'Gagal memulihkan sesi lokal')
        }
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => {
      mounted = false
    }
  }, [])

  const login = useCallback(async (username: string, password: string) => {
    const ustaz = await loginFn(username, password)
    setSessionPresent(true)
    setAuthError(null)
    setUser(ustaz)
  }, [])

  const register = useCallback(async (input: RegisterInput) => {
    const ustaz = await registerFn(input)
    setSessionPresent(true)
    setAuthError(null)
    setUser(ustaz)
  }, [])

  const logout = useCallback(() => {
    logoutFn()
    clearSession()
    setUser(null)
    setSessionPresent(false)
    setAuthError(null)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      sessionPresent,
      authError,
      login,
      register,
      logout,
      refresh,
    }),
    [user, loading, sessionPresent, authError, login, register, logout, refresh]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth harus dipakai di dalam AuthProvider')
  return ctx
}
