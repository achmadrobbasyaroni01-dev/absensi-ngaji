import type { Metadata, Viewport } from 'next'
import './globals.css'
import { AuthProvider } from '@/lib/AuthContext'
import PwaRegister from '@/components/PwaRegister'

export const metadata: Metadata = {
  title: 'Absensi Ngaji — Panel Ustaz',
  description: 'Aplikasi absensi ngaji offline-first untuk Ustaz: santri, absensi, hafalan, target, dan laporan.',
  applicationName: 'Absensi Ngaji',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Absensi Ngaji',
  },
  formatDetection: { telephone: false },
  icons: {
    icon: '/icons/Icon-192.png',
    apple: '/icons/Icon-192.png',
  },
  manifest: '/manifest.webmanifest',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: '#107a57',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body className="antialiased">
        <AuthProvider>
          {children}
          <PwaRegister />
        </AuthProvider>
      </body>
    </html>
  )
}
