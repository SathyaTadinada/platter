import { useEffect } from 'react'
import { useLocation } from 'wouter'
import { focusField, tabTarget } from '../lib/nav'

const typing = (el: Element | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

// "/" goes to the search field on the page, or to Search from a page without one
export function useSearchKey() {
  const [path, navigate] = useLocation()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      if (typing(document.activeElement) || document.querySelector('dialog[open]:not([data-leaving])')) return
      e.preventDefault()
      if (focusField()) return
      const { href, state } = tabTarget('search', path)
      navigate(href, { state })
      requestAnimationFrame(() => focusField())
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [path, navigate])
}
