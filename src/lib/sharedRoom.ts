import { useCallback, useEffect, useRef, useState } from 'react'
import { sharedConfigured } from './sharedBooking'
import type { Booking } from './localStore'
import type { PlotStatus } from '../types'

export type RoomState = { bookings: Booking[]; statuses: Record<string, PlotStatus>; details: Record<string, { area?: number; rate?: number; facing?: string | null }>; hasPin: boolean }

export async function roomApi<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api/amh/' + path, body == null
    ? { method: 'GET' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  let json: unknown = null
  try { json = JSON.parse(await res.text()) } catch { /* HTML or empty body */ }
  const payload = (json ?? {}) as { error?: unknown }
  if (!res.ok) throw new Error(typeof payload.error === 'string' && payload.error ? payload.error : 'The shared room could not complete this request.')
  if (json == null || typeof json !== 'object') throw new Error('The shared room is not responding correctly.')
  return json as T
}

// When the shared-room API answers, every device books into one store on the host machine.
// Otherwise the app falls back to browser-only bookings. The office workspace always wins.
export function useSharedRoom() {
  const [state, setState] = useState<RoomState | null>(null)
  const [pin, setPinState] = useState(() => sessionStorage.getItem('amh-room-pin') ?? '')
  const failures = useRef(0)
  const savePin = useCallback((value: string) => { sessionStorage.setItem('amh-room-pin', value); setPinState(value) }, [])
  useEffect(() => {
    if (sharedConfigured) return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const next = await roomApi<RoomState>('state')
        if (!next || !Array.isArray(next.bookings) || typeof next.statuses !== 'object') throw new Error('bad room response')
        failures.current = 0
        if (alive) setState(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
      } catch {
        failures.current += 1
        if (alive && failures.current >= 3) setState(null)
      }
      if (alive) timer = setTimeout(poll, 4000)
    }
    void poll()
    return () => { alive = false; clearTimeout(timer) }
  }, [])
  const book = useCallback((input: Record<string, unknown>) => roomApi<Booking>('book', input), [])
  const transition = useCallback((input: Record<string, unknown>) => roomApi<Booking>('transition', { ...input, pin }), [pin])
  const verify = useCallback((input: Record<string, unknown>) => roomApi<{ ok: boolean }>('verify', { ...input, pin }), [pin])
  const edit = useCallback((input: Record<string, unknown>) => roomApi<Booking>('edit', { ...input, pin }), [pin])
  return { active: state != null && !sharedConfigured, state, pin, savePin, book, transition, verify, edit }
}