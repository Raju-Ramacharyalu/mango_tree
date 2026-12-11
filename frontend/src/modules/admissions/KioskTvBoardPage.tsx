import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BellRing, Clock, Monitor, QrCode, Users } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { cn } from '@/utils/cn'
import { buildKioskUrl, KIOSK_LANE_META, type KioskVisitLane } from './kioskHelpers'
import { renderQrSvgString } from './qrSvg'

interface TvQueueRow {
  queue_token: string
  visit_lane: KioskVisitLane
  token_status: 'WAITING' | 'CALLED'
  assigned_counter: string | null
  institution_code: string
  display_name: string
  token_called_at: string | null
  token_issued_at: string | null
}

interface PublicQueueBoardData {
  organization_name: string | null
  institution_names: string[]
  now_serving: TvQueueRow[]
  waiting_queue: TvQueueRow[]
  served_today: number
  refreshed_at: string
}

export function KioskTvBoardPage() {
  const [searchParams] = useSearchParams()
  const orgParam = searchParams.get('org')?.trim() || null
  const instParam = searchParams.get('inst')?.trim() || null

  const { data: board, isLoading } = useQuery<PublicQueueBoardData>({
    queryKey: ['public_kiosk_queue_board', orgParam, instParam],
    refetchInterval: 6000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_kiosk_queue_board', {
        p_org_code: orgParam,
        p_inst_code: instParam,
      })
      if (error) throw error
      return data as PublicQueueBoardData
    },
  })

  const kioskUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    return buildKioskUrl(origin, { orgCode: orgParam, instCode: instParam })
  }, [orgParam, instParam])

  const qrSvg = useMemo(() => renderQrSvgString(kioskUrl, 240), [kioskUrl])

  return (
    <div className="min-h-screen bg-slate-950 text-white p-5 lg:p-7 flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-400 flex items-center gap-1.5">
            <Monitor className="h-4 w-4" /> Live Admissions Welcome &amp; Queue Board
          </p>
          <h1 className="text-2xl lg:text-3xl font-black tracking-tight mt-0.5">
            {board?.organization_name ?? board?.institution_names?.join(' · ') ?? 'Admissions Queue Display'}
          </h1>
        </div>
        <div className="flex items-center gap-4 text-sm">
          <div className="rounded-xl bg-slate-900 border border-slate-800 px-4 py-2 text-center">
            <p className="text-[10px] uppercase text-slate-400 font-bold">Waiting Now</p>
            <p className="text-2xl font-black text-amber-400">{board?.waiting_queue?.length ?? 0}</p>
          </div>
          <div className="rounded-xl bg-slate-900 border border-slate-800 px-4 py-2 text-center">
            <p className="text-[10px] uppercase text-slate-400 font-bold">Served Today</p>
            <p className="text-2xl font-black text-emerald-400">{board?.served_today ?? 0}</p>
          </div>
        </div>
      </header>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 flex flex-col gap-5">
          <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-emerald-400 flex items-center gap-2 uppercase tracking-wide">
                <BellRing className="h-5 w-5" /> Now Serving — Proceed to Counter
              </h2>
              <span className="text-xs text-slate-400">Auto-refreshes every 6s</span>
            </div>

            {isLoading ? (
              <p className="text-slate-400 text-sm py-8 text-center">Connecting to live queue...</p>
            ) : (board?.now_serving?.length ?? 0) === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700 py-10 text-center text-slate-400 text-sm">
                Counters ready — scan the QR code on the right to receive your digital token.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {board!.now_serving.map((row) => {
                  const meta = KIOSK_LANE_META[row.visit_lane] ?? KIOSK_LANE_META.BLUE_EXPLORE
                  return (
                    <div
                      key={`${row.institution_code}-${row.queue_token}`}
                      className={cn('rounded-2xl border-2 p-4 flex items-center justify-between gap-3', meta.tvCardCls)}
                    >
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider opacity-80">
                          {row.institution_code} · {meta.shortLabel}
                        </p>
                        <p className="text-4xl lg:text-5xl font-black font-mono tracking-wider mt-1">
                          {row.queue_token}
                        </p>
                        <p className="text-sm font-semibold mt-1 opacity-90">{row.display_name}</p>
                      </div>
                      <div className="rounded-xl bg-white text-slate-950 px-4 py-3 text-center shrink-0">
                        <p className="text-[10px] font-bold uppercase text-slate-500">Counter</p>
                        <p className="text-xl font-black">{row.assigned_counter || 'Desk 1'}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-slate-900/70 border border-slate-800 p-5 flex-1 space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
              <Clock className="h-4 w-4 text-sky-400" /> Up Next in Queue ({board?.waiting_queue?.length ?? 0})
            </h2>
            {(board?.waiting_queue?.length ?? 0) === 0 ? (
              <p className="text-slate-500 text-sm py-4">Zero wait right now — walk straight up or scan QR.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {board!.waiting_queue.slice(0, 12).map((row) => {
                  const meta = KIOSK_LANE_META[row.visit_lane] ?? KIOSK_LANE_META.BLUE_EXPLORE
                  return (
                    <div
                      key={`${row.institution_code}-${row.queue_token}`}
                      className="rounded-xl bg-slate-950 border border-slate-800 p-3 flex flex-col justify-between"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-xl font-extrabold text-white">{row.queue_token}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                          {row.institution_code}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 truncate mt-1">{row.display_name}</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">{meta.shortLabel}</p>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>

        <aside className="lg:col-span-4 rounded-2xl bg-gradient-to-b from-indigo-900/90 to-slate-900 border border-indigo-700/60 p-6 flex flex-col items-center justify-between text-center gap-5">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/20 border border-emerald-400/30 px-3 py-1 text-xs font-bold text-emerald-200">
              <QrCode className="h-3.5 w-3.5" /> Skip the Line · Self-Register
            </span>
            <h2 className="text-2xl font-black text-white">Scan QR for Instant Token</h2>
            <p className="text-xs text-indigo-200 leading-relaxed">
              Point your phone camera below, choose your lane, and complete intake in 60 seconds while seated.
            </p>
          </div>

          <div
            className="rounded-2xl bg-white p-4 shadow-2xl border-4 border-indigo-300"
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />

          <div className="w-full space-y-2 text-left text-xs">
            <div className="rounded-lg bg-emerald-950/70 border border-emerald-500/40 px-3 py-2">
              <strong className="text-emerald-300">Green Lane (G):</strong> Counselling / Entrance / Merit Seat Allotted —
              Priority Verification
            </div>
            <div className="rounded-lg bg-sky-950/70 border border-sky-500/40 px-3 py-2">
              <strong className="text-sky-300">Blue Lane (B):</strong> Campus Visit, Branches, Cutoffs &amp; Labs
            </div>
            <div className="rounded-lg bg-amber-950/70 border border-amber-500/40 px-3 py-2">
              <strong className="text-amber-300">Amber Lane (A):</strong> Direct / Management / NRI Seat Counselling
            </div>
          </div>

          <div className="text-[11px] text-indigo-300 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5" /> Powered by Mango Tree Admissions ERP
          </div>
        </aside>
      </div>
    </div>
  )
}
