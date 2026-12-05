import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Absensi Ngaji — Panel Ustaz',
    short_name: 'Absensi Ngaji',
    description:
      'Aplikasi absensi ngaji offline-first untuk Ustaz: kelola santri, absensi, hafalan, target, dan laporan.',
    start_url: '/ustaz',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f9fafb',
    theme_color: '#107a57',
    lang: 'id',
    categories: ['education', 'productivity'],
    icons: [
      {
        src: '/icons/Icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/Icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/Icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  }
}
