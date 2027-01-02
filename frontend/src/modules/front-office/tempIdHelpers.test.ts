import { describe, expect, it } from 'vitest'
import {
  ID_CARD_LAYOUT,
  buildIdBatchDocumentTitle,
  groupIdCardsByBranchSection,
  paginateIdCardsForA4,
  sortIdCardsForDistribution,
  type IdCardPayload,
} from './tempIdHelpers'

function makeCard(overrides: Partial<IdCardPayload> = {}): IdCardPayload {
  return {
    key: 'k1',
    usn: '1AM25CS001',
    admission_number: 'TMP-CS-001',
    full_name: 'STUDENT ONE',
    sem: 1,
    program_code: 'CS',
    section_name: 'A',
    photo_url: null,
    ...overrides,
  }
}

describe('tempIdHelpers', () => {
  it('locks card aspect ratio to 12:17 portrait and fits 12 cards cleanly on A4 portrait', () => {
    const ratio = ID_CARD_LAYOUT.cardWidthMm / ID_CARD_LAYOUT.cardHeightMm
    expect(ratio).toBeCloseTo(600 / 850, 4)

    const gridW =
      ID_CARD_LAYOUT.cols * ID_CARD_LAYOUT.cardWidthMm +
      (ID_CARD_LAYOUT.cols - 1) * ID_CARD_LAYOUT.colGapMm +
      2 * ID_CARD_LAYOUT.pageMarginXMm
    const gridH =
      ID_CARD_LAYOUT.rows * ID_CARD_LAYOUT.cardHeightMm +
      (ID_CARD_LAYOUT.rows - 1) * ID_CARD_LAYOUT.rowGapMm +
      ID_CARD_LAYOUT.sheetHeaderMm +
      2 * ID_CARD_LAYOUT.pageMarginYMm

    expect(gridW).toBeLessThanOrEqual(210)
    expect(gridH).toBeLessThanOrEqual(297)
    expect(ID_CARD_LAYOUT.cardsPerPage).toBe(12)
  })

  it('sorts and groups cards by branch, semester, section, and numeric USN', () => {
    const cards: IdCardPayload[] = [
      makeCard({ key: '1', program_code: 'CS', section_name: 'B', usn: '1AM25CS010' }),
      makeCard({ key: '2', program_code: 'AE', section_name: 'A', usn: '1AM25AE002' }),
      makeCard({ key: '3', program_code: 'CS', section_name: 'A', usn: '1AM25CS002' }),
      makeCard({ key: '4', program_code: 'CS', section_name: null, usn: '1AM25CS099' }),
      makeCard({ key: '5', program_code: 'AE', section_name: 'A', usn: '1AM25AE001' }),
    ]

    expect(sortIdCardsForDistribution(cards).map((c) => c.usn)).toEqual([
      '1AM25AE001',
      '1AM25AE002',
      '1AM25CS002',
      '1AM25CS010',
      '1AM25CS099',
    ])

    const batches = groupIdCardsByBranchSection(cards)
    expect(batches.map((b) => `${b.program_code}-${b.section_label}:${b.cards.length}`)).toEqual([
      'AE-A:2',
      'CS-A:1',
      'CS-B:1',
      'CS-UNASSIGNED:1',
    ])
  })

  it('starts each branch/section on a fresh A4 sheet when splitBySection is enabled and builds clean filenames', () => {
    const cards = [
      makeCard({ key: '1', program_code: 'AE', section_name: 'A', usn: 'TMP-AE-001' }),
      makeCard({ key: '2', program_code: 'CS', section_name: 'A', usn: 'TMP-CS-001' }),
    ]
    const splitPages = paginateIdCardsForA4(cards, { splitBySection: true })
    expect(splitPages).toHaveLength(2)
    expect(splitPages[0].sheetLabel).toBe('AE · Sem 1 · Sec A')
    expect(splitPages[1].sheetLabel).toBe('CS · Sem 1 · Sec A')

    const combinedPages = paginateIdCardsForA4(cards, { splitBySection: false })
    expect(combinedPages).toHaveLength(1)

    expect(
      buildIdBatchDocumentTitle({ branchFilter: 'CS', semFilter: '1', sectionFilter: 'A', count: 60 })
    ).toBe('Temp_ID_Cards_CS_Sem1_SecA_60')
  })
})
