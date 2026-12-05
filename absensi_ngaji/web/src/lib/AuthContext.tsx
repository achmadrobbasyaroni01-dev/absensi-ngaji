'use client'

/*
 * AuthProvider - mengelola sesi Ustaz di sisi klien.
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
  login: (username: string, password: string) => Promise<void>
  register: (input: RegisterInput) => Promise<void>
  logout: () => void
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Ustaz | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const ustaz = await getCurrentUstaz()
    setUser(ustaz)
  }, [])

  useEffect(() => {
    let mounted = true
    ;(async () => {
      if (!getSession()) {
        if (mounted) {
          setUser(null)
          setLoading(false)
        }
        return
      }
      const ustaz = await getCurrentUstaz()
      if (mounted) {
        setUser(ustaz)
        setLoading(false)
      }
    })()
    return () => {
      mounted = false
    }
  }, [])

  const login = useCallback(async (username: string, password: string) => {
    const ustaz = await loginFn(username, password)
    setUser(ustaz)
  }, [])

  const register = useCallback(async (input: RegisterInput) => {
    const ustaz = await registerFn(input)
    setUser(ustaz)
  }, [])

  const logout = useCallback(() => {
    logoutFn()
    clearSession()
    setUser(null)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, login, register, logout, refresh }),
    [user, loading, login, register, logout, refresh]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth harus dipakai di dalam AuthProvider')
  return ctx
}
