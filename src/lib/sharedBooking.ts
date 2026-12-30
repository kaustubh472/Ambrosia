import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { PlotStatus } from '../types'
import { supabase } from './supabase'

export type StaffRole = 'admin' | 'sales'
export type SharedPlot = { id: string; area: number | null; rate: number | null; total: number | null; status: PlotStatus; facing: string | null; road_width_ft: number | null; corner: boolean | null; park_facing: boolean | null }
export type SharedRequest = {
  id: string; plot_id: string; customer: string; phone: string; token: number; due: string;
  paid_on: string; payment_ref: string; quoted_total: number; status: 'pending_approval' | 'token_taken' | 'sold' | 'rejected' | 'released';
  salesperson?: string | null; receipt_path?: string | null; created_at?: string | null
}
export type SharedStaff = { user_id: string; email: string; role: StaffRole; active: boolean }
export type SharedDimension = { plot_id: string; dim_a_ft: number; dim_b_ft: number }
type AuditNote = { id: number; actor: string; plot_id: string; booking_id: string | null; action: string; before_value: unknown; after_value: unknown; note: string | null; created_at: string }
type Snapshot = { user: string; role: StaffRole | null; plots: SharedPlot[]; requests: SharedRequest[]; notes: AuditNote[]; staff: SharedStaff[]; dimensions: SharedDimension[] }

export const sharedConfigured = Boolean(supabase)
export const inr = (amount: number) => amount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })
const indiaCalendar = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
export const indiaDate = () => indiaCalendar.format(new Date())
export const canBook = (plot?: SharedPlot) => plot?.status === 'available' && plot.total != null

export function useSharedBooking() {
  const [session, setSession] = useState<Session | null>(null)
  const [state, setState] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  // Public availability feed: visitors (not signed in) still see booked/available per plot.
  const [publicPlots, setPublicPlots] = useState(new Map<string, { status: PlotStatus; area: number | null; rate: number | null }>())
  const [publicDimensions, setPublicDimensions] = useState(new Map<string, { a: number; b: number }>())
  useEffect(() => {
    const client = supabase
    if (!client) return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      if (!client) return
      try {
        const [plotsRes, dimsRes] = await Promise.all([
          client.from('amh_plots').select('id,status,area,rate'),
          client.from('amh_dimensions').select('plot_id,dim_a_ft,dim_b_ft'),
        ])
        if (!alive || plotsRes.error || dimsRes.error) return
        setPublicPlots(new Map((plotsRes.data ?? []).map(p => [p.id, { status: p.status as PlotStatus, area: p.area as number | null, rate: p.rate as number | null }])))
        setPublicDimensions(new Map((dimsRes.data ?? []).map(d => [d.plot_id, { a: d.dim_a_ft as number, b: d.dim_b_ft as number }])))
      } catch { /* public feed — ignore transient errors */ }
      if (alive) timer = setTimeout(poll, 4000)
    }
    void poll()
    return () => { alive = false; clearTimeout(timer) }
  }, [])
  const refresh = useCallback(() => setRevision(value => value + 1), [])

  useEffect(() => {
    const subscription = supabase?.auth.onAuthStateChange((event, next) => {
      setSession(next)
      if (event === 'SIGNED_OUT') {
        setState(null)
        setError('')
      }
    }).data.subscription
    return () => subscription?.unsubscribe()
  }, [])

  const user = session?.user.id
  useEffect(() => {
    const client = supabase
    if (!client || !user) return
    // Realtime publishes inventory availability only; private customer and payment records stay on manual refresh.
    const channel = client.channel('amh-availability')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'amh_plots' }, () => refresh())
      .subscribe()
    return () => { void client.removeChannel(channel) }
  }, [user, refresh])

  useEffect(() => {
    const client = supabase
    if (!client || !user) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function load() {
      if (!client || !user) return
      try {
        const profile = await client.from('amh_staff').select('role').eq('user_id', user).abortSignal(abort.signal).maybeSingle()
        if (profile.error) throw profile.error
        const role = (profile.data?.role ?? null) as StaffRole | null
        const [plots, requests, notes, staff, dimensions] = role ? await Promise.all([
          client.from('amh_plots').select('id,area,rate,total,status,facing,road_width_ft,corner,park_facing').abortSignal(abort.signal),
          client.from('amh_bookings').select('id,plot_id,customer,phone,token,due,paid_on,payment_ref,quoted_total,status,salesperson,receipt_path,created_at').order('created_at', { ascending: false }).abortSignal(abort.signal),
          role === 'admin' ? client.from('amh_audit').select('id,actor,plot_id,booking_id,action,before_value,after_value,note,created_at').order('id', { ascending: false }).limit(200).abortSignal(abort.signal) : null,
          role === 'admin'
            ? client.rpc('amh_staff_admin', { command: 'list', input: {} }).abortSignal(abort.signal).then(r => r.error ? [] as SharedStaff[] : (r.data ?? []) as SharedStaff[])
            : Promise.resolve([] as SharedStaff[]),
          client.from('amh_dimensions').select('plot_id,dim_a_ft,dim_b_ft').abortSignal(abort.signal),
        ]) : [null, null, null, [] as SharedStaff[], null]
        const failure = plots?.error ?? requests?.error ?? notes?.error ?? dimensions?.error
        if (failure) throw failure
        if (!abort.signal.aborted) {
          const next = { user, role, plots: (plots?.data ?? []) as SharedPlot[], requests: (requests?.data ?? []) as SharedRequest[], notes: (notes?.data ?? []) as AuditNote[], staff, dimensions: (dimensions?.data ?? []) as SharedDimension[] }
          setState(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
          setError(role ? '' : 'This account needs office access from an administrator.')
        }
      } catch {
        if (!abort.signal.aborted) setError('Could not reach the office booking database. Reconnect and try again.')
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(load, 4000)
      }
    }
    void load()
    return () => { abort.abort(); clearTimeout(timer) }
  }, [user, revision])

  async function command(action: 'verify' | 'book' | 'transition' | 'edit', input: Record<string, string | number | null>) {
    if (!supabase || !user) throw new Error('Sign in to the office workspace first.')
    const result = await supabase.rpc('amh_booking', { command: action, input })
    refresh()
    if (result.error) throw new Error(result.error.code === 'P0001' ? result.error.message : 'The office database could not complete this request. Check the details and try again.')
    return result.data
  }

  async function staffAdmin(staffCommand: 'list' | 'create' | 'set_role' | 'set_active' | 'reset_password', input: Record<string, string | boolean>) {
    if (!supabase) throw new Error('Sign in to the office workspace first.')
    const result = await supabase.rpc('amh_staff_admin', { command: staffCommand, input })
    if (result.error) throw new Error(result.error.code === 'P0001' ? result.error.message : 'The office database could not complete this request. Check the details and try again.')
    refresh()
    return result.data as SharedStaff[] | SharedStaff
  }

  const bookPublic = useCallback(async (input: { plot_id: string; customer: string; phone: string; token: number; rate: number; area?: number | null; payment_ref?: string }) => {
    if (!supabase) throw new Error('Booking is unavailable.')
    const res = await supabase.rpc('amh_public_book', { input })
    const body = res.data as { error?: string } | null
    if (body?.error) throw new Error(body.error)
    return body
  }, [])
  const snapshot = user && state?.user === user && !error ? state : null
  return { session, snapshot, error: user ? error : '', command, staffAdmin, refresh, publicPlots, publicDimensions, bookPublic }
}

export type SharedBooking = ReturnType<typeof useSharedBooking>
