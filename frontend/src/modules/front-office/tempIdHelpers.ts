export interface IdCardPayload {
  key: string
  usn: string
  admission_number: string | null
  full_name: string
  sem: number
  program_code: string
  section_name: string | null
  photo_url: string | null
}

export interface IdCardSectionBatch {
  id: string
  program_code: string
  sem: number
  section_label: string
  cards: IdCardPayload[]
  pageCount: number
}

export interface IdCardSheetPage {
  sheetLabel: string | null
  pageInGroup: number
  totalPagesInGroup: number
  cards: IdCardPayload[]
}

/** Exact 12:17 (0.7059) portrait ratio matching 600x850 reference cards, 3 cols x 4 rows = 12 per A4 sheet */
export const ID_CARD_LAYOUT = {
  cardsPerPage: 12,
  cols: 3,
  rows: 4,
  cardWidthMm: 48,
  cardHeightMm: 68,
  colGapMm: 8,
  rowGapMm: 2.5,
  pageMarginXMm: 6,
  pageMarginYMm: 5,
  sheetHeaderMm: 4,
} as const

export function normalizeSectionLabel(sectionName: string | null | undefined): string {
  const clean = String(sectionName ?? '').trim().toUpperCase()
  return clean || 'UNASSIGNED'
}

export function sortIdCardsForDistribution(cards: IdCardPayload[]): IdCardPayload[] {
  return [...cards].sort((a, b) => {
    const brCmp = (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true })
    if (brCmp !== 0) return brCmp
    if (a.sem !== b.sem) return a.sem - b.sem
    const secA = normalizeSectionLabel(a.section_name)
    const secB = normalizeSectionLabel(b.section_name)
    if (secA !== secB) {
      if (secA === 'UNASSIGNED') return 1
      if (secB === 'UNASSIGNED') return -1
      return secA.localeCompare(secB, undefined, { numeric: true })
    }
    return (a.usn || '').localeCompare(b.usn || '', undefined, { numeric: true })
  })
}

export function groupIdCardsByBranchSection(cards: IdCardPayload[]): IdCardSectionBatch[] {
  const sorted = sortIdCardsForDistribution(cards)
  const buckets = new Map<string, IdCardSectionBatch>()

  for (const card of sorted) {
    const secLabel = normalizeSectionLabel(card.section_name)
    const id = `${card.program_code || 'GEN'}::${card.sem}::${secLabel}`
    let batch = buckets.get(id)
    if (!batch) {
      batch = {
        id,
        program_code: card.program_code || 'GEN',
        sem: card.sem,
        section_label: secLabel,
        cards: [],
        pageCount: 0,
      }
      buckets.set(id, batch)
    }
    batch.cards.push(card)
  }

  for (const b of buckets.values()) {
    b.pageCount = Math.ceil(b.cards.length / ID_CARD_LAYOUT.cardsPerPage)
  }

  return Array.from(buckets.values())
}

export function paginateIdCardsForA4(
  cards: IdCardPayload[],
  options?: { splitBySection?: boolean }
): IdCardSheetPage[] {
  const sorted = sortIdCardsForDistribution(cards)
  if (sorted.length === 0) return []

  const perPage = ID_CARD_LAYOUT.cardsPerPage
  const pages: IdCardSheetPage[] = []

  if (options?.splitBySection) {
    const batches = groupIdCardsByBranchSection(sorted)
    for (const batch of batches) {
      const total = Math.ceil(batch.cards.length / perPage)
      const secText = batch.section_label === 'UNASSIGNED' ? 'No Sec' : `Sec ${batch.section_label}`
      for (let i = 0; i < batch.cards.length; i += perPage) {
        const pageNum = Math.floor(i / perPage) + 1
        pages.push({
          sheetLabel: `${batch.program_code} · Sem ${batch.sem} · ${secText}`,
          pageInGroup: pageNum,
          totalPagesInGroup: total,
          cards: batch.cards.slice(i, i + perPage),
        })
      }
    }
    return pages
  }

  const total = Math.ceil(sorted.length / perPage)
  for (let i = 0; i < sorted.length; i += perPage) {
    const pageNum = Math.floor(i / perPage) + 1
    pages.push({
      sheetLabel: null,
      pageInGroup: pageNum,
      totalPagesInGroup: total,
      cards: sorted.slice(i, i + perPage),
    })
  }
  return pages
}

export function buildIdBatchDocumentTitle(params: {
  branchFilter: string
  semFilter: string
  sectionFilter: string
  count: number
  singleUsn?: string | null
}): string {
  if (params.singleUsn) {
    return `Temp_ID_${params.singleUsn.replace(/[^A-Za-z0-9_-]+/g, '_')}`
  }
  const parts = ['Temp_ID_Cards']
  if (params.branchFilter !== 'ALL') parts.push(params.branchFilter)
  if (params.semFilter !== 'ALL') parts.push(`Sem${params.semFilter}`)
  if (params.sectionFilter !== 'ALL') {
    parts.push(params.sectionFilter === 'UNASSIGNED' ? 'NoSec' : `Sec${params.sectionFilter}`)
  }
  parts.push(String(params.count))
  return parts.join('_').replace(/[^A-Za-z0-9_-]+/g, '_')
}
