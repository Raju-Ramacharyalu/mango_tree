export type KioskVisitLane = 'GREEN_ALLOTTED' | 'BLUE_EXPLORE' | 'AMBER_MANAGEMENT'
export type KioskCounsellingRound = 'ROUND_1' | 'ROUND_2' | 'ROUND_3_EXTENDED' | 'DIRECT' | 'WALK_IN'
export type KioskTokenStatus = 'WAITING' | 'CALLED' | 'SERVED' | 'NO_SHOW'

export const KIOSK_LANE_META: Record<
  KioskVisitLane,
  {
    prefix: 'G' | 'B' | 'A'
    shortLabel: string
    title: string
    subtitle: string
    badgeCls: string
    cardCls: string
    tvCardCls: string
  }
> = {
  GREEN_ALLOTTED: {
    prefix: 'G',
    shortLabel: 'Green · Seat Allotted',
    title: 'Seat Allotted (KEA / COMEDK / PGCET / Merit)',
    subtitle: 'Fast-track document verification, fee payment & instant Temporary ID card',
    badgeCls: 'bg-emerald-100 text-emerald-900 border border-emerald-300',
    cardCls: 'border-emerald-400 bg-emerald-50/70 hover:bg-emerald-50 text-emerald-950',
    tvCardCls: 'border-emerald-400 bg-emerald-950/60 text-emerald-100',
  },
  BLUE_EXPLORE: {
    prefix: 'B',
    shortLabel: 'Blue · Campus Visit',
    title: 'Option Entry / Campus Visit & Research',
    subtitle: 'Explore branches, labs, cutoffs, placements, hostel & bus facilities',
    badgeCls: 'bg-sky-100 text-sky-900 border border-sky-300',
    cardCls: 'border-sky-400 bg-sky-50/70 hover:bg-sky-50 text-sky-950',
    tvCardCls: 'border-sky-400 bg-sky-950/60 text-sky-100',
  },
  AMBER_MANAGEMENT: {
    prefix: 'A',
    shortLabel: 'Amber · Direct / Mgmt',
    title: 'Direct / Management / NRI Seat Enquiry',
    subtitle: 'Direct counseling on seat availability, fee schedule & immediate blocking',
    badgeCls: 'bg-amber-100 text-amber-950 border border-amber-300',
    cardCls: 'border-amber-400 bg-amber-50/70 hover:bg-amber-50 text-amber-950',
    tvCardCls: 'border-amber-400 bg-amber-950/60 text-amber-100',
  },
}

export const COUNSELLING_ROUND_OPTIONS: ReadonlyArray<{ id: KioskCounsellingRound; label: string }> = [
  { id: 'ROUND_1', label: 'KA Counselling — Round 1' },
  { id: 'ROUND_2', label: 'KA Counselling — Round 2' },
  { id: 'ROUND_3_EXTENDED', label: 'KA Counselling — Round 3 / Extended' },
  { id: 'DIRECT', label: 'Direct / Management / BU Merit' },
  { id: 'WALK_IN', label: 'General Campus Walk-In' },
]

export function maskVisitorName(fullName: string | null | undefined): string {
  const parts = String(fullName ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return 'Visitor'
  if (parts.length === 1) return parts[0]
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`
}

export function buildKioskUrl(
  origin: string,
  params: { orgCode?: string | null; instCode?: string | null; round?: KioskCounsellingRound | null }
): string {
  const base = origin.replace(/\/+$/, '')
  const sp = new URLSearchParams()
  if (params.orgCode) sp.set('org', params.orgCode)
  if (params.instCode) sp.set('inst', params.instCode)
  if (params.round && params.round !== 'WALK_IN') sp.set('round', params.round)
  const qs = sp.toString()
  return `${base}/kiosk${qs ? `?${qs}` : ''}`
}

export function buildKioskTvUrl(origin: string, params: { orgCode?: string | null; instCode?: string | null }): string {
  const base = origin.replace(/\/+$/, '')
  const sp = new URLSearchParams()
  if (params.orgCode) sp.set('org', params.orgCode)
  if (params.instCode) sp.set('inst', params.instCode)
  const qs = sp.toString()
  return `${base}/kiosk-tv${qs ? `?${qs}` : ''}`
}
