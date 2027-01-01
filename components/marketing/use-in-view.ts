'use client'

import { useEffect, useState, type RefObject } from 'react'

/** Uživatel si v systému vypnul animace. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  return reduced
}

/**
 * Stav nájezdu při scrollu: `idle` = ukázat rovnou (bez JS, s prefers-reduced-motion, nebo je
 * prvek vidět už při načtení), `pending` = čeká pod ohybem schovaný, `shown` = právě přijel.
 */
export function useRevealState(ref: RefObject<Element | null>, threshold = 0.12) {
  const [state, setState] = useState<'idle' | 'pending' | 'shown'>('idle')

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return

    setState('pending')
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        setState('shown')
        observer.disconnect()
      },
      { threshold },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, threshold])

  return state
}
