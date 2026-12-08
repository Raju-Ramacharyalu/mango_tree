export interface DeliverableItem {
  id: string
  text: string
}

export const DEFAULT_CHARTER_DELIVERABLES: DeliverableItem[] = [
  { id: 'd1', text: 'Module notes & problem sheets shared 48 hours prior to lectures' },
  { id: 'd2', text: 'At least one real-world / industry engineering application per module' },
  { id: 'd3', text: 'IA answer scripts returned with CO-wise feedback within 7 days' },
  { id: 'd4', text: 'Weekly 1-hour doubt-clearing / remedial clinic before IA & SEE' },
  { id: 'd5', text: 'Structured numerical / lab viva preparation aligned to Bloom L3–L4' },
]

export const ALIGNMENT_SCALE_LABELS: ReadonlyArray<{ value: number; short: string; label: string }> = [
  { value: 1, short: '1 · Gap', label: 'Significant Gap' },
  { value: 2, short: '2 · Partial', label: 'Partially Met' },
  { value: 3, short: '3 · Agreed', label: 'Delivered as Agreed' },
  { value: 4, short: '4 · Exceeded', label: 'Exceeded Agreement' },
]

export function computeEdasPercent(ratings: number[]): number {
  const valid = ratings.filter((n) => Number.isFinite(n) && n >= 1 && n <= 4)
  if (valid.length === 0) return 0
  const avg = valid.reduce((sum, n) => sum + n, 0) / valid.length
  return Number(((avg / 4) * 100).toFixed(1))
}

export function computeEdasDelta(midSemPct: number | null, termEndPct: number | null): number | null {
  if (midSemPct === null || termEndPct === null) return null
  return Number((termEndPct - midSemPct).toFixed(1))
}

export interface MissionPillarScore {
  key: string
  title: string
  weight: number
  score_pct: number
  evidence: string
}

export function computeMissionAttainmentIndex(pillars: MissionPillarScore[]): number {
  const totalWeight = pillars.reduce((s, p) => s + Math.max(0, Number(p.weight) || 0), 0)
  if (totalWeight <= 0) return 0
  const weighted = pillars.reduce(
    (s, p) => s + Math.min(100, Math.max(0, Number(p.score_pct) || 0)) * Math.max(0, Number(p.weight) || 0),
    0
  )
  return Number((weighted / totalWeight).toFixed(1))
}

export function classifyMissionBand(indexPct: number): { label: string; cls: string } {
  if (indexPct >= 80) return { label: 'Exemplary Alignment', cls: 'bg-emerald-100 text-emerald-900 border border-emerald-300' }
  if (indexPct >= 65) return { label: 'On-Track Growth', cls: 'bg-indigo-100 text-indigo-900 border border-indigo-300' }
  if (indexPct >= 50) return { label: 'Developing — Action Needed', cls: 'bg-amber-100 text-amber-900 border border-amber-300' }
  return { label: 'Priority Intervention Required', cls: 'bg-rose-100 text-rose-900 border border-rose-300' }
}
