'use client'

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEventHandler,
} from 'react'
import type { Santri } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui'

const ALL_OPTION_ID = 'ALL'

interface SantriOption {
  id: string
  nama: string
}

const SEARCH_ICON = (
  <svg
    className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    aria-hidden="true"
  >
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-4a7 7 0 11-14 0 7 7 0 0114 0z" />
  </svg>
)

const CLEAR_ICON = (
  <svg
    className="h-4 w-4 text-gray-400 hover:text-red-600"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    aria-hidden="true"
  >
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
  </svg>
)

export interface SearchableSantriSelectorProps {
  /** santri_id yang terpilih (kosong = belum memilih; 'ALL' = semua saat allOption aktif). */
  value: string
  onChange: (santriId: string) => void
  items: Santri[]
  label?: string
  id?: string
  name?: string
  placeholder?: string
  required?: boolean
  disabled?: boolean
  /** Tampilkan opsi "Semua Santri" (nilai 'ALL') untuk filter laporan. */
  allOption?: boolean
  error?: string | null
}

export function SearchableSantriSelector({
  value,
  onChange,
  items,
  label,
  id: propId,
  name,
  placeholder = 'Cari nama santri...',
  required = false,
  disabled = false,
  allOption = false,
  error,
}: SearchableSantriSelectorProps) {
  const id = useId()
  const inputId = propId ?? `${id}-input`
  const menuId = `${id}-menu`
  const wrapperRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLUListElement>(null)
  const blurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlighted, setHighlighted] = useState(-1)

  const selected = useMemo<SantriOption | null>(() => {
    if (allOption && value === ALL_OPTION_ID) {
      return { id: ALL_OPTION_ID, nama: 'Semua Santri' }
    }
    return items.find((s) => !s.deleted_at && s.id === value) ?? null
  }, [value, items, allOption])

  const baseOptions = useMemo<SantriOption[]>(() => {
    const list = items.filter((s) => !s.deleted_at).map((s) => ({ id: s.id, nama: s.nama }))
    if (allOption) {
      list.unshift({ id: ALL_OPTION_ID, nama: 'Semua Santri' })
    }
    return list
  }, [items, allOption])

  const filtered = useMemo<SantriOption[]>(() => {
    const q = query.trim().toLowerCase()
    if (!q) return baseOptions
    return baseOptions.filter((o) => o.id === ALL_OPTION_ID || o.nama.toLowerCase().includes(q))
  }, [query, baseOptions])

  useEffect(() => {
    if (!open) {
      setQuery(selected?.nama ?? '')
      setHighlighted(-1)
    }
  }, [open, selected])

  useEffect(() => {
    if (!open || highlighted < 0) return
    const node = menuRef.current?.children[highlighted] as HTMLElement | undefined
    if (node) node.scrollIntoView({ block: 'nearest' })
  }, [open, highlighted])

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  const clampIndex = useCallback((index: number) => {
    return Math.max(0, Math.min(index, filtered.length - 1))
  }, [filtered])

  const selectItem = useCallback(
    (option: SantriOption) => {
      setQuery(option.nama)
      setOpen(false)
      setHighlighted(-1)
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current)
        blurTimeoutRef.current = null
      }
      onChange(option.id === ALL_OPTION_ID ? ALL_OPTION_ID : option.id)
    },
    [onChange]
  )

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setQuery(e.target.value)
      setOpen(true)
      setHighlighted(-1)
    },
    []
  )

  const handleInputFocus = useCallback(() => {
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current)
      blurTimeoutRef.current = null
    }
    setOpen(true)
  }, [])

  const handleInputBlur = useCallback(() => {
    blurTimeoutRef.current = setTimeout(() => setOpen(false), 120)
  }, [])

  const handleInputKeyDown: KeyboardEventHandler<HTMLInputElement> = useCallback(
    (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setOpen(true)
        setHighlighted(clampIndex(highlighted < 0 ? 0 : highlighted + 1))
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setOpen(true)
        setHighlighted(clampIndex(highlighted < 0 ? filtered.length - 1 : highlighted - 1))
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        if (open && highlighted >= 0) {
          selectItem(filtered[highlighted])
        }
        return
      }
      if (e.key === 'Escape') {
        setOpen(false)
        return
      }
      if (e.key === 'Home') {
        e.preventDefault()
        setOpen(true)
        setHighlighted(clampIndex(0))
        return
      }
      if (e.key === 'End') {
        e.preventDefault()
        setOpen(true)
        setHighlighted(clampIndex(filtered.length - 1))
        return
      }
    },
    [open, highlighted, filtered, clampIndex, selectItem]
  )

  const handleClear = useCallback(() => {
    setQuery('')
    setOpen(false)
    setHighlighted(-1)
    if (blurTimeoutRef.current) {
      clearTimeout(blurTimeoutRef.current)
      blurTimeoutRef.current = null
    }
    onChange(allOption ? ALL_OPTION_ID : '')
  }, [onChange, allOption])

  const menuItems = filtered.map((option, index) => {
    const active = index === highlighted
    const chosen =
      option.id === ALL_OPTION_ID ? value === ALL_OPTION_ID : value === option.id
    return (
      <li
        key={option.id}
        id={`${menuId}-option-${index}`}
        role="option"
        aria-selected={chosen}
        onClick={() => selectItem(option)}
        onMouseEnter={() => setHighlighted(index)}
        className={cn(
          'relative py-2.5 px-4 text-sm cursor-pointer select-none',
          active
            ? 'bg-emerald-50 text-emerald-800 font-medium'
            : 'text-gray-700 hover:bg-gray-50',
          chosen ? 'bg-emerald-50 font-semibold' : ''
        )}
      >
        {option.nama}
        {chosen && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-emerald-600">
            Terpilih
          </span>
        )}
      </li>
    )
  })

  const inputClassName = cn(
    'pl-10 pr-9',
    disabled ? 'bg-gray-100 cursor-not-allowed' : '',
    error ? 'border-red-500' : 'border-gray-300'
  )

  return (
    <div ref={wrapperRef} className="w-full">
      {label && (
        <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-gray-700">
          {label}
          {required && <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>}
        </label>
      )}
      <div className="relative">
        {SEARCH_ICON}
        <Input
          id={inputId}
          name={name}
          role="combobox"
          aria-controls={open ? menuId : undefined}
          aria-expanded={open}
          aria-activedescendant={highlighted >= 0 ? `${menuId}-option-${highlighted}` : undefined}
          aria-disabled={disabled || undefined}
          aria-required={required || undefined}
          value={open ? query : selected?.nama ?? query}
          placeholder={placeholder}
          onChange={handleInputChange}
          onFocus={handleInputFocus}
          onBlur={handleInputBlur}
          onKeyDown={handleInputKeyDown}
          required={required}
          disabled={disabled}
          className={inputClassName}
        />
        {selected && !disabled && (
          <button
            type="button"
            onClick={handleClear}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-red-600 focus:outline-none"
            aria-label="Hapus pilihan"
          >
            {CLEAR_ICON}
          </button>
        )}
      </div>
      {open && !disabled && (
        <ul
          ref={menuRef}
          id={menuId}
          role="listbox"
          aria-labelledby={inputId}
          className="absolute z-50 mt-1 w-full max-h-64 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg ring-1 ring-gray-900/5"
        >
          {filtered.length === 0 ? (
            <li
              role="option"
              aria-disabled="true"
              aria-selected="false"
              className="px-4 py-3 text-sm text-gray-500"
            >
              {query.trim() ? 'Santri tidak ditemukan' : 'Belum ada santri'}
            </li>
          ) : (
            menuItems
          )}
        </ul>
      )}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  )
}
